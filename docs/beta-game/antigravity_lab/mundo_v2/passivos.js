/* passivos.js — lista de passivos ambientais (indício por sobreposição de mapas). PURO (roda no Node; sem DOM).
   Um item por imóvel CAR e tipo (APP ou RL) que tem passivo, mais o APP fora de qualquer CAR (id '0-APP').
   - Hectares: cars[].appHa e cars[].rlHa (camadas.js). O '0-APP' (fora de CAR) conta os texels da mesma regra.
   - Centro: centroide dos texels do passivo; se cair fora do passivo (região em "C"), vai para o texel de passivo mais perto.
   - Selo ESTIMADO: a regra e a largura são estimadas. A cicatriz em si é MEDIDA (INPE), mas não é mostrada aqui como número.
   - Cálculo educativo: ceil(ha) x R$ 10.000 (art. 58-A, Decreto 6.514/2008). Simulação, não é autuação. */
import { BITS_A, HA_POR_PIXEL, TABELA_MULTA } from './camadas.js';

export var TIPO_APP = 'APP', TIPO_RL = 'RL';
export var SELO_PASSIVO = 'ESTIMADO';
export var NOTA_CALCULO = 'ESTIMADO — simulação educativa, não é autuação';
export var AVISO_PASSIVO = 'Indício por sobreposição de mapas. Não é acusação nem autuação. A reserva legal depende do mapa de mata: com o Solo v2 (8 classes, padrão) há menos mata do que no mapa antigo, por isso o déficit de RL pode ser menor que em versões anteriores (ESTIMADO).';
var CHAVES_MAX = 512; // 255 imóveis x 2 tipos, com folga
var FATOR_ARREDONDA = 0.0005; // meio de 0,001 ha: erro máximo de cada item já arredondado
var METROS2_POR_HA = 1e4;

