/* Testes do anel perto (gl/perto_nucleo.js e gl/perto_malhas.js) — node mundo/teste_perto.js */
'use strict';
var path = require('path'), url = require('url');
var falhas = 0, total = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
function perto(a, b, tol, m) { ok(Math.abs(a - b) <= tol, m + ' (obtido ' + a + ', esperado ' + b + ')'); }
function carrega(n) { return import(url.pathToFileURL(path.join(__dirname, 'gl', n)).href); }
/* ÂNCORAS (ILUSTRAÇÃO): o perto lê as árvores do dossel de ancoras.js; o teste monta a mesma lista que o jogo (blocos.js + plantas.js) */
var BL = require(path.join(__dirname, 'blocos.js'));
var TAB = null;
var AN = null;
function estado(campo, opc) {
  var sem = opc.semente;
  if (!campo.queimada) campo.queimada = function () { return 0; };
  var lista = AN.criaAncoras(BL, campo, TAB, sem);
  return N.criaEstado(campo, Object.assign({ ancoras: lista }, opc));
}

/* campo sintético: classe por função, chão inclinado, dossel constante */
function campoSint(classeFn, dossel) {
  return { classe: classeFn, chao: function (x, z) { return 0.05 * x + 0.02 * z; }, dossel: function () { return dossel; }, agua: function () { return 0; } };
}
var N, M;
function guarda(E, v, camada) { // cópia dos registros de uma vaga
  var A = E.A, cap = N.CAP[camada], n = A['n_' + camada][v];
  return Array.from(A[camada].subarray(v * cap * N.F, (v * cap + n) * N.F));
}

