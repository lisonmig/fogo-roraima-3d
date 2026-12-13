/* gl/embargo_logica.js — parte PURA da "fita de embargo" (sem WebGL, testável em Node).
   Cada embargo do IBAMA (polígono MEDIDO, registro público) ganha uma fita zebra em volta, em postes.
   Um evento (foco INPE, alerta DETER ou cicatriz INPE) rompe a fita se cai DENTRO do polígono e tem data
   ESTRITAMENTE depois do dia do embargo e, se houver data de desembargo, ESTRITAMENTE antes dela.
   Dia = dia de Roraima (UTC-4); o foco chega em UTC e é convertido antes de comparar.
   Embargo encerrado (situação não ativa e sem data de desembargo) não é avaliado. Sem data válida, não é avaliado.
   Quebra = "possível descumprimento" (indício, ESTIMADO). Sem quebra, texto MEDIDO. Nenhum nome, CPF ou CNPJ entra aqui. */

export var RAIO_PONTO_M = 50;           // embargo só com ponto: círculo deste raio (ESTIMADO)
export var PASSO_POSTE_M = 25;          // passo mínimo entre postes
export var MAX_POSTES_ANEL = 120;       // um anel nunca tem mais que isto de postes (passo cresce se preciso)
export var TOL_SIMPLIFICA_M = 5;        // Douglas-Peucker antes de amostrar: tira vértices sem forma
export var TRI_EMBARGO_MAX = 3000;      // teto global de triângulos da fita (aumenta o passo se passar)
export var RAIO_QUEBRA_M = 15;          // a quebra abre 15 m para cada lado do ponto do evento
export var PASSO_ESCALA_M = 40;         // amostra da cicatriz dentro do polígono
export var ORGAO = 'IBAMA';
export var FLOATS_VERTICE_EMBARGO = 9;  // aP (3), aA = (nx, nz, t, lado) (4), aS = (distância, tipo) (2)
export var DESLOCAMENTO_RORAIMA_H = -4; // UTC-4

const DATA_ISO = /^\d{4}-\d{2}-\d{2}/;

/* data ISO (AAAA-MM-DD) → dd/mm/aaaa. Entrada inválida vira "data n/d" */
export function dataBR(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : 'data n/d';
}

/* dia de Roraima (AAAA-MM-DD) de um instante UTC "AAAA-MM-DDTHH:MMZ". Inválido vira '' */
export function diaRoraima(hora_utc) {
  var t = Date.parse(String(hora_utc || ''));
  if (!Number.isFinite(t)) return '';
  return new Date(t + DESLOCAMENTO_RORAIMA_H * 3600000).toISOString().slice(0, 10);
}

/* ponto de anel [x0,z0,...] → pares; o último ponto repetido do primeiro é removido (anel fechado) */
export function anelParaPontos(anel) {
  var pts = [];
  for (var i = 0; i + 1 < anel.length; i += 2) pts.push([anel[i], anel[i + 1]]);
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  return pts;
}

function caixaDosAneis(aneis) {
  var c = [Infinity, Infinity, -Infinity, -Infinity];
  aneis.forEach(function (pts) {
    pts.forEach(function (p) {
      c[0] = Math.min(c[0], p[0]); c[1] = Math.min(c[1], p[1]);
      c[2] = Math.max(c[2], p[0]); c[3] = Math.max(c[3], p[1]);
    });
  });
  return c;
}

/* ponto dentro de um anel (paridade) */
function dentroDoAnel(x, z, pts) {
  var dentro = false;
  for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    var xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) dentro = !dentro;
  }
  return dentro;
}

/* ponto dentro de qualquer anel (paridade entre anéis) */
export function dentroDeAneis(x, z, aneis) {
  var dentro = false;
  aneis.forEach(function (pts) { if (dentroDoAnel(x, z, pts)) dentro = !dentro; });
  return dentro;
}

function orientacao(p, q, r) {
  return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
}

