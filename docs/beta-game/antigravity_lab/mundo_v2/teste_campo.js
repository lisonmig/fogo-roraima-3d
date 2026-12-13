/* Testes do campo.js (chao e dossel) — node mundo/teste_campo.js */
'use strict';
var fs = require('fs'), path = require('path');
var C = require('./campo.js');
var falhas = 0, total = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
function perto(a, b, tol, m) { ok(Math.abs(a - b) <= tol, m + ' (obtido ' + a + ', esperado ' + b + ')'); }

var N = 201, LADO = 4000, PASSO = 20, BASE = 100;
function areaBase(extra) {
  var a = { lado_m: LADO, relevo: { n: N, passo_m: PASSO, unidade_m: 0.1, base_m: BASE },
            classes: { n: 400 }, espelhos: [] };
  for (var k in extra) a[k] = extra[k];
  return a;
}
function relevoSint() { // valor do no (i = linha/z, j = coluna/x): 1000 + 3*j + 7*i  (em 0,1 m)
  var r = new Int16Array(N * N), i, j;
  for (i = 0; i < N; i++) for (j = 0; j < N; j++) r[i * N + j] = 1000 + 3 * j + 7 * i;
  return r;
}
function sint(comArquivos) {
  var dados = { area: areaBase(comArquivos ? {
      chao: { arquivo: 'chao.bin', n: N, passo_m: PASSO, unidade_m: 0.1, base_m: 95 },
      dossel: { arquivo: 'dossel.bin', n: N, passo_m: PASSO, unidade_m: 0.1, base_m: 0 } } : {}),
    relevo: relevoSint(), classes: new Uint8Array(400 * 400).fill(1) };
  if (comArquivos) {
    var ch = new Int16Array(N * N), ds = new Int16Array(N * N), i, j;
    for (i = 0; i < N; i++) for (j = 0; j < N; j++) { ch[i * N + j] = 800 + 3 * j + 7 * i; ds[i * N + j] = j; } // dossel 0,1 m por coluna
    dados.chao = ch; dados.dossel = ds;
  }
  return dados;
}

// ---- fallback: sem os arquivos, chao = relevo e dossel = 0
var f0 = C.criaCampo(sint(false), null);
[[0, 0], [-2000, -2000], [1234.5, -777.7], [2000, 2000], [-350, 1800]].forEach(function (p) {
  perto(f0.chao(p[0], p[1]), f0.altura(p[0], p[1]), 1e-9, 'fallback: chao == altura em ' + p);
  ok(f0.dossel(p[0], p[1]) === 0, 'fallback: dossel == 0 em ' + p);
});
ok(typeof f0.chao === 'function' && typeof f0.dossel === 'function', 'chao e dossel existem como funções');

// ---- fallback parcial: area.chao sem o Int16Array tambem cai no relevo
var dParcial = sint(true); delete dParcial.chao; delete dParcial.dossel;
var fP = C.criaCampo(dParcial, null);
perto(fP.chao(100, 100), fP.altura(100, 100), 1e-9, 'metadado sem binário: chao == altura');
ok(fP.dossel(100, 100) === 0, 'metadado sem binário: dossel == 0');

// ---- com arquivos: leitura nos nos, bordas e centro (linha 0 = norte = z -2000; coluna 0 = oeste = x -2000)
var f1 = C.criaCampo(sint(true), null);
var yno = function (i, j) { return (800 + 3 * j + 7 * i) * 0.1 + 95 - BASE; };   // y acima de base_m do relevo
perto(f1.chao(-2000, -2000), yno(0, 0), 1e-4, 'canto NW (x-2000, z-2000) = no [0][0]');
perto(f1.chao(2000, -2000), yno(0, 200), 3e-3, 'canto NE = no [0][200] (coluna 200 = leste)');
perto(f1.chao(-2000, 2000), yno(200, 0), 3e-3, 'canto SW = no [200][0] (linha 200 = sul)');
perto(f1.chao(2000, 2000), yno(200, 200), 3e-3, 'canto SE = no [200][200]');
perto(f1.chao(0, 0), yno(100, 100), 1e-4, 'centro = no [100][100]');
perto(f1.chao(-2000 + 20 * 40, -2000 + 20 * 70), yno(70, 40), 1e-4, 'z escolhe a linha, x escolhe a coluna');
perto(f1.dossel(-2000, 0), 0, 1e-9, 'dossel na coluna 0 = 0');
perto(f1.dossel(0, 0), 10.0, 1e-4, 'dossel no centro = coluna 100 * 0,1 m = 10 m');
perto(f1.dossel(2000, 0), 20.0, 1e-3, 'dossel na borda leste = 20 m');

// ---- bilinear: ponto no meio de 4 nos = media dos 4
var xm = -2000 + 20 * 50 + 10, zm = -2000 + 20 * 80 + 10;
perto(f1.chao(xm, zm), (yno(80, 50) + yno(80, 51) + yno(81, 50) + yno(81, 51)) / 4, 1e-4, 'bilinear: meio da célula = média dos 4 nós');
perto(f1.chao(xm, zm - 10), (yno(80, 50) + yno(80, 51)) / 2, 1e-4, 'bilinear: meio da aresta');
perto(f1.dossel(-2000 + 20 * 50 + 5, 0), 5.025, 1e-4, 'bilinear do dossel a 1/4 de passo (coluna 50,25 = 5,025 m)');

