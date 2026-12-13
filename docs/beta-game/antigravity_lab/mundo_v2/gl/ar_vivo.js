/* gl/ar_vivo.js — Ar Vivo: 140 partículas em 1 único draw call GL_POINTS numa caixa de 18 m em volta da câmera.
   Troca de modo conforme bioma/fogo:
     modo 0: pólen dourado nos fachos de sol + raras borboletas azuis Morpho na mata/vereda
     modo 1: cinzas caindo devagar + fagulhas laranja subindo perto de fogo ou cicatriz */
import { criaPrograma, bufferEstatico, atributo } from './nucleo.js';

var AR_VS = `
layout(location=0)in vec4 aSeed; // x, y, z em [0,1), w = id
uniform float uModoAr; // 0 = mata/polen/morpho, 1 = cinzas/fagulhas
out mediump float vTipo; // 0 = polen, 1 = morpho, 2 = cinza, 3 = fagulha
out mediump float vFade;
out mediump float vPh;
void main(){
 float id=aSeed.w;
 bool morpho=(uModoAr<.5)&&(mod(id,19.)<.5);
 bool fagulha=(uModoAr>.5)&&(mod(id,4.)<.5);
 vTipo=uModoAr<.5?(morpho?1.:0.):(fagulha?3.:2.);
 vPh=aSeed.x*6.28318+uTempo*(morpho?9.:(fagulha?7.:1.8));
 vec2 vDir=vec2(cos(uVentoAng),sin(uVentoAng));
 float t=uTempo;
 vec3 vel;
 if(vTipo>.5&&vTipo<1.5){
  vel=vec3(sin(t*1.2+aSeed.y*20.)*.9+vDir.x*.3,sin(t*2.4+aSeed.z*15.)*.45,cos(t*1.1+aSeed.x*20.)*.9+vDir.y*.3);
 }else if(vTipo>2.5){
  vel=vec3(vDir.x*(0.8+uVento*1.8),1.4+aSeed.y*1.2,vDir.y*(0.8+uVento*1.8));
 }else if(vTipo>1.5){
  vel=vec3(vDir.x*(0.4+uVento*0.9)+sin(t+id)*.2,-0.32-aSeed.y*0.25,vDir.y*(0.4+uVento*0.9)+cos(t*.8+id)*.2);
 }else{
  vel=vec3(vDir.x*(0.2+uVento*0.6)+sin(t*.7+id)*.15,sin(t*.5+aSeed.y*12.)*.12-0.06,vDir.y*(0.2+uVento*0.6)+cos(t*.6+id)*.15);
 }
 vec3 caixa=vec3(18.,10.,18.);
 vec3 camAbs=uCam.xyz+uOrg.xyz;
 vec3 pAbs=aSeed.xyz*caixa+vel*t;
 vec3 rel=mod(pAbs-camAbs+caixa*.5,caixa)-caixa*.5;
 vec3 w=uCam.xyz+rel;
 float d=length(rel);
 float borda=(1.-smoothstep(6.,9.,max(abs(rel.x),abs(rel.z))))*(1.-smoothstep(3.2,5.,abs(rel.y)));
 vFade=borda*smoothstep(0.5,1.8,d);
 gl_Position=uVP*vec4(w,1.);
 float tam=vTipo>0.5&&vTipo<1.5?9.5:(vTipo>2.5?5.5:(vTipo>1.5?5.0:3.8));
 gl_PointSize=clamp(tam*(8./max(d,1.5)),2.0,16.0);
}`;

var AR_FS = `
in mediump float vTipo;
in mediump float vFade;
in mediump float vPh;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 if(vTipo>0.5&&vTipo<1.5){
  /* borboleta Morpho azul com batida de asa */
  float asa=0.45+0.55*abs(sin(vPh));
  vec2 q=vec2(abs(p.x)/max(asa,.22),p.y);
  float lob=length(vec2(q.x-.42,(q.y-.15)*1.3))+length(vec2(q.x-.32,(q.y+.25)*1.5));
  float m=1.-smoothstep(.58,.82,lob);
  if(m<0.05)discard;
  vec3 azul=mix(vec3(.06,.38,.92),vec3(.24,.82,1.0),1.-abs(p.x))*uBrilho*uExposicao;
  o=vec4(azul,m*vFade*.92);
  return;
 }
 float r=length(p);
 float a=(1.-smoothstep(.25,1.,r))*vFade;
 if(a<0.02)discard;
 if(vTipo>2.5){
  o=vec4(vec3(1.0,.52,.12)*1.4*uExposicao,a*.95);
 }else if(vTipo>1.5){
  o=vec4(vec3(.32,.30,.29)*uBrilho*uExposicao,a*.62);
 }else{
  o=vec4(vec3(1.0,.93,.62)*uBrilho*uExposicao,a*.55);
 }
}`;

var N_PART = 140;

export function criaArVivo(gl, ctx) {
  var campo = ctx.campo, fogo = ctx.fogo, U = ctx.U;
  var prog = criaPrograma(gl, 'ar_vivo', { vs: AR_VS, fs: AR_FS });
  var data = new Float32Array(N_PART * 4);
  var s = 20261207;
  function rnd() { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }
  for (var i = 0; i < N_PART; i++) {
    data[i * 4] = rnd();
    data[i * 4 + 1] = rnd();
    data[i * 4 + 2] = rnd();
    data[i * 4 + 3] = i;
  }
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var buf = bufferEstatico(gl, gl.ARRAY_BUFFER, data);
  atributo(gl, 0, buf, 4, 4, 0, 0);
  gl.bindVertexArray(null);

  var ativo = false;
  var modo = 0;

  return {
    atualiza: function (dt, pose, agl) {
      if (agl > 26 || (U.lente || 0) > 0.5) { ativo = false; return; }
      var q = campo.queimada(pose.x, pose.z) > 0.5;
      var fogoAtv = fogo && fogo.modo === 'queimando' && fogo.flamas > 0;
      var cl = campo.classe(pose.x, pose.z);
      if (fogoAtv || q) {
        modo = 1;
        ativo = true;
      } else if ((cl === 0 || cl === 2) && U.sol[1] > 0.05) {
        modo = 0;
        ativo = true;
      } else {
        ativo = false;
      }
    },
    desenhaTransp: function (R, gl2) {
      if (!ativo) return;
      R.usa(prog);
      gl2.uniform1f(prog.u.uModoAr, modo);
      gl2.bindVertexArray(vao);
      gl2.drawArrays(gl2.POINTS, 0, N_PART);
      R.conta(N_PART, 1);
      gl2.bindVertexArray(null);
    },
    estado: function () { return { ativo: ativo, modo: modo }; }
  };
}
