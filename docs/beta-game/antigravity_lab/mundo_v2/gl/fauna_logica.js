/* gl/fauna_logica.js — aves do lavrado: sorteio, comportamento e orientação. PURA (sem GL): roda em Node para teste.
   ILUSTRAÇÃO: onde cada ave está e como voa é sorteio com regras de comportamento (ESTIMADO pela pesquisa).
   MEDIDO: só as espécies e os registros do GBIF (PESQUISA_FAUNA_FLORA_LAVRADO.md, consulta de 2026-12-08).
   Quantidade por espécie = raiz quadrada dos registros (compressão para a tela não encher); ESTIMADO.
   Regras do projeto: nada aparece a menos de 40 m da câmera (o alvo de cada ave é empurrado para fora de
   uma esfera de R_CAM metros); a orientação vem do voo, nunca da câmera; o fogo afasta (vetorFuga).
   Famílias de malha (fauna.js): planador, pernalta, quero e papagaio. Espécies de uma família ficam seguidas na tabela. */

export var TIPO = { URUBU: 0, RAPINA: 1, GARCA: 2, QUERO: 3, BANDO: 4 };
export var FAMILIA = { PLANADOR: 0, PERNALTA: 1, QUERO: 2, PAPAGAIO: 3 };
export var FAMILIAS_N = 4;
export var FATOR_RAIO = [0.18, 0.18, 0.22, 0.22];   // raio máximo do corpo / comprimento, por família (planador 0,18; quero e papagaio 0,22)
export var ZONAS = ['corpo', 'cabeca', 'pescoco', 'asa_sup', 'asa_inf_ant', 'asa_inf_post', 'mao_sup', 'mao_inf',
  'cauda', 'perna', 'bico', 'rosto', 'ponta_inf', 'faixa_cauda', 'garganta', 'ventre'];   // colunas da paleta (zona por vértice)
export var ESCALA_VISUAL = 4;  // aumento do desenho na tela (ILUSTRAÇÃO): ave real de 1 m some a 100 m; ×4 a deixa visível. Não muda o tamanho de nenhuma espécie nos dados
export var R_CAM = 75;          // m: nenhum alvo de ave fica mais perto da câmera que isto
export var PASSO_MAX = 1 / 30;  // s: passo fixo da simulação; quadros mais longos são divididos
export var STRIDE = 48;         // floats por ave na instância (12 vec4): ver fauna.js
export var TEMPO_POUSO = 0.4;   // s: decolagem e pouso levam 0,4 s para ir de uma pose à outra
var MARGEM = 120, JANELA_FOGO = 0.06, PI = Math.PI, TAU = 2 * PI, G = 9.81, VEL_URUBU = 8.5, VEL_RAPINA = 9;
export var TEXTO = 'Aves: ILUSTRAÇÃO · espécies com registro no GBIF perto de Boa Vista (MEDIDO: registros). Posições e voos são sorteio. Tamanho aumentado ×4 na tela para ser visível (ILUSTRAÇÃO).';

var CINZA = [0.2, 0.2, 0.2];
/* forma do corpo por família: fc = largura (garça esguia), asp = altura / largura (papagaio redondo) */
var FC_FAMILIA = [1, 0.85, 1, 1], ASP_FAMILIA = [0.8, 0.8, 0.9, 1.0];
/* zona sem cor na espécie herda de outra zona (ex.: cabeça = corpo) */
var HERDA = { cabeca: 'corpo', pescoco: 'corpo', asa_sup: 'corpo', asa_inf_ant: 'corpo', asa_inf_post: 'asa_inf_ant',
  mao_sup: 'asa_sup', mao_inf: 'asa_inf_post', ponta_inf: 'mao_inf', cauda: 'corpo', faixa_cauda: 'cauda',
  rosto: 'cabeca', garganta: 'pescoco', ventre: 'corpo' };

/* campos (ILUSTRAÇÃO sobre o registro): bl comprimento do corpo (m); env meia envergadura (m); corda da asa (m);
   dih diedro (rad); amp amplitude do bater em rad (com atividade plena); desl deslocamento do bater (rad, - = abaixo da horizontal);
   taxa frequência do bater em voo (rad/s); perna (m); cauda comprimento (m); cw largura da cauda (fração de bl);
   leque abertura da cauda (+ abre, - afila); bico comprimento (m); hr raio da cabeça (m); pescoco comprimento pousado (m);
   pescV comprimento do pescoço em voo (m); zPesc direção do pescoço em voo (- recolhido, + reto à frente);
   incl inclinação ao pousar (rad); mao início da mão (fração da meia envergadura); afun afunilamento da asa (0..1);
   pal cores por zona (sem entrada: herda). */
