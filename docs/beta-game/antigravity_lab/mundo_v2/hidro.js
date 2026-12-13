/* hidro.js — onde o chão é alagado, por HAND (altura acima da drenagem mais próxima; Rennó et al. 2008, INPE).
   Cada ponto pega o pixel de água mais próximo (igarapé, rio ou espelho da máscara) e mede quanto está acima dele.
   Até ~1 m acima do igarapé: brejo o ano todo (buritizal, vereda). Até ~3,5 m: alaga na cheia. Acima: seco.
   A faixa úmida também acaba com a distância (mais larga no campo aberto, estreita dentro da mata).
   ESTIMADO: depende do relevo (Copernicus GLO-30, ~2-4 m de erro vertical) e da drenagem inferida (D8). Não é medida.
   Saída gravada no canal R da máscara, na faixa 0,07..0,26 (abaixo de 0,3, que é água): o sombreador do chão já lê essa
   faixa como "úmido", e campo.umidade() devolve 0..1. Função pura (sem DOM): testável no Node (teste_hidro.js). */

export var HAND_BREJO_M = 0.8;      // até aqui acima do igarapé: encharcado o ano todo
export var HAND_SECO_M = 3.5;       // daqui para cima não alaga nem na cheia
export var DIST_ABERTO_M = 110;     // faixa úmida máxima no lavrado/vereda (campo de buriti dos dois lados do igarapé)
export var DIST_MATA_M = 45;        // dentro da mata a baixada alagada é estreita
export var R_SECO = 0.07, R_UMIDO = 0.26, R_AGUA = 0.3; // faixas do canal R (0..1)
var PASSO_CHAO = 4;                  // o chão é lido a cada 4 pixels (16 m; o relevo é de 20 m) e interpolado

