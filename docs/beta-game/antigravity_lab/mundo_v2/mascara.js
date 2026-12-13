/* mascara.js — rasteriza água e cicatriz do contrato num canvas de 4 m por pixel.
   R = espelho d'água, G = rio, B = cicatriz do INPE. A margem suave vem da antialias
   do canvas + filtragem bilinear da textura. Também monta os canvases de cor (400x400)
   e de tempo (R: hora de chegada do fogo, G: classe do mapa). */

import { tracadoIgarape } from './hidro.js';

var normalizaAneis = window.MundoCampo.normalizaAneis;
export var N_MASCARA = 1000;
var LARGURA_MIN_RIO = 7; // m: abaixo disso o rio some no pixel de 4 m; vira aviso
var LARGURA_MIN_IGARAPE = 5.5; // m: igarapé mais fino que 1,4 pixel some no bilinear (a água aparece com ~3-5 m)

/** @param {object} [agua] efeito do nível da ANA (nivel_ana.js efeitoNoIgarape): só o leitoSeco entra aqui (o resto vai ao sombreador) */
export function criaMascara(area, agua) {
  var n = N_MASCARA, L = area.lado_m, k = n / L, cv = document.createElement('canvas'), avisos = [], secos = 0;
  var lSeco = agua ? agua.leitoSeco : 0;
  cv.width = n; cv.height = n;
  var cx = cv.getContext('2d', { willReadFrequently: true }), semAgua = 0;
  cx.fillStyle = '#000'; cx.fillRect(0, 0, n, n);
  cx.globalCompositeOperation = 'lighten'; // máximo por canal: dois igarapés que se cruzam não somam (a soma virava lago na confluência)
  function ponto(p, i) { var px = (p[0] + L / 2) * k, py = (p[1] + L / 2) * k; if (i) cx.lineTo(px, py); else cx.moveTo(px, py); }
  cx.fillStyle = 'rgb(255,0,0)';
  (area.espelhos || []).forEach(function (e) {
    if (!e.anel || e.anel.length < 3) return;
    cx.beginPath(); e.anel.forEach(ponto); cx.closePath(); cx.fill();
  });
  cx.strokeStyle = 'rgb(0,255,0)'; cx.lineJoin = 'round'; cx.lineCap = 'round';
  (area.rios || []).forEach(function (r, ir) {
    if (!r.pts || r.pts.length < 2) return;
    if (r.fonte === 'drenagem') { // igarapé inferido pelo relevo (D8, medido=false): água ESTIMADA, em R como os espelhos (não G, que é rio do OSM)
      semAgua++; var lw = r.largura_m || 0, seco = lw < lSeco; if (seco) secos++;
      /* o leito é sempre o do mapa (fonte da umidade: buriti e brejo não somem na seca). Seca forte (régua da ANA): o igarapé fino
         para de correr: R_LEITO_SECO (0,5) fica abaixo do limiar da lâmina na seca (uNivel), e o sombreador mostra areia e lama */
      cx.strokeStyle = seco ? 'rgb(128,0,0)' : 'rgb(205,0,0)'; cx.lineWidth = Math.max(LARGURA_MIN_IGARAPE, lw) * k;
      cx.beginPath(); tracadoIgarape(r.pts, r.largura_m, ir + 1).forEach(ponto); cx.stroke(); cx.strokeStyle = 'rgb(0,255,0)'; return; // curvas e meandros: a D8 andava em degraus
    }
    if ((r.largura_m || 0) < LARGURA_MIN_RIO) avisos.push('rio "' + (r.nome || '?') + '" mais estreito que ' + LARGURA_MIN_RIO + ' m: desenhado com ' + LARGURA_MIN_RIO + ' m');
    cx.lineWidth = Math.max(LARGURA_MIN_RIO, r.largura_m || 0) * k;
    cx.beginPath(); r.pts.forEach(ponto); cx.stroke();
  });
  if (semAgua) avisos.push(semAgua + ' igarapés ESTIMADOS pelo relevo (drenagem D8, medido=false): desenhados como água, mas não foram observados' + (secos ? '; ' + secos + ' deles sem água correndo pela seca da régua da ANA (ESTIMADO)' : ''));
  var aneis = normalizaAneis(area.queimada);
  cx.fillStyle = 'rgb(0,0,255)'; cx.beginPath();
  aneis.forEach(function (a) { a.forEach(ponto); cx.closePath(); });
  cx.fill('evenodd');
  var img = cx.getImageData(0, 0, n, n);
  return { canvas: cv, n: n, lado: L, rgba: img.data, aneis: aneis, avisos: avisos };
}

/* Borda da cicatriz como o fogo deixa: o polígono do INPE tem lados retos (de cima virava um recorte de papel).
   Deforma o canal B (domain warping: lóbulos de ~150 m que avançam/recuam até ~30 m, dentes de ~42 m até ~14 m, franja de ~15 m até ~6 m).
   ILUSTRAÇÃO: o contorno medido continua desenhado à parte (fogo.js criaContorno). Feito na máscara, e não no
   sombreador, para que chão, capim, árvores, sub-bosque e a simulação do fogo concordem sozinhos sobre o que queimou. */