function segmentosSeCruzam(p1, p2, p3, p4) {
  var d1 = orientacao(p3, p4, p1), d2 = orientacao(p3, p4, p2), d3 = orientacao(p1, p2, p3), d4 = orientacao(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/* dois conjuntos de anéis se tocam: algum vértice de um dentro do outro, ou arestas que se cruzam */
export function aneisSeTocam(A, B) {
  for (var a = 0; a < A.length; a++) for (var i = 0; i < A[a].length; i++) if (dentroDeAneis(A[a][i][0], A[a][i][1], B)) return true;
  for (var b = 0; b < B.length; b++) for (var j = 0; j < B[b].length; j++) if (dentroDeAneis(B[b][j][0], B[b][j][1], A)) return true;
  for (var p = 0; p < A.length; p++) for (var u = 0; u < A[p].length; u++) {
    var a1 = A[p][u], a2 = A[p][(u + 1) % A[p].length];
    for (var q = 0; q < B.length; q++) for (var v = 0; v < B[q].length; v++) {
      if (segmentosSeCruzam(a1, a2, B[q][v], B[q][(v + 1) % B[q].length])) return true;
    }
  }
  return false;
}

/* círculo de RAIO_PONTO_M em volta de um ponto (24 lados) */
function circulo(x, z) {
  var pts = [];
  for (var i = 0; i < 24; i++) {
    var a = i / 24 * Math.PI * 2;
    pts.push([x + Math.cos(a) * RAIO_PONTO_M, z + Math.sin(a) * RAIO_PONTO_M]);
  }
  return pts;
}

/* embargos do camadas.json: [{id, data, dataBR, situacao, desembargo, tipoArea, ha, aneis, caixa, ponto, estimado}].
   Sem polígono e sem ponto, o registro é descartado. ponto != null → aneis é o círculo (ESTIMADO) */
export function embargosDeCamadas(camadas) {
  var saida = [];
  ((camadas && camadas.embargo) || []).forEach(function (it) {
    var aneis = (it.aneis || []).map(anelParaPontos).filter(function (p) { return p.length >= 3; }), ponto = null;
    if (!aneis.length && Array.isArray(it.ponto) && it.ponto.length === 2) {
      ponto = [it.ponto[0], it.ponto[1]];
      aneis = [circulo(ponto[0], ponto[1])];
    }
    if (!aneis.length) return;
    saida.push({
      id: saida.length, data: String(it.data || ''), dataBR: dataBR(it.data), situacao: String(it.situacao || 'n/d'),
      desembargo: String(it.data_desembargo || ''), tipoArea: String(it.tipo_area || 'n/d'), ha: Number(it.ha) || 0,
      aneis: aneis, caixa: caixaDosAneis(aneis), ponto: ponto, estimado: ponto !== null
    });
  });
  return saida;
}

function centroDos(aneis) {
  var sx = 0, sz = 0, n = 0;
  aneis.forEach(function (pts) { pts.forEach(function (p) { sx += p[0]; sz += p[1]; n++; }); });
  return n ? [sx / n, sz / n] : [0, 0];
}

/* eventos com dia: focos (hora_utc → dia de Roraima), alertas DETER (polígono, dia) e a cicatriz INPE (d0) */
export function eventosDeCamadas(camadas, area) {
  var eventos = [];
  ((area && area.focos) || []).forEach(function (f) {
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.z) || !f.hora_utc) return;
    var dia = diaRoraima(f.hora_utc);
    if (dia) eventos.push({ tipo: 'foco de fogo (INPE)', data: dia, x: f.x, z: f.z });
  });
  ((camadas && camadas.deter) || []).forEach(function (d) {
    var aneis = (d.aneis || []).map(anelParaPontos).filter(function (p) { return p.length >= 3; });
    if (!aneis.length || !DATA_ISO.test(String(d.data || ''))) return;
    var c = centroDos(aneis);
    eventos.push({ tipo: 'alerta DETER', data: String(d.data).slice(0, 10), x: c[0], z: c[1], aneis: aneis });
  });
  if (area && area.evento && DATA_ISO.test(String(area.evento.d0 || ''))) {
    eventos.push({ tipo: 'fogo (cicatriz INPE)', data: String(area.evento.d0).slice(0, 10), x: null, z: null, cicatriz: true });
  }
  return eventos;
}

/* o evento toca o embargo? Devolve um ponto (x, z) para marcar a quebra, ou null.
   Foco: ponto dentro. DETER: interseção real (vértice dentro, ou arestas que se cruzam). Cicatriz: amostra de 40 m */
