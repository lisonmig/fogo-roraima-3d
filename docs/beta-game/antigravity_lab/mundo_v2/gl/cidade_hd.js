/* gl/cidade_hd.js — Motor WebGL2 de cidades em alta precisao (streaming por blocos 2x2 km) + rodovias estaduais.
   Le arquivos binarios gerados por antigravity_lab/cidade_hd/construir_cidades.py:
   - EDH2 (edif_macro.bin + edif_<gx>_<gz>.bin): fachadas procedurais com andares/janelas, normal horizontal real,
     telhados 100% planos ancorados por predio e saia -4 m contra inclinacao do DEM.
   - EST2 (est_principais.bin + est_<gx>_<gz>.bin + rodovias_rr.bin): vias asfaltadas e rodovias com hierarquia de altura.
   - PARQ (parques.bin): parques, lagos com reflexo Fresnel e pista de aeroporto com marcacoes procedurais.
   - ocupacao.bin: mascara 2D rapida O(1) para o flora_estado.js (0=quintal, 1=predio/rua/pista, 2=parque verde). */
import { criaPrograma, bufferEstatico } from './nucleo.js';

var _pbrCachePorGL = new WeakMap();
function obtemPbrCidade(gl) {
  var c = _pbrCachePorGL.get(gl);
  if (c) return c;
  function tex1x1(r, g, b) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, 255]));
    return t;
  }
  c = {
    pronto: false,
    albedo: tex1x1(200, 192, 180),
    normal: tex1x1(128, 128, 255),
    rough: tex1x1(210, 210, 210),
  };
  _pbrCachePorGL.set(gl, c);
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  var anisoMax = aniso ? Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;

  function carregaImg(url, tex, srgb) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    }).then(function (bl) {
      return createImageBitmap(bl);
    }).then(function (bmp) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisoMax) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      bmp.close();
    });
  }

  Promise.all([
    carregaImg('dados_destilados/pbr_cidade/atlas_albedo.webp', c.albedo, false),
    carregaImg('dados_destilados/pbr_cidade/atlas_normal.webp', c.normal, false),
    carregaImg('dados_destilados/pbr_cidade/atlas_rough.webp', c.rough, false),
  ]).then(function () {
    c.pronto = true;
  }).catch(function () {});
  return c;
}

var R_TERRA = 6371000.0;
var SIMULT_TILES = 4;

var EDH2_VS = `
layout(location=0) in vec3 aPos;  /* x, y, z absolutos no mundo */
layout(location=1) in vec3 aNorm; /* nx, nz horizontal (-1..1), relH acima do chao */
layout(location=2) in vec3 aMeta; /* faceCls, seed01, hTotM */
uniform float uCurv;
out highp vec3 vW;
out mediump vec3 vNormH;
out mediump vec4 vInfo; /* faceCls, seed, relH, hTot */
out mediump float vFog;
out mediump float vSn;
out mediump vec3 vV;
void main() {
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  vW = aPos;
  vNormH = aNorm;
  vInfo = vec4(aMeta.x, aMeta.y, aNorm.z, aMeta.z);
  vFog = nevoaD(length(uCam.xyz - w));
  vSn = sombraN(w);
  vV = normalize(uCam.xyz - w);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var EDH2_FS = `
