/* gl/modelos_glb.js — Carregador e renderizador WebGL2 PBR nativo de arquivos .glb (glTF 2.0)
   Suporta POSITION, NORMAL, TEXCOORD_0, baseColorTexture, normalTexture, metallicRoughnessTexture
   e descompressao EXT_meshopt_compression via vendor/meshopt_decoder.mjs. */
import { criaPrograma, bufferEstatico } from './nucleo.js';
import { MeshoptDecoder } from '../../../vendor/meshopt_decoder.mjs';

var R_TERRA = 6371000.0;
var COMP_SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
var COMP_N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

var GLB_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
uniform highp vec4 uAnchor; /* x, y, z no mundo; w = escala */
uniform highp vec2 uYaw;    /* cos(yaw), sin(yaw) */
out highp vec2 vUv;
out mediump vec3 vNorm;
out mediump vec3 vV;
out mediump float vFog;
out mediump float vSn;
void main() {
  vec3 p = aPos * uAnchor.w;
  float rx = p.x * uYaw.x + p.z * uYaw.y;
  float rz = -p.x * uYaw.y + p.z * uYaw.x;
  vec3 absPos = vec3(uAnchor.x + rx, uAnchor.y + p.y, uAnchor.z + rz);
  vec3 w = absPos - uOrg.xyz;
  vec2 rel = w.xz - uCam.xz;
  w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};

  vec3 n = normalize(vec3(
    aNorm.x * uYaw.x + aNorm.z * uYaw.y,
    aNorm.y,
    -aNorm.x * uYaw.y + aNorm.z * uYaw.x
  ));
  vUv = aUv;
  vNorm = n;
  vV = normalize(uCam.xyz - w);
  vFog = nevoaD(length(uCam.xyz - w));
  vSn = sombraN(w);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var GLB_FS = `
in highp vec2 vUv;
in mediump vec3 vNorm;
in mediump vec3 vV;
in mediump float vFog;
in mediump float vSn;
uniform sampler2D uBaseTex;
uniform sampler2D uMrTex;
uniform mediump vec4 uBaseCor;
uniform mediump float uTemBase;
uniform mediump float uTemMr;
void main() {
  vec4 tex = uTemBase > 0.5 ? texture(uBaseTex, vUv) : vec4(1.0);
  vec3 albedo = tex.rgb * uBaseCor.rgb;
  float rough = uTemMr > 0.5 ? texture(uMrTex, vUv).g : 0.68;
  vec3 N = normalize(vNorm);
  vec3 V = normalize(vV);
  float ndl = max(dot(N, uSol.xyz), 0.0);
  vec3 solTint = mix(vec3(1.16, 0.62, 0.34), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  float solVis = ndl * (1.0 - uNuvens * uNuvens * 0.55) * vSn * 0.94;
  vec3 H = normalize(uSol.xyz + V);
  float shin = mix(84.0, 8.0, rough * rough);
  float spec = pow(max(dot(N, H), 0.0), shin) * mix(0.65, 0.05, rough) * smoothstep(0.04, 0.25, uSol.y) * vSn;
  vec3 col = (albedo * (solVis * solTint + ambTint * 0.56) + solTint * spec * 0.45) * uBrilho;
  o = vec4(mix(col, uFogCor.rgb, vFog), 1.0);
}`;

function parseGLBBinario(buf) {
  var dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB invalido');
  var off = 12, gltf = null, bin = null;
  while (off < buf.byteLength) {
    var len = dv.getUint32(off, true);
    var typ = dv.getUint32(off + 4, true);
    var slice = new Uint8Array(buf, off + 8, len);
    if (typ === 0x4E4F534A) gltf = JSON.parse(new TextDecoder().decode(slice));
    else if (typ === 0x004E4942) bin = slice;
    off += 8 + len;
  }
  return { gltf: gltf, bin: bin };
}

