/* gl/copas_alto.js — COPAS DO ALTO: o dossel da mata visto de cima (acima de ~40 m do chão) em 3D de verdade.
   Antes, de cima, a mata era o relevo levantado até a altura das copas com um mosaico pintado (progs_terreno.js):
   textura chapada, sem volume. Aqui cada copa é um volume de couve-flor (domo com 7 lobos sorteados), instanciado:
     - ÂNCORAS (ILUSTRAÇÃO, ancoras.js): cada copa é uma árvore de geraPlantas (mesma posição, altura e raio do cartão e do perto);
       o corte (dither) é o mesmo do cartão, então a copa aparece onde o cartão some. O mosaico do relevo ainda usa hashC (gap: ver relatório);
     - tufos de folhas no fragmento: duas oitavas de ruído com luz em relevo para o lado do sol, fendas escuras;
     - lado de sombra, miolo e base escuros (oclusão), copa emergente rara mais alta e larga;
     - dentro do raio o relevo sobe só até ~metade do dossel (progs_terreno.js, uCopaR): o vão entre copas fica FUNDO.
   Alturas: campo.dossel (mapa de altura de copas, Meta/WRI) = ESTIMADO por satélite; forma das copas = ILUSTRAÇÃO.
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) }. */
import { criaPrograma } from './nucleo.js';
import { COPAS_VS, COPAS_FS, SOMBRA_VS, SOMBRA_FS, TRONCO_VS, TRONCO_FS } from './progs_copas.js';
import { DOSSEL_MINIMO, alturaAncora, raioCopa, especie, dither } from './ancoras.js';

export var UN_TUFOS = 14; // unidade de textura: religada a cada desenho (a 14 é do cinza do relevo, também religada pela cena)
export var UN_SOMBRA = 8; // = UNIDADES.uSombraC: o anel perto religa a 8 no desenho dele; a cena religa a sombra antes do relevo
export var RAIO_MAX_COPA = 7.5;
export var CEL = 10, TILE = 8, AGL_LIGA = 38, AGL_CHEIO = 50, FAIXA = 40;
var MARGEM_SOMBRA = 60, PHI_MAX = 1.9, FLT = 8, CAP_TILES = 600, REFAZ_M = 6, REFAZ_ANG = 0.07, REFAZ_S = 0.2;
var MAX_TRONCOS = 3000, DIST_TRONCO = 300; // tronco: só até ~300 m (mais longe tem menos de 1 pixel)
var POR_NIVEL = { 3: { raio: [220, 560], k: 3.2, max: 9000, lod: 170 }, 2: { raio: [170, 400], k: 2.4, max: 5500, lod: 120 }, 1: { raio: [130, 280], k: 1.7, max: 3200, lod: 90 } };

/* sorteio 2D sem seno, IGUAL ao hashC do terreno (progs_terreno.js), em float32 */
var fr = Math.fround;
function fract(x) { return x - Math.floor(x); }
export function hashC(px, py) {
  var a = fr(fract(fr(px * fr(0.1031)))), b = fr(fract(fr(py * fr(0.1030)))), c = fr(fract(fr(px * fr(0.0973))));
  var d = fr(fr(fr(a * fr(b + fr(33.33))) + fr(b * fr(c + fr(33.33)))) + fr(c * fr(a + fr(33.33))));
  a = fr(a + d); b = fr(b + d); c = fr(c + d);
  return [fract(fr(fr(a + b) * c)), fract(fr(fr(a + c) * b))];
}

/* ILUSTRAÇÃO: tamanho da copa (fração de célula) pelo 2º sorteio h2: muitas pequenas, algumas médias, raras emergentes.
   Mesma conta do mosaico (TAMANHO_COPA_GLSL em progs_terreno.js) para a borda não pular */
export function fatorTamanho(h2) {
  return h2[1] > 0.94 ? 1.25 + 0.15 * (h2[1] - 0.94) / 0.06 : 0.6 + 0.55 * Math.pow(h2[0], 1.3);
}

