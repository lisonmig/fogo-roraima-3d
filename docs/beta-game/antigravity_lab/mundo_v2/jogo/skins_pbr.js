/* jogo/skins_pbr.js — Carregador WebGL2 PBR glTF 2.0, carregador de texturas CC0 Poly Haven,
   gerador de skins táticas (Selva Amazônica, Lavrado Seco, Noturno Carbono, Clássico Oliva),
   Atlas PBR das 10 espécies da fauna brasileira (Diffuse + Normal Map) e geometrias orgânicas com UV. */

import { criaPrograma } from '../gl/nucleo.js';

export var SKINS_TATICAS = [
  { id: 'selva', nome: 'Selva Amazônica (Camuflagem BR)', desc: 'Padrão tático verde-mata, oliva e terra para infiltração na floresta.' },
  { id: 'lavrado', nome: 'Lavrado Seco (Roraima)', desc: 'Camuflagem savana palha, ocre e verde-seco para áreas abertas.' },
  { id: 'noturno', nome: 'Operações Noturnas (Carbono)', desc: 'Fibra de carbono fosca e grafite tático de baixa visibilidade.' },
  { id: 'classico', nome: 'Guardião Clássico (Oliva & Couro)', desc: 'Lona militar pesada verde-oliva com detalhes em couro marrom.' }
];

export var UN_DIF = 11;
export var UN_NOR = 13;
export var UN_ARM = 14;

var _modoMobile = false;
export function defineModoMobilePBR(ativo) { _modoMobile = !!ativo; }
export function modoMobilePBR() { return _modoMobile; }

var _glCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
var _cacheGltfRaw = Object.create(null);

function cacheDeGL(gl) {
  if (!gl || !_glCache) {
    return { tex: Object.create(null), mat: Object.create(null), gltf: Object.create(null), skins: Object.create(null) };
  }
  var c = _glCache.get(gl);
  if (!c) {
    c = { tex: Object.create(null), mat: Object.create(null), gltf: Object.create(null), skins: Object.create(null) };
    _glCache.set(gl, c);
  }
  return c;
}

// ---- Shaders PBR de Mundo (com UBO uCena, névoa, iluminação solar/noturna, normal mapping e ARM)
export var PBR_WORLD_VS = `
layout(location=0)in vec3 aP;
layout(location=1)in vec3 aN;
layout(location=2)in vec2 aU;
uniform highp mat4 uModel;
uniform highp vec3 uPosW;
out highp vec2 vUv;
out highp vec3 vW;
out mediump vec3 vN;
out mediump float vFog;
void main(){
  highp vec4 loc = uModel * vec4(aP, 1.0);
  highp vec3 absP = uPosW + loc.xyz;
  highp vec3 w = absP - uOrg.xyz;
  vUv = aU;
  vW = w;
  vN = normalize(mat3(uModel) * aN);
  vFog = nevoaD(length(uCam.xyz - w));
  gl_Position = uVP * vec4(w, 1.0);
}`;

export var PBR_WORLD_FS = `
in highp vec2 vUv;
in highp vec3 vW;
in mediump vec3 vN;
in mediump float vFog;
uniform sampler2D uDif;
uniform sampler2D uNor;
uniform sampler2D uArm;
uniform mediump vec4 uTint;      // rgb tint, a = emissivo
uniform mediump vec4 uAtlasUv;   // offset.xy, scale.zw
void main(){
  highp vec2 uv = vUv * uAtlasUv.zw + uAtlasUv.xy;
  vec4 dTex = texture(uDif, uv);
  vec3 albedo = dTex.rgb * dTex.rgb * uTint.rgb;
  vec3 arm = texture(uArm, uv).rgb; // R=AO, G=Roughness, B=Metallic
  float ao = mix(0.45, 1.0, arm.r);
  float rough = clamp(arm.g, 0.12, 0.96);
  float metal = arm.b;

  vec3 N = normalize(vN);
  vec3 dp1 = dFdx(vW), dp2 = dFdy(vW);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 T = dp1 * du2.y - dp2 * du1.y;
  float tl = length(T);
  if(tl > 1e-6){
    T /= tl;
    vec3 B = normalize(cross(N, T));
    vec3 tn = texture(uNor, uv).xyz * 2.0 - 1.0;
    N = normalize(T * tn.x + B * tn.y + N * tn.z);
  }

  vec3 L = normalize(uSol.xyz);
  vec3 V = normalize(uCam.xyz - vW);
  vec3 H = normalize(L + V);
  float ndl = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.001);
  float ndh = max(dot(N, H), 0.0);

  // Fresnel Schlick + Blinn-Phong energeticamente escalado pela rugosidade
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float shin = mix(128.0, 6.0, rough * rough);
  float spec = ((shin + 8.0) / 25.13) * pow(ndh, shin) * (1.0 - rough * 0.72);

  float solVis = (1.0 - uNuvens * 0.78) * max(uBrilho, 0.24);
  vec3 amb = mix(vec3(0.28, 0.34, 0.30), uZen.rgb * 0.75 + 0.15, N.y * 0.5 + 0.5) * ao * max(uBrilho, 0.28);
  vec3 dirL = (albedo * (1.0 - metal * 0.85) + F * spec) * ndl * solVis * 1.45;
  vec3 c = (albedo * amb + dirL) * uExposicao + albedo * uTint.a;

  float nt = 1.0 - smoothstep(0.2, 0.5, uBrilho);
  c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))) * vec3(0.62, 0.76, 1.0), nt * 0.75) * mix(1.0, 0.58, nt);
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  o = vec4(mix(sqrt(c), uFogCor.rgb, vFog), 1.0);
}`;

