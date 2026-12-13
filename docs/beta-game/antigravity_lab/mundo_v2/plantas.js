/* ==========================================================================
   plantas.js — TABELA DE TIPOS de planta (PONTO DE TROCA da flora definitiva).

   Para trocar a flora: mexa só aqui.
     TIPOS    cada tipo = uma malha (builder -> {pos, col, uv}) + o material que a desenha
              ('malha' = árvore/palmeira: tronco com casca em vértice + cartões de folhagem
               com alfa procedural; 'capim' = touceira; 'cartao' = cartões cruzados com
               silhueta irregular, usados no médio (árvore) e no longe (mancha de copa))
              + pedaços de instâncias.
     TABELA   quem nasce em cada classe do mapa (probabilidade por célula de 10 m),
              e o que cada ANEL DE DISTÂNCIA desenha (anel 0 perto, 1 médio, 2 longe):
              fração mantida (subconjunto aninhado: a mesma árvore em qualquer anel),
              escala e o tipo usado ("tipoMap": tipo base -> tipo do anel, -1 = some).
   Convenção do uv nas malhas: (-1,-1) = tronco/casca; (0.5,0.5) = folhagem sempre visível
   (capim, palmas); 0..1 = cartão de folhagem (o shader recorta a silhueta).
   ========================================================================== */

/* ILUSTRAÇÃO: probabilidade por célula de 10 m da árvore do lavrado (antes 0,035 no chão e 0,12 só em cima: duas densidades) */
var P_LAVRADO = 0.12;