in highp vec3 vW;
in mediump vec3 vNormH;
in mediump vec4 vInfo;
in mediump float vFog;
in mediump float vSn;
in mediump vec3 vV;
uniform sampler2D uRuido;
uniform sampler2D uPbrAlbedo;
uniform sampler2D uPbrNormal;
uniform sampler2D uPbrRough;
uniform mediump float uTemPbr;
uniform mediump vec3 uTelhaCor;
uniform mediump vec3 uZincoCor;
uniform mediump vec3 uFachadaCor;
uniform mediump float uBrilhoZinco;
uniform mediump float uQualidade;
void main() {
  float fc = vInfo.x;
  float ehParede = step(15.5, fc);
  float cls = mod(fc, 16.0);
  float seed = vInfo.y;
  float relH = vInfo.z;
  float hTot = max(vInfo.w, 3.0);

  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  vec3 V = normalize(vV);

  vec3 base;
  vec3 Npbr = vec3(0.0, 1.0, 0.0);
  float rough = 0.85;
  float ao = 1.0;

  if (ehParede < 0.5) {
    /* Telhados PBR: ceramica (0,0), zinco corrugado (0.5,0) ou laje */
    float ehZinco = 0.0;
    if (cls > 1.5 && cls < 3.5) ehZinco = 1.0;
    else if (cls >= 3.5) ehZinco = 0.55;
    else if (cls > 0.5 && seed > 0.48) ehZinco = 0.85;

    vec2 rawUv = vW.xz * 0.16 + vec2(seed * 0.37, seed * 0.71);
    vec2 dux = dFdx(rawUv * 0.5);
    vec2 duy = dFdy(rawUv * 0.5);
    vec2 qOff = ehZinco > 0.5 ? vec2(0.5, 0.0) : vec2(0.0, 0.0);
    vec2 qUv = qOff + clamp(fract(rawUv), 0.015, 0.985) * 0.5;

    if (uTemPbr > 0.5) {
      vec3 texAlb = textureGrad(uPbrAlbedo, qUv, dux, duy).rgb;
      rough = textureGrad(uPbrRough, qUv, dux, duy).r;
      vec3 tintTelh = ehZinco > 0.5 ? mix(vec3(1.0), uZincoCor * 1.45, 0.45) : mix(vec3(1.0), uTelhaCor * 1.65, 0.35);
      base = texAlb * mix(tintTelh, vec3(0.85 + 0.30 * seed), 0.30);
      if (cls >= 3.5) {
        base = mix(base, vec3(0.45, 0.46, 0.49) * (0.88 + 0.24 * texAlb.g), 0.55);
        rough = max(rough, 0.65);
      }
      if (uQualidade > 0.5) {
        vec3 nT = textureGrad(uPbrNormal, qUv, dux, duy).rgb * 2.0 - 1.0;
        Npbr = normalize(vec3(nT.x * 0.75, max(0.35, nT.z), -nT.y * 0.75));
      }
    } else {
      vec3 telhCer = mix(uTelhaCor * 0.86, uTelhaCor * 1.12, seed);
      vec3 telhZin = mix(uZincoCor * 0.84, uZincoCor * 1.10, seed);
      base = ehZinco > 0.5 ? telhZin : telhCer;
      rough = ehZinco > 0.5 ? 0.34 : 0.78;
    }
  } else {
    /* Paredes PBR: reboco+janelas (0,0.5) ou tijolo aparente (0.5,0.5) */
    vec2 nh = normalize(vNormH.xy + vec2(1e-4, 0.0));
    vec3 Nw = vec3(nh.x, 0.08, nh.y);
    vec3 Tw = vec3(-nh.y, 0.0, nh.x);
    vec3 Bw = vec3(0.0, 1.0, 0.0);
    float uWall = dot(vW.xz, Tw.xz);
    float hLim = max(relH, 0.0);

    float ehTijolo = (cls < 0.5 && hTot < 4.5 && seed < 0.22) ? 1.0 : 0.0;
    vec2 rawUv = vec2(uWall / 6.2 + seed * 0.5, -hLim / 6.4);
    vec2 dux = dFdx(rawUv * 0.5);
    vec2 duy = dFdy(rawUv * 0.5);
    vec2 locUv = fract(rawUv);
    if (ehTijolo < 0.5 && (hTot <= 3.9 || hLim < 0.75 || hLim > hTot - 0.40)) {
      /* Faixa de reboco limpo sem cortar janelas em casas terreas, rodapes ou platibandas */
      locUv.y = 0.02 + locUv.y * 0.06;
    }
    vec2 qOff = ehTijolo > 0.5 ? vec2(0.5, 0.5) : vec2(0.0, 0.5);
    vec2 qUv = qOff + clamp(locUv, 0.015, 0.985) * 0.5;

    ao = mix(0.66, 1.0, smoothstep(0.0, 1.35, hLim));
    if (uQualidade > 0.5) {
      ao *= mix(0.76, 1.0, smoothstep(0.0, 0.75, max(0.0, hTot - hLim)));
    }

    if (uTemPbr > 0.5) {
      vec3 texAlb = textureGrad(uPbrAlbedo, qUv, dux, duy).rgb;
      rough = textureGrad(uPbrRough, qUv, dux, duy).r;
      if (ehTijolo > 0.5) {
        base = texAlb;
      } else {
        float ehVidro = 1.0 - smoothstep(0.12, 0.35, rough);
        vec3 parTint = mix(uFachadaCor * 1.18, vec3(0.90, 0.88, 0.84), fract(seed * 3.7));
        if (cls >= 2.5) parTint = mix(vec3(0.84, 0.87, 0.91), vec3(0.95), seed);
        base = mix(texAlb * mix(vec3(1.0), parTint, 0.65), texAlb, ehVidro);
      }
      if (uQualidade > 0.5) {
        vec3 nT = textureGrad(uPbrNormal, qUv, dux, duy).rgb * 2.0 - 1.0;
        Npbr = normalize(Tw * (nT.x * 0.85) + Bw * (nT.y * 0.85) + Nw * max(0.25, nT.z));
      } else {
        Npbr = normalize(Nw);
      }
    } else {
      base = mix(uFachadaCor * 0.90, uFachadaCor * 1.06, seed);
      Npbr = normalize(Nw);
    }
  }

  float ndl = max(dot(Npbr, uSol.xyz), 0.0);
  float solVis = ndl * (1.0 - uNuvens * uNuvens * 0.55) * vSn * 0.94;
  float spec = 0.0;
  float fres = 0.0;
  if (uQualidade > 0.5) {
    vec3 H = normalize(uSol.xyz + V);
    float shin = mix(96.0, 6.0, rough * rough);
    float specBase = mix(0.85, 0.04, rough);
    spec = pow(max(dot(Npbr, H), 0.0), shin) * specBase * smoothstep(0.04, 0.28, uSol.y) * vSn * (1.0 - uNuvens * 0.75);
    fres = pow(1.0 - max(dot(Npbr, V), 0.0), 4.0) * (1.0 - smoothstep(0.10, 0.45, rough));
  }
  vec3 col = (base * 0.94 * ao * (solVis * solTint + ambTint * 0.54) + solTint * spec * 0.65 + mix(ambTint, uFogCor.rgb, 0.45) * fres * 0.55) * uBrilho;
  o = vec4(mix(col, uFogCor.rgb, vFog), 1.0);
}`;

var MARCO_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aCor;
uniform float uCurv;
out mediump vec3 vNorm;
out mediump vec3 vCor;
out mediump float vFog;
out mediump float vSn;
void main() {
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  vNorm = aNorm;
  vCor = aCor;
  vFog = nevoaD(length(uCam.xyz - w));
  vSn = sombraN(w);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var MARCO_FS = `
in mediump vec3 vNorm;
in mediump vec3 vCor;
in mediump float vFog;
in mediump float vSn;
void main() {
  vec3 n = normalize(vNorm);
  float ndl = max(dot(n, uSol.xyz), 0.0);
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = ndl * (1.0 - uNuvens * uNuvens * 0.55) * vSn * 0.94;
  vec3 col = vCor * (solVis * solTint + ambTint * 0.54) * uBrilho;
  o = vec4(mix(col, uFogCor.rgb, vFog), 1.0);
}`;

var EST2_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; /* cls, flg */
uniform float uCurv;
out mediump vec3 vCor;
out mediump float vFog;
void main() {
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  float cls = aMeta.x;
  float pav = mod(aMeta.y, 2.0);
  float ponte = step(1.5, aMeta.y);
  vec3 corAsf = mix(vec3(0.14, 0.145, 0.155), vec3(0.23, 0.235, 0.245), step(1.5, cls));
  corAsf = mix(corAsf, vec3(0.46, 0.35, 0.23), 0.14 * step(2.5, cls));
  vec3 corTer = uCurv > 0.5 ? vec3(0.35, 0.32, 0.28) : vec3(0.48, 0.36, 0.24);
  float usaAsf = max(pav, 1.0 - step(3.5, cls));
  vec3 base = mix(corTer, corAsf, usaAsf);
  if (aMeta.y >= 3.5) {
    float tom = aMeta.x < 0.5 ? 0.52 : (aMeta.x < 1.5 ? 0.66 : 0.78);
    base = vec3(tom, tom * 0.99, tom * 0.96);
  } else {
    base = mix(base, vec3(0.42, 0.41, 0.39), ponte * 0.65);
  }
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = clamp(uSol.y * 1.15 + 0.14, 0.0, 1.0) * (1.0 - uNuvens * uNuvens * 0.55) * sombraN(w);
  vCor = base * (solVis * solTint * 0.95 + ambTint * 0.46) * uBrilho;
  vFog = nevoaD(length(uCam.xyz - w));
  gl_Position = uVP * vec4(w, 1.0);
}`;

var EST2_FS = `
in mediump vec3 vCor;
in mediump float vFog;
void main() {
  o = vec4(mix(vCor, uFogCor.rgb, vFog), 1.0);
}`;

