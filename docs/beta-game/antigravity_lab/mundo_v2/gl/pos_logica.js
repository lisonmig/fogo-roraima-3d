/* gl/pos_logica.js — matemática da fumaça na imagem, sem WebGL (testável no node: teste_pos.mjs).
   Duas partes:
   1) nevoaCombinada: a fumaça entra na névoa que o motor JÁ tem (nevoaD em todos os sombreadores). A extinção total é
      k = ln2/meia + beta; a nova meia-distância é ln2/k, e a cor da névoa é a cor de base misturada com a cor da fumaça
      (fração beta/k). Sem fumaça, devolve exatamente o que entrou: ar limpo fica igual.
   2) paramsDe: parâmetros dos dois passes de tela (pos.js): tinta do sol (multiplicação) e véu do céu + brilho do sol.
   Ar limpo (AOD <= 0,1): extra = 0 => inativo, e nada muda. */
import { AOD_LIMPO } from './fumaca_real.js';

export var LIMIAR_ATIVO = 0.005;     // extra de AOD abaixo disso não muda pixel nenhum
var COR_NEUTRA = [0.66, 0.6, 0.53];  // a mesma da fumaça (fallback se o efeito vier sem cor)
var PESO_LUMA = [0.2126, 0.7152, 0.0722];
var LN2 = Math.LN2;
var FORCA_TINTA = 0.7;               // quanto da tinta do sol vai para a tela (a tinta cheia escureceria demais)
var AOD_TETO = 2;                    // a curva de realce é medida até AOD 2 (acima, o valor de AOD 2 se mantém)
var REALCE_FORCA = 0.7;              // quanto do caminho até o teto visual é percorrido no pico do realce
var REALCE_EXTINCAO = 0.3;           // ganho da extinção da fumaça no meio da faixa (ILUSTRAÇÃO): 0,5 de AOD dá meia-distância da fumaça de ~2,4 km
/* ILUSTRAÇÃO calibrada: véu do céu = CEU_TETO (1 - exp(-(extra/CEU_ESCALA)^CEU_EXP)), extra = AOD - 0,1.
   Contas (AOD 0,29: extra 0,19; AOD 2: extra 1,9):
     0,19/0,9 = 0,211; (0,211)^1,4 = 0,113; 0,9 (1 - e^-0,113) = 0,096  => ~0,10 (céu quase azul com fumaça leve)
     1,9/0,9 = 2,111; (2,111)^1,4 = 2,846; 0,9 (1 - e^-2,846) = 0,848  => ~0,85 (céu marrom-branco com fumaça pesada)
   Forma de "ombro": começa devagar (sem véu no ar quase limpo) e satura perto de 0,9. Não usa o realce h(w). */
var CEU_TETO = 0.9, CEU_ESCALA = 0.9, CEU_EXP = 1.4;

function finito(v, dflt) { return typeof v === 'number' && isFinite(v) ? v : dflt; }
function luma(c) { return c[0] * PESO_LUMA[0] + c[1] * PESO_LUMA[1] + c[2] * PESO_LUMA[2]; }
function limita01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/* ILUSTRAÇÃO / ESTIMADO. Realce visual da faixa média, fora da física do ar (a meia-distância base do motor fica).
   Motivo de leitura: o olho percebe a fumaça mais depressa que a extinção cresce no meio da faixa, e o AOD do CAMS tem
   erro de ordem 0,1 a 0,2. Forma h(w) = 4w(1-w)^2, w = (AOD-0,1)/1,9: zero em ar limpo e em AOD 2 (lá vale a física),
   pico perto de AOD 0,6 a 0,8. Usada em duas coisas: (a) extinção da fumaça, beta x (1 + 0,3 h), o que dá meia-distância
   da fumaça de ~2,4 km em AOD 0,5 (ln2/beta); (b) tinta e cor da névoa puxados para o teto visual, com força 0,7 h. O céu não usa h (véu com CEU_TETO, ver abaixo).
   A curva é monotônica (testada). Nada disso muda a névoa a 50 m nem o ar limpo. */
function forma(aod) {
  var w = Math.min(1, Math.max(0, (finito(aod, AOD_LIMPO) - AOD_LIMPO) / (AOD_TETO - AOD_LIMPO)));
  return 4 * w * (1 - w) * (1 - w);
}
export function realceMeio(aod) { return REALCE_FORCA * forma(aod); }
export function extincaoMeio(aod) { return 1 + REALCE_EXTINCAO * forma(aod); }