export function round3(v) { return Math.round(v * 1000) / 1000; }
/* número no padrão brasileiro: 0,045 ha; R$ 10.000 */
export function fmtHa(v) { return (Math.round(v * 1000) / 1000).toFixed(3).replace('.', ','); }
export function fmtReais(v) { return 'R$ ' + String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
export function passivoId(carIdx, tipo) { return carIdx + '-' + tipo; }

/* a conta de APP e RL por imóvel é a mesma de totais: texel com bit de passivo e CAR */
function chaveDe(carIdx, tipo) { return carIdx * 2 + (tipo === TIPO_RL ? 1 : 0); }

/* soma as coordenadas de cada passivo, acha o centroide e, se ele cai fora do passivo, o texel de passivo mais perto */
function centroides(saida) {
  var n = saida.n, m = saida.lado / n, meia = saida.lado / 2, r = saida.rgba;
  var sx = new Float64Array(CHAVES_MAX), sz = new Float64Array(CHAVES_MAX), cnt = new Float64Array(CHAVES_MAX);
  var p, i, j, c, a, x, z;
  for (p = 0; p < n * n; p++) {
    c = r[4 * p]; a = r[4 * p + 3];
    if (!(a & (BITS_A.APP_CIC | BITS_A.RL_CIC))) continue;
    i = p % n; j = (p - i) / n; x = -meia + (i + 0.5) * m; z = -meia + (j + 0.5) * m;
    if (a & BITS_A.APP_CIC) { sx[chaveDe(c, TIPO_APP)] += x; sz[chaveDe(c, TIPO_APP)] += z; cnt[chaveDe(c, TIPO_APP)]++; }
    if (a & BITS_A.RL_CIC) { sx[chaveDe(c, TIPO_RL)] += x; sz[chaveDe(c, TIPO_RL)] += z; cnt[chaveDe(c, TIPO_RL)]++; }
  }
  var mx = new Float64Array(CHAVES_MAX), mz = new Float64Array(CHAVES_MAX), d2 = new Float64Array(CHAVES_MAX).fill(Infinity);
  var nx = new Float64Array(CHAVES_MAX), nz = new Float64Array(CHAVES_MAX);
  for (p = 0; p < CHAVES_MAX; p++) if (cnt[p]) { mx[p] = sx[p] / cnt[p]; mz[p] = sz[p] / cnt[p]; }
  for (p = 0; p < n * n; p++) {
    c = r[4 * p]; a = r[4 * p + 3];
    if (!(a & (BITS_A.APP_CIC | BITS_A.RL_CIC))) continue;
    i = p % n; j = (p - i) / n; x = -meia + (i + 0.5) * m; z = -meia + (j + 0.5) * m;
    [[(a & BITS_A.APP_CIC) !== 0, chaveDe(c, TIPO_APP)], [(a & BITS_A.RL_CIC) !== 0, chaveDe(c, TIPO_RL)]].forEach(function (par) {
      if (!par[0]) return;
      var k = par[1], dd = (x - mx[k]) * (x - mx[k]) + (z - mz[k]) * (z - mz[k]);
      if (dd < d2[k]) { d2[k] = dd; nx[k] = x; nz[k] = z; }
    });
  }
  var out = {};
  for (p = 0; p < CHAVES_MAX; p++) if (cnt[p]) {
    var dentro = d2[p] === 0; // o centroide já é um texel de passivo
    out[p] = { cnt: cnt[p], x: dentro ? mx[p] : nx[p], z: dentro ? mz[p] : nz[p] };
  }
  return out;
}

/* lista ordenada por hectares (maior primeiro). saida: a de calculaCamadas (n, lado, rgba, cars) */
export function listaPassivos(saida) {
  var cen = centroides(saida), cars = saida.cars || [], itens = [];
  var fora = cen[chaveDe(0, TIPO_APP)];
  if (fora) itens.push({ id: passivoId(0, TIPO_APP), carIdx: 0, tipo: TIPO_APP, ha: round3(fora.cnt * HA_POR_PIXEL), selo: SELO_PASSIVO,
    centro: { x: fora.x, z: fora.z }, raio_m: raioEquivalenteM(fora.cnt * HA_POR_PIXEL), carCod: null, situacao: 'fora de CAR' });
  cars.forEach(function (c, idx) {
    var k = idx + 1;
    [[TIPO_APP, c.appHa], [TIPO_RL, c.rlHa]].forEach(function (par) {
      var g = cen[chaveDe(k, par[0])];
      if (!g || !(par[1] > 0)) return;
      itens.push({ id: passivoId(k, par[0]), carIdx: k, tipo: par[0], ha: par[1], selo: SELO_PASSIVO,
        centro: { x: g.x, z: g.z }, raio_m: raioEquivalenteM(par[1]), carCod: c.cod, situacao: c.situacao });
    });
  });
  return itens.sort(function (p, q) { return q.ha - p.ha || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0); });
}
/* raio de um disco com a mesma área (só para a bolinha de marcação; ESTIMADO) */
function raioEquivalenteM(ha) { return Math.round(Math.sqrt(ha * METROS2_POR_HA / Math.PI) * 10) / 10; }

/* hectares por tipo a partir da lista; a união vem de totais.passivoHa (não é APP + RL) */
export function totaisPorTipo(lista, totais) {
  var app = 0, rl = 0, nApp = 0, nRl = 0, i;
  for (i = 0; i < lista.length; i++) {
    if (lista[i].tipo === TIPO_APP) { app += lista[i].ha; nApp++; } else { rl += lista[i].ha; nRl++; }
  }
  app = round3(app); rl = round3(rl);
  var uniao = round3(totais.passivoHa || 0);
  var tolApp = nApp * FATOR_ARREDONDA + 1e-9, tolRl = nRl * FATOR_ARREDONDA + 1e-9;
  return {
    APP: { ha: app, itens: nApp }, RL: { ha: rl, itens: nRl }, uniao: { ha: uniao },
    sobreposicaoHa: round3(Math.max(0, app + rl - uniao)),
    confere: Math.abs(app - (totais.appCicHa || 0)) <= tolApp && Math.abs(rl - (totais.rlCicHa || 0)) <= tolRl,
    arredondamento: 'cada item é arredondado a 0,001 ha; a soma pode diferir do total em até 0,0005 ha por item'
  };
}

/* cálculo educativo de um item: ceil(ha) x R$ 10.000 (art. 58-A). Não entra em total nenhum; é só a conta do cartão */
export function multaDoPassivo(item) {
  var fogo = TABELA_MULTA.filter(function (l) { return l.id === 'fogo'; })[0];
  var haInteiro = Math.ceil(+item.ha.toFixed(3));
  return { haInteiro: haInteiro, valorHa: fogo.valorHa, valor: haInteiro * fogo.valorHa, artigo: fogo.artigo, selo: SELO_PASSIVO, nota: NOTA_CALCULO };
}

