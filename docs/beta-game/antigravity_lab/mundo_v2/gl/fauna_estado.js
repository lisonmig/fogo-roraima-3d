/* gl/fauna_estado.js — Fauna aérea leve em 1 único draw call instanciado para o voo sobre Roraima (estado.html).
   Bandos de garças brancas, araras vermelhas/azuis e gaviões planando e batendo asas em torno da câmera
   quando o usuário desce (agl < 1200 m), dando vida a qualquer pouso no estado. */
import { criaPrograma, bufferEstatico, bufferDinamico } from './nucleo.js';

var R_TERRA = 6371000.0;
var N_AVES = 64;
var N_VERTS = 12; // 4 triangulos por ave (corpo + asas esquerda/direita em V)

var VS = `
layout(location=0) in vec3 aPos;  /* x=asa (-1..1), y=0, z=comprimento (-1..1), aNormal/peso na asa */
layout(location=1) in vec4 iCentro; /* x0, y0, z0, raioOrbita */
layout(location=2) in vec4 iCor;    /* r, g, b, faseVel */
uniform float uAltFade;
out mediump vec3 vCor;
out mediump float vFog;
void main() {
  if (uAltFade <= 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float fase = iCor.a;
  float dirOrb = (fract(fase * 13.7) > 0.5) ? 1.0 : -1.0;
  float ang = fase * 6.283185 + dirOrb * uTempo * (0.14 + 0.06 * fract(fase * 7.3));
  float cA = cos(ang), sA = sin(ang);
  vec3 c = vec3(
    iCentro.x + cA * iCentro.w,
    iCentro.y + sin(uTempo * 0.45 + fase * 11.0) * 8.0,
    iCentro.z + sA * iCentro.w
  ) - uOrg.xyz;
  vec2 rc = c.xz - uCam.xz;
  c.y -= dot(rc, rc) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  float dc = length(uCam.xyz - c);
  if (dc < 22.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  /* tangente de voo horizontal */
  vec3 Fwd = normalize(vec3(-sA * dirOrb, 0.0, cA * dirOrb));
  vec3 Rt = vec3(-Fwd.z, 0.0, Fwd.x);

  /* batida de asa + pausas de planagem */
  float ciclo = fract(uTempo * 0.22 + fase * 5.3);
  float bat = smoothstep(0.0, 0.65, ciclo) * (1.0 - smoothstep(0.75, 1.0, ciclo));
  float wingY = sin(uTempo * (8.5 + 3.0 * fract(fase * 19.1)) + fase * 25.0) * abs(aPos.x) * (0.28 + 0.55 * bat);
  float esc = (1.65 + 1.15 * fract(fase * 31.7)) * smoothstep(22.0, 42.0, dc);
  float incl = 0.22 * dirOrb; /* inclinacao na curva */

  vec3 local = Rt * (aPos.x * esc) + Fwd * (aPos.z * esc) + vec3(0.0, (wingY + aPos.x * incl) * esc, 0.0);
  vec3 w = c + local;
  float d = length(uCam.xyz - w);
  float solVis = clamp(uSol.y * 1.15 + 0.28, 0.0, 1.0) * uBrilho;
  vec3 solTint = mix(vec3(1.16, 0.62, 0.36), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  vCor = iCor.rgb * (solVis * solTint * 0.85 + ambTint * 0.55) * mix(0.82, 1.18, clamp(wingY + 0.5, 0.0, 1.0));
  vFog = clamp(nevoaD(d) + (1.0 - uAltFade), 0.0, 0.98);
  gl_Position = uVP * vec4(w, 1.0);
}`;

var FS = `
in mediump vec3 vCor;
in mediump float vFog;
void main() {
  if (vFog > 0.96) discard;
  o = vec4(mix(vCor, uFogCor.rgb, vFog), 1.0);
}`;

function criaGeoAve() {
  // 4 triangulos simetricos: asa esquerda externa/interna + asa direita interna/externa
  return new Float32Array([
    // asa esquerda
    0.0, 0.0, -0.45,  -0.45, 0.0, 0.05,   0.0, 0.0, 0.28,
   -0.45, 0.0, 0.05,  -1.05, 0.0, 0.30,  -0.38, 0.0, 0.22,
    // asa direita
    0.0, 0.0, -0.45,   0.0, 0.0, 0.28,    0.45, 0.0, 0.05,
    0.45, 0.0, 0.05,   0.38, 0.0, 0.22,   1.05, 0.0, 0.30
  ]);
}

