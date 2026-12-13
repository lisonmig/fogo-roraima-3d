/* camadas.js — camadas oficiais sobre a grade de 4 m da máscara. PURO (roda no Node; sem window nem canvas).
   Entrada: camadas.json (ferramentas/camadas_area.py: CAR, embargos, PRODES, DETER, UC, TI, em metros x/z),
   area.json (rios com largura_m, espelhos, cicatriz do INPE ORIGINAL) e a máscara (R: água e umidade; G: rio).
   Saída: RGBA8 no layout do uCamadas (R = índice do imóvel CAR, 1..255, 0 = fora; G = bits de cor; B = ano do
   desmate - 1985; A = bits de passivo), mais hectares por imóvel e totais.

   REGRAS (o rótulo na tela diz MEDIDO ou ESTIMADO):
   - Cicatriz: polígono ORIGINAL do INPE (MEDIDO). Nunca a borda ilustrada da máscara (irregularizaCicatriz mexe no canal B).
   - APP em cursos d'água: Lei 12.651/2012, art. 4º, I. Faixa de 30 m (curso < 10 m de largura), 50 m (10 a 50 m),
     100 m (50 a 200 m), 200 m (200 a 600 m), 500 m (> 600 m). ESTIMADO: a largura vem do area.json e a distância
     é contada na grade de 4 m a partir da água da máscara.
   - APP em lagos e lagoas naturais: Lei 12.651/2012, art. 4º, III: 100 m em zona rural; 50 m se a água tem até 20 ha. ESTIMADO.
   - Reserva legal: Lei 12.651/2012, art. 12, I (Amazônia Legal): 80% do imóvel em área de floresta; 20% em campos gerais
     (lavrado). ESTIMADO: a fração de mata do imóvel decide a regra; o mapa de RL declarada (SICAR) não está no disco.
     Há passivo de RL quando a mata que sobra no imóvel fica abaixo do exigido: aí a cicatriz em mata do imóvel conta.
   - Passivo = cicatriz sobre APP ou RL. Não é acusação: "indício" por sobreposição de mapas.
   - Embargo: só o ATIVO entra no mapa. Sem polígono, o ponto vira um círculo de 50 m (ESTIMADO). */

export var FILTROS = { CAR: 1, APP: 2, RL: 4, EMB: 8, PRODES: 16, DETER: 32, UC: 64, TI: 128, PASSIVO: 256, MALHA: 512, HECTARES: 1024,
  PASS_APP: 2048, PASS_RL: 4096, DESTAQUE: 8192 }; // PASS_APP / PASS_RL: sub-máscara do passivo (só um tipo); DESTAQUE: contorno de um imóvel/tipo (passivos.js)
export var BITS_G = { APP: 1, RL: 2, EMB: 4, UC: 8, TI: 16, SOBREP: 32, APP_INF: 64, CIC: 128 };
export var BITS_A = { APP_CIC: 1, RL_CIC: 2, EMB_CIC: 4, UCTI_CIC: 8, PRODES: 16, DETER: 32, APP_DESM: 64, RL_DESM: 128 };
/* bits livres do canal B (o ano ocupa os 6 de baixo): célula de 1 ha com passivo */
export var BITS_B = { RL_CEL: 64, APP_CEL: 128 };
export var HA_POR_PIXEL = 0.0016; // 4 m x 4 m
export var CELULA_M = 100; // 1 ha
/* TABELA DA CALCULADORA EDUCATIVA (ESTIMADO; não é autuação). Uma linha por enquadramento: artigo, texto, valor por
   hectare ou fração e fonte. Valores conferidos no texto do Planalto (Decreto 12.189/2024). Editar só aqui.
   principal: entra no total (ceil(ha) x valorHa, separado para APP e RL).
   outro: aparece em letra miúda, fora do total (faixa minHa..maxHa ou valorHa).
   dobro: não dobra o total; só avisa quando há UC/TI (a soma com o art. 58-A é incerta). */
