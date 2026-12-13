/* nivel_ana.js — o NÍVEL DA ÁGUA do mundo ligado às réguas da ANA (Agência Nacional de Águas, HidroWeb/telemetria).
   MEDIDO: a cota (cm) da régua mais próxima da área, dia a dia no ano hidrológico (série que o site já publica em
   seca.json), e a faixa histórica daquela data (10% mais baixos, mediana, 10% mais altos) e o recorde de seca.
   ESTIMADO: os igarapés da área respondem como o rio da régua. A posição da cota na faixa histórica da data
   (0 = recorde de seca, 0,25 = 10% mais baixos, 0,5 = normal, 0,85 = 10% mais altos, 1 = cheia grande) muda a
   largura da água nos igarapés, o tamanho do brejo e da baixada úmida (hidro.js) e seca o leito dos mais finos.
   A régua fica longe (dezenas de km, outra bacia às vezes): é um indicador regional, não a medida do igarapé.
   Puro (sem DOM): usado no navegador (mundo) e no Node (gera_ana.mjs, teste_ana.mjs). */

var RAIO_TERRA_KM = 6371;
var DIA_MS = 86400000;
/* pontos da escala relativa: recorde de seca, 10% mais baixos, mediana, 10% mais altos */
var ESCALA = [[0, 0], [0.25, 1], [0.5, 2], [0.85, 3]];