var BORDA_LOBO_M = 150, BORDA_LOBO_A = 30, BORDA_DENTE_M = 42, BORDA_DENTE_A = 14, BORDA_FINO_M = 15, BORDA_FINO_A = 6;
function sorteio2(i, j, s) {
  var h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function ruidoValor(x, z, s) {
  var i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  var a = sorteio2(i, j, s), b = sorteio2(i + 1, j, s), c = sorteio2(i, j + 1, s), d = sorteio2(i + 1, j + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
export function irregularizaCicatriz(masc, semente) {
  var n = masc.n, L = masc.lado, m = L / n, src = masc.rgba, B = new Uint8Array(n * n), i, j, k;
  for (k = 0; k < n * n; k++) B[k] = src[k * 4 + 2];
  /* só perto da borda: blocos de 8 px com min/max; longe da borda nada muda */
  var BL = 8, nb = Math.ceil(n / BL), mn = new Uint8Array(nb * nb).fill(255), mx = new Uint8Array(nb * nb), R = Math.ceil((BORDA_LOBO_A + BORDA_DENTE_A + BORDA_FINO_A) / m / BL) + 1;
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) { var v = B[j * n + i], b = ((j / BL) | 0) * nb + ((i / BL) | 0); if (v < mn[b]) mn[b] = v; if (v > mx[b]) mx[b] = v; }
  function perto(bi, bj) {
    var lo = 255, hi = 0;
    for (var y = Math.max(0, bj - R); y <= Math.min(nb - 1, bj + R); y++) for (var x = Math.max(0, bi - R); x <= Math.min(nb - 1, bi + R); x++) { var q = y * nb + x; if (mn[q] < lo) lo = mn[q]; if (mx[q] > hi) hi = mx[q]; }
    return hi - lo > 8;
  }
  function amostra(px, py) {
    px = Math.max(0, Math.min(n - 1.001, px)); py = Math.max(0, Math.min(n - 1.001, py));
    var x0 = px | 0, y0 = py | 0, tx = px - x0, ty = py - y0, o = y0 * n + x0;
    return (B[o] * (1 - tx) + B[o + 1] * tx) * (1 - ty) + (B[o + n] * (1 - tx) + B[o + n + 1] * tx) * ty;
  }
  var s = semente | 0, nPerto = 0;
  for (var bj = 0; bj < nb; bj++) for (var bi = 0; bi < nb; bi++) {
    if (!perto(bi, bj)) continue;
    for (j = bj * BL; j < Math.min(n, bj * BL + BL); j++) for (i = bi * BL; i < Math.min(n, bi * BL + BL); i++) {
      var x = i * m, z = j * m;
      var dx = (ruidoValor(x / BORDA_LOBO_M, z / BORDA_LOBO_M, s) - 0.5) * 2 * BORDA_LOBO_A + (ruidoValor(x / BORDA_DENTE_M, z / BORDA_DENTE_M, s + 2) - 0.5) * 2 * BORDA_DENTE_A + (ruidoValor(x / BORDA_FINO_M, z / BORDA_FINO_M, s + 4) - 0.5) * 2 * BORDA_FINO_A;
      var dz = (ruidoValor(x / BORDA_LOBO_M, z / BORDA_LOBO_M, s + 1) - 0.5) * 2 * BORDA_LOBO_A + (ruidoValor(x / BORDA_DENTE_M, z / BORDA_DENTE_M, s + 3) - 0.5) * 2 * BORDA_DENTE_A + (ruidoValor(x / BORDA_FINO_M, z / BORDA_FINO_M, s + 5) - 0.5) * 2 * BORDA_FINO_A;
      src[(j * n + i) * 4 + 2] = Math.round(amostra(i + dx / m, j + dz / m)); nPerto++;
    }
  }
  var cx = masc.canvas.getContext('2d', { willReadFrequently: true }), img = cx.createImageData(n, n);
  img.data.set(src); cx.putImageData(img, 0, 0);
  return nPerto;
}

export function canvasCor(cor) {
  var cv = document.createElement('canvas'); cv.width = cor.n; cv.height = cor.n;
  var cx = cv.getContext('2d'), img = cx.createImageData(cor.n, cor.n);
  img.data.set(cor.rgba); cx.putImageData(img, 0, 0);
  return cv;
}

/* `hora`: função (x,z) -> 0..1, opcional (sem ela, R = 0) */
export function canvasTempo(area, classes, hora, cv) {
  var n = area.classes.n, L = area.lado_m, p = L / n;
  if (!cv) { cv = document.createElement('canvas'); cv.width = n; cv.height = n; }
  var cx = cv.getContext('2d'), img = cx.createImageData(n, n), d = img.data;
  for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
    var o = (j * n + i) * 4, t = hora ? hora(-L / 2 + (i + 0.5) * p, -L / 2 + (j + 0.5) * p) : 0;
    var v = Math.max(0, Math.min(255, t * 255)), hi = Math.min(254, Math.floor(v)); d[o] = hi; d[o + 1] = classes[j * n + i] * 64; d[o + 2] = Math.round((v - hi) * 255); d[o + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return cv;
}