/**
 * ILUSTRAÇÃO: copas de um ladrilho de TILE×TILE células (80 m) SAEM DAS ÂNCORAS (ancoras.js), as mesmas árvores do cartão e do perto:
 * mesma posição, mesma altura (alturaAncora), mesmo raio (raioCopa) e mesma espécie (especie). Antes a mata tinha outro sorteio (hashC).
 * lista = função (x0, z0, tam) -> [{x, z, esc, rot, tinta, tipo}] (criaAncoras). Sem dossel medido (dos < 2): sem copa, como antes.
 * Cada copa leva o próprio corte (dither, dither(x,z)): só desenha onde o cartão da mesma árvore já sumiu (ver refaz).
 * @returns {Float32Array} FLT floats por copa: (x, y do centro, z, raio horizontal) (h.x, raio vertical, h.y, tipo); .nLav = copas do lavrado (vêm primeiro); .dit = corte de cada copa
 */
export function copasDoLadrilho(tx, tz, campo, lista) {
  var out = [], dit = [], L = TILE * CEL, A = lista ? lista(tx * L, tz * L, L) : [], k, a, x, z, dos, H, Rh, Rv, h1, nLav;
  for (k = 0; k < A.length; k++) { // caimbé (lavrado) primeiro: os troncos copiam só esse começo
    a = A[k]; if (a.tipo !== 5) continue;
    x = a.x; z = a.z; h1 = a.rot / 6.2831853;
    Rh = 2.1 * a.esc * (0.8 + 0.4 * h1); Rv = Rh * (0.45 + 0.2 * a.tinta);
    out.push(x, campo.chao(x, z) + 2.4 * a.esc + Rv * 0.2, z, Rh, a.tinta, Rv, h1, 4); dit.push(dither(x, z));
  }
  nLav = out.length / FLT;
  for (k = 0; k < A.length; k++) { // mata: copas de dossel (couve-flor, emergente, estreita, embaúba)
    a = A[k]; if (a.tipo !== 4) continue;
    x = a.x; z = a.z; dos = campo.dossel ? campo.dossel(x, z) : 0;
    if (dos < DOSSEL_MINIMO) continue;
    H = alturaAncora(true, dos, a.tinta, a.esc); h1 = a.rot / 6.2831853;
    var tipo = especie(a, dos);
    Rh = raioCopa(H, a.esc) * (tipo === 1 ? 1.3 : tipo === 2 ? 0.7 : tipo === 3 ? 0.85 : 1);
    if (Rh > RAIO_MAX_COPA) Rh = RAIO_MAX_COPA; // ILUSTRAÇÃO: teto de 7,5 m (o contorno quebra pelo campo de ruído)
    Rv = Rh * (tipo === 1 ? 0.45 : tipo === 2 ? 1.05 : tipo === 3 ? 0.42 : 0.6);
    out.push(x, campo.chao(x, z) + H * (dos < 8 ? 0.6 : 0.74 + (tipo === 1 ? 0.22 : 0)), z, Rh, a.tinta, Rv, h1, tipo); dit.push(dither(x, z));
  }
  var arr = new Float32Array(out); arr.nLav = nLav; arr.dit = new Float32Array(dit);
  return arr;
}

/**
 * Textura de TUFOS (256², repete): união de ~81 calotas de esfera de raios sorteados = superfície de cachos de folhas.
 * RG = normal (x, z) do cacho, B = altura (baixo = fenda entre cachos), A = sorteio do cacho (variação de tom).
 * Lida em 2 escalas no fragmento (cachos de ~2 m e de ~0,7 m): o "brócolis" da copa vista de drone.
 */
