/* gl/perto_malhas.js — geometria do anel perto (troncos, sapopemas, caules e folhas 3D). PURO (sem GL, roda no Node).
   Portado de floresta-amazonia/mata.js (tubos, linhaTorta, comGalhos, perfilSapo, malhaPlanta): mesmas curvas, mesmos números,
   para a mata perto continuar a MESMA aprovada no tablet. Cada malha sai como { atrs: [[Float32Array, nComp], ...], idx: Uint16Array, tris }. */
import { LISTA, sorteio, norm, cruz, mais } from './plantas_mata.js';

var TAU = Math.PI * 2;
export var LIM_FOLHAS = [175, 165, 195, 175, 160, 225, 36, 34];
export var FASES_SAPO = [0, 1.15, 2.25, 3.35, 4.45, 5.45];

function malha(atrs, idx) {
  var m = { atrs: atrs.map(function (a) { return [new Float32Array(a[0]), a[1]]; }), idx: null, tris: idx.length / 3 };
  m.idx = new Uint16Array(idx);
  return m;
}

/* tubos CCW externos. perfil(t, y) opcional (sapopema). Atributos: centro C, deslocamento D, normal N, uv U (u, y ou comprimento, AO de cavidade) */
export function tubos(linhas, lados, perfil) {
  var C = [], D = [], N = [], U = [], I = [];
  linhas.forEach(function (pts) {
    var b = C.length / 3;
    pts.forEach(function (p, i) {
      var a = pts[Math.max(0, i - 1)], z = pts[Math.min(pts.length - 1, i + 1)], d = norm([z[0] - a[0], z[1] - a[1], z[2] - a[2]]);
      var x = norm(cruz(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), y = cruz(d, x);
      var maxR = 1;
      if (perfil) { for (var j0 = 0; j0 <= lados; j0++) { var r0 = p[3] * perfil(j0 / lados * TAU, p[1]); if (r0 > maxR) maxR = r0; } }
      for (var j = 0; j <= lados; j++) {
        var t = j / lados * TAU, r = p[3] * (perfil ? perfil(t, p[1]) : 1), n = [0, 1, 2].map(function (k) { return x[k] * Math.cos(t) + y[k] * Math.sin(t); });
        var cavAO = 1.0;
        if (perfil) {
          var e = 0.05, dr = (perfil(t + e, p[1]) - perfil(t - e, p[1])) / (2 * e) * p[3];
          var tg = [0, 1, 2].map(function (k) { return -x[k] * Math.sin(t) + y[k] * Math.cos(t); });
          var nn = norm(mais([n[0] * r, n[1] * r, n[2] * r], tg, -dr));
          N.push(nn[0], nn[1], nn[2]);
          var rel = r / Math.max(1.0, maxR), naBase = Math.max(0, 1 - p[1] / 0.22);
          cavAO = 1.0 - naBase * Math.pow(Math.max(0, 1.0 - rel * 1.12), 1.35) * 0.62;
        } else N.push(n[0], n[1], n[2]);
        C.push(p[0], p[1], p[2]); D.push(n[0] * r, n[1] * r, n[2] * r); U.push(j / lados * (perfil ? 3.5 : 1), p[1], cavAO);
        if (i && j < lados) { var k = b + i * (lados + 1) + j, q = lados + 1; I.push(k - q, k - q + 1, k, k - q + 1, k + 1, k); }
      }
    });
  });
  return malha([[C, 3], [D, 3], [N, 3], [U, 3]], I);
}

function linhaTorta(r, n, torto, afila) {
  var f = r() * TAU, g = r() * TAU, pts = [];
  for (var i = 0; i <= n; i++) { var t = i / n; pts.push([Math.sin(t * 3.1 + f) * torto - Math.sin(f) * torto, t, Math.sin(t * 2.3 + g) * torto - Math.sin(g) * torto, 1 - t * afila]); }
  return pts;
}
function comGalhos(r, n, torto, q) {
  var tr = linhaTorta(r, n, torto, 0.55), L = [tr];
  for (var i = 0; i < q; i++) {
    var t = 0.5 + 0.48 * (i + r()) / q, a = r() * TAU, p = tr[Math.min(n, Math.round(t * n))], c = 0.14 + r() * 0.12;
    L.push([[p[0], p[1], p[2], 0.34], [p[0] + Math.cos(a) * c * 0.5, p[1] + c * 0.28, p[2] + Math.sin(a) * c * 0.5, 0.22], [p[0] + Math.cos(a) * c, p[1] + c * 0.75, p[2] + Math.sin(a) * c, 0.07]]);
  }
  return L;
}

/* tronco de árvore: a MESMA curva e os MESMOS galhos no perto (7 lados) e no longe (4 lados): zero salto aos 14 m */
export function malhasTronco() {
  var linhas = comGalhos(sorteio(41), 6, 0.017, 4), tr6 = linhas[0], tr3 = [tr6[0], tr6[2], tr6[4], tr6[6]];
  return { perto: tubos(linhas, 7, null), longe: tubos([tr3].concat(linhas.slice(1, 3)), 4, null) }; // longe: 2 dos 4 galhos (56 triângulos)
}

/* perfil compartilhado da sapopema (abas) */
export function perfilSapo(t, y, k) {
  var m = 0;
  for (var i = 0; i < FASES_SAPO.length; i++) {
    var a = FASES_SAPO[i] + k * 0.5 + Math.sin(y * 15 + i) * 0.08 * Math.max(0, 1 - y / 0.18);
    var d = Math.abs(((t - a + 9.42477) % TAU) - Math.PI);
    m = Math.max(m, Math.exp(-d * d * 56) * (0.72 + 0.52 * ((i * 7 + k * 3) % 5) / 5));
  }
  return 0.88 + m * 3.8 * Math.pow(Math.max(0, 1 - y / 0.17), 2.15);
}
/* sapopema: UMA malha de 28 lados (um desenho só; o protótipo usava 36 perto e 16 longe). Saia em y = -0.025 (enterrada) esconde qualquer declive */
export function malhasSapo() {
  var pts = [], ys = [-0.025, 0, 0.010, 0.022, 0.036, 0.055, 0.080, 0.115, 0.155, 0.22, 0.44, 0.72, 1];
  ys.forEach(function (y) { pts.push([0, y, 0, 1 - Math.max(0, y) * 0.45]); });
  var f = function (t, y) { return perfilSapo(t, Math.max(0, y), 0); };
  return tubos([pts], 20, f);
}
export function malhaCaule() { return tubos([linhaTorta(sorteio(777), 5, 0.055, 0.85)], 3, null); }

/* planta 3D (folhas do atlas + caules): P, N, U = (u, v, ao). maxF limita as folhas (mesmo corte do original) */
export function malhaPlanta(pl, maxF) {
  var fs = pl.folhas, p = [], n = [], u = [], idx = [], r = sorteio(5), k = 1;
  if (fs.length > maxF) { k = Math.min(1.35, Math.sqrt(fs.length / maxF)); fs = fs.filter(function () { return r() < maxF / pl.folhas.length; }); }
  var hMax = 0.1; fs.forEach(function (f) { hMax = Math.max(hMax, f.p[1]); });
  fs.forEach(function (f) {
    var lado = norm(cruz(f.d, f.n)), c = f.c * k, l = f.l * k * 0.5, b = p.length / 3, cel = f.t < 0 ? 3 : f.t > 0.8 ? 2 : f.t > 0.28 ? 1 : 0;
    var ao = 0.44 + 0.56 * Math.min(1, f.p[1] / hMax) * 0.72 + 0.14 * Math.min(1, Math.hypot(f.p[0], f.p[2]) / 1.2);
    var larga = f.l > 0.048, borda = larga ? [[0, 0], [0.15, -0.6], [0.42, -1], [0.75, -0.66], [1, 0], [0.75, 0.66], [0.42, 1], [0.15, 0.6]] : [[0, 0], [0.4, -1], [1, 0], [0.4, 1]];
    borda.forEach(function (q) {
      var v = mais(mais(mais(f.p, f.d, q[0] * c), lado, q[1] * l), f.n, Math.abs(q[1]) * l * 0.35 - f.q * q[0] * q[0] * c * 0.6);
      p.push(v[0], v[1], v[2]);
      var nn = norm(mais(mais(f.n, lado, -q[1] * 0.75), f.d, f.q * q[0])); n.push(nn[0], nn[1], nn[2]);
      u.push((cel * 512 + 6 + q[0] * 500) / 2048, (1792 + 128 + q[1] * 118) / 3072, ao * (q[0] < 0.1 ? 0.72 : 1));
    });
    (larga ? [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 6], [0, 6, 7]] : [[0, 1, 2], [0, 2, 3]]).forEach(function (t) { idx.push(b + t[0], b + t[1], b + t[2]); });
  });
  pl.caules.forEach(function (pts) {
    var fino = pts[0][3] < 0.010, q = fino ? [pts[0], pts[pts.length - 1]] : pts, b = p.length / 3;
    q.forEach(function (c, i) {
      for (var j = 0; j < 3; j++) {
        var t = j / 3 * TAU, x = Math.cos(t), z = Math.sin(t), rr = Math.max(0.005, c[3]);
        var nn = norm([x, 0.2, z]);
        p.push(c[0] + x * rr, c[1], c[2] + z * rr); n.push(nn[0], nn[1], nn[2]); u.push((512 + 40 + j * 60) / 2048, (1792 + 60 + i * 12) / 3072, 0.36);
        if (i) { var a = b + i * 3 + j, e = b + i * 3 + (j + 1) % 3; idx.push(a - 3, e - 3, a, e - 3, e, a); }
      }
    });
  });
  return malha([[p, 3], [n, 3], [u, 3]], idx);
}

/* as 7 espécies de planta 3D (tipos 0..6 do atlas; 7 = mudas ficam só como cartão) */
export var N_PLANTAS_3D = 7;
export function malhasPlantas3D() {
  var out = [];
  for (var i = 0; i < N_PLANTAS_3D; i++) out.push(malhaPlanta(LISTA[i].f(), LIM_FOLHAS[i]));
  return out;
}
