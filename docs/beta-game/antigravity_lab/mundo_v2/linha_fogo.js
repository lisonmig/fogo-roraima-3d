/* linha_fogo.js — regras da linha do tempo do fogo (Rever > Queimando). Sem DOM: testável no node.
   A fase 0..1 vai de 0 a `duracaoH` horas depois de focos_t0_utc. A HORA de cada ponto é ESTIMADA
   (modelo de propagação); a hora de cada foco de satélite é MEDIDA (INPE). Horas em Roraima (UTC-4). */

export var VELOCIDADES = [0.25, 0.5, 1, 2, 4, 8];
export var DURACAO_BASE_S = 45; // velocidade 1: o incêndio inteiro passa em 45 s de tela

var FUSO_RR_H = -4; // Roraima não tem horário de verão
var HORA_MS = 3600000;
var MINUTO_MS = 60000;
var TOLERANCIA_MARCA = 0.001;
var LIMITE_MIN_PARA_H = 120;
var MIN_INCENDIO_POR_S_TELA = 60 / DURACAO_BASE_S; // por velocidade 1 e por hora de duração do modelo

function limita(f) {
  var n = Number(f);
  if (!isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function dois(n) { return n < 10 ? '0' + n : '' + n; }

function horaRoraima(ms) {
  var d = new Date(ms + FUSO_RR_H * HORA_MS);
  return dois(d.getUTCHours()) + ':' + dois(d.getUTCMinutes());
}

/* fase nova depois de dtS segundos de tela na velocidade vel; nunca passa de 1 */
export function avancaFase(fase, dtS, vel) {
  var base = limita(fase), dt = Number(dtS), v = Number(vel);
  if (!(v > 0) || !(dt > 0)) return base;
  return Math.min(1, base + dt * v / DURACAO_BASE_S);
}

/* hora ESTIMADA da fase, em Roraima: { texto: 'DD/MM HH:MM', estimado: true }; null sem duração ou sem t0 válido */
export function horaDaFase(fase, t0utc, duracaoH) {
  var dur = Number(duracaoH), t0 = Date.parse(t0utc);
  if (!(dur > 0) || !isFinite(t0)) return null;
  var ms = Math.round((t0 + limita(fase) * dur * HORA_MS) / MINUTO_MS) * MINUTO_MS;
  var d = new Date(ms + FUSO_RR_H * HORA_MS);
  return { texto: dois(d.getUTCDate()) + '/' + dois(d.getUTCMonth() + 1) + ' ' + horaRoraima(ms), estimado: true };
}

function rotuloFoco(f) {
  var nome = f.sensor || f.sat || 'foco';
  var t = Date.parse(f.hora_utc);
  return isFinite(t) ? nome + ' ' + horaRoraima(t) : nome;
}

/* marcas dos focos de satélite (MEDIDO) na linha: só as que caem em 0..1, em ordem, sem repetir a mesma fase */
export function focosNaLinha(focos, duracaoH) {
  var dur = Number(duracaoH);
  if (!(dur > 0) || !Array.isArray(focos)) return [];
  var caem = [];
  focos.forEach(function (f) {
    if (!f || typeof f.t_h !== 'number' || !isFinite(f.t_h)) return;
    var fase = f.t_h / dur;
    if (fase < 0 || fase > 1) return;
    caem.push({ fase: fase, rotulo: rotuloFoco(f) });
  });
  caem.sort(function (a, b) { return a.fase - b.fase; });
  return caem.filter(function (m, i) { return i === 0 || Math.abs(m.fase - caem[i - 1].fase) > 1e-9; });
}

function faseDaMarca(m) {
  var v = m && typeof m === 'object' ? m.fase : m;
  return typeof v === 'number' && isFinite(v) ? v : null;
}

/* próxima (direcao +1) ou anterior (-1) marca de foco; sem marca nessa direção vai para 1 ou 0 */
export function passo(fase, marcas, direcao) {
  var atual = limita(fase), ache = (Array.isArray(marcas) ? marcas : []).map(faseDaMarca).filter(function (v) { return v !== null; });
  if (Number(direcao) < 0) {
    var antes = ache.filter(function (v) { return v < atual - TOLERANCIA_MARCA; });
    return antes.length ? Math.max.apply(null, antes) : 0;
  }
  var depois = ache.filter(function (v) { return v > atual + TOLERANCIA_MARCA; });
  return depois.length ? Math.min.apply(null, depois) : 1;
}

/* texto do ritmo: quanto tempo do incêndio passa em 1 s de tela */
export function textoRitmo(vel, duracaoH) {
  var dur = Number(duracaoH), v = Number(vel);
  if (!(dur > 0)) return vel + '×';
  var min = dur * v * MIN_INCENDIO_POR_S_TELA;
  return '1 s na tela ≈ ' + textoDuracao(min) + ' de incêndio';
}

function textoDuracao(min) {
  if (min < LIMITE_MIN_PARA_H) {
    var arred = Math.round(min);
    return arred > 0 ? arred + ' min' : '< 1 min';
  }
  return (min / 60).toFixed(1).replace('.', ',') + ' h';
}
