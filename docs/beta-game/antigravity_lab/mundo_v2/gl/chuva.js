/* gl/chuva.js — gotas de chuva em volta da câmera (caixa de 50 m que acompanha o olho).
   Uma instância = um traço fino inclinado pelo vento. A posição é calculada só no vértice: sem atualizar buffer por quadro.
   Intensidade vem de U.chuvaMmH (ceu_real.js): 0 = some e não desenha nada. Desenhado DEPOIS do céu (transparente). */
import { criaPrograma } from './nucleo.js';

var CAIXA = 50, MAX_GOTAS = 6000, MM_H_CHEIA = 8; // 8 mm/h ou mais = todas as gotas
var VEL = 9; // m/s, gota de chuva tropical

var VS = `
layout(location=0)in vec2 aQ;layout(location=1)in vec3 iS;
uniform highp float uCx;uniform highp vec2 uVen;
out mediump float vA;out mediump float vF;
void main(){
 highp vec3 camW=uCam.xyz+uOrg.xyz;
 highp vec3 cai=vec3(uVen.x,-${VEL.toFixed(1)},uVen.y);
 highp vec3 p=iS*uCx+cai*uTempo*(.85+fract(iS.x*7.3)*.3);
 p=mod(p-camW+uCx*.5,uCx)-uCx*.5; /* caixa que acompanha a câmera, sem costura */
 vec3 d=normalize(cai),vw=normalize(p),r=normalize(cross(d,vw));
 float comp=.55+fract(iS.z*13.1)*.35;
 vec3 w=uCam.xyz+p+r*aQ.x*.012+d*aQ.y*comp;
 float dist=length(p);
 vA=(1.-smoothstep(uCx*.3,uCx*.5,dist))*smoothstep(.6,2.,dist)*(1.-abs(aQ.y-.5)*1.4);
 vF=dist;
 gl_Position=uVP*vec4(w,1.);}`;
var FS = `
in mediump float vA;in mediump float vF;uniform mediump float uInt;
void main(){
 float a=vA*.32*uInt;if(a<.01)discard;
 vec3 c=mix(vec3(.82,.86,.9),uFogCor.rgb*1.15,.4)*max(uBrilho,.25);
 o=vec4(c,a);}`;

export function criaChuva(gl, U) {
  var P = criaPrograma(gl, 'chuva', { vs: VS, fs: FS });
  var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  var quad = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);
  var bq = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bq); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  var sem = new Float32Array(MAX_GOTAS * 3), s = 12345;
  for (var i = 0; i < sem.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; sem[i] = s / 0x7fffffff; }
  var bs = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bs); gl.bufferData(gl.ARRAY_BUFFER, sem, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  return {
    /** chamado por cena.js depois das transparências */
    desenhaTransp: function (R, gl) {
      var mm = U.chuvaMmH || 0;
      if (mm <= 0.05 || R.vis.chuva === false) return;
      var int = Math.min(1, mm / MM_H_CHEIA), n = Math.round(MAX_GOTAS * (0.25 + 0.75 * int));
      R.usa(P);
      gl.uniform1f(P.u.uCx, CAIXA); gl.uniform1f(P.u.uInt, 0.55 + 0.45 * int);
      var v = U.vento || 0; gl.uniform2f(P.u.uVen, v * 2.2, v * 0.8);
      gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); R.conta(6, n);
    }
  };
}
