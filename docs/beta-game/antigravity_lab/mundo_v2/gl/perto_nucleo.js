/* gl/perto_nucleo.js — contas puras do anel PERTO (sem GL, roda no Node).
   Janela de 11 x 11 células de 10 m em torno da câmera, em vagas circulares (célula (i,j) -> vaga (j mod 11)*11 + (i mod 11)):
   andar uma célula só troca as 11 vagas que entraram. Cada célula é gerada por semente (i, j, semente do mapa): mesma célula = mesmas plantas.
   Camadas: floresta (árvores, cartões de copa, sub-bosque, caules; janela inteira), plantas (zona <= 3 células), mudas (zona <= 2).
   Registro de instância = 12 floats: iA (x,y,z,escala) iB (...) iC (...), ver cada camada. Sem alocação depois de criado. */

import { naClareira } from './vitrine.js';
import { alturaAncora, raioCopa } from './ancoras.js';

export var N = 13, TAM = 10, MEIO = 6, N_VAGAS = N * N;
export var SOBE = 0.25;            // o chão do perto fica 25 cm acima do terreno (some qualquer diferença de interpolação)
export var ALTURA_REF = 19.5;      // altura média das árvores do protótipo aprovado (m)
export var ZONA_PLANTAS = 4, ZONA_MUDAS = 3;
export var F = 12;                 // floats por registro
export var CAP = { arv: 14, cau: 24, card: 150, pl: 150, mu: 170 };
export var DENS_ARV = 5.25, DENS_SUB = 4.6, DENS_CIPO = 0.8, DENS_CAULE = 16.8, DENS_PL_A = 53, DENS_PL_B = 51, DENS_MUDA = 155;
export var D_ARV = 48, D_CAULE = 22, D_PLANTA = 28, D_MUDA = 15; // distância de sumiço (m) de cada camada
var SALT = { flo: 1, pl: 2, mu: 3 };
var TAU = Math.PI * 2, NL = 6, PASSO_LAT = TAM / (NL - 1) * 1; // lattice 6x6 a cada 2 m