async function extraiAccessorFloat(gltf, bin, idx) {
  var acc = gltf.accessors[idx];
  var bv = gltf.bufferViews[acc.bufferView];
  var ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
  var src = bin;
  var base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  var stride = bv.byteStride || 0;
  var nComp = COMP_N[acc.type];
  var compSz = COMP_SZ[acc.componentType];

  if (ext) {
    await MeshoptDecoder.ready;
    var raw = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
    src = MeshoptDecoder.decodeGltfBuffer(ext.count, ext.byteStride, raw, ext.mode || 'ATTRIBUTES', ext.filter || 'NONE');
    base = acc.byteOffset || 0;
    stride = ext.byteStride;
  }
  if (!stride) stride = compSz * nComp;

  var dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  var out = acc.componentType === 5126 ? new Float32Array(acc.count * nComp) : new Uint32Array(acc.count * nComp);
  for (var i = 0; i < acc.count; i++) {
    var row = base + i * stride;
    for (var k = 0; k < nComp; k++) {
      var p = row + k * compSz;
      if (acc.componentType === 5126) out[i * nComp + k] = dv.getFloat32(p, true);
      else if (acc.componentType === 5125) out[i * nComp + k] = dv.getUint32(p, true);
      else if (acc.componentType === 5123) out[i * nComp + k] = dv.getUint16(p, true);
      else if (acc.componentType === 5121) out[i * nComp + k] = dv.getUint8(p);
    }
  }
  return out;
}

async function carregaTexGLB(gl, gltf, bin, texInfo) {
  if (!texInfo || !gltf.textures || !gltf.images) return null;
  var texObj = gltf.textures[texInfo.index];
  if (!texObj || texObj.source == null) return null;
  var imgDef = gltf.images[texObj.source];
  if (!imgDef || imgDef.bufferView == null) return null;
  var bv = gltf.bufferViews[imgDef.bufferView];
  var bytes = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  var blob = new Blob([bytes], { type: imgDef.mimeType || 'image/png' });
  var bmp = await createImageBitmap(blob);
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  bmp.close();
  return t;
}

