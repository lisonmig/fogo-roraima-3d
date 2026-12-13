/* gl/plantas_mata.js — cópia de floresta-amazonia/plantas.js (módulo ES; a geometria não mudou) — botânica amazônica 100% coerente com ../floresta/img/atlas0..6.webp.
   As 16 espécies de LISTA mantêm a geometria EXATA assada no atlas (zero troca de silhueta ao cruzar PERTO).
   Samambaia de barranco é exportada à parte como malha 3D pura (com fade suave à distância, sem cartão divergente). */
function sorteio(s) {
    var a = s >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function mais(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
  var TAU = Math.PI * 2;

  function nova(semente) { return { r: sorteio(semente), folhas: [], caules: [] }; }

  function folha(pl, p, d, c, l, tom, queda) {
    var r = pl.r;
    d = norm([d[0], d[1] - (queda === undefined ? 0.25 : queda) * (0.5 + r()), d[2]]);
    var lado = norm(cruz(d, [(r() - 0.5) * 0.7, 1, (r() - 0.5) * 0.7]));
    pl.folhas.push({ p: p, d: d, n: norm(cruz(lado, d)), c: c, l: l, q: 0.12 + r() * 0.3, t: tom });
  }

  function caule(pl, p, d, comp, r0, r1, seg, torto, sobe) {
    var r = pl.r, pts = [p.concat(r0)], v = norm(d), passo = comp / seg;
    for (var i = 1; i <= seg; i++) {
      v = norm([v[0] + (r() - 0.5) * torto, v[1] + (r() - 0.5) * torto * 0.5 + sobe, v[2] + (r() - 0.5) * torto]);
      p = mais(p, v, passo);
      pts.push(p.concat(r0 + (r1 - r0) * i / seg));
    }
    pl.caules.push(pts);
    return pts;
  }
  function em(pts, t) {
    var f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i, a = pts[i], b = pts[i + 1];
    return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], d: norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  }
  function tomFolha(r) { var x = r(); return x < 0.08 ? 0.9 + r() * 0.1 : x < 0.11 ? -1 : r() * 0.55; }

  function ramo(pl, p, d, comp, nf, cf, lf, raio) {
    var r = pl.r, pts = caule(pl, p, d, comp, raio, raio * 0.35, 4, 0.35, -0.04);
    for (var i = 0; i < nf; i++) {
      var e = em(pts, 0.18 + 0.82 * (i + r() * 0.5) / nf), s = i % 2 ? 1 : -1;
      var lado = norm(cruz(e.d, [0, 1, 0])), k = 0.75 + r() * 0.5;
      folha(pl, e.p, [lado[0] * s + e.d[0] * 0.7, (r() - 0.35) * 0.4, lado[2] * s + e.d[2] * 0.7], cf * k, lf * k, tomFolha(r));
    }
    var fim = em(pts, 1);
    folha(pl, fim.p, fim.d, cf, lf, r() < 0.3 ? 1 : 0.5);
  }

  function arvoreta(s, o) {
    var pl = nova(s), r = pl.r, n = o.caules || 1, c, i;
    for (c = 0; c < n; c++) {
      var a = r() * TAU, h = o.h * (c ? 0.5 + r() * 0.4 : 1);
      var t = caule(pl, [Math.cos(a) * 0.12 * c, 0, Math.sin(a) * 0.12 * c], [(r() - 0.5) * (c ? 0.7 : 0.2), 1, (r() - 0.5) * (c ? 0.7 : 0.2)], h, o.raio, o.raio * 0.3, 7, 0.22, 0.12);
      var nr = Math.max(3, Math.round(o.ramos * h / o.h)), giro = r() * TAU;
      for (i = 0; i < nr; i++) {
        var f = o.ini + (1 - o.ini) * (i + r() * 0.4) / nr, e = em(t, Math.min(1, f));
        giro += 2.4 + (r() - 0.5) * 1.6;
        f = Math.min(1, Math.max(o.ini, f + (r() - 0.5) * 0.16)); e = em(t, f);
        var cr = o.cr * (1.15 - 0.75 * Math.pow((f - o.ini) / (1 - o.ini), 1.5)) * (0.7 + r() * 0.5);
        var sobe = r() * 0.9 - 0.05, g2 = giro + (r() < 0.5 ? 0.8 : -0.8);
        ramo(pl, e.p, [Math.cos(giro), sobe, Math.sin(giro)], cr, o.nf, o.cf, o.lf, o.raio * 0.35);
        var meio = em(pl.caules[pl.caules.length - 1], 0.3 + r() * 0.3);
        ramo(pl, meio.p, [Math.cos(g2), sobe * 0.6, Math.sin(g2)], cr * 0.7, Math.round(o.nf * 0.7), o.cf * 0.9, o.lf * 0.9, o.raio * 0.25);
        if (r() < 0.5) ramo(pl, meio.p, [Math.cos(giro * 2 - g2), sobe, Math.sin(giro * 2 - g2)], cr * 0.55, Math.round(o.nf * 0.6), o.cf * 0.9, o.lf * 0.9, o.raio * 0.25);
      }
    }
    return pl;
  }

  function tufos(s, h) {
    var pl = nova(s), r = pl.r;
    [[0, 0, 1], [0.5, -0.3, 0.62], [-0.6, 0.2, 0.8], [0.2, 0.5, 0.4]].forEach(function (q) {
      var t = caule(pl, [q[0], 0, q[1]], [0.1 + q[0] * 0.3, 1, 0.05], h * q[2], 0.026, 0.012, 8, 0.25, 0.1);
      [0.3, 0.45, 0.62, 0.78, 0.9, 1].forEach(function (f, k) {
        var e = em(t, f), a0 = r() * TAU, fim = e;
        if (k < 5) {
          var a = r() * TAU, b = caule(pl, e.p, [Math.cos(a), 0.5, Math.sin(a)], 0.45 + r() * 0.6, 0.012, 0.007, 4, 0.3, 0.08);
          fim = em(b, 1);
        }
        for (var i = 0; i < 11; i++) {
          var g = a0 + i * 2.4, sobe = 0.75 - i * 0.1;
          folha(pl, mais(fim.p, [0, -1, 0], i * 0.015), [Math.cos(g), sobe, Math.sin(g)], 0.3 * (0.7 + r() * 0.5), 0.1 * (0.8 + r() * 0.4), i < 2 ? 0.9 : tomFolha(r), 0.45);
        }
      });
    });
    return pl;
  }

  function palmeira(s, nfr, compF, estipe) {
    var pl = nova(s), r = pl.r;
    var t = caule(pl, [0, 0, 0], [0.04, 1, 0.02], estipe, 0.03, 0.025, 4, 0.1, 0.1), topo = em(t, 1).p;
    for (var i = 0; i < nfr; i++) {
      var a = i * 2.4 + r() * 0.5, sobe = 1.7 - 1.5 * i / nfr, L = compF * (0.8 + r() * 0.35);
      var pts = [topo.concat(0.012)], v = norm([Math.cos(a), sobe, Math.sin(a)]), p = topo, seg = 8, k;
      for (k = 1; k <= seg; k++) { v = norm([v[0], v[1] - 0.17, v[2]]); p = mais(p, v, L / seg); pts.push(p.concat(0.012 * (1 - k / (seg + 1)))); }
      pl.caules.push(pts);
      for (k = 0; k < 13; k++) {
        var f = 0.22 + 0.78 * k / 13, e = em(pts, f), lado = norm(cruz(e.d, [0, 1, 0])), cl = L * 0.3 * Math.sin(0.5 + f * 2.35);
        for (var s2 = -1; s2 <= 1; s2 += 2)
          folha(pl, e.p, [lado[0] * s2 + e.d[0] * 0.55, e.d[1] * 0.4 + 0.1, lado[2] * s2 + e.d[2] * 0.55], cl, 0.036 + r() * 0.012, tomFolha(r) * 0.6, 0.35);
      }
    }
    return pl;
  }

  function ervaLarga(s) {
    var pl = nova(s), r = pl.r;
    for (var i = 0; i < 24; i++) {
      var a = i * 2.4, L = 0.3 + r() * 0.75;
      var b = caule(pl, [Math.cos(a) * 0.07, 0, Math.sin(a) * 0.07], [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4], L, 0.009, 0.006, 4, 0.2, 0), e = em(b, 1);
      folha(pl, e.p, [Math.cos(a) * 0.9, 0.75 - r() * 0.5, Math.sin(a) * 0.9], 0.38 + r() * 0.25, 0.13 + r() * 0.06, tomFolha(r), 0.4);
    }
    return pl;
  }

  function mudas(s) {
    var pl = nova(s), r = pl.r;
    for (var m = 0; m < 4; m++) {
      var x = (r() - 0.5) * 0.45, z = (r() - 0.5) * 0.45, h = 0.12 + r() * 0.28, a0 = r() * TAU;
      var t = caule(pl, [x, 0, z], [0, 1, 0], h, 0.004, 0.003, 3, 0.2, 0), n = 4 + Math.floor(r() * 4);
      for (var i = 0; i < n; i++) {
        var a = a0 + i * 2.4, e = em(t, 0.5 + 0.5 * i / n);
        folha(pl, e.p, [Math.cos(a), 0.4, Math.sin(a)], 0.09 + r() * 0.09, 0.034 + r() * 0.02, tomFolha(r), 0.3);
      }
    }
    return pl;
  }

  function copa(s, R, nr, nf, cf) {
    var pl = nova(s), r = pl.r;
    for (var i = 0; i < nr; i++) {
      var a = r() * TAU, y = r() * 1.5 - 0.55, d = norm([Math.cos(a), y, Math.sin(a)]);
      var pts = caule(pl, [(r() - 0.5) * R * 0.9, -R * 0.45 + r() * R * 0.4, (r() - 0.5) * R * 0.9], d, R * (0.6 + r() * 0.4), 0.022, 0.006, 5, 0.6, 0.06);
      for (var k = 0; k < 6; k++) {
        var e = em(pts, 0.25 + 0.75 * k / 5), b = r() * TAU;
        ramo(pl, e.p, [Math.cos(b) + d[0], r() * 0.7, Math.sin(b) + d[2]], R * (0.22 + r() * 0.2), nf, cf, cf * 0.4, 0.006);
      }
    }
    return pl;
  }

  function arvoreMeia(s, h) {
    var pl = nova(s), r = pl.r;
    var t = caule(pl, [0, 0, 0], [0.05, 1, 0], h * 0.93, 0.075, 0.025, 12, 0.16, 0.15), giro = r() * TAU;
    for (var i = 0; i < 40; i++) {
      var f = Math.min(1, 0.12 + 0.88 * (i + r() * 3) / 42), e = em(t, f);
      giro += 2.4 + r() - 0.5;
      var b = caule(pl, e.p, [Math.cos(giro), r() * 0.9, Math.sin(giro)], (0.7 + r() * 1.8) * (1.15 - 0.45 * f), 0.022, 0.008, 5, 0.4, 0.03);
      for (var k = 0; k < 7; k++) {
        var q = em(b, 0.3 + 0.7 * k / 5), g = r() * TAU;
        ramo(pl, q.p, [Math.cos(g) + q.d[0], r() * 0.4, Math.sin(g) + q.d[2]], 0.5 + r() * 0.4, 9, 0.17, 0.065, 0.007);
      }
    }
    return pl;
  }

  function cipoal(s, h) {
    var pl = nova(s), r = pl.r;
    for (var i = 0; i < 9; i++) {
      var x = (r() - 0.5) * 3.2, pts = [], n = 18, f = r() * 6, k;
      for (k = 0; k <= n; k++) pts.push([x + Math.sin(k * 0.5 + f) * 0.22, h * k / n, Math.cos(k * 0.4 + f) * 0.3, 0.012 + r() * 0.008]);
      pl.caules.push(pts);
      for (k = 0; k < 210; k++) {
        var e = em(pts, Math.pow(r(), 0.8)), a = r() * TAU;
        folha(pl, e.p, [Math.cos(a), 0.1, Math.sin(a)], 0.13 + r() * 0.12, 0.07 + r() * 0.04, tomFolha(r), 0.7);
      }
    }
    return pl;
  }

  // Samambaia amazônica exclusiva de margem úmida (usada sempre em 3D puro com fade suave, sem troca para cartão!)
  function samambaia(s) {
    var pl = nova(s), r = pl.r;
    for (var i = 0; i < 10; i++) {
      var a = i * 2.39996 + r() * 0.28, L = 0.65 + r() * 0.52;
      var pts = [[0, 0.03, 0, 0.007]], v = norm([Math.cos(a) * 0.75, 0.88 - (i / 10) * 0.42, Math.sin(a) * 0.75]), p = [0, 0.03, 0];
      for (var k = 1; k <= 6; k++) { v = norm([v[0], v[1] - 0.18, v[2]]); p = mais(p, v, L / 6); pts.push(p.concat(0.006 * (1 - k / 8))); }
      pl.caules.push(pts);
      for (var j = 0; j < 9; j++) {
        var f = 0.18 + 0.80 * j / 9, e = em(pts, f), lado = norm(cruz(e.d, [0, 1, 0])), cl = L * 0.23 * Math.sin(0.4 + f * 2.5);
        for (var s2 = -1; s2 <= 1; s2 += 2)
          folha(pl, e.p, [lado[0] * s2 + e.d[0] * 0.35, e.d[1] * 0.28 + 0.10, lado[2] * s2 + e.d[2] * 0.35], cl, Math.min(0.042, cl * 0.34), tomFolha(r) * 0.45, 0.28);
      }
    }
    return pl;
  }

  // Trepadeira/epífita ajustada exatamente à superfície real da sapopema (recebe função raioLocal(ang, yNorm))
  function trepadeiraAderida(s, raioLocal, hTree) {
    var pl = nova(s), r = pl.r;
    for (var v = 0; v < 4; v++) {
      var ang0 = v * 1.57 + 0.35 + r() * 0.35, pts = [];
      for (var i = 0; i <= 14; i++) {
        var t = i / 14, y = 0.18 + t * 4.6, yN = y / hTree;
        var a = ang0 + Math.sin(t * 4.5 + v) * 0.14;
        var rad = raioLocal(a, yN) + 0.018;
        pts.push([Math.cos(a) * rad, y, -Math.sin(a) * rad, 0.010 - t * 0.004]);
      }
      pl.caules.push(pts);
      for (var k = 0; k < 22; k++) {
        var f = 0.06 + 0.90 * (k + r() * 0.5) / 22, e = em(pts, f);
        var fora = norm([e.p[0], 0.12, e.p[2]]);
        var lat = norm(cruz(fora, [0, 1, 0])), s2 = (k % 2 ? 1 : -1);
        folha(pl, e.p, [fora[0] * 0.72 + lat[0] * s2 * 0.65, 0.18 - r() * 0.32, fora[2] * 0.72 + lat[2] * s2 * 0.65], 0.15 + r() * 0.11, 0.08 + r() * 0.045, k % 7 === 0 ? 0.85 : tomFolha(r) * 0.40, 0.40);
      }
    }
    return pl;
  }

  // 16 espécies idênticas às células assadas em ../floresta/img/atlas0..6.webp (0% morphing perto/longe!)
  var LISTA = [
    { id: 'arvoretaA', w: 3, h: 4.5, f: function () { return arvoreta(11, { h: 3.9, raio: 0.024, ramos: 14, ini: 0.12, cr: 1.1, nf: 8, cf: 0.2, lf: 0.08, caules: 2 }); } },
    { id: 'tufos', w: 3, h: 4.5, f: function () { return tufos(23, 3.7); } },
    { id: 'arvoretaB', w: 3, h: 4.5, f: function () { return arvoreta(37, { h: 4.1, raio: 0.02, ramos: 16, ini: 0.1, cr: 0.95, nf: 11, cf: 0.14, lf: 0.055, caules: 2 }); } },
    { id: 'arvoretaC', w: 3, h: 4.5, f: function () { return arvoreta(51, { h: 3.2, raio: 0.018, ramos: 9, ini: 0.1, cr: 1.1, nf: 8, cf: 0.22, lf: 0.09, caules: 3 }); } },
    { id: 'arbusto', w: 2.6, h: 2.6, f: function () { return arvoreta(61, { h: 1.9, raio: 0.013, ramos: 8, ini: 0.1, cr: 0.8, nf: 7, cf: 0.18, lf: 0.075, caules: 4 }); } },
    { id: 'palmeira', w: 2.6, h: 2.6, f: function () { return palmeira(71, 8, 1.45, 0.5); } },
    { id: 'ervaLarga', w: 2.6, h: 2.6, f: function () { return ervaLarga(83); } },
    { id: 'mudas', w: 0.8, h: 0.8, f: function () { return mudas(91); } },
    { id: 'copaA', w: 3.6, h: 3.6, copa: 1, f: function () { return copa(101, 1.5, 26, 9, 0.19); } },
    { id: 'copaB', w: 3.6, h: 3.6, copa: 1, f: function () { return copa(113, 1.5, 26, 12, 0.13); } },
    { id: 'copaC', w: 3.6, h: 3.6, copa: 1, f: function () { return copa(127, 1.5, 20, 9, 0.24); } },
    { id: 'copaD', w: 3.6, h: 3.6, copa: 1, f: function () { return copa(131, 1.5, 19, 10, 0.17); } },
    { id: 'arvoreA', w: 6, h: 12, f: function () { return arvoreMeia(141, 11); } },
    { id: 'arvoreB', w: 6, h: 12, f: function () { return arvoreMeia(157, 9.5); } },
    { id: 'arvoreC', w: 6, h: 12, f: function () { return arvoreMeia(163, 11.3); } },
    { id: 'cipoal', w: 6, h: 12, f: function () { return cipoal(171, 11.6); } }
  ];
  export { LISTA, samambaia, trepadeiraAderida, sorteio, norm, cruz, mais };