export var ESPECIES = [
  { nome: 'Urubu-preto', sci: 'Coragyps atratus', tipo: TIPO.URUBU, fam: FAMILIA.PLANADOR, reg: 405,
    bl: 0.60, env: 0.72, corda: 0.30, dih: 0.09, amp: 0.25, desl: 0, taxa: 1.6, perna: 0.02, cauda: 0.10, cw: 0.20, leque: 0,
    bico: 0.07, hr: 0.045, pescoco: 0.05, pescV: 0.05, zPesc: 0, incl: 0, mao: 0.55, afun: 0.35,
    pal: { corpo: [0.05, 0.05, 0.05], cabeca: [0.32, 0.32, 0.32], asa_inf_ant: [0.05, 0.05, 0.05], ponta_inf: [0.80, 0.80, 0.78],
      bico: [0.85, 0.82, 0.74], perna: [0.10, 0.10, 0.10] } },
  { nome: 'Urubu-de-cabeça-vermelha', sci: 'Cathartes aura', tipo: TIPO.URUBU, fam: FAMILIA.PLANADOR, reg: 275,
    bl: 0.68, env: 0.85, corda: 0.34, dih: 0.30, amp: 0.25, desl: 0, taxa: 1.6, perna: 0.03, cauda: 0.22, cw: 0.18, leque: 0.1,
    bico: 0.07, hr: 0.05, pescoco: 0.05, pescV: 0.05, zPesc: 0, incl: 0, mao: 0.55, afun: 0.35,
    pal: { corpo: [0.12, 0.10, 0.08], cabeca: [0.86, 0.20, 0.15], pescoco: [0.86, 0.20, 0.15], asa_inf_ant: [0.08, 0.07, 0.06],
      asa_inf_post: [0.55, 0.55, 0.53], mao_inf: [0.55, 0.55, 0.53], perna: [0.60, 0.50, 0.45], bico: [0.90, 0.85, 0.75] } },
  { nome: 'Carcará', sci: 'Caracara plancus', tipo: TIPO.RAPINA, fam: FAMILIA.PLANADOR, reg: 274,
    bl: 0.58, env: 0.62, corda: 0.27, dih: 0.07, amp: 0.45, desl: 0, taxa: 5.0, perna: 0.05, cauda: 0.20, cw: 0.20, leque: -0.2,
    bico: 0.06, hr: 0.06, pescoco: 0.10, pescV: 0.05, zPesc: 0, incl: 0, mao: 0.55, afun: 0.35,
    pal: { corpo: [0.16, 0.12, 0.10], cabeca: [0.05, 0.05, 0.05], rosto: [0.90, 0.35, 0.15], pescoco: [0.93, 0.90, 0.80],
      garganta: [0.93, 0.90, 0.80], mao_sup: [0.16, 0.12, 0.10], mao_inf: [0.16, 0.12, 0.10], ponta_inf: [0.80, 0.78, 0.72], cauda: [0.88, 0.86, 0.82],
      faixa_cauda: [0.05, 0.05, 0.05], perna: [0.95, 0.80, 0.20], bico: [0.80, 0.78, 0.70], ventre: [0.24, 0.20, 0.16] } },
  { nome: 'Gavião-caboclo', sci: 'Buteogallus meridionalis', tipo: TIPO.RAPINA, fam: FAMILIA.PLANADOR, reg: 129,
    bl: 0.52, env: 0.60, corda: 0.25, dih: 0.10, amp: 0.45, desl: 0, taxa: 4.5, perna: 0.05, cauda: 0.14, cw: 0.26, leque: 0.1,
    bico: 0.05, hr: 0.06, pescoco: 0.08, pescV: 0.05, zPesc: 0, incl: 0, mao: 0.55, afun: 0.35,
    pal: { corpo: [0.62, 0.40, 0.24], cabeca: [0.55, 0.36, 0.22], pescoco: [0.60, 0.40, 0.26], asa_inf_post: [0.06, 0.05, 0.04],
      mao_sup: [0.10, 0.08, 0.07], mao_inf: [0.10, 0.08, 0.07], cauda: [0.05, 0.05, 0.05], faixa_cauda: [0.95, 0.95, 0.92],
      perna: [0.95, 0.80, 0.20], bico: [0.25, 0.20, 0.18], garganta: [0.75, 0.65, 0.55] } },
  { nome: 'Garça-branca-grande', sci: 'Ardea alba', tipo: TIPO.GARCA, fam: FAMILIA.PERNALTA, reg: 265,
    bl: 0.45, env: 0.68, corda: 0.26, dih: 0.05, amp: 0.35, desl: 0, taxa: 12.6, perna: 0.40, cauda: 0.10, cw: 0.14, leque: 0,
    bico: 0.12, hr: 0.035, pescoco: 0.42, pescV: 0.37, zPesc: -0.4, incl: 0.61, pts: [0.136, 0.155, 0.06, 0.10, 0.02, 0.22, 0.07, 0.34, 0.10, 0.42], mao: 0.60, afun: 0.25,
    pal: { corpo: [0.85, 0.85, 0.83], cabeca: [0.85, 0.85, 0.83], pescoco: [0.85, 0.85, 0.83], perna: [0.08, 0.08, 0.08],
      bico: [0.95, 0.80, 0.20] } },
  { nome: 'Tuiuiú', sci: 'Jabiru mycteria', tipo: TIPO.GARCA, fam: FAMILIA.PERNALTA, reg: 93, teto: 2,
    bl: 1.20, env: 1.15, corda: 0.34, dih: 0.04, amp: 0.45, desl: 0, taxa: 9.4, perna: 0.60, cauda: 0.12, cw: 0.16, leque: 0,
    bico: 0.30, pts: [0.45, 0.30, 0.02, 0.20, 0.02, 0.40, 0.03, 0.55, 0.03, 0.65], hr: 0.07, pescoco: 0.95, pescV: 0.75, zPesc: 0.8, incl: 0.44, mao: 0.60, afun: 0.20,
    pal: { corpo: [0.85, 0.85, 0.83], cabeca: [0.05, 0.05, 0.05], pescoco: [0.05, 0.05, 0.05], garganta: [0.85, 0.10, 0.10],
      bico: [0.10, 0.10, 0.10], perna: [0.08, 0.08, 0.08], rosto: [0.05, 0.05, 0.05] } },
  { nome: 'Quero-quero', sci: 'Vanellus chilensis', tipo: TIPO.QUERO, fam: FAMILIA.QUERO, reg: 245,
    bl: 0.36, env: 0.42, corda: 0.16, dih: 0.05, amp: 0.50, desl: 0, taxa: 25, perna: 0.14, cauda: 0.10, cw: 0.18, leque: 0,
    bico: 0.03, hr: 0.055, pescoco: 0.14, pescV: 0.05, zPesc: 0, incl: 0.35, mao: 0.60, afun: 0.30,
    /* paleta em gama sRGB. Costas e asa de cima escurecidas (~35%): sob sol de meio-dia o tom() clareava tudo para um bege
       uniforme; barriga e asa de baixo em branco-creme (não 0,85, que estoura); peito preto = zona garganta. */
    pal: { corpo: [0.30, 0.25, 0.18], cabeca: [0.50, 0.50, 0.50], rosto: [0.06, 0.06, 0.06], pescoco: [0.45, 0.43, 0.40],
      asa_sup: [0.27, 0.20, 0.13], asa_inf_ant: [0.78, 0.76, 0.70], asa_inf_post: [0.78, 0.76, 0.70],
      mao_sup: [0.08, 0.08, 0.08], mao_inf: [0.08, 0.08, 0.08], cauda: [0.24, 0.21, 0.17], perna: [0.85, 0.35, 0.40],
      bico: [0.15, 0.15, 0.15], garganta: [0.05, 0.05, 0.05], ventre: [0.78, 0.76, 0.70] } },
  { nome: 'Periquito-cara-suja', sci: 'Eupsittula pertinax', tipo: TIPO.BANDO, fam: FAMILIA.PAPAGAIO, reg: 556, flock: 0,
    bl: 0.25, env: 0.24, corda: 0.08, dih: 0.12, amp: 0.39, desl: -0.22, taxa: 40, perna: 0.02, cauda: 0.25, cw: 0.10, leque: -0.9,
    bico: 0.02, hr: 0.06, pescoco: 0.04, pescV: 0.04, zPesc: 0, incl: 0, mao: 0.0, afun: 0.85,
    pal: { corpo: [0.25, 0.52, 0.22], cabeca: [0.25, 0.52, 0.22], rosto: [0.55, 0.40, 0.22], asa_sup: [0.20, 0.45, 0.20],
      asa_inf_ant: [0.20, 0.45, 0.20], asa_inf_post: [0.15, 0.35, 0.15], mao_sup: [0.10, 0.30, 0.12], mao_inf: [0.10, 0.30, 0.12],
      cauda: [0.20, 0.50, 0.25], perna: [0.40, 0.40, 0.35], bico: [0.55, 0.50, 0.45], ventre: [0.35, 0.65, 0.30] } },
  { nome: 'Maracanã-pequena', sci: 'Orthopsittaca manilatus', tipo: TIPO.BANDO, fam: FAMILIA.PAPAGAIO, reg: 185, flock: 1,
    bl: 0.32, env: 0.28, corda: 0.09, dih: 0.12, amp: 0.39, desl: -0.22, taxa: 40, perna: 0.02, cauda: 0.32, cw: 0.12, leque: -0.9,
    bico: 0.02, hr: 0.065, pescoco: 0.04, pescV: 0.04, zPesc: 0, incl: 0, mao: 0.0, afun: 0.85,
    pal: { corpo: [0.15, 0.50, 0.22], cabeca: [0.15, 0.50, 0.22], rosto: [0.85, 0.45, 0.16], asa_sup: [0.15, 0.50, 0.22],
      mao_sup: [0.10, 0.35, 0.15], mao_inf: [0.10, 0.35, 0.15], cauda: [0.15, 0.45, 0.30], perna: [0.20, 0.60, 0.28],
      bico: [0.60, 0.60, 0.55] } },
  { nome: 'Curica', sci: 'Amazona amazonica', tipo: TIPO.BANDO, fam: FAMILIA.PAPAGAIO, reg: 283, flock: 1,
    bl: 0.32, env: 0.27, corda: 0.09, dih: 0.12, amp: 0.39, desl: -0.22, taxa: 40, perna: 0.02, cauda: 0.10, cw: 0.22, leque: 0,
    bico: 0.02, hr: 0.065, pescoco: 0.04, pescV: 0.04, zPesc: 0, incl: 0, mao: 0.0, afun: 0.85,
    pal: { corpo: [0.10, 0.50, 0.22], cabeca: [0.92, 0.82, 0.25], rosto: [0.92, 0.82, 0.25], asa_sup: [0.10, 0.50, 0.22],
      mao_sup: [0.08, 0.40, 0.18], mao_inf: [0.08, 0.40, 0.18], cauda: [0.10, 0.45, 0.20], perna: [0.10, 0.50, 0.22],
      bico: [0.25, 0.25, 0.25] } }
];