// ---- Shaders PBR de Viewmodel (1ª pessoa: suporte a molhado, lama, normal map e ARM)
export var PBR_VIEW_VS = `
layout(location=0)in vec3 aP;
layout(location=1)in vec3 aN;
layout(location=2)in vec2 aU;
uniform highp mat4 uMat;
uniform highp mat4 uProjV;
out highp vec2 vUv;
out highp vec3 vPosV;
out mediump vec3 vN;
out mediump vec3 vLoc;
void main(){
  highp vec4 p = uMat * vec4(aP, 1.0);
  vUv = aU;
  vPosV = p.xyz;
  vN = normalize(mat3(uMat) * aN);
  vLoc = aP;
  gl_Position = uProjV * p;
}`;

export var PBR_VIEW_FS = `
in highp vec2 vUv;
in highp vec3 vPosV;
in mediump vec3 vN;
in mediump vec3 vLoc;
uniform sampler2D uDif;
uniform sampler2D uNor;
uniform sampler2D uArm;
uniform mediump vec3 uCor;
uniform mediump float uMolhado;
uniform mediump float uLama;
uniform mediump float uEmissivo;
uniform mediump float uLanterna;
uniform mediump vec2 uUvEsc;
void main(){
  highp vec2 uv = vUv * uUvEsc;
  vec4 dTex = texture(uDif, uv);
  vec3 albedo = dTex.rgb * dTex.rgb * uCor;
  vec3 arm = texture(uArm, uv).rgb;
  float ao = mix(0.5, 1.0, arm.r);
  float rough = clamp(arm.g * mix(1.0, 0.35, uMolhado), 0.08, 0.95);
  float metal = arm.b;

  // Sujeira de lama orgânica
  float rL = fract(sin(dot(floor(uv * 28.0), vec2(12.9898, 78.233))) * 43758.5453);
  float kLama = clamp(uLama * (0.4 + 0.85 * rL), 0.0, 0.88);
  albedo = mix(albedo, vec3(0.06, 0.032, 0.015), kLama);
  albedo *= mix(1.0, 0.62, uMolhado);

  vec3 N = normalize(vN);
  vec3 dp1 = dFdx(vPosV), dp2 = dFdy(vPosV);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 T = dp1 * du2.y - dp2 * du1.y;
  float tl = length(T);
  if(tl > 1e-6){
    T /= tl;
    vec3 B = normalize(cross(N, T));
    vec3 tn = texture(uNor, uv).xyz * 2.0 - 1.0;
    N = normalize(T * tn.x + B * tn.y + N * tn.z);
  }

  vec3 L = normalize(vec3(0.42, 0.84, 0.45));
  vec3 V = normalize(-vPosV);
  vec3 H = normalize(L + V);
  float ndl = max(dot(N, L), 0.0);
  float ndh = max(dot(N, H), 0.0);

  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float shin = mix(110.0, 8.0, rough * rough);
  float spec = ((shin + 8.0) / 25.13) * pow(ndh, shin) * (1.0 - rough * 0.68) + uMolhado * 0.14;

  float luz = max(0.28, uBrilho * uExposicao) + uLanterna * 0.45;
  vec3 amb = vec3(0.36 + 0.24 * (N.y * 0.5 + 0.5)) * ao;
  vec3 c = (albedo * (amb + ndl * (1.0 - metal * 0.65) * 0.95) + F * spec * 1.15) * luz + uCor * uEmissivo;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  o = vec4(sqrt(c), 1.0);
}`;

function sobeTex2D(gl, source, linear) {
  gl.activeTexture(gl.TEXTURE14);
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.activeTexture(gl.TEXTURE0);
  return t;
}

export function criaTexturaSolida(gl, r, g, b, a) {
  gl.activeTexture(gl.TEXTURE14);
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);
  return t;
}

