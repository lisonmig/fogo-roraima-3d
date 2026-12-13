/* fogo.js — "Rever": Antes / Queimando / Hoje na área grande.
   RECONSTITUIÇÃO ESTIMADA: a hora de chegada do fogo vem de nucleo/avanco.js (caminho mais
   curto dentro da cicatriz do INPE, guiado pelos focos), numa grade de 20 m (o módulo foi feito
   para 600 m a 5 m; aqui só mudam `passo` e `limite`, e a classe vira texto 'M/L/V/A/?').
   Medido: contorno da cicatriz e focos (INPE). Estimado: a ORDEM e as horas.
   Perto: faixa de chamas baratas (cartões). Longe: linha de brilho no chão (shader do terreno)
   + colunas de fumaça. Sem alocação por quadro: tudo escreve em vetores já criados. */
import { cartaoCruzado } from '../plantas.js';
import { bufferEstatico, bufferDinamico, atributo } from './nucleo.js';
var B = window.MundoBlocos;

var PASSO_M = 20, MAX_CHAMAS = 1600, MAX_FUMACA = 90, RAIO_CHAMAS = 150, INTERVALO_S = 0.25, LINGUAS = 24; // linha de fogo RASTEIRA: muitas línguas pequenas por célula da frente
var CHAR = ['M', 'L', 'V', 'A', '?'];