var PARQ_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in float aKind; /* 0=parque, 1=lago, 2=pista, 3=patio */
uniform float uCurv;
out highp vec2 vXZ;
out mediump float vKind;
out mediump float vFog;
out mediump vec3 vV;
void main() {
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  vXZ = aPos.xz;
  vKind = aKind;
  vec3 V = uCam.xyz - w;
  float d = length(V);
  vV = V / max(d, 1e-3);
  vFog = nevoaD(d);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var PARQ_FS = `
in highp vec2 vXZ;
in mediump float vKind;
in mediump float vFog;
in mediump vec3 vV;
uniform sampler2D uRuido;
void main() {
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = clamp(uSol.y * 1.15 + 0.14, 0.0, 1.0) * (1.0 - uNuvens * uNuvens * 0.55);
  vec3 luz = (solVis * solTint * 0.95 + ambTint * 0.48) * uBrilho;
  float r1 = texture(uRuido, vXZ * 0.035).g;
  float r2 = texture(uRuido, vXZ * 0.18).r;
  vec3 col;
  if (vKind < 0.5) {
    /* Parque / praca verde natural */
    col = mix(vec3(0.14, 0.25, 0.10), vec3(0.22, 0.34, 0.14), r1) * (0.85 + 0.3 * r2) * luz;
  } else if (vKind < 1.5) {
    /* Lago urbano (Parque Anaua) com brilho Fresnel */
    float fres = pow(1.0 - clamp(vV.y, 0.0, 1.0), 4.0);
    vec3 ceu = mix(ambTint, uFogCor.rgb, 0.6) * uBrilho;
    col = mix(vec3(0.04, 0.07, 0.08) * luz, ceu, 0.28 + fres * 0.55);
  } else if (vKind < 2.5) {
    /* Pista de pouso do aeroporto */
    col = vec3(0.15, 0.155, 0.16) * (0.9 + 0.18 * r2) * luz;
  } else {
    /* Taxiway / patio / quadra */
    col = vec3(0.26, 0.26, 0.27) * (0.9 + 0.18 * r2) * luz;
  }
  o = vec4(mix(col, uFogCor.rgb, vFog), 1.0);
}`;

var MARCO_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aCor;
uniform float uCurv;
out mediump vec3 vNorm;
out mediump vec3 vCor;
out mediump float vFog;
out mediump float vSn;
void main() {
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  vNorm = aNorm;
  vCor = aCor;
  vFog = nevoaD(length(uCam.xyz - w));
  vSn = sombraN(w);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var MARCO_FS = `
in mediump vec3 vNorm;
in mediump vec3 vCor;
in mediump float vFog;
in mediump float vSn;
void main() {
  vec3 n = normalize(vNorm);
  float ndl = max(dot(n, uSol.xyz), 0.0);
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = ndl * (1.0 - uNuvens * uNuvens * 0.55) * vSn * 0.94;
  vec3 col = vCor * (solVis * solTint + ambTint * 0.54) * uBrilho;
  o = vec4(mix(col, uFogCor.rgb, vFog), 1.0);
}`;

async function buscaBin(url) {
  try {
    var r = await fetch(url);
    if (!r.ok) return null;
    return await r.arrayBuffer();
  } catch (e) { return null; }
}

function sobeVBO(gl, arr, attribs) {
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var vbo = bufferEstatico(gl, gl.ARRAY_BUFFER, arr.verts);
  for (var i = 0; i < attribs.length; i++) {
    var a = attribs[i];
    gl.enableVertexAttribArray(a.loc);
    gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, a.stride, a.offset);
  }
  var ebo = bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, arr.idx);
  gl.bindVertexArray(null);
  return { vao: vao, vbo: vbo, ebo: ebo, nIdx: arr.idx.length, nTri: arr.idx.length / 3 };
}

function liberaMalha(gl, m) {
  if (!m) return;
  gl.deleteVertexArray(m.vao);
  gl.deleteBuffer(m.vbo);
  gl.deleteBuffer(m.ebo);
}

function parseEDH2(buf, ox0, oz0, altFn, aguaFn) {
  var dv = new DataView(buf);
  if (dv.byteLength < 64) return null;
  var mg = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (mg !== 'EDH2') return null;
  var tileCx = dv.getFloat32(8, true);
  var tileCz = dv.getFloat32(12, true);
  var scaleM = dv.getFloat32(16, true);
  var nBldgs = dv.getUint32(20, true);
  var vtxCount = dv.getUint32(24, true);
  var idxCount = dv.getUint32(28, true);
  var bldgOff = dv.getUint32(32, true);
  var vtxOff = dv.getUint32(36, true);
  var idxOff = dv.getUint32(40, true);
  if (!vtxCount || !idxCount) return null;

  var vf = new Float32Array(vtxCount * 9); // pos(3) + normH(3) + meta(3)
  var skipVtx = new Uint8Array(vtxCount);
  var pulou = false;
  for (var b = 0; b < nBldgs; b++) {
    var bo = bldgOff + b * 12;
    var cx = ox0 + tileCx + dv.getInt16(bo, true) * scaleM;
    var cz = oz0 + tileCz + dv.getInt16(bo + 2, true) * scaleM;
    var vStart = dv.getUint32(bo + 4, true);
    var vCount = dv.getUint16(bo + 8, true);
    if (aguaFn && aguaFn(cx, cz)) {
      pulou = true;
      for (var vs = 0; vs < vCount; vs++) skipVtx[vStart + vs] = 1;
      continue;
    }
    var baseY = altFn(cx, cz);

    // Descobre altura real e amplitude da base no terreno (evita cantos flutuando em encostas e torres gigantes)
    var maxH = 3.0, minGround = baseY, maxGround = baseY;
    var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (var vv = 0; vv < vCount; vv++) {
      var ho = vtxOff + (vStart + vv) * 12;
      var hm = dv.getInt16(ho + 4, true) * 0.1;
      if (hm > maxH) maxH = hm;
      var wvx = ox0 + tileCx + dv.getInt16(ho, true) * scaleM;
      var wvz = oz0 + tileCz + dv.getInt16(ho + 2, true) * scaleM;
      if (wvx < minX) minX = wvx; if (wvx > maxX) maxX = wvx;
      if (wvz < minZ) minZ = wvz; if (wvz > maxZ) maxZ = wvz;
      if (dv.getInt16(ho + 4, true) === 0) {
        var yg = altFn(wvx, wvz);
        if (yg < minGround) minGround = yg;
        if (yg > maxGround) maxGround = yg;
      }
    }
    var span = Math.max(maxX - minX, maxZ - minZ);
    if (span > 220.0) {
      pulou = true;
      for (var vs2 = 0; vs2 < vCount; vs2++) skipVtx[vStart + vs2] = 1;
      continue;
    }
    var torreEstreita = maxH > 50.0 || (maxH > 38.0 && span < 28.0);
    var hTot = torreEstreita ? Math.min(38.0, maxH * 0.65) : Math.max(3.2, Math.min(45.0, maxH));
    var topoY = Math.max(baseY, maxGround) + hTot;
    var chaoBaseY = Math.max(baseY, maxGround);

    for (var v = 0; v < vCount; v++) {
      var vi = vStart + v;
      var vo = vtxOff + vi * 12;
      var wx = ox0 + tileCx + dv.getInt16(vo, true) * scaleM;
      var wz = oz0 + tileCz + dv.getInt16(vo + 2, true) * scaleM;
      var hdm = dv.getInt16(vo + 4, true);
      var nx = dv.getInt8(vo + 6) / 127.0;
      var nz = dv.getInt8(vo + 7) / 127.0;
      var faceCls = dv.getUint8(vo + 8);
      if (torreEstreita) faceCls = faceCls >= 16 ? 19 : 3;
      var seed = dv.getUint8(vo + 9) / 255.0;

      var k = vi * 9;
      vf[k] = wx;
      vf[k + 1] = hdm === 0 ? (minGround - 5.0) : topoY;
      vf[k + 2] = wz;
      vf[k + 3] = nx; vf[k + 4] = nz;
      vf[k + 5] = hdm === 0 ? (minGround - 5.0 - chaoBaseY) : hTot;
      vf[k + 6] = faceCls; vf[k + 7] = seed; vf[k + 8] = hTot;
    }
  }
  var idxRaw = new Uint32Array(buf, idxOff, idxCount);
  if (!pulou) return { verts: vf, idx: idxRaw };
  var idxList = [];
  for (var ii = 0; ii + 2 < idxCount; ii += 3) {
    var i0 = idxRaw[ii], i1 = idxRaw[ii + 1], i2 = idxRaw[ii + 2];
    if (skipVtx[i0] || skipVtx[i1] || skipVtx[i2]) continue;
    idxList.push(i0, i1, i2);
  }
  if (!idxList.length) return null;
  return { verts: vf, idx: new Uint32Array(idxList) };
}