function corDaZona(pal, nome) {
  if (pal[nome]) return pal[nome];
  var h = HERDA[nome];
  return h ? corDaZona(pal, h) : CINZA;
}
ESPECIES.forEach(function (e, k) {
  e.linha = k;
  e.raio = FATOR_RAIO[e.fam] * e.bl;
  e.cores = ZONAS.map(function (z) { return corDaZona(e.pal, z); });
  e.fc = FC_FAMILIA[e.fam];
  e.asp = ASP_FAMILIA[e.fam];
  e.pts = e.pts || [0.40 * e.bl, 0.30 * e.raio, 0, 0.25 * e.pescoco, 0, 0.5 * e.pescoco, 0, 0.75 * e.pescoco, 0, e.pescoco];   // pescoço: S0 e 4 pontos (z, y), em metros
});

/* quantidade = 4 raiz(registros / 100), teto 9 (ou o teto da espécie); quero-quero sempre em pares */
export function contaDe(e) {
  var n = Math.min(e.teto || 9, Math.round(4 * Math.sqrt(e.reg / 100)));
  return e.tipo === TIPO.QUERO && n % 2 ? n + 1 : n;
}

/* altura do centro do corpo sobre o chão (ave parada ou andando): pernas + metade do corpo abaixo do centro */
function alturaCorpo(e) { return e.perna + 0.8 * e.raio; }

