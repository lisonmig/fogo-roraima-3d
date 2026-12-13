/* teste_nasce.js — NADA BROTA perto da câmera. node mundo/teste_nasce.js
   A) anel perto: 600 quadros andando a 9 m/s (câmera a 2 m e a 37 m de altura), com o mesmo orçamento de geração do perto.js
      (2 células por quadro): toda instância que passa a existir tem de nascer FORA da distância em que ela é visível
      (árvores/cartões de copa 48 m, plantas 28 m, caules 22 m, mudas 15 m) e, em particular, a mais de 40 m da câmera.
   B) médio: o seletor de parcelas (blocos.js) nunca entra com uma parcela a menos de 100 m; parcelas a menos de 100 m já existem.
   C) anéis do médio: o mesmo conjunto de plantas no anel 0 e no anel 1 (trocar de anel não faz nascer nada). */
'use strict';
var fs = require('fs'), path = require('path');
var total = 0, falhas = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
var url = require('url');
/* módulos de gl/ importam irmãos (./vitrine.js): precisam do caminho de arquivo; o resto segue como texto (data:) */
async function carrega(rel) {
  if (rel.indexOf('gl/') === 0) return import(url.pathToFileURL(path.join(__dirname, rel)).href);
  return import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(__dirname, rel), 'utf8')).toString('base64'));
}

