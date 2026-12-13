/* gl/embargo.js — "Fita de embargo" em GL: fita zebra amarela e preta, em postes, em volta de cada polígono de
   embargo do IBAMA (camadas.json, chave embargo). Um desenho só. Gancho de cena (R.extras):
   { atualiza(dt), desenha(R, gl), texto, legenda, estado, geometria }.
   Se fogo (focos, cicatriz INPE) ou alerta DETER cair dentro do polígono depois da data do embargo, a fita quebra
   no ponto do evento (postes vermelhos nas pontas) e o texto diz "possível descumprimento … (indício, ESTIMADO)".
   Regras e texto: embargo_logica.js. ?embargo=0 desliga. Sem embargo na área, o painel diz isso. */
import { criaPrograma, atributo } from './nucleo.js';
import {
  embargosDeCamadas, eventosDeCamadas, avaliaEmbargo, linhasEmbargo, montaGeometriaEmbargos, aneisDePlanos, dentroDeAneis,
  LEGENDA_EMBARGO
} from './embargo_logica.js';
import { PainelLegendas, preencheLinhas } from '../painel_legendas.js';

var VS = `
layout(location=0) in vec3 aP;      /* ponto no chão (m, absoluto); y = relevo */
layout(location=1) in vec4 aA;      /* normal horizontal (x, z); t 0 = base, 1 = topo; lado ±1 (espessura) */
layout(location=2) in vec2 aS;      /* distância ao longo do perímetro (m); tipo 0 fita, 1 poste, 2 ponta vermelha */
out mediump float vA;
out mediump float vF;
out highp float vS;
out highp float vH;
out mediump float vTipo;
void main() {
  vec3 w0 = aP - uOrg.xyz;
  float d = length(w0 - uCam.xyz);
  float poste = step(.5, aS.y);
  float espessura = mix(clamp(d * .01, .5, 2.5), .25, poste);   /* a fita engrossa com a distância (como as setas) */
  float hb = clamp(1.4 + d * .006, 1.6, 4.);                   /* a faixa tem 1,6 m perto; mais alta de longe, para ser vista */
  float y = mix(1. + aA.z * hb, aA.z * 3., poste);             /* fita: de 1 m até 1 m + hb; poste: do chão a 3 m */
  vec3 w = w0 + vec3(aA.x, 0., aA.y) * (aA.w * espessura * .5);
  w.y += y + .25;                                              /* um pouco acima do relevo: não some na terra */
  vH = y; vS = aS.x; vTipo = aS.y;
  vA = (1. - smoothstep(2000., 3200., d)) * .95;          /* some só longe demais para ver (vista aérea incluída) */
  vF = nevoaD(d);
  gl_Position = uVP * vec4(w, 1.);
}`;

var FS = `
in mediump float vA;
in mediump float vF;
in highp float vS;
in highp float vH;
in mediump float vTipo;
void main() {
  if (vA < .004) discard;
  vec3 c;
  if (vTipo > 1.5) c = vec3(.92, .12, .10);                    /* ponta vermelha: quebra da fita */
  else if (vTipo > .5) c = vec3(.45, .45, .47);                /* poste */
  else { float q = fract((vS + vH) / .8); c = q < .5 ? vec3(1., .8, .05) : vec3(.07, .06, .05); } /* zebra diagonal */
  o = vec4(mix(c, uFogCor.rgb, vF), vA);
}`;

var LEGENDA = LEGENDA_EMBARGO;

/* seção "Fita de embargo" do painel de legendas (texto fixo: escrito uma vez) */
function criaCaixa() {
  var modelo = { linhas: [] };
  PainelLegendas.registra('embargo', {
    titulo: 'Fita de embargo', ordem: 30, cor: '#ffcc0d', selos: ['MEDIDO', 'ESTIMADO'],
    conteudo: function (el) {
      preencheLinhas(el, modelo.linhas.concat(LEGENDA.map(function (l) { return { cor: l.cor, texto: l.linha }; })));
    }
  });
  return function mostra(linhas) {
    var chave = JSON.stringify(linhas);
    if (chave === JSON.stringify(modelo.linhas)) return;
    modelo = { linhas: linhas };
    PainelLegendas.atualiza('embargo');
  };
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{campo: object, area: object}} ctx
 */
export async function criaEmbargo(gl, ctx) {
  var area = ctx.area, campo = ctx.campo, altura = campo.chao || campo.altura;
  var camadas = null, avisoCarga = '';
  try {
    var r = await fetch('../../mundo/dados/' + encodeURIComponent(area.id) + '/camadas.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    camadas = await r.json();
  } catch (e) { avisoCarga = 'não carregaram (' + ((e && e.message) || e) + ')'; }
  var embargos = camadas ? embargosDeCamadas(camadas) : [];
  var eventos = camadas ? eventosDeCamadas(camadas, area) : [];
  var cicatriz = aneisDePlanos(area.queimada); // cicatriz MEDIDA (INPE), não a máscara ilustrada do mundo
  var queimadoEm = function (x, z) { return dentroDeAneis(x, z, cicatriz); };
  var avaliacoes = embargos.map(function (e) { return avaliaEmbargo(e, eventos, queimadoEm); });
  var geo = montaGeometriaEmbargos(embargos, avaliacoes, altura);
  var P = criaPrograma(gl, 'embargo', { vs: VS, fs: FS });
  var caixa = criaCaixa(), vao = null;
  var textoLinhas = avisoCarga ? ['Embargos: ' + avisoCarga + '.'] : linhasEmbargo(embargos, avaliacoes);
  caixa(textoLinhas);
  if (geo.nVert) {
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, geo.PD, gl.STATIC_DRAW);
    atributo(gl, 0, b, 3, 9, 0); atributo(gl, 1, b, 4, 9, 3); atributo(gl, 2, b, 2, 9, 7);
    gl.bindVertexArray(null);
  }
  var estado = { quadros: 0, embargos: embargos.length, quebras: geo.quebras, postes: geo.postes, trechos: geo.trechos, tris: geo.tris };
  var gancho = {
    estado: estado,
    atualiza: function () {},
    desenha: function (R, glx) {
      if (!vao) return;
      R.usa(P);
      glx.enable(glx.BLEND); glx.blendFunc(glx.SRC_ALPHA, glx.ONE_MINUS_SRC_ALPHA); glx.depthMask(false);
      glx.bindVertexArray(vao);
      glx.drawArrays(glx.TRIANGLES, 0, geo.nVert);
      R.conta(geo.nVert, 1);
      glx.depthMask(true); glx.disable(glx.BLEND); glx.bindVertexArray(null);
      estado.quadros++;
    }
  };
  Object.defineProperty(gancho, 'texto', { get: function () { return textoLinhas.join('\n'); } });
  Object.defineProperty(gancho, 'legenda', { get: function () { return LEGENDA; } });
  Object.defineProperty(gancho, 'avaliacoes', { get: function () { return avaliacoes; } });
  Object.defineProperty(gancho, 'embargos', { get: function () { return embargos; } });
  Object.defineProperty(gancho, 'geometria', { get: function () { return { vertices: geo.nVert, triangulos: geo.tris, embargos: embargos.length, quebras: geo.quebras }; } });
  return gancho;
}
