/* gl/pegada_logica.js — parte PURA da "pegada do satélite" (sem WebGL, testável em Node).
   Cada foco do INPE vira o quadrado do pixel do sensor no chão, norte para cima, no horário da passagem.
   MEDIDO: foco, satélite, FRP e hora (INPE, via area.json). ESTIMADO: tamanho do pixel (nominal no nadir).
   Tempo: o valor de cada foco é o tempo relativo (t_h − o primeiro) ou, sem o modelo, a hora do modelo;
   a escala (uInvDur) vem da duração do modelo do "Queimando" (fogo.info.duracaoH), e é clamp em 1.
   Quadrado repetido (mesmo sensor e mesma posição, p.ex. GOES): desenha uma vez, com a fase mais cedo.
   Cada detecção tem o próprio feixe e uma cruz de 15 m no centro. O tracejado é feito no sombreador
   (vão por distância ao longo da aresta), para o orçamento de triângulos caber. */

export var TAMANHO_SENSOR_M = { VIIRS: 375, MODIS: 1000, GOES: 2000, OUTRO: 1000 }; // ESTIMADO: nominal no nadir
export var COR_SENSOR = { VIIRS: [0.36, 0.78, 1.0], MODIS: [1.0, 0.71, 0.33], GOES: [0.85, 0.55, 1.0], OUTRO: [0.8, 0.82, 0.84] };
export var ROTULO_SENSOR = { VIIRS: 'VIIRS (NOAA-20/21, SNPP)', MODIS: 'MODIS (Aqua, Terra)', GOES: 'GOES-19 (geoestacionário)', OUTRO: 'Outros' };
export var ALTURA_FEIXE_M = 700;      // altura do feixe acima do chão (m)
export var MEIA_FEIXE = 0.2;          // meia largura do feixe = 20% do lado do pixel...
export var TETO_MEIA_FEIXE_M = 15;    // ...mas nunca mais que isto (o feixe não pode cobrir a tela)
export var ERRO_RELEVO_M = 1.0;       // a fita se divide até o relevo ficar a menos disto da reta
export var PROF_MAX = 3;              // no máximo 2^3 = 8 trechos por aresta
export var MAX_FOCOS = 500;           // acima disto, amostra uniforme no tempo
export var TRI_MAX = 6000;            // orçamento de triângulos da pegada
export var TRACO_CANTO_M = 60;        // tracinho de canto (cada aresta tem um em cada ponta)
export var LADO_TRACEJADO_M = 1000;   // quadrado com lado ≥ isto tem as arestas tracejadas
export var TRACO_M = 40;              // traço e vão do tracejado (o sombreador descarta o vão)
export var CRUZ_M = 15;               // cruz no centro do pixel, quando o feixe acende
export var FLOATS_VERTICE_KK = 8;     // cor (3), valor, instante, tipo, distância ao longo da aresta, folga
const NUNCA = -1e6;

/* lado do pixel em metros: o do próprio foco, ou a tabela do sensor */
export function tamanhoDoFoco(f) {
  if (f && Number.isFinite(f.pixel_m) && f.pixel_m > 0) return f.pixel_m;
  var s = f && TAMANHO_SENSOR_M[f.sensor];
  return s || TAMANHO_SENSOR_M.OUTRO;
}

/* sensor a usar na cor: o do foco, ou OUTRO quando não se sabe */
export function sensorDoFoco(f) {
  return f && COR_SENSOR[f.sensor] ? f.sensor : 'OUTRO';
}

/* quadrado norte para cima, centrado em (cx, cz). z cresce para o sul: norte = z menor. Ordem NO, NE, SE, SO */
export function quadradoNorteAcima(cx, cz, lado) {
  var h = lado / 2;
  return [[cx - h, cz - h], [cx + h, cz - h], [cx + h, cz + h], [cx - h, cz + h]];
}

/* tempo relativo de cada foco: t_h − o menor t_h válido (NaN para foco inválido) */
export function tempoRelativo(focos) {
  var min = Infinity;
  focos.forEach(function (f) { if (f && Number.isFinite(f.t_h) && f.t_h < min) min = f.t_h; });
  return focos.map(function (f) { return f && Number.isFinite(f.t_h) && min < Infinity ? f.t_h - min : NaN; });
}

/* escala do tempo. Com o modelo calculado: fase = valor / duração do modelo (horas).
   Plano B do modelo (sem focos utilizáveis): o valor já é a fase, hora em [0,1] do modelo.
   Sem modelo ainda: linear até o maior tempo relativo (a mesma escala de antes). */
export function escalaDoTempo(info, maxTRel) {
  if (info) {
    if (info.comFocos && info.duracaoH > 0) return { modo: 'modelo', invDur: 1 / info.duracaoH };
    return { modo: 'hora', invDur: 1 };
  }
  return { modo: 'linear', invDur: maxTRel > 0 ? 1 / maxTRel : 1 };
}