// ---- fora da área: grampeia na borda, nunca NaN
[[-5000, 0], [5000, 5000], [0, -9e3], [-2000.0001, 2000.0001]].forEach(function (p) {
  var c = f1.chao(p[0], p[1]), d = f1.dossel(p[0], p[1]);
  ok(isFinite(c) && isFinite(d), 'fora da área devolve número finito em ' + p);
});
perto(f1.chao(-5000, -5000), f1.chao(-2000, -2000), 1e-9, 'fora da área: grampeia no canto');

// ---- chao() nunca passa de altura(), mesmo se o arquivo do chão estiver acima do relevo
var dAlto = sint(true);
for (var q = 0; q < dAlto.chao.length; q++) dAlto.chao[q] = dAlto.relevo[q] + 500; // 50 m acima
var fA = C.criaCampo(dAlto, null);
[[0, 0], [-2000, -2000], [731.3, -412.9], [2000, 2000]].forEach(function (p) {
  ok(fA.chao(p[0], p[1]) <= fA.altura(p[0], p[1]), 'chao <= altura mesmo com arquivo acima do relevo em ' + p);
});
perto(fA.chao(0, 0), fA.altura(0, 0), 1e-9, 'chao acima do relevo é grampeado em altura()');

// ---- as outras funções não mudam por existirem os binários
var f2 = C.criaCampo(sint(false), null), n1 = [0, 0, 0], n2 = [0, 0, 0];
[[0, 0], [321.5, -987.25], [-1999, 1999]].forEach(function (p) {
  ok(f1.altura(p[0], p[1]) === f2.altura(p[0], p[1]), 'altura inalterada em ' + p);
  f1.normal(p[0], p[1], n1); f2.normal(p[0], p[1], n2);
  ok(n1[0] === n2[0] && n1[1] === n2[1] && n1[2] === n2[2], 'normal inalterada em ' + p);
  ok(f1.classe(p[0], p[1]) === f2.classe(p[0], p[1]), 'classe inalterada em ' + p);
});

// ---- dados reais (as 4 áreas): chao <= superficie, dossel >= 0, sem NaN
['996608', '989572', '1001120', '1013596'].forEach(function (id) {
  var dir = path.join(__dirname, 'dados', id), arq = path.join(dir, 'area.json');
  if (!fs.existsSync(arq) || !fs.existsSync(path.join(dir, 'dossel.bin'))) { console.log('(sem chao/dossel em ' + id + ': pulado)'); return; }
  var area = JSON.parse(fs.readFileSync(arq, 'utf8'));
  var le16 = function (n) { var b = fs.readFileSync(path.join(dir, n)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  var cl = fs.readFileSync(path.join(dir, area.classes.arquivo));
  var dados = { area: area, relevo: le16(area.relevo.arquivo), chao: le16(area.chao.arquivo), dossel: le16(area.dossel.arquivo), classes: new Uint8Array(cl) };
  ok(dados.chao.length === N * N && dados.dossel.length === N * N, id + ': binários 201x201');
  var f = C.criaCampo(dados, null), minD = 1e9, maxD = -1, acima = 0, nan = 0, soma = 0, nm = 0, x, z, c, d, h;
  for (z = -2000; z <= 2000; z += 37) for (x = -2000; x <= 2000; x += 37) {
    c = f.chao(x, z); d = f.dossel(x, z); h = f.altura(x, z);
    if (!isFinite(c) || !isFinite(d)) nan++;
    if (d < minD) minD = d; if (d > maxD) maxD = d;
    if (c > h + 1e-9) acima++;
    if (f.classe(x, z) === 0) { soma += d; nm++; }
  }
  ok(nan === 0, id + ': sem NaN');
  ok(minD >= 0, id + ': dossel >= 0 (min ' + minD.toFixed(2) + ')');
  ok(maxD <= 45.001, id + ': dossel <= 45 m (max ' + maxD.toFixed(1) + ')');
  var nosAcima = 0, k, relM, chM;
  for (k = 0; k < N * N; k++) {
    relM = dados.relevo[k] * 0.1 + (area.relevo.base_m || 0); chM = dados.chao[k] * 0.1 + area.chao.base_m;
    if (chM > relM + 0.051) nosAcima++;
  }
  ok(acima === 0, id + ': chao() nunca acima de altura() (' + acima + ' pontos)');
  ok(nosAcima === 0, id + ': nenhum nó do chão acima do relevo.bin (' + nosAcima + ' nós)');
  console.log(id + ': dossel médio na mata ' + (nm ? (soma / nm).toFixed(2) : '-') + ' m, faixa ' + minD.toFixed(1) + '..' + maxD.toFixed(1) + ' m');
  // chao com area.chao.base_m próprio: no [0][0] bate com o arquivo
  perto(f.chao(-2000, -2000), dados.chao[0] * 0.1 + area.chao.base_m - (area.relevo.base_m || 0), 1e-3, id + ': canto NW lido do arquivo');
});

console.log((total - falhas) + '/' + total + ' ok');
process.exit(falhas ? 1 : 0);