var SOLN = (function () { var v = [0.42, 0.78, 0.46], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
var PTO = [0.5, 0.5], TRONCO_UV = [-1, -1];

function normaliza(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function lerpCor(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function rnd(i, s) { var x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); }

/* acumulador de triângulos soltos: cor por vértice, uv por vértice e luz fixa "assada" por face */
function criaMalha() {
  var pos = [], col = [], uv = [];
  return {
    tri: function (a, b, c, ca, cb, cc, ua, ub, uc) {
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      var ndl = (nx * SOLN[0] + ny * SOLN[1] + nz * SOLN[2]) / l, luz = 0.7 + 0.38 * Math.abs(ndl);
      var P = [a, b, c], C = [ca, cb, cc], UV = [ua, ub, uc];
      for (var i = 0; i < 3; i++) {
        pos.push(P[i][0], P[i][1], P[i][2]); col.push(C[i][0] * luz, C[i][1] * luz, C[i][2] * luz); uv.push(UV[i][0], UV[i][1]);
      }
    },
    fim: function () { return { pos: new Float32Array(pos), col: new Float32Array(col), uv: new Float32Array(uv) }; }
  };
}

/* tronco de n lados, de y0 a y1, raio r0 -> r1, com desvio x e casca (cor alternada por faixa) */
function tronco(m, n, r0, r1, y0, y1, dx0, dx1, cor0, cor1) {
  for (var i = 0; i < n; i++) {
    var a0 = i / n * 6.2832, a1 = (i + 1) / n * 6.2832, k = 0.84 + 0.26 * rnd(i, 3.7); // um tom por coluna: sem corte entre trechos
    var ca = [cor0[0] * k, cor0[1] * k, cor0[2] * k], cb = [cor1[0] * k, cor1[1] * k, cor1[2] * k];
    var p0 = [Math.cos(a0) * r0 + dx0, y0, Math.sin(a0) * r0], p1 = [Math.cos(a1) * r0 + dx0, y0, Math.sin(a1) * r0];
    var q0 = [Math.cos(a0) * r1 + dx1, y1, Math.sin(a0) * r1], q1 = [Math.cos(a1) * r1 + dx1, y1, Math.sin(a1) * r1];
    m.tri(p0, q0, p1, ca, cb, ca, TRONCO_UV, TRONCO_UV, TRONCO_UV); m.tri(p1, q0, q1, ca, cb, cb, TRONCO_UV, TRONCO_UV, TRONCO_UV);
  }
}
/* galho: prisma triangular fino do ponto a ao ponto b */
function galho(m, a, b, r, cor) {
  var dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, px = -dz / l * r, pz = dx / l * r;
  var A1 = [a[0] + px, a[1], a[2] + pz], A2 = [a[0] - px, a[1], a[2] - pz], B = [b[0], b[1], b[2]], T = [a[0], a[1] - r, a[2]];
  m.tri(A1, B, A2, cor, cor, cor, TRONCO_UV, TRONCO_UV, TRONCO_UV); m.tri(A1, A2, T, cor, cor, cor, TRONCO_UV, TRONCO_UV, TRONCO_UV);
}
/* cartão de folhagem: quadrilátero (2 triângulos) em (cx,cy,cz), meia-largura rx, meia-altura ry, guinada e inclinação */
function folha(m, cx, cy, cz, rx, ry, guin, incl, corPe, corTopo) {
  var cg = Math.cos(guin), sg = Math.sin(guin), ci = Math.cos(incl), si = Math.sin(incl);
  function V(u, v) { // u,v em -1..1
    var x = u * rx, y = v * ry * ci, z = v * ry * si;
    return [cx + x * cg + z * sg, cy + y, cz - x * sg + z * cg];
  }
  var a = V(-1, -1), b = V(1, -1), c = V(1, 1), d = V(-1, 1), ca = lerpCor(corPe, corTopo, 0.1), cb = lerpCor(corPe, corTopo, 0.95);
  m.tri(a, b, c, ca, ca, cb, [0, 0], [1, 0], [1, 1]); m.tri(a, c, d, ca, cb, cb, [0, 0], [1, 1], [0, 1]);
}

var CASCA_A = [0.27, 0.2, 0.14], CASCA_B = [0.36, 0.28, 0.2], CASCA_C = [0.4, 0.32, 0.23], CARVAO_C = [0.06, 0.052, 0.046];

function arvoreMata() { // tronco alto com galhos + 22 cartões de folhagem (~80 triângulos)
  var m = criaMalha(), i;
  tronco(m, 7, 0.46, 0.3, 0, 7, 0, 0.2, CASCA_A, CASCA_B);
  tronco(m, 7, 0.52, 0.46, -0.3, 0, 0, 0, CASCA_A, CASCA_A); // pé alargado
  tronco(m, 7, 0.3, 0.16, 7, 13, 0.2, 0.9, CASCA_B, CASCA_C);
  galho(m, [0.5, 9, 0], [3.2, 12.5, 1.2], 0.14, CASCA_B); galho(m, [0.6, 10, 0], [-2.6, 13.5, -1.6], 0.14, CASCA_B);
  for (i = 0; i < 22; i++) {
    var a = rnd(i, 1) * 6.2832, r = 0.5 + 3.8 * Math.sqrt(rnd(i, 2)), y = 12.2 + 5.2 * rnd(i, 3) - 1.2 * (r / 4.3);
    folha(m, Math.cos(a) * r + 0.8, y, Math.sin(a) * r, 2.7 + 1.5 * rnd(i, 4), 2.1 + 1.1 * rnd(i, 5), rnd(i, 6) * 3.1416, (rnd(i, 7) - 0.35) * 1.3, [0.12, 0.3, 0.09], [0.22, 0.46, 0.15]);
  }
  return m.fim();
}
function arvoreLavrado() { // caimbé: baixo, tortuoso, copa larga e achatada (~50 triângulos, 4 a 7 m)
  var m = criaMalha(), i;
  tronco(m, 5, 0.26, 0.2, 0, 1.6, 0, 0.5, [0.2, 0.16, 0.12], [0.3, 0.24, 0.18]);
  tronco(m, 5, 0.2, 0.12, 1.6, 3.1, 0.5, -0.1, [0.2, 0.16, 0.12], [0.3, 0.24, 0.18]);
  galho(m, [0.1, 2.6, 0], [1.9, 3.9, 0.8], 0.09, [0.28, 0.22, 0.16]); galho(m, [0.1, 2.9, 0], [-1.7, 4.0, -0.9], 0.09, [0.28, 0.22, 0.16]);
  for (i = 0; i < 10; i++) {
    var a = rnd(i, 11) * 6.2832, r = 0.4 + 2.0 * Math.sqrt(rnd(i, 12));
    folha(m, Math.cos(a) * r, 3.6 + 1.1 * rnd(i, 13), Math.sin(a) * r, 1.6 + 0.8 * rnd(i, 14), 1.1 + 0.5 * rnd(i, 15), rnd(i, 16) * 3.1416, 0.9 + 0.5 * rnd(i, 17), [0.28, 0.34, 0.12], [0.46, 0.52, 0.2]);
  }
  return m.fim();
}
function buriti() { // palmeira: estipe liso e 12 palmas em arco (~40 triângulos, 12 a 16 m)
  var m = criaMalha();
  tronco(m, 6, 0.26, 0.2, 0, 12, 0, 0, [0.42, 0.38, 0.3], [0.52, 0.46, 0.35]);
  for (var i = 0; i < 12; i++) {
    var a = i / 12 * 6.2832 + rnd(i, 21) * 0.3, ca = Math.cos(a), sa = Math.sin(a), cl = [0.1, 0.3, 0.1], cp = [0.24, 0.52, 0.17], lg = 0.7;
    var base = [ca * 0.2, 12, sa * 0.2], meio = [ca * 2.6, 13.3 + rnd(i, 22), sa * 2.6], ponta = [ca * 5.2, 11.8 - rnd(i, 23), sa * 5.2];
    var lx = -sa * lg, lz = ca * lg;
    m.tri(base, [meio[0] + lx, meio[1], meio[2] + lz], [meio[0] - lx, meio[1], meio[2] - lz], cl, cp, cp, PTO, PTO, PTO);
    m.tri([meio[0] + lx, meio[1], meio[2] + lz], ponta, [meio[0] - lx, meio[1], meio[2] - lz], cp, cl, cp, PTO, PTO, PTO);
  }
  return m.fim();
}
function capim() { // touceira de 4 lâminas (4 triângulos), 0,6 a 0,9 m
  var m = criaMalha(), pe = [0.36, 0.34, 0.14], topo = [0.82, 0.76, 0.4];
  for (var i = 0; i < 4; i++) {
    var a = i / 4 * 6.2832 + 0.4, ca = Math.cos(a), sa = Math.sin(a), l = 0.13;
    m.tri([ca * 0.06 - sa * l, 0, sa * 0.06 + ca * l], [ca * 0.06 + sa * l, 0, sa * 0.06 - ca * l], [ca * 0.55, 0.85, sa * 0.55], pe, pe, topo, PTO, PTO, PTO);
  }
  return m.fim();
}
/* variantes CARBONIZADAS (modo "Hoje", dentro da cicatriz, só no anel perto): tronco que afina, inclinado, com galhos quebrados */
function troncoQueimadoMata() {
  var m = criaMalha(), i;
  tronco(m, 6, 0.44, 0.2, 0, 6, 0, 0.9, CARVAO_C, CARVAO_C);
  tronco(m, 6, 0.2, 0.05, 6, 11.5, 0.9, 2.4, CARVAO_C, CARVAO_C);
  for (i = 0; i < 5; i++) { var a = rnd(i, 31) * 6.2832, y = 5 + 1.2 * i, l = 1.4 + 1.6 * rnd(i, 32); galho(m, [0.4 + 0.2 * i, y, 0], [0.4 + 0.2 * i + Math.cos(a) * l, y + 0.8 + rnd(i, 33) * 1.2, Math.sin(a) * l], 0.07, CARVAO_C); }
  return m.fim();
}
function troncoQueimadoLavrado() {
  var m = criaMalha();
  tronco(m, 5, 0.24, 0.13, 0, 1.5, 0, 0.5, CARVAO_C, CARVAO_C); tronco(m, 5, 0.13, 0.05, 1.5, 3.0, 0.5, -0.2, CARVAO_C, CARVAO_C);
  galho(m, [0.1, 2.3, 0], [1.5, 3.2, 0.6], 0.06, CARVAO_C); galho(m, [0.1, 2.6, 0], [-1.3, 3.4, -0.7], 0.06, CARVAO_C); galho(m, [0.2, 1.8, 0], [0.9, 2.1, -1.0], 0.05, CARVAO_C);
  return m.fim();
}
function buritiQueimado() {
  var m = criaMalha(), i;
  tronco(m, 6, 0.26, 0.12, 0, 11, 0, 0.6, CARVAO_C, CARVAO_C);
  for (i = 0; i < 5; i++) { var a = i / 5 * 6.2832; galho(m, [0.6, 11, 0], [0.6 + Math.cos(a) * 1.6, 10 - rnd(i, 41), Math.sin(a) * 1.6], 0.06, CARVAO_C); }
  return m.fim();
}
/* cartões cruzados: 2 quadriláteros em X; a silhueta sai do uv no material */
export function cartaoCruzado(larg, alt) {
  var pos = [], uv = [], col = [], h = larg / 2;
  [0, 1.5708].forEach(function (a) {
    var c = Math.cos(a) * h, s = Math.sin(a) * h;
    var q = [[-c, 0, -s, 0, 0], [c, 0, s, 1, 0], [c, alt, s, 1, 1], [-c, 0, -s, 0, 0], [c, alt, s, 1, 1], [-c, alt, -s, 0, 1]];
    q.forEach(function (p) { pos.push(p[0], p[1], p[2]); uv.push(p[3], p[4]); col.push(1, 1, 1); });
  });
  return { pos: new Float32Array(pos), col: new Float32Array(col), uv: new Float32Array(uv) };
}

/* caimbé do lavrado: 10 variantes (a..j = células 0,1,2,32..38; queimadas 3/4), mesma ordem da caimbé 3D (arvores_scan.js) */
var CELULAS_CAIMBE = [0, 1, 2, 32, 33, 34, 35, 36, 37, 38], QUEIM_CAIMBE = [3, 4, 3, 4, 3, 4, 3, 4, 3, 4];

/* material: 'malha' | 'capim' | 'cartao' | 'atlas' (cartão do atlas_biomas: atlas.cells = células, atlas.queim = célula depois do fogo, -1 some). forma = [cx, cy, rx, ry] da silhueta no uv; copa = cor; tronco = desenha tronco */
var TIPOS = [
  /* 0 */ { nome: 'arvoreMata', material: 'malha', geo: arvoreMata, pedaco: 4, pedacos: 160 },
  /* 1 */ { nome: 'arvoreLavrado', material: 'malha', geo: arvoreLavrado, pedaco: 4, pedacos: 110 },
  /* 2 */ { nome: 'buriti', material: 'malha', geo: buriti, pedaco: 4, pedacos: 90 },
  /* 3 */ { nome: 'capim', material: 'atlas', pedaco: 16, pedacos: 260, atlas: { cells: [14, 15, 16, 17, 18, 19], queim: [20, 21, 20, 21, 20, 21], quad: true, capim: true, escala: 1 } },
  /* 4 */ { nome: 'cartaoMata', material: 'atlas', pedaco: 8, pedacos: 1200, atlas: { cells: [26, 27, 28, 43, 44, 45, 46, 47, 48, 49], queim: [-1, -1, -1, -1, -1, -1, -1, -1, -1, -1], quad: true, variante: true, dossel: true, wide: 2.4 } }, // 10 variantes (ids mata, mata_v04..v10): hashPos escolhe
  /* 5 */ { nome: 'cartaoLavrado', material: 'atlas', pedaco: 8, pedacos: 600, atlas: { cells: CELULAS_CAIMBE, queim: QUEIM_CAIMBE, quad: true, escala: 1, someAlto: true, variante: true } }, // someAlto: de cima vira copa 3D (gl/copas_alto.js)
  /* 6 */ { nome: 'cartaoBuriti', material: 'atlas', pedaco: 8, pedacos: 170, atlas: { cells: [9, 10, 11], queim: [12, 13, 12], quad: true, semTopo: true, escala: 0.62 } }, // sem o plano de cima: de baixo ele virava um prato (pirulito)
  /* 7 */ { nome: 'longeMata', material: 'atlas', pedaco: 8, pedacos: 2000, atlas: { cells: [29, 30, 31, 50, 51, 52, 53, 54, 55, 56], queim: [-1, -1, -1, -1, -1, -1, -1, -1, -1, -1], quad: true, semTopo: true, dossel: true, wide: 2.4, variante: true } },
  /* 8 */ { nome: 'longeLavrado', material: 'atlas', pedaco: 6, pedacos: 600, atlas: { cells: CELULAS_CAIMBE, queim: QUEIM_CAIMBE, quad: true, escala: 1, variante: true } },
  /* 9 */ { nome: 'longeVereda', material: 'atlas', pedaco: 6, pedacos: 220, atlas: { cells: [9, 10, 11], queim: [12, 13, 12], quad: true, semTopo: true, escala: 0.62 } },
  /* 10 */ { nome: 'troncoQueimadoMata', material: 'malha', geo: troncoQueimadoMata, pedaco: 4, pedacos: 110 },
  /* 11 */ { nome: 'troncoQueimadoLavrado', material: 'malha', geo: troncoQueimadoLavrado, pedaco: 4, pedacos: 90 },
  /* 12 */ { nome: 'buritiQueimado', material: 'malha', geo: buritiQueimado, pedaco: 4, pedacos: 60 }
];

/* tipo base (0 árvore da mata, 1 árvore do lavrado, 2 buriti) -> tipo de cada anel */
var TABELA = {
  classes: [
    [{ tipo: 0, prob: 0.92, esc: [0.75, 1.3] }],                                                   // 0 mata
    [{ tipo: 1, prob: P_LAVRADO, esc: [0.8, 1.5] }],                                               // 1 lavrado (ILUSTRAÇÃO: P_LAVRADO, uma densidade para cartão, caimbé 3D e copa de cima)
    [{ tipo: 2, prob: 0.2, esc: [0.45, 1.3] }, { tipo: 1, prob: P_LAVRADO, esc: [0.8, 1.3] }],    // 2 vereda (só vale com água: ver umido.seca)
    [], []                                                                                          // 3 água, 4 sem dado
  ],
  /* BURITI SÓ ONDE TEM ÁGUA (Mauritia flexuosa: brejo e beira de igarapé, alagado o ano todo ou na cheia).
     umidade = HAND (hidro.js, ESTIMADO). Na baixada: buritizal no campo aberto; na mata, buriti entre as árvores da beira.
     Fora da baixada a classe "vereda" do mapa vira lavrado (ela não acompanha a água: mediana de 248 m até o igarapé).
     esc 0,45..1,3: buritis de vários tamanhos (jovens de ~6 m a adultos de ~26 m) */
  umido: {
    limiar: 0.45,
    classes: [
      [{ tipo: 2, prob: 0.3, esc: [0.45, 1.3] }, { tipo: 0, prob: 0.55, esc: [0.75, 1.2] }],      // mata na beira do igarapé
      [{ tipo: 2, prob: 0.42, esc: [0.45, 1.3] }, { tipo: 1, prob: P_LAVRADO, esc: [0.8, 1.3] }], // lavrado alagável: buritizal
      [{ tipo: 2, prob: 0.5, esc: [0.45, 1.3] }, { tipo: 1, prob: P_LAVRADO, esc: [0.8, 1.3] }],  // vereda com água
      [], []
    ],
    seca: { 2: 1 }
  },
  /* ILUSTRAÇÃO: o lavrado nasce em moitas (regra de geraPlantas, manchas de 60 m): mesma regra em todo anel e em todo lugar */
  manchas: true,
  borda: true, // ILUSTRAÇÃO: árvore de mata só dentro da borda com ruído (ptMata), como o perto e as copas
  capim: { tipo: 3, classes: [0, 0.5, 0.4, 0, 0], ate: 0 },
  fina: {},
  queimado: {},   // sem malhas carbonizadas: o fogo é lido por planta no sombreador (atlas queimado / silhueta carbonizada)
  aneis: [
    /* ILUSTRAÇÃO (dono, item A): densidade de dossel ~90/ha (mata: mantem 1 x probabilidade 0,92 por célula de 10 m). Lavrado e buriti ficam como antes (0,55) */
    { mantem: 1, mantemTipo: { 1: 0.55, 2: 0.55 }, escala: 1.12, tipoMap: { 0: 4, 1: 5, 2: 6 } },
    { mantem: 1, mantemTipo: { 1: 0.55, 2: 0.55 }, escala: 1.12, tipoMap: { 0: 4, 1: 5, 2: 6 } },
    /* ILUSTRAÇÃO (anel longe, item B): mata em grupos de 3x3 células (30 m): UM cartão por grupo, 2,9x maior (cobre o que os 3-4 do grupo cobriam).
       Lavrado com a MESMA densidade do chão (mantemTipo); buriti continua raro no anel longe (vereda) */
    { mantem: 1, mantemTipo: { 1: 0.55, 2: 0.05 }, escala: 1.3, tipoMap: { 0: 7, 1: 8, 2: 9 }, grupo: 3, fundir: 2.9 }
  ]
};

export { TIPOS, TABELA };