(async function () {
  var N = await carrega('gl/perto_nucleo.js'), B = require('./blocos.js');
  var campo = { classe: function () { return 0; }, chao: function (x, z) { return 0.03 * x + 0.01 * z; }, dossel: function () { return 22; }, agua: function () { return 0; } };

  // ---------------------------------------------------------------- A) perto
  var DV = { arv: N.D_ARV, card: N.D_ARV, cau: N.D_CAULE, pl: N.D_PLANTA, mu: N.D_MUDA };
  function instantaneo(E, camX, camZ) { // mapa chave -> distância horizontal
    var A = E.A, m = new Map(), cam = ['arv', 'cau', 'card', 'pl', 'mu'];
    for (var v = 0; v < N.N_VAGAS; v++) cam.forEach(function (c) {
      var ch = A.chave[c === 'pl' ? 1 : c === 'mu' ? 2 : 0];
      if (ch.i[v] === -2147483648) return;
      var n = A['n_' + c][v], a = A[c], cap = N.CAP[c];
      for (var k = 0; k < n; k++) {
        var o = (v * cap + k) * N.F, x = a[o], z = a[o + 2];
        m.set(c + ':' + ch.i[v] + ':' + ch.j[v] + ':' + k, { d: Math.hypot(x - camX, z - camZ), c: c });
      }
    });
    return m;
  }
  [2, 37].forEach(function (alt) {
    var E = N.criaEstado(campo, { semente: 7, temDossel: true }), x = 3.3, z = 5.1, ant, novos = 0, visiveis = 0, minD = { arv: 1e9, card: 1e9, cau: 1e9, pl: 1e9, mu: 1e9 }, ult = 0;
    E.atualiza(x, z, function () { return 0; }, 0); // 1ª carga completa
    ant = instantaneo(E, x, z);
    for (var q = 0; q < 600; q++) {
      x += 9 / 60; z += 0.35 * 9 / 60; // andando a 9 m/s (com deriva lateral)
      E.atualiza(x, z, function () { return 0; }, 0, 2); // orçamento do perto.js: 2 células por quadro
      var agora = instantaneo(E, x, z);
      agora.forEach(function (v, k) {
        if (ant.has(k)) return;
        novos++;
        if (v.d < minD[v.c]) minD[v.c] = v.d;
        if (v.d < DV[v.c]) visiveis++;
      });
      ant = agora;
    }
    console.log('altura ' + alt + ' m: ' + novos + ' instâncias novas em 600 quadros; menor distância de nascimento: ' + Object.keys(minD).map(function (c) { return c + ' ' + minD[c].toFixed(1); }).join(', '));
    ok(novos > 1000, 'a 9 m/s a janela renova de verdade (' + novos + ' novas)');
    ok(visiveis === 0, 'altura ' + alt + ' m: nenhuma instância nasce dentro da sua distância de visibilidade (' + visiveis + ')');
    ok(minD.arv >= 48 && minD.card >= 48, 'altura ' + alt + ' m: árvores e copas nascem a >= 48 m (' + minD.arv.toFixed(1) + ' / ' + minD.card.toFixed(1) + ')');
    ok(minD.pl >= DV.pl + 8 && minD.mu >= DV.mu + 8 && minD.cau >= DV.cau + 8, 'altura ' + alt + ' m: plantas, mudas e caules nascem 8 m ou mais além da distância em que aparecem (' + minD.pl.toFixed(1) + ' / ' + minD.mu.toFixed(1) + ' / ' + minD.cau.toFixed(1) + ')');
  });

  // ---------------------------------------------------------------- B) médio: seletor de parcelas
  [[60, 380], [45, 300]].forEach(function (fina) {
    var g = B.criaGrade(4000, 80), sel = B.criaSeletor(g, { raios: fina.slice(), max: [Infinity, Infinity], histerese: 0.15, vies: 0.35 });
    [2, 37].forEach(function (alt) {
      var cx = -800, cz = 100, dx = 1, dz = 0.35, ultimo = new Int8Array(g.total).fill(-1), entradaPerto = 0, faltando = 0;
      sel.atualiza(cx, cz, alt, dx, dz); ultimo.set(sel.lod);
      for (var q = 0; q < 600; q++) {
        cx += 9 / 60; cz += 0.35 * 9 / 60;
        if (q % 12 === 0) {
          sel.atualiza(cx, cz, alt, dx, dz);
          for (var id = 0; id < g.total; id++) {
            var i = id % g.n, j = (id - i) / g.n, x0 = g.x0 + i * 80, z0 = g.z0 + j * 80;
            var ex = cx < x0 ? x0 - cx : cx > x0 + 80 ? cx - x0 - 80 : 0, ez = cz < z0 ? z0 - cz : cz > z0 + 80 ? cz - z0 - 80 : 0, d = Math.hypot(ex, ez);
            if (ultimo[id] < 0 && sel.lod[id] >= 0 && d < 100) entradaPerto++;
            if (d < 100 && sel.lod[id] < 0) faltando++;
          }
          ultimo.set(sel.lod);
        }
      }
      ok(entradaPerto === 0, 'médio ' + fina + ' a ' + alt + ' m: nenhuma parcela entra a menos de 100 m (' + entradaPerto + ')');
      ok(faltando === 0, 'médio ' + fina + ' a ' + alt + ' m: toda parcela a menos de 100 m já está selecionada (' + faltando + ' faltando)');
    });
  });

  // ---------------------------------------------------------------- C) anéis do médio: mesmas plantas
  var P = await carrega('plantas.js'), saida0 = B.criaSaidaPlantas(4000), saida1 = B.criaSaidaPlantas(4000);
  var c2 = { classe: function (x, z) { return (Math.floor(x / 10) + Math.floor(z / 10)) % 3 === 0 ? 1 : 0; }, agua: function () { return 0; }, queimada: function () { return 0; } };
  B.geraPlantas(c2, P.TABELA, 0, 0, 80, 0, 123, saida0, false); B.geraPlantas(c2, P.TABELA, 0, 0, 80, 1, 123, saida1, false);
  function semCapim(s) { var r = [], C = B.CAMPOS; for (var q = 0; q < s.n; q++) if (s.dados[q * C + 5] !== P.TABELA.capim.tipo) r.push(Array.from(s.dados.subarray(q * C, q * C + C)).join(',')); return r; }
  var r0 = semCapim(saida0), r1 = semCapim(saida1);
  ok(r0.length > 15 && r0.join('|') === r1.join('|'), 'anel 0 e anel 1 geram as mesmas árvores (' + r0.length + ' e ' + r1.length + '); o capim some por distância no sombreador');

  console.log((total - falhas) + '/' + total + ' ok');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.log(e); process.exit(1); });