function empurraVtxEst2(vOut, wx, wy, wz, cls, flg) {
  vOut.push(wx, wy, wz, cls, flg);
}

function empurraQuadEst2(vOut, iOut, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, cls, flg) {
  var b = (vOut.length / 5) | 0;
  empurraVtxEst2(vOut, ax, ay, az, cls, flg);
  empurraVtxEst2(vOut, bx, by, bz, cls, flg);
  empurraVtxEst2(vOut, cx, cy, cz, cls, flg);
  empurraVtxEst2(vOut, dx, dy, dz, cls, flg);
  iOut.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
}

function constroiPonte3D(vOut, iOut, x0L, z0L, x0R, z0R, x1L, z1L, x1R, z1R, cls, altFn) {
  var ax = (x0L + x0R) * 0.5, az = (z0L + z0R) * 0.5;
  var bx = (x1L + x1R) * 0.5, bz = (z1L + z1R) * 0.5;
  var dx = bx - ax, dz = bz - az;
  var comp = Math.hypot(dx, dz);
  var dirX = dx / comp, dirZ = dz / comp;
  var nx0 = (x0L - x0R) * 0.5, nz0 = (z0L - z0R) * 0.5;
  var meia = Math.max(4.0, Math.hypot(nx0, nz0));
  var pxN = -dirZ, pzN = dirX;
  var yA = altFn(ax, az), yB = altFn(bx, bz);
  var segs = Math.max(4, Math.min(40, Math.ceil(comp / 36)));

  function yDeck(t) {
    var mx = ax + dx * t, mz = az + dz * t;
    var yBase = Math.max(yA + (yB - yA) * t, altFn(mx, mz));
    var arco = Math.min(10.0, Math.max(1.8, comp * 0.042));
    return yBase + 0.85 + arco * Math.pow(Math.sin(t * Math.PI), 0.72);
  }

  for (var s = 0; s < segs; s++) {
    var t0 = s / segs, t1 = (s + 1) / segs;
    var p0x = ax + dx * t0, p0z = az + dz * t0, y0 = yDeck(t0);
    var p1x = ax + dx * t1, p1z = az + dz * t1, y1 = yDeck(t1);
    var nx = pxN * meia, nz = pzN * meia;
    var nxb = pxN * (meia + 0.35), nzb = pzN * (meia + 0.35);

    /* Tabuleiro de asfalto */
    empurraQuadEst2(vOut, iOut,
      p0x + nx, y0, p0z + nz, p0x - nx, y0, p0z - nz,
      p1x + nx, y1, p1z + nz, p1x - nx, y1, p1z - nz,
      cls, 1);

    /* Vigas laterais de concreto (-2.1 m) + guarda-corpos (+1.35 m) */
    for (var sd = -1; sd <= 1; sd += 2) {
      var sx0 = p0x + nxb * sd, sz0 = p0z + nzb * sd;
      var sx1 = p1x + nxb * sd, sz1 = p1z + nzb * sd;
      empurraQuadEst2(vOut, iOut,
        sx0, y0 - 2.1, sz0, sx1, y1 - 2.1, sz1,
        sx0, y0, sz0, sx1, y1, sz1,
        1, 4);
      empurraQuadEst2(vOut, iOut,
        sx0, y0, sz0, sx1, y1, sz1,
        sx0, y0 + 1.35, sz0, sx1, y1 + 1.35, sz1,
        2, 4);
    }

    /* Pilares duplos + travessa a cada fronteira interna */
    if (s > 0 && t0 >= 0.06 && t0 <= 0.94) {
      var txN = pxN * (meia * 1.05), tzN = pzN * (meia * 1.05);
      var hdx = dirX * 1.2, hdz = dirZ * 1.2;
      var yTopT = y0 - 2.1, yBotT = y0 - 3.5;
      empurraQuadEst2(vOut, iOut,
        p0x + txN - hdx, yBotT, p0z + tzN - hdz, p0x - txN - hdx, yBotT, p0z - tzN - hdz,
        p0x + txN - hdx, yTopT, p0z + tzN - hdz, p0x - txN - hdx, yTopT, p0z - tzN - hdz,
        1, 4);
      empurraQuadEst2(vOut, iOut,
        p0x - txN + hdx, yBotT, p0z - tzN + hdz, p0x + txN + hdx, yBotT, p0z + tzN + hdz,
        p0x - txN + hdx, yTopT, p0z - tzN + hdz, p0x + txN + hdx, yTopT, p0z + tzN + hdz,
        1, 4);

      for (var ps = -1; ps <= 1; ps += 2) {
        var cxP = p0x + pxN * (meia * 0.58 * ps), czP = p0z + pzN * (meia * 0.58 * ps);
        var yTopP = y0 - 3.4, yBotP = altFn(cxP, czP) - 6.0;
        if (yTopP <= yBotP + 1.0) continue;
        var rx = pxN * 0.9, rz = pzN * 0.9;
        var fx = dirX * 1.2, fz = dirZ * 1.2;
        var c1x = cxP - rx - fx, c1z = czP - rz - fz;
        var c2x = cxP + rx - fx, c2z = czP + rz - fz;
        var c3x = cxP + rx + fx, c3z = czP + rz + fz;
        var c4x = cxP - rx + fx, c4z = czP - rz + fz;
        empurraQuadEst2(vOut, iOut, c1x, yBotP, c1z, c2x, yBotP, c2z, c1x, yTopP, c1z, c2x, yTopP, c2z, 1, 4);
        empurraQuadEst2(vOut, iOut, c2x, yBotP, c2z, c3x, yBotP, c3z, c2x, yTopP, c2z, c3x, yTopP, c3z, 0, 4);
        empurraQuadEst2(vOut, iOut, c3x, yBotP, c3z, c4x, yBotP, c4z, c3x, yTopP, c3z, c4x, yTopP, c4z, 1, 4);
        empurraQuadEst2(vOut, iOut, c4x, yBotP, c4z, c1x, yBotP, c1z, c4x, yTopP, c4z, c1x, yTopP, c1z, 0, 4);
      }
    }
  }
}

