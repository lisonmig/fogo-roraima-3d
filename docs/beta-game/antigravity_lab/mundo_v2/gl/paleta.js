/* gl/paleta.js — PALETA DE COPA: a ÚNICA fonte da cor da mata.
   Uma cor por espécie de copa (os 4 tipos de ancoras.js especie()), 3 variantes por espécie (variante = hashPos % 3)
   e uma floração rara (hashPos % 24 == 0). Quem lê: cartão do atlas no médio (progs_flora.js), cartão e folhagem do perto
   (progs_perto.js), mosaico do dossel e faixa de satélite (progs_terreno.js), copas do alto (progs_copas.js) e copa 3D (copa3d.js).
   Unidade: albedo linear (verde de mata viva, saturado; sem amarelo-limão nem menta). Cada copa desvia de matiz por instância (MATIZ_VAR).
   ILUSTRAÇÃO de cor: valores escolhidos para a mata de Roraima em luz de dia, não medidos por espectro.

   GLSL gerado daqui (PALETA_GLSL), então CPU e GPU leem a mesma tabela e o mesmo sorteio (hashPal = hashPos, bit a bit). */

import { hashPos, especie } from './ancoras.js';

export var ESP_NOMES = ['couve-flor', 'emergente', 'estreita', 'embauba'];

/* [espécie][variante] = albedo linear RGB */
export var PALETA_ESP = [
  [[0.10, 0.24, 0.05], [0.14, 0.30, 0.06], [0.12, 0.27, 0.07]], /* couve-flor: verde de mata, médio */
  [[0.12, 0.27, 0.05], [0.15, 0.32, 0.06], [0.13, 0.29, 0.06]], /* emergente: um tico mais claro */
  [[0.09, 0.21, 0.04], [0.12, 0.26, 0.05], [0.14, 0.30, 0.07]], /* estreita: a mais escura */
  [[0.13, 0.25, 0.06], [0.17, 0.31, 0.08], [0.15, 0.28, 0.07]]  /* embaúba: verde claro */
];
/* copa florida (1 em 24): verde-claro com um fio de ocre. Nada de amarelo-limão: era ele que pintava as manchas amarelas e mentas */
export var COR_FLOR = [0.16, 0.30, 0.06];
/* média de referência do mosaico (cor de copa "média") */
export var COR_MEDIA = [0.14, 0.30, 0.06];
/* variação de matiz por instância: h em -1..1 (bits altos do hashPal); a copa vai a p*(1+MATIZ_VAR*h). Mesma conta em JS e GLSL */
export var MATIZ_VAR = [0.10, 0.06, -0.14];
/* média linear (t^2) dos texels opacos do atlas_biomas*.webp: o cartão é normalizado por ela, a cor vem da paleta */
export var MEDIA_CARTAO = [0.0865, 0.106, 0.0339];
export var MOD_FLOR = 24, MOD_VARIANTE = 3;

/* cor de uma copa: espécie (0..3) e hash da posição (uint, hashPos) */
export function corCopa(esp, hp) {
  var base = hp % MOD_FLOR === 0 ? COR_FLOR : PALETA_ESP[esp][hp % MOD_VARIANTE];
  return variaPal(base, hp);
}

/* h em -1..1 tirado dos bits altos do hash (os da variante são os baixos: independentes) */
export function matizH(hp) { return ((hp >>> 24) - 127.5) / 127.5; }

/* albedo com a variação de matiz desta instância (o mesmo que variaH no GLSL) */
export function variaPal(c, hp) {
  var h = matizH(hp);
  return [c[0] * (1 + MATIZ_VAR[0] * h), c[1] * (1 + MATIZ_VAR[1] * h), c[2] * (1 + MATIZ_VAR[2] * h)];
}

/* cor de uma âncora (ancoras.js): mesma espécie e mesmo sorteio que o cartão e a copa 3D usam */
export function corDaAncora(a, dossel) {
  return corCopa(especie(a, dossel), hashPos(a.x, a.z));
}

function vec3Glsl(c) { return 'vec3(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }

/* GLSL: mesma conta de hashPos (ancoras.js, progs_flora.js ATLAS_VS) e mesma tabela. Incluir em cada sombreador que usa. */
export var PALETA_GLSL = `
const vec3 PAL_ESP[12]=vec3[12](${PALETA_ESP.map(e => e.map(vec3Glsl).join(',')).join(',')});
const vec3 PAL_FLOR=${vec3Glsl(COR_FLOR)};
const vec3 PAL_MEDIA=${vec3Glsl(COR_MEDIA)};
const vec3 MEDIA_CARTAO=${vec3Glsl(MEDIA_CARTAO)};
const vec3 MATIZ_VAR=${vec3Glsl(MATIZ_VAR)};
uint hashPal(vec2 p){int qx=int(floor(p.x*16.+.5));int qz=int(floor(p.y*16.+.5));uint h=uint(qx)*0x27d4eb2du^uint(qz)*0x165667b1u^260931841u;h^=h>>15u;h*=0x85ebca6bu;h^=h>>13u;h*=0xc2b2ae35u;h^=h>>16u;return h;}
int especiePal(float tinta,uint hp){if(tinta>.95)return 1;float s=fract(tinta*5.3+float(hp)*2.3283064e-10*1.7);return s<.06?3:(s<.22?2:0);}
float matizH(uint hp){return (float(hp>>24u)-127.5)/127.5;} /* = matizH de paleta.js (JS) */
vec3 variaH(vec3 p,float h){return p*(1.+MATIZ_VAR*h);} /* = variaPal de paleta.js; copa3d usa com o h do centro da copa */
vec3 variaPal(vec3 p,uint hp){return variaH(p,matizH(hp));}
vec3 corPal(float tinta,uint hp){if(hp%${MOD_FLOR}u==0u)return variaPal(PAL_FLOR,hp);return variaPal(PAL_ESP[especiePal(tinta,hp)*3+int(hp%3u)],hp);}
vec3 corEsp(int esp,uint hp){if(hp%${MOD_FLOR}u==0u)return variaPal(PAL_FLOR,hp);return variaPal(PAL_ESP[esp*3+int(hp%3u)],hp);} /* espécie já conhecida (copas_alto: tipo vem de ancoras.especie) */
/* cartão do atlas: a COR é a da paleta; o texel só dá o brilho (luma / luma média do atlas). Normalizar por canal amplificava o azul e virava amarelo/menta */
vec3 cartaoPal(vec3 c,vec3 pal){return pal*(dot(c,vec3(.3,.6,.1))/dot(MEDIA_CARTAO,vec3(.3,.6,.1)));}
vec3 tintaPal(vec3 c,vec3 pal){return pal*(dot(c,vec3(.3,.6,.1))/dot(PAL_MEDIA,vec3(.3,.6,.1)));} /* perto: brilho do próprio atlas (não o dos cartões de longe), matiz da paleta */
`;
