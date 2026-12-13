/* gl/fronteira_logica.js — parte PURA da "fronteira atravessada" (sem WebGL, testável em Node).
   A frente modelada (hora de chegada ESTIMADA, fogo.res) atravessa a divisa de um imóvel CAR, de uma UC
   ou de uma TI (limites MEDIDOS, registro público). Cada travessia vira uma seta achatada no chão.
   Regras:
   - a divisa de cada anel é amostrada a cada 20 m; em cada amostra, duas sondas (30 m de cada lado) dizem
     em que hora cada lado queimou. Conta só se os dois lados queimaram e a hora difere (≥ 1 min);
   - a travessia é uma ENTRADA: o lado que queimou depois cai dentro de um limite; o lado mais cedo é o
     limite de onde veio (ou "fora de imóveis mapeados");
   - divisa na borda da área (corte da área, não limite real) não conta;
   - a mesma divisa compartilhada por dois imóveis (ou dois anéis iguais) conta uma vez;
   - um trecho contínuo da divisa = uma travessia, marcada no ponto mais cedo;
   - TI é "território atingido", nunca "passivo".
   MEDIDO: limites (SICAR, CNUC, FUNAI). ESTIMADO: hora (modelo de propagação). */

export var PASSO_AMOSTRA_M = 20;      // espaçamento das amostras ao longo da divisa
export var DISTANCIA_SONDA_M = 30;    // cada sonda fica a 30 m da divisa, de cada lado
export var DT_MINIMO_H = 1 / 60;      // diferença mínima de hora entre os dois lados (1 min)
export var TOL_BORDA_M = 2;           // trecho a menos disto da borda da área é corte, não limite
export var DISTANCIA_DEDUP_M = 25;    // amostra de outra fonte, nesta distância e mesmo par: duplicata
export var DISTANCIA_CONEXAO_M = 45;  // amostras aceitas nesta distância formam um mesmo trecho
export var MAX_SETAS = 150;           // teto de setas (contorno + cor = 6 triângulos cada): 900 triângulos no total
export var CONTORNO_M = 3;            // contorno escuro: a seta é 3 m maior de cada lado (legível sobre o mapa)
export var COR_CONTORNO = [0.05, 0.05, 0.07];
export var TRI_FRONTEIRA_MAX = 990;   // orçamento de triângulos (abaixo de 1000)
export var COR_LIMITE = { car: [1.0, 0.55, 0.0], uc: [0.2, 0.5, 1.0], ti: [0.2, 0.8, 0.3] }; // laranja, azul, verde
export var COR_LEGENDA = { car: '#ff8c00', uc: '#3380ff', ti: '#33cc4d' };
/* chips do painel de legendas: uma linha por tipo de limite (MEDIDO) */
export var LEGENDA_FRONTEIRA = [
  { cor: COR_LEGENDA.car, linha: 'imóvel CAR (MEDIDO, SICAR): divisa de cada imóvel' },
  { cor: COR_LEGENDA.uc, linha: 'unidade de conservação (MEDIDO, CNUC)' },
  { cor: COR_LEGENDA.ti, linha: 'território atingido: terra indígena (MEDIDO, FUNAI). Não é passivo' }
];
export var COMPRIMENTO_SETA_M = 48, LARGURA_HASTE_M = 9, LARGURA_PONTA_M = 28, COMPRIMENTO_PONTA_M = 18;
export var FUSO_LOCAL_H = -4;        // Roraima: UTC-4

/* últimos 4 caracteres do código CAR (é um hash; o código inteiro não aparece em texto) */
export function sufixo4(cod) {
  return String(cod || '').slice(-4);
}

function anelParaPontos(anel) {
  var pts = [];
  for (var i = 0; i + 1 < anel.length; i += 2) pts.push([anel[i], anel[i + 1]]);
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop(); // anel fechado: sem ponto repetido
  return pts;
}

function assinaturaAnel(pts) {
  return pts.map(function (p) { return Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10); }).join(';');
}