function parseEST2(buf, ox0, oz0, altFn, ignoraViaFn, aguaFn, passoMax) {
  var dv = new DataView(buf);
  if (dv.byteLength < 64) return null;
  var mg = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (mg !== 'EST2') return null;
  var vtxCount = dv.getUint32(16, true);
  var idxCount = dv.getUint32(20, true);
  var vtxOff = dv.getUint32(24, true);
  var idxOff = dv.getUint32(28, true);
  if (!vtxCount || !idxCount) return null;

  var maxStep = passoMax || 24.0;
  var vOut = [];
  var iOut = [];

  function ptLerp(t, aL, bL) { return aL + (bL - aL) * t; }
  function emiteChao(xAL, zAL, xAR, zAR, xBL, zBL, xBR, zBR, cls, flg, offY) {
    empurraQuadEst2(vOut, iOut,
      xAL, altFn(xAL, zAL) + offY, zAL,
      xAR, altFn(xAR, zAR) + offY, zAR,
      xBL, altFn(xBL, zBL) + offY, zBL,
      xBR, altFn(xBR, zBR) + offY, zBR,
      cls, flg);
  }

  for (var q = 0; q + 3 < vtxCount; q += 4) {
    var vo0 = vtxOff + q * 12;
    var x0L = ox0 + dv.getFloat32(vo0, true), z0L = oz0 + dv.getFloat32(vo0 + 4, true);
    var cls = dv.getUint8(vo0 + 8), flg = dv.getUint8(vo0 + 9);
    var x0R = ox0 + dv.getFloat32(vo0 + 12, true), z0R = oz0 + dv.getFloat32(vo0 + 16, true);
    var x1L = ox0 + dv.getFloat32(vo0 + 24, true), z1L = oz0 + dv.getFloat32(vo0 + 28, true);
    var x1R = ox0 + dv.getFloat32(vo0 + 36, true), z1R = oz0 + dv.getFloat32(vo0 + 40, true);

    var ponte = (flg & 2) !== 0;
    var ax = (x0L + x0R) * 0.5, az = (z0L + z0R) * 0.5;
    var bx = (x1L + x1R) * 0.5, bz = (z1L + z1R) * 0.5;
    if (ignoraViaFn && ignoraViaFn((ax + bx) * 0.5, (az + bz) * 0.5)) continue;
    var comp = Math.hypot(bx - ax, bz - az);

    if (ponte && comp >= 14.0) {
      constroiPonte3D(vOut, iOut, x0L, z0L, x0R, z0R, x1L, z1L, x1R, z1R, cls, altFn);
      continue;
    }

    var offY = ponte ? 0.55 : (cls <= 0 ? 0.36 : (cls === 1 ? 0.30 : (cls === 2 ? 0.25 : (cls === 3 ? 0.21 : 0.17))));
    var nSub = comp > maxStep ? Math.min(128, Math.ceil(comp / maxStep)) : 1;

    if (!aguaFn) {
      for (var s = 0; s < nSub; s++) {
        var t0 = s / nSub, t1 = (s + 1) / nSub;
        emiteChao(
          ptLerp(t0, x0L, x1L), ptLerp(t0, z0L, z1L), ptLerp(t0, x0R, x1R), ptLerp(t0, z0R, z1R),
          ptLerp(t1, x0L, x1L), ptLerp(t1, z0L, z1L), ptLerp(t1, x0R, x1R), ptLerp(t1, z0R, z1R),
          cls, flg, offY);
      }
      continue;
    }

    var agStart = -1;
    for (var s2 = 0; s2 <= nSub; s2++) {
      var emAgua = false;
      if (s2 < nSub) {
        var tm = (s2 + 0.5) / nSub;
        var mx = ptLerp(tm, ax, bx), mz = ptLerp(tm, az, bz);
        emAgua = aguaFn(mx, mz);
      }
      if (emAgua) {
        if (agStart < 0) agStart = s2;
      } else {
        if (agStart >= 0) {
          var ts0 = agStart / nSub, ts1 = s2 / nSub;
          var spanLen = comp * (ts1 - ts0);
          if (spanLen >= 34.0) {
            constroiPonte3D(vOut, iOut,
              ptLerp(ts0, x0L, x1L), ptLerp(ts0, z0L, z1L), ptLerp(ts0, x0R, x1R), ptLerp(ts0, z0R, z1R),
              ptLerp(ts1, x0L, x1L), ptLerp(ts1, z0L, z1L), ptLerp(ts1, x0R, x1R), ptLerp(ts1, z0R, z1R),
              cls, altFn);
          } else {
            for (var ss = agStart; ss < s2; ss++) {
              var k0 = ss / nSub, k1 = (ss + 1) / nSub;
              emiteChao(
                ptLerp(k0, x0L, x1L), ptLerp(k0, z0L, z1L), ptLerp(k0, x0R, x1R), ptLerp(k0, z0R, z1R),
                ptLerp(k1, x0L, x1L), ptLerp(k1, z0L, z1L), ptLerp(k1, x0R, x1R), ptLerp(k1, z0R, z1R),
                cls, flg, offY);
            }
          }
          agStart = -1;
        }
        if (s2 < nSub) {
          var g0 = s2 / nSub, g1 = (s2 + 1) / nSub;
          emiteChao(
            ptLerp(g0, x0L, x1L), ptLerp(g0, z0L, z1L), ptLerp(g0, x0R, x1R), ptLerp(g0, z0R, z1R),
            ptLerp(g1, x0L, x1L), ptLerp(g1, z0L, z1L), ptLerp(g1, x0R, x1R), ptLerp(g1, z0R, z1R),
            cls, flg, offY);
        }
      }
    }
  }
  if (!vOut.length || !iOut.length) return null;
  return { verts: new Float32Array(vOut), idx: new Uint32Array(iOut) };
}

