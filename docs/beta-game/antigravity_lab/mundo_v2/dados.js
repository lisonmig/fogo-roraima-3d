/* dados.js — carrega mundo/dados/<id>/ (área, relevo, classes, cor) ou gera o sintético.
   Devolve a forma do contrato: { area, relevo:Int16Array, classes:Uint8Array, cor:{n,rgba}, sintetico, aviso }.
   Nada é inventado em silêncio: se faltar dado real, `aviso` diz e a tela mostra uma faixa. */

async function buscaBin(url) {
  var r = await fetch(url);
  if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
  return r.arrayBuffer();
}

async function carregaPng(url, n) {
  var r = await fetch(url);
  if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
  var bmp = await createImageBitmap(await r.blob());
  var cv = document.createElement('canvas'); cv.width = n; cv.height = n;
  var cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0, n, n); if (bmp.close) bmp.close();
  return { n: n, rgba: cx.getImageData(0, 0, n, n).data };
}

export async function carregaDados(id, opcoes) {
  var sint = window.MundoSintetico;
  if (opcoes.sintetico) { var s = sint.gera(id); s.aviso = 'DADOS SINTÉTICOS (?sintetico=1)'; return s; }
  try {
    var base = '../../mundo/dados/' + encodeURIComponent(id) + '/';
    var resp = await fetch(base + 'area.json', { cache: 'no-cache' });
    if (!resp.ok) {
      base = '../areas_4km/' + encodeURIComponent(id) + '/';
      resp = await fetch(base + 'area.json', { cache: 'no-cache' });
    }
    if (!resp.ok) throw new Error('area.json: HTTP ' + resp.status);
    var area = await resp.json();
    var rel = await buscaBin(base + area.relevo.arquivo), cls = await buscaBin(base + area.classes.arquivo);
    if (rel.byteLength !== area.relevo.n * area.relevo.n * 2) throw new Error('relevo com tamanho inesperado');
    if (cls.byteLength !== area.classes.n * area.classes.n) throw new Error('classes com tamanho inesperado');
    var cor = await carregaPng(base + area.cor.arquivo, area.cor.n);
    return { area: area, relevo: new Int16Array(rel), classes: new Uint8Array(cls), cor: cor, baseUrl: base, sintetico: false, aviso: '' };
  } catch (e) {
    var f = sint.gera(id);
    f.aviso = 'DADOS REAIS INDISPONÍVEIS (' + (e && e.message || e) + ') — mostrando dados SINTÉTICOS';
    return f;
  }
}