function eventoDentro(ev, emb, queimadoEm) {
  if (ev.cicatriz) {
    if (!queimadoEm) return null;
    var c = emb.caixa, sx = 0, sz = 0, n = 0;
    for (var x = c[0] + PASSO_ESCALA_M / 2; x < c[2]; x += PASSO_ESCALA_M) {
      for (var z = c[1] + PASSO_ESCALA_M / 2; z < c[3]; z += PASSO_ESCALA_M) {
        if (dentroDeAneis(x, z, emb.aneis) && queimadoEm(x, z)) { sx += x; sz += z; n++; }
      }
    }
    return n ? { x: sx / n, z: sz / n } : null;
  }
  if (ev.aneis) return aneisSeTocam(ev.aneis, emb.aneis) ? { x: ev.x, z: ev.z } : null;
  return dentroDeAneis(ev.x, ev.z, emb.aneis) ? { x: ev.x, z: ev.z } : null;
}

/* avaliação. Ordem: sem data válida → não avaliado; encerrado (não ativo e sem desembargo) → não avaliado.
   Rompido se algum evento tocar o embargo com dia ESTRITAMENTE depois do embargo e, se houver desembargo,
   ESTRITAMENTE antes dele. Devolve o evento mais cedo (onde a fita quebra) */
export function avaliaEmbargo(emb, eventos, queimadoEm) {
  if (!DATA_ISO.test(emb.data)) return { rompido: false, semData: true, encerrado: false, evento: null, total: 0 };
  var ativo = /ativ/i.test(emb.situacao);
  if (!ativo && !DATA_ISO.test(emb.desembargo)) return { rompido: false, semData: false, encerrado: true, evento: null, total: 0 };
  var fim = DATA_ISO.test(emb.desembargo) ? emb.desembargo.slice(0, 10) : null;
  var achados = [];
  eventos.forEach(function (ev) {
    if (!(ev.data > emb.data.slice(0, 10))) return;
    if (fim && !(ev.data < fim)) return;
    var p = eventoDentro(ev, emb, queimadoEm);
    if (p) achados.push({ tipo: ev.tipo, data: ev.data, x: p.x, z: p.z });
  });
  achados.sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
  return { rompido: achados.length > 0, semData: false, encerrado: false, evento: achados[0] || null, total: achados.length };
}

/* texto do embargo. MEDIDO (polígono e data) ou ESTIMADO (quebra, círculo). "indício" em todo texto avaliado */
export function textoEmbargo(emb, aval) {
  var sufixo = emb.estimado ? ' · ponto do registro: círculo de 50 m (ESTIMADO)' : '';
  if (aval.semData) return 'embargo sem data: não avaliado' + sufixo;
  if (aval.encerrado) return 'embargo encerrado (' + emb.dataBR + ', ' + ORGAO + ') — MEDIDO, registro público' + sufixo;
  if (aval.rompido) {
    return 'possível descumprimento — embargo ' + emb.dataBR + ' (' + ORGAO + ') · ' + aval.evento.tipo + ' ' +
      dataBR(aval.evento.data) + ' (indício, ESTIMADO)' + sufixo;
  }
  return 'embargo ' + emb.dataBR + ' (' + ORGAO + ') — MEDIDO, registro público. Sem fogo ou alerta após a data dentro dele (indício, ESTIMADO)' + sufixo;
}

/* chips do painel de legendas do embargo */
export var LEGENDA_EMBARGO = [
  { cor: '#ffcc0d', linha: 'fita amarela e preta: embargo do IBAMA (MEDIDO, registro público)' },
  { cor: '#eb1f1a', linha: 'pontas vermelhas: fogo ou alerta depois da data, dentro do polígono (indício, ESTIMADO)' }
];

/* linhas do painel (máximo 4). Sem embargo, diz isso; com mais de um, numera */
export function linhasEmbargo(lista, avaliacoes) {
  if (!lista.length) return ['Sem embargo nesta área (registro do IBAMA).'];
  var linhas = [];
  lista.forEach(function (emb, i) { linhas.push((lista.length > 1 ? '(' + (i + 1) + '/' + lista.length + ') ' : '') + textoEmbargo(emb, avaliacoes[i])); });
  return linhas.slice(0, 4);
}

