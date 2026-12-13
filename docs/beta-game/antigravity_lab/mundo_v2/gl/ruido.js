/* gl/ruido.js — (cópia sem three.js de ../ruido.js) devolvem CANVAS; o envio à GPU é de texturas.js.
   Texturas pequenas geradas em canvas (sem arquivos) que SUBSTITUEM o ruído por
   hash/sin no fragmento (no Mali isso virava anéis e listras: coordenada grande x precisão média).
     ruido   256x256 RGB repetível com FastNoiseLite (R fino, G médio com domain warp, B grosso), com mipmaps
     silhueta(forma)   alfa de cartão (copa irregular + tronco) ou de folhagem; alfa com mipmaps
   Todas as coordenadas de amostragem são LOCAIS (por bloco) e a escala é escolhida para que o
   bloco de 250 m contenha um número inteiro de repetições: sem costura entre blocos. */
import FastNoiseLite from '../../../vendor/FastNoiseLite.js';

function rng(seed) { var s = seed >>> 0 || 1; return function () { s = (s + 0x6d2b79f5) | 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* Amostra 2D estritamente periódica sobre [0,1)^2 usando FastNoiseLite (blend de 4 cantos sem costura) */
function ruidoFnlPeriodico(N, escala, fnl, fnlWarp) {
  var out = new Float32Array(N * N), i, j, pt = { x: 0, y: 0 };
  function sample(x, y) {
    if (fnlWarp) { pt.x = x; pt.y = y; fnlWarp.DomainWarp(pt); return fnl.GetNoise(pt.x, pt.y); }
    return fnl.GetNoise(x, y);
  }
  for (j = 0; j < N; j++) {
    var v = j / N, wy = v * v * (3 - 2 * v), y = v * escala;
    for (i = 0; i < N; i++) {
      var u = i / N, wx = u * u * (3 - 2 * u), x = u * escala;
      var a = sample(x, y);
      var b = sample(x - escala, y);
      var c = sample(x, y - escala);
      var d = sample(x - escala, y - escala);
      var val = (a + (b - a) * wx) + ((c + (d - c) * wx) - (a + (b - a) * wx)) * wy;
      out[j * N + i] = Math.max(0, Math.min(1, val * 0.5 + 0.5));
    }
  }
  return out;
}

export function canvasRuido() {
  var N = 256, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  var cx = cv.getContext('2d'), img = cx.createImageData(N, N), d = img.data, k;

  var fFino = new FastNoiseLite(20261201);
  fFino.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  fFino.SetFractalType(FastNoiseLite.FractalType.FBm);
  fFino.SetFractalOctaves(4);
  fFino.SetFrequency(1.0);

  var fMedio = new FastNoiseLite(20261202);
  fMedio.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  fMedio.SetFractalType(FastNoiseLite.FractalType.FBm);
  fMedio.SetFractalOctaves(3);
  fMedio.SetFrequency(1.0);

  var fWarp = new FastNoiseLite(20261203);
  fWarp.SetDomainWarpType(FastNoiseLite.DomainWarpType.OpenSimplex2);
  fWarp.SetDomainWarpAmp(1.65);
  fWarp.SetFrequency(0.45);

  var fGrosso = new FastNoiseLite(20261204);
  fGrosso.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  fGrosso.SetFractalType(FastNoiseLite.FractalType.FBm);
  fGrosso.SetFractalOctaves(2);
  fGrosso.SetFrequency(1.0);

  var fino = ruidoFnlPeriodico(N, 14, fFino, null);
  var medio = ruidoFnlPeriodico(N, 7, fMedio, fWarp);
  var grosso = ruidoFnlPeriodico(N, 3.5, fGrosso, null);

  for (k = 0; k < N * N; k++) {
    // cada canal combina oitavas FastNoiseLite para quebra de ladrilho e detalhe multi-escala
    d[k * 4] = Math.round(255 * (fino[k] * 0.7 + medio[k] * 0.3));
    d[k * 4 + 1] = Math.round(255 * (medio[k] * 0.72 + grosso[k] * 0.28));
    d[k * 4 + 2] = Math.round(255 * (grosso[k] * 0.72 + fino[k] * 0.28));
    d[k * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return cv;
}

export function canvasSilhueta(forma, tronco, semente, folha) {
  var N = 128, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  var cx = cv.getContext('2d'), r = rng(semente || 7), i;
  cx.clearRect(0, 0, N, N); cx.fillStyle = '#fff';
  var fx = forma[0] * N, fy = (1 - forma[1]) * N, rx = forma[2] * N, ry = forma[3] * N;
  var bolas = folha ? 26 : 38;
  for (i = 0; i < bolas; i++) { // copa = nuvem de bolas dentro de uma elipse MENOR que o cartão: borda irregular, não retângulo
    var a = r() * 6.2832, rr = Math.sqrt(r()), k = folha ? 0.55 : 0.62, px = fx + Math.cos(a) * rx * rr * k, py = fy + Math.sin(a) * ry * rr * k;
    var br = (folha ? 0.07 + 0.08 * r() : 0.09 + 0.12 * r()) * Math.min(rx, ry) * 2;
    cx.beginPath(); cx.ellipse(px, py, br * (0.8 + 0.5 * r()), br * (0.7 + 0.4 * r()), r() * 3, 0, 6.2832); cx.fill();
  }
  cx.globalCompositeOperation = 'destination-out'; // buracos de céu dentro da copa
  for (i = 0; i < (folha ? 14 : 14); i++) { var ha = r() * 6.2832, hr = Math.sqrt(r()) * 0.7; cx.beginPath(); cx.arc(fx + Math.cos(ha) * rx * hr, fy + Math.sin(ha) * ry * hr, 2 + 3 * r(), 0, 6.2832); cx.fill(); }
  cx.globalCompositeOperation = 'source-over';
  cx.fillStyle = '#fff'; cx.fillRect(fx - 7, fy - 7, 14, 14); // centro sempre sólido (palmas usam uv 0,5/0,5)
  if (tronco) { cx.fillStyle = '#000'; cx.fillRect(N / 2 - 2, fy + ry * 0.35, 4, N - (fy + ry * 0.35)); } // R = 0 marca tronco
  return cv; // uv.y = 0 é a base do cartão (sem inverter na subida)
}
