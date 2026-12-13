/* gl/focos_estado.js — Fumaça volumétrica inclinada pelo vento + cicatriz/brasas no solo para os incêndios reais (INPE) no voo grande.
   Substitui inteiramente qualquer cone ou marcador artificial: apenas 2 draw calls instanciados (cicatriz no chão + colunas de fumaça). */
import { criaPrograma, bufferEstatico, bufferDinamico } from './nucleo.js';

var R_TERRA = 6371000.0;
var PUFFS_POR_FOCO = 18;
var REORDENA_S = 0.4;
var F_INST = 8; // 2 vec4 por puff

var SCAR_GRID = 8;

var SCAR_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aLocalUV;
layout(location=2) in vec2 aMeta; /* seed, destaque */
out mediump vec2 vQ;
out mediump float vSeed;
out mediump float vDest;
out mediump float vDist;
void main() {
  vec3 w = aPos - uOrg.xyz;
  vec2 rel = w.xz - uCam.xz;
  w.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  vQ = aLocalUV;
  vSeed = aMeta.x;
  vDest = aMeta.y;
  vDist = length(uCam.xyz - w);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var SCAR_FS = `
in mediump vec2 vQ;
in mediump float vSeed;
in mediump float vDest;
in mediump float vDist;
uniform sampler2D uRuido;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float n1 = texture(uRuido, vQ * 0.85 + vec2(vSeed * 7.3, vSeed * 3.1)).r;
  float n2 = texture(uRuido, vQ * 2.1 + vec2(uTempo * 0.015, vSeed * 5.7)).g;
  float rn = r + (n1 - 0.5) * 0.34;
  float scar = (1.0 - smoothstep(0.42, 0.86, rn)) * 0.72;
  float borda = exp(-pow((rn - 0.62) * 8.5, 2.0));
  float flick = 0.55 + 0.45 * sin(uTempo * 5.2 + vQ.x * 9.0 + vQ.y * 7.0 + vSeed * 20.0);
  float brasa = clamp(borda * smoothstep(0.54, 0.86, n2) * flick * (0.35 + 0.35 * vDest), 0.0, 0.65);
  float fadeD = 1.0 - smoothstep(22000.0, 68000.0, vDist);
  float alfa = clamp(scar * 0.58 + brasa * 0.70, 0.0, 0.78) * fadeD;
  if (alfa < 0.015) discard;
  vec3 carvao = vec3(0.055, 0.042, 0.036);
  vec3 fogo = mix(vec3(0.55, 0.14, 0.02), vec3(0.90, 0.38, 0.08), brasa);
  vec3 cor = mix(carvao, fogo, clamp(brasa * 1.25, 0.0, 1.0));
  o = vec4(mix(cor, uFogCor.rgb, nevoaD(vDist) * 0.45), alfa);
}`.replace('nevoaD(vDist)', '(1.0 - exp(-vDist / max(uFogMeia, 1000.0)))');

var FUMACA_VS = `
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 iPuff; /* x, yBase, z, raioBaseM */
layout(location=2) in vec4 iMeta; /* fase0, altMaxM, seed, destaque */
uniform vec2 uVentoDir;
out highp vec2 vQ;
out mediump float vS;
out mediump float vSeed;
out mediump float vDest;
out mediump float vDist;
out mediump vec3 vSolD;
void main() {
  float s = fract(iMeta.x + uTempo * (0.014 + 0.007 * iMeta.z));
  float h = iMeta.y * (0.14 * s + 0.86 * pow(s, 1.15));
  float vLen = max(length(uVentoDir), 0.2);
  vec2 wDir = uVentoDir / vLen;
  float facV = clamp(vLen / 5.5, 0.55, 1.85);
  float bend = (0.95 * h + 0.00045 * h * h) * (0.78 + 0.36 * iMeta.z) * facV;
  float sway = sin(uTempo * 0.26 + iMeta.z * 6.283 + s * 4.3) * (14.0 + 55.0 * s);
  vec3 c = vec3(
    iPuff.x + wDir.x * bend - wDir.y * sway,
    iPuff.y + h,
    iPuff.z + wDir.y * bend + wDir.x * sway
  ) - uOrg.xyz;
  vec2 rel = c.xz - uCam.xz;
  c.y -= dot(rel, rel) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  vec3 relC = c - uCam.xyz;
  float d = max(length(relC), 1.0);
  vec3 V = relC / d;
  vec3 Rt = cross(V, vec3(0.0, 1.0, 0.0));
  float lr = length(Rt);
  Rt = lr > 0.02 ? Rt / lr : uR.xyz / max(length(uR.xyz), 1e-4);
  vec3 Up = cross(Rt, V);
  float rad = iPuff.w * mix(0.28, 1.55, pow(s, 0.72)) * (0.80 + 0.38 * iMeta.z);
  vec3 w = c + (Rt * aQ.x + Up * aQ.y) * rad;
  vQ = aQ;
  vS = s;
  vSeed = iMeta.z;
  vDest = iMeta.w;
  vDist = d;
  vSolD = vec3(dot(Rt, uSol.xyz), dot(Up, uSol.xyz), dot(V, uSol.xyz));
  gl_Position = uVP * vec4(w, 1.0);
}`;

var FUMACA_FS = `
in highp vec2 vQ;
in mediump float vS;
in mediump float vSeed;
in mediump float vDest;
in mediump float vDist;
in mediump vec3 vSolD;
uniform sampler2D uRuido;
void main() {
  float q2 = dot(vQ, vQ);
  if (q2 > 1.0) discard;
  float t = sqrt(1.0 - q2);
  float e1 = texture(uRuido, vQ * 0.24 + vec2(vSeed * 5.7, -uTempo * 0.022)).b;
  float e2 = texture(uRuido, vQ * 0.58 + vec2(-uTempo * 0.017, vSeed * 3.1)).g;
  float ero = (e1 - 0.5) * 0.85 + (e2 - 0.5) * 0.52;
  float bordaR = pow(max(0.0, 1.0 - q2), 1.65);
  float dens = bordaR * (1.0 - smoothstep(0.55, 1.0, sqrt(q2)) * 0.45) - ero * 0.42 * bordaR;
  dens *= smoothstep(0.0, 0.14, vS) * (1.0 - smoothstep(0.58, 1.0, vS));
  if (dens <= 0.0) discard;
  float fadeD = 1.0 - smoothstep(140000.0, 320000.0, vDist);
  float a = (1.0 - exp(-dens * 2.3)) * (0.38 + 0.12 * vDest) * fadeD;
  if (a < 0.008) discard;
  float ns = vSolD.x * vQ.x + vSolD.y * vQ.y - vSolD.z * t;
  float fwd = pow(max(vSolD.z, 0.0), 5.0);
  float luz = clamp(0.56 + 0.44 * ns - ero * 0.22, 0.0, 1.0);
  vec3 solTint = mix(vec3(1.15, 0.54, 0.24), vec3(1.02, 0.97, 0.90), smoothstep(0.02, 0.30, uSol.y));
  vec3 fumBase = mix(vec3(0.14, 0.125, 0.115), vec3(0.70, 0.68, 0.67), smoothstep(0.08, 0.78, vS));
  vec3 corSombra = mix(uZen.rgb, uFogCor.rgb, 0.55) * mix(0.28, 0.62, vS);
  vec3 col = mix(corSombra, fumBase * solTint, luz) + solTint * fwd * (1.0 - t) * 0.45;
  float brasa = (1.0 - smoothstep(0.02, 0.20, vS)) * (0.40 + 0.60 * vDest);
  col += vec3(1.0, 0.34, 0.06) * brasa * 0.42 * (1.0 - vS * 3.0);
  float fogF = (1.0 - exp(-vDist / max(uFogMeia * 1.4, 15000.0))) * 0.72;
  col = mix(col * uBrilho, uFogCor.rgb, fogF);
  o = vec4(col, a);
}`;

function hash01(n) {
  var h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function criaFocosEstado(gl, itens, alturaFnInicial) {
  var P_SCAR = criaPrograma(gl, 'focos_scar', { vs: SCAR_VS, fs: SCAR_FS });
  var P_FUM = criaPrograma(gl, 'focos_fumaca', { vs: FUMACA_VS, fs: FUMACA_FS });

  var quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
  var nFocos = itens.length;

  // ---- Pass 1: malha 6x6 por foco ajustada à inclinação real do terreno (zero borda flutuando em morros)
  var vPerFoco = (SCAR_GRID + 1) * (SCAR_GRID + 1);
  var iPerFoco = SCAR_GRID * SCAR_GRID * 6;
  var scarVerts = new Float32Array(Math.max(1, nFocos * vPerFoco * 7));
  var scarIdx = new Uint16Array(Math.max(1, nFocos * iPerFoco));
  var nScarIdx = nFocos * iPerFoco;
  for (var fi = 0; fi < nFocos; fi++) {
    var vBase = fi * vPerFoco;
    var io = fi * iPerFoco;
    var pIdx = 0;
    for (var gz = 0; gz < SCAR_GRID; gz++) {
      for (var gx = 0; gx < SCAR_GRID; gx++) {
        var a = vBase + gz * (SCAR_GRID + 1) + gx;
        var b = a + 1;
        var c = a + (SCAR_GRID + 1);
        var d = c + 1;
        scarIdx[io + pIdx++] = a; scarIdx[io + pIdx++] = b; scarIdx[io + pIdx++] = c;
        scarIdx[io + pIdx++] = b; scarIdx[io + pIdx++] = d; scarIdx[io + pIdx++] = c;
      }
    }
  }

  function preencheMalhaCicatriz(altFn) {
    if (!nFocos) return;
    for (var i = 0; i < nFocos; i++) {
      var it = itens[i];
      var dest = it.destaque ? 1.0 : 0.0;
      var raio = it.raio || (dest ? 480 : 250);
      var seed = hash01(i * 19 + 3);
      var vOff = i * vPerFoco * 7;
      var cursor = 0;
      for (var gz = 0; gz <= SCAR_GRID; gz++) {
        var lz = (gz / SCAR_GRID) * 2.0 - 1.0;
        var wz = it.z + lz * raio;
        for (var gx = 0; gx <= SCAR_GRID; gx++) {
          var lx = (gx / SCAR_GRID) * 2.0 - 1.0;
          var wx = it.x + lx * raio;
          var wy = (altFn ? altFn(wx, wz) : it.y) + 1.2;
          scarVerts[vOff + cursor++] = wx;
          scarVerts[vOff + cursor++] = wy;
          scarVerts[vOff + cursor++] = wz;
          scarVerts[vOff + cursor++] = lx;
          scarVerts[vOff + cursor++] = lz;
          scarVerts[vOff + cursor++] = seed;
          scarVerts[vOff + cursor++] = dest;
        }
      }
    }
  }
  preencheMalhaCicatriz(alturaFnInicial || null);

  var vaoScar = gl.createVertexArray();
  gl.bindVertexArray(vaoScar);
  var bufScarV = bufferDinamico(gl, gl.ARRAY_BUFFER, scarVerts);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 28, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 28, 20);
  bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, scarIdx);
  gl.bindVertexArray(null);

  // ---- Pass 2: puffs de fumaça volumétrica
  var puffs = [];
  for (var f = 0; f < nFocos; f++) {
    var ev = itens[f];
    var d = ev.destaque ? 1.0 : 0.0;
    var rBase = ev.raioFumaca || (d ? 270 : 155);
    var altMax = ev.altura || (d ? 1500 : 820);
    for (var p = 0; p < PUFFS_POR_FOCO; p++) {
      var seed = hash01(f * 97 + p * 31 + 7);
      var fase0 = (p / PUFFS_POR_FOCO + (seed - 0.5) * 0.05 + 1.0) % 1.0;
      puffs.push({
        focoIdx: f,
        x: ev.x + (hash01(f * 41 + p * 13) - 0.5) * rBase * 0.35,
        y: ev.y,
        z: ev.z + (hash01(f * 53 + p * 17) - 0.5) * rBase * 0.35,
        r: rBase,
        fase0: fase0,
        altMax: altMax,
        seed: seed,
        dest: d
      });
    }
  }
  var nPuffs = puffs.length;
  var ordem = new Array(nPuffs);
  for (var oi = 0; oi < nPuffs; oi++) ordem[oi] = { d: 0, i: oi };
  var puffArrA = new Float32Array(nPuffs * 4);
  var puffArrB = new Float32Array(nPuffs * 4);
  for (var pi = 0; pi < nPuffs; pi++) {
    var pf = puffs[pi];
    puffArrA[pi * 4] = pf.x; puffArrA[pi * 4 + 1] = pf.y; puffArrA[pi * 4 + 2] = pf.z; puffArrA[pi * 4 + 3] = pf.r;
    puffArrB[pi * 4] = pf.fase0; puffArrB[pi * 4 + 1] = pf.altMax; puffArrB[pi * 4 + 2] = pf.seed; puffArrB[pi * 4 + 3] = pf.dest;
  }

  var vaoFum = gl.createVertexArray();
  gl.bindVertexArray(vaoFum);
  bufferEstatico(gl, gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  var bufPuffA = bufferDinamico(gl, gl.ARRAY_BUFFER, puffArrA);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
  var bufPuffB = bufferDinamico(gl, gl.ARRAY_BUFFER, puffArrB);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);

  var ventoDir = [-5.0, 1.5];
  var relogio = REORDENA_S;

  return {
    estado: { focos: nFocos, puffs: nPuffs },
    reancora: function (alturaFn) {
      if (!nFocos) return;
      for (var i = 0; i < nFocos; i++) {
        itens[i].y = alturaFn(itens[i].x, itens[i].z);
      }
      preencheMalhaCicatriz(alturaFn);
      for (var p = 0; p < nPuffs; p++) puffs[p].y = itens[puffs[p].focoIdx].y;
      gl.bindBuffer(gl.ARRAY_BUFFER, bufScarV);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, scarVerts);
      relogio = REORDENA_S;
    },
    atualiza: function (dt, pose, ventoVec) {
      if (ventoVec && ventoVec.length >= 2) {
        ventoDir[0] = ventoVec[0];
        ventoDir[1] = ventoVec[1];
      }
      if (!nPuffs || !pose) return;
      relogio += dt;
      if (relogio < REORDENA_S) return;
      relogio = 0;
      for (var i = 0; i < nPuffs; i++) {
        var pf = puffs[i];
        var dx = pf.x - pose.x, dy = pf.y + pf.altMax * 0.4 - pose.y, dz = pf.z - pose.z;
        ordem[i].i = i;
        ordem[i].d = dx * dx + dy * dy + dz * dz;
      }
      ordem.sort(function (a, b) { return b.d - a.d; });
      for (var k = 0; k < nPuffs; k++) {
        var p = puffs[ordem[k].i];
        puffArrA[k * 4] = p.x; puffArrA[k * 4 + 1] = p.y; puffArrA[k * 4 + 2] = p.z; puffArrA[k * 4 + 3] = p.r;
        puffArrB[k * 4] = p.fase0; puffArrB[k * 4 + 1] = p.altMax; puffArrB[k * 4 + 2] = p.seed; puffArrB[k * 4 + 3] = p.dest;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, bufPuffA);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, puffArrA);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufPuffB);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, puffArrB);
    },
    desenhaTransp: function (R, gl2) {
      if (!nFocos) return;
      gl2.activeTexture(gl2.TEXTURE2);
      gl2.enable(gl2.POLYGON_OFFSET_FILL);
      gl2.polygonOffset(-1.0, -2.0);
      R.usa(P_SCAR);
      gl2.bindVertexArray(vaoScar);
      gl2.drawElements(gl2.TRIANGLES, nScarIdx, gl2.UNSIGNED_SHORT, 0);
      R.conta(nScarIdx, 1);
      gl2.disable(gl2.POLYGON_OFFSET_FILL);

      R.usa(P_FUM);
      gl2.uniform2f(P_FUM.u.uVentoDir, ventoDir[0], ventoDir[1]);
      gl2.bindVertexArray(vaoFum);
      gl2.drawArraysInstanced(gl2.TRIANGLES, 0, 6, nPuffs);
      R.conta(6, nPuffs);

      gl2.bindVertexArray(null);
    }
  };
}