export function criaFogo(gl, ctx) {
  var campo = ctx.campo, dados = ctx.dados, area = dados.area, U = ctx.U, L = area.lado_m;
  var F = { bytesQuadro: 0, res: null, modo: 'hoje', fase: 2, info: null, flamas: 0, fumacas: 0, objetos: [], contorno: null, calculado: false };

  /* cartões cruzados em desenhos instanciados; instância = (x,y,z,largura | altura,0,0,0) */
  function malhaInst(cap, nome, leito) {
    var g = cartaoCruzado(1, 1);
    if (leito) { // + um plano horizontal (leito de brasa): visto de cima a chama não vira um "X"
      var P = Array.from(g.pos), U = Array.from(g.uv), C = Array.from(g.col);
      [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, -.5], [.5, .5], [-.5, .5]].forEach(function (q) { P.push(q[0], 0.04, q[1]); U.push(q[0] + 10.5, .16 + .3 * (q[1] + .5)); /* u + 10 marca o leito */ C.push(1, 1, 1); });
      g = { pos: new Float32Array(P), uv: new Float32Array(U), col: new Float32Array(C) };
    }
    var nv = g.pos.length / 3, d = new Float32Array(nv * 5), i;
    for (i = 0; i < nv; i++) d.set([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], g.uv[i * 2], g.uv[i * 2 + 1]], i * 5);
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bg = bufferEstatico(gl, gl.ARRAY_BUFFER, d), arr = new Float32Array(cap * 8), bi = bufferDinamico(gl, gl.ARRAY_BUFFER, arr);
    atributo(gl, 0, bg, 3, 5, 0); atributo(gl, 1, bg, 2, 5, 3); atributo(gl, 3, bi, 4, 8, 0, 1); atributo(gl, 4, bi, 4, 8, 4, 1);
    gl.bindVertexArray(null);
    var m = { nome: nome, vao: vao, nv: nv, bi: bi, arr: arr, count: 0, visivel: true };
    F.objetos.push(m); return m;
  }
  function sobe(m) { // só o trecho usado
    if (!m.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.arr, 0, m.count * 8);
  }
  var chamas = malhaInst(MAX_CHAMAS, 'fogo_chamas', true), fumacas = malhaInst(MAX_FUMACA, 'fogo_fumaca');
  F.mChamas = chamas; F.mFumaca = fumacas;

  /* ---- hora de chegada (sincrono; ~centenas de ms; chamado ao abrir "Rever") */
  /* hora (0..1) no ponto, ou 0 se o Rever ainda não foi calculado */
  F.hora = function (x, z) { return F.res ? amostra(F.res, x, z) : 0; };

  F.calcula = function () {
    var t0 = performance.now(), AV = window.AvancoFogo, aneis = ctx.mascara.aneis;
    var focos = (area.focos || []).filter(function (f) { return f && isFinite(f.x) && isFinite(f.z) && isFinite(f.t_h); }).map(function (f) { return { x: f.x, z: f.z, t: f.t_h }; });
    var res = null, aviso = '';
    if (AV && aneis.length) {
      var n = area.classes.n, cl = dados.classes, partes = [], i;
      for (i = 0; i < cl.length; i += 8192) { var tr = ''; for (var j = i; j < Math.min(cl.length, i + 8192); j++) tr += CHAR[cl[j]] || '?'; partes.push(tr); }
      var cena = { queimada: aneis, classes: { n: n, lado_m: L, grade: partes.join('') }, focos: focos, semente: B.sorteio.semente(area.id || 'x') };
      res = AV.horaChegada(cena, { passo: PASSO_M, limite: L / 2, focoMaxLonge: 450 });
      if (res.vazio) { res = null; aviso = 'sem cicatriz utilizável'; }
    } else aviso = AV ? 'sem cicatriz' : 'nucleo/avanco.js não carregou';
    if (!res) { // plano B: distância ao primeiro foco (SÓ para não quebrar a tela; bem pior que o módulo)
      var np = L / PASSO_M | 0, h = new Float32Array(np * np).fill(Infinity), f0 = focos[0] || { x: 0, z: 0 }, mx = 1;
      for (var k = 0; k < h.length; k++) {
        var x = -L / 2 + (k % np + 0.5) * PASSO_M, z = -L / 2 + (((k / np) | 0) + 0.5) * PASSO_M;
        if (campo.queimada(x, z) > 0.5) { h[k] = Math.hypot(x - f0.x, z - f0.z); if (h[k] > mx) mx = h[k]; }
      }
      for (k = 0; k < h.length; k++) if (isFinite(h[k])) h[k] /= mx;
      res = { n: np, passo: PASSO_M, x0: -L / 2, z0: -L / 2, hora: h, suave: h.map(function (v) { return isFinite(v) ? v : 0; }), comFocos: false, origem: { tipo: 'plano B', x: f0.x, z: f0.z }, duracaoModeloH: 0 };
    }
    F.res = res; F.calculado = true;
    F.info = { ms: Math.round(performance.now() - t0), comFocos: !!res.comFocos, nFocos: focos.length, origem: res.origem, duracaoH: res.duracaoModeloH, aviso: aviso || res.aviso || '', componentes: res.componentes };
    ctx.aoCalcular(function (x, z) { return amostra(res, x, z); });
    return F.info;
  };
  function amostra(res, x, z) {
    var n = res.n, fx = (x - res.x0) / res.passo - 0.5, fz = (z - res.z0) / res.passo - 0.5;
    fx = fx < 0 ? 0 : fx > n - 1 ? n - 1 : fx; fz = fz < 0 ? 0 : fz > n - 1 ? n - 1 : fz;
    var i = Math.min(n - 2, fx | 0), j = Math.min(n - 2, fz | 0), tx = fx - i, tz = fz - j, s = res.suave;
    return (s[j * n + i] * (1 - tx) + s[j * n + i + 1] * tx) * (1 - tz) + (s[(j + 1) * n + i] * (1 - tx) + s[(j + 1) * n + i + 1] * tx) * tz;
  }

  /* ---- contorno do INPE: fita fina sobre o chão (largura vem do shader, cresce com a distância) */
  F.criaContorno = function () {
    var pos = [], nor = [], idx = [], base = 0;
    ctx.mascara.aneis.forEach(function (a) {
      var pts = [];
      for (var i = 0; i < a.length; i++) {
        var p = a[i], q = a[(i + 1) % a.length], d = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(d / 25));
        for (var s = 0; s < n; s++) pts.push([p[0] + (q[0] - p[0]) * s / n, p[1] + (q[1] - p[1]) * s / n]);
      }
      var m = pts.length;
      for (i = 0; i < m; i++) {
        var a0 = pts[(i + m - 1) % m], a1 = pts[(i + 1) % m], tx = a1[0] - a0[0], tz = a1[1] - a0[1], l = Math.hypot(tx, tz) || 1;
        var nx = -tz / l, nz = tx / l, y = campo.altura(pts[i][0], pts[i][1]);
        pos.push(pts[i][0], y, pts[i][1], pts[i][0], y, pts[i][1]); nor.push(nx, 0, nz, -nx, 0, -nz);
      }
      for (i = 0; i < m; i++) {
        var j = (i + 1) % m, o = base + i * 2, o2 = base + j * 2;
        var borda = L / 2 - 6, pa = pts[i], pb = pts[j]; // trecho colado na borda da área = corte da área, não contorno do INPE
        if ((Math.abs(pa[0]) > borda && Math.abs(pb[0]) > borda && pa[0] * pb[0] > 0) || (Math.abs(pa[1]) > borda && Math.abs(pb[1]) > borda && pa[1] * pb[1] > 0)) continue;
        idx.push(o, o + 1, o2, o2, o + 1, o2 + 1);
      }
      base += m * 2;
    });
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var inter = new Float32Array(pos.length * 2), q;
    for (q = 0; q < pos.length / 3; q++) inter.set([pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2], nor[q * 3], nor[q * 3 + 1], nor[q * 3 + 2]], q * 6);
    var bg = bufferEstatico(gl, gl.ARRAY_BUFFER, inter);
    atributo(gl, 0, bg, 3, 6, 0); atributo(gl, 1, bg, 3, 6, 3);
    var grande = base > 65000, ib = bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, grande ? new Uint32Array(idx) : new Uint16Array(idx));
    gl.bindVertexArray(null);
    var m2 = { nome: 'contorno_inpe', vao: vao, nIdx: idx.length, tipoIdx: grande ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, ib: ib, visivel: true };
    F.contorno = m2; return m2;
  };

  /* ---- frente de fogo: chamas perto, fumaça longe (a cada INTERVALO_S).
     A largura da frente é fixa em METROS (U.largFrente): banda local = largura x gradiente da hora. */
  var acum = 0, ultimaFase = -9;
  function banda(r, k) {
    var n = r.n, s = r.suave, i = k % n, j = (k - i) / n, i0 = i > 0 ? k - 1 : k, i1 = i < n - 1 ? k + 1 : k, j0 = j > 0 ? k - n : k, j1 = j < n - 1 ? k + n : k;
    var g = Math.max(Math.abs(s[i1] - s[i0]), Math.abs(s[j1] - s[j0])) / (r.passo * ((i1 - i0 || 1) > 1 ? 2 : 1));
    var b = g * U.largFrente;
    return b < 0.002 ? 0.002 : b > 0.08 ? 0.08 : b;
  }
  F.atualiza = function (dt, camx, camz, agl) {
    var queimando = F.modo === 'queimando' && F.res;
    if (!queimando) { if (chamas.count || fumacas.count) { chamas.count = 0; fumacas.count = 0; F.flamas = 0; F.fumacas = 0; } return; }
    acum += dt;
    if (acum < INTERVALO_S && Math.abs(F.fase - ultimaFase) < 0.002) return;
    acum = 0; ultimaFase = F.fase;
    var r = F.res, n = r.n, hora = r.hora, fase = F.fase, a = chamas.arr, nf = 0, i, j, k;
    if (agl < 900) {
      var i0 = Math.max(0, ((camx - RAIO_CHAMAS - r.x0) / r.passo) | 0), i1 = Math.min(n - 1, ((camx + RAIO_CHAMAS - r.x0) / r.passo) | 0);
      var j0 = Math.max(0, ((camz - RAIO_CHAMAS - r.z0) / r.passo) | 0), j1 = Math.min(n - 1, ((camz + RAIO_CHAMAS - r.z0) / r.passo) | 0);
      for (j = j0; j <= j1 && nf < MAX_CHAMAS - 4; j++) for (i = i0; i <= i1 && nf < MAX_CHAMAS - 4; i++) {
        k = j * n + i; var d = fase - hora[k];
        if (!isFinite(d)) continue;
        var bd = banda(r, k), bdF = bd * 0.3, gC = bd / U.largFrente * r.passo; // bdF: só a borda da frente (~4 m) arde em chama
        if (d < -gC || d >= bdF + gC) continue; // a linha passa perto desta célula
        // línguas SOBRE a linha: sorteia pontos na célula e fica com os que estão na borda da frente (hora local, bilinear)
        for (var q = 0, ach = 0; q < LINGUAS * 4 && ach < LINGUAS && nf < MAX_CHAMAS; q++) {
          var u = B.sorteio.u01(B.sorteio.hash3(i, j, 7 + q)), v = B.sorteio.u01(B.sorteio.hash3(i, j, 31 + q)), s3 = B.sorteio.u01(B.sorteio.hash3(i, j, 61 + q));
          var x = r.x0 + (i + u) * r.passo, z = r.z0 + (j + v) * r.passo, dl = fase - amostra(r, x, z);
          if (!(dl >= 0 && dl < bdF)) continue;
          ach++; d = dl; bd = bdF;
          var mataQ = campo.classe(x, z) === 0;
          // mata: línguas de 0,35 a 1 m (como em RETOMADA.md); lavrado e vereda: 1 a 3 m
          // a língua nunca é mais larga que alta: o flipbook achatado virava triângulo (pirâmide de fogueira)
          var hh = (mataQ ? 0.45 + 0.65 * s3 : 1 + 2 * s3) * (1 - d / bd * 0.6), w = Math.min(hh * 0.9, (mataQ ? 0.5 : 1.6) + (mataQ ? 0.45 : 1.4) * s3), m = nf * 8;
          a[m] = x; a[m + 1] = (campo.chao || campo.altura)(x, z) - 0.05; a[m + 2] = z; a[m + 3] = w; a[m + 4] = hh; a[m + 5] = 0; a[m + 6] = 0; a[m + 7] = 0; nf++;
        }
      }
    }
    chamas.count = nf; sobe(chamas); F.flamas = nf; F.bytesQuadro += nf * 32;
    // fumaça: uma coluna por trecho da frente, no máximo MAX_FUMACA
    var total = 0, am = fumacas.arr, nsm = 0, hs = hora.length;
    for (k = 0; k < hs; k++) { var dd = fase - hora[k]; if (dd >= 0 && dd < 0.06 && dd < banda(r, k)) total++; }
    var salto = Math.max(1, Math.ceil(total / MAX_FUMACA));
    for (k = 0, i = 0; k < hs && nsm < MAX_FUMACA; k++) {
      var d2 = fase - hora[k];
      if (!(d2 >= 0 && d2 < 0.06 && d2 < banda(r, k))) continue;
      if (i++ % salto !== 0) continue;
      var cx = r.x0 + ((k % n) + 0.5) * r.passo, cz = r.z0 + (((k / n) | 0) + 0.5) * r.passo, mm = nsm * 8, alt = 90 + 90 * B.sorteio.u01(B.sorteio.hash3(k, 5, 3));
      am[mm] = cx; am[mm + 1] = (campo.chao || campo.altura)(cx, cz); am[mm + 2] = cz; am[mm + 3] = 55; am[mm + 4] = alt; am[mm + 5] = 0; am[mm + 6] = 0; am[mm + 7] = 0; nsm++;
    }
    fumacas.count = nsm; sobe(fumacas); F.fumacas = nsm; F.bytesQuadro += nsm * 32;
  };

  F.defineModo = function (modo, fase) {
    F.modo = modo; F.fase = modo === 'antes' ? -1 : modo === 'hoje' ? 2 : fase;
    U.fase = F.fase; ultimaFase = -9;
  };
  return F;
}
