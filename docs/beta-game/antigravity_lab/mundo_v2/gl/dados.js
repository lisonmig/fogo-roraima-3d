/* gl/dados.js — carrega como ../dados.js e acrescenta chao.bin / dossel.bin (int16, mesma grade do relevo),
   passados ao campo como dados.chao / dados.dossel. Sem eles o campo cai para chao = altura, dossel = 0.
   Os valores do dossel ainda mudam: nada é fixado aqui. */
import { carregaDados as base } from '../dados.js';

async function lerBin(url, n) {
  try {
    var r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    var b = await r.arrayBuffer();
    return b.byteLength === n * n * 2 ? new Int16Array(b) : null;
  } catch (e) { return null; }
}

export async function carregaDados(id, opcoes) {
  var d = await base(id, opcoes), a = d.area;
  if (d.sintetico) return d;
  var pasta = d.baseUrl || ('../../mundo/dados/' + encodeURIComponent(id) + '/');
  if (a.chao && a.chao.arquivo) d.chao = await lerBin(pasta + a.chao.arquivo, a.chao.n || a.relevo.n);
  if (a.dossel && a.dossel.arquivo) d.dossel = await lerBin(pasta + a.dossel.arquivo, a.dossel.n || a.relevo.n);
  var usarSolo2 = new URLSearchParams(location.search).get('solo2') !== '0';
  if (usarSolo2) {
    try {
      var r2 = await fetch('../solo_ia/saida/' + encodeURIComponent(id) + '/classes_v2.bin', { cache: 'no-cache' });
      if (r2.ok) {
        var b2 = await r2.arrayBuffer();
        if (b2.byteLength === a.classes.n * a.classes.n) {
          d.classesV2 = new Uint8Array(b2);
        }
      }
    } catch (e) {}
  }
  return d;
}
