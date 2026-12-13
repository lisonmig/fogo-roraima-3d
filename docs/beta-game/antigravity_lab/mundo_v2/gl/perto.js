/* gl/perto.js — anel PERTO do mundo em blocos: a mata aprovada de floresta-amazonia/mata.js em janela de 11 x 11 células de 10 m.
   Registrado como gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) }.
   Contas puras (janela, geração por célula, escala pelo dossel) em perto_nucleo.js; geometria em perto_malhas.js; sombreadores em progs_perto.js.
   Por quadro: gera no máximo ~0,4 ms de células novas (só quando a câmera muda de célula) e, quando a pose mexe (0,12 m / 0,022 rad),
   recompacta as instâncias visíveis (distância, cone de visão, frente para trás) e sobe só o trecho usado (bufferSubData). Sem alocação. */
import { criaPrograma } from './nucleo.js';
import { TRONCO_VS, TRONCO_FS, CARTAO_VS, CARTAO_FS, FOLHA_VS, FOLHA_FS, CHAO_VS, CHAO_FS } from './progs_perto.js';
import { N, N_VAGAS, F, CAP, nasceVagas, TAM, ZONA_PLANTAS, ZONA_MUDAS, D_ARV, D_CAULE, D_PLANTA, D_MUDA, criaEstado, slotDe, celulaDe, ptMata } from './perto_nucleo.js';
import { malhasTronco, malhasSapo, malhaCaule, malhasPlantas3D, N_PLANTAS_3D } from './perto_malhas.js';
import { LISTA, sorteio } from './plantas_mata.js';

/* imagens: relativas a este arquivo (funciona de qualquer página); casca.webp e chao.webp são lidos uma vez, de um só lugar */
var ATLAS_BASE = new URL('../../../mundo/plantas_reais/atlas_mata/', import.meta.url).href /* cópia do atlas de floresta/img com as COPAS reassadas de folhas escaneadas (ferramentas/assar_copas.py) */, IMG_MATA = new URL('../../../floresta-amazonia/img/', import.meta.url).href;
var CASCA_SCAN = new URL('../../../mundo/plantas_reais/casca_scan.webp', import.meta.url).href; // casca escaneada (Poly Haven CC0: japanese_hackberry_bark e bark_brown_02), mesma máscara de musgo da casca antiga
var ALT_ATIVA = 105;                      // acima disso (m do chão) o perto fica desligado (entre 60 e 100 m o médio reassume aos poucos)
var PASSO_POSE = 0.12, PASSO_YAW = 0.022, PASSO_PITCH = 0.035;
var ORCAMENTO_MS = 0.3, CEL_QUADRO = 2;      // geração em regime: ms e células por quadro
var ORCAMENTO_CARGA_MS = 1.5, CEL_CARGA = 8;  // 1ª carga (ou depois de um salto): ~2 ms por quadro, nunca tudo de uma vez
var D_ARV2 = D_ARV * D_ARV, D_CAULE2 = D_CAULE * D_CAULE, D_PLANTA2 = D_PLANTA * D_PLANTA, D_MUDA2 = D_MUDA * D_MUDA;
var LUT = new Uint8Array(D_ARV2 * 4 + 8); // d² (passo 0,25 m²) -> faixa de 0,5 m, sem raiz quadrada
for (var q0 = 0; q0 < LUT.length; q0++) LUT[q0] = Math.min(127, Math.floor(Math.sqrt(q0 / 4) * 2));
var PERTO_3D = 1.8;                       // plantas a menos disso (m) viram folhas 3D (o cartão correspondente é marcado como escondido em iC.w)
var TRIS_3D_MAX = 6000, TRIS_MAX = 40000, TRIS_CARTOES = 20000; // tetos por quadro: folhas 3D (as mais perto primeiro) e anel perto inteiro (chão incluído)
/* 7 espécies do atlas em 2 malhas 3D (2 desenhos): arvoretas, arbusto e erva larga -> malha 0; tufos e palmeira -> malha 1 */
var GRUPO_3D = [0, 0, 0, 0, 0, 0, 0], MALHA_3D = [0];
var NB = 128, TAU = Math.PI * 2;
var CAP_INST = { trP: 40, trL: 420, sa: 100, cau: 140, card: 6500, pl3: 40 };
var DIST_TRONCO_PERTO2 = 14 * 14;

/* pertoLig sobe e desce no tempo (não num degrau): cada quadro aproxima o alvo em dt/0,6 s (dt em s, sem passar do alvo) */
var TEMPO_LIG = 0.6;
export function suavizaLig(atual, alvo, dt) {
  if (!(dt > 0)) return atual;
  return atual + (alvo - atual) * Math.min(1, dt / TEMPO_LIG);
}

