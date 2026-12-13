/* painel_legendas.js — UM painel de legendas para o simulador 3D (gl.html e estado.html).
   Cada camada se registra com registra(id, {titulo, ordem, cor, selos, conteudo}) e atualiza a própria seção
   com atualiza(id) só quando o texto muda. remove(id) tira a seção. abre(id) abre uma seção.
   - Seções recolhíveis; em tela estreita (tablet/celular) só uma aberta por vez.
   - Minimizado vira a pílula "Legendas": a escolha fica guardada no aparelho.
   - A posição vem da maior área livre da tela (rects reais da UI fixa), via painel_legendas_logica.js.
   - Recalcula ao mudar a tela, ao girar e quando a UI vizinha muda de tamanho (ResizeObserver).
   - O painel rola por dentro: nunca passa da área que a tela deixou livre.
   Textos: conteudo(el) monta com DOM (textContent, sem HTML cru) ou recebe uma string HTML já escapada. */
import {
  PREF_CHAVE, OBSTACULOS, SELOS_COR, ORDEM_PADRAO, corSegura, escapa, preferenciaInicial, modoAcordeao,
  calculaLayout, ordenaSecoes, normalizaAbertas, alternaSecao
} from './painel_legendas_logica.js';

export { escapa };

var CSS = [
  '#legendaPainel { position: fixed; z-index: 26; box-sizing: border-box; display: flex; flex-direction: column; min-height: 0;',
  '  background: rgba(20, 19, 18, .93); color: #f3eee6; border: 1px solid rgba(224, 166, 75, .5); border-radius: 9px;',
  '  box-shadow: 0 6px 18px rgba(0, 0, 0, .42); font: 12px/1.45 system-ui, sans-serif; overflow: hidden; }',
  '#legendaPainel[hidden], #legendasBt[hidden], .lp-corpo [hidden] { display: none !important; }',
  '#legendaPainel .lp-cab { display: flex; align-items: center; gap: 6px; flex: none; padding: 5px 6px 5px 10px; border-bottom: 1px solid rgba(255, 255, 255, .14); }',
  '#legendaPainel .lp-tit { flex: 1; font: 700 13px system-ui, sans-serif; color: #ffd98a; }',
  '#legendaPainel .lp-botao { min-height: 30px; min-width: 0; padding: 2px 9px; font: 600 11.5px system-ui, sans-serif; color: #f3eee6; background: rgba(40, 36, 32, .95); border: 1px solid rgba(224, 166, 75, .55); border-radius: 7px; }',
  '#legendaPainel .lp-corpo { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior: contain; }',
  '#legendaPainel .lp-sec { border-bottom: 1px solid rgba(255, 255, 255, .09); }',
  '#legendaPainel .lp-sec:last-child { border-bottom: 0; }',
  '#legendaPainel .lp-sec-cab { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 36px; box-sizing: border-box; padding: 5px 10px; margin: 0; background: transparent; border: 0; border-radius: 0; color: #f3eee6; font: 700 12.5px system-ui, sans-serif; text-align: left; }',
  '#legendaPainel .lp-chip { width: 11px; height: 11px; border-radius: 3px; flex: none; box-shadow: 0 0 0 1px rgba(0, 0, 0, .35); }',
  '#legendaPainel .lp-sec-tit { flex: 1; min-width: 0; }',
  '#legendaPainel .lp-seta { color: #d5cab8; font-size: 11px; }',
  '#legendaPainel .lp-sec-corpo { padding: 0 10px 9px 28px; }',
  '#legendaPainel .lp-selos { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 5px; }',
  '#legendaPainel .lp-selo { font: 700 9.5px system-ui, sans-serif; letter-spacing: .03em; padding: 0 4px; border: 1px solid currentColor; border-radius: 3px; }',
  '#legendaPainel .lp-linha { margin: 3px 0; color: #e8e2d8; font-size: 12px; overflow-wrap: anywhere; }',
  '#legendaPainel .lp-linha .lp-quadro { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; vertical-align: 0; }',
  '#legendaPainel .lp-linha b { color: #ffd98a; }',
  '#legendasBt { position: fixed; z-index: 26; box-sizing: border-box; min-height: 34px; min-width: 0; padding: 0 12px; border-radius: 8px; border: 1px solid #ffd98a; background: rgba(20, 20, 20, .92); color: #ffd98a; font: 600 12px system-ui, sans-serif; }'
].join('\n');

var P = null; // painel único, criado na primeira chamada de registra()

