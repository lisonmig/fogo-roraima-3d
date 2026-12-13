/* ruido.js — texturas pequenas geradas em canvas (sem arquivos) que SUBSTITUEM o ruído por
   hash/sin no fragmento (no Mali isso virava anéis e listras: coordenada grande x precisão média).
     ruido   256x256 RGB repetível, 3 oitavas independentes (R fino, G médio, B grosso), com mipmaps
     silhueta(forma)   alfa de cartão (copa irregular + tronco) ou de folhagem; alfa com mipmaps
   Todas as coordenadas de amostragem são LOCAIS (por bloco) e a escala é escolhida para que o
   bloco de 250 m contenha um número inteiro de repetições: sem costura entre blocos. */

function rng(seed) { var s = seed >>> 0 || 1; return function () { s = (s + 0x6d2b79f5) | 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ruído de valor periódico n x n células sobre N x N pixels, suavizado (smoothstep) */
function canalPeriodico(N, n, r) {
  var g = new Float32Array(n * n), out = new Float32Array(N * N), i, j;
  for (i = 0; i < g.length; i++) g[i] = r();
  for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
    var fx = i / N * n, fz = j / N * n, x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
    tx = tx * tx * (3 - 2 * tx); tz = tz * tz * (3 - 2 * tz);
    var a = g[(z0 % n) * n + (x0 % n)], b = g[(z0 % n) * n + ((x0 + 1) % n)], c = g[((z0 + 1) % n) * n + (x0 % n)], d = g[((z0 + 1) % n) * n + ((x0 + 1) % n)];
    out[j * N + i] = (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * tz;
  }
  return out;
}

export function criaTexturasRuido(THREE) {
  var N = 256, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  var cx = cv.getContext('2d'), img = cx.createImageData(N, N), d = img.data, r = rng(20261201);
  var fino = canalPeriodico(N, 64, r), medio = canalPeriodico(N, 16, r), grosso = canalPeriodico(N, 4, r), k;
  for (k = 0; k < N * N; k++) {
    // cada canal soma 2 oitavas para ter conteúdo em várias escalas com UMA leitura
    d[k * 4] = Math.round(255 * (fino[k] * 0.65 + medio[k] * 0.35));
    d[k * 4 + 1] = Math.round(255 * (medio[k] * 0.65 + grosso[k] * 0.35));
    d[k * 4 + 2] = Math.round(255 * (grosso[k] * 0.7 + fino[k] * 0.3));
    d[k * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  var tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.flipY = false;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  return tex;
}

/* silhueta em alfa. forma = [cx, cy, rx, ry] (0..1, y para CIMA); tronco: desenha tronco fino; folha: cacho de folhas (cartão de copa 3D) */
export function criaSilhueta(THREE, forma, tronco, semente, folha) {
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
  var tex = new THREE.CanvasTexture(cv); // flipY padrão: uv.y = 0 é a base do cartão
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  return tex;
}