export async function criaModelosGLB(gl, opc) {
  var p = criaPrograma(gl, 'modelos_glb_pbr', { vs: GLB_VS, fs: GLB_FS });
  var relevo = opc.relevo;
  var qualidade = opc.qualidade || 'estudio';
  var baseDir = opc.manifestoUrl.replace(/[^/]+$/, '');
  var itens = [];

  try {
    var rm = await fetch(opc.manifestoUrl, { cache: 'no-cache' });
    if (!rm.ok) return { total: 0, reancora: function () {}, desenha: function () {} };
    var man = await rm.json();
    var lista = Array.isArray(man.modelos) ? man.modelos : [];
    for (var i = 0; i < lista.length; i++) {
      var m = lista[i];
      var arq = qualidade === 'toque' ? (m.arquivo_toque || m.arquivo_estudio) : (m.arquivo_estudio || m.arquivo_toque);
      if (!arq) continue;
      var rb = await fetch(baseDir + arq);
      if (!rb.ok) continue;
      var parsed = parseGLBBinario(await rb.arrayBuffer());
      var prim = parsed.gltf.meshes && parsed.gltf.meshes[0] && parsed.gltf.meshes[0].primitives[0];
      if (!prim) continue;

      var pos = await extraiAccessorFloat(parsed.gltf, parsed.bin, prim.attributes.POSITION);
      var nrm = prim.attributes.NORMAL != null ? await extraiAccessorFloat(parsed.gltf, parsed.bin, prim.attributes.NORMAL) : new Float32Array(pos.length);
      var uv = prim.attributes.TEXCOORD_0 != null ? await extraiAccessorFloat(parsed.gltf, parsed.bin, prim.attributes.TEXCOORD_0) : new Float32Array((pos.length / 3) * 2);
      var idx = prim.indices != null ? await extraiAccessorFloat(parsed.gltf, parsed.bin, prim.indices) : null;

      var minY = 1e9, maxY = -1e9;
      for (var k = 1; k < pos.length; k += 3) {
        if (pos[k] < minY) minY = pos[k];
        if (pos[k] > maxY) maxY = pos[k];
      }
      var spanY = Math.max(1e-3, maxY - minY);
      for (var k2 = 1; k2 < pos.length; k2 += 3) pos[k2] -= minY;
      var esc = (m.altura_m || 10.0) / spanY;

      var vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      bufferEstatico(gl, gl.ARRAY_BUFFER, pos);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      bufferEstatico(gl, gl.ARRAY_BUFFER, nrm);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      bufferEstatico(gl, gl.ARRAY_BUFFER, uv);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
      var nIdx = 0;
      if (idx) {
        var idxU32 = idx instanceof Uint32Array ? idx : new Uint32Array(idx);
        bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, idxU32);
        nIdx = idxU32.length;
      }
      gl.bindVertexArray(null);

      var mat = (prim.material != null && parsed.gltf.materials) ? parsed.gltf.materials[prim.material] : {};
      var pbr = mat.pbrMetallicRoughness || {};
      var baseTex = await carregaTexGLB(gl, parsed.gltf, parsed.bin, pbr.baseColorTexture);
      var mrTex = await carregaTexGLB(gl, parsed.gltf, parsed.bin, pbr.metallicRoughnessTexture);
      var xy = relevo.paraMetros(m.lon, m.lat);

      itens.push({
        id: m.id,
        x: xy[0],
        z: xy[1],
        yOff: m.y_offset || 0,
        y: relevo.altura(xy[0], xy[1]) + (m.y_offset || 0),
        escala: esc,
        yawRad: (m.yaw_deg || 0) * Math.PI / 180,
        vao: vao,
        nIdx: nIdx,
        nVtx: (pos.length / 3) | 0,
        baseTex: baseTex,
        mrTex: mrTex,
        baseCor: pbr.baseColorFactor || [1, 1, 1, 1]
      });
    }
  } catch (e) {}

  return {
    total: itens.length,
    reancora: function () {
      for (var i = 0; i < itens.length; i++) {
        itens[i].y = relevo.altura(itens[i].x, itens[i].z) + itens[i].yOff;
      }
    },
    desenha: function (R, gl2, pose) {
      if (!itens.length) return;
      R.usa(p);
      gl2.uniform1i(p.u.uBaseTex, 5);
      gl2.uniform1i(p.u.uMrTex, 6);
      for (var i = 0; i < itens.length; i++) {
        var it = itens[i];
        if (pose && Math.hypot(it.x - pose.x, it.z - pose.z) > 18000) continue;
        gl2.uniform4f(p.u.uAnchor, it.x, it.y, it.z, it.escala);
        gl2.uniform2f(p.u.uYaw, Math.cos(it.yawRad), Math.sin(it.yawRad));
        gl2.uniform4f(p.u.uBaseCor, it.baseCor[0], it.baseCor[1], it.baseCor[2], it.baseCor[3]);
        gl2.uniform1f(p.u.uTemBase, it.baseTex ? 1.0 : 0.0);
        gl2.uniform1f(p.u.uTemMr, it.mrTex ? 1.0 : 0.0);
        if (it.baseTex) { gl2.activeTexture(gl2.TEXTURE5); gl2.bindTexture(gl2.TEXTURE_2D, it.baseTex); }
        if (it.mrTex) { gl2.activeTexture(gl2.TEXTURE6); gl2.bindTexture(gl2.TEXTURE_2D, it.mrTex); }
        gl2.bindVertexArray(it.vao);
        if (it.nIdx > 0) {
          gl2.drawElements(gl2.TRIANGLES, it.nIdx, gl2.UNSIGNED_INT, 0);
          R.conta(it.nIdx, 1);
        } else {
          gl2.drawArrays(gl2.TRIANGLES, 0, it.nVtx);
          R.conta(it.nVtx, 1);
        }
      }
      gl2.bindVertexArray(null);
    }
  };
}
