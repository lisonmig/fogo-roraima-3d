/* origem.js — "De onde veio isto?": linhas do cartão que aparece ao tocar no chão. PURO (roda no Node; sem DOM).
   Cada linha leva o selo MEDIDO, ESTIMADO ou ILUSTRAÇÃO, a fonte, a data, a licença curta e a incerteza.
   Só código CAR, situação e áreas: nenhum nome de dono entra aqui. Números e regras: camadas.js. */
import { BITS_G, BITS_A, CELULA_M, TABELA_MULTA } from './camadas.js';
import { fmtHa, fmtReais, NOTA_CALCULO, AVISO_PASSIVO, TIPO_APP } from './passivos.js';
import { estadoDaAnalise, resumoCars } from './car_ponto.js';

export var SELO = { MEDIDO: 'MEDIDO', ESTIMADO: 'ESTIMADO', ILUSTRACAO: 'ILUSTRAÇÃO',
  CAR: 'MEDIDO (perímetro declarado, sem validação)', EMB: 'MEDIDO (polígono) ou ESTIMADO (círculo de 50 m)' };
export var NOME_CLASSE = ['mata', 'lavrado', 'vereda', 'água', 'sem dado'];
var METROS_POR_GRAU = 111320;
/* licença encurtada para o cartão (a completa fica em area.json / camadas.json) */
var LICENCA_CURTA = {
  'relevo': 'Copernicus, uso livre com atribuição',
  'classes e cor': 'Copernicus Sentinel, livre',
  'rios': 'ODbL 1.0 (OpenStreetMap)',
  'queimada e focos': 'dados abertos do INPE (citar a fonte)',
  'dossel e chao': 'CC BY 4.0, Meta & WRI'
};

/* x,z em metros (camadas.json: x = (lon - lon0) * 111320 * cos(lat0); z = -(lat - lat0) * 111320) -> lat, lon */
export function coordenadaLatLon(x, z, ref) {
  var lat = ref.lat0 - z / METROS_POR_GRAU;
  var lon = ref.lon0 + x / (METROS_POR_GRAU * Math.cos(ref.lat0 * Math.PI / 180));
  return { lat: lat, lon: lon };
}
function casa5(v) { return v.toFixed(5).replace('.', ','); }
function fonteDe(area, oQue) { return (area.fontes || []).find(function (f) { return f.o_que === oQue; }) || null; }
function linha(nome, selo, fonte, data, licenca, incerteza, detalhe) {
  return { nome: nome, selo: selo, fonte: fonte, data: data, licenca: licenca, incerteza: incerteza, detalhe: detalhe || '' };
}

