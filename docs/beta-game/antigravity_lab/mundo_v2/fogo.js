/* fogo.js — "Rever": Antes / Queimando / Hoje na área grande.
   RECONSTITUIÇÃO ESTIMADA: a hora de chegada do fogo vem de nucleo/avanco.js (caminho mais
   curto dentro da cicatriz do INPE, guiado pelos focos), numa grade de 20 m (o módulo foi feito
   para 600 m a 5 m; aqui só mudam `passo` e `limite`, e a classe vira texto 'M/L/V/A/?').
   Medido: contorno da cicatriz e focos (INPE). Estimado: a ORDEM e as horas.
   Perto: faixa de chamas baratas (cartões). Longe: linha de brilho no chão (shader do terreno)
   + colunas de fumaça. Sem alocação por quadro: tudo escreve em vetores já criados. */
import { cartaoCruzado } from './plantas.js';
var B = window.MundoBlocos;

var PASSO_M = 20, MAX_CHAMAS = 1500, MAX_FUMACA = 90, RAIO_CHAMAS = 420, INTERVALO_S = 0.25;
var CHAR = ['M', 'L', 'V', 'A', '?'];

export function criaFogo(THREE, ctx) {
  var campo = ctx.campo, dados = ctx.dados, area = dados.area, M = ctx.materiais, L = area.lado_m;
  var F = { bytesQuadro: 0, res: null, modo: 'hoje', fase: 2, info: null, flamas: 0, fumacas: 0, meshes: [], calculado: false };

  function geoCruz(l, a) {
    var g = cartaoCruzado(l, a), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
    return geo;
  }
  function malhaInst(geo, mat, cap, nome) {
    var m = new THREE.InstancedMesh(geo, mat, cap);
    m.count = 0; m.frustumCulled = false; m.renderOrder = 4; m.name = nome; m.instanceMatrix.setUsage(35048);
    F.meshes.push(m); return m;
  }
  var chamas = malhaInst(geoCruz(1, 1), M.chama, MAX_CHAMAS, 'fogo_chamas');
  var fumacas = malhaInst(geoCruz(1, 1), M.fumaca, MAX_FUMACA, 'fogo_fumaca');

  /* ---- hora de chegada (sincrono; ~centenas de ms; chamado ao abrir "Rever") */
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
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setIndex(new THREE.BufferAttribute(base > 65000 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    var m2 = new THREE.Mesh(geo, M.linha); m2.frustumCulled = false; m2.renderOrder = 3; m2.name = 'contorno_inpe';
    F.contorno = m2; return m2;
  };

  /* ---- frente de fogo: chamas perto, fumaça longe (a cada INTERVALO_S).
     A largura da frente é fixa em METROS (U.largFrente): banda local = largura x gradiente da hora. */
  var acum = 0, ultimaFase = -9;
  function banda(r, k) {
    var n = r.n, s = r.suave, i = k % n, j = (k - i) / n, i0 = i > 0 ? k - 1 : k, i1 = i < n - 1 ? k + 1 : k, j0 = j > 0 ? k - n : k, j1 = j < n - 1 ? k + n : k;
    var g = Math.max(Math.abs(s[i1] - s[i0]), Math.abs(s[j1] - s[j0])) / (r.passo * ((i1 - i0 || 1) > 1 ? 2 : 1));
    var b = g * M.U.largFrente.value;
    return b < 0.002 ? 0.002 : b > 0.08 ? 0.08 : b;
  }
  F.atualiza = function (dt, camx, camz, agl) {
    var queimando = F.modo === 'queimando' && F.res;
    if (!queimando) { if (chamas.count || fumacas.count) { chamas.count = 0; fumacas.count = 0; chamas.instanceMatrix.needsUpdate = true; F.flamas = 0; F.fumacas = 0; } return; }
    acum += dt;
    if (acum < INTERVALO_S && Math.abs(F.fase - ultimaFase) < 0.002) return;
    acum = 0; ultimaFase = F.fase;
    var r = F.res, n = r.n, hora = r.hora, fase = F.fase, a = chamas.instanceMatrix.array, nf = 0, i, j, k;
    if (agl < 900) {
      var i0 = Math.max(0, ((camx - RAIO_CHAMAS - r.x0) / r.passo) | 0), i1 = Math.min(n - 1, ((camx + RAIO_CHAMAS - r.x0) / r.passo) | 0);
      var j0 = Math.max(0, ((camz - RAIO_CHAMAS - r.z0) / r.passo) | 0), j1 = Math.min(n - 1, ((camz + RAIO_CHAMAS - r.z0) / r.passo) | 0);
      for (j = j0; j <= j1 && nf < MAX_CHAMAS - 4; j++) for (i = i0; i <= i1 && nf < MAX_CHAMAS - 4; i++) {
        k = j * n + i; var d = fase - hora[k];
        if (!(d >= 0)) continue;
        var bd = banda(r, k);
        if (d >= bd) continue;
        for (var q = 0; q < 4; q++) {
          var u = B.sorteio.u01(B.sorteio.hash3(i, j, 7 + q)), v = B.sorteio.u01(B.sorteio.hash3(i, j, 31 + q));
          var x = r.x0 + (i + u) * r.passo, z = r.z0 + (j + v) * r.passo, w = 4 + 4 * u, hh = (3.5 + 6 * v) * (1 - d / bd * 0.7), m = nf * 16;
          a[m] = w; a[m + 1] = 0; a[m + 2] = 0; a[m + 3] = 0; a[m + 4] = 0; a[m + 5] = hh; a[m + 6] = 0; a[m + 7] = 0;
          a[m + 8] = 0; a[m + 9] = 0; a[m + 10] = w; a[m + 11] = 0; a[m + 12] = x; a[m + 13] = campo.altura(x, z) - 0.2; a[m + 14] = z; a[m + 15] = 1; nf++;
        }
      }
    }
    chamas.count = nf; chamas.instanceMatrix.addUpdateRange(0, nf * 16); chamas.instanceMatrix.needsUpdate = true; F.flamas = nf; F.bytesQuadro += nf * 64;
    // fumaça: uma coluna por trecho da frente, no máximo MAX_FUMACA
    var total = 0, am = fumacas.instanceMatrix.array, nsm = 0, hs = hora.length;
    for (k = 0; k < hs; k++) { var dd = fase - hora[k]; if (dd >= 0 && dd < 0.06 && dd < banda(r, k)) total++; }
    var salto = Math.max(1, Math.ceil(total / MAX_FUMACA));
    for (k = 0, i = 0; k < hs && nsm < MAX_FUMACA; k++) {
      var d2 = fase - hora[k];
      if (!(d2 >= 0 && d2 < 0.06 && d2 < banda(r, k))) continue;
      if (i++ % salto !== 0) continue;
      var cx = r.x0 + ((k % n) + 0.5) * r.passo, cz = r.z0 + (((k / n) | 0) + 0.5) * r.passo, mm = nsm * 16, alt = 90 + 90 * B.sorteio.u01(B.sorteio.hash3(k, 5, 3));
      am[mm] = 55; am[mm + 1] = 0; am[mm + 2] = 0; am[mm + 3] = 0; am[mm + 4] = 0; am[mm + 5] = alt; am[mm + 6] = 0; am[mm + 7] = 0;
      am[mm + 8] = 0; am[mm + 9] = 0; am[mm + 10] = 55; am[mm + 11] = 0; am[mm + 12] = cx; am[mm + 13] = campo.altura(cx, cz); am[mm + 14] = cz; am[mm + 15] = 1; nsm++;
    }
    fumacas.count = nsm; fumacas.instanceMatrix.addUpdateRange(0, nsm * 16); fumacas.instanceMatrix.needsUpdate = true; F.fumacas = nsm; F.bytesQuadro += nsm * 64;
  };

  F.defineModo = function (modo, fase) {
    F.modo = modo; F.fase = modo === 'antes' ? -1 : modo === 'hoje' ? 2 : fase;
    M.U.fase.value = F.fase; ultimaFase = -9;
  };
  return F;
}
