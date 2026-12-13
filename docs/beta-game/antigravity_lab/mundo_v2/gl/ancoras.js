/* gl/ancoras.js — ÂNCORAS: uma lista de árvores por posição, lida por TODAS as camadas (cartão, perto, copa de cima, caimbé 3D).
   Árvore-âncora = uma planta de geraPlantas (blocos.js, anel 0, mesma semente e células de 10 m). Ela tem UMA posição, UMA altura,
   UM tamanho de copa e UM sorteio de corte (dither). Quem desenha a árvore (cartão de longe, tronco+cartões de perto, copa 3D de cima)
   só muda a escala de desenho; não sorteia outra árvore.

   Conta compartilhada com o sombreador (progs_flora.js, ATLAS_VS): hashPos() em inteiros (Math.imul e uint do GLSL dão o mesmo
   bit a bit), então "o cartão some" e "a copa aparece" usam o MESMO número por árvore, sem seno (que difere entre CPU e GPU).

   Tudo aqui é ILUSTRAÇÃO (forma e tamanho de copa); a posição e a densidade vêm de blocos.js (ver flora_longe_perto.md). */

var SALT_DITHER = 0x51;
var K_DITHER = Math.imul(SALT_DITHER, 0x9e3779b1) >>> 0; // constante do sal (já multiplicada): a mesma em JS e no GLSL
var DOSSEL_MIN = 2;          // m: abaixo disso não há copa de cima (mata baixa vira tapete de cartões)
var RAIO_COPA_MIN = 2.2, RAIO_COPA_MAX = 7.5; // m (ILUSTRAÇÃO): o teto segue RAIO_MAX_COPA de copas_alto.js

/* sorteio por posição, em inteiros: x,z quantizados em 1/16 m (exato em float32 e em GLSL: floor(x*16+0.5)) */
export function hashPos(x, z) {
  var qx = Math.floor(Math.fround(x) * 16 + 0.5), qz = Math.floor(Math.fround(z) * 16 + 0.5);
  var h = Math.imul(qx | 0, 0x27d4eb2d) ^ Math.imul(qz | 0, 0x165667b1) ^ K_DITHER;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/* corte da árvore: 0..1. Cartão e copa 3D usam a mesma regra: o cartão some onde dither < suavização(agl) e a copa aparece ali */
export function dither(x, z) { return hashPos(x, z) / 4294967296; }

/* altura da árvore-âncora (m): dossel medido x fração sorteada (a mesma conta do cartão em flora.js) */
export function alturaAncora(temDossel, dossel, tinta, esc) {
  return temDossel ? Math.max(6, dossel * (0.88 + 0.3 * tinta)) : 19.5 * esc;
}
/* raio da copa (m) de uma âncora: ILUSTRAÇÃO, proporcional à altura, com um pouco de tamanho sorteado pela própria âncora */
export function raioCopa(h, esc) {
  var r = 0.36 * h * (0.9 + 0.2 * esc);
  return r < RAIO_COPA_MIN ? RAIO_COPA_MIN : r > RAIO_COPA_MAX ? RAIO_COPA_MAX : r;
}

function fraque(v) { return v - Math.floor(v); }
/* espécie (tipo de copa de cima) de uma âncora: 0 couve-flor, 1 emergente (guarda-chuva), 2 estreita, 3 embaúba.
   Vem só da posição e da fração de tinta da âncora: quem a lê vê o mesmo tipo em qualquer camada. ILUSTRAÇÃO. */
export function especie(a, dossel) {
  var s = fraque(a.tinta * 5.3 + dither(a.x, a.z) * 1.7);
  var emerg = a.tinta > 0.95 && dossel > 12;
  return emerg ? 1 : s < 0.06 ? 3 : s < 0.22 ? 2 : 0;
}

/* lista de âncoras de um retângulo de células: fica com as árvores de TIPO CARTÃO dado (4 mata, 5 lavrado, 6 buriti).
   B = blocos.js (window.MundoBlocos ou require); tab = TABELA (plantas.js); sem = semente do mapa.
   Devolve função (x0, z0, tam) -> [{x, z, esc, rot, tinta, tipo}] (tipo = tipo do cartão no anel 0). */
export function criaAncoras(B, campo, tab, sem) {
  var t = { classes: tab.classes, umido: tab.umido, manchas: tab.manchas, borda: tab.borda, capim: null, fina: {}, queimado: {}, aneis: tab.aneis }; // sem capim: só árvores
  var saida = B.criaSaidaPlantas(2400), C = B.CAMPOS;
  return function (x0, z0, tam) {
    var n = B.geraPlantas(campo, t, x0, z0, tam, 0, sem, saida, false), d = saida.dados, out = [], k, o;
    for (k = 0; k < n; k++) {
      o = k * C;
      out.push({ x: d[o], z: d[o + 1], esc: d[o + 2], rot: d[o + 3], tinta: d[o + 4], tipo: d[o + 5] });
    }
    return out;
  };
}

export var DOSSEL_MINIMO = DOSSEL_MIN;
export var SALT = SALT_DITHER;