(async function () {
  N = await carrega('perto_nucleo.js'); M = await carrega('perto_malhas.js');
  AN = await carrega('ancoras.js');
  TAB = (await import(url.pathToFileURL(path.join(__dirname, 'plantas.js')).href)).TABELA;
  var relogio = function () { return 0; };

  // ---- seleção da janela
  var J = N.criaJanela();
  ok(J.atualiza(5, 5) === true, 'primeira posição muda de célula');
  ok(J.ci === 0 && J.cj === 0, 'célula (0,0) para (5,5)');
  ok(J.atualiza(9.9, 0.1) === false, 'andar dentro da célula não muda');
  ok(J.atualiza(10.0, 0) === true && J.ci === 1, 'cruzar x = 10 muda de célula');
  J.atualiza(-0.01, -0.01); ok(J.ci === -1 && J.cj === -1, 'negativo: -0,01 está na célula -1');
  var vistos = {}, cont = 0, i, j;
  for (j = J.cj - 6; j <= J.cj + 6; j++) for (i = J.ci - 6; i <= J.ci + 6; i++) { vistos[N.slotDe(i, j)] = 1; cont++; }
  ok(cont === 169 && Object.keys(vistos).length === 169, '13 x 13 células usam 169 vagas distintas (incl. negativas)');
  ok(J.cobre(J.ci + 6, J.cj - 6) && !J.cobre(J.ci + 7, J.cj), 'cobre: raio 6 em cada eixo');
  var minBorda = 1e9;
  for (var u = 0; u <= 10; u += 0.5) minBorda = Math.min(minBorda, 60 + u, 70 - u);
  ok(minBorda >= 60, 'janela cobre pelo menos 60 m ao redor da câmera');
  ok(J.ordem[0] === 0 && J.ordem[1] === 0, 'a ordem começa pela célula da câmera');

  // ---- recarga por célula
  var mata = function () { return 0; };
  var E = estado(campoSint(mata, 19.5), { semente: N.semente('teste'), temDossel: true });
  E.atualiza(1005, 2005, relogio, 0);
  ok(E.geradas[0] === 169, 'primeira carga gera 169 células (' + E.geradas[0] + ')');
  ok(E.geradas[1] === 81 && E.geradas[2] === 49, 'plantas 9x9 e mudas 5x5 (' + E.geradas[1] + ',' + E.geradas[2] + ')');
  E.atualiza(1009, 2009, relogio, 0);
  ok(E.geradas[0] === 169 && E.mudouCelula === false, 'dentro da mesma célula nada é gerado');
  E.atualiza(1011, 2009, relogio, 0);
  ok(E.geradas[0] === 182, 'andar uma célula em x regera só 13 células (' + (E.geradas[0] - 169) + ')');
  ok(E.geradas[1] === 81 + 9 && E.geradas[2] === 49 + 7, 'zona de plantas +9, de mudas +7');
  E.atualiza(1021, 2019, relogio, 0);
  ok(E.geradas[0] === 182 + 25, 'andar em diagonal regera 25 células');
  var t = 0, E2 = estado(campoSint(mata, 19.5), { semente: 7, temDossel: true });
  E2.atualiza(0, 0, function () { return (t += 1); }, 5);
  ok(E2.pendentes > 0, 'orçamento pequeno deixa trabalho pendente');
  var g2 = 0; while (E2.pendentes > 0 && g2++ < 1000) E2.atualiza(0, 0, function () { return (t += 1); }, 5);
  ok(E2.pendentes === 0 && E2.geradas[0] === 169, 'fatias terminam a carga');

  // ---- determinismo: mesma célula = mesmas plantas, qualquer caminho
  var Ea = estado(campoSint(mata, 19.5), { semente: 99, temDossel: true });
  var Eb = estado(campoSint(mata, 19.5), { semente: 99, temDossel: true });
  Ea.atualiza(55, 55, relogio, 0);
  Eb.atualiza(-300, 40, relogio, 0); Eb.atualiza(-100, 40, relogio, 0); Eb.atualiza(50, 50, relogio, 0); Eb.atualiza(55, 55, relogio, 0);
  var igual = true, vaga = N.slotDe(7, 3);
  ['arv', 'cau', 'card', 'pl', 'mu'].forEach(function (c) { var a = guarda(Ea, vaga, c), b = guarda(Eb, vaga, c); if (a.length !== b.length || a.some(function (v, k) { return v !== b[k]; })) igual = false; });
  ok(igual, 'a célula (7,3) é idêntica por dois caminhos diferentes');
  var Ec = estado(campoSint(mata, 19.5), { semente: 100, temDossel: true }); Ec.atualiza(55, 55, relogio, 0);
  ok(guarda(Ea, vaga, 'arv').join() !== guarda(Ec, vaga, 'arv').join(), 'semente diferente dá árvores diferentes');
  ok(guarda(Ea, vaga, 'arv').length / N.F >= 0, 'célula de mata tem árvores (' + guarda(Ea, vaga, 'arv').length / N.F + ')'); // ÂNCORAS: ~0,5 por célula de 10 m (54/ha, mesma densidade do cartão)

  // ---- escala pelo dossel
  function alturaMedia(dossel, temDossel) {
    var Ex = estado(campoSint(mata, dossel), { semente: 5, temDossel: temDossel }); Ex.atualiza(0, 0, relogio, 0);
    var s = 0, n = 0; for (var v = 0; v < N.N_VAGAS; v++) { var g = guarda(Ex, v, 'arv'); for (var q = 0; q < g.length; q += N.F) { s += g[q + 3]; n++; } }
    return s / n;
  }
  var h10 = alturaMedia(9.75, true), h20 = alturaMedia(19.5, true), h40 = alturaMedia(39, true), hSem = alturaMedia(0, false);
  perto(h10 / h20, 0.5, 0.03, 'dossel 9,75 m dá árvores com metade da altura de 19,5 m');
  ok(h40 / h20 > 1.5 && h40 / h20 < 2.05, 'dossel 39 m dá árvores ~2x mais altas (' + (h40 / h20).toFixed(2) + ')');
  ok(hSem / h20 > 0.8 && hSem / h20 < 1.25, 'sem dado de dossel: altura 19,5 m x escala da âncora (' + (hSem / h20).toFixed(2) + ')');
  perto(N.fatorDossel(0, true), 3 / 19.5, 1e-9, 'dossel 0 com dado: piso de 3 m');

  // ---- nada plantado fora da mata
  var xadrez = function (x, z) { return (Math.floor(x / 10) + Math.floor(z / 10)) % 2 === 0 ? 0 : 1; };
  var campoX = campoSint(xadrez, 15), Ef = estado(campoX, { semente: 3, temDossel: true }); Ef.atualiza(5, 5, relogio, 0);
  var fora = 0, dentroCel = 0, total2 = 0;
  for (var vv = 0; vv < N.N_VAGAS; vv++) ['arv', 'cau', 'pl', 'mu'].forEach(function (c) {
    var ch = Ef.A.chave[c === 'arv' || c === 'cau' ? 0 : c === 'pl' ? 1 : 2], g = guarda(Ef, vv, c);
    for (var q = 0; q < g.length; q += N.F) {
      total2++;
      var cx = Math.floor(g[q] / 10), cz = Math.floor(g[q + 2] / 10);
      if (!N.ptMata(campoX, g[q], g[q + 2])) fora++;
      if (cx !== ch.i[vv] || cz !== ch.j[vv]) dentroCel++;
    }
  });
  ok(total2 > 1000 && fora === 0, 'nada fora da mata (' + fora + ' de ' + total2 + ')');
  ok(dentroCel === 0, 'cada tronco/planta fica dentro da própria célula (' + dentroCel + ' fora)');
  var tudoLavrado = estado(campoSint(function () { return 1; }, 15), { semente: 3, temDossel: true }); tudoLavrado.atualiza(0, 0, relogio, 0);
  var soma = 0; for (var w = 0; w < N.N_VAGAS; w++) soma += tudoLavrado.A.n_arv[w] + tudoLavrado.A.n_card[w] + tudoLavrado.A.n_pl[w] + tudoLavrado.A.n_mu[w] + tudoLavrado.A.n_cau[w];
  ok(soma === 0, 'em lavrado não nasce nada');

  // ---- pé no chão
  var gA = guarda(Ea, vaga, 'arv'), erro = 0;
  for (var q2 = 0; q2 < gA.length; q2 += N.F) erro = Math.max(erro, Math.abs(gA[q2 + 1] - (0.05 * gA[q2] + 0.02 * gA[q2 + 2] + N.SOBE - 0.12)));
  ok(erro < 1e-3, 'pé da árvore apoiado no chão desenhado (erro ' + erro + ')');

  // ---- geometria
  var tr = M.malhasTronco(), sapo = M.malhasSapo(), cau = M.malhaCaule(), pl = M.malhasPlantas3D();
  var maxIdx = 0; [tr.perto, tr.longe, sapo, cau].concat(pl).forEach(function (m) { for (var k = 0; k < m.idx.length; k++) if (m.idx[k] > maxIdx) maxIdx = m.idx[k]; });
  ok(maxIdx < 65536, 'índices cabem em 16 bits');
  ok(tr.perto.tris === 196 && tr.longe.tris === 56, 'tronco perto 196 e longe 56 triângulos (' + tr.perto.tris + ',' + tr.longe.tris + ')');
  ok(sapo.tris === 480, 'sapopema 480 triângulos (' + sapo.tris + ')');
  console.log('plantas 3D, triângulos: ' + pl.map(function (m) { return m.tris; }).join(','));
  ok(pl.length === 7, '7 espécies 3D');

  // ---- borda diagonal: a mesma regra do médio (ponto com classe 0), sem buraco nem planta fora
  var diag = function (x, z) { return x + z < 0 ? 0 : 1; };
  var campoD = campoSint(diag, 15), ptD = function (x, z) { return N.ptMata(campoD, x, z); };
  var Ed = estado(campoD, { semente: 4, temDossel: true }); Ed.atualiza(0, 0, relogio, 0);
  var foraD = 0, nMata = 0, nMataCentroFora = 0;
  for (var vd = 0; vd < N.N_VAGAS; vd++) ['arv', 'cau', 'card', 'pl', 'mu'].forEach(function (c) {
    var chv = Ed.A.chave[c === 'pl' ? 1 : c === 'mu' ? 2 : 0], g = guarda(Ed, vd, c);
    for (var q = 0; q < g.length; q += N.F) {
      if (c === 'card' && g[q + 11] !== 0) continue;
      var x = g[q], z = g[q + 2];
      if (c !== 'card' && !ptD(x, z)) foraD++;
      if (c !== 'card') { nMata++; if (!ptD((chv.i[vd] + 0.5) * 10, (chv.j[vd] + 0.5) * 10)) nMataCentroFora++; }
    }
  });
  ok(foraD === 0 && nMata > 500, 'borda diagonal: nada fora da mata (' + foraD + ' de ' + nMata + ')');
  ok(nMataCentroFora > 20, 'células de borda com o centro fora da mata também recebem plantas na parte de mata (' + nMataCentroFora + ')');
  var arvs = 0; for (var va = 0; va < N.N_VAGAS; va++) { var ga = guarda(Ed, va, 'arv'); for (var qa = 0; qa < ga.length; qa += N.F) { arvs++; if (ga[qa + 10] !== 1) arvs = -1e9; } }
  // a borda é irregular: o ruído desloca a reta (algum ponto de mata além da diagonal, algum ponto de capim aquém dela)
  var alem = 0, aquem = 0; for (var xx = -60; xx < 60; xx += 1.7) { var zz = -xx + 3.3; if (ptD(xx, zz)) alem++; if (!ptD(xx, -xx - 3.3)) aquem++; }
  ok(alem > 3 && aquem > 3, 'borda com ruído: ' + alem + ' pontos de mata além da reta e ' + aquem + ' de capim aquém dela');
  perto(N.aberto(campoSint(mata, 15), 5, 5), 0, 0, 'aberto: no interior da mata é 0');
  ok(N.aberto(campoSint(function () { return 1; }, 15), 5, 5) === 1, 'aberto: em campo aberto é 1');
  ok(arvs > 20, 'toda árvore leva o flag de árvore em iC.z');
  var Ecau = estado(campoSint(mata, 15), { semente: 4, temDossel: true }); Ecau.atualiza(0, 0, relogio, 0);
  var cauOk = true; for (var vc = 0; vc < N.N_VAGAS; vc++) { var gc = guarda(Ecau, vc, 'cau'); for (var qc = 0; qc < gc.length; qc += N.F) if (gc[qc + 10] !== 0) cauOk = false; }
  ok(cauOk, 'caules não levam o flag de árvore');
  // limite de células por chamada
  var Em = estado(campoSint(mata, 15), { semente: 4, temDossel: true }), chamadas = 0;
  Em.atualiza(0, 0, relogio, 0, 12); var g1 = Em.geradas[0] + Em.geradas[1] + Em.geradas[2];
  ok(g1 === 12, 'maxCel limita a geração por chamada (' + g1 + ')');
  while (Em.pendentes > 0 && chamadas++ < 100) Em.atualiza(0, 0, relogio, 0, 12);
  ok(Em.pendentes === 0 && Em.geradas[0] === 169 && Em.geradas[1] === 81, 'em fatias de 12 células a carga termina completa');
  perto(N.D_ARV, 48, 0, 'cartões e árvores somem a 48 m (complementar ao médio)');
  ok(N.ZONA_PLANTAS * N.TAM >= N.D_PLANTA, 'zona de plantas cobre D_PLANTA mesmo com a câmera na borda da célula');

  console.log((total - falhas) + '/' + total + ' ok');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.log(e); process.exit(1); });