var FONTE_DECRETO = 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/decreto/d6514.htm';
export var TABELA_MULTA = [
  { id: 'fogo', papel: 'principal', base: 'app+rl', artigo: 'Decreto 6.514/2008, art. 58-A (incluído pelo Decreto 12.189/2024)',
    texto: 'incêndio em floresta ou vegetação nativa', valorHa: 10000, fonte: FONTE_DECRETO },
  { id: 'app', papel: 'outro', base: 'app', artigo: 'Decreto 6.514/2008, art. 43',
    texto: 'dano à vegetação de Área de Preservação Permanente', minHa: 5000, maxHa: 50000, fonte: FONTE_DECRETO },
  { id: 'rl', papel: 'outro', base: 'rl', artigo: 'Decreto 6.514/2008, art. 51',
    texto: 'dano à reserva legal', valorHa: 5000, fonte: FONTE_DECRETO },
  { id: 'uc', papel: 'dobro', artigo: 'Decreto 6.514/2008, art. 93 (Decreto 11.080/2022)',
    texto: 'dano em Unidade de Conservação ou zona de amortecimento', fonte: FONTE_DECRETO },
  { id: 'ti', papel: 'dobro', artigo: 'Decreto 6.514/2008, art. 60, II (Decreto 12.189/2024)',
    texto: 'dano em terra indígena', fonte: FONTE_DECRETO }
];
export var MULTA_HA_REAIS = TABELA_MULTA[0].valorHa;
var ANO_BASE = 1985, RAIO_EMBARGO_PONTO_M = 50, PASSO_RIO_M = 2, LIMITE_CAR = 255;
var AGUA_R_MIN = 77, FAIXA_RIO_DESCONHECIDO_M = 30;

/* ---- Lei 12.651/2012, art. 4º (ESTIMADO: a largura é a do area.json, não medida na margem) ---- */
export function faixaAppRioM(larguraM) {
  var w = +larguraM || 0;
  if (w < 10) return 30;
  if (w <= 50) return 50;
  if (w <= 200) return 100;
  if (w <= 600) return 200;
  return 500;
}
/* art. 4º, III: lagos e lagoas naturais em zona rural: 100 m; até 20 ha, 50 m */
export function faixaLagoM(areaHa) { return areaHa <= 20 ? 50 : 100; }
/* art. 12, I: 80% floresta, 20% campos gerais (lavrado); a fração de mata do imóvel escolhe a regra */
export function reservaLegalPct(fracaoMata) { return fracaoMata > 0.5 ? 0.8 : 0.2; }

