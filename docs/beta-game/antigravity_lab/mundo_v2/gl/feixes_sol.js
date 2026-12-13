/* gl/feixes_sol.js — Feixes de sol na mata (God Rays) em 1 único draw call instanciado.
   Ativos apenas dentro/borda da mata (agl < 34 m), com sol baixo/médio e céu não totalmente fechado.
   Custo zero quando fora da mata ou acima da copa. */
import { criaPrograma, bufferEstatico, atributo, PASSO_ORIGEM } from './nucleo.js';
import { quantoFumaca } from './pos_logica.js';

var FEIXE_VS = `
layout(location=0)in vec2 aQ;
layout(location=1)in vec4 iPos; // x, yBase, z, escalaLarg
layout(location=2)in vec2 iPar; // fase, opacidade
out highp vec2 vUv;
out mediump float vOp;
void main(){
 vec3 base=iPos.xyz-uOrg.xyz;
 vec3 para=uCam.xyz-base;
 float dist=length(para);
 vec3 dir=normalize(vec3(para.z,0.,-para.x)+vec3(1e-4,0.,0.));
 vec3 solDir=normalize(vec3(uSol.x,max(uSol.y,0.18),uSol.z));
 float alt=26.0;
 vec3 w=base+dir*(aQ.x*iPos.w)+solDir*(aQ.y*alt);
 float fadeD=(1.-smoothstep(24.,48.,dist))*smoothstep(2.5,7.5,dist);
 vUv=vec2(aQ.x+.5,aQ.y);
 vOp=iPar.y*fadeD*(0.75+0.25*sin(uTempo*0.6+iPar.x));
 gl_Position=uVP*vec4(w,1.);
}`;

var FEIXE_FS = `
in highp vec2 vUv;
in mediump float vOp;
uniform sampler2D uRuido;
void main(){
 float borda=sin(clamp(vUv.x,0.,1.)*3.14159265);
 float vert=smoothstep(0.,0.18,vUv.y)*(1.-smoothstep(0.65,1.,vUv.y));
 float faixa=texture(uRuido,vec2(vUv.x*1.6+uTempo*0.012,vUv.y*0.35-uTempo*0.018)).g;
 float a=borda*borda*vert*(0.55+0.65*faixa)*vOp;
 if(a<0.005)discard;
 vec3 cor=mix(vec3(1.0,0.88,0.58),vec3(1.0,0.96,0.84),vUv.y)*uBrilho*uExposicao;
 o=vec4(cor,a);
}`;

var N_FEIXES = 14;
var PASSO_GRADE = 10;

export function criaFeixesSol(gl, ctx) {
  var campo = ctx.campo, U = ctx.U;
  var prog = criaPrograma(gl, 'feixes_sol', { vs: FEIXE_VS, fs: FEIXE_FS });
  var quad = new Float32Array([
    -0.5, 0,  0.5, 0,  0.5, 1,
    -0.5, 0,  0.5, 1, -0.5, 1
  ]);
  var inst = new Float32Array(N_FEIXES * 6);
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var bq = bufferEstatico(gl, gl.ARRAY_BUFFER, quad);
  atributo(gl, 0, bq, 2, 2, 0, 0);
  var bi = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bi);
  gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  atributo(gl, 1, bi, 4, 6, 0, 1);
  atributo(gl, 2, bi, 2, 6, 4, 1);
  gl.bindVertexArray(null);

  var count = 0;
  var ultGx = 1e9, ultGz = 1e9;

  function hash2(ix, iz) {
    var h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  return {
    atualiza: function (dt, pose, agl) {
      var solY = U.sol[1];
      var nuvens = U.nuvens == null ? 0.3 : U.nuvens;
      if (agl > 34 || solY < 0.12 || solY > 0.88 || nuvens > 0.86 || (U.lente || 0) > 0.5) {
        count = 0;
        return;
      }
      var cl = campo.classe(pose.x, pose.z);
      var dos = campo.dossel ? campo.dossel(pose.x, pose.z) : (cl === 0 ? 18 : 0);
      if (cl !== 0 && cl !== 2 && dos < 5) {
        count = 0;
        return;
      }
      var gx = Math.floor(pose.x / PASSO_GRADE);
      var gz = Math.floor(pose.z / PASSO_GRADE);
      if (gx === ultGx && gz === ultGz && count > 0) return;
      ultGx = gx; ultGz = gz;

      var visFator = (1 - Math.max(0, (agl - 14) / 20)) * (1 - nuvens * 0.78) * Math.min(1, solY / 0.25) * 0.11;
      var fumaca = U.fumaca ? quantoFumaca(U.fumaca.aod) * U.fumaca.raios : 0; // fumaça: raios mais fortes (0 em ar limpo)
      visFator *= 1 + 1.5 * fumaca;
      var k = 0;
      for (var dz = -2; dz <= 2 && k < N_FEIXES; dz++) {
        for (var dx = -2; dx <= 2 && k < N_FEIXES; dx++) {
          var cx = gx + dx, cz = gz + dz;
          var h0 = hash2(cx, cz);
          if (h0 < 0.42) continue;
          var wx = (cx + 0.15 + 0.7 * hash2(cx + 17, cz - 9)) * PASSO_GRADE;
          var wz = (cz + 0.15 + 0.7 * hash2(cx - 23, cz + 31)) * PASSO_GRADE;
          var clP = campo.classe(wx, wz);
          if (clP !== 0 && clP !== 2) continue;
          var yChao = (campo.chao || campo.altura)(wx, wz);
          var o = k * 6;
          inst[o] = wx;
          inst[o + 1] = yChao - 0.5;
          inst[o + 2] = wz;
          inst[o + 3] = 2.2 + 2.4 * h0;
          inst[o + 4] = h0 * 6.283;
          inst[o + 5] = visFator * (0.7 + 0.6 * h0);
          k++;
        }
      }
      count = k;
      if (count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, bi);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, count * 6);
      }
    },
    desenhaTransp: function (R, gl2) {
      if (!count) return;
      R.usa(prog);
      gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE);
      gl2.bindVertexArray(vao);
      gl2.drawArraysInstanced(gl2.TRIANGLES, 0, 6, count);
      R.conta(6, count);
      gl2.bindVertexArray(null);
      gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    },
    count: function () { return count; }
  };
}
