/* gl/infra3d.js — Camada WebGL2 pura de estradas e edificacoes reais (OpenStreetMap / Etapa G)
   para antigravity_lab/mundo_v2/ (compativel com gl.html de 4 km e estado.html de Roraima inteira).
   Inclui: telhados planos por componente (sem torcao em encostas), hierarquia vertical de vias (sem z-fighting)
   e mascara de ocupacao O(1) para impedir arvores dentro de casas e avenidas. */
import { criaPrograma, bufferEstatico } from './nucleo.js';

var R_TERRA = 6371000.0;
var MASK_N = 512;
var MASK_CEL = 18.0;
var MASK_MEIO = (MASK_N * MASK_CEL) * 0.5;

var ESTRADA_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; /* x = classe (0..5), y = flags (bit0=pavimentada, bit1=ponte) */
uniform float uCurv;
out highp vec2 vXZ;
out mediump vec3 vCor;
out mediump float vFog;
void main() {
  vXZ = aPos.xz;
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  float d = length(uCam.xyz - w);
  float cls = aMeta.x;
  float flg = aMeta.y;
  float pav = mod(flg, 2.0);
  float ponte = step(1.5, flg);
  vec3 corAsfalto = mix(vec3(0.15, 0.155, 0.165), vec3(0.24, 0.245, 0.255), step(1.5, cls));
  vec3 corTerra = uCurv > 0.5 ? vec3(0.34, 0.32, 0.29) : mix(vec3(0.56, 0.39, 0.25), vec3(0.49, 0.36, 0.24), step(4.5, cls));
  float usaAsf = max(pav, uCurv > 0.5 ? (1.0 - step(3.5, cls)) : (1.0 - step(2.5, cls)));
  vec3 base = mix(corTerra, corAsfalto, usaAsf);
  base = mix(base, vec3(0.42, 0.41, 0.39), ponte * 0.65);
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = clamp(uSol.y * 1.15 + 0.14, 0.0, 1.0) * (1.0 - uNuvens * uNuvens * 0.55) * sombraN(w);
  vCor = base * (solVis * solTint * 0.95 + ambTint * 0.46) * uBrilho;
  vFog = nevoaD(d);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var INFRA_FS = `
in highp vec2 vXZ;
in mediump vec3 vCor;
in mediump float vFog;
uniform highp vec3 uLim; /* ox, oz, meioLado (0 = sem corte) */
void main() {
  if (uLim.z > 0.0 && (abs(vXZ.x - uLim.x) > uLim.z || abs(vXZ.y - uLim.y) > uLim.z)) discard;
  o = vec4(mix(vCor, uFogCor.rgb, vFog), 1.0);
}`;

var EDIF_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; /* x = faceId (0=telhado, 1=parede), y = classe (0..4) */
uniform float uCurv;
out highp vec2 vXZ;
out mediump vec3 vCor;
out mediump float vFog;
void main() {
  vXZ = aPos.xz;
  vec3 w = aPos - uOrg.xyz;
  if (uCurv > 0.5) {
    vec2 rel = w.xz - uCam.xz;
    w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  }
  float d = length(uCam.xyz - w);
  float ehParede = step(0.5, aMeta.x);
  float cls = aMeta.y;
  float hLot = fract(sin(dot(floor(aPos.xz * 0.08), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 telhado = mix(vec3(0.50, 0.27, 0.19), vec3(0.62, 0.35, 0.23), hLot);
  if (cls > 1.5 && cls < 3.5) telhado = mix(vec3(0.52, 0.54, 0.57), vec3(0.64, 0.66, 0.68), hLot);
  else if (cls >= 3.5) telhado = mix(vec3(0.45, 0.46, 0.50), vec3(0.55, 0.57, 0.60), hLot);
  else if (cls > 0.5) telhado = mix(vec3(0.42, 0.37, 0.31), vec3(0.52, 0.46, 0.39), hLot);
  vec3 parede = mix(vec3(0.72, 0.69, 0.63), vec3(0.84, 0.80, 0.75), hLot);
  if (cls >= 2.5) parede = mix(vec3(0.65, 0.68, 0.72), vec3(0.76, 0.78, 0.81), hLot);
  vec3 base = mix(telhado, parede, ehParede);
  float faceF = mix(1.0, 0.74, ehParede);
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = clamp(uSol.y * 1.15 + 0.14, 0.0, 1.0) * (1.0 - uNuvens * uNuvens * 0.55) * sombraN(w);
  vCor = base * (solVis * solTint * 0.98 + ambTint * 0.48) * uBrilho * faceF;
  vFog = nevoaD(d);
  gl_Position = uVP * vec4(w, 1.0);
}`;

async function buscaBuffer(url) {
  try {
    var r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    return await r.arrayBuffer();
  } catch (e) { return null; }
}

function leHeader(dv) {
  if (dv.byteLength < 64) return null;
  var magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  var ver = dv.getUint16(4, true);
  var vtxCount = dv.getUint32(20, true);
  var idxCount = dv.getUint32(24, true);
  var vtxOffset = dv.getUint32(28, true);
  var idxOffset = dv.getUint32(32, true);
  var stride = dv.getUint8(36);
  return { magic: magic, ver: ver, vtxCount: vtxCount, idxCount: idxCount, vtxOffset: vtxOffset, idxOffset: idxOffset, stride: stride };
}

function sobeMalha(gl, vertsFloat, indicesU32) {
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var vbo = bufferEstatico(gl, gl.ARRAY_BUFFER, vertsFloat);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  var ebo = bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, indicesU32);
  gl.bindVertexArray(null);
  return { vao: vao, vbo: vbo, ebo: ebo, nIdx: indicesU32.length, nTri: indicesU32.length / 3 };
}

export function criaInfra3d(gl, opc) {
  var pEst = criaPrograma(gl, 'infra_estrada', { vs: ESTRADA_VS, fs: INFRA_FS });
  var pEd = criaPrograma(gl, 'infra_edif', { vs: EDIF_VS, fs: INFRA_FS });
  var ox0 = opc.offsetX || 0, oz0 = opc.offsetZ || 0;
  var curv = opc.curvatura ? 1.0 : 0.0;
  var meioLado = opc.lado ? (opc.lado * 0.5 - 0.5) : (curv < 0.5 ? 1999.5 : 0.0);
  var maxDist = opc.maxDist || 0;
  var visivel = opc.visivel !== false;
  var mEst = null, mEd = null, descartado = false;
  var estado = { pronto: false, estradasTri: 0, edifTri: 0, erro: '' };

  var estRaw = null, edRaw = null;
  var mask = new Uint8Array(MASK_N * MASK_N);
  var maskPreenchida = false;

  function marcaCelula(ix, iz) {
    if (ix < 0 || iz < 0 || ix >= MASK_N || iz >= MASK_N) return;
    mask[iz * MASK_N + ix] = 1;
  }
  function marcaPonto(wx, wz, pad) {
    var ix = Math.floor((wx - ox0 + MASK_MEIO) / MASK_CEL);
    var iz = Math.floor((wz - oz0 + MASK_MEIO) / MASK_CEL);
    for (var dz = -pad; dz <= pad; dz++) for (var dx = -pad; dx <= pad; dx++) marcaCelula(ix + dx, iz + dz);
  }
  function marcaSeg(x0, z0, x1, z1, pad) {
    var len = Math.hypot(x1 - x0, z1 - z0);
    if (len > 300) return;
    var steps = Math.max(1, Math.min(20, Math.ceil(len / 14)));
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      marcaPonto(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, pad);
    }
  }

  function constroiMalhas() {
    var altFn = opc.alturaFn;
    if (mEst) { gl.deleteVertexArray(mEst.vao); gl.deleteBuffer(mEst.vbo); gl.deleteBuffer(mEst.ebo); mEst = null; }
    if (mEd) { gl.deleteVertexArray(mEd.vao); gl.deleteBuffer(mEd.vbo); gl.deleteBuffer(mEd.ebo); mEd = null; }
    if (!maskPreenchida) mask.fill(0);

    if (estRaw) {
      var dv = new DataView(estRaw), h = leHeader(dv);
      if (h && h.magic === 'ESTR' && h.vtxCount > 0 && h.idxCount > 0 && h.stride === 8) {
        var vf = new Float32Array(h.vtxCount * 5);
        for (var i = 0; i < h.vtxCount; i++) {
          var off = h.vtxOffset + i * 8;
          var x = ox0 + dv.getInt16(off, true) * 0.1;
          var z = oz0 + dv.getInt16(off + 2, true) * 0.1;
          var cls = dv.getUint8(off + 5);
          var flg = dv.getUint16(off + 6, true);
          var ponte = (flg & 2) ? 1 : 0;
          var offVia = ponte ? 1.85 : (curv > 0.5 ? (cls <= 1 ? 1.15 : (cls <= 2 ? 0.96 : (cls <= 3 ? 0.78 : 0.62))) : 0.24);
          var y = altFn(x, z) + offVia;
          var k = i * 5;
          vf[k] = x; vf[k + 1] = y; vf[k + 2] = z; vf[k + 3] = cls; vf[k + 4] = flg;
        }
        var idxRaw = new Uint32Array(estRaw, h.idxOffset, h.idxCount);
        var idx = idxRaw;
        if (meioLado > 0) {
          var limE = meioLado + 4.0;
          var keepE = [];
          for (var te = 0; te + 2 < idxRaw.length; te += 3) {
            var iae = idxRaw[te] * 5, ibe = idxRaw[te + 1] * 5, ice = idxRaw[te + 2] * 5;
            var foraA = Math.abs(vf[iae] - ox0) > limE || Math.abs(vf[iae + 2] - oz0) > limE;
            var foraB = Math.abs(vf[ibe] - ox0) > limE || Math.abs(vf[ibe + 2] - oz0) > limE;
            var foraC = Math.abs(vf[ice] - ox0) > limE || Math.abs(vf[ice + 2] - oz0) > limE;
            if (foraA && foraB && foraC) continue;
            keepE.push(idxRaw[te], idxRaw[te + 1], idxRaw[te + 2]);
          }
          idx = new Uint32Array(keepE);
        }
        if (!maskPreenchida) {
          for (var ti = 0; ti < idx.length; ti += 3) {
            var a = idx[ti] * 5, b = idx[ti + 1] * 5, c = idx[ti + 2] * 5;
            marcaSeg(vf[a], vf[a + 2], vf[b], vf[b + 2], 1);
            marcaSeg(vf[b], vf[b + 2], vf[c], vf[c + 2], 1);
          }
        }
        mEst = idx.length ? sobeMalha(gl, vf, idx) : null;
        estado.estradasTri = mEst ? mEst.nTri : 0;
      }
    }

    if (edRaw) {
      var dv2 = new DataView(edRaw), h2 = leHeader(dv2);
      if (h2 && h2.magic === 'EDIF' && h2.vtxCount > 0 && h2.idxCount > 0 && h2.stride === 8) {
        var nV = h2.vtxCount;
        var idx2 = new Uint32Array(edRaw, h2.idxOffset, h2.idxCount);

        /* Union-find por componente para nivelar todo telhado horizontalmente sem torcao */
        var parent = new Int32Array(nV);
        for (var p = 0; p < nV; p++) parent[p] = p;
        function find(u) { while (parent[u] !== u) { parent[u] = parent[parent[u]]; u = parent[u]; } return u; }
        function unite(u, v) { var ru = find(u), rv = find(v); if (ru !== rv) parent[rv] = ru; }
        for (var t = 0; t < idx2.length; t += 3) {
          unite(idx2[t], idx2[t + 1]);
          unite(idx2[t], idx2[t + 2]);
        }

        var xs = new Float32Array(nV), zs = new Float32Array(nV);
        var hdms = new Int16Array(nV), faces = new Uint8Array(nV), clss = new Uint8Array(nV);
        var baseMax = new Float32Array(nV), baseMin = new Float32Array(nV);
        baseMax.fill(-1e9); baseMin.fill(1e9);

        for (var j = 0; j < nV; j++) {
          var off2 = h2.vtxOffset + j * 8;
          var x2 = ox0 + dv2.getInt16(off2, true) * 0.1;
          var z2 = oz0 + dv2.getInt16(off2 + 2, true) * 0.1;
          xs[j] = x2; zs[j] = z2;
          hdms[j] = dv2.getInt16(off2 + 4, true);
          faces[j] = dv2.getUint8(off2 + 6);
          clss[j] = dv2.getUint8(off2 + 7);
          var r = find(j), by = altFn(x2, z2);
          if (by > baseMax[r]) baseMax[r] = by;
          if (by < baseMin[r]) baseMin[r] = by;
        }

        var vf2 = new Float32Array(nV * 5);
        for (var j2 = 0; j2 < nV; j2++) {
          var r2 = find(j2), hdm = hdms[j2];
          var y2 = (hdm === 0)
            ? (baseMin[r2] - (curv > 0.5 ? 4.0 : 1.5))
            : (baseMax[r2] + (curv > 0.5 ? Math.max(4.5, hdm * 0.1 * 1.55) + 1.4 : hdm * 0.1));
          var k2 = j2 * 5;
          vf2[k2] = xs[j2]; vf2[k2 + 1] = y2; vf2[k2 + 2] = zs[j2];
          vf2[k2 + 3] = faces[j2]; vf2[k2 + 4] = clss[j2];
        }

        var idx2Raw = new Uint32Array(edRaw, h2.idxOffset, h2.idxCount);
        var idx2 = idx2Raw;
        if (meioLado > 0) {
          var limD = meioLado + 4.0;
          var keepD = [];
          for (var td = 0; td + 2 < idx2Raw.length; td += 3) {
            var iad = idx2Raw[td] * 5, ibd = idx2Raw[td + 1] * 5, icd = idx2Raw[td + 2] * 5;
            var foraA2 = Math.abs(vf2[iad] - ox0) > limD || Math.abs(vf2[iad + 2] - oz0) > limD;
            var foraB2 = Math.abs(vf2[ibd] - ox0) > limD || Math.abs(vf2[ibd + 2] - oz0) > limD;
            var foraC2 = Math.abs(vf2[icd] - ox0) > limD || Math.abs(vf2[icd + 2] - oz0) > limD;
            if (foraA2 && foraB2 && foraC2) continue;
            keepD.push(idx2Raw[td], idx2Raw[td + 1], idx2Raw[td + 2]);
          }
          idx2 = new Uint32Array(keepD);
        }

        if (!maskPreenchida) {
          for (var t2 = 0; t2 < idx2.length; t2 += 3) {
            var ia = idx2[t2], ib = idx2[t2 + 1], ic = idx2[t2 + 2];
            var xMin = Math.min(xs[ia], xs[ib], xs[ic]), xMax = Math.max(xs[ia], xs[ib], xs[ic]);
            var zMin = Math.min(zs[ia], zs[ib], zs[ic]), zMax = Math.max(zs[ia], zs[ib], zs[ic]);
            if (xMax - xMin > 250 || zMax - zMin > 250) continue;
            var ix0 = Math.floor((xMin - ox0 + MASK_MEIO) / MASK_CEL) - 1;
            var ix1 = Math.floor((xMax - ox0 + MASK_MEIO) / MASK_CEL) + 1;
            var iz0 = Math.floor((zMin - oz0 + MASK_MEIO) / MASK_CEL) - 1;
            var iz1 = Math.floor((zMax - oz0 + MASK_MEIO) / MASK_CEL) + 1;
            for (var mz = iz0; mz <= iz1; mz++) for (var mx = ix0; mx <= ix1; mx++) marcaCelula(mx, mz);
          }
        }
        mEd = idx2.length ? sobeMalha(gl, vf2, idx2) : null;
        estado.edifTri = mEd ? mEd.nTri : 0;
      }
    }
    maskPreenchida = true;
    estado.pronto = true;
  }

  async function carrega() {
    var base = opc.baseUrl.replace(/\/?$/, '/');
    var res = await Promise.all([buscaBuffer(base + 'estradas.bin'), buscaBuffer(base + 'edificacoes.bin')]);
    if (descartado) return;
    estRaw = res[0];
    edRaw = res[1];
    constroiMalhas();
  }

  var promessa = carrega().catch(function (e) { estado.erro = String(e && e.message || e); });
  var distCam = 0;

  return {
    estado: estado,
    pronto: promessa,
    ocupado: function (x, z) {
      if (!maskPreenchida) return false;
      var ix = Math.floor((x - ox0 + MASK_MEIO) / MASK_CEL);
      var iz = Math.floor((z - oz0 + MASK_MEIO) / MASK_CEL);
      if (ix < 0 || iz < 0 || ix >= MASK_N || iz >= MASK_N) return false;
      return mask[iz * MASK_N + ix] !== 0;
    },
    reancora: function () { if (!descartado && estado.pronto) constroiMalhas(); },
    defineVisivel: function (v) { visivel = !!v; },
    visivel: function () { return visivel; },
    atualiza: function (dt, pose) {
      if (pose && maxDist > 0) distCam = Math.hypot(pose.x - ox0, pose.z - oz0);
    },
    desenha: function (R, gl2) {
      if (!visivel || !estado.pronto) return;
      if (maxDist > 0 && distCam > maxDist) return;
      if (mEst) {
        gl2.enable(gl2.POLYGON_OFFSET_FILL);
        gl2.polygonOffset(-1.2, -2.0);
        R.usa(pEst);
        gl2.uniform1f(pEst.u.uCurv, curv);
        if (pEst.u.uLim) gl2.uniform3f(pEst.u.uLim, ox0, oz0, meioLado);
        gl2.bindVertexArray(mEst.vao);
        gl2.drawElements(gl2.TRIANGLES, mEst.nIdx, gl2.UNSIGNED_INT, 0);
        R.conta(mEst.nIdx, 1);
        gl2.disable(gl2.POLYGON_OFFSET_FILL);
      }
      if (mEd) {
        R.usa(pEd);
        gl2.uniform1f(pEd.u.uCurv, curv);
        if (pEd.u.uLim) gl2.uniform3f(pEd.u.uLim, ox0, oz0, meioLado);
        gl2.bindVertexArray(mEd.vao);
        gl2.drawElements(gl2.TRIANGLES, mEd.nIdx, gl2.UNSIGNED_INT, 0);
        R.conta(mEd.nIdx, 1);
      }
      gl2.bindVertexArray(null);
    },
    dispose: function () {
      descartado = true;
      [mEst, mEd].forEach(function (m) {
        if (!m) return;
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.vbo);
        gl.deleteBuffer(m.ebo);
      });
      mEst = null; mEd = null;
    }
  };
}