/* ---- polígonos (even-odd) na grade: fn(i, j) para cada pixel cujo centro está dentro ---- */
function arestasDe(aneis) {
  var out = [], a, k, i, x0, z0, x1, z1;
  for (a = 0; a < aneis.length; a++) {
    var r = aneis[a], m = r.length / 2;
    for (i = 0; i < m; i++) {
      k = (i + 1) % m;
      x0 = r[2 * i]; z0 = r[2 * i + 1]; x1 = r[2 * k]; z1 = r[2 * k + 1];
      if (z0 !== z1) out.push([x0, z0, x1, z1]);
    }
  }
  return out;
}
export function preencheAneis(aneis, n, L, fn) {
  var ar = arestasDe(aneis), meia = L / 2, m = L / n, zmin = Infinity, zmax = -Infinity, k, j;
  if (!ar.length) return;
  ar.forEach(function (e) { zmin = Math.min(zmin, e[1], e[3]); zmax = Math.max(zmax, e[1], e[3]); });
  var j0 = Math.max(0, Math.floor((zmin + meia) / m)), j1 = Math.min(n - 1, Math.floor((zmax + meia) / m));
  for (j = j0; j <= j1; j++) {
    var zc = -meia + (j + 0.5) * m, xs = [];
    for (k = 0; k < ar.length; k++) {
      var e = ar[k];
      if ((e[1] > zc) !== (e[3] > zc)) xs.push(e[0] + (zc - e[1]) * (e[2] - e[0]) / (e[3] - e[1]));
    }
    xs.sort(function (p, q) { return p - q; });
    for (k = 0; k + 1 < xs.length; k += 2) {
      var i0 = Math.max(0, Math.ceil((xs[k] + meia) / m - 0.5)), i1 = Math.min(n - 1, Math.ceil((xs[k + 1] + meia) / m - 0.5) - 1);
      for (var i = i0; i <= i1; i++) fn(i, j);
    }
  }
}
/* grava valor (1 = marca, 0 = apaga) nos pixels de UM polígono; não cancela o que já está na máscara */
function uniaoEm(mascara, aneis, n, L, valor) {
  preencheAneis(aneis, n, L, function (i2, j2) { mascara[j2 * n + i2] = valor; });
}
function disco(xc, zc, raio, n, L, fn) {
  var meia = L / 2, m = L / n, r2 = raio * raio;
  for (var j = Math.max(0, Math.floor((zc - raio + meia) / m)); j <= Math.min(n - 1, Math.floor((zc + raio + meia) / m)); j++)
    for (var i = Math.max(0, Math.floor((xc - raio + meia) / m)); i <= Math.min(n - 1, Math.floor((xc + raio + meia) / m)); i++) {
      var x = -meia + (i + 0.5) * m - xc, z = -meia + (j + 0.5) * m - zc;
      if (x * x + z * z <= r2) fn(i, j);
    }
}
function anelPlano(pts) { var out = []; pts.forEach(function (p) { out.push(p[0], p[1]); }); return out; }
function areaAnelHa(pts) { // fórmula do cadarço, em hectares
  var s = 0; for (var i = 0; i < pts.length; i++) { var p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(s) / 2 / 1e4;
}
function marcaDisco(semente, agua, ci, cj, raio, n, id) {
  for (var dj = -raio; dj <= raio; dj++) for (var di = -raio; di <= raio; di++) {
    var i = ci + di, j = cj + dj;
    if (di * di + dj * dj > raio * raio + 1 || i < 0 || j < 0 || i >= n || j >= n) continue;
    if (agua[j * n + i]) semente[j * n + i] = id;
  }
}
function anoDe(data) { var a = parseInt(String(data || '').slice(0, 4), 10); return isFinite(a) ? a : 0; }

/* ---- distância à água e rótulo do curso mais próximo (chanfro 3-4, em 1/3 de pixel) ---- */
function distanciaComRotulo(agua, semente, n) {
  var INF = 1e9, N = n * n, d = new Int32Array(N), lab = new Uint16Array(N), p, i, j;
  function rel(p, q, w) { if (q < 0) return; var v = d[q] + w; if (v < d[p]) { d[p] = v; lab[p] = lab[q]; } }
  for (p = 0; p < N; p++) { if (agua[p]) { d[p] = 0; lab[p] = semente[p]; } else d[p] = INF; }
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
    p = j * n + i;
    rel(p, i > 0 ? p - 1 : -1, 3); rel(p, j > 0 ? p - n : -1, 3);
    rel(p, i > 0 && j > 0 ? p - n - 1 : -1, 4); rel(p, i < n - 1 && j > 0 ? p - n + 1 : -1, 4);
  }
  for (j = n - 1; j >= 0; j--) for (i = n - 1; i >= 0; i--) {
    p = j * n + i;
    rel(p, i < n - 1 ? p + 1 : -1, 3); rel(p, j < n - 1 ? p + n : -1, 3);
    rel(p, i < n - 1 && j < n - 1 ? p + n + 1 : -1, 4); rel(p, i > 0 && j < n - 1 ? p + n - 1 : -1, 4);
  }
  return { d: d, lab: lab };
}