/* e = { consulta (consultaPonto), classe (índice 0..4), x, z, area, camadasJson, malha } -> { titulo, selo, coord, linhas } */
export function montaOrigem(e) {
  var q = e.consulta || {}, g = q.g || 0, a = q.a || 0, area = e.area || {}, cj = e.camadasJson || {};
  var fontes = cj.fontes || {}, ref = cj.referencia || { lat0: area.lat, lon0: area.lon };
  var ll = coordenadaLatLon(e.x, e.z, ref), linhas = [], nomeChao = NOME_CLASSE[e.classe] || 'sem dado';
  var relevo = (area.avisos || []).filter(function (s) { return /^Relevo/.test(s); })[0] || '';
  var rios = fonteDe(area, 'rios'), focos = fonteDe(area, 'queimada e focos');
  var gerado = cj.gerado ? 'arquivo de ' + cj.gerado : 'não informada';

  linhas.push(linha('Relevo', SELO.MEDIDO, 'Copernicus GLO-30 (modelo de superfície)', (fonteDe(area, 'relevo') || {}).data || 'não informada',
    LICENCA_CURTA.relevo, (relevo.split('. ')[0] || 'erro de alguns metros').replace(/\.$/, '') + '.', 'altura do terreno'));
  if (g & BITS_G.CIC) linhas.push(linha('Cicatriz do fogo', SELO.MEDIDO, 'INPE, eventos e focos de satélite',
    (focos || {}).data || 'não informada', LICENCA_CURTA['queimada e focos'], 'contorno original do INPE; a grade de 4 m dá ±4 m'));
  var cars = e.cars || (q.car ? [{ cod: q.car.cod, areaHa: q.car.areaHa, situacao: q.car.situacao }].map(comAnalise) : []);
  if (cars.length) linhas.push(linha('Imóvel CAR', SELO.CAR, 'SICAR (perímetro e situação)', gerado, 'SICAR, situação autodeclarada',
    'autodeclarado pelo proprietário; perímetro sem validação de campo', resumoCars(cars).texto));
  if (g & BITS_G.APP) {
    var inf = (g & BITS_G.APP_INF) !== 0;
    linhas.push(linha('APP (margem de curso d\'água ou lago)', SELO.ESTIMADO,
      inf ? 'drenagem inferida do relevo (D8)' : 'rios do OpenStreetMap, largura pela máscara de água do Sentinel-2',
      inf ? gerado : ((rios || {}).data || 'não informada'), inf ? 'inferência do projeto' : LICENCA_CURTA.rios,
      'largura do rio ou área do lago; faixa contada na grade de 4 m (±4 m)' + (inf ? '; curso inferido do relevo: incerteza maior' : ''),
      'Lei 12.651/2012, art. 4º' + (a & BITS_A.APP_CIC ? ' · cicatriz dentro da faixa' : '')));
  }
  if (g & BITS_G.RL) linhas.push(linha('Reserva legal (mata do imóvel)', SELO.ESTIMADO, 'regra de cálculo do projeto', gerado,
    'regra da lei, sem mapa de RL', 'sem o mapa de RL declarado no SICAR; a regra decide a porcentagem',
    'Lei 12.651/2012, art. 12' + (a & BITS_A.RL_CIC ? ' · passivo: mata do imóvel abaixo do exigido' : '')));
  if (g & BITS_G.EMB) linhas.push(linha('Embargo ativo', SELO.EMB, 'IBAMA, termos de embargo (sem dados pessoais)', 'data não informada no arquivo',
    'dados públicos do IBAMA', 'sem polígono, o ponto vira um círculo de 50 m (ESTIMADO)'));
  if (a & BITS_A.PRODES) linhas.push(linha('PRODES (desmate)', SELO.MEDIDO, 'INPE, PRODES (TerraBrasilis)', 'ano ' + q.ano,
    'INPE, dados abertos', 'polígono do INPE; ano do desmate'));
  if (a & BITS_A.DETER) linhas.push(linha('DETER (alerta de desmate)', SELO.MEDIDO, 'INPE, DETER (TerraBrasilis)', 'ano ' + q.ano,
    'INPE, dados abertos', 'alerta por satélite; ano do alerta'));
  if (g & BITS_G.UC) linhas.push(linha('Unidade de conservação', SELO.MEDIDO, 'CNUC/MMA', 'agosto de 2025', 'dados públicos do MMA', 'limite oficial do CNUC'));
  if (g & BITS_G.TI) linhas.push(linha('Terra indígena', SELO.MEDIDO, 'FUNAI', 'data não informada no arquivo', 'dados públicos da FUNAI', 'limite oficial da FUNAI (só contexto)'));
  var cel = celulaDoPonto(e);
  if (cel && (a & (BITS_A.APP_CIC | BITS_A.RL_CIC))) linhas.push(linha('Célula de 1 ha com passivo', SELO.ESTIMADO, TABELA_MULTA[0].artigo + ' · ' + TABELA_MULTA[0].fonte, 'estimativa do projeto',
    'regra do projeto', 'contagem de texels de 4 m; mesma regra da APP e da RL',
    cel.appHa.toFixed(2).replace('.', ',') + ' ha de APP e ' + cel.rlHa.toFixed(2).replace('.', ',') + ' ha de RL nesta célula'));
  linhas.push(linha('Plantas, bichos e fogo desenhados', SELO.ILUSTRACAO, 'gerador do programa (sorteio determinístico)', 'não se aplica',
    'uso do projeto', 'posição e forma desenhadas pelo programa, guiadas pelos mapas'));
  return { titulo: 'Chão: ' + nomeChao, selo: SELO.ESTIMADO, coord: 'lat ' + casa5(ll.lat) + ' · lon ' + casa5(ll.lon), linhas: linhas,
    passivos: (e.passivos || []).map(blocoPassivo), cars: blocoCars(cars) };
}

function comAnalise(c) { var a = estadoDaAnalise(c.situacao); return { cod: c.cod, areaHa: c.areaHa, situacao: c.situacao, analise: a.codigo, rotulo: a.rotulo }; }

/* bloco "Imóveis CAR neste ponto": um item por imóvel (todos os sobrepostos), cada um com o estado da análise */
export function blocoCars(cars) {
  if (!cars.length) return null;
  return { titulo: resumoCars(cars).texto, selo: SELO.CAR, nota: 'perímetro de cada imóvel aparece no chão, no tamanho declarado',
    itens: cars.map(function (c) {
      return { cod: c.cod, analise: c.analise, rotulo: c.rotulo, texto: 'área declarada ' + fmtHa(c.areaHa || 0) + ' ha · situação no SICAR: ' + c.situacao };
    }) };
}

/* bloco do topo do cartão para um passivo tocado: { titulo, selo, car, calc, nota, aviso } (itens e multa vêm de passivos.js) */
export function blocoPassivo(p) {
  var it = p.item, tipo = it.tipo === TIPO_APP ? 'APP' : 'Reserva legal', m = p.multa;
  return { titulo: 'Passivo: ' + tipo + ' · ' + fmtHa(it.ha) + ' ha' + (p.maior ? ' · destaque: o maior' : ''), selo: SELO.ESTIMADO,
    car: it.carCod ? 'imóvel CAR ' + it.carCod + ' · situação: ' + it.situacao : 'fora de imóvel CAR (APP por drenagem, sem registro no SICAR)',
    calc: 'ceil(' + fmtHa(it.ha) + ' ha) = ' + m.haInteiro + ' ha × ' + fmtReais(m.valorHa) + ' = ' + fmtReais(m.valor) + ' (art. 58-A) · por item; não soma com o outro tipo',
    nota: m.nota, aviso: AVISO_PASSIVO };
}

/* célula de 1 ha que contém o ponto (ou null) */
function celulaDoPonto(e) {
  if (!e.malha || e.x == null) return null;
  var L = (e.area || {}).lado_m || 4000, ci = Math.floor((e.x + L / 2) / CELULA_M), cj = Math.floor((e.z + L / 2) / CELULA_M);
  return e.malha.celulas.filter(function (c) { return c.ci === ci && c.cj === cj; })[0] || null;
}
