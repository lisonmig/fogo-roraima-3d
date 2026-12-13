/* leito.js — leito dos igarapés que SEMPRE desce rio abaixo. PURO (roda no Node; sem DOM).
   Problema: o chão do satélite (Copernicus, com erro de 2-4 m e copas no meio) sobe e desce ao longo do igarapé;
   a água pintada sobre ele "subia morro". Aqui cada igarapé ganha um perfil que só desce:
     1. amostra o chão ao longo do traçado desenhado (o mesmo meandro de mascara.js);
     2. decide o sentido: a ponta que encosta em outro igarapé é a foz; sem encontro, a ponta mais baixa;
     3. ajusta o perfil para nunca subir (regressão isotônica: o menor ajuste em mínimos quadrados) com queda mínima;
     4. afluente não chega abaixo do rio principal: o principal desce até o nível da foz do afluente;
     5. grava numa grade de 4 m: leito = perfil - profundidade, com margem que se mistura ao chão.
   ESTIMADO: o sentido e a queda vêm do relevo e da drenagem inferida (D8), não de medição em campo. */

export var CELULA_M = 4;
export var QUEDA_MIN_M_POR_KM = 0.5;   // nenhum trecho fica plano: a água sempre tem para onde correr
export var MARGEM_M = 10;              // a margem do leito se mistura ao chão em 10 m
export var ENCONTRO_M = 25;            // ponta a menos de 25 m de outro igarapé = deságua nele
var LARGURA_MIN_M = 5.5;               // igual a mascara.js (LARGURA_MIN_IGARAPE)

/** profundidade do leito abaixo da margem (m): igarapé fino é raso */
export function profundidade(largura) { return 0.6 + 0.15 * Math.max(LARGURA_MIN_M, largura || 0); }

/** regressão isotônica não crescente (pool adjacent violators): o perfil mais próximo de v que nunca sobe */
export function isotonicaDescendo(v) {
  var blocos = [];
  for (var i = 0; i < v.length; i++) {
    blocos.push({ soma: v[i], n: 1 });
    while (blocos.length > 1) {
      var b = blocos[blocos.length - 1], a = blocos[blocos.length - 2];
      if (a.soma / a.n >= b.soma / b.n) break;
      a.soma += b.soma; a.n += b.n; blocos.pop();
    }
  }
  var out = [];
  blocos.forEach(function (b) { for (var k = 0; k < b.n; k++) out.push(b.soma / b.n); });
  return out;
}

/** queda mínima: cada passo de ds metros desce pelo menos ds * QUEDA_MIN */
export function impoeQueda(perfil, ds) {
  var q = ds * QUEDA_MIN_M_POR_KM / 1000, out = perfil.slice();
  for (var i = 1; i < out.length; i++) if (out[i] > out[i - 1] - q) out[i] = out[i - 1] - q;
  return out;
}

function comprimento(p) { var s = 0; for (var i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; }
function distPontoTracado(x, z, p) {
  var best = { d: Infinity, i: 0 };
  for (var i = 0; i + 1 < p.length; i++) {
    var ax = p[i][0], az = p[i][1], dx = p[i + 1][0] - ax, dz = p[i + 1][1] - az, l2 = dx * dx + dz * dz || 1;
    var t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best.d) best = { d: d, i: t < 0.5 ? i : i + 1 };
  }
  return best;
}

/* foz de cada igarapé: índice do outro igarapé onde a ponta encosta (ou -1) */
function encontro(tracados, k, ponta) {
  var p = tracados[k][ponta === 0 ? 0 : tracados[k].length - 1], melhor = { rio: -1, i: 0, d: ENCONTRO_M };
  tracados.forEach(function (t, j) {
    if (j === k || t.length < 2) return;
    var e = distPontoTracado(p[0], p[1], t);
    if (e.d < melhor.d) melhor = { rio: j, i: e.i, d: e.d };
  });
  return melhor;
}

/**
 * entrada: rios = [{ pts, largura_m }], tracados = traçado desenhado de cada rio (mesma ordem; [[x,z],...]),
 *          chao(x, z) = altura do chão SEM o leito, lado = m da área.
 * saída: { perfis: [{ tracado, perfil, largura, sentidoTrocado, foz }], grade: { n, lado, bw, w } } (bw = leito*peso, w = peso)
 */