export function pixelsTufos(N, G, semente) {
  var a = (semente >>> 0) || 1, u = function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  var cel = N / G, pts = [], i, j, k, H = new Float32Array(N * N), ID = new Float32Array(N * N);
  for (j = 0; j < G; j++) for (i = 0; i < G; i++) pts.push({ x: (i + 0.15 + 0.7 * u()) * cel, y: (j + 0.15 + 0.7 * u()) * cel, r: cel * (0.62 + 0.42 * u()), b: 0.35 * u(), id: u() });
  for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
    var gi = Math.floor(i / cel), gj = Math.floor(j / cel), best = -1, bid = 0;
    for (var dj = -2; dj <= 2; dj++) for (var di = -2; di <= 2; di++) {
      var p = pts[((gj + dj + G) % G) * G + (gi + di + G) % G], dx = i - p.x, dy = j - p.y;
      dx -= Math.round(dx / N) * N; dy -= Math.round(dy / N) * N;
      var q = p.r * p.r - dx * dx - dy * dy; if (q <= 0) continue;
      var h = Math.sqrt(q) / p.r * (1 - p.b) + p.b; if (h > best) { best = h; bid = p.id; }
    }
    H[j * N + i] = Math.max(0, best); ID[j * N + i] = bid;
  }
  var px = new Uint8Array(N * N * 4), e = cel * 0.35;
  for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
    var gx = (H[j * N + (i + 1) % N] - H[j * N + (i + N - 1) % N]) * e, gz = (H[((j + 1) % N) * N + i] - H[((j + N - 1) % N) * N + i]) * e;
    var il = 1 / Math.sqrt(gx * gx + gz * gz + 1); k = (j * N + i) * 4;
    px[k] = Math.round((-gx * il * 0.5 + 0.5) * 255); px[k + 1] = Math.round((-gz * il * 0.5 + 0.5) * 255); px[k + 2] = Math.round(H[j * N + i] * 255); px[k + 3] = Math.round(ID[j * N + i] * 255);
  }
  return px;
}

/** tronco: NS+1 anéis de NA vértices; dir = (cos, t de 0 no pé a 1 no topo, sen) */
export function malhaTronco(NA, NS) {
  var d = [], idx = [], s, a;
  for (s = 0; s <= NS; s++) for (a = 0; a < NA; a++) { var th = a / NA * Math.PI * 2; d.push(Math.cos(th), s / NS, Math.sin(th)); }
  for (s = 0; s < NS; s++) for (a = 0; a < NA; a++) { var i0 = s * NA + a, i1 = s * NA + (a + 1) % NA; idx.push(i0, i1 + NA, i1, i0, i0 + NA, i1 + NA); }
  return { dir: new Float32Array(d), idx: new Uint16Array(idx), tris: idx.length / 3 };
}

/** domo: vértice 0 no topo, NR anéis de NA vértices até PHI_MAX (passa um pouco do equador: a base recolhe) */
export function malhaDomo(NA, NR) {
  var d = [0, 1, 0], idx = [], r, a;
  for (r = 1; r <= NR; r++) {
    var ph = PHI_MAX * r / NR;
    for (a = 0; a < NA; a++) { var th = a / NA * Math.PI * 2; d.push(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)); }
  }
  for (a = 0; a < NA; a++) idx.push(0, 1 + (a + 1) % NA, 1 + a);
  for (r = 1; r < NR; r++) for (a = 0; a < NA; a++) {
    var i0 = 1 + (r - 1) * NA, i1 = 1 + r * NA, b = (a + 1) % NA;
    idx.push(i0 + a, i0 + b, i1 + b, i0 + a, i1 + b, i1 + a);
  }
  return { dir: new Float32Array(d), idx: new Uint16Array(idx), tris: idx.length / 3 };
}

/* projeção ortográfica vista do sol, relativa ao centro O (absoluto): x,y = ±E metros, z = ±D metros ao longo do raio de sol.
   O centro anda em passos de 1 texel no plano do sol: copa parada = sombra parada (sem tremer ao andar) */
