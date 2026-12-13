/* painel_legendas_logica.js — parte PURA do painel único de legendas (sem DOM; testável em Node).
   - Região livre: a maior área da tela que não bate na UI fixa (retângulos reais), com preferência pelo lado
     direito (entre a barra do topo e os botões de ação). Mínimo de 240 px de largura.
   - Ordem das seções, acordeão em tela estreita, minimizado (preferência guardada) e escape de texto.
   Retângulos: { x, y, w, h } em px da janela. */

export const LARGURA_MIN = 240;
export const LARGURA_MAX = 320;
export const ALTURA_MIN = 140;
export const MARGEM = 8;               // distância mínima das bordas da tela
export const FOLGA = 6;                // espaço mínimo entre o painel e a UI vizinha
export const LIMITE_ACORDEAO = 1100;   // abaixo disto (tablet, celular): uma seção aberta por vez
export const PILULA_W = 124;
export const PILULA_H = 34;
export const ORDEM_PADRAO = 100;
export const PREF_CHAVE = 'mundo_v2.legendas.min';

/* cor de cada selo (MEDIDO, ESTIMADO, ILUSTRAÇÃO, NOTA SUA): só cor de texto e borda, nunca de fundo de dado */
export const SELOS_COR = { MEDIDO: '#8ff0a4', ESTIMADO: '#ffd98a', 'ILUSTRAÇÃO': '#d0d8e2', 'NOTA SUA': '#ffb38a' };

/* UI fixa que o painel não pode cobrir (só conta o que estiver visível: rect com área > 0) */
export const OBSTACULOS = [
  '#medidor', '#bPainel', '#painel', '#camadas', '#reportaBt', '#espectroBox', '#joy', '#botoes',
  '#ilustracao', '#creditos', '#aviso', '#lenteLegenda', '#seloCampo', '#avisoPouso', '#ponteDock'
];

const MAPA_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/* texto seguro para HTML (escape de & < > " ') */
export function escapa(texto) {
  return String(texto == null ? '' : texto).replace(/[&<>"']/g, (c) => MAPA_ESCAPE[c]);
}

const COR_VALIDA = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.,%\s]+\))$/i;
const COR_PADRAO = '#9a9a9a';

/* cor de chip vinda de fora: só hex ou rgb(a) passa; o resto vira cinza */
export function corSegura(cor) {
  return COR_VALIDA.test(String(cor || '')) ? String(cor) : COR_PADRAO;
}

/* dois retângulos se sobrepõem (encostar na borda não conta) */
export function sobrepoe(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function valido(r) {
  return !!r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
}

/* obstáculos com a folga em volta: o painel nunca encosta na UI vizinha */
function comFolga(obstaculos) {
  return obstaculos.filter(valido).map((o) => ({
    x0: o.x - FOLGA, x1: o.x + o.w + FOLGA, y0: o.y - FOLGA, y1: o.y + o.h + FOLGA
  }));
}

/* faixas verticais livres dentro de [MARGEM, vh - MARGEM], só entre obstáculos que cruzam [xl, xr] */
function faixasLivres(vh, comF, xl, xr) {
  const fim = vh - MARGEM;
  const cruzam = comF.filter((o) => o.x0 < xr && o.x1 > xl).sort((a, b) => a.y0 - b.y0);
  const faixas = [];
  let cursor = MARGEM;
  for (const o of cruzam) {
    if (o.y0 > cursor) faixas.push({ y: cursor, h: Math.min(o.y0, fim) - cursor });
    cursor = Math.max(cursor, o.y1);
  }
  if (cursor < fim) faixas.push({ y: cursor, h: fim - cursor });
  return faixas.filter((f) => f.h > 0);
}

/* maior retângulo livre que cabe o tamanho pedido. opc: { largMin, largMax, altMin }.
   Prefere as regiões encostadas na borda direita (onde fica o painel); sem elas, a maior região geral.
   Devolve null se nada cabe. */
export function escolheRegiaoLivre(vw, vh, obstaculos, opc) {
  const o = { largMin: LARGURA_MIN, largMax: LARGURA_MAX, altMin: ALTURA_MIN, ...(opc || {}) };
  const comF = comFolga(obstaculos || []);
  const xMin = MARGEM, xMax = vw - MARGEM;
  const bordas = [xMin, xMax].concat(comF.flatMap((c) => [c.x0, c.x1]))
    .filter((x) => x >= xMin && x <= xMax);
  const xs = [...new Set(bordas)].sort((a, b) => a - b);
  let melhorDireita = null, melhorGeral = null;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const xl = xs[i], xr = xs[j];
      if (xr - xl < o.largMin) continue;
      const direita = xr === xMax;
      const w = Math.min(xr - xl, o.largMax);
      for (const faixa of faixasLivres(vh, comF, xl, xr)) {
        if (faixa.h < o.altMin) continue;
        const area = w * faixa.h;
        const cand = { x: direita ? xr - w : xl, y: faixa.y, w, h: faixa.h, area };
        if (direita) { if (!melhorDireita || area > melhorDireita.area) melhorDireita = cand; }
        else if (!melhorGeral || area > melhorGeral.area) melhorGeral = cand;
      }
    }
  }
  const e = melhorDireita || melhorGeral;
  return e ? { x: e.x, y: e.y, w: e.w, h: e.h } : null;
}

