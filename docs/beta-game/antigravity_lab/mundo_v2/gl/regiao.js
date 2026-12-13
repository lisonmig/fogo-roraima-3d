/* gl/regiao.js — REGRAS DE ONDE CADA ESPÉCIE OCORRE em Roraima (o que é verdade no mapa, não estética).
   Castanheira (Bertholletia excelsa): nativa só no centro-sul do estado (Caracaraí, São João da Baliza, Caroebe,
   Rorainópolis; Tonini et al., Embrapa Roraima) e sempre EMERGENTE: 40–50 m, copa acima do dossel, ~2 por hectare.
   Por isso ela não entra mais no sorteio das copas do dossel (copa3d) e aparece só como árvore de esqueleto inteiro
   (arvore.js), gerada pelo anel perto no lugar de uma árvore grande. Genérico: outras regras por latitude entram aqui.
   As demais árvores GRANDES da mata (DAP > 46 cm) também viram esqueleto, na versão leve, com a espécie da copa do lugar. */
import { especieDaCopa } from './copa3d.js';
import { FORMAS } from './arvore.js';

export var LAT_MAX_CASTANHEIRA = 2.0; // °N: de Caracaraí (1,8°N) para o sul
var ESP_CASTANHEIRA = 1, DAP_GRANDE = 0.46, CHANCE_EMERGENTE = 0.07;
var H_MIN = 38, H_MAX = 50, FATOR_H = 1.4;

function sorte(x, z) { var h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return h - Math.floor(h); }

/** a castanheira é nativa nesta latitude? */
export function castanheiraNativa(lat) { return typeof lat === 'number' && lat <= LAT_MAX_CASTANHEIRA; }

/**
 * Decide, para o anel perto, quais árvores viram esqueleto inteiro. Devolve a função esqueleto(x, z, dap, h, borda)
 * esperada por perto_nucleo.js (null = árvore comum).
 * @param {number} lat latitude da área (°)
 */
export function criaEsqueletos(lat) {
  var temCastanha = castanheiraNativa(lat);
  return function (x, z, dap, h, borda) {
    if (dap < DAP_GRANDE) return null;
    var k = sorte(z * 1.7, x * 0.9);
    if (temCastanha && sorte(x, z) < CHANCE_EMERGENTE)
      return { esp: ESP_CASTANHEIRA, e: { h: Math.min(H_MAX, Math.max(H_MIN, h * FATOR_H)), dap: 1.2 + 0.8 * k, tinta: 0.3 } };
    var esp = especieDaCopa(x, z, borda || 0);
    if (!FORMAS[esp]) return null; // bambu e palmeira não têm esqueleto de árvore
    return { esp: esp, e: { h: h, dap: dap, tinta: 0.1 + 0.8 * k, leve: true } };
  };
}
