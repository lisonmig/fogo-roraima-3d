/* ui.js — painel "Rever" (Antes / Queimando / Hoje), textos de medido × estimado,
   copiar medição e resultado em texto grande. Só DOM; as decisões ficam em mundo.js. */
import { calculaMulta, TABELA_MULTA } from './camadas.js';
import { PainelLegendas, preencheLinhas } from './painel_legendas.js';
import { VELOCIDADES, focosNaLinha, horaDaFase, passo, textoRitmo } from './linha_fogo.js';

var $ = function (id) { return document.getElementById(id); };

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

export function criaUI(h) {
  var U = { modo: 'hoje', tocando: false };
  var faseAtual = 0.5;
  var botoes = { antes: $('rAntes'), queimando: $('rQueima'), hoje: $('rHoje') };

  U.defineModo = function (modo) {
    U.modo = modo;
    Object.keys(botoes).forEach(function (k) { botoes[k].classList.toggle('ligado', k === modo); botoes[k].setAttribute('aria-pressed', k === modo ? 'true' : 'false'); });
    $('selo').classList.toggle('on', modo !== 'hoje');
    $('linha').classList.toggle('on', modo === 'queimando');
    if (modo !== 'queimando') U.defineTocando(false);
  };
  U.defineTocando = function (v) { U.tocando = v; $('bPlay').textContent = v ? '❚❚' : '▶'; };
  /* linha do tempo: a hora é ESTIMADA (fase x duração do modelo, em Roraima); cada foco de satélite é MEDIDO (INPE) */
  var linhaCfg = { t0: null, duracaoH: 0, marcas: [] };
  var ROTULO_VEL = { '0.25': '¼×', '0.5': '½×', '1': '1×', '2': '2×', '4': '4×', '8': '8×' };
  function mostraFase() {
    var hora = horaDaFase(faseAtual, linhaCfg.t0, linhaCfg.duracaoH);
    $('faseTxt').textContent = hora ? hora.texto + ' · ESTIMADO' : Math.round(faseAtual * 100) + '%';
  }
  function mostraRitmo() {
    var txt = textoRitmo(U.velocidade(), linhaCfg.duracaoH);
    $('ritmo').textContent = linhaCfg.marcas.length ? txt + ' · | = foco de satélite (MEDIDO, INPE)' : txt;
  }
  function desenhaMarcas() {
    var box = $('marcasFogo');
    box.textContent = '';
    linhaCfg.marcas.forEach(function (m) {
      var s = document.createElement('span');
      s.className = 'marca'; s.style.left = (m.fase * 100) + '%'; s.title = m.rotulo + ' (MEDIDO, INPE)';
      box.appendChild(s);
    });
  }
  U.defineLinha = function (t0, duracaoH, focos) {
    linhaCfg = { t0: t0 || null, duracaoH: Number(duracaoH) || 0, marcas: focosNaLinha(focos, duracaoH) };
    desenhaMarcas(); mostraRitmo(); mostraFase();
  };
  U.velocidade = function () { var v = Number($('vel').value); return v > 0 ? v : 1; };
  U.defineFase = function (f) {
    faseAtual = Math.max(0, Math.min(1, Number(f) || 0));
    $('fase').value = String(Math.round(faseAtual * 1000));
    mostraFase();
  };
  U.fase = function () { return faseAtual; };
  U.ocupado = function (txt) { $('selo').textContent = txt || 'RECONSTITUIÇÃO ESTIMADA'; };

  botoes.antes.addEventListener('click', function () { h.modo('antes'); });
  botoes.queimando.addEventListener('click', function () { h.modo('queimando'); });
  botoes.hoje.addEventListener('click', function () { h.modo('hoje'); });
  $('fase').addEventListener('input', function () {
    faseAtual = Math.max(0, Math.min(1, parseInt($('fase').value, 10) / 1000 || 0));
    U.defineTocando(false);
    mostraFase();
    h.fase(faseAtual);
  });
  $('bPlay').addEventListener('click', function () { if (!U.tocando && U.fase() >= 0.999) { U.defineFase(0); h.fase(0); } U.defineTocando(!U.tocando); });
  var seletorVel = $('vel');
  VELOCIDADES.forEach(function (v) { var o = document.createElement('option'); o.value = String(v); o.textContent = ROTULO_VEL[String(v)]; o.selected = v === 1; seletorVel.appendChild(o); });
  seletorVel.addEventListener('change', mostraRitmo);
  function pulaFoco(direcao) { U.defineTocando(false); var f = passo(U.fase(), linhaCfg.marcas, direcao); U.defineFase(f); h.fase(f); }
  $('bAnt').addEventListener('click', function () { pulaFoco(-1); });
  $('bProx').addEventListener('click', function () { pulaFoco(1); });
  $('fontesBt').addEventListener('click', function () {
    var on = !$('fontes').classList.contains('on'); $('fontes').classList.toggle('on', on); $('fontesBt').setAttribute('aria-expanded', on ? 'true' : 'false');
  });

  U.texto = function (d, info) {
    var a = d.area, ev = a.evento || {};
    $('titulo').textContent = (ev.nome || ('Incêndio ' + a.id)) + (d.sintetico ? ' (sintético)' : '');
    var f = (a.fontes || []).map(function (x) { return typeof x === 'string' ? esc(x) : esc((x.o_que || '') + ': ' + (x.fonte || '') + (x.data ? ' (' + x.data + ')' : '')); }).join('<br>');
    var fogoTxt = info ? ('Rever calculado em ' + info.ms + ' ms (' + (info.comFocos ? info.nFocos + ' focos de satélite usados' : 'sem focos utilizáveis: início escolhido pelo modelo') + ').') : 'Rever ainda não calculado (abre ao tocar em Queimando ou Antes).';
    $('fontes').innerHTML =
      '<b>MEDIDO</b> (INPE e dados do projeto): contorno da cicatriz, focos de calor, rios e espelhos d\'água, relevo e classes do mapa.<br>' +
      '<b>ESTIMADO</b>: a ORDEM e a hora em que cada trecho queimou (modelo de propagação guiado pelos focos), a vegetação de "Antes", cada árvore, capim, chama e fumaça (sorteados pela coordenada; o mesmo lugar dá sempre o mesmo desenho).<br>' +
      'O ponto de início estimado não indica causa nem responsável.<br>' + esc(fogoTxt) + (f ? '<br><br><b>Fontes</b><br>' + f : '') +
      (d.anaTexto && d.anaTexto.length ? '<br><br>' + d.anaTexto.map(esc).join('<br>') : '') +
      (d.aviso ? '<br><br><b>Aviso</b>: ' + esc(d.aviso) : '') + (d.avisosExtra && d.avisosExtra.length ? '<br><br>' + d.avisosExtra.map(esc).join('<br>') : '');
    $('aviso').textContent = d.aviso || '';
    U.defineLinha(a.focos_t0_utc, info && info.duracaoH, a.focos);
    U.legendaPegada();
  };
  /* legenda da pegada do satélite (gl/pegada.js, em window.__mundo_pegada): seção "Pegada" do painel de legendas.
     Só atualiza quando o texto ou as linhas mudam. ESTIMADO no tamanho do pixel. */
  var pegadaVista = '', pegadaRegistrada = false, pegadaModelo = { texto: '', linhas: [] };
  U.legendaPegada = function () {
    var p = window.__mundo_pegada;
    if (!p) { if (pegadaRegistrada) { PainelLegendas.remove('pegada'); pegadaRegistrada = false; pegadaVista = ''; } return; }
    var modelo = { texto: p.texto, linhas: p.legenda.map(function (l) { return { cor: l.cor, texto: l.linha }; }) };
    var chave = JSON.stringify(modelo);
    if (chave === pegadaVista) return;
    pegadaVista = chave; pegadaModelo = modelo;
    if (!pegadaRegistrada) {
      PainelLegendas.registra('pegada', { titulo: 'Pegada do satélite', ordem: 10, cor: '#66d9ff', selos: ['ESTIMADO', 'MEDIDO'],
        conteudo: function (el) { preencheLinhas(el, [{ texto: pegadaModelo.texto }].concat(pegadaModelo.linhas)); } });
      pegadaRegistrada = true;
    } else PainelLegendas.atualiza('pegada');
  };
  window.addEventListener('pegada-atualizada', function () { U.legendaPegada(); });
  U.posicao = function (txt) { $('pos').textContent = txt; };

  // ---- copiar e resultado
  function copia(txt) {
    var ok = false;
    try {
      var ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (e) { ok = false; }
    if (!ok && navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(function () { U.mensagem('copiado'); }, function () { U.mostra(txt); }); return; }
    if (ok) U.mensagem('copiado'); else U.mostra(txt);
  }
  U.mensagem = function (m) { var b = $('bCopiar'), t = b.textContent; b.textContent = m; setTimeout(function () { b.textContent = t; }, 1400); };
  U.mostra = function (txt, titulo, extra, ok) {
    $('resTxt').textContent = txt; $('resExtra').textContent = extra || '';
    ['resTxt', 'resExtra'].forEach(function (i) { $(i).style.userSelect = 'text'; $(i).style.webkitUserSelect = 'text'; });
    $('resTitulo').textContent = titulo || 'Medição'; $('resTitulo').style.color = ok === true ? '#7dff9a' : ok === false ? '#ffb199' : '#fff';
    $('resultado').classList.add('on'); U.textoCompleto = (titulo ? titulo + '\n' : '') + txt + (extra ? '\n' + extra : '');
  };
  $('bCopiar').addEventListener('click', function () { copia(h.copiavel()); });
  $('resCopiar').addEventListener('click', function () { copia(U.textoCompleto || $('resTxt').textContent); });
  $('resFecha').addEventListener('click', function () { $('resultado').classList.remove('on'); });
  return U;
}

/* ---- painel "Camadas" (camadas_gl.js liga os filtros). Cada valor leva a etiqueta MEDIDO ou ESTIMADO. */
var CAMADAS_ITENS = [
  { bit: 1, rot: 'CAR (perímetros dos imóveis)', tag: 'MEDIDO' },
  { bit: 2, rot: 'APP (margem de rio, Lei 12.651 art. 4º)', tag: 'ESTIMADO' },
  { bit: 4, rot: 'Reserva legal (mata do imóvel)', tag: 'ESTIMADO' },
  { bit: 8, rot: 'Embargo ativo (IBAMA)', tag: 'MEDIDO ou ESTIMADO' },
  { bit: 16, rot: 'PRODES (desmate)', tag: 'MEDIDO' },
  { bit: 32, rot: 'DETER (alerta de desmate)', tag: 'MEDIDO' },
  { bit: 64, rot: 'Unidade de conservação', tag: 'MEDIDO' },
  { bit: 128, rot: 'Terra indígena (só contexto)', tag: 'MEDIDO' },
  { bit: 256, rot: 'Passivos (cicatriz em APP ou RL)', tag: 'ESTIMADO' },
  { bit: 1024, rot: 'Malha de hectares do passivo (1 ha)', tag: 'ESTIMADO' },
  { bit: 65536, rot: 'Por onde o fogo entrou (setas na divisa)', tag: 'MEDIDO + ESTIMADO' }
];
var BIT_HECT = 1024, INTERVALO_HECT_MS = 100;

function ha(v) { return String(Number(v || 0).toFixed(2)).replace('.', ','); }
function brl(v) { return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }

/* casca do bloco da malha: montada UMA vez. No tique de 100 ms só mudam os textos dos números (textContent). */
var CASCA_HECT = '<div class="hect-tit">Hectares atingidos (ESTIMADO)</div>' +
  '<div class="hect-n">APP queimada: <span data-k="app">0,00</span> ha</div>' +
  '<div class="hect-n">Déficit de reserva legal: <span data-k="rl">0,00</span> ha</div>' +
  '<div class="hect-n">Passivo total (APP ∪ RL): <span data-k="pass">0,00</span> ha</div>' +
  '<div>Células de 1 ha acesas: <span data-k="cel">0 de 0</span></div>' +
  '<div class="hect-calc" data-k="calc"></div>';

function ponteiros(el) {
  var refs = {};
  ['app', 'rl', 'pass', 'cel', 'calc'].forEach(function (k) { refs[k] = el.querySelector('[data-k="' + k + '"]'); });
  return refs;
}
function setTxt(el, v) { if (el.textContent !== v) el.textContent = v; }

/* conta educativa a partir da TABELA_MULTA (camadas.js): principal sobre o passivo total, detalhe, UC/TI e nota final */
function textoCalculo(m, tabela) {
  var fogo = tabela[0], app = tabela[1], rl = tabela[2], uc = tabela[3], ti = tabela[4];
  var txt = '<p>' + fogo.artigo + ': ' + fogo.texto + ': ' + brl(fogo.valorHa) + ' por hectare ou fração.</p>';
  if (m.nada) return txt + '<p>Nesta área a cicatriz não atinge APP nem RL estimadas: nada a somar.</p>' + rodape();
  txt += '<p>Passivo total (APP ∪ RL): ' + m.haPass + ' ha × ' + brl(fogo.valorHa) + ' = ' + brl(m.total) + '</p>' +
    '<p>Detalhe: APP ' + m.haApp + ' ha e RL ' + m.haRl + ' ha (arredondados para cima); sobreposição APP+RL contada uma vez (' + ha(m.sobreposicaoHa) + ' ha).</p>' +
    '<p><b>Total da simulação: ' + brl(m.total) + '</b></p>' +
    '<p class="hect-outro">Outro enquadramento possível (não entra no total):<br>' +
    app.artigo + ': ' + app.texto + ', ' + brl(app.minHa) + ' a ' + brl(app.maxHa) + ' por hectare ou fração: ' +
    brl(m.outroApp.minimo) + ' a ' + brl(m.outroApp.maximo) + '.<br>' +
    rl.artigo + ': ' + rl.texto + ', ' + brl(rl.valorHa) + ' por hectare ou fração: ' + brl(m.outroRl) + '.</p>' +
    '<p>' + (m.tocaUcTi ? 'Toca UC/TI: a lei prevê multa em dobro (' + uc.artigo + ' para UC; ' + ti.artigo + ' para TI); se isso se soma ao art. 58-A é incerto, por isso o total acima não está dobrado.' : 'UC/TI: não se aplica aqui.') + '</p>';
  return txt + rodape();
}
function rodape() {
  return '<p class="hect-aviso"><b>ESTIMADO — simulação educativa, não é autuação.</b> A autuação depende de identificar quem causou o fogo, de não haver autorização e do processo administrativo, com direito de defesa. APP e RL estimadas pela regra (Lei 12.651/2012, art. 4º e 12), sem o mapa de RL do SICAR.</p>' +
    '<p class="hect-nota">Valores conferidos no texto do Planalto (Decreto 12.189/2024); a autoridade gradua a multa; reincidência pode multiplicar (art. 11).<br>Fonte: ' + TABELA_MULTA[0].fonte.replace('https://', '') + '</p>';
}

export function criaPainelCamadas(h) {
  var bits = 0, raiz = document.createElement('div'), corpo = document.createElement('div');
  raiz.id = 'camadas'; corpo.className = 'corpo';
  var cab = document.createElement('button');
  cab.type = 'button'; cab.id = 'camBt'; cab.setAttribute('aria-expanded', 'false'); cab.textContent = 'Camadas ▾';
  CAMADAS_ITENS.forEach(function (it) {
    var lb = document.createElement('label'), cx = document.createElement('input');
    cx.type = 'checkbox'; cx.dataset.bit = String(it.bit);
    cx.addEventListener('change', function () {
      bits = cx.checked ? (bits | it.bit) : (bits & ~it.bit);
      h.mudar(bits);
      atualizaVisibilidade();
    });
    lb.appendChild(cx);
    lb.appendChild(document.createTextNode(' ' + it.rot + ' '));
    var t = document.createElement('span'); t.className = 'tag'; t.textContent = it.tag; lb.appendChild(t);
    corpo.appendChild(lb);
  });
  var cont = document.createElement('div'); cont.id = 'camContador'; corpo.appendChild(cont);
  var hectEl = document.createElement('div'); hectEl.id = 'hect'; hectEl.hidden = true; hectEl.innerHTML = CASCA_HECT; corpo.appendChild(hectEl);
  var refs = ponteiros(hectEl);
  raiz.appendChild(cab); raiz.appendChild(corpo);
  document.body.appendChild(raiz);
  cab.addEventListener('click', function () {
    var on = !corpo.classList.contains('on'); corpo.classList.toggle('on', on); cab.setAttribute('aria-expanded', on ? 'true' : 'false');
  });
  function sinal(v) { return String(v == null ? 0 : v).replace('.', ','); }

  /* o intervalo de 100 ms só existe com o filtro de hectares ligado: desligado, para */
  var vivo = null;
  function tique() {
    if (!h.estadoHectares) return;
    var s = h.estadoHectares();
    setTxt(refs.app, ha(s.appHa)); setTxt(refs.rl, ha(s.rlHa)); setTxt(refs.pass, ha(s.passHa));
    setTxt(refs.cel, s.acesas + ' de ' + s.total);
  }
  function atualizaVisibilidade() {
    if (bits & BIT_HECT) {
      hectEl.hidden = false;
      if (!vivo) { vivo = setInterval(tique, INTERVALO_HECT_MS); tique(); }
    } else {
      hectEl.hidden = true;
      if (vivo) { clearInterval(vivo); vivo = null; }
    }
  }

  return {
    atualiza: function (tot, avisos) {
      /* a conta usa os totais FINAIS e é montada uma vez; não muda no tique */
      refs.calc.innerHTML = textoCalculo(calculaMulta(tot), TABELA_MULTA);
      var linhas = [
        'Cicatriz: ' + sinal(tot.cicatrizHa) + ' ha (MEDIDO, INPE)',
        'Em APP estimada: ' + sinal(tot.appCicHa) + ' ha (ESTIMADO: APP por drenagem do relevo + Lei 12.651 art. 4º)',
        'Possível déficit de reserva legal: ' + sinal(tot.rlCicHa) + ' ha (ESTIMADO pela regra; sem o mapa de RL do SICAR)',
        'Passivo total (APP ∪ RL): ' + sinal(tot.passivoHa) + ' ha (ESTIMADO; cada hectare entra uma vez)',
        'Imóveis CAR: ' + tot.imoveisCar + ' (MEDIDO, perímetro SICAR, autodeclarado)',
        'Imóveis com cicatriz em APP/RL estimada: ' + tot.imoveisComCicatriz + ' (ESTIMADO)'
      ];
      if (avisos && avisos.length) linhas.push(avisos.join('; '));
      cont.textContent = linhas.join('\n');
    },
    defineBits: function (b) {
      bits = b | 0;
      raiz.querySelectorAll('input[data-bit]').forEach(function (cx) { cx.checked = (bits & Number(cx.dataset.bit)) !== 0; });
      atualizaVisibilidade();
    },
    raiz: raiz
  };
}