async function decodificaImagemBlob(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch (_) {}
  }
  return await new Promise(function (resolve, reject) {
    var img = new Image();
    var objUrl = URL.createObjectURL(blob);
    img.onload = function () { URL.revokeObjectURL(objUrl); resolve(img); };
    img.onerror = function (err) { URL.revokeObjectURL(objUrl); reject(err || new Error('Falha ao decodificar imagem')); };
    img.src = objUrl;
  });
}

function sobeImagemComEscala(gl, imgSrc) {
  var maxDim = _modoMobile ? 512 : 1024;
  var w = imgSrc.width || 1, h = imgSrc.height || 1;
  if (_modoMobile && (w > maxDim || h > maxDim)) {
    var esc = maxDim / Math.max(w, h);
    var cw = Math.max(1, Math.round(w * esc));
    var ch = Math.max(1, Math.round(h * esc));
    var cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;
    cv.getContext('2d').drawImage(imgSrc, 0, 0, cw, ch);
    return sobeTex2D(gl, cv);
  }
  return sobeTex2D(gl, imgSrc);
}

async function carregaImagemTex(gl, url) {
  var cache = cacheDeGL(gl);
  if (cache.tex[url]) return cache.tex[url];
  var prom = (async function () {
    var r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status + ' em ' + url);
    var imgSrc = await decodificaImagemBlob(await r.blob());
    try {
      return sobeImagemComEscala(gl, imgSrc);
    } finally {
      if (imgSrc && typeof imgSrc.close === 'function') imgSrc.close();
    }
  })().catch(function (err) {
    delete cache.tex[url];
    throw err;
  });
  cache.tex[url] = prom;
  return prom;
}

/**
 * Carrega conjunto de texturas PBR (diff, nor, arm) de uma pasta local (com cache por contexto GL).
 */
export async function carregaMaterialPBR(gl, baseUrl) {
  var cache = cacheDeGL(gl);
  if (cache.mat[baseUrl]) return cache.mat[baseUrl];
  var prom = Promise.all([
    carregaImagemTex(gl, baseUrl + 'diff.jpg'),
    carregaImagemTex(gl, baseUrl + 'nor.jpg').catch(function () { return null; }),
    carregaImagemTex(gl, baseUrl + 'arm.jpg').catch(function () { return null; })
  ]).then(function (res) {
    return { dif: res[0], nor: res[1], arm: res[2] };
  }).catch(function (err) {
    delete cache.mat[baseUrl];
    throw err;
  });
  cache.mat[baseUrl] = prom;
  return prom;
}

// ---- Utilitário matemático para matrizes de nós glTF
function mat4FromNode(node) {
  if (node.matrix) return new Float32Array(node.matrix);
  var t = node.translation || [0, 0, 0];
  var q = node.rotation || [0, 0, 0, 1];
  var s = node.scale || [1, 1, 1];
  var x = q[0], y = q[1], z = q[2], w = q[3];
  var x2 = x + x, y2 = y + y, z2 = z + z;
  var xx = x * x2, xy = x * y2, xz = x * z2;
  var yy = y * y2, yz = y * z2, zz = z * z2;
  var wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float32Array([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1
  ]);
}