function el(tag, classe, texto) {
  var e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

function idSeguro(id) { return 'lp-' + String(id).replace(/[^a-zA-Z0-9_-]/g, '_'); }

/* linhas de texto (DOM, sem HTML cru). linha: string ou { texto, cor, negrito } */
export function preencheLinhas(corpo, linhas) {
  corpo.textContent = '';
  linhas.forEach(function (l) {
    var item = typeof l === 'string' ? { texto: l } : l;
    var div = el('div', 'lp-linha');
    if (item.cor) { var q = el('span', 'lp-quadro'); q.style.background = corSegura(item.cor); div.appendChild(q); }
    if (item.negrito) { var b = el('b', null, item.texto); div.appendChild(b); }
    else div.appendChild(document.createTextNode(String(item.texto == null ? '' : item.texto)));
    corpo.appendChild(div);
  });
}

function leGuardado() {
  try { return window.localStorage.getItem(PREF_CHAVE); } catch (e) { return null; }
}
function gravaGuardado(valor) {
  try { window.localStorage.setItem(PREF_CHAVE, valor); } catch (e) { /* sem armazenamento: vale só nesta visita */ }
}

function garante() {
  if (P) return P;
  var st = el('style'); st.id = 'legendaPainelCss'; st.textContent = CSS; document.head.appendChild(st);
  var raiz = el('section'); raiz.id = 'legendaPainel'; raiz.setAttribute('aria-label', 'Legendas do mapa'); raiz.hidden = true;
  var cab = el('div', 'lp-cab'); cab.appendChild(el('span', 'lp-tit', 'Legendas'));
  var corpo = el('div', 'lp-corpo'); corpo.id = 'legendaCorpo';
  var minBt = el('button', 'lp-botao', 'Minimizar'); minBt.type = 'button'; minBt.setAttribute('aria-controls', 'legendaCorpo');
  cab.appendChild(minBt); raiz.appendChild(cab); raiz.appendChild(corpo);
  var pilula = el('button', null, 'Legendas ▸'); pilula.type = 'button'; pilula.id = 'legendasBt'; pilula.setAttribute('aria-expanded', 'false');
  document.body.appendChild(raiz); document.body.appendChild(pilula);
  P = {
    raiz: raiz, corpo: corpo, minBt: minBt, pilula: pilula,
    secoes: new Map(), seq: 0, abertas: [], acordeao: modoAcordeao(window.innerWidth),
    minimizado: preferenciaInicial(leGuardado(), window.innerWidth), efetivo: false,
    vigiados: [], ro: null, agendado: false, mexeu: false
  };
  minBt.addEventListener('click', function () { defineMinimizado(true); });
  pilula.addEventListener('click', function () { defineMinimizado(false); });
  window.addEventListener('resize', agenda);
  window.addEventListener('orientationchange', agenda);
  if (typeof ResizeObserver === 'function') P.ro = new ResizeObserver(agenda);
  return P;
}

function agenda() {
  if (!P || P.agendado) return;
  P.agendado = true;
  requestAnimationFrame(function () { P.agendado = false; recalcula(); });
}

function defineMinimizado(v) {
  P.minimizado = !!v;
  gravaGuardado(P.minimizado ? '1' : '0');
  recalcula();
}

function criaSecao(id, seq) {
  var sec = el('div', 'lp-sec');
  var cab = el('button', 'lp-sec-cab'); cab.type = 'button';
  var chip = el('span', 'lp-chip'), tit = el('span', 'lp-sec-tit'), seta = el('span', 'lp-seta', '▸');
  cab.appendChild(chip); cab.appendChild(tit); cab.appendChild(seta);
  var corpo = el('div', 'lp-sec-corpo'); corpo.id = idSeguro(id) + '-corpo';
  var selos = el('div', 'lp-selos'); var conteudo = el('div', 'lp-sec-conteudo');
  corpo.appendChild(selos); corpo.appendChild(conteudo);
  cab.id = idSeguro(id) + '-cab'; cab.setAttribute('aria-controls', corpo.id);
  cab.addEventListener('click', function () {
    P.mexeu = true;
    P.abertas = alternaSecao(P.abertas, id, P.acordeao);
    aplicaAbertas();
    recalcula();
  });
  sec.appendChild(cab); sec.appendChild(corpo);
  return { id: id, seq: seq, el: sec, cab: cab, chip: chip, tit: tit, seta: seta, corpo: corpo, selosEl: selos, conteudoEl: conteudo, titulo: id, ordem: ORDEM_PADRAO, cor: '#9a9a9a', selos: [], conteudo: null };
}

function atualizaCabecalho(s) {
  s.tit.textContent = s.titulo;
  s.chip.style.background = s.cor;
  s.selosEl.textContent = '';
  s.selos.forEach(function (nome) {
    var b = el('span', 'lp-selo', nome);
    b.style.color = SELOS_COR[nome] || '#d5cab8';
    s.selosEl.appendChild(b);
  });
  s.selosEl.hidden = !s.selos.length;
}

function renderSecao(s) {
  s.conteudoEl.textContent = '';
  if (typeof s.conteudo === 'function') s.conteudo(s.conteudoEl);
  else if (s.conteudo != null) s.conteudoEl.innerHTML = String(s.conteudo);
}

function idsOrdenados() {
  return ordenaSecoes(Array.from(P.secoes.values())).map(function (s) { return s.id; });
}

/* reordena o DOM das seções (appendChild move o nó: fica na ordem da lista) */
function reordena() {
  ordenaSecoes(Array.from(P.secoes.values())).forEach(function (s) { P.corpo.appendChild(s.el); });
}

function aplicaAbertas() {
  P.secoes.forEach(function (s) {
    var aberta = P.abertas.indexOf(s.id) >= 0;
    s.corpo.hidden = !aberta;
    s.cab.setAttribute('aria-expanded', aberta ? 'true' : 'false');
    s.seta.textContent = aberta ? '▾' : '▸';
  });
}

/* obstáculos visíveis (rects reais) e observa o tamanho deles, para recalcular quando mudarem */
function leObstaculos() {
  var obs = [];
  OBSTACULOS.forEach(function (seletor) {
    var e = document.querySelector(seletor);
    if (!e) return;
    if (P.ro && P.vigiados.indexOf(e) < 0) { P.ro.observe(e); P.vigiados.push(e); }
    var r = e.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) obs.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  });
  return obs;
}

