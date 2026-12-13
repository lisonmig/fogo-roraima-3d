/* gl/generos_nuvem.js — QUAL nuvem e COM QUE FORMA, a partir do tempo. Puro (sem GL): testado em ../teste_nuvens.mjs.
   Gêneros da classificação da OMM (Atlas Internacional de Nuvens) que aparecem no céu de Roraima:
     baixas  cu_hum  cúmulo humilis: raso e largo, de bom tempo (manhã, ar seco ou estável)
             cu_med  cúmulo mediocris: tão alto quanto largo
             cu_con  cúmulo congestus: torres de couve-flor, inclinadas pelo vento; às vezes já chove
             cb      cumulonimbo: coluna até 8-10 km, BIGORNA achatada no topo puxada pelo vento, base escura,
                     cortina de chuva e farrapos (fractus) por baixo
             sc      estratocúmulo: camada de rolos e blocos com buracos (céu muito coberto e estável)
             st      estrato: camada cinza baixa e lisa (ar quase saturado: base abaixo de ~600 m)
             ns      nimbostrato: camada grossa e escura de chuva contínua
     médias  altocúmulo: "carneirinhos" pequenos em fileiras atravessadas ao vento (3,5 a 4,5 km)
             altostrato: véu cinza (no céu, progs_fx.js)
     altas   cirro: fios penteados pelo vento lá de cima; cirrostrato: véu leitoso com halo de 22° (no céu)
   VARIÁVEIS (Open-Meteo = MODELO do tempo, não medição): cobertura baixa, média e alta; temperatura e ponto de
   orvalho -> BASE da nuvem pela fórmula de Espy (~125 m por grau de diferença); CAPE (energia da convecção) ->
   quanto as nuvens crescem; código WMO (pancada, trovoada); chuva; vento. Sem CAPE: ciclo do dia (a convecção
   cresce da manhã para a tarde) = ESTIMADO. A FORMA de cada nuvem é ILUSTRAÇÃO (sorteio determinístico por
   célula); o GÊNERO segue o tempo e varia de célula para célula: o céu nunca tem uma nuvem igual à outra. */

export var GENEROS = ['cu_hum', 'cu_med', 'cu_con', 'cb', 'sc', 'st', 'ns'];
var BASE_PADRAO = 1000;     // m sobre o chão quando faltam temperatura e orvalho (trópico úmido: 800 a 1500 m)
var M_POR_GRAU = 125;       // fórmula de Espy: base de cúmulo ~125 m por grau entre temperatura e ponto de orvalho
var AC_BASE = 3600, AC_FAIXA = 900; // altocúmulo: 3,6 a 4,5 km sobre o chão
var TOPO_CB = [7500, 2500]; // cumulonimbo: topo da coluna (bigorna) 7,5 a 10 km sobre a base