function mulMat4(a, b) {
  var o = new Float32Array(16);
  for (var c = 0; c < 4; c++) {
    for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

function leAccessor(gltf, bin, idx) {
  var acc = gltf.accessors[idx];
  var bv = gltf.bufferViews[acc.bufferView];
  var off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  var comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type] || 1;
  var ct = acc.componentType;
  var stride = bv.byteStride || 0;
  var Arr = ct === 5126 ? Float32Array : ct === 5123 ? Uint16Array : ct === 5125 ? Uint32Array : Uint8Array;
  var bpe = Arr.BYTES_PER_ELEMENT;
  if (!stride || stride === comps * bpe) {
    return new Arr(bin, off, acc.count * comps);
  }
  var out = new Arr(acc.count * comps);
  var dv = new DataView(bin);
  for (var i = 0; i < acc.count; i++) {
    var base = off + i * stride;
    for (var k = 0; k < comps; k++) {
      var p = base + k * bpe;
      out[i * comps + k] = ct === 5126 ? dv.getFloat32(p, true) : ct === 5123 ? dv.getUint16(p, true) : ct === 5125 ? dv.getUint32(p, true) : dv.getUint8(p);
    }
  }
  return out;
}

async function carregaGLTFBruto(gltfUrl) {
  if (_cacheGltfRaw[gltfUrl]) return _cacheGltfRaw[gltfUrl];
  var prom = (async function () {
    var res = await fetch(gltfUrl);
    if (!res.ok) throw new Error('glTF HTTP ' + res.status + ': ' + gltfUrl);
    var gltf = await res.json();
    var baseDir = gltfUrl.slice(0, gltfUrl.lastIndexOf('/') + 1);
    var binRes = await fetch(baseDir + gltf.buffers[0].uri);
    if (!binRes.ok) throw new Error('glTF bin HTTP ' + binRes.status + ': ' + gltfUrl);
    var binBuf = await binRes.arrayBuffer();
    return { gltf: gltf, binBuf: binBuf, baseDir: baseDir };
  })().catch(function (err) {
    delete _cacheGltfRaw[gltfUrl];
    throw err;
  });
  _cacheGltfRaw[gltfUrl] = prom;
  return prom;
}

/**
 * Carregador glTF 2.0 PBR para WebGL2 (com cache de JSON/binário, texturas e VAOs).
 * Normaliza posições pelo centro XZ e base Y=0 (ou centro 0,0,0) e retorna primitivas com VAO + texturas PBR.
 */
export async function carregaGLTF(gl, gltfUrl, opc) {
  opc = opc || {};
  var cache = cacheDeGL(gl);
  var cacheKey = gltfUrl + '|' + JSON.stringify(opc.incluirNos || '') + '|' + JSON.stringify(opc.excluirNos || '') + '|' + !!opc.baseZero + '|' + !!opc.normalizar;
  if (cache.gltf[cacheKey]) return cache.gltf[cacheKey];

  var prom = (async function () {
    var bruto = await carregaGLTFBruto(gltfUrl);
    var gltf = bruto.gltf, binBuf = bruto.binBuf, baseDir = bruto.baseDir;

    // Carrega texturas únicas do glTF (deduplicadas pelo cache de carregaImagemTex)
    var texCache = [];
    if (gltf.images) {
      texCache = await Promise.all(gltf.images.map(function (im) {
        return carregaImagemTex(gl, baseDir + im.uri).catch(function () { return null; });
      }));
    }

  var defNor = criaTexturaSolida(gl, 128, 128, 255, 255);
  var defArm = criaTexturaSolida(gl, 255, 180, 10, 255);
  var defDif = criaTexturaSolida(gl, 210, 210, 210, 255);

  function texDeIdx(tIdx, fallback) {
    if (tIdx == null || !gltf.textures || !gltf.textures[tIdx]) return fallback;
    var s = gltf.textures[tIdx].source;
    return texCache[s] || fallback;
  }

  var primsRaw = [];
  var minB = [1e9, 1e9, 1e9], maxB = [-1e9, -1e9, -1e9];

  var incluir = Array.isArray(opc.incluirNos) ? opc.incluirNos : null;
  var excluir = Array.isArray(opc.excluirNos) ? opc.excluirNos : null;

  function noPermitido(nome) {
    if (!nome) return !incluir;
    if (incluir && incluir.indexOf(nome) < 0) return false;
    if (excluir) {
      for (var i = 0; i < excluir.length; i++) {
        if (nome.indexOf(excluir[i]) >= 0) return false;
      }
    }
    return true;
  }

  function visitaNo(noIdx, matPai) {
    var no = gltf.nodes[noIdx];
    var mat = mulMat4(matPai, mat4FromNode(no));
    if (no.mesh != null && noPermitido(no.name)) {
      var mesh = gltf.meshes[no.mesh];
      // Normal matrix (assumindo escala uniforme ou invertendo)
      for (var p = 0; p < mesh.primitives.length; p++) {
        var pr = mesh.primitives[p];
        if (pr.attributes.POSITION == null) continue;
        var pos = leAccessor(gltf, binBuf, pr.attributes.POSITION);
        var nor = pr.attributes.NORMAL != null ? leAccessor(gltf, binBuf, pr.attributes.NORMAL) : null;
        var uv = pr.attributes.TEXCOORD_0 != null ? leAccessor(gltf, binBuf, pr.attributes.TEXCOORD_0) : null;
        var idx = pr.indices != null ? leAccessor(gltf, binBuf, pr.indices) : null;

        var nV = pos.length / 3;
        var posT = new Float32Array(nV * 3);
        var norT = new Float32Array(nV * 3);
        var uvT = new Float32Array(nV * 2);

        for (var i = 0; i < nV; i++) {
          var vx = pos[i * 3], vy = pos[i * 3 + 1], vz = pos[i * 3 + 2];
          var tx = mat[0] * vx + mat[4] * vy + mat[8] * vz + mat[12];
          var ty = mat[1] * vx + mat[5] * vy + mat[9] * vz + mat[13];
          var tz = mat[2] * vx + mat[6] * vy + mat[10] * vz + mat[14];
          posT[i * 3] = tx; posT[i * 3 + 1] = ty; posT[i * 3 + 2] = tz;
          if (tx < minB[0]) minB[0] = tx; if (tx > maxB[0]) maxB[0] = tx;
          if (ty < minB[1]) minB[1] = ty; if (ty > maxB[1]) maxB[1] = ty;
          if (tz < minB[2]) minB[2] = tz; if (tz > maxB[2]) maxB[2] = tz;

          if (nor) {
            var nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
            var rx = mat[0] * nx + mat[4] * ny + mat[8] * nz;
            var ry = mat[1] * nx + mat[5] * ny + mat[9] * nz;
            var rz = mat[2] * nx + mat[6] * ny + mat[10] * nz;
            var ln = Math.hypot(rx, ry, rz) || 1;
            norT[i * 3] = rx / ln; norT[i * 3 + 1] = ry / ln; norT[i * 3 + 2] = rz / ln;
          } else {
            norT[i * 3 + 1] = 1;
          }
          if (uv) { uvT[i * 2] = uv[i * 2]; uvT[i * 2 + 1] = uv[i * 2 + 1]; }
        }

        var matG = pr.material != null ? gltf.materials[pr.material] : null;
        var pbr = matG && matG.pbrMetallicRoughness ? matG.pbrMetallicRoughness : {};
        primsRaw.push({
          pos: posT, nor: norT, uv: uvT, idx: idx, nV: nV,
          dif: pbr.baseColorTexture ? texDeIdx(pbr.baseColorTexture.index, defDif) : defDif,
          norTex: matG && matG.normalTexture ? texDeIdx(matG.normalTexture.index, defNor) : defNor,
          arm: pbr.metallicRoughnessTexture ? texDeIdx(pbr.metallicRoughnessTexture.index, defArm) : defArm,
          cor: pbr.baseColorFactor ? pbr.baseColorFactor.slice(0, 3) : [1, 1, 1]
        });
      }
    }
    if (no.children) {
      for (var c = 0; c < no.children.length; c++) visitaNo(no.children[c], mat);
    }
  }

  var sc = gltf.scenes[gltf.scene || 0];
  var ident = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  for (var n = 0; n < sc.nodes.length; n++) visitaNo(sc.nodes[n], ident);

  var cx = (minB[0] + maxB[0]) * 0.5;
  var cy = opc.baseZero ? minB[1] : (minB[1] + maxB[1]) * 0.5;
  var cz = (minB[2] + maxB[2]) * 0.5;
  var ext = [maxB[0] - minB[0], maxB[1] - minB[1], maxB[2] - minB[2]];
  var maxDim = Math.max(ext[0], ext[1], ext[2]) || 1;
  var inv = opc.normalizar ? (1 / maxDim) : 1;

  var prims = primsRaw.map(function (p) {
    for (var i = 0; i < p.nV; i++) {
      p.pos[i * 3] = (p.pos[i * 3] - cx) * inv;
      p.pos[i * 3 + 1] = (p.pos[i * 3 + 1] - cy) * inv;
      p.pos[i * 3 + 2] = (p.pos[i * 3 + 2] - cz) * inv;
    }
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    var bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, p.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    var bn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bn); gl.bufferData(gl.ARRAY_BUFFER, p.nor, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    var bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu); gl.bufferData(gl.ARRAY_BUFFER, p.uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

    var tipoIdx = 0, nDraw = p.nV;
    if (p.idx) {
      var arrIdx = p.idx instanceof Uint32Array ? p.idx : new Uint16Array(p.idx);
      var bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arrIdx, gl.STATIC_DRAW);
      tipoIdx = arrIdx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      nDraw = arrIdx.length;
    }
    gl.bindVertexArray(null);
    return { vao: vao, nDraw: nDraw, tipoIdx: tipoIdx, dif: p.dif, nor: p.norTex, arm: p.arm, cor: p.cor };
  });

    return { prims: prims, ext: [ext[0] * inv, ext[1] * inv, ext[2] * inv], maxDim: maxDim };
  })().catch(function (err) {
    delete cache.gltf[cacheKey];
    throw err;
  });
  cache.gltf[cacheKey] = prom;
  return prom;
}