export function matrizSol(sol, cx, cy, cz, E, D, S) {
  var l = Math.hypot(sol[0], sol[1], sol[2]) || 1, f = [-sol[0] / l, -sol[1] / l, -sol[2] / l];
  var up = Math.abs(f[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
  var r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]], rl = Math.hypot(r[0], r[1], r[2]);
  r = [r[0] / rl, r[1] / rl, r[2] / rl];
  var u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  var tx = 2 * E / S, a = Math.round((cx * r[0] + cy * r[1] + cz * r[2]) / tx) * tx, b = Math.round((cx * u[0] + cy * u[1] + cz * u[2]) / tx) * tx, c = cx * f[0] + cy * f[1] + cz * f[2];
  var O = [r[0] * a + u[0] * b + f[0] * c, r[1] * a + u[1] * b + f[1] * c, r[2] * a + u[2] * b + f[2] * c];
  var m = new Float32Array([r[0] / E, u[0] / E, f[0] / D, 0, r[1] / E, u[1] / E, f[1] / D, 0, r[2] / E, u[2] / E, f[2] / D, 0, 0, 0, 0, 1]);
  return { m: m, o: O };
}

export function criaCopasAlto(gl, ctx) {
  var campo = ctx.campo, R = ctx.R, U = ctx.U, P = null, Pl = null, Ps = null, Pt = null, tronco = null, instL = null, bufL = null, nTr = 0;
  var estado = { copas: 0, perto: 0, raio: 0, tris: 0, erro: null, ligado: true, ladrilhos: 0, sombra: 0, sombraMs: 0 };
  var cache = new Map(), inst = null, buf = null, moldes = [], texT = null, texS = null, fbo = null;
  var aglU = 0, ult = { x: 1e9, z: 1e9, yaw: 1e9, pitch: 1e9, agl: -1e9 }, relogio = 0, nPerto = 0, nTot = 0, raioU = -1, solU = [0, 0, 0], ligaU = -1, sujaSombra = true;
  var lista = ctx.ancoras || null; // ILUSTRAÇÃO: as mesmas âncoras do cartão e do perto (ancoras.js)
  var TAM_S = ((ctx.nivel && ctx.nivel()) || 3) >= 3 ? 2048 : 1024;
  function ligaDe(agl) { var t = Math.min(1, Math.max(0, (agl - AGL_LIGA) / (AGL_CHEIO - AGL_LIGA))); return t * t * (3 - 2 * t); }
  function cfg() { return POR_NIVEL[(ctx.nivel && ctx.nivel()) || 3] || POR_NIVEL[3]; }
  function progs() { return [P, Pl, Ps, Pt, R.programas.terr, R.programas.terrQ]; }
  try {
    var defs = '#define TEXEL (1./' + TAM_S + '.)\n';
    if (/[?&]verSombra=1/.test(location.search)) defs += '#define VER_SOMBRA'+String.fromCharCode(10); // diagnóstico: copas em branco (sol) e preto (sombra)
    P = criaPrograma(gl, 'copas_alto', { vs: COPAS_VS, fs: COPAS_FS, defs: defs + '#define RASGA\n' }); // perto: borda recortada (discard)
    Pl = criaPrograma(gl, 'copas_alto_longe', { vs: COPAS_VS, fs: COPAS_FS, defs: defs }); // longe: sem discard (profundidade antecipada)
    Ps = criaPrograma(gl, 'copas_alto_sombra', { vs: SOMBRA_VS, fs: SOMBRA_FS });
    Pt = criaPrograma(gl, 'copas_alto_tronco', { vs: TRONCO_VS, fs: TRONCO_FS });
    texT = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UN_TUFOS); gl.bindTexture(gl.TEXTURE_2D, texT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixelsTufos(256, 9, 20261208));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.generateMipmap(gl.TEXTURE_2D);
    /* mapa de sombra: profundidade 16 bits com comparação (PCF 2×2 do próprio hardware) */
    texS = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UN_SOMBRA); gl.bindTexture(gl.TEXTURE_2D, texS);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, TAM_S, TAM_S);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texS, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('mapa de sombra das copas: quadro incompleto');
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    R.sombraC = texS; // a cena liga na unidade 8 antes do relevo (o fundo do vão lê a mesma sombra)
    [P, Pl, Ps].forEach(function (p) { gl.useProgram(p.p); if (p.u.uTufos) gl.uniform1i(p.u.uTufos, UN_TUFOS); if (p.u.uTufosV) gl.uniform1i(p.u.uTufosV, UN_TUFOS); });
    inst = new Float32Array(POR_NIVEL[3].max * FLT);
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    [[20, 7], [10, 4]].forEach(function (m) {
      var g = malhaDomo(m[0], m[1]), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      var bd = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bd); gl.bufferData(gl.ARRAY_BUFFER, g.dir, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (var l = 0; l < 2; l++) { gl.enableVertexAttribArray(3 + l); gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, l * 16); gl.vertexAttribDivisor(3 + l, 1); }
      var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      moldes.push({ vao: vao, nIdx: g.idx.length, tris: g.tris });
    });
    instL = new Float32Array(MAX_TRONCOS * FLT); bufL = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufL); gl.bufferData(gl.ARRAY_BUFFER, instL.byteLength, gl.DYNAMIC_DRAW);
    (function () {
      var g = malhaTronco(5, 4), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      var bd = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bd); gl.bufferData(gl.ARRAY_BUFFER, g.dir, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufL);
      for (var l = 0; l < 2; l++) { gl.enableVertexAttribArray(3 + l); gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, l * 16); gl.vertexAttribDivisor(3 + l, 1); }
      var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      tronco = { vao: vao, nIdx: g.idx.length, tris: g.tris };
    })();
  } catch (e) { estado.erro = e.message; P = null; R.sombraC = null; gl.bindFramebuffer(gl.FRAMEBUFFER, null); console.error('copas do alto:', e); }

  function ladrilho(tx, tz) {
    var k = tx + ',' + tz, t = cache.get(k);
    if (!t) { t = copasDoLadrilho(tx, tz, campo, lista); if (cache.size >= CAP_TILES) cache.delete(cache.keys().next().value); cache.set(k, t); }
    return t;
  }
  /* copia as copas de um ladrilho que passam no corte (dit < corte); so as nLim primeiras (troncos: só as do lavrado) */
  function copiaCortado(lt, dst, n0, cap, corte, nLim) {
    var lim = nLim === undefined ? lt.dit.length : nLim, m = 0;
    for (var k = 0; k < lim && n0 + m < cap; k++) if (lt.dit[k] < corte) { dst.set(lt.subarray(k * FLT, k * FLT + FLT), (n0 + m) * FLT); m++; }
    return m;
  }
  /* refaz a lista: ladrilhos dentro do raio e do cone de visão alargado (as copas logo fora da tela também fazem sombra para dentro) */
  function refaz(pose, raio) {
    var c = cfg(), sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw), sp = Math.sin(pose.pitch), cp = Math.cos(pose.pitch);
    var Fv = [-sy * cp, sp, -cy * cp], Rv = [cy, 0, -sy], Uv = [sy * sp, cp, cy * sp], t = Math.tan(R.fov / 2), tx = t * R.w / Math.max(1, R.h);
    var kx = Math.sqrt(1 + tx * tx), ky = Math.sqrt(1 + t * t), L = TILE * CEL, raioT = L * 0.72 + 12 + MARGEM_SOMBRA;
    var t0x = Math.floor((pose.x - raio) / L), t1x = Math.floor((pose.x + raio) / L), t0z = Math.floor((pose.z - raio) / L), t1z = Math.floor((pose.z + raio) / L);
    var perto = [], longe = [], troncos = [], i, j;
    for (j = t0z; j <= t1z; j++) for (i = t0x; i <= t1x; i++) {
      var mx = (i + 0.5) * L - pose.x, mz = (j + 0.5) * L - pose.z, dh = Math.hypot(mx, mz);
      if (dh - L * 0.72 > raio) continue;
      var my = (campo.chao((i + 0.5) * L, (j + 0.5) * L) + 25) - pose.y;
      var zc = mx * Fv[0] + my * Fv[1] + mz * Fv[2], xc = mx * Rv[0] + mz * Rv[2], yc = mx * Uv[0] + my * Uv[1] + mz * Uv[2];
      if (zc < -raioT || Math.abs(xc) - zc * tx > raioT * kx || Math.abs(yc) - zc * t > raioT * ky) continue;
      var lt = ladrilho(i, j); (dh < c.lod ? perto : longe).push(lt);
      if (lt.nLav && dh < DIST_TRONCO) troncos.push(lt);
    }
    var n = 0, cap = c.max, corte = ligaDe(aglU); // ILUSTRAÇÃO: copa só onde o cartão da mesma árvore sumiu (corte < ligaDe(agl), como progs_flora.js)
    function copia(lista) { for (var a = 0; a < lista.length && n < cap; a++) n += copiaCortado(lista[a], inst, n, cap, corte); }
    copia(perto); nPerto = n; copia(longe); nTot = n;
    var nt = 0; for (var a = 0; a < troncos.length && nt < MAX_TRONCOS; a++) nt += copiaCortado(troncos[a], instL, nt, MAX_TRONCOS, corte, troncos[a].nLav);
    nTr = nt; if (nt) { gl.bindBuffer(gl.ARRAY_BUFFER, bufL); gl.bufferSubData(gl.ARRAY_BUFFER, 0, instL.subarray(0, nt * FLT)); }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, n * FLT));
    estado.copas = n; estado.perto = nPerto; estado.ladrilhos = cache.size;
    estado.tris = nPerto * moldes[0].tris + (n - nPerto) * moldes[1].tris + nt * tronco.tris; estado.troncos = nt;
    sujaSombra = true;
  }
  function poeRaio(r) { // o relevo precisa saber o raio: dentro dele o teto do dossel desce (vão fundo entre as copas)
    if (r === raioU) return; raioU = r;
    ['terr', 'terrQ'].forEach(function (nm) { var p = R.programas[nm]; if (p && p.u.uCopaR) { R.usa(p); gl.uniform1f(p.u.uCopaR, r); } });
    var pa = R.programas.atlas; if (pa && pa.u.uCopaRF) { R.usa(pa); gl.uniform1f(pa.u.uCopaRF, r); } // cartão de árvore do lavrado some aqui dentro
  }
  function liga(m) { gl.bindVertexArray(moldes[m].vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); }
  function faixa(ini) { for (var l = 0; l < 2; l++) gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, ini * FLT * 4 + l * 16); }
  /* passada de sombra (antes do quadro principal: trocar de alvo no meio do quadro custa caro nos celulares) */
  function fazSombra(pose, raio) {
    var t0 = performance.now(), sol = U.sol, E = raio + MARGEM_SOMBRA, sl = sol[1] > 0.06;
    var ms = matrizSol(sl ? sol : [0, 1, 0], pose.x, campo.chao(pose.x, pose.z) + 20, pose.z, E, E + 400, TAM_S);
    progs().forEach(function (p) { if (!p || !p.u.uLuzM) return; R.usa(p); gl.uniformMatrix4fv(p.u.uLuzM, false, ms.m); gl.uniform3f(p.u.uLuzO, ms.o[0], ms.o[1], ms.o[2]); });
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, TAM_S, TAM_S); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    if (sl && nTot) {
      R.usa(Ps); gl.uniform1f(Ps.u.uRaio, raio); gl.uniform3f(Ps.u.uCamA, pose.x, pose.y, pose.z); gl.uniform1f(Ps.u.uLiga, ligaDe(aglU)); gl.disable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      gl.activeTexture(gl.TEXTURE0 + UN_TUFOS); gl.bindTexture(gl.TEXTURE_2D, texT); gl.activeTexture(gl.TEXTURE0);
      liga(1); faixa(0); gl.drawElementsInstanced(gl.TRIANGLES, moldes[1].nIdx, gl.UNSIGNED_SHORT, 0, nTot); // a sombra usa a malha simples
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindVertexArray(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    solU = [sol[0], sol[1], sol[2]]; ligaU = ligaDe(aglU); sujaSombra = false; estado.sombra++; estado.sombraMs = +(performance.now() - t0).toFixed(2);
  }

  return {
    estado: estado,
    raio: function () { return P && estado.ligado ? estado.raio : 0; },
    atualiza: function (dt, pose, agl) {
      aglU = agl; // a pose da cena não traz agl: ler pose.agl dava NaN, o corte reprovava toda copa e de cima a mata sumia
      if (!P || !estado.ligado || agl < AGL_LIGA - 2) { estado.raio = 0; estado.copas = 0; nTot = 0; poeRaio(0); ult.x = 1e9; return; }
      var c = cfg(), raio = Math.min(c.raio[1], Math.max(c.raio[0], c.raio[0] + (agl - AGL_LIGA) * c.k));
      estado.raio = raio; poeRaio(raio);
      relogio += dt;
      var mudou = Math.hypot(pose.x - ult.x, pose.z - ult.z) > REFAZ_M || Math.abs(pose.yaw - ult.yaw) > REFAZ_ANG || Math.abs(pose.pitch - ult.pitch) > REFAZ_ANG || Math.abs(agl - ult.agl) > 1.5; // ILUSTRAÇÃO: o corte muda com a altura: refaz ao subir
      if (mudou && relogio > REFAZ_S || ult.x > 1e8) { relogio = 0; ult = { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, agl: agl }; refaz(pose, raio); }
      if (Math.abs(ligaDe(agl) - ligaU) > 0.04) { ult.agl = agl; ult.y = pose.y; sujaSombra = true; }
      var s = U.sol; if (Math.abs(s[0] - solU[0]) + Math.abs(s[1] - solU[1]) + Math.abs(s[2] - solU[2]) > 0.004) sujaSombra = true;
      if (sujaSombra) fazSombra(ult, raio);
    },
    desenha: function (Rr, gl) {
      if (!P || !estado.ligado || !nTot || !Rr.vis.flora) return;
      gl.activeTexture(gl.TEXTURE0 + UN_TUFOS); gl.bindTexture(gl.TEXTURE_2D, texT);
      gl.activeTexture(gl.TEXTURE0 + UN_SOMBRA); gl.bindTexture(gl.TEXTURE_2D, texS); gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      [[P, 0, 0, nPerto], [Pl, 1, nPerto, nTot - nPerto]].forEach(function (d) {
        if (d[3] <= 0) return;
        Rr.usa(d[0]); gl.uniform1f(d[0].u.uRaio, estado.raio); liga(d[1]); faixa(d[2]);
        gl.drawElementsInstanced(gl.TRIANGLES, moldes[d[1]].nIdx, gl.UNSIGNED_SHORT, 0, d[3]); Rr.conta(moldes[d[1]].nIdx, d[3]);
      });
      if (nTr && Pt) { Rr.usa(Pt); gl.uniform1f(Pt.u.uRaio, estado.raio); gl.disable(gl.CULL_FACE); gl.bindVertexArray(tronco.vao); gl.drawElementsInstanced(gl.TRIANGLES, tronco.nIdx, gl.UNSIGNED_SHORT, 0, nTr); Rr.conta(tronco.nIdx, nTr); }
      gl.disable(gl.CULL_FACE); gl.bindVertexArray(null);
    }
  };
}