/* fase 0..1 de um valor: clamp; NaN vira 0 */
export function faseDeValor(valor, invDur) {
  if (!Number.isFinite(valor)) return 0;
  return Math.min(1, Math.max(0, valor * invDur));
}

/* pontos ao longo de A→B (incluindo os extremos). Divide o trecho enquanto o relevo fugir da reta mais que `erro`.
   altura(x, z) devolve a altura do chão; profundidade limita o número de divisões (2^prof trechos no máximo). */
export function pontosDaAresta(a, b, altura, erro, prof) {
  var saida = [a];
  (function desce(p, q, nivel, yp, yq) {
    var m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ym = altura(m[0], m[1]);
    if (nivel >= prof || Math.abs(ym - (yp + yq) / 2) <= erro) { saida.push(q); return; }
    desce(p, m, nivel + 1, yp, ym);
    desce(m, q, nivel + 1, ym, yq);
  })(a, b, 0, altura(a[0], a[1]), altura(b[0], b[1]));
  return saida;
}

/* geometria. valores[i] = tempo relativo (ou hora do modelo) do foco i; padrão = tempo relativo.
   Retorna { PD, KK, nVert, tris, grupos, valores, idx, desenhados, quadrados, total }.
   PD (6 floats por vértice): posição (x, y, z) absoluta + D (lado da fita, ou eixo do feixe (0, t, 0)).
   KK (8 floats por vértice): cor (r, g, b), valor, instante do feixe (começa em -1e6), tipo
     (0 = sólido e tracinho; 1 = feixe e cruz; 2 = aresta tracejada; 3 = pontilhada, depois do fim do modelo),
     distância ao longo da aresta, folga. opcoes.limite: duração do modelo (horas); valor acima disto = tarde.
   grupos[k] = { quad: [v0, v1), feixe: [v0, v1) } para a detecção k (quad vazio se o quadrado é de outra).
   valores[k] e idx[k] (índice em focos) descrevem cada detecção desenhada. */
export function montaGeometria(focos, altura, opcoes) {
  var o = opcoes || {}, prof = o.prof == null ? PROF_MAX : o.prof, erro = o.erro || ERRO_RELEVO_M;
  var base = o.valores || tempoRelativo(focos);
  var idx = amostra(indicesValidos(focos), o.maxDets || MAX_FOCOS);
  var dets = idx.map(function (i) { return focos[i]; }), vals = idx.map(function (i) { return base[i]; });
  // focos depois do fim da frente modelada (valor > limite): aparecem só em Hoje (fase 1), pontilhados, sem feixe
  var tarde = vals.map(function (v) { return Number.isFinite(o.limite) && v > o.limite; });
  vals = vals.map(function (v, k) { return tarde[k] ? o.limite : v; });
  var rep = representantes(dets, vals);
  var g = { pos: [], dir: [], kk: [] }, tris = 0, grupos = [], quadrados = 0;
  dets.forEach(function (f, k) {
    var lado = tamanhoDoFoco(f), cor = COR_SENSOR[sensorDoFoco(f)], q0 = g.pos.length / 3;
    if (rep[k]) { tris += desenhaQuadrado(g, f, lado, cor, vals[k], prof, erro, altura, tarde[k]); quadrados++; }
    var v0 = g.pos.length / 3;
    if (!tarde[k]) tris += desenhaFeixe(g, f, lado, cor, vals[k], altura);
    grupos.push({ quad: [q0, v0], feixe: [v0, g.pos.length / 3] });
  });
  if (tris > TRI_MAX) { // orçamento: primeiro menos trechos por aresta; depois menos detecções desenhadas
    if (prof > 0) return montaGeometria(focos, altura, { prof: prof - 1, erro: erro, valores: base, maxDets: o.maxDets, limite: o.limite });
    var novo = Math.max(1, Math.floor(dets.length * (TRI_MAX / tris) * 0.95));
    if (novo < dets.length) return montaGeometria(focos, altura, { prof: 0, erro: erro, valores: base, maxDets: novo, limite: o.limite });
  }
  var nVert = g.pos.length / 3, PD = new Float32Array(nVert * 6), KK = Float32Array.from(g.kk), i2;
  for (i2 = 0; i2 < nVert; i2++) {
    PD.set([g.pos[i2 * 3], g.pos[i2 * 3 + 1], g.pos[i2 * 3 + 2], g.dir[i2 * 3], g.dir[i2 * 3 + 1], g.dir[i2 * 3 + 2]], i2 * 6);
  }
  return { PD: PD, KK: KK, nVert: nVert, tris: tris, grupos: grupos, valores: vals, idx: idx, desenhados: dets.length, quadrados: quadrados, total: focos.length, tarde: tarde.filter(Boolean).length };
}

