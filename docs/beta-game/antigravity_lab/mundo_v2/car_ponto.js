/* car_ponto.js — todos os imóveis CAR que cobrem um ponto do chão, com a situação de análise de cada um.
   PURO (roda no Node; sem DOM). Entrada: a lista "car" de camadas.json ({ cod, area_ha, situacao, aneis }),
   cada anel em metros [x0, z0, x1, z1, ...]. A grade de camadas.js guarda só o primeiro imóvel de cada pixel;
   aqui o teste é no polígono declarado, então os imóveis sobrepostos aparecem todos, sem limite de quantidade.
   Só código, área e situação: nenhum nome de dono. */

/* situação do SICAR -> estado da análise (o texto original sempre vai junto no cartão) */
var ESTADOS = [
  { re: /cancelad/i, codigo: 'cancelado', rotulo: 'CANCELADO (não analisado)' },
  { re: /aguardando/i, codigo: 'aguardando', rotulo: 'NÃO ANALISADO (aguardando análise)' },
  { re: /em an[aá]lise/i, codigo: 'em_analise', rotulo: 'EM ANÁLISE' },
  { re: /analisad|regulariza/i, codigo: 'analisado', rotulo: 'ANALISADO' }
];
var SEM_INFO = { codigo: 'sem_info', rotulo: 'SEM INFORMAÇÃO DE ANÁLISE' };

/** @param {string} situacao @returns {{codigo: string, rotulo: string}} */
export function estadoDaAnalise(situacao) {
  var s = String(situacao || '');
  for (var i = 0; i < ESTADOS.length; i++) if (ESTADOS[i].re.test(s)) return { codigo: ESTADOS[i].codigo, rotulo: ESTADOS[i].rotulo };
  return { codigo: SEM_INFO.codigo, rotulo: SEM_INFO.rotulo };
}

/* par-ímpar: um anel que cruza o raio troca dentro/fora (buracos e partes do mesmo imóvel se resolvem juntos) */
function cruzamentos(anel, x, z) {
  var dentro = false, n = anel.length / 2;
  for (var i = 0, j = n - 1; i < n; j = i++) {
    var xi = anel[2 * i], zi = anel[2 * i + 1], xj = anel[2 * j], zj = anel[2 * j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** @returns {boolean} o ponto está dentro do imóvel (todos os anéis, regra par-ímpar) */
export function imovelCobre(car, x, z) {
  var dentro = false;
  (car.aneis || []).forEach(function (a) { if (a.length >= 6 && cruzamentos(a, x, z)) dentro = !dentro; });
  return dentro;
}

/** trechos do perímetro declarado: [[ax, az, bx, bz], ...] (cada anel fechado) */
export function segsDoImovel(car) {
  var segs = [];
  (car.aneis || []).forEach(function (a) {
    var n = a.length / 2;
    if (n < 3) return;
    for (var i = 0; i < n; i++) { var j = (i + 1) % n; segs.push([a[2 * i], a[2 * i + 1], a[2 * j], a[2 * j + 1]]); }
  });
  return segs;
}

/** todos os imóveis CAR no ponto (x, z), o maior primeiro */
export function carsNoPonto(lista, x, z) {
  return (lista || []).filter(function (c) { return imovelCobre(c, x, z); }).map(function (c) {
    var e = estadoDaAnalise(c.situacao);
    return { cod: c.cod, areaHa: c.area_ha, situacao: c.situacao || 'não informada', analise: e.codigo, rotulo: e.rotulo, segs: segsDoImovel(c) };
  }).sort(function (a, b) { return (b.areaHa || 0) - (a.areaHa || 0); });
}

/** contagem por estado, para o cabeçalho do cartão */
export function resumoCars(cars) {
  var c = { analisado: 0, em_analise: 0, aguardando: 0, cancelado: 0, sem_info: 0 };
  cars.forEach(function (it) { c[it.analise]++; });
  var partes = [c.analisado + ' analisado' + (c.analisado === 1 ? '' : 's'), c.em_analise + ' em análise',
    c.aguardando + ' aguardando análise'];
  if (c.cancelado) partes.push(c.cancelado + ' cancelado' + (c.cancelado === 1 ? '' : 's'));
  if (c.sem_info) partes.push(c.sem_info + ' sem informação');
  var n = cars.length;
  return { contagem: c, texto: n === 0 ? 'Nenhum imóvel CAR neste ponto' :
    n + (n === 1 ? ' imóvel CAR' : ' imóveis CAR') + ' neste ponto: ' + partes.join(' · ') };
}