function aplicaRect(e, r, maxAltura) {
  e.style.left = r.x + 'px'; e.style.top = r.y + 'px'; e.style.width = r.w + 'px';
  if (maxAltura != null) e.style.maxHeight = maxAltura + 'px';
}

/* recalcula posição, modo e visibilidade. Sem seções, nada aparece */
function recalcula() {
  if (!P) return;
  var vw = window.innerWidth, vh = window.innerHeight;
  var acordeao = modoAcordeao(vw);
  var ids = idsOrdenados();
  if (acordeao !== P.acordeao) { P.acordeao = acordeao; P.abertas = normalizaAbertas(P.abertas, ids, acordeao); }
  var lay = calculaLayout(vw, vh, leObstaculos(), { minimizado: P.minimizado });
  P.efetivo = lay.modo === 'pilula';
  var temSecoes = ids.length > 0;
  P.raiz.hidden = !temSecoes || P.efetivo;
  P.pilula.hidden = !temSecoes || !P.efetivo;
  P.pilula.setAttribute('aria-expanded', P.efetivo ? 'false' : 'true');
  P.pilula.title = lay.painel ? '' : 'Sem espaço livre para abrir as legendas neste tamanho de tela';
  if (!temSecoes) return;
  if (P.efetivo) {
    aplicaRect(P.pilula, lay.rect, null);
    P.pilula.style.height = lay.rect.h + 'px';
  } else {
    aplicaRect(P.raiz, lay.rect, lay.rect.h);
  }
  P.minBt.setAttribute('aria-expanded', 'true');
}

/* API pública ------------------------------------------------------------------------------ */

export function registra(id, opc) {
  var p = garante();
  var o = opc || {};
  var s = p.secoes.get(id);
  if (!s) { s = criaSecao(id, p.seq++); p.secoes.set(id, s); }
  s.titulo = String(o.titulo || id);
  s.ordem = Number.isFinite(o.ordem) ? o.ordem : ORDEM_PADRAO;
  s.cor = corSegura(o.cor);
  s.selos = (o.selos || []).slice();
  s.conteudo = o.conteudo;
  atualizaCabecalho(s);
  renderSecao(s);
  reordena();
  // antes de qualquer toque da pessoa, abre a primeira seção na ordem de exibição (não na ordem de registro)
  p.abertas = p.mexeu ? normalizaAbertas(p.abertas, idsOrdenados(), p.acordeao) : [idsOrdenados()[0]];
  aplicaAbertas();
  recalcula();
  return s.id;
}

/* a seção muda de conteúdo: só o corpo dela é refeito (quem chama só chama quando o texto mudou) */
export function atualiza(id) {
  if (!P) return;
  var s = P.secoes.get(id);
  if (!s) return;
  renderSecao(s);
  recalcula();
}

export function remove(id) {
  if (!P) return;
  var s = P.secoes.get(id);
  if (!s) return;
  s.el.remove();
  P.secoes.delete(id);
  P.abertas = normalizaAbertas(P.abertas.filter(function (x) { return x !== id; }), idsOrdenados(), P.acordeao);
  aplicaAbertas();
  recalcula();
}

/* abre uma seção (e o painel, se estiver minimizado). Usado pelo botão "Marcadores" */
export function abre(id) {
  if (!P || !P.secoes.has(id)) return;
  P.minimizado = false; P.mexeu = true;
  gravaGuardado('0');
  P.abertas = P.acordeao ? [id] : (P.abertas.indexOf(id) >= 0 ? P.abertas : P.abertas.concat([id]));
  aplicaAbertas();
  recalcula();
}

export function minimizado() { return !!(P && P.efetivo); }

export var PainelLegendas = { registra: registra, atualiza: atualiza, remove: remove, abre: abre, minimizado: minimizado, preencheLinhas: preencheLinhas };
if (typeof window !== 'undefined') window.PainelLegendas = PainelLegendas;