export function mulberry32(semente) {
  var a = semente >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function wrapAng(a) { var r = (a + PI) % TAU; if (r < 0) r += TAU; return r - PI; }
function solo(campo, x, z) { return campo.chao ? campo.chao(x, z) : campo.altura(x, z); }

/* urgência 0..1 do fogo no ponto e sentido de fuga (contra o gradiente da hora de chegada) em out[0..1].
   Só vale com a frente acesa ("Queimando"); fora disso não há fuga. */
export function vetorFuga(fogo, x, z, out) {
  if (!fogo || !fogo.calculado || fogo.modo !== 'queimando') { out[0] = 0; out[1] = 0; return 0; }
  var e = 12, h = fogo.hora(x, z);
  var gx = (fogo.hora(x + e, z) - fogo.hora(x - e, z)) / (2 * e), gz = (fogo.hora(x, z + e) - fogo.hora(x, z - e)) / (2 * e);
  var g = Math.hypot(gx, gz), urg = clamp(1 - Math.abs(h - fogo.fase) / JANELA_FOGO, 0, 1);
  if (g < 1e-12 || urg <= 0) { out[0] = 0; out[1] = 0; return 0; }
  out[0] = -gx / g; out[1] = -gz / g;
  return urg;
}

/* pontos da frente de fogo (hora ~ fase), em grade; devolve quantos gravou em outX/outZ */
export function pontosDaFrente(fogo, outX, outZ, max) {
  var r = fogo && fogo.calculado && fogo.modo === 'queimando' ? fogo.res : null;
  if (!r) return 0;
  var n = r.n, s = r.suave, passo = Math.max(1, Math.ceil(n / 160)), tol = 0.012, k = 0, i, j, tent;
  for (tent = 0; tent < 2 && k === 0; tent++, tol *= 2.5) {
    for (j = 0; j < n; j += passo) for (i = 0; i < n && k < max; i += passo) {
      if (Math.abs(s[j * n + i] - fogo.fase) < tol) { outX[k] = r.x0 + (i + 0.5) * r.passo; outZ[k] = r.z0 + (j + 0.5) * r.passo; k++; }
    }
  }
  return k;
}

function aloca(N) {
  var f = function () { return new Float64Array(N); }, b = function () { return new Uint8Array(N); };
  return {
    px: f(), py: f(), pz: f(), ppx: f(), ppy: f(), ppz: f(), tx: f(), ty: f(), tz: f(), tau: f(),
    vx: f(), vy: f(), vz: f(), ovx: f(), ovy: f(), ovz: f(), yaw: f(), pitch: f(), roll: f(), yrate: f(),
    ph: f(), taxa: f(), amp: f(), ampAlvo: f(), pou: f(), rel: f(), rel2: f(), cx: f(), cz: f(), ang: f(), raio: f(), sent: f(), alt: f(),
    ox: f(), oy: f(), oz: f(), qx: f(), qz: f(), hx: f(), hz: f(), s: f(), dur: f(), dx: f(), dz: f(),
    kind: b(), sp: b(), est: b(), fl: b(), lider: new Int32Array(N).fill(-1), fase2: f()
  };
}

/* semente: número (o mesmo sorteio em todo carregamento). campo: a função campo (chao, altura, classe, queimada, agua). */
export function criaSimulacao(opc) {
  var campo = opc.campo, L = opc.lado, rnd = mulberry32(opc.semente || 1), cam = opc.camera || { x: 0, y: 0, z: 0 };
  var lista = [], k, j, N, i, f;
  ESPECIES.forEach(function (e, idx) { for (j = contaDe(e), k = 0; k < j; k++) lista.push(idx); });
  N = lista.length;
  var S = aloca(N);
  S.N = N; S.L = L; S.campo = campo; S.rnd = rnd; S.cam = cam; S.tmp = new Float64Array(2);
  S.nG = 0; S.nP = 0; S.contagem = ESPECIES.map(function () { return 0; });
  S.fura = new Float64Array(512); S.furz = new Float64Array(512); S.nFrente = 0; S.tFrente = 0;
  S.setX = 0; S.setZ = 0; S.tSetor = 0; S.ver = !!opc.ver; S.ficha = opc.ver ? +opc.ficha || 0 : 0; S.fichaAlt = +opc.fichaAlt || 0;
  sorteiaPontos(S);
  /* faixa [a, b) de cada família: as espécies de uma família são seguidas na tabela */
  S.faixa = [];
  for (f = 0; f < FAMILIAS_N; f++) S.faixa.push([0, 0]);
  lista.forEach(function (idx, i) {
    var e = ESPECIES[idx], fa = S.faixa[e.fam];
    S.kind[i] = e.tipo; S.sp[i] = idx; S.contagem[idx]++;
    if (fa[1] === fa[0]) fa[0] = i;
    fa[1] = i + 1;
    if (e.fam < FAMILIA.QUERO) S.nG++; else S.nP++;
  });
  S.fIni = [0, 0]; S.fFim = [0, 0]; S.fTx = new Float64Array(2); S.fTz = new Float64Array(2); S.fRel = new Float64Array(2); S.fAlt = new Float64Array(2); S.fGlide = new Float64Array(2); S.fCx = new Float64Array(2); S.fCz = new Float64Array(2); S.fCy = new Float64Array(2); S.fVx = new Float64Array(2); S.fVz = new Float64Array(2);
  for (i = 0; i < N; i++) inicia(S, i);
  for (f = 0; f < 2; f++) S.fRel[f] = 0;
  S.texto = TEXTO;
  if (opc.ver) posicionaParaVer(S, opc.ver, cam);
  return S;
}

function ehAgua(campo, x, z) { return campo.classe(x, z) === 3 || campo.agua(x, z) >= 0.8; }

/* bordas de água de TODA a área (máscara de água, R >= 0,8, ou classe água); as 24 mais perto do centro são usadas
   pelas garças. Vereda (classe 2) também entra na lista de veredas. */
function sorteiaPontos(S) {
  var campo = S.campo, L = S.L, m = L / 2 - 30, x, z, ag = [], ve = [], pa = 10, pv = 40;
  /* rios e igarapés são linhas finas: a malha da água é de 10 m (a de veredas, de 40 m) */
  for (z = -m; z <= m; z += pa) for (x = -m; x <= m; x += pa) {
    if (ehAgua(campo, x, z) && (!ehAgua(campo, x + pa, z) || !ehAgua(campo, x - pa, z) || !ehAgua(campo, x, z + pa) || !ehAgua(campo, x, z - pa))) ag.push([x, z, Math.hypot(x, z)]);
  }
  for (z = -m; z <= m; z += pv) for (x = -m; x <= m; x += pv) if (campo.classe(x, z) === 2 && ve.length < 600) ve.push([x, z]);
  ag.sort(function (p, q) { return p[2] - q[2]; });
  var nA = Math.min(ag.length, 600), nV = ve.length;
  S.agX = new Float64Array(600); S.agZ = new Float64Array(600); S.verX = new Float64Array(600); S.verZ = new Float64Array(600);
  for (var k = 0; k < nA; k++) { S.agX[k] = ag[k][0]; S.agZ[k] = ag[k][1]; }
  for (var v = 0; v < nV; v++) { S.verX[v] = ve[v][0]; S.verZ[v] = ve[v][1]; }
  S.nAgua = nA; S.nVer = nV; S.nAguaPerto = Math.min(nA, 24);
  S.termX = new Float64Array(6); S.termZ = new Float64Array(6);
  for (var t = 0; t < 6; t++) { var p = sorteia(S, t < 3 ? 'queimada' : 'lavrado'); S.termX[t] = p[0]; S.termZ[t] = p[1]; }
}

/* sorteia um ponto dentro da área (com margem) que atende ao tipo; se não achar, devolve o último sorteado */
function sorteia(S, tipo) {
  var campo = S.campo, m = S.L / 2 - MARGEM, x = 0, z = 0, t;
  for (t = 0; t < 300; t++) {
    x = (S.rnd() * 2 - 1) * m; z = (S.rnd() * 2 - 1) * m;
    var c = campo.classe(x, z);
    if (tipo === 'queimada' && campo.queimada(x, z) > 0.5 && c !== 3) break;
    if (tipo === 'lavrado' && (c === 1 || c === 2)) break;
    if (tipo === 'qualquer' && c !== 3) break;
  }
  S.tmp[0] = x; S.tmp[1] = z; return S.tmp;
}

function pontoAgua(S, i, longeDe) {
  var n = S.nAgua, k, j, best = -1;
  if (!n) { var p = sorteia(S, 'lavrado'); return [p[0], p[1]]; }
  if (!longeDe) { k = Math.floor(S.rnd() * S.nAguaPerto); return [S.agX[k], S.agZ[k]]; }
  for (j = 0; j < 12; j++) {
    k = Math.floor(S.rnd() * n);
    if (!longeDe || Math.hypot(S.agX[k] - longeDe[0], S.agZ[k] - longeDe[1]) > 130) { best = k; break; }
  }
  if (best < 0) best = Math.floor(S.rnd() * n);
  return [S.agX[best], S.agZ[best]];
}

/* pouso alvo: 1 = pousada/andando (asas dobradas), 0 = voando. Garça: parada na água = 1; quero: parado ou correndo = 1 */
function alvoPouso(S, i) {
  var k = S.kind[i];
  if (k === TIPO.GARCA) return S.est[i] === 0 ? 1 : 0;
  if (k === TIPO.QUERO) return S.est[i] === 2 ? 0 : 1;
  return 0;
}

function inicia(S, i) {
  var e = ESPECIES[S.sp[i]], k = S.kind[i], r = S.rnd;
  S.ph[i] = r() * TAU; S.sent[i] = r() < 0.5 ? -1 : 1; S.ang[i] = r() * TAU;
  S.fl[i] = e.flock || 0; S.taxa[i] = 0; S.amp[i] = 0; S.ampAlvo[i] = 0;
  if (k === TIPO.URUBU) iniciaUrubu(S, i);
  else if (k === TIPO.RAPINA) iniciaRapina(S, i);
  else if (k === TIPO.GARCA) iniciaGarca(S, i);
  else if (k === TIPO.QUERO) iniciaQuero(S, i);
  else iniciaBando(S, i);
  S.ppx[i] = S.px[i]; S.ppy[i] = S.py[i]; S.ppz[i] = S.pz[i];
  S.pou[i] = alvoPouso(S, i);
  afastaInicio(S, i);
}

function iniciaUrubu(S, i) {
  var t = Math.floor(S.rnd() * 6);
  S.cx[i] = S.termX[t] + (S.rnd() - 0.5) * 60; S.cz[i] = S.termZ[t] + (S.rnd() - 0.5) * 60;
  S.raio[i] = 35 + S.rnd() * 35; S.alt[i] = 60 + S.rnd() * 110; S.tau[i] = 1.1;
  S.rel[i] = 100 + S.rnd() * 80; S.est[i] = t; S.rel2[i] = 0;
  var y = solo(S.campo, S.cx[i], S.cz[i]);
  S.px[i] = S.cx[i] + Math.cos(S.ang[i]) * S.raio[i]; S.pz[i] = S.cz[i] + Math.sin(S.ang[i]) * S.raio[i];
  S.py[i] = y + S.alt[i]; S.tx[i] = S.px[i]; S.ty[i] = S.py[i]; S.tz[i] = S.pz[i];
  S.taxa[i] = ESPECIES[S.sp[i]].taxa * 0.15; S.ampAlvo[i] = 0.2;   /* urubu quase só planeja */
}

function iniciaRapina(S, i) {
  var p = S.nFrente ? [S.fura[0], S.furz[0]] : sorteia(S, 'queimada'), r = S.rnd;
  var q = S.nFrente ? S.rnd() * S.nFrente : 0; q = Math.floor(q);
  if (S.nFrente) { p = [S.fura[q], S.furz[q]]; }
  S.cx[i] = p[0]; S.cz[i] = p[1]; S.dx[i] = p[0]; S.dz[i] = p[1];
  S.raio[i] = 45 + r() * 45; S.alt[i] = 35 + r() * 30; S.tau[i] = 0.7; S.sent[i] = r() < 0.5 ? -1 : 1;
  S.rel[i] = 25 + r() * 25; S.rel2[i] = 25 + r() * 15; S.est[i] = 0; S.taxa[i] = ESPECIES[S.sp[i]].taxa * 0.5; S.ampAlvo[i] = 0.12;
  var y = solo(S.campo, p[0], p[1]);
  S.px[i] = p[0] + Math.cos(S.ang[i]) * S.raio[i]; S.pz[i] = p[1] + Math.sin(S.ang[i]) * S.raio[i];
  S.py[i] = y + S.alt[i]; S.tx[i] = S.px[i]; S.ty[i] = S.py[i]; S.tz[i] = S.pz[i];
}

function iniciaGarca(S, i) {
  var p = pontoAgua(S, i, null);
  S.px[i] = p[0]; S.pz[i] = p[1]; S.qx[i] = p[0]; S.qz[i] = p[1]; S.est[i] = 0;
  S.rel[i] = 15 + S.rnd() * 70; S.tau[i] = 0.5; S.taxa[i] = 0;
  var y = solo(S.campo, p[0], p[1]) + alturaCorpo(ESPECIES[S.sp[i]]);
  S.py[i] = y; S.tx[i] = p[0]; S.ty[i] = y; S.tz[i] = p[1];
  S.ang[i] = S.rnd() * TAU; S.yaw[i] = S.rnd() * TAU;
}

function iniciaQuero(S, i) {
  var p = sorteia(S, 'lavrado'), leader = (i % 2 === 0);
  if (!leader) { var l = i - 1; S.lider[i] = l; S.px[i] = S.px[l] + 4; S.pz[i] = S.pz[l] + 2; S.tau[i] = 0.3; S.est[i] = 1; S.dx[i] = 4; S.dz[i] = 2; return; }
  S.cx[i] = p[0]; S.cz[i] = p[1]; S.hx[i] = p[0]; S.hz[i] = p[1]; S.dx[i] = p[0]; S.dz[i] = p[1];
  var y = solo(S.campo, p[0], p[1]) + alturaCorpo(ESPECIES[S.sp[i]]);
  S.px[i] = p[0]; S.py[i] = y; S.pz[i] = p[1]; S.tx[i] = p[0]; S.ty[i] = y; S.tz[i] = p[1];
  S.tau[i] = 0.3; S.est[i] = 1; S.rel[i] = S.rnd() * 6; S.rel2[i] = 40 + S.rnd() * 30;
}

function iniciaBando(S, i) {
  var f = S.fl[i];
  if (S.fIni[f] === S.fFim[f]) { S.fIni[f] = i; S.fFim[f] = i; }
  S.fFim[f] = i + 1;
  var p = S.nVer ? [S.verX[Math.floor(S.rnd() * S.nVer)], S.verZ[Math.floor(S.rnd() * S.nVer)]] : sorteia(S, 'lavrado');
  if (S.fIni[f] === i) { S.fTx[f] = p[0]; S.fTz[f] = p[1]; S.fAlt[f] = 25 + S.rnd() * 14; S.fRel[f] = 25 + S.rnd() * 20; S.fGlide[f] = 3 + S.rnd() * 4; }
  var o = S.fIni[f] === i ? p : [S.fTx[f], S.fTz[f]];
  S.px[i] = o[0] + (S.rnd() - 0.5) * 20; S.pz[i] = o[1] + (S.rnd() - 0.5) * 20;
  S.py[i] = solo(S.campo, S.px[i], S.pz[i]) + S.fAlt[f];
  var a = S.rnd() * TAU; S.vx[i] = Math.cos(a) * 11; S.vz[i] = Math.sin(a) * 11; S.vy[i] = 0;
  S.ph[i] = S.rnd() * TAU; S.taxa[i] = ESPECIES[S.sp[i]].taxa;
  S.ampAlvo[i] = 0.9; S.amp[i] = 0.9; S.tau[i] = 0.2;
}

/* se a ave nasce a menos de 60 m da câmera, leva-a para 60 m (nasce longe; nada aparece perto) */
function afastaInicio(S, i) {
  var c = S.cam, dx = S.px[i] - c.x, dy = S.py[i] - c.y, dz = S.pz[i] - c.z, d = Math.hypot(dx, dy, dz);
  if (d >= 60) return;
  var k = d > 1e-6 ? 60 / d : 0;
  if (k === 0) { S.px[i] = c.x + 60; S.pz[i] = c.z; return; }
  S.px[i] = c.x + dx * k; S.py[i] = c.y + dy * k; S.pz[i] = c.z + dz * k;
}

/* o alvo da ave vai para (x,y,z), mas nunca a menos de R_CAM da câmera e nunca abaixo do solo */
function gravaAlvo(S, i, x, y, z) {
  var c = S.cam, dx = x - c.x, dy = y - c.y, dz = z - c.z, d = Math.hypot(dx, dy, dz);
  if (!S.ver && d < R_CAM) {
    if (d < 1e-6) { dx = 1; dy = 0; dz = 0; d = 1; }
    var k = R_CAM / d; x = c.x + dx * k; y = c.y + dy * k; z = c.z + dz * k;
  }
  var g = solo(S.campo, x, z) + 0.5;
  S.tx[i] = x; S.ty[i] = y < g ? g : y; S.tz[i] = z;
}

function prende(v, a, b) { return v < a ? a : v > b ? b : v; }

/* ---- comportamento: urubus (térmica), rapinas (frente de fogo + mergulho), garças (água), queros (chão), bandos ---- */
function alvoUrubu(S, i, h) {
  var t = S.est[i];
  S.rel[i] -= h;
  if (S.rel[i] <= 0) { S.est[i] = (t + 1 + Math.floor(S.rnd() * 5)) % 6; S.rel[i] = 100 + S.rnd() * 80; }
  var dx = S.termX[S.est[i]] - S.cx[i], dz = S.termZ[S.est[i]] - S.cz[i], d = Math.hypot(dx, dz), st = Math.min(d, 1.2 * h);
  if (d > 1e-6) { S.cx[i] += dx / d * st; S.cz[i] += dz / d * st; }
  S.ang[i] += S.sent[i] * (VEL_URUBU / S.raio[i]) * h;
  var x = S.cx[i] + Math.cos(S.ang[i]) * S.raio[i], z = S.cz[i] + Math.sin(S.ang[i]) * S.raio[i];
  var y = solo(S.campo, x, z) + S.alt[i] + 10 * Math.sin(S.ang[i] * 0.5 + S.ph[i]);
  gravaAlvo(S, i, x, y, z);
}

/* o setor ativo da frente: um ponto sorteado da frente, e as aves de rapina pousam em pontos da frente a até 250 m dele */
function sorteiaSetor(S) {
  if (!S.nFrente) return;
  var q = Math.floor(S.rnd() * S.nFrente);
  S.setX = S.fura[q]; S.setZ = S.furz[q]; S.tSetor = 40 + S.rnd() * 30;
}

function frenteDoSetor(S) {
  var k, n = 0, pick, r = S.rnd();
  for (k = 0; k < S.nFrente; k++) if (Math.hypot(S.fura[k] - S.setX, S.furz[k] - S.setZ) < 250) n++;
  if (!n) return -1;
  pick = Math.floor(r * n);
  for (k = 0; k < S.nFrente; k++) if (Math.hypot(S.fura[k] - S.setX, S.furz[k] - S.setZ) < 250) { if (pick === 0) return k; pick--; }
  return -1;
}

function alvoRapina(S, i, h) {
  var c = S.cam;
  S.rel2[i] -= h;
  if (S.rel2[i] <= 0 && S.est[i] === 0 && S.nFrente) { var q = frenteDoSetor(S); if (q >= 0) { S.dx[i] = S.fura[q]; S.dz[i] = S.furz[q]; } S.rel2[i] = 25 + S.rnd() * 15; }
  var dx = S.dx[i] - S.cx[i], dz = S.dz[i] - S.cz[i], d = Math.hypot(dx, dz), st = Math.min(d, 10 * h);
  if (d > 1e-6) { S.cx[i] += dx / d * st; S.cz[i] += dz / d * st; }
  S.ang[i] += S.sent[i] * (VEL_RAPINA / S.raio[i]) * h;
  var cx = Math.cos(S.ang[i]), sx = Math.sin(S.ang[i]), dos = S.campo.dossel ? S.campo.dossel(S.cx[i], S.cz[i]) : 0;
  var yc = solo(S.campo, S.cx[i], S.cz[i]) + Math.max(S.alt[i], dos + 25);   /* acima do dossel: ≥ 25 m do chão na mata */
  if (S.est[i] === 0) {
    S.rel[i] -= h;
    if (S.rel[i] <= 0) {
      var dist = Math.hypot(S.cx[i] - c.x, S.cz[i] - c.z);
      if (dist > 130) { S.est[i] = 1; S.ox[i] = S.tx[i]; S.oy[i] = S.ty[i]; S.oz[i] = S.tz[i]; S.s[i] = 0; S.dur[i] = 2.4; S.amp[i] = 0; S.ampAlvo[i] = 0; }
      S.rel[i] = 8 + S.rnd() * 10;
    }
    gravaAlvo(S, i, S.cx[i] + cx * S.raio[i], yc, S.cz[i] + sx * S.raio[i]);
    return;
  }
  voo(S, i, h, S.cx[i] + cx * 10, solo(S.campo, S.cx[i], S.cz[i]) + 1.2, S.cz[i] + sx * 10, cx, sx);
}

/* mergulho (estado 1, ~2,4 s) e subida (estado 2, 4 s): interpola entre o ponto do círculo e o chão */
function voo(S, i, h, gx, gy, gz, cx, sx) {
  var e = ESPECIES[S.sp[i]];
  S.s[i] += h / S.dur[i];
  var s = Math.min(1, S.s[i]), k = S.est[i] === 1 ? s * s : s * s * (3 - 2 * s);
  if (S.est[i] === 1 && s >= 1) { S.est[i] = 2; S.ox[i] = gx; S.oy[i] = gy; S.oz[i] = gz; S.s[i] = 0; S.dur[i] = 4; S.ampAlvo[i] = 0.5; S.taxa[i] = e.taxa * 0.8; }
  else if (S.est[i] === 2 && s >= 1) { S.est[i] = 0; S.ampAlvo[i] = 0.12; S.taxa[i] = e.taxa * 0.5; S.rel[i] = 25 + S.rnd() * 25; }
  var tx = S.est[i] === 1 ? gx : S.cx[i] + cx * S.raio[i], tz = S.est[i] === 1 ? gz : S.cz[i] + sx * S.raio[i];
  var ty = S.est[i] === 1 ? gy : solo(S.campo, tx, tz) + S.alt[i];
  gravaAlvo(S, i, S.ox[i] + (tx - S.ox[i]) * k, S.oy[i] + (ty - S.oy[i]) * k, S.oz[i] + (tz - S.oz[i]) * k);
}

function corpoY(S, i, x, z) { return solo(S.campo, x, z) + alturaCorpo(ESPECIES[S.sp[i]]); }
var FUG = new Float64Array(2);

/* queros: o líder anda pelo chão (1 m/s), para, dá pulinhos e corre se o fogo ou a câmera chegam perto; o par segue */
function alvoQuero(S, i, h, fogo) {
  var c = S.cam, urg = vetorFuga(fogo, S.cx[i], S.cz[i], FUG), perto = Math.hypot(S.cx[i] - c.x, S.cz[i] - c.z) < 55;
  S.rel2[i] -= h;
  if (!S.ver && S.est[i] !== 3 && (urg > 0.05 || perto)) {   /* verificação (?faunaVer): o grupo fica parado para a foto */
    S.est[i] = 3; S.rel[i] = 5;
    if (urg > 0.05) { S.ox[i] = FUG[0]; S.oz[i] = FUG[1]; }
    else { var dx = S.cx[i] - c.x, dz = S.cz[i] - c.z, d = Math.hypot(dx, dz) || 1; S.ox[i] = dx / d; S.oz[i] = dz / d; }
  }
  var e = S.est[i];
  if (e === 0) walkQuero(S, i, h);
  else if (e === 1) paraQuero(S, i, h);
  else if (e === 2) pulaQuero(S, i, h);
  else { S.cx[i] += S.ox[i] * 4.5 * h; S.cz[i] += S.oz[i] * 4.5 * h; S.rel[i] -= h; if (S.rel[i] <= 0) { S.est[i] = 1; S.rel[i] = 3 + S.rnd() * 5; } }
  var pulo = S.est[i] === 2 ? Math.sin(Math.PI * S.s[i]) * 3 : 0, x = S.est[i] === 2 ? S.ox[i] + (S.qx[i] - S.ox[i]) * S.s[i] : S.cx[i];
  var z = S.est[i] === 2 ? S.oz[i] + (S.qz[i] - S.oz[i]) * S.s[i] : S.cz[i];
  gravaAlvo(S, i, x, corpoY(S, i, x, z) + pulo, z);
  S.ampAlvo[i] = S.est[i] >= 2 ? 0.8 : 0; S.taxa[i] = S.est[i] >= 2 ? ESPECIES[S.sp[i]].taxa : 0;
}

function sorteiaDoLar(S, i, raio) {
  var a = S.rnd() * TAU, r = S.rnd() * raio, m = S.L / 2 - MARGEM;
  S.dx[i] = prende(S.hx[i] + Math.cos(a) * r, -m, m); S.dz[i] = prende(S.hz[i] + Math.sin(a) * r, -m, m);
}

function walkQuero(S, i, h) {
  var dx = S.dx[i] - S.cx[i], dz = S.dz[i] - S.cz[i], d = Math.hypot(dx, dz), st = Math.min(d, h);
  if (d > 1e-6) { S.cx[i] += dx / d * st; S.cz[i] += dz / d * st; }
  if (d < 0.3) { S.est[i] = 1; S.rel[i] = 3 + S.rnd() * 5; }
}

function paraQuero(S, i, h) {
  S.rel[i] -= h;
  if (S.rel[i] > 0) return;
  if (S.rel2[i] <= 0) {
    var a = S.rnd() * TAU, r = 12 + S.rnd() * 13, m = S.L / 2 - MARGEM;
    S.qx[i] = prende(S.cx[i] + Math.cos(a) * r, -m, m); S.qz[i] = prende(S.cz[i] + Math.sin(a) * r, -m, m);
    S.ox[i] = S.cx[i]; S.oz[i] = S.cz[i]; S.s[i] = 0; S.dur[i] = 1.6; S.est[i] = 2; return;
  }
  sorteiaDoLar(S, i, 18); S.est[i] = 0;
}

function pulaQuero(S, i, h) {
  S.s[i] += h / S.dur[i];
  if (S.s[i] >= 1) { S.s[i] = 1; S.cx[i] = S.qx[i]; S.cz[i] = S.qz[i]; S.est[i] = 1; S.rel[i] = 3 + S.rnd() * 5; S.rel2[i] = 40 + S.rnd() * 30; }
}

/* garças: param em pé à beira da água; voam devagar, com o pescoço recolhido, para outra beira */
function alvoGarca(S, i, h) {
  var c = S.cam, perto = Math.hypot(S.px[i] - c.x, S.pz[i] - c.z) < 90;
  if (S.est[i] === 0) {
    S.rel[i] -= h;
    if (S.rel[i] <= 0 || (perto && !S.ver)) iniciaVooGarca(S, i, perto ? [c.x, c.z] : [S.px[i], S.pz[i]]);   /* com ?faunaVer a garça fica parada */
    gravaAlvo(S, i, S.qx[i], corpoY(S, i, S.qx[i], S.qz[i]), S.qz[i]);
    return;
  }
  S.s[i] += h / S.dur[i];
  var s = Math.min(1, S.s[i]), e = s * s * (3 - 2 * s);
  var x = S.ox[i] + (S.qx[i] - S.ox[i]) * e, z = S.oz[i] + (S.qz[i] - S.oz[i]) * e;
  gravaAlvo(S, i, x, corpoY(S, i, x, z) + 10 * Math.sin(Math.PI * s), z);
  if (s >= 1) { S.est[i] = 0; S.rel[i] = 40 + S.rnd() * 60; S.ampAlvo[i] = 0; S.taxa[i] = 0; }
}

function iniciaVooGarca(S, i, longe) {
  var p = pontoAgua(S, i, longe), d = Math.hypot(p[0] - S.tx[i], p[1] - S.tz[i]);
  S.est[i] = 1; S.ox[i] = S.tx[i]; S.oz[i] = S.tz[i]; S.qx[i] = p[0]; S.qz[i] = p[1];
  S.s[i] = 0; S.dur[i] = Math.max(5, d / 7); S.ampAlvo[i] = 0.9; S.taxa[i] = ESPECIES[S.sp[i]].taxa;
}

/* bandos: boids leves (coesão, alinhamento, separação), rumo a uma vereda; o fogo e a câmera empurram */
function bandoPasso(S, f, h, fogo) {
  var a = S.fIni[f], b = S.fFim[f], n = b - a, i, j, mx = 0, my = 0, mz = 0, vx = 0, vy = 0, vz = 0;
  if (n <= 0) return;
  for (i = a; i < b; i++) { mx += S.px[i]; my += S.py[i]; mz += S.pz[i]; vx += S.vx[i]; vy += S.vy[i]; vz += S.vz[i]; }
  mx /= n; my /= n; mz /= n; vx /= n; vy /= n; vz /= n;
  flockGuia(S, f, h, mx, mz);
  var glide = S.fGlide[f] < 1 && S.fGlide[f] > 0, c = S.cam, lim = R_CAM + 30;
  for (i = a; i < b; i++) {
    var ax = (mx - S.px[i]) * 0.25 + (vx - S.vx[i]) * 1.2, ay = (my - S.py[i]) * 0.1 - S.vy[i] * 0.3 + (vy - S.vy[i]) * 0.4, az = (mz - S.pz[i]) * 0.25 + (vz - S.vz[i]) * 1.2;
    var dT = Math.hypot(S.fTx[f] - mx, S.fTz[f] - mz) || 1;
    ax += (S.fTx[f] - mx) / dT * 2.5; az += (S.fTz[f] - mz) / dT * 2.5;
    for (j = a; j < b; j++) if (j !== i) {
      var sx = S.px[i] - S.px[j], sy = S.py[i] - S.py[j], sz = S.pz[i] - S.pz[j], d2 = sx * sx + sy * sy + sz * sz;
      if (d2 < 16 && d2 > 1e-6) { ax += sx / d2 * 4; ay += sy / d2 * 4; az += sz / d2 * 4; }
    }
    var yD = solo(S.campo, S.px[i], S.pz[i]) + S.fAlt[f];
    ay += (yD - S.py[i]) * 0.8;
    var cx = S.px[i] - c.x, cy = S.py[i] - c.y, cz = S.pz[i] - c.z, dc = Math.hypot(cx, cy, cz);
    if (!S.ver && dc < lim) { var kc = (lim - dc) * 1.2 / Math.max(dc, 1); ax += cx * kc; ay += cy * kc; az += cz * kc; }
    var urg = vetorFuga(fogo, S.px[i], S.pz[i], FUG);
    ax += FUG[0] * urg * 12; az += FUG[1] * urg * 12;
    var m = S.L / 2 - MARGEM;
    if (S.px[i] > m) ax -= 6; if (S.px[i] < -m) ax += 6; if (S.pz[i] > m) az -= 6; if (S.pz[i] < -m) az += 6;
    S.vx[i] += ax * h; S.vy[i] += ay * h; S.vz[i] += az * h;
    var sp = Math.hypot(S.vx[i], S.vy[i], S.vz[i]), want = prende(sp, 10, 16);
    if (sp > 1e-6 && want !== sp) { S.vx[i] *= want / sp; S.vy[i] *= want / sp; S.vz[i] *= want / sp; }
    S.px[i] += S.vx[i] * h; S.py[i] += S.vy[i] * h; S.pz[i] += S.vz[i] * h;
    S.ampAlvo[i] = glide ? 0.2 : 0.9;
    S.taxa[i] = ESPECIES[S.sp[i]].taxa * (glide ? 0.25 : 1);
  }
}

function flockGuia(S, f, h, mx, mz) {
  S.fRel[f] -= h; S.fGlide[f] -= h;
  if (S.fGlide[f] <= 0) S.fGlide[f] = 3 + S.rnd() * 4;
  if (!S.ver && (S.fRel[f] <= 0 || Math.hypot(mx - S.fTx[f], mz - S.fTz[f]) < 40)) {
    var p = S.nVer ? [S.verX[Math.floor(S.rnd() * S.nVer)], S.verZ[Math.floor(S.rnd() * S.nVer)]] : sorteia(S, 'lavrado');
    S.fTx[f] = p[0]; S.fTz[f] = p[1]; S.fRel[f] = 25 + S.rnd() * 20;
  }
}

/* orientação: rumo pelo voo (velocidade suavizada), inclinação de subida e arfagem; a curva dá o giro (roll) */
function orienta(S, i, h) {
  var k6 = 1 - Math.exp(-h * 6), ya = 1 - Math.exp(-h * 4);
  S.ovx[i] += ((S.px[i] - S.ppx[i]) / h - S.ovx[i]) * k6;
  S.ovy[i] += ((S.py[i] - S.ppy[i]) / h - S.ovy[i]) * k6;
  S.ovz[i] += ((S.pz[i] - S.ppz[i]) / h - S.ovz[i]) * k6;
  var hs = Math.hypot(S.ovx[i], S.ovz[i]);
  if (hs > 0.3) {
    var dy = wrapAng(Math.atan2(S.ovx[i], S.ovz[i]) - S.yaw[i]);
    S.yrate[i] += (dy / h - S.yrate[i]) * ya;
    S.yaw[i] = wrapAng(S.yaw[i] + dy * ya);
  } else S.yrate[i] *= 1 - ya;
  var pt = prende(Math.atan2(S.ovy[i], hs), -0.5, 0.5), rt = prende(Math.atan(hs * S.yrate[i] / G), -0.6, 0.6);
  S.pitch[i] += (pt - S.pitch[i]) * ya; S.roll[i] += (rt - S.roll[i]) * ya;
}

function segue(S, i, h) {
  var k = 1 - Math.exp(-h / S.tau[i]);
  S.px[i] += (S.tx[i] - S.px[i]) * k; S.py[i] += (S.ty[i] - S.py[i]) * k; S.pz[i] += (S.tz[i] - S.pz[i]) * k;
}

/* pouso: anda para o alvo em TEMPO_POUSO (0,4 s) */
function atualizaPouso(S, i, h) {
  var d = alvoPouso(S, i) - S.pou[i], lim = h / TEMPO_POUSO;
  S.pou[i] += prende(d, -lim, lim);
}

function passo(S, h, fogo) {
  S.tFrente -= h;
  if (S.tFrente <= 0) { S.nFrente = pontosDaFrente(fogo, S.fura, S.furz, 512); S.tFrente = 1; }
  S.tSetor -= h; if (S.tSetor <= 0) sorteiaSetor(S);
  var N = S.N, i, k;
  for (i = 0; i < N; i++) { S.ppx[i] = S.px[i]; S.ppy[i] = S.py[i]; S.ppz[i] = S.pz[i]; }
  for (i = 0; i < N; i++) {
    var kd = S.kind[i];
    if (kd === TIPO.URUBU) alvoUrubu(S, i, h);
    else if (kd === TIPO.RAPINA) alvoRapina(S, i, h);
    else if (kd === TIPO.GARCA) alvoGarca(S, i, h);
    else if (kd === TIPO.QUERO) {
      if (S.lider[i] >= 0) { k = S.lider[i]; S.ampAlvo[i] = S.ampAlvo[k]; S.taxa[i] = S.taxa[k]; gravaAlvo(S, i, S.tx[k] + S.dx[i], corpoY(S, i, S.tx[k] + S.dx[i], S.tz[k] + S.dz[i]), S.tz[k] + S.dz[i]); }
      else alvoQuero(S, i, h, fogo);
    }
    if (kd !== TIPO.BANDO) segue(S, i, h);
    atualizaPouso(S, i, h);
  }
  for (k = 0; k < 2; k++) if (S.fFim[k] > S.fIni[k]) bandoPasso(S, k, h, fogo);
  for (i = 0; i < N; i++) {
    orienta(S, i, h);
    S.ph[i] = (S.ph[i] + S.taxa[i] * h) % TAU;
    S.amp[i] += (S.ampAlvo[i] - S.amp[i]) * (1 - Math.exp(-h * 3));
  }
}

/* avança a simulação; sub-passos de PASSO_MAX para o voo não saltar */
export function atualizaSimulacao(S, dt, cam, fogo) {
  S.cam = cam;
  if (!(dt > 0)) return;
  if (S.ficha) { fichaPasso(S, dt); return; }
  var n = Math.ceil(dt / PASSO_MAX), h = dt / n, k;
  for (k = 0; k < n; k++) passo(S, h, fogo);
}

/* instância (STRIDE = 48 floats, 12 vec4; ver fauna.js): centro+fase, eixo X+amplitude, eixo Y+pouso, eixo Z+corda,
   corpo (L, raio, meia envergadura, diedro), pernas/cauda/bico/pescoço pousado, cabeça/pescoço em voo/leque/inclinação,
   linha da paleta/mão/forma do pescoço em voo/desl. do bater, afunilamento/largura da cauda */
function escreveAve(S, i, o, b, ox, oz) {
  var yw = S.yaw[i], sy = Math.sin(yw), cy = Math.cos(yw), sp = Math.sin(S.pitch[i]), cp = Math.cos(S.pitch[i]);
  var zx = sy * cp, zy = sp, zz = cy * cp, xx = cy, xz = -sy;        // X0 = (cy,0,-sy)
  var yx = zy * xz, yy = zz * xx - zx * xz, yz = -zy * xx;            // Y0 = Z x X0
  var sr = Math.sin(S.roll[i]), cr = Math.cos(S.roll[i]), e = ESPECIES[S.sp[i]];
  o[b] = S.px[i] - ox; o[b + 1] = S.py[i]; o[b + 2] = S.pz[i] - oz; o[b + 3] = S.ph[i];
  o[b + 4] = cr * xx - sr * yx; o[b + 5] = -sr * yy; o[b + 6] = cr * xz - sr * yz; o[b + 7] = e.amp * S.amp[i];
  o[b + 8] = sr * xx + cr * yx; o[b + 9] = cr * yy; o[b + 10] = sr * xz + cr * yz; o[b + 11] = S.pou[i];
  o[b + 12] = zx; o[b + 13] = zy; o[b + 14] = zz; o[b + 15] = e.corda;
  o[b + 16] = e.bl; o[b + 17] = e.raio; o[b + 18] = e.env; o[b + 19] = e.dih;
  o[b + 20] = e.perna; o[b + 21] = e.cauda; o[b + 22] = e.bico; o[b + 23] = e.pescoco;
  o[b + 24] = e.hr; o[b + 25] = e.pescV; o[b + 26] = e.leque; o[b + 27] = e.incl;
  o[b + 28] = e.linha; o[b + 29] = e.mao; o[b + 30] = e.zPesc; o[b + 31] = e.desl;
  o[b + 32] = e.afun; o[b + 33] = e.cw; o[b + 34] = e.fc; o[b + 35] = e.asp;
  for (var q = 0; q < 10; q++) o[b + 36 + q] = e.pts[q];   /* pescoço em pousada: S0 e os pontos de Catmull-Rom (z, y) */
  o[b + 46] = 0; o[b + 47] = 0;
}

/* escreve as aves de uma família (0 planador, 1 pernalta, 2 quero, 3 papagaio) em out, STRIDE floats por ave,
   relativas à origem (ox,oz). Devolve a contagem. */
export function escreveAves(S, out, ox, oz, familia) {
  var a = S.faixa[familia][0], b = S.faixa[familia][1], n = 0, i;
  for (i = a; i < b; i++, n++) escreveAve(S, i, out, n * STRIDE, ox, oz);
  return n;
}

/* VERIFICAÇÃO (?faunaVer=grupo): só para as fotos. Põe o grupo 20 a 25 m à frente da câmera inicial (sobre o vetor de frente).
   Com ?faunaVer, o sombreador NÃO corta as aves a menos de 40 m (uniforme uVerDist), a câmera não empurra os alvos e o
   bando não troca de vereda. O comportamento normal (sem ?faunaVer) segue a regra dos 40 m.
   grupo: urubu | gaviao | garca | queroquero | bando. */
var GRUPO_VER = { urubu: [TIPO.URUBU], gaviao: [TIPO.RAPINA], garca: [TIPO.GARCA], queroquero: [TIPO.QUERO], bando: [TIPO.BANDO] };
export function posicionaParaVer(S, grupo, cam) {
  var tipos = GRUPO_VER[grupo]; if (!tipos) return 0;
  var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  var F = [-sy * cp, sp, -cy * cp], Rt = [cy, 0, -sy], n = 0, i, d, lat, x, z, y, g, k;
  var fila = [], passoFila = 0;
  if (S.ficha) {   /* ficha: o grupo em fila lateral, todos à mesma distância, um ao lado do outro */
    for (i = 0; i < S.N; i++) if (tipos.indexOf(S.kind[i]) >= 0) fila.push(i);
    fila.forEach(function (j) { passoFila = Math.max(passoFila, 2.6 * ESPECIES[S.sp[j]].env); });
  }
  for (i = 0; i < S.N; i++) {
    if (tipos.indexOf(S.kind[i]) < 0) continue;
    if (S.ficha) { d = S.ficha; lat = (fila.indexOf(i) - (fila.length - 1) / 2) * passoFila; }
    else { d = 20 + S.rnd() * 5; lat = 0; }   /* 20 a 25 m, sobre o vetor de frente da câmera */
    x = cam.x + F[0] * d + Rt[0] * lat; z = cam.z + F[2] * d + Rt[2] * lat;
    g = solo(S.campo, x, z); k = S.kind[i];
    if (k === TIPO.QUERO || k === TIPO.GARCA) y = g + alturaCorpo(ESPECIES[S.sp[i]]);
    else if (S.ficha) y = cam.y + S.fichaAlt;   /* ficha: na altura dos olhos (perfil) ou acima (?faunaFichaAlt, vista de baixo) */
    else y = cam.y + 3 + S.rnd() * 5;   /* voadores: 3 a 8 m acima dos olhos */
    S.px[i] = x; S.py[i] = y; S.pz[i] = z; S.tx[i] = x; S.ty[i] = y; S.tz[i] = z;
    S.ppx[i] = x; S.ppy[i] = y; S.ppz[i] = z;
    S.pou[i] = alvoPouso(S, i);
    if (k === TIPO.URUBU) { S.raio[i] = 40; S.cx[i] = x - Math.cos(S.ang[i]) * 40; S.cz[i] = z - Math.sin(S.ang[i]) * 40; S.alt[i] = y - g; S.rel[i] = 1e9; }
    if (k === TIPO.RAPINA) { S.cx[i] = x; S.cz[i] = z; S.raio[i] = 6; S.dx[i] = x; S.dz[i] = z; S.alt[i] = y - g; S.rel2[i] = 1e9; S.rel[i] = 1e9; }
    if (k === TIPO.GARCA) { S.qx[i] = x; S.qz[i] = z; S.est[i] = 0; S.rel[i] = 1e9; }
    if (k === TIPO.QUERO) { S.cx[i] = x; S.cz[i] = z; S.hx[i] = x; S.hz[i] = z; S.rel[i] = 1e9; }
    if (k === TIPO.BANDO) {
      var f = S.fl[i]; S.fTx[f] = x; S.fTz[f] = z; S.fRel[f] = 1e9; S.fAlt[f] = y - g;
      S.px[i] = x + (S.rnd() - 0.5) * 8; S.pz[i] = z + (S.rnd() - 0.5) * 8; S.py[i] = y;
      S.vx[i] = 11 * Rt[0]; S.vz[i] = 11 * Rt[2]; S.vy[i] = 0;
      S.ppx[i] = S.px[i]; S.ppz[i] = S.pz[i]; S.ppy[i] = S.py[i];
    }
    if (S.ficha) {   /* ficha: parada, de perfil (voa para a direita da câmera), sem inclinar */
      S.px[i] = x; S.py[i] = y; S.pz[i] = z;
      S.yaw[i] = Math.atan2(Rt[0], Rt[2]); S.pitch[i] = 0; S.roll[i] = 0;
      S.amp[i] = S.ampAlvo[i];
    }
    n++;
  }
  return n;
}

/* ficha (?faunaVer=grupo&faunaFicha=dist): só bate as asas; a ave não anda nem vira. Só para conferir a malha nos prints. */
function fichaPasso(S, dt) {
  for (var i = 0; i < S.N; i++) S.ph[i] = (S.ph[i] + S.taxa[i] * dt) % TAU;
}

export function resumo(S) {
  var por = {};
  ESPECIES.forEach(function (e, k) { por[e.nome] = S.contagem[k]; });
  return { total: S.N, grandes: S.nG, pequenas: S.nP, porEspecie: por, frente: S.nFrente };
}
