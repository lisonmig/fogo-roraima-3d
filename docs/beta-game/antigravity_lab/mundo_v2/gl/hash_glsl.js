/* gl/hash_glsl.js — sorteio do CORTE por posição (dither) em GLSL, uma cópia para o perto e para o médio.
   É a mesma conta de hashPos() de ancoras.js (inteiros, bit a bit em CPU e GPU). Quem inclui: progs_flora.js (ATLAS_VS) e progs_perto.js (CARTAO_VS).
   Entrada: posição de mundo (iA.xz), quantizada em 1/16 m. Saída: uint de 32 bits; ditherPos() devolve 0..1. */
export var HASH_POS_GLSL = `
uint hashPos(vec2 p){int qx=int(floor(p.x*16.+.5));int qz=int(floor(p.y*16.+.5));uint h=uint(qx)*0x27d4eb2du^uint(qz)*0x165667b1u^260931841u;h^=h>>15u;h*=0x85ebca6bu;h^=h>>13u;h*=0xc2b2ae35u;h^=h>>16u;return h;}
float ditherPos(vec2 p){return float(hashPos(p))/4294967296.;}
`;