function parsePARQ(buf, ox0, oz0, altFn) {
  var dv = new DataView(buf);
  if (dv.byteLength < 64) return null;
  var mg = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (mg !== 'PARQ') return null;
  var vtxCount = dv.getUint32(8, true);
  var idxCount = dv.getUint32(12, true);
  var vtxOff = dv.getUint32(16, true);
  var idxOff = dv.getUint32(20, true);
  if (!vtxCount || !idxCount) return null;

  var vf = new Float32Array(vtxCount * 4);
  for (var i = 0; i < vtxCount; i++) {
    var vo = vtxOff + i * 12;
    var wx = ox0 + dv.getFloat32(vo, true);
    var wz = oz0 + dv.getFloat32(vo + 4, true);
    var kind = dv.getUint8(vo + 8);
    var wy = altFn(wx, wz) + (kind === 2 || kind === 3 ? 0.55 : (kind === 1 ? 0.42 : 0.35));
    var k = i * 4;
    vf[k] = wx; vf[k + 1] = wy; vf[k + 2] = wz; vf[k + 3] = kind;
  }
  var idx = new Uint32Array(buf, idxOff, idxCount);
  return { verts: vf, idx: idx };
}

var ATTR_EDH2 = [
  { loc: 0, size: 3, stride: 36, offset: 0 },
  { loc: 1, size: 3, stride: 36, offset: 12 },
  { loc: 2, size: 3, stride: 36, offset: 24 },
];
var ATTR_EST2 = [
  { loc: 0, size: 3, stride: 20, offset: 0 },
  { loc: 1, size: 2, stride: 20, offset: 12 },
];
var ATTR_PARQ = [
  { loc: 0, size: 3, stride: 16, offset: 0 },
  { loc: 1, size: 1, stride: 16, offset: 12 },
];
var ATTR_MARCO = [
  { loc: 0, size: 3, stride: 36, offset: 0 },
  { loc: 1, size: 3, stride: 36, offset: 12 },
  { loc: 2, size: 3, stride: 36, offset: 24 },
];

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{ baseUrl: string, alturaFn: (x:number,z:number)=>number, offsetX: number, offsetZ: number, toque?: boolean, visivel?: boolean, maxDist?: number }} opc
 */
