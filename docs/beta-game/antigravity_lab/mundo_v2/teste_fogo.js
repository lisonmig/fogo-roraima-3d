/* teste_fogo.js — regras de fogo na mata (ESTIMADO por literatura, não medido). node mundo/teste_fogo.js
   Planta de mata com copa NUNCA vira "carbonizada sem copa" em Queimando. */
'use strict';
var fs = require('fs'), path = require('path');
var total = 0, falhas = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
var flora = fs.readFileSync(path.join(__dirname, 'gl/progs_flora.js'), 'utf8'), perto = fs.readFileSync(path.join(__dirname, 'gl/progs_perto.js'), 'utf8');
var plantas = fs.readFileSync(path.join(__dirname, 'plantas.js'), 'utf8');
// médio: tipos de mata (dossel) não têm célula queimada (-1) e o sombreador, nesse caso, só seca/rala (semC), nunca zera a copa em Queimando
ok(/variante: true, dossel: true[^}]*\}/.test(plantas) && /cells: \[26, 27, 28, 43, 44, 45, 46, 47, 48, 49\], queim: \[-1, -1, -1, -1, -1, -1, -1, -1, -1, -1\]/.test(plantas), 'médio: mata sem célula queimada');
ok(/else\{semC=1\.;vk=hj\*/.test(flora), 'médio: mata queimada só marca "seca" (vk), e só no Hoje (hj)');
ok(!/vk=1\./.test(flora), 'médio: nenhum caminho põe a copa de mata em silhueta carbonizada');
ok(/ok\*=1\.-step\(\.5,semC\)\*hj\*step\(hs,\.2\)/.test(flora), 'médio: a rarefação da copa (<= 30%) só vale no Hoje');
// perto: copa (células 8..11) escapa do corte por fogo; só o resto some
ok(/bool copa=c>7&&c<12/.test(perto) && /\(fq<\.5\|\|copa\)/.test(perto), 'perto: cartões de copa não somem com o fogo');
ok(/seco=copa\?fq\*hj:0\./.test(perto), 'perto: copa só seca no Hoje');
ok(/charT=ehArv>\.5\?/.test(perto) && /smoothstep\(1\.2,2\.4,hag\)/.test(perto), 'perto: tronco de árvore carboniza só a base (1-2 m)');
ok(/\(ehArv>\.5\|\|fq<\.5\)/.test(perto), 'perto: só o sub-bosque (caules) some');
ok(/step\(hs,\.2\)/.test(perto), 'perto: no máximo ~20% das árvores morrem (tronco todo preto)');
console.log((total - falhas) + '/' + total + ' ok');
process.exit(falhas ? 1 : 0);