/* ---- entrada principal ---- */
export function calculaCamadas(entrada) {
  var cam = entrada.camadas, area = entrada.area, mask = entrada.mascara, classe = entrada.classe || function () { return 4; };
  var n = mask.n, L = area.lado_m, m = L / n, N = n * n, avisos = [], cic = new Uint8Array(N);
  var g = { rgba: new Uint8Array(N * 4) };
  var R = mask.rgba, agua = new Uint8Array(N), semente = new Uint16Array(N), infos = [{ faixa: FAIXA_RIO_DESCONHECIDO_M, inferido: true }];
  var p, i, j, k;
  for (p = 0; p < N; p++) agua[p] = (R[4 * p] >= AGUA_R_MIN || R[4 * p + 1] > 0) ? 1 : 0;

  /* cicatriz INPE (polígono original): UNIÃO. Cada polígono é preenchido sozinho (regra par-ímpar só dentro dele)
     e entra na máscara por OU; buracos (queimada_buracos) saem depois. Polígonos que se sobrepõem não se anulam. */
  (area.queimada || []).forEach(function (anel) { uniaoEm(cic, [anelPlano(anel)], n, L, 1); });
  (area.queimada_buracos || []).forEach(function (anel) { uniaoEm(cic, [anelPlano(anel)], n, L, 0); });

  /* cursos d'água: cada rio vira um rótulo (largura e se foi medido) e marca os pixels de água sobre o traçado */
  (area.rios || []).forEach(function (r) {
    if (!r.pts || r.pts.length < 2) return;
    var id = infos.length, inferido = r.fonte === 'drenagem' || r.medido === false, lw = +r.largura_m || 0;
    if (!lw) avisos.push('curso sem largura: faixa de 30 m (ESTIMADO)');
    infos.push({ faixa: faixaAppRioM(lw), inferido: inferido });
    var raio = Math.ceil((lw / 2) / m) + 1; // o rótulo cobre a largura desenhada do rio (água da máscara)
    for (k = 0; k + 1 < r.pts.length; k++) {
      var a = r.pts[k], b = r.pts[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), s = Math.max(1, Math.ceil(len / PASSO_RIO_M));
      for (var t = 0; t <= s; t++) {
        var x = a[0] + (b[0] - a[0]) * t / s, z = a[1] + (b[1] - a[1]) * t / s;
        marcaDisco(semente, agua, Math.floor((x + L / 2) / m), Math.floor((z + L / 2) / m), raio, n, id);
      }
    }
  });
  /* lagos (espelhos): rótulo próprio, faixa pela área */
  (area.espelhos || []).forEach(function (e) {
    if (!e.anel || e.anel.length < 3) return;
    var id = infos.length, ha = areaAnelHa(e.anel);
    infos.push({ faixa: faixaLagoM(ha), inferido: false });
    preencheAneis([anelPlano(e.anel)], n, L, function (i2, j2) { if (agua[j2 * n + i2]) semente[j2 * n + i2] = id; });
  });

  var dr = distanciaComRotulo(agua, semente, n), d = dr.d, lab = dr.lab;
  var app = new Uint8Array(N), appInf = new Uint8Array(N), desm = new Uint8Array(N), ano = new Uint8Array(N);
  for (p = 0; p < N; p++) {
    if (agua[p]) continue;
    var info = infos[lab[p]] || infos[0], dm = d[p] / 3 * m; // distância à água em metros
    if (dm > 0 && dm <= info.faixa) { app[p] = 1; if (info.inferido) appInf[p] = 1; }
  }

  /* imóveis CAR: índice 1..255 no primeiro imóvel que cobre o pixel; sobreposição marca bit */
  var carIdx = new Uint8Array(N), sobrep = new Uint8Array(N), carros = cam.car || [];
  if (carros.length > LIMITE_CAR) avisos.push(carros.length + ' imóveis CAR: só os ' + LIMITE_CAR + ' primeiros aparecem no toque');
  var carAreaPx = new Uint32Array(LIMITE_CAR + 1);
  carros.slice(0, LIMITE_CAR).forEach(function (c, idx) {
    var kk = idx + 1;
    preencheAneis(c.aneis || [], n, L, function (i2, j2) {
      var q = j2 * n + i2;
      if (carIdx[q] === 0) { carIdx[q] = kk; carAreaPx[kk]++; } else sobrep[q] = 1;
    });
  });

  /* embargos ativos (polígono ou círculo de 50 m a partir do ponto) */
  var emb = new Uint8Array(N);
  (cam.embargo || []).forEach(function (e) {
    if (e.situacao !== 'ativo') return;
    if (e.aneis && e.aneis.length) preencheAneis(e.aneis, n, L, function (i2, j2) { emb[j2 * n + i2] = 1; });
    else if (e.ponto) disco(e.ponto[0], e.ponto[1], RAIO_EMBARGO_PONTO_M, n, L, function (i2, j2) { emb[j2 * n + i2] = 1; });
  });
  var uc = new Uint8Array(N), ti = new Uint8Array(N), prodes = new Uint8Array(N), deter = new Uint8Array(N);
  (cam.uc || []).forEach(function (u) { preencheAneis(u.aneis || [], n, L, function (i2, j2) { uc[j2 * n + i2] = 1; }); });
  (cam.ti || []).forEach(function (t) { preencheAneis(t.aneis || [], n, L, function (i2, j2) { ti[j2 * n + i2] = 1; }); });
  (cam.prodes || []).forEach(function (f) { preencheAneis(f.aneis || [], n, L, function (i2, j2) { var q = j2 * n + i2; prodes[q] = 1; ano[q] = Math.max(ano[q], Math.min(255, Math.max(0, anoDe(f.ano + '-01-01') - ANO_BASE))); }); });
  (cam.deter || []).forEach(function (f) { preencheAneis(f.aneis || [], n, L, function (i2, j2) { var q = j2 * n + i2; deter[q] = 1; ano[q] = Math.max(ano[q], Math.min(255, Math.max(0, anoDe(f.data) - ANO_BASE))); }); });

  /* reserva legal ESTIMADA: a mata de cada imóvel é a zona de RL; passivo se a mata que sobra fica abaixo do exigido */
  var forestaPx = new Uint32Array(LIMITE_CAR + 1), queimaMataPx = new Uint32Array(LIMITE_CAR + 1), rlPx = new Uint32Array(LIMITE_CAR + 1);
  var mata = new Uint8Array(N), rlPass = new Uint8Array(N), rlPct = new Float64Array(LIMITE_CAR + 1);
  for (p = 0; p < N; p++) {
    if (!carIdx[p]) continue;
    var iC = p % n, jC = (p - iC) / n;
    if (classe(-L / 2 + (iC + 0.5) * m, -L / 2 + (jC + 0.5) * m) === 0) { mata[p] = 1; forestaPx[carIdx[p]]++; if (cic[p]) queimaMataPx[carIdx[p]]++; }
  }
  for (k = 1; k <= LIMITE_CAR; k++) {
    if (!carAreaPx[k]) continue;
    rlPct[k] = reservaLegalPct(forestaPx[k] / carAreaPx[k]);
    var exigido = rlPct[k] * carAreaPx[k], sobra = forestaPx[k] - queimaMataPx[k];
    if (queimaMataPx[k] > 0 && sobra < exigido) rlPx[k] = queimaMataPx[k];
  }
  for (p = 0; p < N; p++) if (carIdx[p] && mata[p] && cic[p] && rlPx[carIdx[p]]) rlPass[p] = 1;

  /* saída RGBA e totais */
  var tot = { cicatriz: 0, appCic: 0, rlCic: 0, passivo: 0, app: 0, appInf: 0, rlZona: 0, embAtivo: 0, embCic: 0, uc: 0, ti: 0, ucTiCic: 0, prodes: 0, deter: 0, appDesm: 0, rlDesm: 0, sobrep: 0 };
  var out = g.rgba, bitsG, bitsA;
  for (p = 0; p < N; p++) {
    bitsG = 0; bitsA = 0;
    if (app[p]) { bitsG |= BITS_G.APP; tot.app++; }
    if (appInf[p]) { bitsG |= BITS_G.APP_INF; tot.appInf++; }
    if (mata[p] && carIdx[p]) { bitsG |= BITS_G.RL; tot.rlZona++; }
    if (emb[p]) { bitsG |= BITS_G.EMB; tot.embAtivo++; }
    if (uc[p]) { bitsG |= BITS_G.UC; tot.uc++; }
    if (ti[p]) { bitsG |= BITS_G.TI; tot.ti++; }
    if (sobrep[p]) { bitsG |= BITS_G.SOBREP; tot.sobrep++; }
    if (prodes[p]) { bitsA |= BITS_A.PRODES; tot.prodes++; }
    if (deter[p]) { bitsA |= BITS_A.DETER; tot.deter++; }
    if (cic[p]) {
      bitsG |= BITS_G.CIC;
      tot.cicatriz++;
      if (app[p]) { bitsA |= BITS_A.APP_CIC; tot.appCic++; }
      if (rlPass[p]) { bitsA |= BITS_A.RL_CIC; tot.rlCic++; }
      if (emb[p]) { bitsA |= BITS_A.EMB_CIC; tot.embCic++; }
      if (uc[p] || ti[p]) { bitsA |= BITS_A.UCTI_CIC; tot.ucTiCic++; }
      if (app[p] || rlPass[p]) tot.passivo++;
    }
    if (app[p] && (prodes[p] || deter[p])) { bitsA |= BITS_A.APP_DESM; tot.appDesm++; }
    if (mata[p] && carIdx[p] && (prodes[p] || deter[p])) { bitsA |= BITS_A.RL_DESM; tot.rlDesm++; }
    out[4 * p] = carIdx[p]; out[4 * p + 1] = bitsG; out[4 * p + 2] = ano[p]; out[4 * p + 3] = bitsA;
  }
  var cars = carros.slice(0, LIMITE_CAR).map(function (c, idx) { return { id: idx + 1, cod: c.cod, tipo: c.tipo, situacao: c.situacao, areaHa: c.area_ha }; });
  var passPorCar = new Uint32Array(LIMITE_CAR + 1), appPorCar = new Uint32Array(LIMITE_CAR + 1), cicPorCar = new Uint32Array(LIMITE_CAR + 1);
  for (p = 0; p < N; p++) if (carIdx[p] && cic[p]) { cicPorCar[carIdx[p]]++; if (app[p] || rlPass[p]) passPorCar[carIdx[p]]++; if (app[p]) appPorCar[carIdx[p]]++; }
  cars.forEach(function (c) {
    var kk = c.id;
    c.areaNaAreaHa = round3(carAreaPx[kk] * HA_POR_PIXEL);
    c.passivoHa = round3(passPorCar[kk] * HA_POR_PIXEL);
    c.cicatrizHa = round3(cicPorCar[kk] * HA_POR_PIXEL);
    c.appHa = round3(appPorCar[kk] * HA_POR_PIXEL);
    c.rlHa = round3(rlPx[kk] * HA_POR_PIXEL);
    c.rlPct = rlPct[kk] || 0;
    c.rlDeficit = rlPx[kk] > 0;
  });
  var totais = {
    cicatrizHa: round3(tot.cicatriz * HA_POR_PIXEL),
    passivoHa: round3(tot.passivo * HA_POR_PIXEL),
    appCicHa: round3(tot.appCic * HA_POR_PIXEL),
    rlCicHa: round3(tot.rlCic * HA_POR_PIXEL),
    appHa: round3(tot.app * HA_POR_PIXEL),
    appInfHa: round3(tot.appInf * HA_POR_PIXEL),
    rlZonaHa: round3(tot.rlZona * HA_POR_PIXEL),
    embAtivoHa: round3(tot.embAtivo * HA_POR_PIXEL),
    embCicHa: round3(tot.embCic * HA_POR_PIXEL),
    ucHa: round3(tot.uc * HA_POR_PIXEL),
    tiHa: round3(tot.ti * HA_POR_PIXEL),
    ucTiCicHa: round3(tot.ucTiCic * HA_POR_PIXEL),
    prodesHa: round3(tot.prodes * HA_POR_PIXEL),
    deterHa: round3(tot.deter * HA_POR_PIXEL),
    appDesmHa: round3(tot.appDesm * HA_POR_PIXEL),
    rlDesmHa: round3(tot.rlDesm * HA_POR_PIXEL),
    imoveisCar: cars.length,
    imoveisComCicatriz: cars.filter(function (c) { return c.passivoHa > 0; }).length,
    sobreposicaoHa: round3(tot.sobrep * HA_POR_PIXEL)
  };
  return { n: n, lado: L, rgba: out, cars: cars, totais: totais, avisos: avisos, filtros: FILTROS };
}
function round3(v) { return Math.round(v * 1000) / 1000; }

