/* teste_atlas.js — contornos do atlas_biomas: simplificação + triangulação (gl/atlas_biomas.js). node mundo/teste_atlas.js */
var fs = require('fs'), path = require('path');
var total = 0, falhas = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
function area(p) { var s = 0; for (var i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
(async function () {
  var src = fs.readFileSync(path.join(__dirname, 'gl', 'atlas_biomas.js'), 'utf8');
  var M = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  var J = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'mundo', 'img', 'atlas_biomas.json'), 'utf8'));
  ok(J.contornos.length === 57 && J.celulas.length === 57, '57 células (variantes: ver teste_variantes.mjs)');
  var tab = M.tabelaContornos(J.contornos), minCob = 9, maxTri = 0, fora = 0;
  J.contornos.forEach(function (c, k) {
    var tris = [], t, v;
    for (t = 0; t < M.MAX_TRI; t++) {
      var o = ((k * M.MAX_TRI + t) * 3) * 2;
      if (tab[o] < 0) continue;
      var tri = []; for (v = 0; v < 3; v++) { var x = tab[o + v * 2], y = tab[o + v * 2 + 1]; tri.push([x, y]); if (x < 0 || x > 1 || y < 0 || y > 1) fora++; }
      tris.push(tri);
    }
    maxTri = Math.max(maxTri, tris.length);
    var soma = 0; tris.forEach(function (q) { soma += area(q); });
    minCob = Math.min(minCob, soma / area(c));
    ok(tris.length >= 3, 'célula ' + J.ids[k] + ' tem triângulos (' + tris.length + ')');
  });
  ok(maxTri <= M.MAX_TRI, 'no máximo ' + M.MAX_TRI + ' triângulos por célula (' + maxTri + ')');
  ok(fora === 0, 'vértices dentro de 0..1');
  ok(minCob > 0.8, 'a triangulação cobre >= 80% da área do contorno original (mínimo ' + minCob.toFixed(2) + ')');
  var tri = M.triangula([[0, 0], [1, 0], [1, 1], [0, 1]]);
  ok(tri.length === 2, 'quadrado = 2 triângulos');
  var L = M.triangula([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]), s = 0; L.forEach(function (q) { s += area(q); });
  ok(L.length === 4 && Math.abs(s - 3) < 1e-9, 'polígono em L (côncavo): 4 triângulos, área 3');
  console.log((total - falhas) + '/' + total + ' ok');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.log(e); process.exit(1); });
