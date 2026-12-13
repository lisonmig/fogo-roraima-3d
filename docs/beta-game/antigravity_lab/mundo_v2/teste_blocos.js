/* Testes de blocos.js — node mundo/teste_blocos.js */
'use strict';
var B = require('./blocos.js');
var falhas = 0, total = 0;
function ok(c, msg) { total++; if (!c) { falhas++; console.log('FALHOU: ' + msg); } }

// ---- sorteio determinístico
ok(B.sorteio.hash3(3, 4, 5) === B.sorteio.hash3(3, 4, 5), 'hash estável');
ok(B.sorteio.hash3(3, 4, 5) !== B.sorteio.hash3(4, 3, 5), 'hash depende da ordem i,j');
ok(B.sorteio.semente('996608') === B.sorteio.semente('996608'), 'semente de texto');

// ---- grade e seletor
var g = B.criaGrade(4000, 250);
ok(g.n === 16 && g.total === 256, 'grade 16x16');
ok(g.idDe(-1999, -1999) === 0 && g.idDe(1999, 1999) === 255 && g.idDe(2001, 0) === -1, 'idDe');
var sel = B.criaSeletor(g, { raios: [350, 800, 1800, 6000], max: [12, 40, Infinity, Infinity] });
sel.atualiza(0, 0, 2, 0, -1);
var cont = [0, 0, 0, 0], q;
for (q = 0; q < sel.nOrdem; q++) cont[sel.lod[sel.ordem[q]]]++;
ok(cont[0] > 0 && cont[0] <= 12 && cont[1] <= 40, 'orçamento por nível respeitado ' + cont);
ok(sel.chave[sel.ordem[0]] <= sel.chave[sel.ordem[sel.nOrdem - 1]], 'ordem por prioridade');
sel.atualiza(0, 0, 3000, 0, -1);
var todos = 0; for (q = 0; q < g.total; q++) if (sel.lod[q] >= 0) todos++;
ok(todos === 256, 'do alto os 256 blocos são queridos (' + todos + ')');
ok(sel.lod[g.idDe(0, 0)] >= 2, 'do alto tudo em nível grosso');

// histerese: na borda de um anel o nível não pisca
var s2 = B.criaSeletor(g, { raios: [500, 6000], histerese: 0.15, vies: 0 });
var id = g.idDe(1000, 0); // centro do bloco ~1000+ m? anda a câmera em volta do anel
var trocas = 0, ant = -9, x;
for (x = -600; x <= -400; x += 2) { s2.atualiza(x, 0, 0, 1, 0); var l = s2.lod[g.idDe(0, 0)]; if (ant !== -9 && l !== ant) trocas++; ant = l; }
for (x = -400; x >= -600; x -= 2) { s2.atualiza(x, 0, 0, 1, 0); var l2 = s2.lod[g.idDe(0, 0)]; if (l2 !== ant) trocas++; ant = l2; }
ok(trocas <= 2, 'histerese: ida e volta troca no máximo 2 vezes (' + trocas + ')');

// ---- gestor + fila: prioridade e cancelamento
var t = 0, fila = B.criaFila(256, function () { return t; });
var log = [];
function tarefa(nome, passos) { var p = passos; return { passo: function () { t += 1; p--; if (p <= 0) { log.push(nome); return true; } return false; } }; }
fila.adiciona(1, 5, tarefa('lento', 1));
fila.adiciona(2, 1, tarefa('urgente', 1));
fila.adiciona(3, 3, tarefa('cancelada', 1));
fila.cancela(3);
fila.executa(100);
ok(log.join() === 'urgente,lento', 'fila respeita prioridade e cancelamento: ' + log);
ok(fila.pendentes() === 0, 'fila vazia');
fila.adiciona(7, 1, tarefa('fatiado', 10));
var p1 = fila.executa(3); // orçamento de 3 "ms" simulados
ok(p1 >= 1 && p1 <= 4 && fila.pendentes() === 1, 'fatia limita o trabalho por chamada (' + p1 + ')');
fila.adiciona(7, 1, tarefa('trocada', 1)); fila.executa(100);
ok(log[log.length - 1] === 'trocada' && fila.pendentes() === 0, 'substituir tarefa descarta a antiga');

var pedidos = [], cancel = [], livres = [];
var s3 = B.criaSeletor(g, { raios: [300, 6000], vies: 0 });
var ges = B.criaGestor(g, s3, {
  pedir: function (i, l) { pedidos.push(i + ':' + l); }, cancelar: function (i) { cancel.push(i); }, liberar: function (i) { livres.push(i); }
});
s3.atualiza(0, 0, 0, 0, -1); ges.sincroniza();
ok(pedidos.length === 256, 'gestor pede todos os blocos querido');
var n0 = pedidos.length; ges.sincroniza();
ok(pedidos.length === n0, 'não pede duas vezes');
ges.pronto(g.idDe(10, 10), s3.lod[g.idDe(10, 10)]);
s3.atualiza(1900, 1900, 0, 0, -1); ges.sincroniza();
ok(ges.atual[g.idDe(10, 10)] === 0 && ges.pedido[g.idDe(10, 10)] === 1, 'bloco pronto no nível antigo é mantido enquanto o novo nível é pedido');
var s4 = B.criaSeletor(g, { raios: [400], vies: 0 }), lib2 = [];
var g4 = B.criaGestor(g, s4, { pedir: function () {}, cancelar: function () {}, liberar: function (i) { lib2.push(i); } });
s4.atualiza(0, 0, 0, 0, -1); g4.sincroniza(); var alvo = g.idDe(0, 0); g4.pronto(alvo, 0);
s4.atualiza(-1900, -1900, 0, 0, -1); g4.sincroniza();
ok(lib2.indexOf(alvo) >= 0 && g4.atual[alvo] === -1, 'bloco distante é liberado');