/* ---- consulta: bits e imóvel no ponto (x, z) em metros ---- */
export function consultaPonto(saida, x, z) {
  var n = saida.n, m = saida.lado / n, i = Math.floor((x + saida.lado / 2) / m), j = Math.floor((z + saida.lado / 2) / m);
  if (i < 0 || j < 0 || i >= n || j >= n) return null;
  var o = (j * n + i) * 4, r = saida.rgba, id = r[o];
  return { car: id ? saida.cars[id - 1] || null : null, g: r[o + 1], a: r[o + 3], ano: (r[o + 2] & 63) + ANO_BASE };
}

/* ---- malha de 1 ha (ESTIMADO no passivo; hectares = contagem de texels x 0,0016 ha, como em totais) ---- */
export function malhaHectares(saida) {
  var n = saida.n, L = saida.lado, nc = Math.round(L / CELULA_M), k = n / nc, r = saida.rgba;
  var celulas = [], totA = 0, totR = 0, totP = 0, raioMax = 0, ci, cj, di, dj;
  for (cj = 0; cj < nc; cj++) for (ci = 0; ci < nc; ci++) {
    var na = 0, nr = 0, np = 0;
    for (dj = 0; dj < k; dj++) for (di = 0; di < k; di++) {
      var a = r[4 * ((cj * k + dj) * n + ci * k + di) + 3];
      if (a & BITS_A.APP_CIC) na++;
      if (a & BITS_A.RL_CIC) nr++;
      if (a & (BITS_A.APP_CIC | BITS_A.RL_CIC)) np++; // passivo total (APP ∪ RL): cada texel conta uma vez
    }
    totA += na; totR += nr; totP += np;
    if (!np) continue;
    var xc = -L / 2 + (ci + 0.5) * CELULA_M, zc = -L / 2 + (cj + 0.5) * CELULA_M, dist = Math.hypot(xc, zc);
    celulas.push({ ci: ci, cj: cj, xc: xc, zc: zc, dist: dist, appN: na, rlN: nr, passN: np,
      appHa: round3(na * HA_POR_PIXEL), rlHa: round3(nr * HA_POR_PIXEL), passHa: round3(np * HA_POR_PIXEL) });
    raioMax = Math.max(raioMax, dist);
  }
  celulas.sort(function (p, q) { return p.dist - q.dist || p.cj - q.cj || p.ci - q.ci; });
  return { celulas: celulas, totalAppHa: round3(totA * HA_POR_PIXEL), totalRlHa: round3(totR * HA_POR_PIXEL), totalPassivoHa: round3(totP * HA_POR_PIXEL), raioMax: raioMax };
}