function hash2(i, j, s) {
  var h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function ruido(x, z, s) {
  var i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  var a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
function suave(a, b, x) { var t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

/** grade grossa do chão (n/PASSO+1)², lida por bilinear: chao(x, z) do campo custa caro para 1 milhão de pixels */
function gradeChao(n, lado, chao) {
  var m = Math.floor(n / PASSO_CHAO) + 2, g = new Float32Array(m * m), px = lado / n, i, j;
  for (j = 0; j < m; j++) for (i = 0; i < m; i++) g[j * m + i] = chao(-lado / 2 + (i * PASSO_CHAO + 0.5) * px, -lado / 2 + (j * PASSO_CHAO + 0.5) * px);
  return function (a, b) { // a, b em pixels da máscara
    var fx = a / PASSO_CHAO, fz = b / PASSO_CHAO, i0 = fx | 0, j0 = fz | 0; if (i0 > m - 2) i0 = m - 2; if (j0 > m - 2) j0 = m - 2;
    var tx = fx - i0, tz = fz - j0, k = j0 * m + i0;
    return (g[k] * (1 - tx) + g[k + 1] * tx) * (1 - tz) + (g[k + m] * (1 - tx) + g[k + m + 1] * tx) * tz;
  };
}

/**
 * Calcula a umidade e grava no canal R da máscara (só onde ainda não é água).
 * @param {Uint8ClampedArray|Uint8Array} rgba máscara n x n (R espelho/igarapé, G rio)
 * @param {number} n lado em pixels  @param {number} lado lado em metros
 * @param {function(number,number):number} chao altura do chão (m) em (x, z)
 * @param {function(number,number):number} classe 0 mata, 1 lavrado, 2 vereda, 3 água, 4 sem dado
 * @returns {{fonte:number, umidos:number, brejo:number}} contagem de pixels (fonte = água; umidos = w > 0,05; brejo = w > 0,6)
 */
export function calculaUmidade(rgba, n, lado, chao, classe) {
  var hB = HAND_BREJO_M, hS = HAND_SECO_M; // nível de sempre: buriti e brejo são de muitos anos (a régua do dia só muda a cor, no sombreador)
  var N = n * n, px = lado / n, lim = R_AGUA * 255, k, i, j;
  var dist = new Float32Array(N), hFonte = new Float32Array(N), alt = gradeChao(n, lado, chao), fontes = 0;
  for (k = 0; k < N; k++) {
    if (rgba[k * 4] >= lim || rgba[k * 4 + 1] >= lim) { dist[k] = 0; hFonte[k] = alt(k % n, (k / n) | 0); fontes++; }
    else dist[k] = 1e9;
  }
  if (!fontes) return { fonte: 0, umidos: 0, brejo: 0 };
  /* chanfro em duas passadas (pesos 1 e raiz de 2): leva junto a altura da água mais próxima */
  var D = Math.SQRT2;
  function relaxa(k, q, w) { var v = dist[q] + w; if (v < dist[k]) { dist[k] = v; hFonte[k] = hFonte[q]; } }
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
    k = j * n + i; if (!dist[k]) continue;
    if (i > 0) relaxa(k, k - 1, 1);
    if (j > 0) { relaxa(k, k - n, 1); if (i > 0) relaxa(k, k - n - 1, D); if (i < n - 1) relaxa(k, k - n + 1, D); }
  }
  for (j = n - 1; j >= 0; j--) for (i = n - 1; i >= 0; i--) {
    k = j * n + i; if (!dist[k]) continue;
    if (i < n - 1) relaxa(k, k + 1, 1);
    if (j < n - 1) { relaxa(k, k + n, 1); if (i < n - 1) relaxa(k, k + n + 1, D); if (i > 0) relaxa(k, k + n - 1, D); }
  }
  var umidos = 0, brejo = 0, maxPx = DIST_ABERTO_M * 1.4 / px;
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
    k = j * n + i; var dpx = dist[k]; if (!dpx || dpx > maxPx) continue;
    var x = -lado / 2 + (i + 0.5) * px, z = -lado / 2 + (j + 0.5) * px, cl = classe(x, z);
    if (cl >= 3) continue;
    /* borda natural: a faixa úmida avança e recua (manchas de ~60 m e ~20 m), sem tubo de largura fixa */
    var larg = 0.6 + 0.55 * ruido(x / 60, z / 60, 11) + 0.25 * ruido(x / 20, z / 20, 12); // 0,6..1,4
    var dm = dpx * px / larg, dMax = cl === 0 ? DIST_MATA_M : DIST_ABERTO_M;
    var hand = alt(i, j) - hFonte[k];
    var w = (1 - suave(hB, hS, hand)) * (1 - suave(dMax * 0.35, dMax, dm));
    if (w < 0.02) continue;
    var r = Math.round((R_SECO + (R_UMIDO - R_SECO) * w) * 255);
    if (r > rgba[k * 4]) rgba[k * 4] = r;
    umidos += w > 0.05 ? 1 : 0; brejo += w > 0.6 ? 1 : 0;
  }
  return { fonte: fontes, umidos: umidos, brejo: brejo };
}

/** umidade 0..1 a partir do canal R (0..1) já filtrado: água conta 1; abaixo de R_SECO, 0 */
export function umidadeDoR(r) { return r >= R_AGUA ? 1 : r <= R_SECO ? 0 : Math.min(1, (r - R_SECO) / (R_UMIDO - R_SECO)); }

/* TRAÇADO DO IGARAPÉ: a drenagem D8 anda em degraus de 20 m (só 0°, 45° e 90°): de cima parecia canal cavado.
   Arredonda os cantos (Chaikin, 3 passadas, pontas fixas para as confluências continuarem ligadas) e põe meandros
   (desvio lateral de ~2-5 m em ondas de 35-55 m, zero nas pontas). ILUSTRAÇÃO sobre o traçado ESTIMADO. */
var MEANDRO_ONDA_M = [35, 55], MEANDRO_PASSO_M = 4, MEANDRO_PONTA_M = 20;
function chaikin(p) {
  if (p.length < 3) return p.slice();
  var o = [p[0]];
  for (var i = 0; i + 1 < p.length; i++) {
    var a = p[i], b = p[i + 1];
    if (i > 0) o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
    if (i + 2 < p.length) o.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  o.push(p[p.length - 1]); return o;
}
/**
 * @param {Array<Array<number>>} pts pontos [x, z] em metros (montante -> jusante)
 * @param {number} largura largura do igarapé (m)  @param {number} semente inteiro (um por igarapé)
 * @returns {Array<Array<number>>} traçado suave com meandros, um ponto a cada ~4 m; pontas iguais às originais
 */
export function tracadoIgarape(pts, largura, semente) {
  var p = pts.map(function (q) { return [q[0], q[1]]; }), k, i;
  for (k = 0; k < 3; k++) p = chaikin(p);
  /* reamostra a cada MEANDRO_PASSO_M */
  var r = [p[0]], resto = 0;
  for (i = 0; i + 1 < p.length; i++) {
    var ax = p[i][0], az = p[i][1], dx = p[i + 1][0] - ax, dz = p[i + 1][1] - az, L = Math.hypot(dx, dz), s = MEANDRO_PASSO_M - resto;
    for (; s < L; s += MEANDRO_PASSO_M) r.push([ax + dx * s / L, az + dz * s / L]);
    resto = L - (s - MEANDRO_PASSO_M);
  }
  var ult = p[p.length - 1]; if (Math.hypot(r[r.length - 1][0] - ult[0], r[r.length - 1][1] - ult[1]) > 0.5) r.push([ult[0], ult[1]]); else r[r.length - 1] = [ult[0], ult[1]];
  if (r.length < 3) return r;
  var A = 1.5 + 0.45 * (largura || 4), onda = MEANDRO_ONDA_M[0] + (MEANDRO_ONDA_M[1] - MEANDRO_ONDA_M[0]) * hash2(semente, 1, 5);
  var fase = hash2(semente, 2, 5) * 6.2832, S = (r.length - 1) * MEANDRO_PASSO_M, out = [r[0]];
  for (i = 1; i + 1 < r.length; i++) {
    var tx = r[i + 1][0] - r[i - 1][0], tz = r[i + 1][1] - r[i - 1][1], tl = Math.hypot(tx, tz) || 1, sArc = i * MEANDRO_PASSO_M;
    var ponta = Math.min(1, Math.min(sArc, S - sArc) / MEANDRO_PONTA_M);
    var d = A * ponta * (0.7 * Math.sin(sArc / onda * 6.2832 + fase) + 0.3 * (ruido(sArc / 23, semente, 7) * 2 - 1));
    out.push([r[i][0] - tz / tl * d, r[i][1] + tx / tl * d]);
  }
  out.push(r[r.length - 1]); return out;
}