/* decide o modo e a posição. modo 'aberto' = painel com as seções; 'pilula' = só o botão "Legendas".
   Sem região para o painel, começa como pílula (nunca sobrepõe a UI). */
export function calculaLayout(vw, vh, obstaculos, opc) {
  const minimizado = !!(opc && opc.minimizado);
  const painel = escolheRegiaoLivre(vw, vh, obstaculos, { largMin: LARGURA_MIN, largMax: LARGURA_MAX, altMin: ALTURA_MIN });
  const achada = escolheRegiaoLivre(vw, vh, obstaculos, { largMin: PILULA_W, largMax: PILULA_W, altMin: PILULA_H });
  // último recurso: sem espaço nem para a pílula, ela fica no canto superior direito (pode cobrir algo)
  const pilula = achada
    ? { x: achada.x, y: achada.y, w: PILULA_W, h: PILULA_H }
    : { x: Math.max(MARGEM, vw - MARGEM - PILULA_W), y: 40, w: PILULA_W, h: PILULA_H };
  if (minimizado || !painel) return { modo: 'pilula', rect: pilula, painel: null, pilula };
  return { modo: 'aberto', rect: painel, painel, pilula };
}

/* preferência de minimizado: o valor guardado manda; sem valor, tela estreita (<1000 px) começa minimizada */
export function preferenciaInicial(guardado, larguraJanela) {
  if (guardado === '1') return true;
  if (guardado === '0') return false;
  return larguraJanela < 1000;
}

/* tela estreita: uma seção aberta por vez */
export function modoAcordeao(larguraJanela) {
  return larguraJanela < LIMITE_ACORDEAO;
}

const ordemDe = (s) => (Number.isFinite(s.ordem) ? s.ordem : ORDEM_PADRAO);

/* ordem de exibição: por "ordem" (menor primeiro), empate pela ordem de registro. Não muda a lista de entrada */
export function ordenaSecoes(lista) {
  return lista.slice().sort((a, b) => (ordemDe(a) - ordemDe(b)) || (a.seq - b.seq));
}

/* ajusta as seções abertas: no acordeão, só uma; sempre pelo menos uma aberta se houver seções */
export function normalizaAbertas(abertas, ids, acordeao) {
  if (!ids.length) return [];
  const atuais = ids.filter((id) => abertas.includes(id));
  if (acordeao) return atuais.length ? [atuais[0]] : [ids[0]];
  return atuais.length ? atuais : [ids[0]];
}

/* clique no cabeçalho de uma seção. No acordeão, abrir uma fecha as outras */
export function alternaSecao(abertas, id, acordeao) {
  const aberta = abertas.includes(id);
  if (acordeao) return aberta ? [] : [id];
  return aberta ? abertas.filter((x) => x !== id) : abertas.concat([id]);
}