/* área em m² (soma dos anéis, fórmula do cadarço) */
function areaDosAneis(aneis) {
  var total = 0;
  aneis.forEach(function (pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    total += Math.abs(s) / 2;
  });
  return total;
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

/* nome do limite para o texto (sem código inteiro, sem nome de dono: CAR só tem o sufixo) */
function rotuloDoItem(tipo, it, i) {
  if (tipo === 'car') return sufixo4(it.cod);
  return String(it.rotulo || ('área ' + (i + 1)));
}

/* lista de limites a partir do camadas.json. Ignora anéis vazios e duplicatas (mesmos anéis) */
export function limitesDeCamadas(camadas) {
  var saida = [], vistos = Object.create(null);
  ['car', 'uc', 'ti'].forEach(function (tipo) {
    ((camadas && camadas[tipo]) || []).forEach(function (it, i) {
      var aneis = (it.aneis || []).map(anelParaPontos).filter(function (p) { return p.length >= 3; });
      if (!aneis.length) return;
      var assin = tipo + ':' + aneis.map(assinaturaAnel).sort().join('|');
      if (vistos[assin]) return;
      vistos[assin] = true;
      var chave = tipo + ':' + saida.length;
      saida.push({
        tipo: tipo, chave: chave, rotulo: rotuloDoItem(tipo, it, i), sufixo: tipo === 'car' ? sufixo4(it.cod) : '',
        aneis: aneis, areaM2: areaDosAneis(aneis), caixa: caixaDosAneis(aneis)
      });
    });
  });
  return saida;
}

/* borda da área: os dois extremos do trecho estão na mesma reta da borda (x ou z = ±L/2) */
export function ehBordaDaArea(a, b, lado) {
  var h = lado / 2 - TOL_BORDA_M;
  return (Math.abs(a[0]) >= h && Math.abs(b[0]) >= h && Math.sign(a[0]) === Math.sign(b[0])) ||
    (Math.abs(a[1]) >= h && Math.abs(b[1]) >= h && Math.sign(a[1]) === Math.sign(b[1]));
}

/* ponto dentro de um anel (paridade, cruzamento horizontal) */
function dentroDoAnel(x, z, pts) {
  var dentro = false;
  for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    var xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) dentro = !dentro;
  }
  return dentro;
}

/* limite que contém o ponto (o de menor área, se houver sobreposição); null = fora de imóveis mapeados */
export function donoEm(p, limites) {
  var melhor = null;
  for (var i = 0; i < limites.length; i++) {
    var L = limites[i], c = L.caixa;
    if (p[0] < c[0] || p[0] > c[2] || p[1] < c[1] || p[1] > c[3]) continue;
    var dentro = false;
    for (var r = 0; r < L.aneis.length; r++) if (dentroDoAnel(p[0], p[1], L.aneis[r])) dentro = !dentro;
    if (dentro && (!melhor || L.areaM2 < melhor.areaM2)) melhor = L;
  }
  return melhor;
}

/* hora de chegada no ponto, em horas desde o primeiro foco (tminH) + hora relativa do modelo × duração.
   Infinity fora da cicatriz (hora crua do modelo não finita). Usa a grade suave só para a hora. */
export function criaHoraFn(res, tminH) {
  var n = res.n, passo = res.passo, x0 = res.x0, z0 = res.z0, dur = res.duracaoModeloH;
  return function (x, z) {
    var i = Math.floor((x - x0) / passo), j = Math.floor((z - z0) / passo);
    if (i < 0 || j < 0 || i >= n || j >= n) return Infinity;
    if (!Number.isFinite(res.hora[j * n + i])) return Infinity;
    return tminH + horaSuave(res, x, z) * dur;
  };
}

/* bilinear sobre res.suave (mesma conta de gl/fogo.js amostra) */
function horaSuave(res, x, z) {
  var n = res.n, fx = (x - res.x0) / res.passo - 0.5, fz = (z - res.z0) / res.passo - 0.5;
  fx = fx < 0 ? 0 : fx > n - 1 ? n - 1 : fx; fz = fz < 0 ? 0 : fz > n - 1 ? n - 1 : fz;
  var i = Math.min(n - 2, fx | 0), j = Math.min(n - 2, fz | 0), tx = fx - i, tz = fz - j, s = res.suave;
  return (s[j * n + i] * (1 - tx) + s[j * n + i + 1] * tx) * (1 - tz) + (s[(j + 1) * n + i] * (1 - tx) + s[(j + 1) * n + i + 1] * tx) * tz;
}