// ---- plantas: sem costura e independente da ordem
var campo = {
  classe: function (x, z) { return x < 0 ? 0 : 1; },
  agua: function (x, z) { return (x > 100 && x < 130) ? 1 : 0; },
  queimada: function (x, z) { return z > 0 ? 1 : 0; }
};
var tabela = {
  classes: [[{ tipo: 0, prob: 0.9, esc: [0.8, 1.3] }], [{ tipo: 1, prob: 0.1, esc: [0.7, 1] }]],
  capim: { tipo: 2, classes: [0, 0.8], ate: 0 }, fina: { 2: true },
  aneis: [{ mantem: 1, escala: 1, tipoMap: { 0: 0, 1: 1 } }, { mantem: 0.4, escala: 1.5, tipoMap: { 0: 3, 1: 4 } }]
};
function chave(s, i) { var o = i * B.CAMPOS, d = s.dados; return d[o].toFixed(3) + ',' + d[o + 1].toFixed(3); }
function conjunto(x0, z0, tam, anel, modo) {
  var s = B.criaSaidaPlantas(20000); B.geraPlantas(campo, tabela, x0, z0, tam, anel, 99, s, modo);
  var m = {}; for (var i = 0; i < s.n; i++) m[chave(s, i)] = s.dados[i * B.CAMPOS + 5]; return m;
}
var grande = conjunto(-80, -80, 160, 0, false);
var partes = {};
[[-80, -80], [0, -80], [-80, 0], [0, 0]].forEach(function (p) { var c = conjunto(p[0], p[1], 80, 0, false); for (var k in c) partes[k] = c[k]; });
var kg = Object.keys(grande), kp = Object.keys(partes);
ok(kg.length > 100 && kg.length === kp.length && kg.every(function (k) { return partes[k] === grande[k]; }), 'sem costura: 1 parcela grande == 4 parcelas pequenas (' + kg.length + ')');
var ordem1 = Object.keys(conjunto(0, 0, 80, 0, false)).join('|'), ordem2 = Object.keys(conjunto(0, 0, 80, 0, false)).join('|');
ok(ordem1 === ordem2, 'repetível');
var perto = conjunto(-160, -160, 80, 0, false), longe = conjunto(-160, -160, 80, 1, false);
var kl = Object.keys(longe), subconjunto = kl.every(function (k) { return perto[k] !== undefined; });
ok(Object.keys(perto).length > kl.length && kl.length > 0, 'densidade por anel: perto ' + Object.keys(perto).length + ' > longe ' + kl.length);
ok(subconjunto, 'quem aparece no anel longe tem a mesma posição no anel perto (subconjunto aninhado)');
var emAgua = Object.keys(conjunto(100, -80, 20, 0, false)).length;
ok(emAgua === 0, 'poda por água');
var s5 = B.criaSaidaPlantas(5000); B.geraPlantas(campo, tabela, 0, 0, 80, 0, 99, s5, false); var cap1 = 0, i5;
for (i5 = 0; i5 < s5.n; i5++) if (s5.dados[i5 * B.CAMPOS + 5] === 2) cap1++;
B.geraPlantas(campo, tabela, 0, 0, 80, 0, 99, s5, true); var cap2 = 0;
for (i5 = 0; i5 < s5.n; i5++) if (s5.dados[i5 * B.CAMPOS + 5] === 2) cap2++;
ok(cap1 > 50 && cap2 === 0, 'poda por queimada tira o capim no modo "hoje" (' + cap1 + ' -> ' + cap2 + ')');
var peq = B.criaSaidaPlantas(3); var nn = B.geraPlantas(campo, tabela, -80, -80, 160, 0, 99, peq, false);
ok(nn === 3, 'respeita a capacidade do buffer');

// ---- alocador
var al = B.criaAlocador(64, 16), a1 = al.pega(), a2 = al.pega();
ok(a1 === 0 && a2 === 1 && al.usados() === 2 && al.alto() === 2, 'alocador entrega pedaços baixos primeiro');
al.devolve(a1); ok(al.pega() === 0, 'reaproveita pedaço devolvido');
al.pega(); al.pega(); ok(al.pega() === -1, 'esgota sem estourar');

// ---- entrada: regra de "voltar" igual à de teste/rota.js
var E = require('./entrada.js');
ok(E.voltarSeguro('/teste/voo.html?lat=2&lon=-60') === '/teste/voo.html?lat=2&lon=-60', 'voltar aceita voo.html com consulta');
ok(E.voltarSeguro('/teste/mapa.html') === '/teste/mapa.html', 'voltar aceita mapa.html');
ok(E.voltarSeguro('//evil.com') === null && E.voltarSeguro('https://evil.com/x') === null && E.voltarSeguro('/teste/voo.html/../../x') === null && E.voltarSeguro('/index.html') === null && E.voltarSeguro('javascript:alert(1)') === null, 'voltar recusa o resto');
var en = E.lerEntrada('?id=996608&voltar=%2Fteste%2Fvoo.html%3Fa%3D1&medir=1');
ok(en.id === '996608' && en.voltar === '/teste/voo.html?a=1' && en.medir && en.duracao === 60 && en.voltas === 1, 'lerEntrada: padrões (medição 60 s)');
ok(E.lerEntrada('?id=abc').id === '996608' && !E.lerEntrada('?id=abc').idValido, 'id inválido cai no padrão');

console.log(falhas ? falhas + ' de ' + total + ' falharam' : 'ok: ' + total + ' verificações');
process.exit(falhas ? 1 : 0);
