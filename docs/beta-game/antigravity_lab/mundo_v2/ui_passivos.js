/* ui_passivos.js — seção "Passivos (indício)" no painel unificado de legendas (PainelLegendas, da sessão de legendas).
   Só registra a seção e desenha DENTRO do elemento que o painel entrega: nenhuma caixa fixa própria.
   Sem window.PainelLegendas, tenta de novo no 'load' e no evento 'painellegendas'; se ainda faltar, avisa no console.
   Texto só com textContent (nada de HTML vindo dos dados). Números e regras: passivos.js. */

var ID_SECAO = 'passivos', LIMITE_LINHAS = 60, FILTROS_TIPO = [['todos', 'Todos'], ['APP', 'APP'], ['RL', 'Reserva legal']];
var EVENTO_PAINEL = 'painellegendas';

function el(tag, classe, texto) {
  var e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

/* desenha a seção em `raiz` a partir do estado atual de camadas (textoPainel) */
function desenha(camadas, raiz) {
  var t = camadas.textoPainel();
  raiz.textContent = '';
  var barra = el('div', 'pas-filtros');
  FILTROS_TIPO.forEach(function (f) {
    var b = el('button', 'pas-btn', f[1]);
    b.type = 'button'; b.setAttribute('aria-pressed', String(t.filtro === f[0]));
    b.addEventListener('click', function () { camadas.filtrarTipo(f[0]); });
    barra.appendChild(b);
  });
  var limpa = el('button', 'pas-btn', 'Limpar destaque');
  limpa.type = 'button';
  limpa.addEventListener('click', function () { camadas.destacar(null); });
  barra.appendChild(limpa);
  raiz.appendChild(barra);
  var tot = el('ul', 'pas-totais');
  t.totais.forEach(function (linha) { tot.appendChild(el('li', null, linha)); });
  raiz.appendChild(tot);
  var lista = el('ul', 'pas-lista');
  var marcado = camadas.destacado();
  t.linhas.slice(0, LIMITE_LINHAS).forEach(function (l) {
    var li = el('li', 'pas-item' + (l.id === marcado ? ' pas-marcado' : ''));
    li.appendChild(el('span', 'pas-txt', l.texto));
    var ir = el('button', 'pas-ir', 'ir até');
    ir.type = 'button'; ir.setAttribute('aria-label', 'ir até ' + l.texto);
    ir.addEventListener('click', function () { camadas.irAte(l.id); });
    li.appendChild(ir);
    lista.appendChild(li);
  });
  raiz.appendChild(lista);
  if (t.linhas.length > LIMITE_LINHAS) raiz.appendChild(el('p', 'pas-nota', 'Mostrando ' + LIMITE_LINHAS + ' de ' + t.linhas.length + ' itens (os de mais hectares).'));
  raiz.appendChild(el('p', 'pas-nota', t.aviso));
}

/* registra a seção no painel de legendas; true se conseguiu */
function registra(camadas) {
  var P = typeof window !== 'undefined' && window.PainelLegendas;
  if (!P || !camadas || typeof P.registra !== 'function') return false;
  P.registra(ID_SECAO, {
    titulo: 'Passivos (indício)', ordem: 30, selos: ['ESTIMADO'],
    conteudo: function (raiz) { desenha(camadas, raiz); }
  });
  camadas.aoMudar(function () { if (typeof P.atualiza === 'function') P.atualiza(ID_SECAO); });
  return true;
}

/* tenta agora. Se o painel ainda não existe: duas tentativas extras, uma no 'load' (ou agora, se a página já carregou)
   e uma no evento 'painellegendas'. Se as duas falharem, avisa no console e desiste. */
export function criaSecaoPassivos(camadas) {
  if (registra(camadas)) return true;
  var falhas = 0, ouvintes = [];
  function limpa() { ouvintes.forEach(function (x) { x[0].removeEventListener(x[1], tenta); }); ouvintes = []; }
  function tenta() {
    if (registra(camadas)) { limpa(); return; }
    falhas++;
    if (falhas >= 2) {
      limpa();
      console.warn('ui_passivos: PainelLegendas ausente; a seção Passivos não aparece no painel');
    }
  }
  ouvintes.push([window, EVENTO_PAINEL]);
  window.addEventListener(EVENTO_PAINEL, tenta);
  if (document.readyState === 'complete') tenta();
  else { ouvintes.push([window, 'load']); window.addEventListener('load', tenta); }
  return false;
}