/* duas sondas numa amostra da divisa. Devolve a candidata (entrada) ou null */
function avaliaSondas(px, pz, nx, nz, sonda, horaFn, limites, fonte, mesmoTipo) {
  var A = [px + nx * sonda, pz + nz * sonda], B = [px - nx * sonda, pz - nz * sonda];
  var tA = horaFn(A[0], A[1]), tB = horaFn(B[0], B[1]);
  if (!Number.isFinite(tA) || !Number.isFinite(tB) || Math.abs(tA - tB) < DT_MINIMO_H) return null;
  var cedo = tA < tB ? A : B, tarde = tA < tB ? B : A;
  var para = donoEm(tarde, mesmoTipo);
  if (!para) return null; // o lado mais tarde está fora de imóveis: é saída, não entrada
  var dono = donoEm(cedo, limites);
  if (dono === para) return null;
  var dx = tarde[0] - cedo[0], dz = tarde[1] - cedo[1], norma = Math.hypot(dx, dz) || 1;
  return { x: px, z: pz, hora: (tA + tB) / 2, de: dono, para: para, dirX: dx / norma, dirZ: dz / norma, fonte: fonte.chave, pk: '' };
}

/* chave do par de limites (sem ordem) para deduplicar a mesma divisa */
function chaveDoPar(c) {
  var a = c.de ? c.de.chave : '-', b = c.para.chave;
  return a < b ? a + '|' + b : b + '|' + a;
}

function distancia2(a, b) { var dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; }

/* duplicatas: amostra de OUTRA fonte (outro imóvel), mesmo par, a menos de DISTANCIA_DEDUP_M */
function removeDuplicatas(cands) {
  var aceitos = [];
  cands.forEach(function (c) {
    var dup = aceitos.some(function (a) {
      return a.pk === c.pk && a.fonte !== c.fonte && distancia2(a, c) < DISTANCIA_DEDUP_M * DISTANCIA_DEDUP_M;
    });
    if (!dup) aceitos.push(c);
  });
  return aceitos;
}

/* trechos contínuos: amostras aceitas do mesmo par a menos de DISTANCIA_CONEXAO_M umas das outras */
function agrupaTrechos(aceitos) {
  var visto = new Array(aceitos.length).fill(false), trechos = [];
  for (var i = 0; i < aceitos.length; i++) {
    if (visto[i]) continue;
    var fila = [i], membros = [];
    visto[i] = true;
    while (fila.length) {
      var k = fila.pop(); membros.push(aceitos[k]);
      for (var j = 0; j < aceitos.length; j++) {
        if (visto[j] || aceitos[j].pk !== aceitos[k].pk) continue;
        if (distancia2(aceitos[j], aceitos[k]) <= DISTANCIA_CONEXAO_M * DISTANCIA_CONEXAO_M) { visto[j] = true; fila.push(j); }
      }
    }
    var cedo = membros.reduce(function (m, c) { return c.hora < m.hora ? c : m; }, membros[0]);
    trechos.push({ x: cedo.x, z: cedo.z, hora: cedo.hora, de: cedo.de, para: cedo.para, dirX: cedo.dirX, dirZ: cedo.dirZ, amostras: membros.length });
  }
  return trechos;
}

/* travessias: [{x, z, hora (h desde o 1º foco), de, para, dirX, dirZ, amostras}], da mais cedo para a mais tarde.
   horaFn(x, z) → horas desde o 1º foco, ou Infinity (criaHoraFn). opcoes.L: lado da área (m) */
export function detectaTravessias(limites, horaFn, opcoes) {
  var o = Object.assign({ L: 4000, passo: PASSO_AMOSTRA_M, sonda: DISTANCIA_SONDA_M }, opcoes || {});
  var cands = [], porTipo = {};
  limites.forEach(function (L) { (porTipo[L.tipo] = porTipo[L.tipo] || []).push(L); });
  limites.forEach(function (lim) {
    lim.aneis.forEach(function (anel) {
      var n = anel.length;
      for (var i = 0; i < n; i++) {
        var a = anel[i], b = anel[(i + 1) % n], comp = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (comp < 1e-6 || ehBordaDaArea(a, b, o.L)) continue;
        var m = Math.max(1, Math.ceil(comp / o.passo)), ux = (b[0] - a[0]) / comp, uz = (b[1] - a[1]) / comp;
        for (var k = 0; k < m; k++) {
          var s = (k + 0.5) * comp / m;
          var c = avaliaSondas(a[0] + ux * s, a[1] + uz * s, -uz, ux, o.sonda, horaFn, limites, lim, porTipo[lim.tipo]);
          if (c) { c.pk = chaveDoPar(c); cands.push(c); }
        }
      }
    });
  });
  var trechos = agrupaTrechos(removeDuplicatas(cands));
  trechos.sort(function (p, q) { return p.hora - q.hora; });
  return trechos;
}

