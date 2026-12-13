/* jogo/salvamento.js — Sistema completo de salvamento local (3 slots + auto-save)
   e exportação/importação de arquivos JSON para portabilidade. */

var CHAVE_PREFIXO = 'roraima_fps_save_v1_';

function storageSeguro(st) {
  if (st) return st;
  try { return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null; } catch (e) { return null; }
}

export function criaSalvamento(customStorage) {
  var st = storageSeguro(customStorage);
  var mem = Object.create(null);

  function escreveRaw(k, txt) {
    mem[k] = txt;
    if (st) {
      try { st.setItem(k, txt); } catch (e) {}
    }
  }

  function leRaw(k) {
    if (st) {
      try {
        var v = st.getItem(k);
        if (v !== null) return v;
      } catch (e) {}
    }
    return mem[k] || null;
  }

  function listaSlots() {
    var ids = ['auto', 'slot1', 'slot2', 'slot3'];
    return ids.map(function (id) {
      var raw = leRaw(CHAVE_PREFIXO + id);
      if (!raw) return { id: id, vazio: true };
      try {
        var d = JSON.parse(raw);
        return {
          id: id,
          vazio: false,
          dataISO: d.dataISO || '',
          regiao: d.regiao || '1013596',
          modo: d.modo || 'campanha',
          xp: d.missoes ? d.missoes.xp : 0,
          dados: d
        };
      } catch (e) {
        return { id: id, vazio: true };
      }
    });
  }

  function salvar(slotId, estadoCompleto) {
    var payload = Object.assign({
      versao: 1,
      dataISO: new Date().toISOString()
    }, estadoCompleto);
    escreveRaw(CHAVE_PREFIXO + (slotId || 'slot1'), JSON.stringify(payload));
    return payload;
  }

  function carregar(slotId) {
    var raw = leRaw(CHAVE_PREFIXO + (slotId || 'slot1'));
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function ultimoSaveDisponivel() {
    var lista = listaSlots().filter(function (s) { return !s.vazio; });
    if (!lista.length) return null;
    lista.sort(function (a, b) { return String(b.dataISO).localeCompare(String(a.dataISO)); });
    return lista[0];
  }

  function exportarJSON(estadoCompleto) {
    var payload = salvar('auto', estadoCompleto);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'guardiao_roraima_save_' + (payload.regiao || 'setor') + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }

  function importarJSON(texto) {
    var d = JSON.parse(texto);
    if (!d || typeof d !== 'object' || !d.jogador) {
      throw new Error('Arquivo de save inválido.');
    }
    salvar('slot1', d);
    return d;
  }

  return {
    listaSlots: listaSlots,
    salvar: salvar,
    carregar: carregar,
    ultimoSaveDisponivel: ultimoSaveDisponivel,
    exportarJSON: exportarJSON,
    importarJSON: importarJSON
  };
}