export function criaCidadeHD(gl, opc) {
  var pEd = criaPrograma(gl, 'cidade_edh2', { vs: EDH2_VS, fs: EDH2_FS });
  var pEst = criaPrograma(gl, 'cidade_est2', { vs: EST2_VS, fs: EST2_FS });
  var pParq = criaPrograma(gl, 'cidade_parq', { vs: PARQ_VS, fs: PARQ_FS });
  var pMarco = null;
  var pbrCidade = obtemPbrCidade(gl);
  var perfilUrb = opc.perfilUrbano || null;
  var qualidadeModo = opc.qualidade || (opc.toque ? 'toque' : 'estudio');
  var telhaCor = (perfilUrb && perfilUrb.telha_rgb) ? perfilUrb.telha_rgb : [0.56, 0.29, 0.20];
  var zincoCor = (perfilUrb && perfilUrb.zinco_rgb) ? perfilUrb.zinco_rgb : [0.56, 0.59, 0.63];
  var fachadaCor = (perfilUrb && perfilUrb.fachada_rgb) ? perfilUrb.fachada_rgb : [0.83, 0.79, 0.73];
  var brilhoZinco = (perfilUrb && perfilUrb.brilho_zinco != null) ? perfilUrb.brilho_zinco : 0.60;
  gl.useProgram(pEd.p);
  gl.uniform1i(pEd.u.uPbrAlbedo, 5);
  gl.uniform1i(pEd.u.uPbrNormal, 6);
  gl.uniform1i(pEd.u.uPbrRough, 7);
  gl.uniform1f(pEd.u.uTemPbr, 0.0);
  gl.uniform3f(pEd.u.uTelhaCor, telhaCor[0], telhaCor[1], telhaCor[2]);
  gl.uniform3f(pEd.u.uZincoCor, zincoCor[0], zincoCor[1], zincoCor[2]);
  gl.uniform3f(pEd.u.uFachadaCor, fachadaCor[0], fachadaCor[1], fachadaCor[2]);
  gl.uniform1f(pEd.u.uBrilhoZinco, brilhoZinco);
  gl.uniform1f(pEd.u.uQualidade, qualidadeModo === 'estudio' ? 1.0 : 0.0);
  var base = opc.baseUrl.replace(/\/?$/, '/');
  var ox0 = opc.offsetX || 0, oz0 = opc.offsetZ || 0;
  var altFn = opc.alturaFn;
  var aguaFn = opc.aguaFn || null;
  var usaSatFn = opc.usaSatFn || null;
  var paraMetrosFn = opc.paraMetrosFn || null;
  var marcosTipo = opc.marcos || null;
  var passoMax = opc.passoMax || 24.0;
  var visivel = opc.visivel !== false;
  var maxDist = opc.maxDist || 45000;
  var raioStream = opc.toque ? 1800 : 2400;
  var maxCache = opc.toque ? 12 : 18;

  var meta = null, mask = null, maskN = 0, maskHalf = 0;
  var tilesEdSet = new Set(), tilesEstSet = new Set();
  var macroRaw = null, macroMesh = null;
  var estPrincRaw = null, estPrincMesh = null;
  var parqRaw = null, parqMesh = null;
  var marcosMesh = null;
  var tileCache = new Map(); // chave -> { rawEd, meshEd, rawEst, meshEst, gx, gz, uso }
  var baixando = 0, quadro = 0, basePronta = false, baseCarregando = false, distCam = 9e9;
  var camX = 0, camZ = 0, camFwdX = 0, camFwdZ = -1, camAgl = 200;

  function raioEfetivo() {
    if (camAgl < 35) return opc.toque ? 450 : 850;
    if (camAgl < 100) return opc.toque ? 1150 : 1650;
    return raioStream;
  }

  var estado = { pronto: false, totalEdif: 0, tilesAtivos: 0, triVisiveis: 0 };

  async function carregaBase() {
    if (baseCarregando || basePronta) return;
    baseCarregando = true;
    var rMeta = await fetch(base + 'meta.json');
    if (!rMeta.ok) return;
    meta = await rMeta.json();
    estado.totalEdif = meta.total_buildings || 0;
    maskN = meta.mask_n || 0;
    maskHalf = meta.mask_half_m || 0;
    (meta.tiles_edif || []).forEach(function (k) { tilesEdSet.add(k); });
    (meta.tiles_est || []).forEach(function (k) { tilesEstSet.add(k); });

    var res = await Promise.all([
      buscaBin(base + 'ocupacao.bin'),
      buscaBin(base + 'edif_macro.bin'),
      buscaBin(base + 'est_principais.bin'),
      buscaBin(base + 'parques.bin'),
    ]);
    if (res[0] && res[0].byteLength === maskN * maskN) mask = new Uint8Array(res[0]);
    macroRaw = res[1];
    estPrincRaw = res[2];
    parqRaw = res[3];
    constroiBase();
    basePronta = true;
    estado.pronto = true;
  }

  function constroiBase() {
    if (macroRaw) {
      var pm = parseEDH2(macroRaw, ox0, oz0, altFn, aguaFn);
      liberaMalha(gl, macroMesh);
      macroMesh = pm ? sobeVBO(gl, pm, ATTR_EDH2) : null;
    }
    if (estPrincRaw) {
      var pe = parseEST2(estPrincRaw, ox0, oz0, altFn, null, aguaFn, passoMax);
      liberaMalha(gl, estPrincMesh);
      estPrincMesh = pe ? sobeVBO(gl, pe, ATTR_EST2) : null;
    }
    if (parqRaw) {
      var pp = parsePARQ(parqRaw, ox0, oz0, altFn);
      liberaMalha(gl, parqMesh);
      parqMesh = pp ? sobeVBO(gl, pp, ATTR_PARQ) : null;
    }
    /* Marcos primitivos substituidos por malhas .glb reais em gl/modelos_glb.js */
  }

  function constroiTile(tc) {
    if (tc.rawEd) {
      var pe = parseEDH2(tc.rawEd, ox0, oz0, altFn, aguaFn);
      liberaMalha(gl, tc.meshEd);
      tc.meshEd = pe ? sobeVBO(gl, pe, ATTR_EDH2) : null;
    }
    if (tc.rawEst) {
      var ps = parseEST2(tc.rawEst, ox0, oz0, altFn, null, aguaFn, passoMax);
      liberaMalha(gl, tc.meshEst);
      tc.meshEst = ps ? sobeVBO(gl, ps, ATTR_EST2) : null;
    }
  }

  function carregaTile(ch, gx, gz) {
    var tc = { gx: gx, gz: gz, uso: quadro, pronto: false, rawEd: null, meshEd: null, rawEst: null, meshEst: null };
    tileCache.set(ch, tc);
    baixando++;
    var pEdT = tilesEdSet.has(ch) ? buscaBin(base + 'edif_' + ch + '.bin') : Promise.resolve(null);
    var pEstT = tilesEstSet.has(ch) ? buscaBin(base + 'est_' + ch + '.bin') : Promise.resolve(null);
    Promise.all([pEdT, pEstT]).then(function (arr) {
      if (!tileCache.has(ch)) return;
      tc.rawEd = arr[0];
      tc.rawEst = arr[1];
      constroiTile(tc);
      tc.pronto = true;
    }).finally(function () { baixando--; });
  }

  function limpaTiles() {
    if (tileCache.size <= maxCache) return;
    var velhos = [];
    tileCache.forEach(function (tc, ch) {
      if (tc.pronto && tc.uso < quadro - 4) velhos.push([tc.uso, ch]);
    });
    velhos.sort(function (a, b) { return a[0] - b[0]; });
    for (var i = 0; i < velhos.length && tileCache.size > maxCache; i++) {
      var ch = velhos[i][1];
      var tc = tileCache.get(ch);
      liberaMalha(gl, tc.meshEd);
      liberaMalha(gl, tc.meshEst);
      tileCache.delete(ch);
    }
  }

  return {
    estado: estado,
    ocupacao: function (wx, wz) {
      if (!mask || !maskN) return -1;
      var lx = wx - ox0, lz = wz - oz0;
      if (Math.abs(lx) > maskHalf || Math.abs(lz) > maskHalf) return -1;
      var cel = (2.0 * maskHalf) / maskN;
      var ix = Math.floor((lx + maskHalf) / cel);
      var iz = Math.floor((lz + maskHalf) / cel);
      if (ix < 0 || iz < 0 || ix >= maskN || iz >= maskN) return -1;
      return mask[iz * maskN + ix];
    },
    defineVisivel: function (v) { visivel = !!v; },
    reancora: function () {
      if (!basePronta || distCam > maxDist) return;
      constroiBase();
      tileCache.forEach(function (tc) { if (tc.pronto) constroiTile(tc); });
    },
    pendentes: function () { return baixando; },
    atualiza: function (dt, pose, agl) {
      if (!pose) return;
      camX = pose.x; camZ = pose.z;
      if (agl != null) camAgl = agl;
      camFwdX = -Math.sin(pose.yaw || 0);
      camFwdZ = -Math.cos(pose.yaw || 0);
      distCam = Math.hypot(pose.x - ox0, pose.z - oz0);
      if (distCam > maxDist) return;
      if (!basePronta) { carregaBase(); return; }
      quadro++;
      var ts = meta.tile_size || 2000;
      var rAtivo = raioEfetivo();
      var lx = pose.x - ox0, lz = pose.z - oz0;
      var gx0 = Math.floor((lx - rAtivo + ts * 0.5) / ts);
      var gx1 = Math.floor((lx + rAtivo + ts * 0.5) / ts);
      var gz0 = Math.floor((lz - rAtivo + ts * 0.5) / ts);
      var gz1 = Math.floor((lz + rAtivo + ts * 0.5) / ts);

      var ped = [];
      for (var gz = gz0; gz <= gz1; gz++) {
        for (var gx = gx0; gx <= gx1; gx++) {
          var cx = gx * ts, cz = gz * ts;
          if (Math.hypot(cx - lx, cz - lz) > rAtivo + ts * 0.68) continue;
          var ch = gx + '_' + gz;
          if (!tilesEdSet.has(ch) && !tilesEstSet.has(ch)) continue;
          var ex = tileCache.get(ch);
          if (ex) { ex.uso = quadro; continue; }
          ped.push({ ch: ch, gx: gx, gz: gz, d: Math.hypot(cx - lx, cz - lz) });
        }
      }
      ped.sort(function (a, b) { return a.d - b.d; });
      for (var i = 0; i < ped.length && baixando < SIMULT_TILES; i++) {
        carregaTile(ped[i].ch, ped[i].gx, ped[i].gz);
      }
      limpaTiles();
    },
    desenha: function (R, gl2) {
      if (!visivel || !basePronta || distCam > maxDist) return;
      var tris = 0, ativos = 0;

      if (parqMesh && !(usaSatFn && usaSatFn())) {
        gl2.activeTexture(gl2.TEXTURE2);
        R.usa(pParq);
        gl2.uniform1f(pParq.u.uCurv, 1.0);
        gl2.bindVertexArray(parqMesh.vao);
        gl2.drawElements(gl2.TRIANGLES, parqMesh.nIdx, gl2.UNSIGNED_INT, 0);
        R.conta(parqMesh.nIdx, 1);
        tris += parqMesh.nTri;
      }

      if (estPrincMesh) {
        gl2.enable(gl2.POLYGON_OFFSET_FILL);
        gl2.polygonOffset(-1.5, -2.5);
        R.usa(pEst);
        gl2.uniform1f(pEst.u.uCurv, 1.0);
        gl2.bindVertexArray(estPrincMesh.vao);
        gl2.drawElements(gl2.TRIANGLES, estPrincMesh.nIdx, gl2.UNSIGNED_INT, 0);
        R.conta(estPrincMesh.nIdx, 1);
        tris += estPrincMesh.nTri;
        gl2.disable(gl2.POLYGON_OFFSET_FILL);
      }

      function preparaPbrEd(gl2) {
        gl2.activeTexture(gl2.TEXTURE5); gl2.bindTexture(gl2.TEXTURE_2D, pbrCidade.albedo);
        gl2.activeTexture(gl2.TEXTURE6); gl2.bindTexture(gl2.TEXTURE_2D, pbrCidade.normal);
        gl2.activeTexture(gl2.TEXTURE7); gl2.bindTexture(gl2.TEXTURE_2D, pbrCidade.rough);
        gl2.activeTexture(gl2.TEXTURE2);
        R.usa(pEd);
        gl2.uniform1f(pEd.u.uTemPbr, pbrCidade.pronto ? 1.0 : 0.0);
        gl2.uniform1f(pEd.u.uCurv, 1.0);
      }

      var ts = meta ? (meta.tile_size || 2000) : 2000;
      var limTile = raioEfetivo() + ts * 0.68;
      tileCache.forEach(function (tc) {
        if (!tc.pronto || tc.uso !== quadro) return;
        var tdx = (ox0 + tc.gx * ts) - camX, tdz = (oz0 + tc.gz * ts) - camZ;
        if (Math.hypot(tdx, tdz) > limTile) return;
        ativos++;
        var projF = tdx * camFwdX + tdz * camFwdZ;
        var projR = Math.abs(tdx * (-camFwdZ) + tdz * camFwdX);
        if (projF < -ts * 0.75 || projR > Math.max(0, projF) * 1.45 + ts * 0.80) return;
        if (tc.meshEst) {
          gl2.enable(gl2.POLYGON_OFFSET_FILL);
          gl2.polygonOffset(-1.5, -2.5);
          R.usa(pEst);
          gl2.uniform1f(pEst.u.uCurv, 1.0);
          gl2.bindVertexArray(tc.meshEst.vao);
          gl2.drawElements(gl2.TRIANGLES, tc.meshEst.nIdx, gl2.UNSIGNED_INT, 0);
          R.conta(tc.meshEst.nIdx, 1);
          tris += tc.meshEst.nTri;
          gl2.disable(gl2.POLYGON_OFFSET_FILL);
        }
        if (tc.meshEd) {
          preparaPbrEd(gl2);
          gl2.bindVertexArray(tc.meshEd.vao);
          gl2.drawElements(gl2.TRIANGLES, tc.meshEd.nIdx, gl2.UNSIGNED_INT, 0);
          R.conta(tc.meshEd.nIdx, 1);
          tris += tc.meshEd.nTri;
        }
      });

      /* Skyline macro para areas fora dos blocos locais carregados (sem z-fighting sobre tiles ativos) */
      if (macroMesh && ((ativos === 0 && camAgl >= 35) || distCam > raioStream * 1.15)) {
        gl2.enable(gl2.POLYGON_OFFSET_FILL);
        gl2.polygonOffset(2.0, 2.0);
        preparaPbrEd(gl2);
        gl2.bindVertexArray(macroMesh.vao);
        gl2.drawElements(gl2.TRIANGLES, macroMesh.nIdx, gl2.UNSIGNED_INT, 0);
        R.conta(macroMesh.nIdx, 1);
        tris += macroMesh.nTri;
        gl2.disable(gl2.POLYGON_OFFSET_FILL);
      }

      estado.tilesAtivos = ativos;
      estado.triVisiveis = tris;
      gl2.bindVertexArray(null);
    }
  };
}