/* fase de aparecimento (0..1): hora da travessia na escala do "Queimando" (duração do modelo) */
export function faseDaTravessia(hora, tminH, duracaoH) {
  if (!(duracaoH > 0)) return 1;
  return Math.min(1, Math.max(0, (hora - tminH) / duracaoH));
}

/* quantas travessias por limite: entradas (para) e saídas (de), chave = chave do limite */
export function contagemPorLimite(travessias, limites) {
  var c = {};
  limites.forEach(function (L) { c[L.chave] = { entradas: 0, saidas: 0 }; });
  travessias.forEach(function (t) {
    if (t.para) c[t.para.chave].entradas++;
    if (t.de) c[t.de.chave].saidas++;
  });
  return c;
}

function dois(n) { return n < 10 ? '0' + n : String(n); }

/* "dd/mm às HHh" (ou "HHhMM") no fuso de Roraima, a partir do primeiro foco em UTC */
export function horaLocal(t0Utc, horasDesdeT0) {
  var base = Date.parse(t0Utc);
  if (!Number.isFinite(base) || !Number.isFinite(horasDesdeT0)) return 'hora n/d';
  var d = new Date(base + Math.round(horasDesdeT0 * 60) * 60000 + FUSO_LOCAL_H * 3600000);
  var min = d.getUTCMinutes();
  return dois(d.getUTCDate()) + '/' + dois(d.getUTCMonth() + 1) + ' às ' + dois(d.getUTCHours()) + 'h' + (min ? dois(min) : '');
}

/* acrescenta a cada travessia a hora local (quando) e a fase (linha do tempo do Queimando). Devolve novas listas */
export function rotulaTravessias(travessias, t0Utc, tminH, duracaoH) {
  return travessias.map(function (t) {
    return Object.assign({}, t, { quando: horaLocal(t0Utc, t.hora), fase: faseDaTravessia(t.hora, tminH, duracaoH) });
  });
}

function emPara(lim) {
  if (lim.tipo === 'car') return 'no imóvel …' + lim.sufixo;
  if (lim.tipo === 'uc') return 'na UC ' + lim.rotulo;
  return 'no território atingido ' + lim.rotulo;
}

function deOnde(lim) {
  if (!lim) return 'de fora de imóveis mapeados';
  if (lim.tipo === 'car') return 'do imóvel …' + lim.sufixo;
  if (lim.tipo === 'uc') return 'da UC ' + lim.rotulo;
  return 'do território atingido ' + lim.rotulo;
}

/* uma linha: "entrou no imóvel …4C2E em 02/11 às 18h50 (horário de Roraima, ESTIMADO), vindo do imóvel …B87E" (22h50 UTC) */
export function textoTravessia(t, nEntradas) {
  var vezes = nEntradas > 1 ? ' (1ª de ' + nEntradas + ' entradas)' : '';
  return 'entrou ' + emPara(t.para) + ' em ' + (t.quando || 'hora n/d') + ' (horário de Roraima, ESTIMADO)' + vezes + ', vindo ' + deOnde(t.de);
}

/* MEDIDO / ESTIMADO no painel. Máximo de 6 linhas. e: {calculado, comFocos, travessias (rotuladas), limites, faseAtual, avisoCarga} */
/* uma seta por imóvel (a 1ª entrada, a mais cedo); TI sempre; no máximo MAX_SETAS_VISIVEIS (o resto fica no texto) */
export const MAX_SETAS_VISIVEIS = 12;
export function selecionaVisiveis(travessias, limite) {
  var teto = limite || MAX_SETAS_VISIVEIS, vistos = {}, primeiras = [];
  travessias.forEach(function (t) { var c = t.para.chave; if (!vistos[c]) { vistos[c] = true; primeiras.push(t); } });
  var ti = primeiras.filter(function (t) { return t.para.tipo === 'ti'; });
  var outras = primeiras.filter(function (t) { return t.para.tipo !== 'ti'; });
  return ti.concat(outras.slice(0, Math.max(0, teto - ti.length))).sort(function (a, b) { return a.hora - b.hora; });
}

/* quantas entradas cada imóvel/UC/TI teve: chave do limite → número */
export function entradasPorLimite(travessias) {
  var c = {};
  travessias.forEach(function (t) { c[t.para.chave] = (c[t.para.chave] || 0) + 1; });
  return c;
}