/* anéis de planos [x0, z0, x1, z1, ...] (formato do camadas.json e do area.json) → listas de pontos */
export function aneisDePlanos(lista) {
  return (lista || []).map(anelParaPontos).filter(function (p) { return p.length >= 3; });
}

/* distância de um ponto a um segmento */
function distSegmento(p, a, b) {
  var dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

/* Douglas-Peucker num polilinha aberta (pontos entre i e j) */
function dpAberto(pts, tol) {
  if (pts.length < 3) return pts.slice();
  var dmax = 0, k = 0;
  for (var i = 1; i < pts.length - 1; i++) {
    var d = distSegmento(pts[i], pts[0], pts[pts.length - 1]);
    if (d > dmax) { dmax = d; k = i; }
  }
  if (dmax <= tol) return [pts[0], pts[pts.length - 1]];
  var esq = dpAberto(pts.slice(0, k + 1), tol), dir = dpAberto(pts.slice(k), tol);
  return esq.concat(dir.slice(1));
}

/* simplifica um anel fechado: parte do ponto mais longe do primeiro e aplica DP nas duas metades */
export function simplificaAnel(pts, tol) {
  if (pts.length < 4) return pts.slice();
  var k = 1, dm = -1;
  for (var i = 1; i < pts.length; i++) {
    var d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > dm) { dm = d; k = i; }
  }
  var a = dpAberto(pts.slice(0, k + 1), tol), b = dpAberto(pts.slice(k).concat([pts[0]]), tol);
  return a.concat(b.slice(1, -1));
}

/* reamostra a volta fechada a cada `passo` metros */
export function resampleia(anel, passo) {
  var pts = [];
  for (var i = 0; i < anel.length; i++) {
    var a = anel[i], b = anel[(i + 1) % anel.length], c = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(c / passo));
    for (var k = 0; k < m; k++) pts.push([a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m]);
  }
  return pts;
}

function perimetroDe(pts) {
  var s = 0;
  for (var i = 0; i < pts.length; i++) s += Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]);
  return s;
}

/* intervalo da quebra ao longo do perímetro: [inicio, inicio + comp) em metros, módulo L */
function intervaloDaQuebra(pts, seg, L, ev) {
  var melhor = 0, dm = Infinity;
  pts.forEach(function (p, i) { var d = Math.hypot(p[0] - ev.x, p[1] - ev.z); if (d < dm) { dm = d; melhor = i; } });
  return { inicio: (seg[melhor] - RAIO_QUEBRA_M + L) % L, comp: 2 * RAIO_QUEBRA_M };
}

function dentroDoIntervalo(s, q, L) {
  return ((s - q.inicio) % L + L) % L <= q.comp;
}

/* vértice: posição (chão), normal horizontal (nx, nz), t (0 base, 1 topo), lado (±1), distância, tipo (0 fita, 1 poste, 2 ponta) */
function vertice(PD, altura, p, nx, nz, t, lado, s, tipo) {
  PD.push(p[0], altura(p[0], p[1]), p[1], nx, nz, t, lado, s, tipo);
}

/* fita entre a e b: duas faces (lado −1 e +1), 4 triângulos. Devolve os triângulos */
function fitaEntre(PD, altura, a, b, nx, nz, sA, sB) {
  [-1, 1].forEach(function (lado) {
    vertice(PD, altura, a, nx, nz, 0, lado, sA, 0); vertice(PD, altura, a, nx, nz, 1, lado, sA, 0); vertice(PD, altura, b, nx, nz, 1, lado, sB, 0);
    vertice(PD, altura, a, nx, nz, 0, lado, sA, 0); vertice(PD, altura, b, nx, nz, 1, lado, sB, 0); vertice(PD, altura, b, nx, nz, 0, lado, sB, 0);
  });
  return 4;
}

/* poste: faixa vertical de chão a topo, 1,2 m ao longo da tangente, uma face (2 triângulos) */
function posteEm(PD, altura, p, tx, tz, nx, nz, s, tipo) {
  var h = 0.6, a = [p[0] - tx * h, p[1] - tz * h], b = [p[0] + tx * h, p[1] + tz * h];
  vertice(PD, altura, a, nx, nz, 0, 1, s, tipo); vertice(PD, altura, a, nx, nz, 1, 1, s, tipo); vertice(PD, altura, b, nx, nz, 1, 1, s, tipo);
  vertice(PD, altura, a, nx, nz, 0, 1, s, tipo); vertice(PD, altura, b, nx, nz, 1, 1, s, tipo); vertice(PD, altura, b, nx, nz, 0, 1, s, tipo);
  return 2;
}

