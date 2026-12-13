/* ==========================================================================
   campo.js — o "terreno como função": altura, normal, classe, água e queimada
   em qualquer (x, z). Puro (UMD): window.MundoCampo / require.

   dados  = { area, relevo:Int16Array, classes:Uint8Array }  (forma do contrato)
   masc   = { n, lado, rgba:Uint8ClampedArray }  R = lago, G = rio, B = cicatriz (rasterizada em mascara.js)
   Relevo REAL: bilinear dos 20 m, sem achatar. Só dois ajustes, ambos vindos de dado:
     - dentro de espelho d'água: o fundo vai ao nível do espelho (lago plano);
     - no rio: leito 1,6 m mais fundo (para a faixa de água não ficar pendurada);
     - nos igarapés, com F.defineLeito (leito.js): o leito segue um perfil que só desce rio abaixo.
   y = metros acima de base_m (o relevo guarda base_m + valor*unidade).
   ========================================================================== */
(function (raiz) {
  'use strict';

  function ehPar(p) { return Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number'; }
  /* "queimada" pode vir como um anel, lista de anéis ou lista de polígonos (cada um com lista de anéis) */
  function normalizaAneis(q) {
    var out = [];
    (function visita(a, prof) {
      if (!Array.isArray(a) || !a.length) return;
      if (ehPar(a[0])) { if (a.length >= 3) out.push(a); return; }
      if (prof > 4) return;
      for (var i = 0; i < a.length; i++) visita(a[i], prof + 1);
    })(q, 0);
    return out;
  }

  function dentroDoAnel(anel, x, z) {
    var d = false;
    for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      var xi = anel[i][0], zi = anel[i][1], xj = anel[j][0], zj = anel[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) d = !d;
    }
    return d;
  }

  function criaCampo(dados, masc) {
    var area = dados.area, L = area.lado_m, meio = L / 2;
    var R = area.relevo, nr = R.n, pr = L / (nr - 1), un = R.unidade_m == null ? 0.1 : R.unidade_m, rel = dados.relevo;
    var C = area.classes, nc = C.n, pc = L / nc, cls = dados.classes, cls2 = dados.classesV2 || null;
    var nm = masc ? masc.n : 0, pm = masc ? masc.lado / masc.n : 1, mk = masc ? masc.rgba : null;
    var base = R.base_m || 0, avisos = [];

    /* O DEM de superfície inclui copas: na borda da mata sobra um degrau. Onde a vizinhança (+-60 m) mistura mata e
       não-mata, a altura é trocada por uma versão suavizada (5 passagens de média 3x3); no resto vale o DEM como veio. */
    var alt = new Float32Array(nr * nr), i0, j0;
    for (i0 = 0; i0 < alt.length; i0++) alt[i0] = rel[i0] * un;
    (function suavizaBorda() {
      var suave = alt.slice(), tmpA = new Float32Array(nr * nr), w = new Float32Array(nr * nr), p, k, i, j, a, b;
      for (p = 0; p < 5; p++) {
        for (j = 0; j < nr; j++) for (i = 0; i < nr; i++) { a = j * nr + i; tmpA[a] = (suave[j * nr + Math.max(0, i - 1)] + suave[a] + suave[j * nr + Math.min(nr - 1, i + 1)]) / 3; }
        for (j = 0; j < nr; j++) for (i = 0; i < nr; i++) { a = j * nr + i; suave[a] = (tmpA[Math.max(0, j - 1) * nr + i] + tmpA[a] + tmpA[Math.min(nr - 1, j + 1) * nr + i]) / 3; }
      }
      var raio = Math.round(60 / pc), tot;
      for (j = 0; j < nr; j++) for (i = 0; i < nr; i++) {
        var cx = Math.round((i * pr) / pc), cz = Math.round((j * pr) / pc), mata = 0; tot = 0;
        for (var dz = -raio; dz <= raio; dz += 2) for (var dx = -raio; dx <= raio; dx += 2) {
          var u = cx + dx, v = cz + dz; if (u < 0 || v < 0 || u >= nc || v >= nc) continue;
          tot++; if (cls[v * nc + u] === 0) mata++;
        }
        var fr = tot ? mata / tot : 0; w[j * nr + i] = fr > 0.03 && fr < 0.97 ? 1 : 0;
      }
      for (p = 0; p < 2; p++) for (j = 1; j < nr - 1; j++) for (i = 1; i < nr - 1; i++) { a = j * nr + i; tmpA[a] = (w[a] * 2 + w[a - 1] + w[a + 1] + w[a - nr] + w[a + nr]) / 6; }
      for (k = 0; k < alt.length; k++) { b = tmpA[k] > 0 ? Math.min(1, tmpA[k] * 2.2) : 0; alt[k] += (suave[k] - alt[k]) * b; }
    })();
    function relevoBruto(x, z) {
      var fx = (x + meio) / pr, fz = (z + meio) / pr;
      fx = fx < 0 ? 0 : fx > nr - 1.001 ? nr - 1.001 : fx; fz = fz < 0 ? 0 : fz > nr - 1.001 ? nr - 1.001 : fz;
      var i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * nr + i;
      return (alt[k] * (1 - tx) + alt[k + 1] * tx) * (1 - tz) + (alt[k + nr] * (1 - tx) + alt[k + nr + 1] * tx) * tz;
    }
    function mascara(x, z, canal) { // bilinear 0..1
      if (!mk) return 0;
      var fx = (x + meio) / pm - 0.5, fz = (z + meio) / pm - 0.5;
      if (fx < 0 || fz < 0 || fx > nm - 1.001 || fz > nm - 1.001) return 0;
      var i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = (j * nm + i) * 4 + canal;
      return ((mk[k] * (1 - tx) + mk[k + 4] * tx) * (1 - tz) + (mk[k + nm * 4] * (1 - tx) + mk[k + nm * 4 + 4] * tx) * tz) / 255;
    }
    // lagos: caixa envolvente + nível de superfície (do dado; se discordar muito do relevo, usa o relevo)
    var lagos = (area.espelhos || []).map(function (e) {
      var xs = e.anel.map(function (p) { return p[0]; }), zs = e.anel.map(function (p) { return p[1]; });
      var l = { anel: e.anel, x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), z0: Math.min.apply(null, zs), z1: Math.max.apply(null, zs), y: 0 };
      var soma = 0, cnt = 0;
      for (var q = 0; q < 40; q++) { var px = l.x0 + (l.x1 - l.x0) * (q % 8 + 0.5) / 8, pz = l.z0 + (l.z1 - l.z0) * (((q / 8) | 0) + 0.5) / 5; if (dentroDoAnel(l.anel, px, pz)) { soma += relevoBruto(px, pz); cnt++; } }
      var media = cnt ? soma / cnt : relevoBruto((l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2), ydado = e.nivel_m - base;
      l.y = Math.abs(ydado - media) <= 15 ? ydado : media - 0.5;
      if (Math.abs(ydado - media) > 15) avisos.push('nível do espelho (' + e.nivel_m + ' m) discorda do relevo; usado o relevo');
      return l;
    });
    function lagoEm(x, z) {
      for (var i = 0; i < lagos.length; i++) { var l = lagos[i]; if (x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1) return l; }
      return null;
    }

    /* chão e dossel (ferramentas/area_mundo.py): estimativas em nós de 20 m, mesma grade do relevo, bilinear igual.
       dados.chao / dados.dossel (Int16Array) + area.chao / area.dossel. Sem eles: chão = altura, dossel = 0. */
    function grade16(vet, meta) {
      if (!vet || !meta || vet.length !== nr * nr) return null;
      return { v: vet, un: meta.unidade_m == null ? 0.1 : meta.unidade_m, b: meta.base_m || 0 };
    }
    var gChao = grade16(dados.chao, area.chao), gDossel = grade16(dados.dossel, area.dossel);
    function bilinear16(g, x, z) { // metros do arquivo, sem a base
      var fx = (x + meio) / pr, fz = (z + meio) / pr;
      fx = fx < 0 ? 0 : fx > nr - 1.001 ? nr - 1.001 : fx; fz = fz < 0 ? 0 : fz > nr - 1.001 ? nr - 1.001 : fz;
      var i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * nr + i, v = g.v;
      return ((v[k] * (1 - tx) + v[k + 1] * tx) * (1 - tz) + (v[k + nr] * (1 - tx) + v[k + nr + 1] * tx) * tz) * g.un;
    }

    var F = { lado: L, base: base, avisos: avisos, lagos: lagos };
    F.altura = function (x, z) {
      var h = relevoBruto(x, z), a = mascara(x, z, 0), b;
      if (a > 0.04) {
        var l = lagoEm(x, z), t = a < 0.3 ? 0 : a > 0.8 ? 1 : (a - 0.3) / 0.5;
        if (l) h += (l.y - 1.3 - h) * t * t * (3 - 2 * t);
      }
      b = mascara(x, z, 1);
      if (b > 0.04) { var tb = b > 0.9 ? 1 : b / 0.9; h -= 1.6 * tb * tb * (3 - 2 * tb); }
      return comLeito(h, x, z);
    };
    /* leito dos igarapés que sempre desce (leito.js, ESTIMADO): definido depois de criado o campo, porque o perfil
       é medido no próprio chão. leFn(x, z, out) grava out.y (altura do leito) e out.w (peso 0..1, margem suave) */
    var leFn = null, tmpLeito = { y: 0, w: 0 };
    function comLeito(h, x, z) {
      if (!leFn) return h;
      leFn(x, z, tmpLeito);
      return tmpLeito.w > 0 ? h * (1 - tmpLeito.w) + tmpLeito.y * tmpLeito.w : h;
    }
    F.defineLeito = function (fn) { leFn = fn; };
    F.chao = function (x, z) { // y acima de base_m, como altura; sem arquivo = altura; nunca acima de altura()
      var h = F.altura(x, z);                       // o chão nunca passa da altura (inclui a suavização da borda)
      if (!gChao) return h;
      var c = comLeito(bilinear16(gChao, x, z) + gChao.b - base, x, z); // no leito o chão também segue o perfil que desce
      return c < h ? c : h;
    };
    F.dossel = function (x, z) { // altura das copas (m) acima do chão; 0 sem dado
      if (!gDossel) return 0;
      var d = bilinear16(gDossel, x, z) + gDossel.b;
      return d > 0 ? d : 0;
    };
    F.alturaAgua = function (x, z) { var l = lagoEm(x, z); return l ? l.y : null; };
    F.normal = function (x, z, out) {
      var e = 4, hx = F.altura(x + e, z) - F.altura(x - e, z), hz = F.altura(x, z + e) - F.altura(x, z - e);
      var nx = -hx / (2 * e), nz = -hz / (2 * e), il = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      out[0] = nx * il; out[1] = il; out[2] = nz * il; return out;
    };
    F.classeV2 = function (x, z) {
      var i = Math.floor((x + meio) / pc), j = Math.floor((z + meio) / pc);
      if (i < 0 || j < 0 || i >= nc || j >= nc) return 4;
      return (cls2 ? cls2 : cls)[j * nc + i];
    };
    F.classe = function (x, z) {
      var i = Math.floor((x + meio) / pc), j = Math.floor((z + meio) / pc);
      if (i < 0 || j < 0 || i >= nc || j >= nc) return 4;
      var k = (cls2 ? cls2 : cls)[j * nc + i];
      /* No solo_ia v2: 5 (roca/pasto) e 6 (solo exposto/estrada) ficam limpos sem arvores falsas de lavrado; 7 (capoeira/borda) vira borda arbustiva (2) */
      if (cls2) {
        if (k === 5 || k === 6) return 4;
        if (k === 7) return 2;
      }
      return k;
    };
    F.usaSoloV2 = !!cls2;
    /* umidade do chão 0..1 (hidro.js grava no R da máscara, faixa 0,07..0,26; água = 1). ESTIMADA pelo HAND, não medida */
    F.umidade = function (x, z) {
      var r = mascara(x, z, 0); if (r >= 0.3 || mascara(x, z, 1) >= 0.3) return 1;
      return r <= 0.07 ? 0 : Math.min(1, (r - 0.07) / 0.19);
    };
    F.agua = function (x, z) { var a = mascara(x, z, 0), b = mascara(x, z, 1); if (a < 0.3) a = 0; /* 0,07..0,3 em R = leito de drenagem, não é água */ return a > b ? a : b; };
    F.queimada = function (x, z) { return mascara(x, z, 2); };
    F.dentro = function (x, z) { return x >= -meio && x <= meio && z >= -meio && z <= meio; };
    return F;
  }

  var API = { criaCampo: criaCampo, normalizaAneis: normalizaAneis, dentroDoAnel: dentroDoAnel };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.MundoCampo = API;
})(typeof window !== 'undefined' ? window : null);