export function linhasFronteira(e) {
  var linhas = [];
  if (e.avisoCarga) linhas.push('Limites: ' + e.avisoCarga + '.');
  if (!e.calculado) { linhas.push('Fronteira atravessada: abra "Queimando" para calcular a frente.'); return linhas; }
  if (!e.comFocos) { linhas.push('Fronteira atravessada: sem focos datados, a hora da frente não foi estimada (ESTIMADO).'); return linhas; }
  var n = e.travessias.length, passadas = e.travessias.filter(function (t) { return t.fase <= e.faseAtual + 1e-9; }).length;
  var setas = e.setas == null ? n : e.setas, cont = entradasPorLimite(e.travessias);
  linhas.push('Entradas da frente: ' + n + ' (até agora: ' + passadas + '). Limites MEDIDOS (registro público); hora ESTIMADA (modelo).');
  linhas.push('Setas no chão: ' + setas + (n > setas ? ' (uma por imóvel; +' + (n - setas) + ' só no texto)' : '') + '.');
  if (!n) linhas.push('Nenhuma entrada da frente em imóvel CAR, UC ou TI nesta área.');
  var mostradas = e.travessias.slice().sort(function (a, b) { return a.hora - b.hora; }).slice(0, 2);
  mostradas.forEach(function (t) { linhas.push(textoTravessia(t, cont[t.para.chave])); });
  if (!e.temUC) linhas.push('Sem UC nesta área.');
  return linhas.slice(0, 6);
}

/* forma de uma seta na divisa (ponta em (0,0), cauda para trás): haste (2 triângulos) + ponta (1) */
function formaDaSeta(meiaHaste, meiaPonta, comprimento, comprimentoPonta) {
  var C = comprimento, P = comprimentoPonta, hs = meiaHaste, hp = meiaPonta;
  return [
    [[-C, -hs], [-P, -hs], [-P, hs]], [[-C, -hs], [-P, hs], [-C, hs]],
    [[0, 0], [-P, -hp], [-P, hp]]
  ];
}

/* geometria: contorno escuro + seta colorida por travessia (6 triângulos). Por vértice (PD, 6 floats): posição no
   chão (x, y, z) e aD = ponta − vértice (x, 0, z). KK (4 floats): cor (r, g, b) e fase de aparecimento.
   As setas mais cedo ficam (MAX_SETAS). Devolve { PD, KK, nVert, tris, desenhadas, total } */
export function montaGeometria(travessias, altura) {
  var lista = travessias.slice(0, MAX_SETAS), PD = [], KK = [];
  var corpo = formaDaSeta(LARGURA_HASTE_M / 2, LARGURA_PONTA_M / 2, COMPRIMENTO_SETA_M, COMPRIMENTO_PONTA_M);
  var contorno = formaDaSeta(LARGURA_HASTE_M / 2 + CONTORNO_M, LARGURA_PONTA_M / 2 + CONTORNO_M, COMPRIMENTO_SETA_M + CONTORNO_M, COMPRIMENTO_PONTA_M);
  lista.forEach(function (t) {
    var ux = t.dirX, uz = t.dirZ, nx = -uz, nz = ux, cor = COR_LIMITE[t.para.tipo];
    [[contorno, COR_CONTORNO], [corpo, cor]].forEach(function (par) {
      par[0].forEach(function (tri) {
        tri.forEach(function (v) {
          var x = t.x + ux * v[0] + nx * v[1], z = t.z + uz * v[0] + nz * v[1];
          PD.push(x, altura(x, z), z, t.x - x, 0, t.z - z);
          KK.push(par[1][0], par[1][1], par[1][2], t.fase);
        });
      });
    });
  });
  return { PD: new Float32Array(PD), KK: new Float32Array(KK), nVert: PD.length / 6, tris: lista.length * 6, desenhadas: lista.length, total: travessias.length };
}

/* primeiro foco do modelo (horas): só focos com x, z e t_h finitos, como em gl/fogo.js. Sem focos, 0 */
export function tminDosFocos(focos) {
  var t = Infinity;
  (focos || []).forEach(function (f) {
    if (f && Number.isFinite(f.x) && Number.isFinite(f.z) && Number.isFinite(f.t_h) && f.t_h < t) t = f.t_h;
  });
  return t < Infinity ? t : 0;
}