export function calculaLeito(rios, tracados, chao, lado) {
  var perfis = rios.map(function (r, k) {
    var t = tracados[k];
    if (!t || t.length < 2) return null;
    var v = t.map(function (q) { return chao(q[0], q[1]); });
    return { tracado: t, bruto: v, largura: r.largura_m || 0 };
  });
  /* sentido: a ponta que encosta em outro igarapé é a foz; senão, a ponta mais baixa (média de 20% em cada ponta) */
  perfis.forEach(function (p, k) {
    if (!p) return;
    var fozIni = encontro(tracados, k, 0), fozFim = encontro(tracados, k, 1), troca;
    if ((fozIni.rio >= 0) !== (fozFim.rio >= 0)) troca = fozIni.rio >= 0;
    else {
      var m = Math.max(1, Math.round(p.bruto.length * 0.2)), ini = 0, fim = 0;
      for (var i = 0; i < m; i++) { ini += p.bruto[i]; fim += p.bruto[p.bruto.length - 1 - i]; }
      troca = ini < fim;
    }
    if (troca) { p.tracado = p.tracado.slice().reverse(); p.bruto = p.bruto.slice().reverse(); }
    p.sentidoTrocado = troca;
    p.foz = troca ? fozIni : fozFim;
    var ds = comprimento(p.tracado) / Math.max(1, p.tracado.length - 1);
    p.ds = ds;
    p.perfil = impoeQueda(isotonicaDescendo(p.bruto), ds);
  });
  /* afluente x principal: se a foz do afluente fica abaixo do principal naquele ponto, o principal desce até ela (dali para baixo) */
  for (var passada = 0; passada < 4; passada++) {
    var mudou = false;
    perfis.forEach(function (p) {
      if (!p || p.foz.rio < 0 || !perfis[p.foz.rio]) return;
      var pr = perfis[p.foz.rio], fimAfl = p.perfil[p.perfil.length - 1];
      var iPr = distPontoTracado(p.tracado[p.tracado.length - 1][0], p.tracado[p.tracado.length - 1][1], pr.tracado).i;
      for (var i = iPr; i < pr.perfil.length; i++) if (pr.perfil[i] > fimAfl) { pr.perfil[i] = fimAfl; mudou = true; }
      if (mudou) pr.perfil = impoeQueda(pr.perfil, pr.ds);
    });
    if (!mudou) break;
  }
  return { perfis: perfis, grade: gradeDoLeito(perfis, lado) };
}

/* grade de 4 m: peso 1 no leito (meia largura), cai a 0 na margem; leito = perfil - profundidade do ponto mais próximo */
function gradeDoLeito(perfis, lado) {
  var n = Math.round(lado / CELULA_M), dist = new Float32Array(n * n).fill(Infinity), bw = new Float32Array(n * n), w = new Float32Array(n * n), meio = lado / 2;
  perfis.forEach(function (p) {
    if (!p) return;
    var meia = Math.max(LARGURA_MIN_M, p.largura) / 2, raio = meia + MARGEM_M, prof = profundidade(p.largura), rc = Math.ceil(raio / CELULA_M);
    for (var k = 0; k < p.tracado.length; k++) {
      var x = p.tracado[k][0], z = p.tracado[k][1], ci = Math.floor((x + meio) / CELULA_M), cj = Math.floor((z + meio) / CELULA_M);
      for (var dj = -rc; dj <= rc; dj++) for (var di = -rc; di <= rc; di++) {
        var i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        var cx = -meio + (i + 0.5) * CELULA_M, cz = -meio + (j + 0.5) * CELULA_M, d = Math.hypot(cx - x, cz - z), q = j * n + i;
        if (d > raio || d >= dist[q]) continue;
        var t = d <= meia ? 1 : 1 - (d - meia) / MARGEM_M, peso = t * t * (3 - 2 * t);
        dist[q] = d; w[q] = peso; bw[q] = (p.perfil[k] - prof) * peso;
      }
    }
  });
  return { n: n, lado: lado, bw: bw, w: w };
}

/** leitura bilinear da grade em out: { y, w } (y só vale se w > 0). Sem alocação: o campo chama isto milhões de vezes */
export function leGrade(g, x, z, out) {
  out = out || { y: 0, w: 0 };
  var fx = (x + g.lado / 2) / CELULA_M - 0.5, fz = (z + g.lado / 2) / CELULA_M - 0.5, n = g.n;
  if (fx < 0 || fz < 0 || fx > n - 1.001 || fz > n - 1.001) { out.y = 0; out.w = 0; return out; }
  var i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * n + i;
  var W = (g.w[k] * (1 - tx) + g.w[k + 1] * tx) * (1 - tz) + (g.w[k + n] * (1 - tx) + g.w[k + n + 1] * tx) * tz;
  var BW = (g.bw[k] * (1 - tx) + g.bw[k + 1] * tx) * (1 - tz) + (g.bw[k + n] * (1 - tx) + g.bw[k + n + 1] * tx) * tz;
  out.y = W > 1e-6 ? BW / W : 0; out.w = W; return out;
}
