/* ui_origem.js — cartão "De onde veio isto?" ao tocar no chão. Só DOM: o conteúdo vem de origem.js (montaOrigem).
   Fecha pelo × (botão de 36 px), pelo Esc, ou por um toque no ar (camadas_gl.js toque sem chão, em mundo.js).
   Cabe na tela: fica perto do toque e nunca sai da janela. Sem nome de dono em nenhum texto. */

var LARGURA_PX = 320, FOLGA_PX = 8, DESLOC_PX = 14;
var COR_SELO = { MEDIDO: '#3BB273', ESTIMADO: '#F2A93B', ILUSTRACAO: '#9B6BDF' };

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* cor pelo conteúdo do selo (rótulos mistos como 'MEDIDO ou ESTIMADO' ganham o âmbar: o pior caso) */
function selo(nome) {
  var cor = nome.indexOf('ESTIMADO') >= 0 ? COR_SELO.ESTIMADO : nome.indexOf('ILUSTRA') >= 0 ? COR_SELO.ILUSTRACAO : nome.indexOf('MEDIDO') >= 0 ? COR_SELO.MEDIDO : '#ccc';
  var tinta = cor === COR_SELO.ESTIMADO || cor === '#ccc' ? '#111' : '#fff';
  return '<span class="origem-selo" style="background:' + cor + ';color:' + tinta + '">' + esc(nome) + '</span>';
}

/* passivo tocado (origem.js blocoPassivo): fica no topo, antes das fontes */
function blocoPassivoHtml(p) {
  return '<div class="origem-pas"><div><b>' + esc(p.titulo) + '</b> ' + selo(p.selo) + '</div>' +
    '<div class="origem-fonte">' + esc(p.car) + '</div><div class="origem-calc">' + esc(p.calc) + '</div>' +
    '<div class="origem-inc">' + esc(p.nota) + ' · ' + esc(p.aviso) + '</div></div>';
}

/* estado da análise do CAR: verde analisado, azul em análise, vermelho não analisado, cinza cancelado/sem informação */
var COR_ANALISE = { analisado: ['#3BB273', '#fff'], em_analise: ['#4A90D9', '#fff'], aguardando: ['#D9534F', '#fff'], cancelado: ['#888', '#fff'], sem_info: ['#ccc', '#111'] };
function blocoCarsHtml(b) {
  if (!b) return '';
  return '<div class="origem-cars"><div><b>' + esc(b.titulo) + '</b> ' + selo(b.selo) + '</div>' +
    '<ol class="origem-cars-lista">' + b.itens.map(function (it) {
      var c = COR_ANALISE[it.analise] || COR_ANALISE.sem_info;
      return '<li><span class="origem-selo" style="background:' + c[0] + ';color:' + c[1] + '">' + esc(it.rotulo) + '</span> ' +
        '<span class="origem-cod">' + esc(it.cod) + '</span><div class="origem-inc">' + esc(it.texto) + '</div></li>';
    }).join('') + '</ol><div class="origem-inc">' + esc(b.nota) + '</div></div>';
}

function corpoDe(o) {
  var txt = '<div class="origem-cab"><b>' + esc(o.titulo) + '</b> ' + selo(o.selo) +
    '<button type="button" class="origem-x" aria-label="Fechar">×</button></div>' +
    '<div class="origem-coord">' + esc(o.coord) + '</div>' + blocoCarsHtml(o.cars) + (o.passivos || []).map(blocoPassivoHtml).join('') + '<ul class="origem-lista">';
  o.linhas.forEach(function (l) {
    txt += '<li><div>' + '<b>' + esc(l.nome) + '</b> ' + selo(l.selo) + '</div>' +
      '<div class="origem-fonte">' + esc(l.fonte) + ' · ' + esc(l.data) + '</div>' +
      '<div class="origem-lic">' + esc(l.licenca) + '</div>' +
      '<div class="origem-inc">' + esc(l.incerteza) + '</div>' +
      (l.detalhe ? '<div class="origem-det">' + esc(l.detalhe) + '</div>' : '') + '</li>';
  });
  return txt + '</ul>';
}

/* opc.aoFechar: chamado quando o cartão fecha (× , Esc, toque no ar, ou novo toque sem chão): o destaque some junto */
/* controles fixos da tela que o cartão não deve cobrir (setas e correr, joystick); só os visíveis */
var CONTROLES = ['#botoes', '#joy'];
function controlesOcupados() {
  var r = [];
  CONTROLES.forEach(function (sel) {
    var e = document.querySelector(sel), b = e ? e.getBoundingClientRect() : null;
    if (b && b.width > 0 && b.height > 0) r.push(b);
  });
  return r;
}
function cruza(c, w, h, r) { return c.x < r.right && c.x + w > r.left && c.y < r.bottom && c.y + h > r.top; }

export function criaCardOrigem(opc) {
  var el = document.createElement('div'), aoFechar = (opc && opc.aoFechar) || function () {};
  el.id = 'origem'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'De onde veio isto'); el.hidden = true;
  document.body.appendChild(el);

  function fecha() { var estava = !el.hidden; el.hidden = true; el.innerHTML = ''; if (estava) aoFechar(); }
  /* põe o cartão ao lado do toque, sem sair da janela; se cobrir os controles (setas, correr, joystick), tenta outro lugar */
  function posiciona(px, py) {
    var W = window.innerWidth, H = window.innerHeight, w = Math.min(LARGURA_PX, W - 2 * FOLGA_PX), h = el.offsetHeight;
    function encaixa(x, y) { return { x: Math.min(Math.max(FOLGA_PX, x), W - w - FOLGA_PX), y: Math.min(Math.max(FOLGA_PX, y), H - h - FOLGA_PX) }; }
    var tentativas = [
      [px + DESLOC_PX, py + DESLOC_PX], [px - w - DESLOC_PX, py + DESLOC_PX], [px + DESLOC_PX, py - h - DESLOC_PX],
      [px - w - DESLOC_PX, py - h - DESLOC_PX], [FOLGA_PX, FOLGA_PX], [W - w - FOLGA_PX, FOLGA_PX]
    ].map(function (c) { return encaixa(c[0], c[1]); });
    var ocupados = controlesOcupados();
    var livre = tentativas.filter(function (c) { return !ocupados.some(function (r) { return cruza(c, w, h, r); }); });
    var pos = livre.length ? livre[0] : tentativas[0];
    el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px';
  }
  function mostra(px, py, o) {
    if (!o) { fecha(); return; }
    el.innerHTML = corpoDe(o);
    el.style.width = Math.min(LARGURA_PX, window.innerWidth - 2 * FOLGA_PX) + 'px';
    el.style.maxHeight = Math.round(window.innerHeight * 0.45) + 'px'; // no máximo 45% da altura: em retrato o mundo continua visível
    el.hidden = false;
    posiciona(px, py);
    el.querySelector('.origem-x').addEventListener('click', fecha);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fecha(); });
  return { mostra: mostra, fecha: fecha, aberto: function () { return !el.hidden; } };
}
