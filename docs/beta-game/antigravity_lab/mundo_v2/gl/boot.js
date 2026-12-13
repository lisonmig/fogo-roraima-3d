/* gl/boot.js — arranque do mundo 4 km. Garante os globais dos scripts clássicos (entrada, blocos, campo, geo)
   ANTES do módulo do mundo: os módulos leem window.MundoGeo / MundoBlocos / ... na hora de carregar, então um
   script clássico que falhou na rede (ou ainda não executou) deixava o terreno sem geometria (terreno.js: G.SEGS).
   Se um global falta, o script é recarregado (até TENTATIVAS vezes). Só depois importa mundo.js. */
var NECESSARIOS = [['MundoEntrada', 'entrada.js'], ['MundoBlocos', 'blocos.js'], ['MundoCampo', 'campo.js'], ['MundoGeo', 'geo.js']];
var TENTATIVAS = 3;

function carregaScript(src) {
  return new Promise(function (ok, err) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = function () { err(new Error('falhou ao carregar ' + src)); };
    document.head.appendChild(s);
  });
}

async function garanteGlobais() {
  for (var k = 0; k < NECESSARIOS.length; k++) {
    var nome = NECESSARIOS[k][0], src = new URL('../' + NECESSARIOS[k][1], import.meta.url).href;
    for (var t = 0; t < TENTATIVAS && !window[nome]; t++) {
      try { await carregaScript(src); } catch (e) { console.warn(e.message); }
    }
    if (!window[nome]) throw new Error('global ' + nome + ' ausente após ' + TENTATIVAS + ' tentativas');
  }
}

garanteGlobais().then(function () { return import('./mundo.js'); }).catch(function (e) {
  var c = document.getElementById('carga'); if (c) { c.classList.remove('fim'); c.textContent = 'Erro ao iniciar o mundo: ' + (e && e.message || e); }
  console.error(e);
});