/** distância em km (haversine) */
export function distanciaKm(lat1, lon1, lat2, lon2) {
  var g = Math.PI / 180, dLa = (lat2 - lat1) * g, dLo = (lon2 - lon1) * g;
  var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(lat1 * g) * Math.cos(lat2 * g) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * RAIO_TERRA_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** régua com dados mais perto do ponto; null se nenhuma tiver série */
export function estacaoProxima(estacoes, lat, lon) {
  var melhor = null;
  (estacoes || []).forEach(function (s) {
    if (!s || s.noData || !s.band || !s.cur || !isFinite(s.lat) || !isFinite(s.lon)) return;
    var km = distanciaKm(lat, lon, s.lat, s.lon);
    if (!melhor || km < melhor.km) melhor = { st: s, km: km };
  });
  return melhor;
}

/** dia do ano hidrológico (0 = hy0, AAAA-MM-DD) para uma data AAAA-MM-DD */
export function diaHidro(hy0, dataISO) {
  var a = Date.parse(hy0 + 'T00:00:00Z'), b = Date.parse(String(dataISO).slice(0, 10) + 'T00:00:00Z');
  if (!isFinite(a) || !isFinite(b)) return null;
  return Math.round((b - a) / DIA_MS);
}

/**
 * Cota MEDIDA no dia: valor diário da série; sem ele (dia depois da série), a última leitura.
 * @returns {{cm:number, dia:number, fonte:string}|null}
 */
export function leituraNoDia(st, dia) {
  if (!st || dia == null || dia < 0) return null;
  var c = st.cur || [];
  if (dia < c.length && isFinite(c[dia]) && c[dia] !== null) return { cm: c[dia], dia: dia, fonte: 'média diária da série ANA' };
  if (st.last && isFinite(st.last.cm) && dia >= c.length - 1) return { cm: st.last.cm, dia: c.length - 1, fonte: 'última leitura ANA (' + st.last.t + ')' };
  return null;
}

/**
 * Posição da cota na faixa histórica da data: 0 = recorde de seca ... 0,5 = mediana ... 1 = cheia grande.
 * @param {number} cm  @param {{p10:number, med:number, p90:number}} faixa do dia  @param {number} recorde cm (seca)
 */
export function nivelRelativo(cm, faixa, recorde) {
  if (!isFinite(cm) || !faixa) return null;
  var p10 = faixa.p10, med = faixa.med, p90 = faixa.p90, rec = isFinite(recorde) ? Math.min(recorde, p10) : p10 - (med - p10);
  var pts = [rec, p10, med, p90], i;
  if (cm <= pts[0]) return 0;
  for (i = 0; i < 3; i++) if (cm <= pts[i + 1]) {
    var t = (cm - pts[i]) / Math.max(1e-6, pts[i + 1] - pts[i]);
    return ESCALA[i][0] + (ESCALA[i + 1][0] - ESCALA[i][0]) * t;
  }
  var acima = (cm - p90) / Math.max(1e-6, p90 - med); // acima dos 10% mais altos: até 1 numa distância igual à de p90 à mediana
  return Math.min(1, 0.85 + 0.15 * acima);
}

/** palavras simples para a posição relativa */
export function classeNivel(rel) {
  if (rel == null) return 'sem dado';
  if (rel < 0.12) return 'seca extrema';
  if (rel < 0.3) return 'seca forte';
  if (rel < 0.42) return 'abaixo do normal';
  if (rel <= 0.65) return 'normal para a data';
  if (rel <= 0.85) return 'acima do normal';
  return 'cheia';
}

/**
 * O que o nível faz nos igarapés da área (ESTIMADO). rel null = sem régua: valores de sempre.
 * O leito, o brejo e as plantas ficam onde sempre estão (buriti e mata ciliar são de muitos anos, não do dia):
 * a régua só muda a água dentro do leito e a cor do chão das baixadas (progs_terreno.js, uNivel).
 * @returns {{limAgua:number, limAgua2:number, leitoExposto:number, chaoUmido:number, leitoSeco:number}}
 *   limAgua..limAgua2: faixa do canal R da máscara onde a lâmina aparece (normal 0,3..0,6; seca: só o meio do leito;
 *     cheia: abaixo de 0,3, a água entra no brejo das baixadas);
 *   leitoExposto: 0..1, quanto do leito (areia e lama) fica à mostra;
 *   chaoUmido: 0..1, umidade do chão das baixadas (1 = normal);
 *   leitoSeco: igarapé do mapa mais fino que isso (m) para de correr (só leito, sem lâmina).
 */
export function efeitoNoIgarape(rel) {
  if (rel == null) return { limAgua: 0.3, limAgua2: 0.6, leitoExposto: 0, chaoUmido: 1, leitoSeco: 0 };
  var r = Math.max(0, Math.min(1, rel));
  var lim = r < 0.3 ? 0.55 + 0.1 * (1 - r / 0.3) : 0.3 + 0.25 * (1 - suave(0.3, 0.5, r)) - 0.08 * suave(0.7, 1, r);
  return {
    limAgua: lim,
    limAgua2: Math.min(0.78, lim + 0.3 - 0.4 * Math.max(0, lim - 0.3)),
    leitoExposto: 1 - suave(0.2, 0.5, r),
    chaoUmido: 0.35 + 0.65 * suave(0, 0.5, r),
    leitoSeco: r < 0.3 ? 4.5 * (1 - r / 0.3) : 0 // na seca forte os igarapés finos param de correr
  };
}
function suave(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/**
 * Resumo para a área numa data: régua, cota medida, faixa da data e efeito estimado.
 * @param {object} ana conteúdo de dados/<id>/ana.json (gera_ana.mjs)
 * @param {string} dataISO AAAA-MM-DD (data do incêndio ou hoje)
 * @returns {object|null}
 */
export function resumoAna(ana, dataISO) {
  if (!ana || !ana.estacao || !ana.band) return null;
  var dia = diaHidro(ana.hy0, dataISO);
  if (dia == null || dia < 0 || dia >= ana.band.med.length) return null;
  var l = leituraNoDia({ cur: ana.cur, last: ana.last }, dia);
  var faixa = { p10: ana.band.p10[dia], med: ana.band.med[dia], p90: ana.band.p90[dia] };
  if (!l || !isFinite(faixa.med)) return null;
  var rel = nivelRelativo(l.cm, faixa, ana.record && ana.record.cm);
  return {
    codigo: ana.estacao.code, nome: ana.estacao.name, rio: ana.estacao.river, km: ana.estacao.km,
    data: String(dataISO).slice(0, 10), dia: dia, cm: l.cm, fonteCota: l.fonte, faixa: faixa, recorde: ana.record,
    rel: rel, classe: classeNivel(rel), efeito: efeitoNoIgarape(rel)
  };
}

/** uma frase para o painel "medido × estimado" */
export function textoAna(r) {
  if (!r) return 'Nível da água: sem régua da ANA para esta área (largura dos igarapés pelo mapa, sem ajuste).';
  var d = r.data.slice(8, 10) + '/' + r.data.slice(5, 7) + '/' + r.data.slice(0, 4);
  return 'NÍVEL DA ÁGUA — MEDIDO (ANA, régua ' + r.codigo + ', ' + r.rio + ' em ' + r.nome + ', a ' + Math.round(r.km) + ' km): ' +
    fmt(r.cm) + ' cm em ' + d + '; normal para a data ' + fmt(r.faixa.med) + ' cm (10% mais baixos: ' + fmt(r.faixa.p10) + ' cm; recorde de seca: ' +
    fmt(r.recorde && r.recorde.cm) + ' cm). Situação: ' + r.classe + '. ESTIMADO: os igarapés da área seguem essa régua (' + efeitoTexto(r.efeito) + '; o leito, o brejo e as plantas ficam onde sempre estão).';
}
function efeitoTexto(e) {
  var p = [];
  if (e.leitoExposto > 0.05) p.push('água só no meio do leito, com areia e lama à mostra');
  if (e.leitoSeco > 0) p.push('igarapés com menos de ' + e.leitoSeco.toFixed(1).replace('.', ',') + ' m de largura sem água correndo');
  if (e.chaoUmido < 0.95) p.push('chão das baixadas com ' + Math.round(e.chaoUmido * 100) + '% da umidade normal');
  if (e.limAgua < 0.29) p.push('água subindo para o brejo das baixadas');
  return p.length ? p.join(', ') : 'água na largura do mapa';
}
function fmt(v) { return isFinite(v) ? (Math.round(v * 10) / 10).toString().replace('.', ',') : '?'; }