/* grava nos texels de cada célula (B, bits 7 e 6) se ela tem APP e RL passivos; o ano (bits 0 a 5) fica */
export function marcaCelulasNaTextura(saida, malha) {
  var n = saida.n, k = n / Math.round(saida.lado / CELULA_M), r = saida.rgba, di, dj;
  malha.celulas.forEach(function (c) {
    var flags = (c.appN ? BITS_B.APP_CEL : 0) | (c.rlN ? BITS_B.RL_CEL : 0);
    for (dj = 0; dj < k; dj++) for (di = 0; di < k; di++) {
      var o = 4 * ((c.cj * k + dj) * n + c.ci * k + di) + 2;
      r[o] = (r[o] & 63) | flags;
    }
  });
  return saida;
}

/* quantas células de 1 ha estão acesas até o raio (m) e o que elas somam: mesma regra do sombreador (centro <= raio) */
export function celulasAcesas(malha, raio) {
  var n = 0, appN = 0, rlN = 0, passN = 0;
  malha.celulas.forEach(function (c) { if (c.dist <= raio) { n++; appN += c.appN; rlN += c.rlN; passN += c.passN; } });
  return { n: n, total: malha.celulas.length, appHa: round3(appN * HA_POR_PIXEL), rlHa: round3(rlN * HA_POR_PIXEL), passHa: round3(passN * HA_POR_PIXEL) };
}