// ---- Geometrias Orgânicas Suavizadas com UV (Substitui cubos duros por cápsulas, cilindros e esferas)
function criaMalhaVAO(gl, pos, nor, uv, idx) {
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  var bn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bn); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nor), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  var bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  var arrI = new Uint16Array(idx);
  var bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arrI, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao: vao, nDraw: arrI.length, tipoIdx: gl.UNSIGNED_SHORT };
}

export function criaEsferaUV(gl, segs, aneis) {
  segs = segs || 16; aneis = aneis || 12;
  var pos = [], nor = [], uv = [], idx = [];
  for (var y = 0; y <= aneis; y++) {
    var v = y / aneis, phi = v * Math.PI;
    for (var x = 0; x <= segs; x++) {
      var u = x / segs, th = u * Math.PI * 2;
      var nx = Math.cos(th) * Math.sin(phi);
      var ny = Math.cos(phi);
      var nz = Math.sin(th) * Math.sin(phi);
      pos.push(nx * 0.5, ny * 0.5, nz * 0.5);
      nor.push(nx, ny, nz);
      uv.push(u, v);
    }
  }
  for (var j = 0; j < aneis; j++) {
    for (var i = 0; i < segs; i++) {
      var a = j * (segs + 1) + i, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return criaMalhaVAO(gl, pos, nor, uv, idx);
}

export function criaCapsulaUV(gl, segs) {
  segs = segs || 14;
  var pos = [], nor = [], uv = [], idx = [];
  var rings = 12;
  for (var j = 0; j <= rings; j++) {
    var t = j / rings; // 0..1 ao longo de Y [-0.5..0.5]
    var phi = t * Math.PI;
    var r = Math.sin(phi) * 0.5;
    var y = -0.5 + t;
    // Alarga meio como cápsula anatômica
    r = Math.pow(Math.sin(phi), 0.55) * 0.5;
    for (var i = 0; i <= segs; i++) {
      var u = i / segs, th = u * Math.PI * 2;
      var nx = Math.cos(th) * Math.sin(phi), ny = Math.cos(phi) * 0.5, nz = Math.sin(th) * Math.sin(phi);
      var ln = Math.hypot(nx, ny, nz) || 1;
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      nor.push(nx / ln, ny / ln, nz / ln);
      uv.push(u, t);
    }
  }
  for (var jj = 0; jj < rings; jj++) {
    for (var ii = 0; ii < segs; ii++) {
      var a = jj * (segs + 1) + ii, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return criaMalhaVAO(gl, pos, nor, uv, idx);
}

export function criaCaixaUV(gl) {
  var faces = [
    [[0, 0, 1], [-.5,-.5,.5], [.5,-.5,.5], [.5,.5,.5], [-.5,.5,.5]],
    [[0, 0,-1], [.5,-.5,-.5], [-.5,-.5,-.5], [-.5,.5,-.5], [.5,.5,-.5]],
    [[1, 0, 0], [.5,-.5,.5], [.5,-.5,-.5], [.5,.5,-.5], [.5,.5,.5]],
    [[-1,0, 0], [-.5,-.5,-.5], [-.5,-.5,.5], [-.5,.5,.5], [-.5,.5,-.5]],
    [[0, 1, 0], [-.5,.5,.5], [.5,.5,.5], [.5,.5,-.5], [-.5,.5,-.5]],
    [[0,-1, 0], [-.5,-.5,-.5], [.5,-.5,-.5], [.5,-.5,.5], [-.5,-.5,.5]]
  ];
  var uvs = [[0,0], [1,0], [1,1], [0,1]];
  var pos = [], nor = [], uv = [], idx = [];
  faces.forEach(function (f, fi) {
    var n = f[0], base = fi * 4;
    for (var k = 1; k <= 4; k++) {
      pos.push(f[k][0], f[k][1], f[k][2]);
      nor.push(n[0], n[1], n[2]);
      uv.push(uvs[k - 1][0], uvs[k - 1][1]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  return criaMalhaVAO(gl, pos, nor, uv, idx);
}

// ---- Gerador de Normal Map por Sobel a partir de Canvas Diffuse/Height
function normalMapDeCanvas(gl, srcCanvas, forca) {
  forca = forca || 2.4;
  var w = srcCanvas.width, h = srcCanvas.height;
  var data = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var g = c.getContext('2d');
  var out = g.createImageData(w, h);
  var lum = function (x, y) {
    x = (x + w) % w; y = (y + h) % h;
    var i = (y * w + x) * 4;
    return (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
  };
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var dx = (lum(x + 1, y) - lum(x - 1, y)) * forca;
      var dy = (lum(x, y + 1) - lum(x, y - 1)) * forca;
      var nx = -dx, ny = -dy, nz = 1;
      var ln = Math.hypot(nx, ny, nz) || 1;
      var o = (y * w + x) * 4;
      out.data[o] = Math.round(((nx / ln) * 0.5 + 0.5) * 255);
      out.data[o + 1] = Math.round(((ny / ln) * 0.5 + 0.5) * 255);
      out.data[o + 2] = Math.round(((nz / ln) * 0.5 + 0.5) * 255);
      out.data[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return sobeTex2D(gl, c);
}

function semeado(seed) {
  var s = seed >>> 0;
  return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Gera material PBR (Diffuse + Normal Map + ARM) para uma skin tática de uniforme/arma.
 */
export function geraSkinTaticaPBR(gl, idSkin) {
  var cache = cacheDeGL(gl);
  if (cache.skins[idSkin]) return cache.skins[idSkin];
  var sz = _modoMobile ? 256 : 512;
  var escSz = sz / 512;
  var c = document.createElement('canvas'); c.width = sz; c.height = sz;
  var g = c.getContext('2d');
  var r = semeado(idSkin === 'lavrado' ? 11 : idSkin === 'noturno' ? 22 : idSkin === 'classico' ? 33 : 44);

  var paletas = {
    selva: ['#263a21', ['#1c2d17', '#3c4f28', '#524028', '#152013', '#2e4829']],
    lavrado: ['#7b6c46', ['#594d30', '#96875a', '#485233', '#3b3322', '#a89668']],
    noturno: ['#1a1e21', ['#121518', '#252b30', '#2f363c', '#181b1e']],
    classico: ['#38462c', ['#2f3c24', '#405033', '#333f28']],
    sombra_rr: ['#222426', ['#16181a', '#2d3033', '#3a2d28', '#111214']]
  };
  var pal = paletas[idSkin] || paletas.selva;
  g.fillStyle = pal[0];
  g.fillRect(0, 0, sz, sz);

  if (idSkin === 'noturno') {
    // Trama de fibra de carbono
    for (var y = 0; y < sz; y += 8) {
      for (var x = 0; x < sz; x += 8) {
        g.fillStyle = ((x + y) / 8) % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.18)';
        g.fillRect(x, y, 8, 4);
      }
    }
  } else {
    // Manchas orgânicas de camuflagem
    var nManchas = idSkin === 'classico' ? 40 : 120;
    for (var i = 0; i < nManchas; i++) {
      g.fillStyle = pal[1][Math.floor(r() * pal[1].length)];
      g.beginPath();
      var cx = r() * sz, cy = r() * sz;
      var rx = (18 + r() * 52) * escSz, ry = (14 + r() * 44) * escSz;
      g.ellipse(cx, cy, rx, ry, r() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Micro-trama ripstop de tecido tático para gerar relevo realista no Normal Map
  g.strokeStyle = 'rgba(0,0,0,0.12)';
  g.lineWidth = 1;
  var stepK = _modoMobile ? 4 : 6;
  for (var k = 0; k < sz; k += stepK) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k, sz); g.stroke();
    g.beginPath(); g.moveTo(0, k); g.lineTo(sz, k); g.stroke();
  }

  var dif = sobeTex2D(gl, c);
  var nor = normalMapDeCanvas(gl, c, 2.8);
  var arm = criaTexturaSolida(gl, 240, idSkin === 'noturno' ? 140 : 215, idSkin === 'noturno' ? 45 : 5, 255);
  var skin = { dif: dif, nor: nor, arm: arm };
  cache.skins[idSkin] = skin;
  return skin;
}

/**
 * Gera Atlas 4x3 PBR para as 10 espécies da fauna brasileira (Diffuse + Normal Map).
 * Retorna { dif, nor, arm, mapaCel: { id -> [ox, oy, sx, sy] } }.
 */
export function geraAtlasFaunaPBR(gl) {
  var cols = 4, rows = 3, cw = _modoMobile ? 128 : 256, ch = _modoMobile ? 128 : 256;
  var escF = cw / 256;
  var c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * ch;
  var g = c.getContext('2d');
  var r = semeado(9001);

  var especies = ['onca', 'capivara', 'tamandua', 'veado', 'macaco', 'arara_tucano', 'jacare', 'cobra', 'insetos', 'peixe_anfibio'];
  var mapaCel = {};

  especies.forEach(function (id, idx) {
    var gx = (idx % cols) * cw, gy = Math.floor(idx / cols) * ch;
    mapaCel[id] = [gx / c.width, gy / c.height, cw / c.width, ch / c.height];

    g.save();
    g.beginPath(); g.rect(gx, gy, cw, ch); g.clip();

    if (id === 'onca') {
      g.fillStyle = '#cf9232'; g.fillRect(gx, gy, cw, ch);
      for (var i = 0; i < 65; i++) {
        var x = gx + r() * cw, y = gy + r() * ch, rad = (8 + r() * 11) * escF;
        g.strokeStyle = '#1b140d'; g.lineWidth = 3.5 * escF;
        g.beginPath(); g.arc(x, y, rad, 0.2, Math.PI * 1.85); g.stroke();
        g.fillStyle = '#8b5716'; g.beginPath(); g.arc(x, y, rad * 0.45, 0, Math.PI * 2); g.fill();
      }
    } else if (id === 'capivara') {
      g.fillStyle = '#6f5137'; g.fillRect(gx, gy, cw, ch);
      for (var i = 0; i < 600; i++) {
        g.strokeStyle = r() < 0.5 ? '#543c26' : '#856547';
        g.beginPath(); var px = gx + r() * cw, py = gy + r() * ch;
        g.moveTo(px, py); g.lineTo(px + 9 * escF, py + 2 * escF); g.stroke();
      }
    } else if (id === 'tamandua') {
      g.fillStyle = '#47403a'; g.fillRect(gx, gy, cw, ch);
      // Faixa diagonal branca e preta característica
      g.fillStyle = '#dfd9ce';
      g.beginPath(); g.moveTo(gx, gy + ch * 0.2); g.lineTo(gx + cw, gy + ch * 0.7); g.lineTo(gx + cw, gy + ch * 0.9); g.lineTo(gx, gy + ch * 0.4); g.fill();
      g.fillStyle = '#161412';
      g.beginPath(); g.moveTo(gx, gy + ch * 0.35); g.lineTo(gx + cw, gy + ch * 0.82); g.lineTo(gx + cw, gy + ch); g.lineTo(gx, gy + ch * 0.58); g.fill();
    } else if (id === 'veado') {
      g.fillStyle = '#a87442'; g.fillRect(gx, gy, cw, ch);
      g.fillStyle = '#e8dfd1'; g.fillRect(gx, gy + ch * 0.75, cw, ch * 0.25);
    } else if (id === 'macaco') {
      g.fillStyle = '#5c412a'; g.fillRect(gx, gy, cw, ch);
      g.fillStyle = '#241a12'; g.fillRect(gx, gy, cw, ch * 0.28);
    } else if (id === 'arara_tucano') {
      var grad = g.createLinearGradient(gx, gy, gx, gy + ch);
      grad.addColorStop(0, '#d92620');
      grad.addColorStop(0.55, '#f0be26');
      grad.addColorStop(1, '#1d5cd6');
      g.fillStyle = grad; g.fillRect(gx, gy, cw, ch);
      for (var p = 0; p < 120; p++) {
        g.strokeStyle = 'rgba(0,0,0,0.2)';
        g.beginPath(); var px2 = gx + r() * cw, py2 = gy + r() * ch;
        g.moveTo(px2, py2); g.lineTo(px2 + 12 * escF, py2 + 4 * escF); g.stroke();
      }
    } else if (id === 'jacare') {
      g.fillStyle = '#2c3824'; g.fillRect(gx, gy, cw, ch);
      var syJ = Math.max(8, Math.round(18 * escF)), sxJ = Math.max(10, Math.round(22 * escF));
      for (var yy = 0; yy < ch; yy += syJ) {
        for (var xx = 0; xx < cw; xx += sxJ) {
          g.fillStyle = ((xx + yy) % (syJ + sxJ) === 0) ? '#1c2416' : '#3a4a2e';
          g.fillRect(gx + xx + 1, gy + yy + 1, sxJ - 2, syJ - 2);
        }
      }
    } else if (id === 'cobra') {
      g.fillStyle = '#3f5729'; g.fillRect(gx, gy, cw, ch);
      for (var s = 0; s < 40; s++) {
        g.fillStyle = '#181c12';
        g.beginPath(); g.ellipse(gx + r() * cw, gy + r() * ch, 14 * escF, 10 * escF, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#8b8842';
        g.beginPath(); g.ellipse(gx + r() * cw, gy + r() * ch, 7 * escF, 5 * escF, 0, 0, Math.PI * 2); g.fill();
      }
    } else if (id === 'insetos') {
      g.fillStyle = '#1678e8'; g.fillRect(gx, gy, cw, ch);
      g.strokeStyle = '#0a1426'; g.lineWidth = Math.max(2, 4 * escF);
      g.strokeRect(gx + 6 * escF, gy + 6 * escF, cw - 12 * escF, ch - 12 * escF);
    } else {
      g.fillStyle = '#c4962b'; g.fillRect(gx, gy, cw, ch);
      for (var b = 0; b < 5; b++) {
        g.fillStyle = 'rgba(20,25,18,0.55)';
        g.fillRect(gx + b * 52 * escF, gy, 18 * escF, ch);
      }
    }
    g.restore();
  });

  var dif = sobeTex2D(gl, c);
  var nor = normalMapDeCanvas(gl, c, 3.0);
  var arm = criaTexturaSolida(gl, 240, 195, 10, 255);
  return { dif: dif, nor: nor, arm: arm, mapaCel: mapaCel };
}
