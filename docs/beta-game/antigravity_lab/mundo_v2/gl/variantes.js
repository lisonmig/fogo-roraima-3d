/* gl/variantes.js — VARIANTES DE ÁRVORE: N_VARIANTES por espécie, procedurais (sem textura nova, sem desenho extra).
   O índice da variante é hashPos(x, z) % N_VARIANTES (ancoras.js), o MESMO do cartão (flora.js): uma árvore longe (cartão),
   perto (esqueleto arvore.js) e na copa 3D (copa3d.js) é a mesma variante.
   Copa 3D (copa3d.js): o molde é um só por espécie; a variante entra como 4 números por instância (tabela uniforme uVarC),
   então não há desenho a mais. Esqueleto (arvore.js): a variante muda a forma antes de gerar a árvore (CPU).
   Funções puras (sem GL): o teste mundo/teste_variantes.mjs conta as variantes reais. ILUSTRAÇÃO: forma, não medida. */
import { hashPos } from './ancoras.js';

export var N_VARIANTES = 10;

/* faixa de cada parâmetro: [mínimo, máximo] */
var FAIXA_COPA = { larg: [0.7, 1.35], alt: [0.6, 1.4], cai: [0, 0.8], falha: [0, 0.28] };
var FAIXA_ESQ = { alt: [0.8, 1.25], torto: [0.3, 2.2], ang: [0.8, 1.2], galhos: [0.75, 1.35], lenP: [0.8, 1.2], tufo: [0.6, 1.45], achata: [0.5, 1.4] };
var SAL_COPA = 0x3c6ef372, SAL_ESQ = 0x1b873593;

/* variante da árvore-âncora (x, z em metros): o mesmo índice do cartão (flora.js) */
export function indiceVariante(x, z) { return hashPos(x, z) % N_VARIANTES; }

/* gerador determinístico (mulberry32) */
function sorte(semente) {
  var a = semente >>> 0;
  return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* uma coluna de valores por parâmetro, espalhados pela faixa (estratos embaralhados): as variantes não repetem valor */
function tabela(semente, nomes, faixas) {
  var u = sorte(semente), colunas = nomes.map(function (nome) {
    var ordem = [], i, j, t, lo = faixas[nome][0], hi = faixas[nome][1];
    for (i = 0; i < N_VARIANTES; i++) ordem.push(i);
    for (i = N_VARIANTES - 1; i > 0; i--) { j = Math.floor(u() * (i + 1)); t = ordem[i]; ordem[i] = ordem[j]; ordem[j] = t; }
    return ordem.map(function (estrato) { return lo + (hi - lo) * (estrato + u()) / N_VARIANTES; });
  });
  var out = [], k, o;
  for (k = 0; k < N_VARIANTES; k++) { o = {}; nomes.forEach(function (nome, c) { o[nome] = colunas[c][k]; }); out.push(o); }
  return out;
}

/* 10 variantes de copa 3D da espécie esp (índice de ESPECIES_COPA):
   larg = largura da folhagem · alt = esticada (<1 achatada, >1 alta) · cai = caimento das pontas · falha = fração de ramos que faltam (recortes) */
export function variantesCopa(esp) {
  return tabela(SAL_COPA ^ Math.imul(esp + 1, 0x9e3779b1), ['larg', 'alt', 'cai', 'falha'], FAIXA_COPA);
}

/* 10 variantes do esqueleto da espécie esp (índice de FORMAS):
   alt = altura · torto = quanto o tronco entorta · ang = abertura dos galhos · galhos = nº de galhos principais · lenP = comprimento dos galhos
   tufo = tamanho dos tufos de folhagem · achata = copa mais chata ou mais alta */
export function variantesEsqueleto(esp) {
  return tabela(SAL_ESQ ^ Math.imul(esp + 1, 0x85ebca77), ['alt', 'torto', 'ang', 'galhos', 'lenP', 'tufo', 'achata'], FAIXA_ESQ);
}

/* forma de uma árvore com a variante v aplicada (não altera f): arvore.js gera a árvore com ela */
export function formaVariante(f, v) {
  return Object.assign({}, f, {
    torto: f.torto * v.torto,
    ang: f.ang * v.ang,
    nP: [Math.max(2, Math.round(f.nP[0] * v.galhos)), Math.max(2, Math.round(f.nP[1] * v.galhos))],
    lenP: f.lenP * v.lenP,
    tufo: [f.tufo[0] * v.tufo, f.tufo[1] * v.tufo],
    achata: Math.min(1, f.achata * v.achata),
  });
}

/* tabela para o sombreador: 4 floats por variante (larg, alt, cai, falha), espécie a espécie: índice = esp * N_VARIANTES + k */
export function tabelaCopaFloat(nEspecies) {
  var out = [], i;
  for (i = 0; i < nEspecies; i++) variantesCopa(i).forEach(function (v) { out.push(v.larg, v.alt, v.cai, v.falha); });
  return new Float32Array(out);
}