/** Malha unica de rodovias estaduais e federais de Roraima (BR-174, BR-401, etc.). */
export async function criaRodoviasEstado(gl, opc) {
  var pEst = criaPrograma(gl, 'rodovias_est2', { vs: EST2_VS, fs: EST2_FS });
  var raw = await buscaBin(opc.url);
  var mesh = null, visivel = opc.visivel !== false;
  var passoMax = opc.passoMax || 60.0;
  function build() {
    if (!raw) return;
    var parsed = parseEST2(raw, 0, 0, opc.alturaFn, opc.ignoraViaFn || opc.ignoraPonteFn, opc.aguaFn || null, passoMax);
    liberaMalha(gl, mesh);
    mesh = parsed ? sobeVBO(gl, parsed, ATTR_EST2) : null;
  }
  build();
  return {
    defineVisivel: function (v) { visivel = !!v; },
    reancora: function () { build(); },
    desenha: function (R, gl2) {
      if (!visivel || !mesh) return;
      gl2.enable(gl2.POLYGON_OFFSET_FILL);
      gl2.polygonOffset(-1.5, -2.5);
      R.usa(pEst);
      gl2.uniform1f(pEst.u.uCurv, 1.0);
      gl2.bindVertexArray(mesh.vao);
      gl2.drawElements(gl2.TRIANGLES, mesh.nIdx, gl2.UNSIGNED_INT, 0);
      R.conta(mesh.nIdx, 1);
      gl2.bindVertexArray(null);
      gl2.disable(gl2.POLYGON_OFFSET_FILL);
    }
  };
}