function passo(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function lim(a, b, x) { return Math.max(a, Math.min(b, x)); }

/** base da nuvem (m sobre o chão) pela fórmula de Espy; null sem dado */
export function baseEspy(T, Td) {
  if (!isFinite(T) || !isFinite(Td)) return null;
  return lim(250, 3000, M_POR_GRAU * Math.max(0, T - Td));
}

/**
 * Estado da atmosfera para as nuvens.
 * @param {object} tempo {nuvens, baixas, medias, altas, chuva, codigo, temp, orvalho, cape, vento, ventoDe}
 * @param {number} hora hora local decimal (0..24)
 * @returns {{base:number, conv:number, baixas:number, medias:number, altas:number, veu:number, chuva:number, fonteBase:string, fonteConv:string}}
 */
export function atmosfera(tempo, hora) {
  var t = tempo || {}, b = baseEspy(t.temp, t.orvalho), cod = t.codigo || 0;
  var conv, fonteConv;
  if (isFinite(t.cape)) { conv = passo(100, 2500, t.cape); fonteConv = 'CAPE do modelo'; }
  else { var h = isFinite(hora) ? hora : 12; conv = 0.12 + 0.5 * passo(9, 14, h) * (1 - passo(17, 21, h)); fonteConv = 'ciclo do dia (ESTIMADO)'; }
  if (cod >= 95) conv = Math.max(conv, 0.9);
  else if (cod >= 80 && cod <= 82) conv = Math.max(conv, 0.6 + 0.1 * (cod - 80));
  var nuv = isFinite(t.nuvens) ? t.nuvens : 0.3;
  var baixas = isFinite(t.baixas) ? t.baixas : nuv * 0.8, medias = isFinite(t.medias) ? t.medias : 0, altas = isFinite(t.altas) ? t.altas : 0;
  var chuva = lim(0, 1, (t.chuva || 0) / 4);
  /* véu: cirrostrato (alto quase fechado) ou altostrato (médio fechado, sem convecção) */
  var veu = Math.max(passo(0.6, 0.95, altas), passo(0.65, 0.95, medias) * 0.85 * (1 - conv * 0.6));
  return { base: b == null ? BASE_PADRAO : b, conv: lim(0, 1, conv), baixas: lim(0, 1, baixas), medias: lim(0, 1, medias), altas: lim(0, 1, altas),
    veu: veu, chuva: chuva, fonteBase: b == null ? 'padrão (sem orvalho)' : 'Espy: temperatura e orvalho do modelo', fonteConv: fonteConv };
}

/**
 * Gênero de uma célula de nuvem baixa. u1, u2 = sorteios da célula (0..1).
 * @returns {string} um de GENEROS
 */
export function escolheGenero(u1, u2, atm) {
  if (atm.chuva > 0.3 && atm.conv < 0.45 && u1 < 0.8) return 'ns'; // chuva contínua sem convecção: camada de chuva
  var estrat = passo(0.5, 0.9, atm.baixas) * (1 - atm.conv * 0.85); // muito coberto e estável: camada
  if (u1 < estrat) return atm.base < 600 ? 'st' : 'sc';
  var nivel = atm.conv + (u2 - 0.5) * 0.45; // vizinhas diferem: cada célula cresce de um jeito
  if (nivel < 0.22) return 'cu_hum';
  if (nivel < 0.5) return 'cu_med';
  if (nivel < 0.8 || atm.conv < 0.55) return 'cu_con';
  return 'cb';
}

/**
 * Bolhas de uma nuvem. Cada bolha: [x, y do centro, z, raio, base, semente, escuro 0..1, achata 0..1 (1 = redonda)].
 * @param {string} gen gênero
 * @param {function(number):number} H sorteio da célula (k -> 0..1)
 * @param {{cx:number, cz:number, s:number, b0:number, q:number, vento:number[], cel:number}} o
 *        s = tamanho, b0 = base absoluta, q = fração de bolhas do nível (1 no máximo), vento = direção unitária [x, z]
 * @param {Array} out recebe as bolhas
 * @returns {{chove:boolean, larg:number}} cortina de chuva
 */
export function formaNuvem(gen, H, o, out) {
  var f = FORMAS[gen] || FORMAS.cu_med;
  return f(H, o, out);
}

function n(q, max, min) { return Math.max(min, Math.round(max * q)); }
function disco(H, k, L) { var a = H(k) * 6.2832, r = Math.sqrt(H(k + 1)) * L; return [Math.cos(a) * r, Math.sin(a) * r * 0.75]; }

var FORMAS = {
  /* cúmulo humilis: panqueca de 4 a 9 bolhas largas e baixas, uma ou duas mais altas no meio */
  cu_hum: function (H, o, out) {
    var L = (300 + 260 * H(1)) * o.s, nb = n(o.q, 8, 3), k;
    for (k = 0; k < nb; k++) { var p = disco(H, 10 + 2 * k, L * 0.85), r = (140 + 100 * H(40 + k)) * o.s; out.push([o.cx + p[0], o.b0 + r * 0.28, o.cz + p[1], r, o.b0, H(60 + k), 0, 0.62]); }
    for (k = 0; k < 1 + (H(2) > 0.5 ? 1 : 0); k++) { var p2 = disco(H, 80 + 2 * k, L * 0.3), r2 = (120 + 60 * H(90 + k)) * o.s; out.push([o.cx + p2[0], o.b0 + r2 * 0.55, o.cz + p2[1], r2, o.b0, H(95 + k), 0, 0.8]); }
    return { chove: false, larg: L };
  },
  /* cúmulo mediocris: base larga e uma torre baixa de couve-flor */
  cu_med: function (H, o, out) {
    var L = (420 + 300 * H(1)) * o.s, torre = (300 + 450 * H(2)) * o.s, nb = n(o.q, 14, 4), nBase = Math.ceil(nb * 0.45), k;
    for (k = 0; k < nb; k++) {
      var r, py, p;
      if (k < nBase) { p = disco(H, 10 + 2 * k, L); r = (170 + 150 * H(40 + k)) * o.s; py = o.b0 + r * 0.3; out.push([o.cx + p[0], py, o.cz + p[1], r, o.b0, H(60 + k), 0, 0.75]); }
      else { var fk = (k - nBase + 1) / (nb - nBase + 1); p = disco(H, 10 + 2 * k, L * (0.6 - 0.35 * fk)); r = (120 + 130 * H(40 + k)) * o.s * (1 - 0.35 * fk); py = o.b0 + r * 0.5 + fk * torre; out.push([o.cx + p[0], py, o.cz + p[1], r, o.b0, H(60 + k), 0, 1]); }
    }
    return { chove: false, larg: L };
  },
  /* cúmulo congestus: 2 ou 3 torres de 1,5 a 3,5 km, cada uma inclinada para onde o vento leva (cisalhamento) */
  cu_con: function (H, o, out) {
    var L = (560 + 420 * H(1)) * o.s, torre = 1500 + 2000 * H(2), nt = 1 + (H(3) > 0.4 ? 1 : 0) + (H(3) > 0.8 ? 1 : 0), nBase = n(o.q, 8, 3), m = n(o.q, 5, 3), k, t;
    for (k = 0; k < nBase; k++) { var p = disco(H, 10 + 2 * k, L), r = (220 + 120 * H(40 + k)) * o.s; out.push([o.cx + p[0], o.b0 + r * 0.3, o.cz + p[1], r, o.b0, H(60 + k), 0.25, 0.7]); }
    for (t = 0; t < nt; t++) {
      var at = H(100 + t) * 6.2832, dt = L * (0.15 + 0.3 * H(105 + t)), tx = o.cx + Math.cos(at) * dt, tz = o.cz + Math.sin(at) * dt * 0.75, alt = torre * (0.55 + 0.45 * H(110 + t));
      for (k = 0; k < m; k++) { // cada nível da torre: 2 bolhas lado a lado (couve-flor larga, não pilha de bolas)
        var fk = (k + 1) / m, inc = alt * fk * 0.14;
        for (var lado = 0; lado < 2; lado++) {
          var u = t * 20 + k * 2 + lado, r2 = (380 - 140 * fk) * (0.8 + 0.4 * H(120 + u)) * o.s, aa = H(150 + u) * 6.2832, dd = r2 * (0.35 + 0.35 * H(180 + u)) * (1 - 0.4 * fk);
          out.push([tx + o.vento[0] * inc + Math.cos(aa) * dd, o.b0 + r2 * 0.45 + fk * alt - lado * r2 * 0.3, tz + o.vento[1] * inc + Math.sin(aa) * dd, r2, o.b0, H(210 + u), 0.15 * (1 - fk), 1]);
        }
      }
    }
    return { chove: H(4) < 0.2, larg: L * 0.8 };
  },
  /* cumulonimbo: coluna grossa até a tropopausa, bigorna achatada puxada pelo vento, base de chumbo e farrapos */
  cb: function (H, o, out) {
    var L = 1700 + 1000 * H(1), topo = TOPO_CB[0] + TOPO_CB[1] * H(2), nc = n(o.q, 22, 6), na = n(o.q, 18, 5), nf = n(o.q, 5, 2), k;
    for (k = 0; k < nc; k++) { // coluna larga (2 a 4 km), afinando pouco até a bigorna
      var fk = k / Math.max(1, nc - 1), p = disco(H, 500 + 2 * k, L * 0.75 * (1 - 0.35 * fk)), r = (850 - 250 * fk) * (0.8 + 0.4 * H(40 + k)), inc = topo * fk * 0.08;
      out.push([o.cx + p[0] + o.vento[0] * inc, o.b0 + r * 0.4 + fk * (topo - 900), o.cz + p[1] + o.vento[1] * inc, r, o.b0, H(60 + k), 1, 1]);
    }
    var ax = o.cx + o.vento[0] * L * 1.1, az = o.cz + o.vento[1] * L * 1.1; // a bigorna escorre para onde o vento de cima sopra
    for (k = 0; k < na; k++) {
      var pa = disco(H, 300 + 2 * k, L * 1.8), ra = 750 + 550 * H(340 + k);
      out.push([ax + pa[0], o.b0 + topo + (H(360 + k) - 0.5) * 300, az + pa[1], ra, o.b0 + topo - 500, H(380 + k), 0.2, 0.4]);
    }
    for (k = 0; k < nf; k++) { // fractus: farrapos baixos sob a base, no ar úmido da chuva
      var pf = disco(H, 400 + 2 * k, L * 0.9), rf = 90 + 90 * H(440 + k), yf = o.b0 - 150 - 220 * H(450 + k);
      out.push([o.cx + pf[0], yf, o.cz + pf[1], rf, yf - rf * 0.3, H(460 + k), 0.85, 0.6]);
    }
    return { chove: true, larg: L * 1.1 };
  },
  /* estratocúmulo: blocos achatados lado a lado na célula, com buracos (a luz passa entre os rolos) */
  sc: function (H, o, out) {
    var g = n(Math.sqrt(o.q), 5, 3), sp = o.cel / g * 1.05, i, j, k = 0;
    for (j = 0; j < g; j++) for (i = 0; i < g; i++, k++) {
      if (H(10 + k) < 0.18) continue;
      var x = o.cx + (i - (g - 1) / 2 + (H(40 + k) - 0.5) * 0.7) * sp, z = o.cz + (j - (g - 1) / 2 + (H(70 + k) - 0.5) * 0.7) * sp, r = sp * (0.55 + 0.28 * H(100 + k));
      out.push([x, o.b0 + r * 0.2, z, r, o.b0, H(130 + k), 0.35, 0.5]);
    }
    return { chove: false, larg: o.cel * 0.5 };
  },
  /* estrato: lençol cinza baixo e quase liso */
  st: function (H, o, out) {
    var g = 3, sp = o.cel / 2.6, i, j, k = 0;
    for (j = 0; j < g; j++) for (i = 0; i < g; i++, k++) {
      var x = o.cx + (i - 1 + (H(10 + k) - 0.5) * 0.4) * sp, z = o.cz + (j - 1 + (H(40 + k) - 0.5) * 0.4) * sp, r = sp * (0.85 + 0.25 * H(70 + k));
      out.push([x, o.b0 + r * 0.08, z, r, o.b0, H(100 + k), 0.55, 0.24]);
    }
    return { chove: false, larg: o.cel * 0.5 };
  },
  /* nimbostrato: camada grossa e escura, duas camadas de bolhas, chuva por baixo */
  ns: function (H, o, out) {
    var g = 3, sp = o.cel / 2.6, i, j, c, k = 0;
    for (c = 0; c < 2; c++) for (j = 0; j < g; j++) for (i = 0; i < g; i++, k++) {
      if (c === 1 && H(5 + k) < 0.35) continue;
      var x = o.cx + (i - 1 + (H(10 + k) - 0.5) * 0.5) * sp, z = o.cz + (j - 1 + (H(40 + k) - 0.5) * 0.5) * sp, r = sp * (0.8 + 0.3 * H(70 + k));
      out.push([x, o.b0 - 120 + r * 0.1 + c * r * 0.3, z, r, o.b0 - 150, H(100 + k), 1, 0.36]);
    }
    return { chove: true, larg: o.cel * 0.55 };
  }
};

/**
 * Altocúmulo: placa de "carneirinhos" em fileiras atravessadas ao vento (ondas no ar a ~4 km).
 * @param {{cx:number, cz:number, chao:number, q:number, vento:number[]}} o
 */
export function altocumulo(H, o, out) {
  var nr = n(o.q, 4, 2), nc = n(o.q, 7, 3), wx = o.vento[0], wz = o.vento[1], px = -wz, pz = wx, b0 = o.chao + AC_BASE + AC_FAIXA * H(1), i, j, k = 0;
  var dAlong = 230 + 90 * H(2), dAcross = 170 + 60 * H(3);
  for (j = 0; j < nr; j++) for (i = 0; i < nc; i++, k++) {
    if (H(10 + k) < 0.25) continue;
    var a = (j - (nr - 1) / 2) * dAlong + (H(40 + k) - 0.5) * 60, c = (i - (nc - 1) / 2) * dAcross + (H(70 + k) - 0.5) * 70, r = 85 + 65 * H(100 + k);
    out.push([o.cx + wx * a + px * c, b0 + r * 0.25, o.cz + wz * a + pz * c, r, b0, H(130 + k), 0, 0.5]);
  }
}
export var ALTO_AC = AC_BASE;