/* um anel: fitas e postes; com evento, a quebra no ponto mais perto dele. Devolve contagens */
function montaAnel(PD, altura, pts, evento) {
  var n = pts.length, seg = [], L = 0, tris = 0, trechos = 0, postes = 0;
  for (var i = 0; i < n; i++) { seg.push(L); L += Math.hypot(pts[(i + 1) % n][0] - pts[i][0], pts[(i + 1) % n][1] - pts[i][1]); }
  var quebra = evento ? intervaloDaQuebra(pts, seg, L, evento) : null;
  for (var j = 0; j < n; j++) {
    var a = pts[j], b = pts[(j + 1) % n], comp = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    var tx = (b[0] - a[0]) / comp, tz = (b[1] - a[1]) / comp, nx = -tz, nz = tx;
    var sA = seg[j], sB = sA + comp;
    if (!(quebra && dentroDoIntervalo(sA + comp / 2, quebra, L))) { tris += fitaEntre(PD, altura, a, b, nx, nz, sA, sB); trechos++; }
    if (quebra && dentroDoIntervalo(sA, quebra, L)) continue;
    var anterior = seg[(j - 1 + n) % n], proximo = seg[(j + 1) % n];
    var ponta = quebra && (dentroDoIntervalo(anterior, quebra, L) || dentroDoIntervalo(proximo, quebra, L));
    tris += posteEm(PD, altura, a, tx, tz, nx, nz, sA, ponta ? 2 : 1); postes++;
  }
  return { tris: tris, trechos: trechos, postes: postes, quebra: !!quebra };
}

/* índice do anel mais perto do evento (só se o embargo está rompido); -1 sem quebra */
function anelDoEvento(aneisPts, aval) {
  if (!aval.rompido || !aval.evento) return -1;
  var melhor = -1, dm = Infinity;
  aneisPts.forEach(function (pts, i) {
    pts.forEach(function (p) { var d = Math.hypot(p[0] - aval.evento.x, p[1] - aval.evento.z); if (d < dm) { dm = d; melhor = i; } });
  });
  return melhor;
}

/* passo de amostragem de um anel: PASSO_POSTE_M, ou maior se o anel passaria de MAX_POSTES_ANEL postes; × fator */
function passoDoAnel(pts, fator) {
  var base = Math.max(PASSO_POSTE_M, perimetroDe(pts) / MAX_POSTES_ANEL);
  return base * fator;
}

/* geometria de todas as fitas: TODOS os anéis de cada embargo (simplificados por DP e reamostrados).
   Se passar de TRI_EMBARGO_MAX, o passo cresce e refaz. Devolve { PD, nVert, tris, quebras, postes, trechos, fator } */
export function montaGeometriaEmbargos(lista, avaliacoes, altura, opcoes) {
  var fator = opcoes && opcoes.fator ? opcoes.fator : 1;
  var PD = [], tris = 0, quebras = 0, postes = 0, trechos = 0;
  lista.forEach(function (emb, k) {
    var aval = avaliacoes[k];
    var simples = emb.aneis.map(function (r) { return simplificaAnel(r, TOL_SIMPLIFICA_M); });
    var aneisPts = simples.map(function (r) { return resampleia(r, passoDoAnel(r, fator)); });
    var anelQuebrado = anelDoEvento(aneisPts, aval);
    aneisPts.forEach(function (pts, ri) {
      var r = montaAnel(PD, altura, pts, ri === anelQuebrado ? aval.evento : null);
      tris += r.tris; trechos += r.trechos; postes += r.postes;
      if (r.quebra) quebras++;
    });
  });
  if (tris > TRI_EMBARGO_MAX && fator < 64) return montaGeometriaEmbargos(lista, avaliacoes, altura, { fator: fator * Math.ceil(tris / TRI_EMBARGO_MAX * 1.05) });
  return { PD: new Float32Array(PD), nVert: PD.length / FLOATS_VERTICE_EMBARGO, tris: tris, quebras: quebras, postes: postes, trechos: trechos, fator: fator };
}