/* fração 0..1 da fumaça ACIMA do ar limpo: 0 = limpo, 1 = AOD 0,9 ou mais (escala dos raios de sol em feixes_sol.js) */
export function quantoFumaca(aod) {
  return Math.min(1, Math.max(0, finito(aod, AOD_LIMPO) - AOD_LIMPO) / 0.8);
}

/* extinção extra a uma distância (m) só pela fumaça: 1 - exp(-beta d). Para teste; a conta de verdade é a do motor */
export function hazeEm(beta, dist) {
  return 1 - Math.exp(-finito(beta, 0) * Math.max(0, finito(dist, 0)));
}

/* névoa do motor (nevoaD) com a fumaça somada. fm = meia-distância atual (U.fogMeia sem fumaça); corBase = U.fogCor sem fumaça.
   Devolve { fogMeia, fogCor (array novo), fracao } com fracao = parte da extinção que é fumaça (0..1). */
export function nevoaCombinada(fm, corBase, p) {
  if (!p || !p.ativo) return { fogMeia: fm, fogCor: corBase.slice(), fracao: 0 };
  var kAr = LN2 / fm, k = kAr + p.beta, frac = p.beta / k;
  var tintaSol = p.tintaN.map(function (v) { return 1 + (v - 1) * p.tintaK; }); // tinta do sol na cor da fumaça
  var fumaca = p.cor.map(function (v, i) { return v * tintaSol[i]; });
  var escala = luma(corBase) / Math.max(1e-6, luma(fumaca));
  var corFum = fumaca.map(function (v) { return limita01(v * escala); });
  return {
    fogMeia: LN2 / k,
    fogCor: corBase.map(function (v, i) { return limita01(v * (1 - frac) + corFum[i] * frac); }),
    fracao: frac
  };
}

/**
 * Parâmetros dos passes de tela a partir do efeito da fumaça (efeitoFumaca).
 *  ativo: se algum passe roda (com ativo = false nada é desenhado);
 *  beta: extinção extra (1/m) que entra na névoa do motor (nevoaCombinada);
 *  tintaTela: cor (rgb, 0..1) multiplicada na tela: o maior canal fica em 1 e o resto escurece (sol laranja, sem clarear);
 *  ceu: força do céu esbranquiçado (0..0,95); glow: força do brilho quente em volta do sol (0..0,6);
 *  tintaN: tinta com luminância 1 (referência); cor: cor da fumaça; aod.
 */
export function paramsDe(efeito) {
  var aod = finito(efeito && efeito.aod, AOD_LIMPO), extra = Math.max(0, aod - AOD_LIMPO);
  var cor = efeito && Array.isArray(efeito.cor) && efeito.cor.length === 3 ? efeito.cor.slice() : COR_NEUTRA.slice();
  var inativo = { ativo: false, aod: aod, extra: 0, beta: 0, tintaK: 0, tintaN: [1, 1, 1], tintaTela: [1, 1, 1], ceu: 0, glow: 0, cor: cor, veuCor: cor.slice() };
  if (extra < LIMIAR_ATIVO) return inativo;
  var t = efeito.tinta, tintaN = [1, 1, 1];
  if (Array.isArray(t) && t.length === 3 && t.every(function (v) { return isFinite(v) && v > 0; })) {
    var l = luma(t);
    tintaN = t.map(function (v) { return v / l; });
  }
  var rl = realceMeio(aod), t0 = 1 - Math.exp(-0.9 * extra), tintaK = t0 + (1 - t0) * rl, mx = Math.max(tintaN[0], tintaN[1], tintaN[2]);
  var tintaTela = tintaN.map(function (v) { return 1 + (v / mx - 1) * FORCA_TINTA * tintaK; });
  var sat = 1 - Math.exp(-extra), ceu = CEU_TETO * (1 - Math.exp(-Math.pow(extra / CEU_ESCALA, CEU_EXP)));
  return {
    ativo: true, aod: aod, extra: extra, realce: rl, beta: finito(efeito.beta, extra / 1600) * extincaoMeio(aod), tintaK: tintaK,
    tintaN: tintaN, tintaTela: tintaTela, ceu: ceu, glow: 0.6 * sat, cor: cor,
    veuCor: cor.map(function (v, i) { return v * tintaN[i]; }) // cor da fumaça com a tinta do sol: o shader mistura com o azul fino pelo AOD
  };
}