var TOPO_TRONCO = 0.88; // fração da altura da árvore até onde vai o tronco (o resto fica escondido na copa)
function hash3(i, j, s) {
  var h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
export function semente(txt) {
  var h = 2166136261, s = String(txt);
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/* fator de escala das árvores a partir do dossel medido (m). Sem dado (0 e sem arquivo): 1 */
export function fatorDossel(d, temDados) {
  if (!temDados) return 1;
  var k = Math.max(d, 3) / ALTURA_REF;
  return k > 1.9 ? 1.9 : k;
}
/* ---- borda da mata, por ponto e com ruído (compartilhado com o médio em flora.js: mesma regra nos dois lados) ----
   O ponto é deslocado por um ruído de valor (período ~14 m, amplitude AMP_BORDA) antes de consultar a classe: a borda sai irregular,
   sem a reta do pixel de 10 m. aberto(): fração de amostras em volta (raios 8 e 20 m) que NÃO são mata: 0 = interior, ~0,5 = borda reta. */
export var AMP_BORDA = 7;
function vr(i, j, s) { return hash3(i, j, s) / 4294967296; }
function vn(x, z, s) {
  var fx = Math.floor(x), fz = Math.floor(z), tx = x - fx, tz = z - fz;
  tx = tx * tx * (3 - 2 * tx); tz = tz * tz * (3 - 2 * tz);
  var a = vr(fx, fz, s), b = vr(fx + 1, fz, s), c = vr(fx, fz + 1, s), d = vr(fx + 1, fz + 1, s);
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}
export function ptMata(campo, x, z) {
  var u = x / 14, w = z / 14;
  return campo.classe(x + (vn(u, w, 101) - 0.5) * 2 * AMP_BORDA, z + (vn(u + 7.3, w + 3.1, 202) - 0.5) * 2 * AMP_BORDA) === 0;
}
var DIR8 = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];
export function aberto(campo, x, z) {
  var n = 0;
  for (var a = 0; a < 8; a++) {
    if (!ptMata(campo, x + DIR8[a][0] * 8, z + DIR8[a][1] * 8)) n++;
    if (!ptMata(campo, x + DIR8[a][0] * 20, z + DIR8[a][1] * 20)) n++;
  }
  return n / 16;
}
/* abertura 0..1 -> "luz de borda" 0..1 (sai em 0,5: já é borda plena) */
export function luzBorda(ab) { return ab * 2 > 1 ? 1 : ab * 2; }

export function slotDe(i, j) { return (((j % N) + N) % N) * N + (((i % N) + N) % N); }
export function celulaDe(v) { return Math.floor(v / TAM); }
/* nascimento do perto (uma célula nova ganha DUR_NASCE s de rampa desde a hora em que chegou, no relógio uTempo) */
export var DUR_NASCE = 0.7;
export function rampaNasce(t, tNasc) { var k = (t - tNasc) / DUR_NASCE; return k <= 0 ? 0 : k >= 1 ? 1 : k; }
/* valor de nascimento por vaga (N x N, mesma ordem de slotDe): 0 se a vaga não tem a célula da janela (ainda não chegou: o médio cobre),
   senão a rampa desde tNasc[v]. Quem sobe: perto.js (textura uNasc). */
export function nasceVagas(out, J, chave, tNasc, t) {
  out.fill(0);
  for (var dj = -MEIO; dj <= MEIO; dj++) for (var di = -MEIO; di <= MEIO; di++) {
    var ci = J.ci + di, cj = J.cj + dj, v = slotDe(ci, cj);
    if (chave.i[v] === ci && chave.j[v] === cj) out[v] = rampaNasce(t, tNasc[v]);
  }
  return out;
}

/* ---- janela: quais células, em que ordem (da mais perto para a mais longe) ---- */
export function criaJanela() {
  var ordem = [], a, b;
  for (b = -MEIO; b <= MEIO; b++) for (a = -MEIO; a <= MEIO; a++) ordem.push([a, b]);
  ordem.sort(function (p, q) { return p[0] * p[0] + p[1] * p[1] - q[0] * q[0] - q[1] * q[1] || p[1] - q[1] || p[0] - q[0]; });
  var od = new Int8Array(N_VAGAS * 2);
  ordem.forEach(function (o, k) { od[k * 2] = o[0]; od[k * 2 + 1] = o[1]; });
  var J = { ci: 1e9, cj: 1e9, ordem: od, n: N_VAGAS };
  /* devolve true se a câmera mudou de célula */
  J.atualiza = function (x, z) {
    var i = celulaDe(x), j = celulaDe(z);
    if (i === J.ci && j === J.cj) return false;
    J.ci = i; J.cj = j; return true;
  };
  J.cobre = function (i, j) { return Math.abs(i - J.ci) <= MEIO && Math.abs(j - J.cj) <= MEIO; };
  return J;
}

/* ---- armazém: registros por vaga e camada ---- */
export function criaArmazem() {
  var A = {};
  ['arv', 'cau', 'card', 'pl', 'mu'].forEach(function (k) {
    A[k] = new Float32Array(N_VAGAS * CAP[k] * F);
    A['n_' + k] = new Uint16Array(N_VAGAS);
  });
  // chave (i,j) de cada camada por vaga: floresta, plantas, mudas
  A.chave = [0, 1, 2].map(function () { return { i: new Int32Array(N_VAGAS).fill(-2147483648), j: new Int32Array(N_VAGAS).fill(-2147483648) }; });
  A.cheio = 0;
  return A;
}

/* ---- gerador por célula ----
   campo: classe, chao, dossel, agua. opc: { semente, temDossel, luz(x,z), vitrine, esqueleto(x,z,dap,h,borda) }
   (luz = fator de manchas de sol 0.36..2.2; esqueleto devolve { esp, e:{h,dap,tinta} } quando a árvore deve virar esqueleto
   inteiro em arvore.js, ou null; essas árvores saem em G.esq e não ganham tronco nem cartões aqui) */
export function criaGerador(campo, opc) {
  var sem = opc.semente | 0, temDossel = !!opc.temDossel, luz = opc.luz || function () { return 1; };
  var vit = opc.vitrine || null; // modo vitrine: clareira sem nada + um espécime no centro
  function livre(x, z) { return !naClareira(vit, x, z); }
  var s = 1, lat = new Float32Array(NL * NL), aguaL = new Float32Array(NL * NL);
  var tx = new Float32Array(CAP.arv), tz = new Float32Array(CAP.arv), tg = new Uint8Array(CAP.arv);
  function semeia(i, j, salt) { s = hash3(i, j, sem + salt * 7919) || 1; }
  function u() { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  var G = { u: u, semeia: semeia };

  /* chão e água em 6 x 6 pontos (2 m) da célula; as plantas apoiam-se nele por bilinear (igual ao chão desenhado) */
  G.lattice = function (i, j) {
    var x0 = i * TAM, z0 = j * TAM, a, b, p = TAM / (NL - 1);
    for (b = 0; b < NL; b++) for (a = 0; a < NL; a++) {
      lat[b * NL + a] = campo.chao(x0 + a * p, z0 + b * p) + SOBE;
      aguaL[b * NL + a] = campo.agua(x0 + a * p, z0 + b * p);
    }
    return lat;
  };
  G.lat = lat;
  function bil(v, x0, z0, x, z) {
    var fx = (x - x0) / TAM * (NL - 1), fz = (z - z0) / TAM * (NL - 1);
    var a = fx | 0, b = fz | 0; if (a > NL - 2) a = NL - 2; if (b > NL - 2) b = NL - 2;
    var tx_ = fx - a, tz_ = fz - b, k = b * NL + a;
    return (v[k] * (1 - tx_) + v[k + 1] * tx_) * (1 - tz_) + (v[k + NL] * (1 - tx_) + v[k + NL + 1] * tx_) * tz_;
  }
  G.chaoEm = function (i, j, x, z) { return bil(lat, i * TAM, j * TAM, x, z); };
  G.aguaEm = function (i, j, x, z) { return bil(aguaL, i * TAM, j * TAM, x, z); };

  function poe(A, camada, v, a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3) {
    var n = A['n_' + camada][v], cap = CAP[camada];
    if (n >= cap) { A.cheio++; return; }
    var o = (v * cap + n) * F, d = A[camada];
    d[o] = a0; d[o + 1] = a1; d[o + 2] = a2; d[o + 3] = a3; d[o + 4] = b0; d[o + 5] = b1; d[o + 6] = b2; d[o + 7] = b3;
    d[o + 8] = c0; d[o + 9] = c1; d[o + 10] = c2; d[o + 11] = c3;
    A['n_' + camada][v] = n + 1;
  }
  /* MESMA regra do médio (flora.js): mata é o ponto com classe 0. A célula é amostrada em 5 x 5 pontos: 0 = sem mata (nada a gerar),
     o resto gera por ponto (cada instância confere a mata no próprio x,z), sem buraco na borda. G.mata = mais da metade (chão de folhiço) */
  function ptM(x, z) { return ptMata(campo, x, z); }
  function celMata(i, j) {
    var n = 0, a, b;
    for (b = 0; b < 5; b++) for (a = 0; a < 5; a++) if (ptM(i * TAM + (a + 0.5) * 2, j * TAM + (b + 0.5) * 2)) n++;
    return n;
  }

  /* árvores, cartões de copa, sub-bosque, cipoais e caules */
  G.floresta = function (A, v, i, j) {
    A.n_arv[v] = 0; A.n_cau[v] = 0; A.n_card[v] = 0;
    G.esq = []; // árvores desta célula que viram esqueleto inteiro (arvore.js), ex.: castanheira emergente; zera antes de qualquer saída
    var k = A.chave[0]; k.i[v] = i; k.j[v] = j;
    var nm = celMata(i, j); G.mata = nm > 0; // o chão desenha a célula; o alfa por vértice (perto.js) dissolve a borda
    if (nm === 0) return;
    G.lattice(i, j);
    var x0 = i * TAM, z0 = j * TAM, nT = 0, t, q, m, x = 0, z = 0;
    semeia(i, j, SALT.flo);
    /* ILUSTRAÇÃO: o dossel é o das ÂNCORAS (mesma árvore do cartão de longe e da copa de cima, ancoras.js); o sorteio próprio do perto
       fica só com o sub-bosque, cipós e caules (miúdo). Antes: 5,25 árvores por célula sorteadas aqui, outra lista das do cartão. */
    var abC = luzBorda(aberto(campo, x0 + 5, z0 + 5)), kc = fatorDossel(campo.dossel(x0 + 5, z0 + 5), temDossel), ks = Math.min(1.3, Math.max(0.5, kc));
    var ancs = opc.ancoras ? opc.ancoras(x0, z0, TAM) : [];
    G.esq = [];
    for (t = 0; t < ancs.length; t++) {
      var a = ancs[t];
      x = a.x; z = a.z;
      var abT = luzBorda(aberto(campo, x, z)), dosA = temDossel ? campo.dossel(x, z) : 19.5;
      var h = alturaAncora(temDossel, dosA, a.tinta, a.esc), rcA = raioCopa(h, a.esc);
      var raio = (0.1 + 0.035 * h) * Math.min(1.2, Math.max(0.5, kc)), gy = G.chaoEm(i, j, x, z), lz = luz(x, z) * 0.55 + 0.45;
      semeia(i, j, SALT.flo + 300 + t);
      var esq = opc.esqueleto ? opc.esqueleto(x, z, h > 20 ? 0.5 : 0.25, h, abT) : null;
      if (esq) { G.esq.push({ esp: esq.esp, e: esq.e, x: x, z: z, semente: hash3(i, j, t + 991) }); continue; }
      /* o tronco termina DENTRO da copa (88% da altura) e ganha um tufo central em cima: antes a copa sorteada em volta
         às vezes não cobria a ponta e o topo aparecia como um toco cortado reto */
      poe(A, 'arv', v, x, gy - 0.12, z, h * TOPO_TRONCO, raio, a.rot, lz * (0.7 + u() * 0.6), a.tinta, gy, h > 20 ? 1 : 0, 1, abT);
      var nc = Math.round((4 + rcA * 1.5 + (h > 20 ? 2 : 0)) * 0.75), ke = Math.max(0.55, Math.sqrt(Math.min(1.3, Math.max(0.5, kc))));
      poe(A, 'card', v, x, gy + h * 0.9 + 0.4, z, (1.05 + u() * 0.4) * ke, u() < 0.5 ? -1 : 1, 0.62 + u() * 0.75, u() * 2 - 1, 8 + Math.floor(u() * 4), gy, D_ARV, abT, 0);
      for (m = 0; m < nc; m++) {
        var tt = u(), bb = u() * TAU, dd = rcA * Math.sqrt(u()), ccx = x + Math.cos(bb) * dd, ccz = z + Math.sin(bb) * dd;
        if (!ptM(ccx, ccz)) continue; // a copa da borda não passa para a campina (mesma regra de mata de todo o resto)
        poe(A, 'card', v, ccx, gy + h * (0.6 + 0.43 * tt) + 0.4, ccz, (0.8 + u() * 0.65) * ke,
          u() < 0.5 ? -1 : 1, 0.62 + u() * 0.75, u() * 2 - 1, 8 + Math.floor(u() * 4), gy, D_ARV, abT, 0);
      }
    }
    var nSub = Math.floor(DENS_SUB + u());
    for (t = 0; t < nSub; t++) {
      x = x0 + u() * TAM; z = z0 + u() * TAM;
      if (G.aguaEm(i, j, x, z) >= 0.2 || !ptM(x, z) || !livre(x, z)) continue;
      poe(A, 'card', v, x, G.chaoEm(i, j, x, z) - 0.15, z, (0.5 + u() * 0.55) * ks, u() < 0.5 ? -1 : 1, (0.55 + u() * 0.5) * (0.6 + 0.5 * luz(x, z)), u() * 2 - 1, 12 + Math.floor(u() * 3), G.chaoEm(i, j, x, z), D_ARV, abC, 0);
    }
    var nCipo = Math.floor(DENS_CIPO + u());
    for (t = 0; t < nCipo; t++) {
      x = x0 + u() * TAM; z = z0 + u() * TAM;
      if (G.aguaEm(i, j, x, z) >= 0.2 || !ptM(x, z) || !livre(x, z)) continue;
      poe(A, 'card', v, x, G.chaoEm(i, j, x, z) - 0.3, z, (0.6 + u() * 0.6) * ks, u() < 0.5 ? -1 : 1, 0.5 + u() * 0.6, u() * 2 - 1, 15, G.chaoEm(i, j, x, z), D_ARV, abC, 0);
    }
    var nCau = Math.floor(DENS_CAULE + u());
    for (t = 0; t < nCau; t++) {
      x = x0 + u() * TAM; z = z0 + u() * TAM;
      if (G.aguaEm(i, j, x, z) >= 0.2 || !ptM(x, z) || !livre(x, z)) continue;
      var fino = u(), gyc = G.chaoEm(i, j, x, z);
      var hc = (2.5 + fino * 5.5) * ks; // vara do sub-bosque: até ~8 m (antes 14,5 m de pau pelado, que de cima parecia poste)
      poe(A, 'card', v, x, gyc + hc * 0.92, z, (0.45 + fino * 0.35) * ks, u() < 0.5 ? -1 : 1, 0.55 + u() * 0.5, u() * 2 - 1, 8 + Math.floor(u() * 4), gyc, D_ARV, abC, 0); // folhas na ponta da vara
      poe(A, 'cau', v, x, gyc - 0.05, z, hc, 0.011 + fino * fino * 0.036, u() * TAU, luz(x, z) * 0.6 + 0.35, (u() < 0.75 ? 0 : 1) + u() * 0.98, gyc, 0, 0, 0);
    }
    if (vit && vit.e.dono === 'arvore' && vit.x >= x0 && vit.x < x0 + TAM && vit.z >= z0 && vit.z < z0 + TAM) especime(A, v, i, j);
  };

  /* o espécime da vitrine: tronco com a altura e o DAP da espécie, copa em cúpula (meia elipsoide) cheia de cartões */
  function especime(A, v, i, j) {
    var e = vit.e, x = vit.x, z = vit.z, gy = G.chaoEm(i, j, x, z), h = e.h, rc = e.copa, fundo = h * e.prof, m;
    semeia(i, j, SALT.flo + 99);
    if (e.galhos) { // o esqueleto (arvore.js) desenha tronco, galhos e copa; aqui fica só o pé com sapopema e casca do anel perto
      poe(A, 'arv', v, x, gy - 0.12, z, Math.min(3, h * 0.12), e.dap * 0.5, u() * TAU, 0.8, e.tinta || 0, gy, e.dap > 0.46 ? 1 : 0, 1, 0.3);
      return;
    }
    poe(A, 'arv', v, x, gy - 0.12, z, h, e.dap * 0.5, u() * TAU, 0.8, e.tinta || 0, gy, e.dap > 0.46 ? 1 : 0, 1, 0.3); // luz de borda baixa: casca com a cor dela, não lavada de sol
    var nc = Math.min(CAP.card - A.n_card[v], Math.round(10 + rc * rc * 0.9));
    for (m = 0; m < nc; m++) {
      var rr = Math.sqrt(u()), bb = u() * TAU, cima = Math.sqrt(Math.max(0, 1 - rr * rr)); // cúpula: no meio mais alta, na borda mais baixa
      var y = gy + h - fundo + fundo * cima * (0.55 + 0.45 * u()) + 0.4;
      poe(A, 'card', v, x + Math.cos(bb) * rr * rc, y, z + Math.sin(bb) * rr * rc, 0.9 + u() * 0.7,
        u() < 0.5 ? -1 : 1, 0.7 + u() * 0.6, u() * 2 - 1, 8 + Math.floor(u() * 4), gy, D_ARV, 1, 0);
    }
  }

  /* plantas do sub-bosque (tipos 0..6 do atlas): cartão de longe, folhas 3D a menos de 3,2 m */
  function plantasCom(A, camada, v, i, j, camadaChave, salt, n0, tipos, e0, e1) {
    var k = A.chave[camadaChave]; k.i[v] = i; k.j[v] = j; A['n_' + camada][v] = 0;
    if (celMata(i, j) === 0) return;
    G.lattice(i, j);
    var x0 = i * TAM, z0 = j * TAM, kd = fatorDossel(campo.dossel(x0 + 5, z0 + 5), temDossel), ke = Math.min(1.15, Math.max(0.6, Math.sqrt(kd)));
    semeia(i, j, salt);
    for (var a = 0; a < tipos.length; a++) {
      var cfg = tipos[a], n = Math.floor(cfg.n + u());
      for (var t = 0; t < n; t++) {
        var x = x0 + u() * TAM, z = z0 + u() * TAM, tp = cfg.lista[Math.floor(u() * cfg.lista.length)];
        var e = (cfg.e0 + u() * (cfg.e1 - cfg.e0)) * ke, fl = u() < 0.5 ? -1 : 1, lzz = u(), tint = u() * 2 - 1, rot = u() * TAU;
        if (G.aguaEm(i, j, x, z) >= 0.2 || !ptM(x, z) || !livre(x, z)) continue; // vitrine: chão da clareira só com folhiço
        var gy = G.chaoEm(i, j, x, z);
        poe(A, camada, v, x, gy - 0.03, z, e, fl, luz(x, z) * (0.6 + lzz * 0.6), tint, tp, gy, camada === 'pl' ? D_PLANTA : D_MUDA, rot, 0);
      }
    }
  }
  var TIPOS_PL = [{ n: DENS_PL_A, lista: [0, 0, 1, 2, 2, 3, 3], e0: 0.42, e1: 1.12 }, { n: DENS_PL_B, lista: [4, 4, 4, 5, 6, 6], e0: 0.5, e1: 1.22 }];
  var TIPOS_MU = [{ n: DENS_MUDA, lista: [7], e0: 0.75, e1: 1.85 }];
  G.plantas = function (A, v, i, j) { plantasCom(A, 'pl', v, i, j, 1, SALT.pl, 0, TIPOS_PL); };
  G.mudas = function (A, v, i, j) { plantasCom(A, 'mu', v, i, j, 2, SALT.mu, 0, TIPOS_MU); };
  return G;
}

/* ---- estado: janela + fila de gerações com orçamento de tempo ---- */
export function criaEstado(campo, opc) {
  var J = criaJanela(), A = criaArmazem(), G = criaGerador(campo, opc);
  var fila = new Int32Array(N_VAGAS * 3 * 4), nF = 0, ini = 0;
  var E = { janela: J, A: A, G: G, geradas: [0, 0, 0], pendentes: 0, mudouCelula: false };
  var RAIO = [MEIO, ZONA_PLANTAS, ZONA_MUDAS], FN = [G.floresta, G.plantas, G.mudas], CAMADAS = [['arv', 'cau', 'card'], ['pl'], ['mu']];

  function precisa(c, v, i, j) { var k = A.chave[c]; return k.i[v] !== i || k.j[v] !== j; }
  /* camada 0 sempre antes da 1 e da 2 (a vaga pode ter mudado de dono); mais perto primeiro */
  function enfileira() {
    nF = 0; ini = 0;
    for (var c = 0; c < 3; c++) for (var o = 0; o < N_VAGAS; o++) {
      var di = J.ordem[o * 2], dj = J.ordem[o * 2 + 1];
      if (Math.max(Math.abs(di), Math.abs(dj)) > RAIO[c]) continue;
      var i = J.ci + di, j = J.cj + dj, v = slotDe(i, j);
      if (c > 0 && precisa(0, v, i, j)) { /* a vaga ainda é de outra célula: zera aqui, a floresta vem primeiro na fila */ }
      if (!precisa(c, v, i, j)) continue;
      if (c > 0 && A.chave[c].i[v] !== i) for (var q = 0; q < CAMADAS[c].length; q++) A['n_' + CAMADAS[c][q]][v] = 0;
      fila[nF * 4] = c; fila[nF * 4 + 1] = v; fila[nF * 4 + 2] = i; fila[nF * 4 + 3] = j; nF++;
    }
    E.pendentes = nF;
  }
  /* x,z da câmera; agora() relógio em ms; orcamento em ms e maxCel em células por chamada (<= 0 / ausente: sem limite). Devolve true se algo foi gerado */
  E.atualiza = function (x, z, agora, orcamento, maxCel) {
    E.mudouCelula = J.atualiza(x, z);
    if (E.mudouCelula) {
      // vagas que mudaram de dono perdem as camadas 1 e 2 (as chaves ficam diferentes até serem regeradas)
      enfileira();
    }
    if (ini >= nF) return false;
    var t0 = agora(), feito = false, nCel = 0;
    while (ini < nF) {
      var c = fila[ini * 4], v = fila[ini * 4 + 1], i = fila[ini * 4 + 2], j = fila[ini * 4 + 3];
      // dono mudou desde que entrou na fila? (a janela já andou: enfileira refeito acima, então aqui é sempre atual)
      if (c === 0 || A.chave[0].i[v] === i && A.chave[0].j[v] === j) { FN[c](A, v, i, j); E.geradas[c]++; feito = true; if (opc.aoGerar) opc.aoGerar(c, v, i, j, G); }
      ini++; nCel++;
      if (maxCel > 0 && nCel >= maxCel) break;
      if (orcamento > 0 && agora() - t0 > orcamento) break;
    }
    E.pendentes = nF - ini;
    return feito;
  };
  return E;
}
