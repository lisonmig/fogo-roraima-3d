/* marcadores.js — CRUD de marcadores do usuário no mapa (criar, ler, atualizar, apagar).
   Lógica pura (sem DOM) + painel. Guardado só no aparelho (localStorage), por área. Sem dado pessoal: só posição no mapa e texto digitado.
   Selo: NOTA SUA (não é dado medido nem estimado). */
import { PainelLegendas } from './painel_legendas.js';

var CHAVE = 'mundo_v2.marcadores.';
var MAX_NOME = 40, MAX_NOTA = 280, MAX_ITENS = 200;

function limpa(t, max) { return String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }

/* repo: { le(): string|null, grava(string) } — troca-se por memória nos testes */
export function criaRepositorio(areaId, armazem) {
  var chave = CHAVE + areaId;
  return {
    le: function () { try { return armazem.getItem(chave); } catch (e) { return null; } },
    grava: function (s) { try { armazem.setItem(chave, s); return true; } catch (e) { return false; } }
  };
}

export function criaMarcadores(repo) {
  var itens = [];
  try { var b = JSON.parse(repo.le() || '[]'); if (Array.isArray(b)) itens = b.filter(function (m) { return m && isFinite(m.x) && isFinite(m.z) && m.id; }); } catch (e) { itens = []; }
  var prox = itens.reduce(function (a, m) { return Math.max(a, m.n || 0); }, 0);
  function salva() { return repo.grava(JSON.stringify(itens)); }
  function copia(m) { return { id: m.id, n: m.n, nome: m.nome, nota: m.nota, x: m.x, z: m.z, criado: m.criado }; }
  return {
    cria: function (x, z, nome, nota) { // C
      if (!isFinite(x) || !isFinite(z)) return { ok: false, erro: 'posição inválida' };
      if (itens.length >= MAX_ITENS) return { ok: false, erro: 'limite de ' + MAX_ITENS + ' marcadores' };
      prox++;
      var m = { id: 'm' + prox, n: prox, nome: limpa(nome, MAX_NOME) || 'Marcador ' + prox, nota: limpa(nota, MAX_NOTA), x: x, z: z, criado: Date.now() };
      itens = itens.concat([m]); salva();
      return { ok: true, marcador: copia(m) };
    },
    lista: function () { return itens.map(copia); }, // R
    le: function (id) { var m = itens.find(function (i) { return i.id === id; }); return m ? copia(m) : null; },
    atualiza: function (id, campos) { // U (só nome e nota; posição não muda)
      var i = itens.findIndex(function (m) { return m.id === id; });
      if (i < 0) return { ok: false, erro: 'não existe' };
      var m = Object.assign({}, itens[i]);
      if (campos && campos.nome != null) m.nome = limpa(campos.nome, MAX_NOME) || m.nome;
      if (campos && campos.nota != null) m.nota = limpa(campos.nota, MAX_NOTA);
      itens = itens.slice(0, i).concat([m], itens.slice(i + 1)); salva();
      return { ok: true, marcador: copia(m) };
    },
    apaga: function (id) { // D
      var antes = itens.length; itens = itens.filter(function (m) { return m.id !== id; });
      if (itens.length === antes) return { ok: false, erro: 'não existe' };
      salva(); return { ok: true };
    }
  };
}

function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* painel: h = { pos(): {x,z}, vaPara(x,z) } */
export function criaPainelMarcadores(rep, h) {
  var M = criaMarcadores(rep);
  var raiz = document.createElement('div'); raiz.id = 'marcadores';
  raiz.style.cssText = 'font:12px/1.4 system-ui,sans-serif;color:#eee';
  // seção "Marcadores" do painel de legendas (o conteúdo é este bloco; a lista é refeita em desenha())
  PainelLegendas.registra('marcadores', { titulo: 'Meus marcadores', ordem: 50, cor: '#e6b3ff', selos: ['NOTA SUA'], conteudo: function (corpo) { corpo.appendChild(raiz); } });
  var bt = document.createElement('button'); bt.type = 'button'; bt.textContent = 'Marcadores'; bt.id = 'marcadoresBt'; bt.style.cssText = 'min-height:30px;margin-top:4px;font-size:12px';
  function desenha() {
    var L = M.lista();
    raiz.innerHTML = '<b>Meus marcadores</b> <span style="font:700 9.5px system-ui;color:#ffd98a;border:1px solid #ffd98a;border-radius:3px;padding:0 3px">NOTA SUA</span>' +
      '<div><button data-a="novo">+ Marcar onde estou</button></div>' +
      (L.length ? '' : '<p>Nenhum marcador ainda.</p>') +
      L.map(function (m) {
        return '<div data-id="' + m.id + '" style="border-top:1px solid rgba(255,255,255,.15);padding:4px 0"><b>' + esc(m.nome) + '</b>' + (m.nota ? '<br>' + esc(m.nota) : '') +
          '<br><button data-a="ir">Ir</button> <button data-a="edita">Editar</button> <button data-a="apaga">Apagar</button></div>';
      }).join('');
  }
  raiz.addEventListener('click', function (e) {
    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a'); if (!a) return;
    var box = e.target.closest('[data-id]'), id = box && box.getAttribute('data-id'), m = id && M.le(id);
    if (a === 'novo') { var p = h.pos(), nome = window.prompt('Nome do marcador:', ''); if (nome === null) return; var nota = window.prompt('Nota (opcional):', ''); M.cria(p.x, p.z, nome, nota || ''); }
    else if (a === 'ir' && m) h.vaPara(m.x, m.z);
    else if (a === 'edita' && m) { var n2 = window.prompt('Nome:', m.nome); if (n2 === null) return; var t2 = window.prompt('Nota:', m.nota); M.atualiza(id, { nome: n2, nota: t2 == null ? m.nota : t2 }); }
    else if (a === 'apaga' && m) { if (!window.confirm('Apagar "' + m.nome + '"?')) return; M.apaga(id); }
    desenha();
  });
  bt.addEventListener('click', function () { PainelLegendas.abre('marcadores'); desenha(); });
  desenha();
  return { botao: bt, crud: M, raiz: raiz };
}
