/* ==========================================================================
   sintetico.js — gerador determinístico de dados com a MESMA forma do contrato
   de mundo/dados/<id>/ (para trabalhar enquanto os dados reais não chegam, ?sintetico=1).
   UMD: window.MundoSintetico / require. Sem DOM.

   gera(id) -> { area, relevo:Int16Array(201*201), classes:Uint8Array(400*400),
                 cor:{n:400, rgba:Uint8ClampedArray}, sintetico:true }
   Tudo aqui é INVENTADO (relevo, rio, lago, cicatriz, cores): serve só para testar o motor.
   ========================================================================== */
(function (raiz) {
  'use strict';
  var LADO = 4000, NR = 201, NC = 400;

  function criaRuido(semente) {
    function h(i, j) {
      var x = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(semente, 1274126177);
      x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16;
      return (x >>> 0) / 4294967296;
    }
    function v(x, z) {
      var i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
      var sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
      var a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
      return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
    }
    return function fbm(x, z, oit) {
      var s = 0, a = 0.5, f = 1;
      for (var o = 0; o < (oit || 4); o++) { s += a * v(x * f, z * f); a *= 0.5; f *= 2.03; }
      return s;
    };
  }

  function dentroDoAnel(anel, x, z) {
    var d = false;
    for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      var xi = anel[i][0], zi = anel[i][1], xj = anel[j][0], zj = anel[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) d = !d;
    }
    return d;
  }

  function gera(id) {
    var sem = 0; String(id).split('').forEach(function (c) { sem = (sem * 31 + c.charCodeAt(0)) | 0; });
    var fbm = criaRuido(sem), fb2 = criaRuido(sem + 7), r, i, j;
    var passoR = LADO / (NR - 1), passoC = LADO / NC;
    // relevo: colinas suaves, vale do rio ao sul-centro
    function rioZ(x) { return 380 + 260 * Math.sin(x / 520 + 1) + 90 * Math.sin(x / 170); }
    var relevo = new Int16Array(NR * NR);
    for (j = 0; j < NR; j++) for (i = 0; i < NR; i++) {
      var x = -LADO / 2 + i * passoR, z = -LADO / 2 + j * passoR;
      var h = 38 * fbm(x / 900, z / 900, 5) + 6 * fb2(x / 140, z / 140, 3);
      var dv = Math.abs(z - rioZ(x));
      h = h - 20 * Math.exp(-dv * dv / (2 * 260 * 260));
      relevo[j * NR + i] = Math.round(h * 10);
    }
    function altura(x, z) {
      var fx = (x + LADO / 2) / passoR, fz = (z + LADO / 2) / passoR;
      fx = Math.max(0, Math.min(NR - 1.001, fx)); fz = Math.max(0, Math.min(NR - 1.001, fz));
      var i0 = Math.floor(fx), j0 = Math.floor(fz), tx = fx - i0, tz = fz - j0, k = j0 * NR + i0;
      return 0.1 * ((relevo[k] * (1 - tx) + relevo[k + 1] * tx) * (1 - tz) + (relevo[k + NR] * (1 - tx) + relevo[k + NR + 1] * tx) * tz);
    }
    var rio = []; for (i = 0; i <= 80; i++) { var rx = -LADO / 2 + i * LADO / 80; rio.push([Math.round(rx), Math.round(rioZ(rx))]); }
    var lago = []; for (i = 0; i < 28; i++) { var ang = i / 28 * 6.2832; lago.push([Math.round(-900 + (230 + 40 * Math.sin(ang * 3)) * Math.cos(ang)), Math.round(-760 + (150 + 30 * Math.cos(ang * 2)) * Math.sin(ang))]); }
    var nivelLago = Math.round(altura(-900, -760) - 1.2);
    var queimada = [[]]; for (i = 0; i < 40; i++) { var an = i / 40 * 6.2832, rr = 1250 + 380 * Math.sin(an * 3 + 1) + 170 * Math.cos(an * 5); queimada[0].push([Math.round(500 + rr * Math.cos(an) * 1.05), Math.round(-300 + rr * Math.sin(an) * 0.85)]); }
    var focos = []; for (i = 0; i < 14; i++) { var fa = i * 2.4, fr = 150 + (i * 97) % 900; focos.push({ x: Math.round(500 + fr * Math.cos(fa)), z: Math.round(-300 + fr * Math.sin(fa) * 0.8), t_h: Math.round(i * 2.2 * 10) / 10 }); }

    // classes (10 m) e cor (10 m)
    var classes = new Uint8Array(NC * NC), rgba = new Uint8ClampedArray(NC * NC * 4);
    for (j = 0; j < NC; j++) for (i = 0; i < NC; i++) {
      var cx = -LADO / 2 + (i + 0.5) * passoC, cz = -LADO / 2 + (j + 0.5) * passoC;
      var dRio = Math.abs(cz - rioZ(cx)), n1 = fbm(cx / 500 + 9, cz / 500, 4), n2 = fb2(cx / 40, cz / 40, 2);
      var c = n1 < 0.47 ? 0 : 1;
      if (dRio < 160 + 80 * n2) c = 0;
      else if (dRio < 330 && n1 > 0.5) c = 2;
      var ex = (cx + 900) / 260, ez = (cz + 760) / 170;
      if (dRio < 14 || ex * ex + ez * ez < 1) c = 3;
      classes[j * NC + i] = c;
      var queim = dentroDoAnel(queimada[0], cx, cz);
      var k = (j * NC + i) * 4, mt = 0.85 + 0.3 * n2, R, G, B;
      if (c === 0) { R = 30; G = 62; B = 30; } else if (c === 1) { R = 138; G = 132; B = 62; } else if (c === 2) { R = 72; G = 104; B = 46; } else { R = 40; G = 74; B = 92; }
      if (queim && c !== 3) { R = 46; G = 40; B = 36; mt = 0.7 + 0.6 * n2; }
      rgba[k] = Math.min(255, R * mt); rgba[k + 1] = Math.min(255, G * mt); rgba[k + 2] = Math.min(255, B * mt); rgba[k + 3] = 255;
    }
    var area = {
      id: String(id), lado_m: LADO,
      relevo: { arquivo: 'relevo.bin', n: NR, passo_m: passoR, tipo: 'int16', unidade_m: 0.1, base_m: 80 },
      classes: { arquivo: 'classes.bin', n: NC, passo_m: passoC, tipo: 'uint8' },
      cor: { arquivo: 'cor.png', n: NC },
      rios: [{ pts: rio, largura_m: 22, nome: 'Rio sintético', fonte: 'sintético', medido: false }],
      espelhos: [{ anel: lago, nivel_m: nivelLago, fonte: 'sintético' }],
      queimada: queimada, focos: focos,
      evento: { id: String(id), nome: 'Evento sintético ' + id, data: '2024-03-01', area_ha: 0 },
      fontes: ['DADOS SINTÉTICOS: relevo, rio, lago, cicatriz e cores são inventados'], avisos: ['sintético']
    };
    return { area: area, relevo: relevo, classes: classes, cor: { n: NC, rgba: rgba }, sintetico: true };
  }

  var API = { gera: gera, LADO: LADO };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.MundoSintetico = API;
})(typeof window !== 'undefined' ? window : null);