function hash01(n) {
  var h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function criaFaunaEstado(gl, opc) {
  var relevo = opc.relevo;
  var visivel = opc.visivel !== false;
  var P = criaPrograma(gl, 'fauna_estado', { vs: VS, fs: FS });

  var geo = criaGeoAve();
  var instCentro = new Float32Array(N_AVES * 4);
  var instCor = new Float32Array(N_AVES * 4);

  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  bufferEstatico(gl, gl.ARRAY_BUFFER, geo);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  var bufC = bufferDinamico(gl, gl.ARRAY_BUFFER, instCentro);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
  var bufK = bufferDinamico(gl, gl.ARRAY_BUFFER, instCor);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);

  var lastX = 1e12, lastZ = 1e12, altFade = 0;
  var estado = { aves: N_AVES, ativo: false };

  function preenche(cx, cz) {
    lastX = cx; lastZ = cz;
    var bandos = 8, porBando = N_AVES / bandos;
    for (var b = 0; b < bandos; b++) {
      var angB = (b / bandos) * Math.PI * 2 + hash01(b * 17 + 3) * 0.5;
      var distB = 115 + hash01(b * 31 + 5) * 250;
      var bx = cx + Math.cos(angB) * distB;
      var bz = cz + Math.sin(angB) * distB;
      var chao = relevo.altura(bx, bz);
      var bio = relevo.bioma(bx, bz);
      var rEsp = hash01(b * 43 + 9);
      // garca branca perto de agua/vereda, arara em mata, gaviao mais alto
      var cor;
      if (bio.agua > 0.1 || rEsp < 0.35) cor = [0.92, 0.90, 0.86];
      else if (bio.mata > 0.3 || rEsp < 0.68) cor = (rEsp < 0.52 ? [0.78, 0.19, 0.14] : [0.16, 0.42, 0.72]);
      else cor = [0.15, 0.13, 0.12];

      var altB = chao + 32 + hash01(b * 59 + 1) * 115;
      var orbB = 45 + hash01(b * 71 + 2) * 95;
      for (var k = 0; k < porBando; k++) {
        var idx = (b * porBando + k) * 4;
        instCentro[idx] = bx + (hash01(idx + 11) - 0.5) * 32;
        instCentro[idx + 1] = altB + (hash01(idx + 13) - 0.5) * 14;
        instCentro[idx + 2] = bz + (hash01(idx + 17) - 0.5) * 32;
        instCentro[idx + 3] = orbB + (hash01(idx + 19) - 0.5) * 18;
        instCor[idx] = cor[0];
        instCor[idx + 1] = cor[1];
        instCor[idx + 2] = cor[2];
        instCor[idx + 3] = (b * 0.13 + k * 0.045 + hash01(idx + 23) * 0.08) % 1.0;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bufC);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instCentro);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufK);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instCor);
  }

  return {
    estado: estado,
    defineVisivel: function (v) { visivel = !!v; },
    atualiza: function (dt, pose, agl) {
      if (!visivel || agl >= 1200) {
        altFade = 0;
        estado.ativo = false;
        return;
      }
      var t = Math.max(0, Math.min(1, (1180 - agl) / 360));
      altFade = t * t * (3 - 2 * t);
      estado.ativo = altFade > 0.01;
      if (Math.hypot(pose.x - lastX, pose.z - lastZ) > 380) {
        preenche(pose.x, pose.z);
      }
    },
    desenha: function (R, gl2) {
      if (!visivel || altFade <= 0.01) return;
      R.usa(P);
      gl2.uniform1f(P.u.uAltFade, altFade);
      gl2.bindVertexArray(vao);
      gl2.drawArraysInstanced(gl2.TRIANGLES, 0, N_VERTS, N_AVES);
      R.conta(N_VERTS, N_AVES);
      gl2.bindVertexArray(null);
    }
  };
}
