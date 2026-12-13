/* gl/pos.js — passes de tela da fumaça, SEM textura intermediária: depois de R.desenha, no framebuffer padrão:
   1) tinta do sol: multiplicação (DST_COLOR, ZERO) só onde há geometria (profundidade < 1), com um triângulo de tela;
   2) céu: mistura (alfa) só onde é céu (profundidade == 1), com um triângulo de tela, rebuscando o raio pela UBO.
   A névoa por distância NÃO está aqui: a fumaça entra na névoa do motor (pos_logica.js nevoaCombinada, mundo.js).
   Ar limpo: nenhum desenho extra. ?pos=0: criaPos nem envolve R.desenha. Matemática em pos_logica.js. */
import { criaPrograma } from './nucleo.js';
import { paramsDe } from './pos_logica.js';

var POS_VS = 'void main(){float x=float((gl_VertexID<<1)&2);float y=float(gl_VertexID&2);gl_Position=vec4(x*2.-1.,y*2.-1.,1.,1.);}';

/* z = 1 em todo o triângulo: com GREATER só passa onde a cena tem profundidade < 1 (geometria); com LEQUAL só onde é céu */
var TINTA_FS = [
  'uniform highp vec3 uTintaTela;',
  'void main(){o=vec4(uTintaTela,1.);}'
].join('\n');

var CEU_FS = [
  'uniform highp vec2 uResPos;',
  'uniform highp vec2 uCeuP;', // x: força do branqueamento (alfa), y: brilho quente em volta do sol
  'uniform highp vec4 uCeuCor;', // xyz: cor da fumaça x tinta do sol; w: AOD (pos_logica.js paramsDe). uCeuP é vec2, sem z livre
  'void main(){',
  ' highp vec2 ndc=gl_FragCoord.xy/uResPos*2.-1.;',
  ' highp vec3 dn=normalize(uF.xyz+ndc.x*uR.xyz+ndc.y*uU.xyz);', // raio do pixel (mesma conta de cena.js)
  ' highp float cs=dot(dn,normalize(uSol.xyz));',
  ' highp float sobe=smoothstep(-0.05,0.25,uSol.y);',
  ' highp float g=0.6;',
  ' highp float fase=pow((1.-g)*(1.-g)/(1.+g*g-2.*g*cs),1.5);', // Henyey-Greenstein normalizada (1 de frente ao sol)
  ' highp float lit=mix(0.3,clamp(uBrilho*uExposicao,0.,1.05),sobe);',
  ' vec3 branco=mix(vec3(.82,.87,.95),uCeuCor.xyz,smoothstep(.5,2.,uCeuCor.w))*lit;', // véu: azul-claro com fumaça fina, marrom com a grossa (ILUSTRAÇÃO)
  ' vec3 quente=vec3(1.,.8,.5)*lit;',
  ' float halo=clamp(fase*uCeuP.y*2.,0.,1.);',
  ' o=vec4(mix(branco,quente,halo),clamp(uCeuP.x+fase*uCeuP.y*.25,0.,1.));',
  '}'
].join('\n');

export function criaPos(gl, R, U, opcoes) {
  var op = opcoes || {}, desenhaOrig = R.desenha;
  var est = { ativo: false, motivo: '', aod: null, falhou: false };
  var api = { estado: function () { return { ativo: est.ativo, motivo: est.motivo, aod: est.aod, falhou: est.falhou }; } };
  if (op.desligado) { est.motivo = 'desligado (?pos=0)'; return api; }

  var progTinta = null, progCeu = null, vao = null;
  function falha(m) {
    est.falhou = true; est.motivo = m;
    console.warn('pós-efeito da fumaça desligado: ' + m);
  }
  try {
    progTinta = criaPrograma(gl, 'pos_tinta', { vs: POS_VS, fs: TINTA_FS });
    progCeu = criaPrograma(gl, 'pos_ceu', { vs: POS_VS, fs: CEU_FS });
    vao = gl.createVertexArray();
    R.usa(progCeu); // compilar deixa um programa ligado no GL: o cache de cena.js precisa saber qual é
  } catch (e) { falha('sombreador: ' + (e && e.message)); }

  /* um triângulo de tela com o estado que o passe pede; restaura o que mexeu */
  function triangulo(prog) {
    R.usa(prog);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); R.conta(3, 1); gl.bindVertexArray(null);
  }
  function passaTinta(p) {
    R.usa(progTinta); // uniformes só valem no programa ligado: liga antes de setar
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.uniform3f(progTinta.u.uTintaTela, p.tintaTela[0], p.tintaTela[1], p.tintaTela[2]);
    triangulo(progTinta);
  }
  function passaCeu(p) {
    R.usa(progCeu);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(progCeu.u.uResPos, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(progCeu.u.uCeuP, p.ceu, p.glow);
    gl.uniform4f(progCeu.u.uCeuCor, p.veuCor[0], p.veuCor[1], p.veuCor[2], p.aod);
    triangulo(progCeu);
  }

  R.desenha = function (pose, tempo) {
    desenhaOrig.call(R, pose, tempo);
    var p = paramsDe(U.fumaca);
    est.aod = p.aod;
    est.ativo = false;
    if (!p.ativo || est.falhou || !progCeu) { if (!est.falhou) est.motivo = 'ar limpo: sem passe'; return; }
    gl.viewport(0, 0, R.w, R.h);
    gl.disable(gl.CULL_FACE);
    if (p.tintaK > 0.005) passaTinta(p);
    passaCeu(p);
    gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    est.ativo = true; est.motivo = '';
  };
  return api;
}
