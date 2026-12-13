/* gl/fronteira.js — "Fronteira atravessada" em GL: uma seta achatada no chão em cada ponto onde a frente
   MODELADA entra num imóvel CAR, numa UC ou numa TI, na hora da passagem. Um desenho só.
   Gancho de cena (R.extras): { atualiza(dt), desenha(R, gl), texto, legenda, estado, geometria }.
   Dados: limites MEDIDOS (dados/<id>/camadas.json, registro público); hora ESTIMADA (fogo.res, modelo).
   Quando a fase do "Queimando" passa a hora da travessia, a seta aparece e fica. Regras: fronteira_logica.js.
   Antes de "Queimando" ser calculado, nada aparece e o painel pede para abrir o modo. */
import { criaPrograma, atributo } from './nucleo.js';
import {
  limitesDeCamadas, criaHoraFn, detectaTravessias, rotulaTravessias, montaGeometria, linhasFronteira, tminDosFocos,
  selecionaVisiveis, LEGENDA_FRONTEIRA
} from './fronteira_logica.js';
import { PainelLegendas, preencheLinhas } from '../painel_legendas.js';

var VS = `
#define COMP_BASE_M 48.                       /* comprimento da seta na forma (fronteira_logica.js) */
layout(location=0) in vec3 aP;      /* vértice no chão (m, absoluto); y = relevo */
layout(location=1) in vec3 aD;      /* aD.xz = ponta da seta − vértice: a seta cresce a partir da ponta (na divisa) */
layout(location=2) in vec3 aC;      /* cor do limite (MEDIDO): laranja CAR, azul UC, verde TI */
layout(location=3) in float aF;     /* fase em que a seta aparece (hora da travessia / duração do modelo) */
out mediump vec4 vC;
out mediump float vF;
out mediump float vT;
void main() {
  vT = clamp(length(aD.xz) / COMP_BASE_M, 0., 1.);   /* 0 na ponta (divisa), 1 no rabo (de onde o fogo veio) */
  vec3 an = aP + vec3(aD.x, 0., aD.z);                  /* ponta, absoluta */
  vec3 wa = an - uOrg.xyz;
  float d = length(wa - uCam.xyz);
  float comp = 14.;                                     /* seta no tamanho do lugar (14 m): antes crescia até 260 m de longe e virava um cartaz */
  float k = comp / COMP_BASE_M;                         /* escala da forma (haste, ponta e contorno juntos) */
  vec3 w = vec3(an.x - aD.x * k, aP.y, an.z - aD.z * k) - uOrg.xyz;
  w.y += 1.0;                                           /* rente ao chão, acima do capim */
  float a = smoothstep(aF - .004, aF + .004, uFase) * .72 * (1. - smoothstep(140., 320., d));  /* aparece na hora da travessia e fica; some de longe (lá não diz nada) */
  vC = vec4(aC, a);
  vF = nevoaD(d);
  gl_Position = uVP * vec4(w, 1.);
}`;

var FS = `
in mediump vec4 vC;
in mediump float vF;
in mediump float vT;
void main() {
  if (vC.a < .004) discard;
  float borda = step(max(vC.r, max(vC.g, vC.b)), .1); /* contorno escuro: só um sopro, não a moldura preta de antes */
  float rastro = 1. - smoothstep(.1, 1., vT);          /* rastro de brasa: forte na divisa, some para trás */
  float pulso = .85 + .15 * sin(uTempo * 2.4 - vT * 6.);  /* brilho correndo em direção à divisa (sentido do fogo) */
  vec3 brasa = vC.rgb * (1.1 + .5 * (1. - vT));         /* cor do limite (legenda) mantida; só mais viva na ponta */
  o = vec4(mix(brasa * pulso, uFogCor.rgb, vF), vC.a * rastro * mix(1., .25, borda));
}`;

/* seção "Fronteira atravessada" do painel de legendas. Só reescreve quando linhas ou legenda mudam. */
function criaCaixa() {
  var modelo = { linhas: [], legenda: LEGENDA_FRONTEIRA }, ultimo = '';
  PainelLegendas.registra('fronteira', {
    titulo: 'Fronteira atravessada', ordem: 20, cor: '#ff8c00', selos: ['MEDIDO', 'ESTIMADO'],
    conteudo: function (el) {
      preencheLinhas(el, modelo.linhas.concat(modelo.legenda.map(function (l) { return { cor: l.cor, texto: l.linha }; })));
    }
  });
  return function mostra(linhas, legenda) {
    var chave = JSON.stringify([linhas, legenda]);
    if (chave === ultimo) return;
    ultimo = chave; modelo = { linhas: linhas, legenda: legenda };
    PainelLegendas.atualiza('fronteira');
  };
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{campo: object, U: object, fogo: object, area: object}} ctx
 */
