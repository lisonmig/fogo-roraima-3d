/* gl/licenca_logica.js — textos do painel "Licenças de fogo (FEMARH)" (PURO: sem WebGL, testável em Node).
   Todo texto leva MEDIDO ou ESTIMADO. "Não é acusação" e "indício" ficam aqui. */
export var ROTULO_CLASSE = {
  a: 'fogo dentro do prazo',
  b: 'fogo fora do prazo (indício)',
  c: 'sem fogo detectado',
  d: 'sem dado de satélite no período',
  e: 'cobertura parcial no prazo'
};

/* data ISO (AAAA-MM-DD) → dd/mm/aaaa; vazia vira traço */
export function dataBr(iso) {
  var p = String(iso || '').split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : '—';
}

/* por ano: quantas autorizações não têm dado de satélite no prazo */
export function textoSemDado(dados) {
  var res = (dados && dados.resumo_por_ano) || {};
  var partes = Object.keys(res).filter(function (a) { return res[a].d > 0; }).map(function (a) {
    return a + ' ' + res[a].d + '/' + res[a].total;
  });
  return partes.length ? 'Sem dado no prazo (ano: sem dado / total): ' + partes.join(', ') + '.' : 'Todas as autorizações têm dado de satélite.';
}

/* linhas de texto do rodapé do painel (na ordem de exibição) */
export function linhasLicenca(dados) {
  var cob = (dados && dados.cobertura_fogo) || {};
  var jan = (dados && dados.janela_checagem) || {};
  return [
    'Fogo INPE medido: ' + dataBr(cob.inicio) + ' a ' + dataBr(cob.fim) + ' (hora de Boa Vista).',
    textoSemDado(dados),
    'Ponto e área da autorização: MEDIDO (registro FEMARH).',
    'Círculo: ESTIMADO (raio pela área declarada).',
    'Fogo fora do prazo: checado de ' + (jan.dias_antes || 0) + ' dias antes a ' + (jan.dias_depois || 0) + ' dias depois.',
    'Cruzamento com fogo: indício, ESTIMADO. Não é acusação.'
  ];
}