var FILTRO_VALIDO = { APP: true, RL: true, todos: true };
/* texto do painel: filtroTipo 'APP', 'RL' ou 'todos'. Os totais por tipo aparecem sempre; a lista segue o filtro */
export function textoPainel(lista, totais, filtroTipo) {
  var f = FILTRO_VALIDO[filtroTipo] ? filtroTipo : 'todos';
  var t = totaisPorTipo(lista, totais);
  var vis = lista.filter(function (it) { return f === 'todos' || it.tipo === f; });
  return {
    titulo: 'Passivos ambientais (indício)',
    selo: SELO_PASSIVO,
    filtro: f,
    linhas: vis.map(function (it) {
      return { id: it.id, tipo: it.tipo, ha: it.ha,
        texto: (it.tipo === TIPO_APP ? 'APP' : 'Reserva legal') + ' · ' + (it.carCod || 'fora de imóvel CAR') + ' · ' + fmtHa(it.ha) + ' ha (ESTIMADO)' };
    }),
    totais: [
      'APP: ' + fmtHa(t.APP.ha) + ' ha (ESTIMADO, ' + t.APP.itens + ' itens)',
      'Reserva legal: ' + fmtHa(t.RL.ha) + ' ha (ESTIMADO, ' + t.RL.itens + ' itens)',
      'APP ou RL, sem contar duas vezes: ' + fmtHa(t.uniao.ha) + ' ha (ESTIMADO)'
    ],
    aviso: AVISO_PASSIVO + (f === 'todos' ? '' : ' Mostrando só ' + (f === 'APP' ? 'APP' : 'reserva legal') + '.')
  };
}

/* contorno do passivo de UM item (para a parede de destaque): segmentos de borda entre texels de dentro e de fora,
   juntos em trechos retos. Devolve { segs: [[x0,z0,x1,z1]...] (m), truncado } com no máximo maxSegs (os mais longos). */
export function bordaPassivo(saida, item, maxSegs) {
  var n = saida.n, r = saida.rgba, meia = saida.lado / 2, m = saida.lado / n, car = item.carIdx;
  var bit = item.tipo === TIPO_APP ? BITS_A.APP_CIC : BITS_A.RL_CIC;
  function dentro(i, j) {
    if (i < 0 || j < 0 || i >= n || j >= n) return false;
    var p = (j * n + i) * 4;
    return r[p] === car && (r[p + 3] & bit) !== 0;
  }
  var horiz = new Map(), vert = new Map(); // linha da grade -> índices de coluna (ou linha) das arestas
  function adiciona(mapa, chave, v) { var l = mapa.get(chave); if (!l) { l = []; mapa.set(chave, l); } l.push(v); }
  for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
    if (!dentro(i, j)) continue;
    if (!dentro(i, j - 1)) adiciona(horiz, j, i);
    if (!dentro(i, j + 1)) adiciona(horiz, j + 1, i);
    if (!dentro(i - 1, j)) adiciona(vert, i, j);
    if (!dentro(i + 1, j)) adiciona(vert, i + 1, j);
  }
  var segs = [];
  function junta(mapa, eixoFixo, fixo) {
    mapa.forEach(function (lista, chave) {
      lista.sort(function (a, b) { return a - b; });
      var k = 0;
      while (k < lista.length) {
        var ini = lista[k], fim = ini;
        while (k + 1 < lista.length && lista[k + 1] === fim + 1) { k++; fim = lista[k]; }
        var a = -meia + ini * m, b = -meia + (fim + 1) * m, c = -meia + chave * m;
        segs.push(eixoFixo === 'z' ? [a, c, b, c] : [c, a, c, b]);
        k++;
      }
    });
  }
  junta(horiz, 'z'); junta(vert, 'x');
  var truncado = segs.length > maxSegs;
  if (truncado) {
    segs.sort(function (p, q) { return Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]); });
    segs.length = maxSegs;
  }
  return { segs: segs, truncado: truncado };
}
