/* entrada.js — parâmetros da URL do mundo e a regra de "voltar" (UMD, testável em Node).
   voltarSeguro: igual à de teste/rota.js — só /teste/voo.html e /teste/mapa.html. */
(function (raiz) {
  'use strict';
  var VOLTAR = /^\/teste\/(voo|mapa)\.html([?#][^\x00-\x20\x7f\\<>"'`]*)?$/;
  function voltarSeguro(url) {
    if (typeof url !== 'string' || !VOLTAR.test(url)) return null;
    if (url.indexOf('//') >= 0 || url.indexOf('..') >= 0) return null;
    return url;
  }
  function num(v, pad, a, b) { var n = parseFloat(v); return isFinite(n) ? Math.max(a, Math.min(b, n)) : pad; }
  /* search: "?id=996608&voltar=%2Fteste%2Fvoo.html..." */
  function lerEntrada(search) {
    var p = new URLSearchParams(search || ''), id = p.get('id'), ok = /^\d{1,10}$/.test(id || '');
    return {
      id: ok ? id : '996608', idValido: ok,
      sintetico: p.get('sintetico') === '1', medir: p.get('medir') === '1', bancada: p.get('medir') === '2',
      duracao: num(p.get('dur'), 60, 8, 600), voltas: Math.round(num(p.get('voltas'), 1, 1, 6)),
      voltar: voltarSeguro(p.get('voltar')),
      nivel: p.get('nivel') ? Math.round(num(p.get('nivel'), 3, 1, 3)) : 0,
      rever: ['antes', 'queimando', 'hoje'].indexOf(p.get('rever')) >= 0 ? p.get('rever') : null, fase: num(p.get('fase'), 0.5, 0, 1),
      auto: p.get('auto') !== '0', webgpu: p.get('webgpu') === '1',
      pose: p.get('x') !== null || p.get('alt') !== null
        ? { x: num(p.get('x'), 0, -2400, 2400), z: num(p.get('z'), 0, -2400, 2400), alt: num(p.get('alt'), 3000, 1, 3400), yaw: num(p.get('yaw'), 0, -7, 7), pitch: num(p.get('pitch'), -0.5, -1.5, 1.2) }
        : null
    };
  }
  var API = { voltarSeguro: voltarSeguro, lerEntrada: lerEntrada, VOLTAR: VOLTAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.MundoEntrada = API;
})(typeof window !== 'undefined' ? window : null);