/* chave de quadrado: sensor + posição arredondada em metros (um pixel fixo = uma chave) */
function chaveDoQuadrado(f) {
  return sensorDoFoco(f) + ':' + Math.round(f.x) + ':' + Math.round(f.z);
}

/* para cada detecção: true se ela é o representante do seu quadrado (a fase mais cedo) */
function representantes(dets, vals) {
  var melhor = new Map();
  dets.forEach(function (f, k) {
    var c = chaveDoQuadrado(f), j = melhor.get(c);
    if (j === undefined || vals[k] < vals[j]) melhor.set(c, k);
  });
  var rep = new Array(dets.length).fill(false);
  melhor.forEach(function (k) { rep[k] = true; });
  return rep;
}

function indicesValidos(focos) {
  var r = [];
  focos.forEach(function (f, i) { if (f && Number.isFinite(f.x) && Number.isFinite(f.z) && Number.isFinite(f.t_h)) r.push(i); });
  return r;
}

/* amostra uniforme no tempo quando há mais que MAX_FOCOS */
function amostra(idx, maximo) {
  if (idx.length <= maximo) return idx;
  var passo = idx.length / maximo, r = [];
  for (var i = 0; i < maximo; i++) r.push(idx[Math.floor(i * passo)]);
  return r;
}

/* um vértice: posição, lado (ou eixo) e os FLOATS_VERTICE_KK atributos */
function empurra(g, p, d, k) { g.pos.push(p[0], p[1], p[2]); g.dir.push(d[0], d[1], d[2]); for (var i = 0; i < FLOATS_VERTICE_KK; i++) g.kk.push(k[i]); }

/* atributos completos: kb (6 valores: cor, valor, instante, tipo) + distância ao longo da aresta */
function comS(kb, s) { return [kb[0], kb[1], kb[2], kb[3], kb[4], kb[5], s, 0]; }

/* faixa entre p e q (chão), com meia largura por vértice (o sombreador empurra pelo lado).
   sA e sB: distância ao longo da aresta nos dois extremos (o tracejado usa isso) */
function faixa(g, p, q, n, altura, kb, sA, sB) {
  var ya = altura(p[0], p[1]) + 0.5, yb = altura(q[0], q[1]) + 0.5;
  var A = [p[0], ya, p[1]], B = [q[0], yb, q[1]], dP = [n[0], 0, n[1]], dM = [-n[0], 0, -n[1]];
  var kA = comS(kb, sA), kB = comS(kb, sB);
  empurra(g, A, dP, kA); empurra(g, A, dM, kA); empurra(g, B, dM, kB);
  empurra(g, A, dP, kA); empurra(g, B, dM, kB); empurra(g, B, dP, kB);
}

/* quadrado: arestas (sólidas, ou tracejadas quando lado ≥ 1 km, com o vão feito no sombreador) + tracinhos de canto.
   Devolve os triângulos */
function desenhaQuadrado(g, f, lado, cor, fase, prof, erro, altura, tarde) {
  var canto = quadradoNorteAcima(f.x, f.z, lado), tracejado = lado >= LADO_TRACEJADO_M, tris = 0;
  var kLinha = [cor[0], cor[1], cor[2], fase, NUNCA, tarde ? 3 : tracejado ? 2 : 0];
  var kCanto = [cor[0], cor[1], cor[2], fase, NUNCA, 0];
  for (var i = 0; i < 4; i++) {
    var A = canto[i], B = canto[(i + 1) % 4], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    var u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-u[1], u[0]];
    var pts = pontosDaAresta(A, B, altura, erro, prof), s = 0;
    for (var k = 0; k + 1 < pts.length; k++) {
      var p = pts[k], q = pts[k + 1], comp = Math.hypot(q[0] - p[0], q[1] - p[1]);
      faixa(g, p, q, n, altura, kLinha, s, s + comp);
      s += comp; tris += 2;
    }
    if (tarde) continue; // pontilhado: sem tracinhos de canto
    var t = Math.min(TRACO_CANTO_M, L);
    faixa(g, A, [A[0] + u[0] * t, A[1] + u[1] * t], n, altura, kCanto, 0, t);
    faixa(g, B, [B[0] - u[0] * t, B[1] - u[1] * t], n, altura, kCanto, 0, t);
    tris += 4;
  }
  return tris;
}

/* feixe vertical sobre o segmento A→B (no chão): um retângulo, do chão (t=0) ao topo (t=1) */
function feixeEixo(g, a, b, k) {
  var bl = [a[0], a[1], a[2]], br = [b[0], b[1], b[2]];
  var c0 = [0, 0, 0], c1 = [0, 1, 0];
  empurra(g, bl, c0, k); empurra(g, br, c0, k); empurra(g, br, c1, k);
  empurra(g, bl, c0, k); empurra(g, br, c1, k); empurra(g, bl, c1, k);
}