/* ---- simulação educativa de multa (ESTIMADO; não é autuação). Totais finais, não os animados.
   Principal: art. 58-A sobre o PASSIVO TOTAL (APP ∪ RL): cada hectare entra uma vez. APP e RL são detalhamento. ---- */
export function calculaMulta(tot) {
  var haPass = Math.ceil(+tot.passivoHa.toFixed(3)), haApp = Math.ceil(+tot.appCicHa.toFixed(3)), haRl = Math.ceil(+tot.rlCicHa.toFixed(3));
  var fogo = TABELA_MULTA.filter(function (l) { return l.id === 'fogo'; })[0];
  var app = TABELA_MULTA.filter(function (l) { return l.id === 'app'; })[0];
  var rl = TABELA_MULTA.filter(function (l) { return l.id === 'rl'; })[0];
  var total = haPass * fogo.valorHa;
  return {
    haPass: haPass, total: total, valPass: total,
    haApp: haApp, haRl: haRl, valApp: haApp * fogo.valorHa, valRl: haRl * fogo.valorHa, // detalhamento: não soma
    sobreposicaoHa: Math.max(0, round3(tot.appCicHa + tot.rlCicHa - tot.passivoHa)),
    outroApp: { minimo: haApp * app.minHa, maximo: haApp * app.maxHa }, // art. 43: faixa, fora do total
    outroRl: haRl * rl.valorHa, // art. 51: fora do total
    tocaUcTi: (tot.ucTiCicHa || 0) > 0, nada: haPass === 0
  };
}