export function criaPerto(gl, ctx) {
  var R = ctx.R, campo = ctx.campo, nomeSem = ctx.semente;
  var NL = 128, mapaSol = new Float32Array(NL * NL);
  (function geraSol() { // manchas de sol do protótipo (ruído em 4 oitavas, repete a cada 64 m)
    var r = sorteio(321), s = new Float32Array(NL * NL);
    [[5, 0.48], [11, 0.30], [23, 0.18], [41, 0.10]].forEach(function (o) {
      var g = [], n = o[0], i;
      for (i = 0; i < n * n; i++) g.push(r());
      for (var y = 0; y < NL; y++) for (var x = 0; x < NL; x++) {
        var fx = x / NL * n, fy = y / NL * n, ix = fx | 0, iy = fy | 0, a = fx - ix, b = fy - iy; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
        var v = function (i2, j2) { return g[(j2 % n) * n + i2 % n]; };
        s[y * NL + x] += o[1] * ((v(ix, iy) * (1 - a) + v(ix + 1, iy) * a) * (1 - b) + (v(ix, iy + 1) * (1 - a) + v(ix + 1, iy + 1) * a) * b);
      }
    });
    for (var i = 0; i < NL * NL; i++) { var v2 = s[i], t = Math.min(1, Math.max(0, (v2 - 0.56) / 0.18)); mapaSol[i] = Math.min(1, 0.12 + 0.18 * v2 + 0.74 * t * t * (3 - 2 * t)); }
  })();
  function luz(x, z) {
    var i = (((Math.floor((x / 64 + 0.5) * NL)) % NL) + NL) % NL, j = (((Math.floor((z / 64 + 0.5) * NL)) % NL) + NL) % NL, m = mapaSol[j * NL + i];
    return 0.36 + 1.85 * m * m;
  }

  // ---- programas (em R.programas, como os do motor)
  var P = R.programas;
  P.pTronco = criaPrograma(gl, 'perto_tronco', { vs: TRONCO_VS, fs: TRONCO_FS });
  P.pCartao = criaPrograma(gl, 'perto_cartao', { vs: CARTAO_VS, fs: CARTAO_FS });
  P.pFolha = criaPrograma(gl, 'perto_folha', { vs: FOLHA_VS, fs: FOLHA_FS });
  P.pChao = criaPrograma(gl, 'perto_chao', { vs: CHAO_VS, fs: CHAO_FS });
  var UNI = { uAtlas: 5, uCasca: 6, uChaoT: 7, uLuz: 8, uLuzV: 8 };
  [P.pTronco, P.pCartao, P.pFolha, P.pChao].forEach(function (p) {
    R.usa(p); for (var k in UNI) if (p.u[k]) gl.uniform1i(p.u[k], UNI[k]);
  });

  // ---- malhas estáticas + buffers de instância
  function bufEst(alvo, dados) { var b = gl.createBuffer(); gl.bindBuffer(alvo, b); gl.bufferData(alvo, dados, gl.STATIC_DRAW); return b; }
  function lote(malha, cap) { // 2 vaos (buffers de instância alternados: a GPU nunca lê o buffer que a CPU reescreve) + malha estática compartilhada
    var idx = malha ? malha.idx : new Uint16Array([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    var est = malha ? malha.atrs.map(function (a) { return bufEst(gl.ARRAY_BUFFER, a[0]); }) : [], ib = bufEst(gl.ELEMENT_ARRAY_BUFFER, idx);
    var d = new Float32Array(cap * F), bs = [], vaos = [], k, j;
    for (k = 0; k < 2; k++) {
      var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      if (malha) malha.atrs.forEach(function (a, q) { gl.bindBuffer(gl.ARRAY_BUFFER, est[q]); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, a[1], gl.FLOAT, false, 0, 0); });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d.byteLength, gl.DYNAMIC_DRAW);
      for (j = 0; j < 3; j++) { gl.enableVertexAttribArray(4 + j); gl.vertexAttribPointer(4 + j, 4, gl.FLOAT, false, F * 4, j * 16); gl.vertexAttribDivisor(4 + j, 1); }
      bs.push(b); vaos.push(vao);
    }
    gl.bindVertexArray(null);
    return { vaos: vaos, bs: bs, cur: 0, nIdx: idx.length, d: d, n: 0, desc: 0, cap: cap, tpi: malha ? idx.length / 3 : 6 };
  }
  var tr = malhasTronco(), sp = malhasSapo(), pl3 = malhasPlantas3D(), tris3d = MALHA_3D.map(function (e) { return pl3[e].tris; }), usados3d = 0;
  var marca3d = new Uint8Array(N_VAGAS * CAP.pl);
  var L = {
    trP: lote(tr.perto, CAP_INST.trP), trL: lote(tr.longe, CAP_INST.trL), sa: lote(sp, CAP_INST.sa),
    cau: lote(malhaCaule(), CAP_INST.cau), card: lote(null, CAP_INST.card), pl3: MALHA_3D.map(function (e) { return lote(pl3[e], CAP_INST.pl3); })
  };

  // ---- chão de folhiço: 6 x 6 vértices (2 m) por vaga, índice fixo
  var nvV = 36, ground = new Float32Array(N_VAGAS * nvV * 4), gIdx = new Uint16Array(N_VAGAS * 150), gMata = new Uint8Array(N_VAGAS);
  (function () {
    var k = 0;
    for (var v = 0; v < N_VAGAS; v++) for (var b = 0; b < 5; b++) for (var a = 0; a < 5; a++) {
      var o = v * nvV + b * 6 + a;
      gIdx[k++] = o; gIdx[k++] = o + 6; gIdx[k++] = o + 1; gIdx[k++] = o + 1; gIdx[k++] = o + 6; gIdx[k++] = o + 7;
    }
  })();
  var gVao = gl.createVertexArray(); gl.bindVertexArray(gVao);
  var gBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gBuf); gl.bufferData(gl.ARRAY_BUFFER, ground, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); // x, y, z, alfa (fração de mata em volta do vértice)
  var gIdxDin = new Uint16Array(N_VAGAS * 150), nGIdx = 0, gIb = gl.createBuffer(); // índices só das células a menos de 55 m (o resto tem alfa 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gIb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, gIdxDin.byteLength, gl.DYNAMIC_DRAW); gl.bindVertexArray(null);
  var gMatas = 0;
  function sobeChao(v, i, j, G) {
    var o = v * nvV * 4, x0 = i * TAM, z0 = j * TAM, p = TAM / 5, a, b;
    var mata = G.mata ? 1 : 0;
    if (gMata[v] !== mata) { gMatas += mata - gMata[v]; gMata[v] = mata; }
    for (b = 0; b < 6; b++) for (a = 0; a < 6; a++) {
      var q = o + (b * 6 + a) * 4, gx = x0 + a * p, gz = z0 + b * p, fr = 0;
      if (mata) fr = (ptMata(campo, gx, gz) + ptMata(campo, gx + 3, gz) + ptMata(campo, gx - 3, gz) + ptMata(campo, gx, gz + 3) + ptMata(campo, gx, gz - 3)) / 5; // o folhiço se dissolve no capim
      var aq = mata ? campo.agua(gx, gz) : 0, um = mata && campo.umidade ? campo.umidade(gx, gz) : 0;
      var seco = (1 - Math.min(1, Math.max(0, (aq - 0.08) / 0.22))) * (1 - 0.6 * Math.min(1, Math.max(0, (um - 0.7) / 0.3))); // o folhiço não cobre o igarapé; no brejo da beira aparece o barro
      ground[q] = mata ? gx : 0; ground[q + 1] = mata ? G.lat[b * 6 + a] : 0; ground[q + 2] = mata ? gz : 0; ground[q + 3] = fr * fr * (3 - 2 * fr) * seco;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gBuf); gl.bufferSubData(gl.ARRAY_BUFFER, o * 4, ground, o, nvV * 4);
  }

  // ---- estado (janela + geração por célula)
  var temDossel = !!ctx.temDossel;
  var NASC_UN = 18, tNasc = new Float64Array(N_VAGAS).fill(-1e9), valNasc = new Float32Array(N_VAGAS); // nascimento por célula (Tarefa 2): unidade 18 (UNIDADES, nucleo.js)
  var texNasc = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + NASC_UN); gl.bindTexture(gl.TEXTURE_2D, texNasc);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, N, N, 0, gl.RED, gl.FLOAT, valNasc); gl.activeTexture(gl.TEXTURE0);
  var E = criaEstado(campo, { semente: ctx.semente, ancoras: ctx.ancoras || null, temDossel: temDossel, luz: luz, vitrine: ctx.vitrine || null, esqueleto: ctx.esqueleto || null,
    aoGerar: function (c, v, i, j, G) { if (c === 0) { tNasc[v] = R.tempo || 0; sobeChao(v, i, j, G); if (ctx.aoEsqueletos) ctx.aoEsqueletos(v, G.esq || []); } } });
  var A = E.A, J = E.janela;

  // ---- texturas (assíncronas; o anel só desenha depois de prontas)
  var pronto = false, falhou = null, tex = {};
  function bitmap(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.blob(); }).then(function (b) { return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }); }
  function avisa(txt) { // faixa fixa na tela (sem depender do HUD)
    if (typeof document === 'undefined') return;
    var d = document.createElement('div'); d.textContent = txt;
    d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;padding:6px 10px;border-radius:6px;background:rgba(120,30,20,.9);color:#fff;font:600 13px system-ui,sans-serif;max-width:90vw';
    document.body.appendChild(d);
  }
  function parametros(alvo, rep) {
    gl.texParameteri(alvo, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.texParameteri(alvo, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(alvo, gl.TEXTURE_WRAP_S, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(alvo, gl.TEXTURE_WRAP_T, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  }
  function carrega() {
    var niv = [0, 1, 2, 3, 4, 5, 6];
    return Promise.all([fetch(ATLAS_BASE + 'atlas.json').then(function (r) { return r.json(); })].concat(
      niv.map(function (n) { return bitmap(ATLAS_BASE + 'atlas' + n + '.webp'); }), [bitmap(CASCA_SCAN), bitmap(IMG_MATA + 'chao.webp')]
    )).then(function (v) {
      var info = v[0], bmOpt = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.activeTexture(gl.TEXTURE5); tex.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
      niv.forEach(function (n) { gl.texImage2D(gl.TEXTURE_2D, n, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v[1 + n]); });
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 6); parametros(gl.TEXTURE_2D, false);
      var c = v[8];
      return Promise.all([createImageBitmap(c, 0, 0, 256, 1024, bmOpt), createImageBitmap(c, 256, 0, 256, 1024, bmOpt)]).then(function (m) {
        gl.activeTexture(gl.TEXTURE6); tex.casca = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex.casca);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, 256, 1024, 2);
        m.forEach(function (b, k) { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, 256, 1024, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); });
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY); parametros(gl.TEXTURE_2D_ARRAY, true);
        gl.activeTexture(gl.TEXTURE7); tex.chao = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.chao);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, v[9]); gl.generateMipmap(gl.TEXTURE_2D); parametros(gl.TEXTURE_2D, true);
        var an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 2);
        var rg = new Uint8Array(NL * NL);
        for (var i = 0; i < NL * NL; i++) rg[i] = Math.min(255, mapaSol[i] * 255 | 0);
        gl.activeTexture(gl.TEXTURE8); tex.luz = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.luz); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, NL, NL, 0, gl.RED, gl.UNSIGNED_BYTE, rg); gl.generateMipmap(gl.TEXTURE_2D); parametros(gl.TEXTURE_2D, true);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        var forma = new Float32Array(256), cel = new Float32Array(64), dim = new Float32Array(64);
        info.celulas.forEach(function (q, i) {
          var it = LISTA[i];
          cel.set([q[0] / info.larg, q[1] / info.alt, q[2] / info.larg, q[3] / info.alt], i * 4);
          dim.set([it.w, it.h, it.copa ? 0.5 : 0.025, it.copa ? 1 : 0], i * 4);
          info.formas[i].forEach(function (pt, k) { forma[(i * 8 + k) * 2] = pt[0]; forma[(i * 8 + k) * 2 + 1] = pt[1]; });
        });
        R.usa(P.pCartao); gl.uniform2fv(P.pCartao.u.uForma, forma); gl.uniform4fv(P.pCartao.u.uCel, cel); gl.uniform4fv(P.pCartao.u.uDim, dim);
        gl.activeTexture(gl.TEXTURE0);
        for (i = 0; i < 7; i++) v[1 + i].close();
        v[8].close(); v[9].close(); m[0].close(); m[1].close();
        pronto = true;
      });
    }).catch(function (e) { falhou = String(e && e.message || e); console.error('perto: ' + falhou); avisa('A mata de perto não carregou (' + falhou + '). O resto do mundo continua.'); });
  }
  carrega();
  R.usa(P.terr); // o cache de programa da cena volta a bater com o GL

  // ---- compactação: janela -> instâncias visíveis, de perto para longe
  var CARD0 = 0, PL0 = N_VAGAS * CAP.card, MU0 = PL0 + N_VAGAS * CAP.pl, TOT = MU0 + N_VAGAS * CAP.mu;
  var cab = new Int32Array(NB), prox = new Int32Array(TOT);
  var ST = { draws: 0, tris: 0, instancias: 0, trisPorLote: {}, cheio: 0, atualizacoes: 0, msUlt: 0, msMax: 0, msSoma: 0, msN: 0, msGera: 0, msGeraMax: 0, msCompMax: 0, ativo: false, celulas: 0, mataCelulas: 0 };
  var cam = { x: 1e9, y: 0, z: 0, yaw: 9, pitch: 9, asp: 0 }, sujo = true;
  var trisUsados = 0, trisTeto = TRIS_MAX, trisCartoes = 0, fx = 0, fy = 0, fz = 0, rx = 0, rz = 0, ux = 0, uy = 0, uz = 0, tgx = 1, tgy = 1;

  function vis(x, y, z, rad) { // esfera no cone de visão
    var vx = x - cam.x, vy = y - cam.y, vz = z - cam.z, d = vx * fx + vy * fy + vz * fz;
    if (d < -rad) return false;
    var a = vx * rx + vz * rz; if (a < 0) a = -a; if (a > d * tgx + rad * 1.5) return false;
    var b = vx * ux + vy * uy + vz * uz; if (b < 0) b = -b; return b <= d * tgy + rad * 1.5;
  }
  function copia(lt, src, o) {
    if (lt.n >= lt.cap || trisUsados + lt.tpi > trisTeto) { lt.desc++; return false; }
    trisUsados += lt.tpi;
    var d = lt.d, q = lt.n * F;
    for (var k = 0; k < F; k++) d[q + k] = src[o + k];
    lt.n++; return true;
  }
  function sobe(lt) {
    if (!lt.n) return;
    lt.cur ^= 1; gl.bindBuffer(gl.ARRAY_BUFFER, lt.bs[lt.cur]); // alterna o buffer: a GPU ainda lê o do quadro anterior
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, lt.d, 0, lt.n * F);
  }
  var ALL = [L.trP, L.trL, L.sa, L.cau, L.card].concat(L.pl3), TRONCOS = [L.trP, L.trL, L.sa];

  function compacta() {
    var i, o, k, v, c, id, b, sem3d = !!(ctx.semSub && ctx.semSub());
    for (i = 0; i < ALL.length; i++) { ALL[i].n = 0; ALL[i].desc = 0; }
    cab.fill(-1); usados3d = 0; trisUsados = 0; trisTeto = TRIS_MAX; trisCartoes = 0; nGIdx = 0;
    var px = cam.x, pz = cam.z;
    for (o = 0; o < N_VAGAS; o++) {
      var di = J.ordem[o * 2], dj = J.ordem[o * 2 + 1], ci = J.ci + di, cj = J.cj + dj, ch = Math.max(di < 0 ? -di : di, dj < 0 ? -dj : dj);
      v = slotDe(ci, cj);
      if (A.chave[0].i[v] !== ci || A.chave[0].j[v] !== cj) continue;
      var cx = (ci + 0.5) * TAM, cz = (cj + 0.5) * TAM;
      if (ch > 1 && !vis(cx, cam.y, cz, 24)) continue;
      var xc0 = ci * TAM, zc0 = cj * TAM, ex = px < xc0 ? xc0 - px : px > xc0 + TAM ? px - xc0 - TAM : 0, ez = pz < zc0 ? zc0 - pz : pz > zc0 + TAM ? pz - zc0 - TAM : 0, dmin2 = ex * ex + ez * ez; // distância da câmera à célula
      if (gMata[v] && dmin2 <= 3025) { var og = v * 150, dg = nGIdx * 150; for (k = 0; k < 150; k++) gIdxDin[dg + k] = gIdx[og + k]; nGIdx++; }
      var n = A.n_arv[v], arr = A.arv, base = v * CAP.arv * F, lt;
      for (k = 0; k < n; k++) {
        i = base + k * F;
        var x = arr[i], z = arr[i + 2], h = arr[i + 3], dd = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (dd > D_ARV2 || !vis(x, arr[i + 1] + h * 0.5, z, h * 0.6 + 1)) continue;
        lt = arr[i + 9] > 0.5 ? L.sa : (dd < DIST_TRONCO_PERTO2 ? L.trP : L.trL);
        copia(lt, arr, i);
      }
      n = dmin2 > D_CAULE2 ? 0 : A.n_cau[v]; arr = A.cau; base = v * CAP.cau * F;
      for (k = 0; k < n; k++) {
        i = base + k * F;
        var dx = arr[i] - px, dz = arr[i + 2] - pz;
        if (dx * dx + dz * dz > D_CAULE * D_CAULE || !vis(arr[i], arr[i + 1] + arr[i + 3] * 0.5, arr[i + 2], arr[i + 3] * 0.55 + 0.5)) continue;
        copia(L.cau, arr, i);
      }
      // cartões: lista por faixa de distância (0,5 m), da mais perto para a mais longe
      n = dmin2 > D_ARV2 ? 0 : A.n_card[v]; arr = A.card; base = v * CAP.card * F;
      for (k = 0; k < n; k++) {
        i = base + k * F;
        var cel = arr[i + 7], alto = cel > 11.5, e = arr[i + 3], dx2 = arr[i] - px, dz2 = arr[i + 2] - pz, d2 = dx2 * dx2 + dz2 * dz2;
        if ((alto && d2 < 0.64) || d2 > D_ARV2 || !vis(arr[i], arr[i + 1] + (alto ? 6 * e : 0), arr[i + 2], (alto ? 6.5 : 2.5) * e)) continue;
        b = LUT[(d2 * 4) | 0];
        id = CARD0 + v * CAP.card + k; prox[id] = cab[b]; cab[b] = id;
      }
      if (ch <= ZONA_PLANTAS && dmin2 <= D_PLANTA2 && A.chave[1].i[v] === ci && A.chave[1].j[v] === cj) {
        n = A.n_pl[v]; arr = A.pl; base = v * CAP.pl * F;
        for (k = 0; k < n; k++) {
          i = base + k * F;
          var dxp = arr[i] - px, dzp = arr[i + 2] - pz, dyp = arr[i + 1] + 0.8 - cam.y, d2p = dxp * dxp + dzp * dzp, d3p = d2p + dyp * dyp, ep = arr[i + 3];
          if (d2p > D_PLANTA2 || !vis(arr[i], arr[i + 1] + 1.8, arr[i + 2], 2.8)) continue;
          if (!sem3d && d3p < PERTO_3D * PERTO_3D) { // folhas 3D: iB = (giro, luz, tinta, 0). Com sub-bosque escaneado: desligadas (saíam pretas); o cartão fica
            var g3 = GRUPO_3D[arr[i + 7] | 0], l3 = L.pl3[g3];
            marca3d[v * CAP.pl + k] = 0;
            if (l3.n >= l3.cap || usados3d + tris3d[g3] > TRIS_3D_MAX || trisUsados + tris3d[g3] > trisTeto) l3.desc++;
            else {
              var q = l3.n * F, d3 = l3.d; l3.n++; usados3d += tris3d[g3]; trisUsados += tris3d[g3]; marca3d[v * CAP.pl + k] = 1;
              d3[q] = arr[i]; d3[q + 1] = arr[i + 1]; d3[q + 2] = arr[i + 2]; d3[q + 3] = ep;
              d3[q + 4] = arr[i + 10]; d3[q + 5] = arr[i + 5]; d3[q + 6] = arr[i + 6]; d3[q + 7] = 0;
              d3[q + 8] = arr[i + 8]; d3[q + 9] = arr[i + 9]; d3[q + 10] = arr[i + 10]; d3[q + 11] = 0;
            }
          }
          else marca3d[v * CAP.pl + k] = 0;
          b = LUT[(d2p * 4) | 0];
          id = PL0 + v * CAP.pl + k; prox[id] = cab[b]; cab[b] = id;
        }
      }
      if (ch <= ZONA_MUDAS && dmin2 <= D_MUDA2 && A.chave[2].i[v] === ci && A.chave[2].j[v] === cj) {
        n = A.n_mu[v]; arr = A.mu; base = v * CAP.mu * F;
        for (k = 0; k < n; k++) {
          i = base + k * F;
          var dxm = arr[i] - px, dzm = arr[i + 2] - pz, d2m = dxm * dxm + dzm * dzm;
          if (d2m > D_MUDA2 || !vis(arr[i], arr[i + 1] + 0.3, arr[i + 2], 1.2)) continue;
          b = LUT[(d2m * 4) | 0];
          id = MU0 + v * CAP.mu + k; prox[id] = cab[b]; cab[b] = id;
        }
      }
    }
    var lc = L.card; trisUsados = 0; trisTeto = TRIS_CARTOES; // os cartões têm orçamento próprio (não morrem de fome depois de troncos e folhas 3D)
    for (b = 0; b < NB; b++) for (id = cab[b]; id >= 0; id = prox[id]) {
      if (id < PL0) copia(lc, A.card, id * F);
      else if (id < MU0) { if (copia(lc, A.pl, (id - PL0) * F)) { lc.d[(lc.n - 1) * F + 10] = 0; lc.d[(lc.n - 1) * F + 11] = marca3d[id - PL0]; } } // iC.z (luz de borda) = 0 nas plantas
      else if (copia(lc, A.mu, (id - MU0) * F)) lc.d[(lc.n - 1) * F + 10] = 0;
    }
    for (i = 0; i < ALL.length; i++) sobe(ALL[i]);
    if (nGIdx) { gl.bindVertexArray(gVao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, gIdxDin, 0, nGIdx * 150); gl.bindVertexArray(null); }
    ST.atualizacoes++;
  }

  function cone(pose, asp) {
    var sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw), sp = Math.sin(pose.pitch), cp = Math.cos(pose.pitch);
    fx = -sy * cp; fy = sp; fz = -cy * cp; rx = cy; rz = -sy; ux = sy * sp; uy = cp; uz = cy * sp;
    tgy = Math.tan((R.fov || 1.0472) / 2) * 1.10; tgx = tgy * asp;
    cam.x = pose.x; cam.y = pose.y; cam.z = pose.z; cam.yaw = pose.yaw; cam.pitch = pose.pitch; cam.asp = asp;
  }

  var carregou = false, semCompactar = 0, lig = 0;
  function relogio() { return performance.now(); }
  function atualiza(dt, pose, agl) {
    var t0 = performance.now();
    var ativo = pronto && agl < ALT_ATIVA; ST.ativo = ativo; ST.agl = agl; R.pertoAgl = agl;
    if (!ativo) { R.pertoLig = 0; lig = 0; carregou = false; return; }
    var salto = Math.abs(celulaDe(pose.x) - J.ci) > 3 || Math.abs(celulaDe(pose.z) - J.cj) > 3; // teletransporte: o médio volta a aparecer até recarregar
    if (salto) carregou = false;
    var gerou = E.atualiza(pose.x, pose.z, relogio, carregou ? ORCAMENTO_MS : ORCAMENTO_CARGA_MS, carregou ? CEL_QUADRO : CEL_CARGA);
    if (E.pendentes === 0) carregou = true;
    var tg = performance.now() - t0; ST.msGera += tg; if (tg > ST.msGeraMax) ST.msGeraMax = tg;
    var asp = R.w / R.h, dx = pose.x - cam.x, dz = pose.z - cam.z, dy = pose.y - cam.y;
    if (gerou || sujo || dx * dx + dz * dz + dy * dy > PASSO_POSE * PASSO_POSE || Math.abs(pose.yaw - cam.yaw) > PASSO_YAW || Math.abs(pose.pitch - cam.pitch) > PASSO_PITCH || asp !== cam.asp) {
      if (gerou && semCompactar < 4) { sujo = true; semCompactar++; } // a compactação fica para o quadro seguinte (geração e compactação não somam no mesmo quadro)
      else { var tc = performance.now(); cone(pose, asp); compacta(); sujo = false; semCompactar = 0; tc = performance.now() - tc; if (tc > ST.msCompMax) ST.msCompMax = tc; }
    }
    nasceVagas(valNasc, J, A.chave[0], tNasc, R.tempo || 0); // rampa de nascimento de cada célula (progs_perto nasceCel)
    gl.activeTexture(gl.TEXTURE0 + NASC_UN); gl.bindTexture(gl.TEXTURE_2D, texNasc); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.FLOAT, valNasc); gl.activeTexture(gl.TEXTURE0);
    var ka = (agl - 60) / 40; ka = ka < 0 ? 0 : ka > 1 ? 1 : ka;
    var alvoLig = carregou ? 1 - ka * ka * (3 - 2 * ka) : 0; // depois da 1ª carga completa o médio continua escondido mesmo com células pendentes (as de perto vêm primeiro)
    lig = suavizaLig(lig, alvoLig, dt);
    R.pertoLig = lig;
    var ms = performance.now() - t0;
    ST.msUlt = ms; ST.msSoma += ms; ST.msN++; if (ms > ST.msMax) ST.msMax = ms;
  }

  function desenha(Rr) {
    if (!pronto || !ST.ativo) { ST.draws = 0; ST.tris = 0; return; }
    var d0 = Rr.draws, t0 = Rr.tris, i, lt;
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex.casca);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tex.chao);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, tex.luz);
    // chão de folhiço, misturado ao terreno (alfa), com deslocamento de profundidade
    Rr.usa(P.pChao); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2);
    if (ST.agl < 95 && nGIdx) { gl.bindVertexArray(gVao); gl.drawElements(gl.TRIANGLES, nGIdx * 150, gl.UNSIGNED_SHORT, 0); Rr.conta(nGIdx * 150, 1); }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND); gl.depthMask(true);
    // troncos, sapopemas e caules (opacos, com cull)
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    Rr.usa(P.pTronco);
    gl.uniform1f(P.pTronco.u.uDmax, D_ARV);
    for (i = 0; i < TRONCOS.length; i++) { lt = TRONCOS[i]; if (lt.n) { gl.bindVertexArray(lt.vaos[lt.cur]); gl.drawElementsInstanced(gl.TRIANGLES, lt.nIdx, gl.UNSIGNED_SHORT, 0, lt.n); Rr.conta(lt.nIdx, lt.n); } }
    if (L.cau.n) { gl.uniform1f(P.pTronco.u.uDmax, D_CAULE); gl.bindVertexArray(L.cau.vaos[L.cau.cur]); gl.drawElementsInstanced(gl.TRIANGLES, L.cau.nIdx, gl.UNSIGNED_SHORT, 0, L.cau.n); Rr.conta(L.cau.nIdx, L.cau.n); }
    // folhas 3D de perto (sem cull)
    gl.disable(gl.CULL_FACE); Rr.usa(P.pFolha);
    var semSub = !!(ctx.semSub && ctx.semSub());
    for (i = 0; i < L.pl3.length; i++) { lt = L.pl3[i]; if (lt.n) { gl.bindVertexArray(lt.vaos[lt.cur]); gl.drawElementsInstanced(gl.TRIANGLES, lt.nIdx, gl.UNSIGNED_SHORT, 0, lt.n); Rr.conta(lt.nIdx, lt.n); } }
    // cartões (frente para trás)
    gl.disable(gl.CULL_FACE); Rr.usa(P.pCartao); // cartões de orientação fixa: dupla face
    gl.uniform1f(P.pCartao.u.uSemSub, semSub ? 1 : 0);
    gl.uniform1f(P.pCartao.u.uCopa3d, ctx.raioCopa3d ? ctx.raioCopa3d() : 0);
    if (L.card.n) { gl.bindVertexArray(L.card.vaos[L.card.cur]); gl.drawElementsInstanced(gl.TRIANGLES, 18, gl.UNSIGNED_SHORT, 0, L.card.n); Rr.conta(18, L.card.n); }
    gl.disable(gl.CULL_FACE); gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
    ST.draws = Rr.draws - d0; ST.tris = Rr.tris - t0;
  }

  /* colisão: tira o ponto (x,z) de dentro dos troncos próximos (cilindros); folga = raio do corpo */
  function empurra(x, z, folga) {
    var ci0 = Math.floor(x / TAM), cj0 = Math.floor(z / TAM), arr = A.arv;
    for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) {
      var ci = ci0 + di, cj = cj0 + dj, v = slotDe(ci, cj);
      if (A.chave[0].i[v] !== ci || A.chave[0].j[v] !== cj) continue;
      var n = A.n_arv[v], base = v * CAP.arv * F;
      for (var k = 0; k < n; k++) {
        var i = base + k * F, dx = x - arr[i], dz = z - arr[i + 2], r = arr[i + 4] * (arr[i + 9] > 0.5 ? 1.6 : 1) + folga, d2 = dx * dx + dz * dz;
        if (d2 < r * r && d2 > 1e-8) { var d = Math.sqrt(d2), f = r / d; x = arr[i] + dx * f; z = arr[i + 2] + dz * f; }
      }
    }
    return [x, z];
  }

  /* copas perto da câmera para a copa 3D (copa3d.js): cartões de copa (células 8..11) num raio R.
     out recebe 12 floats por tufo: x,y,z,raio | giro,luz,tinta,borda | chão,x e z do cartão,0. Devolve quantos. */
  function copas(px, pz, R, out, max) {
    var n = 0, r = Math.ceil(R / TAM), ci0 = Math.floor(px / TAM), cj0 = Math.floor(pz / TAM), arr = A.card, R2 = R * R;
    for (var di = -r; di <= r; di++) for (var dj = -r; dj <= r; dj++) {
      var ci = ci0 + di, cj = cj0 + dj, v = slotDe(ci, cj);
      if (A.chave[0].i[v] !== ci || A.chave[0].j[v] !== cj) continue;
      var nc = A.n_card[v], base = v * CAP.card * F;
      for (var k = 0; k < nc && n < max; k++) {
        var i = base + k * F, cel = arr[i + 7];
        if (cel < 7.5 || cel > 11.5 || arr[i + 11] > 0.5) continue;
        var dx = arr[i] - px, dz = arr[i + 2] - pz; if (dx * dx + dz * dz > R2) continue;
        /* tufo de no máx. 2,6 m de raio (maior vira samambaia gigante): cartão grande do teto vira 2..4 tufos vizinhos.
           iC.yz = centro do CARTÃO: a troca cartão/tufo usa a mesma sorte para todos os pedaços */
        var rr = 1.8 * arr[i + 3], partes = Math.min(4, Math.max(1, Math.round((rr / 2.6) * (rr / 2.6)))), rt = Math.min(2.6, rr / Math.sqrt(partes) * 1.25);
        for (var pp = 0; pp < partes && n < max; pp++) {
          var o = n * 12, h = Math.sin(arr[i] * 12.9898 + arr[i + 2] * 78.233 + pp * 3.7) * 43758.5453, fh = h - Math.floor(h);
          var ao = partes > 1 ? (pp / partes + fh * 0.2) * 6.2832 : 0, ro = partes > 1 ? rr * 0.55 : 0;
          out[o] = arr[i] + Math.cos(ao) * ro; out[o + 1] = arr[i + 1] + (fh - 0.5) * rt * 0.5; out[o + 2] = arr[i + 2] + Math.sin(ao) * ro; out[o + 3] = rt;
          out[o + 4] = fh * 6.2832; out[o + 5] = arr[i + 5]; out[o + 6] = arr[i + 6]; out[o + 7] = arr[i + 10];
          out[o + 8] = arr[i + 8]; out[o + 9] = arr[i]; out[o + 10] = arr[i + 2]; out[o + 11] = 0; n++;
        }
      }
    }
    return n;
  }

  return {
    copas: copas,
    empurra: empurra,
    atualiza: atualiza, desenha: desenha,
    stats: function () {
      var inst = 0; ALL.forEach(function (l) { inst += l.n; });
      return { agl: +(ST.agl || 0).toFixed(1), ativo: ST.ativo, pronto: pronto, erro: falhou, draws: ST.draws, tris: ST.tris, instancias: inst, cartoes: L.card.n, troncos: L.trP.n + L.trL.n, sapopemas: L.sa.n, caules: L.cau.n,
        plantas3d: L.pl3.reduce(function (s, l) { return s + l.n; }, 0), celulasMata: gMatas, descartados: { troncos: L.trP.desc + L.trL.desc, sapopemas: L.sa.desc, caules: L.cau.desc, cartoes: L.card.desc, plantas3d: L.pl3.reduce(function (s, l) { return s + l.desc; }, 0) }, geradas: E.geradas.slice(), pendentes: E.pendentes, cheio: A.cheio, atualizacoes: ST.atualizacoes,
        msUlt: +ST.msUlt.toFixed(3), msMax: +ST.msMax.toFixed(3), msGeraMax: +ST.msGeraMax.toFixed(2), msCompMax: +ST.msCompMax.toFixed(2), msMed: ST.msN ? +(ST.msSoma / ST.msN).toFixed(3) : 0, celula: [J.ci, J.cj] };
    },
    zeraMedidas: function () { ST.msGeraMax = 0; ST.msCompMax = 0; ST.msMax = 0; ST.msSoma = 0; ST.msN = 0; },
    luz: luz, estado: E
  };
}