/* retângulo plano no chão (cruz do centro): sem altura (o eixo é zero) */
function retanguloPlano(g, x0, z0, x1, z1, y, k) {
  var c = [0, 0, 0];
  var p0 = [x0, y, z0], p1 = [x1, y, z0], p2 = [x1, y, z1], p3 = [x0, y, z1];
  empurra(g, p0, c, k); empurra(g, p1, c, k); empurra(g, p2, c, k);
  empurra(g, p0, c, k); empurra(g, p2, c, k); empurra(g, p3, c, k);
}

/* feixe (2 retângulos verticais cruzados) + cruz de CRUZ_M no centro. Devolve os triângulos (4 + 4) */
function desenhaFeixe(g, f, lado, cor, fase, altura) {
  var gy = altura(f.x, f.z) + 0.5, hw = Math.min(lado * MEIA_FEIXE, TETO_MEIA_FEIXE_M);
  var kf = [cor[0], cor[1], cor[2], fase, NUNCA, 1, 0, 0];
  feixeEixo(g, [f.x - hw, gy, f.z], [f.x + hw, gy, f.z], kf);
  feixeEixo(g, [f.x, gy, f.z - hw], [f.x, gy, f.z + hw], kf);
  var m = CRUZ_M / 2, e = 0.75, y = gy + 0.3;
  retanguloPlano(g, f.x - m, f.z - e, f.x + m, f.z + e, y, kf);
  retanguloPlano(g, f.x - e, f.z - m, f.x + e, f.z + m, y, kf);
  return 8;
}

/* texto do painel: contagem de detecções e tamanho do pixel. Rótulos MEDIDO e ESTIMADO no texto */
export function textoPegada(focos, desenhados) {
  var n = focos.filter(function (f) { return f && Number.isFinite(f.t_h); }).length;
  var base = 'Focos: ' + n + ' detecç' + (n === 1 ? 'ão' : 'ões') + ' (MEDIDO, INPE). Quadrado = pixel do sensor (ESTIMADO: tamanho nominal).';
  return desenhados < n ? base + ' Mostrados ' + desenhados + ' de ' + n + '.' : base;
}

/* contagem de detecções por sensor (para o painel e o teste) */
export function contagemPorSensor(focos) {
  var c = { VIIRS: 0, MODIS: 0, GOES: 0, OUTRO: 0 };
  focos.forEach(function (f) { if (f && Number.isFinite(f.t_h)) c[sensorDoFoco(f)]++; });
  return c;
}

function hex(c) {
  return '#' + c.map(function (v) { return Math.round(v * 255).toString(16).padStart(2, '0'); }).join('');
}

/* uma linha por sensor presente: cor, tamanho e rótulo. METOP e MSG ficam como ESTIMADO, sensor fora da tabela */
export function legendaPegada(focos, tarde) {
  var cont = contagemPorSensor(focos), linhas = [];
  if (cont.VIIRS) linhas.push({ sensor: 'VIIRS', cor: hex(COR_SENSOR.VIIRS), linha: ROTULO_SENSOR.VIIRS + ': quadrado 375 m, arestas sólidas. ESTIMADO (tamanho nominal)' });
  if (cont.MODIS) linhas.push({ sensor: 'MODIS', cor: hex(COR_SENSOR.MODIS), linha: ROTULO_SENSOR.MODIS + ': quadrado 1 km, arestas tracejadas. ESTIMADO (tamanho nominal)' });
  if (cont.GOES) linhas.push({ sensor: 'GOES', cor: hex(COR_SENSOR.GOES), linha: ROTULO_SENSOR.GOES + ': quadrado cerca de 2 km, arestas tracejadas. ESTIMADO (tamanho nominal)' });
  if (cont.OUTRO) {
    var sats = [];
    focos.forEach(function (f) { if (f && sensorDoFoco(f) === 'OUTRO' && f.sat && sats.indexOf(f.sat) < 0) sats.push(f.sat); });
    var nomes = [];
    sats.forEach(function (s) { var n = /METOP/.test(s) ? 'METOP (~1,1 km)' : /MSG/.test(s) ? 'MSG (~3 km)' : s; if (nomes.indexOf(n) < 0) nomes.push(n); });
    linhas.push({ sensor: 'OUTRO', cor: hex(COR_SENSOR.OUTRO), linha: (nomes.join(', ') || 'Outros') + ': ESTIMADO, sensor fora da tabela' });
  }
  if (tarde > 0) linhas.push({ sensor: 'TARDE', cor: '#b8b8b8', linha: tarde + ' detecç' + (tarde === 1 ? 'ão' : 'ões') + ' depois do fim da frente modelada (MEDIDO: focos; possível reignição ou queima tardia). Pontilhado, só em Hoje' });
  return linhas;
}