export async function criaFronteira(gl, ctx) {
  var area = ctx.area, U = ctx.U, fogo = ctx.fogo, altura = ctx.campo.chao || ctx.campo.altura;
  var limites = [], avisoCarga = '';
  try {
    var r = await fetch('../../mundo/dados/' + encodeURIComponent(area.id) + '/camadas.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    limites = limitesDeCamadas(await r.json());
  } catch (e) { avisoCarga = 'não carregaram (' + ((e && e.message) || e) + ')'; }
  var tminH = tminDosFocos(area.focos); // mesmo filtro de fogo.calcula (x, z, t_h finitos)
  var P = criaPrograma(gl, 'fronteira', { vs: VS, fs: FS });
  var caixa = criaCaixa(), vao = null, nVert = 0, travessias = [], infoVisto = null, faseVista = -9, ultimasPassadas = -1, buffers = [], setasVisiveis = 0;
  var estado = { quadros: 0, reconstrucoes: 0, setas: 0, tris: 0, travessias: 0 };
  var textoAtual = [], legenda = LEGENDA_FRONTEIRA;

  function sobe(g) {
    buffers.forEach(function (b) { gl.deleteBuffer(b); }); buffers = []; // libera os buffers da montagem anterior
    if (vao) { gl.deleteVertexArray(vao); vao = null; }
    var v = gl.createVertexArray(); gl.bindVertexArray(v);
    var bP = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bP); gl.bufferData(gl.ARRAY_BUFFER, g.PD, gl.STATIC_DRAW);
    atributo(gl, 0, bP, 3, 6, 0); atributo(gl, 1, bP, 3, 6, 3);
    var bK = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bK); gl.bufferData(gl.ARRAY_BUFFER, g.KK, gl.STATIC_DRAW);
    atributo(gl, 2, bK, 3, 4, 0); atributo(gl, 3, bK, 1, 4, 3);
    gl.bindVertexArray(null);
    buffers = [bP, bK];
    vao = v; nVert = g.nVert;
  }

  /* quantas setas já passaram na fase atual (só nisso o painel muda durante a animação) */
  function contaPassadas() {
    return travessias.filter(function (t) { return t.fase <= U.fase + 1e-9; }).length;
  }

  function atualizaTexto() {
    var calc = !!(fogo && fogo.calculado), comF = !!(fogo && fogo.info && fogo.info.comFocos);
    textoAtual = linhasFronteira({ calculado: calc, comFocos: comF, travessias: travessias, setas: setasVisiveis, temUC: limites.some(function (l) { return l.tipo === 'uc'; }), faseAtual: U.fase, avisoCarga: avisoCarga });
    caixa(textoAtual, legenda);
  }

  /* monta as setas a partir do modelo atual (só quando fogo.info muda) */
  function reconstroi() {
    var info = fogo && fogo.info ? fogo.info : null, res = fogo && fogo.res ? fogo.res : null;
    estado.reconstrucoes++;
    if (!info || !res || !info.comFocos || !(res.duracaoModeloH > 0)) { travessias = []; nVert = 0; estado.setas = 0; estado.tris = 0; estado.travessias = 0; return; }
    var brutas = detectaTravessias(limites, criaHoraFn(res, tminH), { L: area.lado_m || 4000 });
    travessias = rotulaTravessias(brutas, area.focos_t0_utc, tminH, res.duracaoModeloH);
    var visiveis = selecionaVisiveis(travessias);
    var g = montaGeometria(visiveis, altura);
    sobe(g);
    setasVisiveis = visiveis.length;
    estado.setas = g.desenhadas; estado.tris = g.tris; estado.travessias = g.total;
  }

  var gancho = {
    estado: estado,
    atualiza: function () {
      if (fogo && fogo.info && fogo.info !== infoVisto) { infoVisto = fogo.info; reconstroi(); faseVista = -9; ultimasPassadas = -1; atualizaTexto(); }
      if (Math.abs(U.fase - faseVista) > 0.002) {
        faseVista = U.fase;
        var n = contaPassadas();
        if (n !== ultimasPassadas) { ultimasPassadas = n; atualizaTexto(); } // o texto só é reescrito quando o número muda
      }
    },
    visivel: false, // desligada de saída: liga no menu Camadas ("Por onde o fogo entrou")
    desenha: function (R, glx) {
      if (!gancho.visivel || !vao || !nVert) return;
      R.usa(P);
      glx.enable(glx.BLEND); glx.blendFunc(glx.SRC_ALPHA, glx.ONE_MINUS_SRC_ALPHA); glx.depthMask(false);
      glx.enable(glx.POLYGON_OFFSET_FILL); glx.polygonOffset(-2, -8); /* puxa a seta para a câmera: não é cortada pelo chão nem pela mata */
      glx.bindVertexArray(vao);
      glx.drawArrays(glx.TRIANGLES, 0, nVert);
      R.conta(nVert, 1);
      glx.disable(glx.POLYGON_OFFSET_FILL); glx.depthMask(true); glx.disable(glx.BLEND); glx.bindVertexArray(null);
      estado.quadros++;
    }
  };
  Object.defineProperty(gancho, 'lista', { get: function () { return travessias; } }); // para ir até uma seta (teste e "ir até")
  Object.defineProperty(gancho, 'texto', { get: function () { return textoAtual.join('\n'); } });
  Object.defineProperty(gancho, 'legenda', { get: function () { return legenda; } });
  Object.defineProperty(gancho, 'travessias', { get: function () { return travessias; } });
  Object.defineProperty(gancho, 'geometria', { get: function () { return { vertices: nVert, triangulos: estado.tris, setas: estado.setas, travessias: estado.travessias }; } });
  atualizaTexto();
  return gancho;
}
