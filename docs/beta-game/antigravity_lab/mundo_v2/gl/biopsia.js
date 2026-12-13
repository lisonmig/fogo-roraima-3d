/* gl/biopsia.js — #14 Biópsia da Floresta (Corte 3D 25x25 m do Solo à Copa).
   Custo zero quando desligado; zero draw calls extras na cena principal.
   Separa explicitamente MEDIDO (DEM, classe, cicatriz INPE, dossel CHM) x ESTIMADO por literatura
   (raízes, lençol freático, serapilheira combustível em t/ha, estratos). */

var PERFIL_BIOMA = {
  0: {
    nome: 'Mata Amazônica Densa',
    lencolM: 4.5,
    raizProfM: 3.8,
    serapilhaTha: 14.8,
    serapilhaEspCm: 8,
    soloCor: '#5a3a22',
    subsoloCor: '#7a4b2a',
    raizesDesc: 'Raízes tabulares/superficiais densas (0–1,2 m) + pivotantes médias (até 3,8 m)',
    estratos: ['Emergente (28–36 m)', 'Dossel fechado (16–26 m)', 'Sub-bosque sombreado (2–10 m)']
  },
  1: {
    nome: 'Lavrado (Savana de Roraima)',
    lencolM: 9.5,
    raizProfM: 6.2,
    serapilhaTha: 4.1,
    serapilhaEspCm: 2.5,
    soloCor: '#9e7b47',
    subsoloCor: '#b8763e',
    raizesDesc: 'Sistema radicular profundo de caimbé/murici (até 6 m) + fasciculadas de gramíneas',
    estratos: ['Arbustivo/Caimbé esparsos (3–7 m)', 'Estrato herbáceo/capim (0,3–1,2 m)']
  },
  2: {
    nome: 'Vereda de Buriti',
    lencolM: 0.7,
    raizProfM: 2.1,
    serapilhaTha: 11.2,
    serapilhaEspCm: 6.5,
    soloCor: '#3a3428',
    subsoloCor: '#2a363c',
    raizesDesc: 'Raízes rasas adaptadas a solo hidromórfico saturado (lençol aflorante)',
    estratos: ['Palmeiras Mauritia flexuosa (12–20 m)', 'Herbáceo úmido / ciperáceas (0,5–2 m)']
  },
  3: {
    nome: 'Espelho d\'Água / Rio',
    lencolM: 0.0,
    raizProfM: 0.5,
    serapilhaTha: 0.0,
    serapilhaEspCm: 0,
    soloCor: '#254247',
    subsoloCor: '#1a2d33',
    raizesDesc: 'Sedimento aluvial submerso sem serapilheira seca',
    estratos: ['Lâmina d\'água superficial']
  }
};

export function criaBiopsia(opts) {
  var campo = opts.campo;
  var modalEl = opts.modalEl;
  var canvas = opts.canvasEl;
  var infoEl = opts.infoEl;
  var btnAtivar = opts.btnEl;
  var ctx2d = canvas ? canvas.getContext('2d') : null;

  var modoSeleciona = false;
  var aberto = false;
  var ang = 0.65;
  var tilt = 0.42;
  var amostraAtual = null;

  function calculaAmostra(x, z, modoRever) {
    var cl = campo.classe(x, z);
    if (cl > 3) cl = 1;
    var perf = PERFIL_BIOMA[cl] || PERFIL_BIOMA[1];
    var altChao = campo.base + (campo.chao || campo.altura)(x, z);
    var dosselMed = campo.dossel ? campo.dossel(x, z) : null;
    var temCicatriz = campo.queimada(x, z) > 0.5;
    var queimadoAgora = temCicatriz && modoRever !== 'antes';

    var altCopa = dosselMed != null && dosselMed > 0.5
      ? dosselMed
      : (cl === 0 ? 24 : cl === 2 ? 15 : cl === 1 ? 5.5 : 0);

    var serapTha = queimadoAgora ? +(perf.serapilhaTha * 0.12).toFixed(1) : perf.serapilhaTha;
    var serapCm = queimadoAgora ? +(perf.serapilhaEspCm * 0.25).toFixed(1) : perf.serapilhaEspCm;

    return {
      x: x, z: z, cl: cl, perf: perf,
      altChao: altChao,
      dosselMedido: dosselMed,
      altCopa: altCopa,
      temCicatriz: temCicatriz,
      queimadoAgora: queimadoAgora,
      serapTha: serapTha,
      serapCm: serapCm
    };
  }

  function projeta(px, py, pz, cx, cy, escala) {
    var ca = Math.cos(ang), sa = Math.sin(ang);
    var rx = px * ca - pz * sa;
    var rz = px * sa + pz * ca;
    var sx = cx + rx * escala;
    var sy = cy - py * escala + rz * escala * tilt;
    return [sx, sy];
  }

  function desenhaBloco() {
    if (!aberto || !ctx2d || !amostraAtual) return;
    var W = canvas.width, H = canvas.height;
    ctx2d.clearRect(0, 0, W, H);

    var gBg = ctx2d.createLinearGradient(0, 0, 0, H);
    gBg.addColorStop(0, '#101816');
    gBg.addColorStop(1, '#090c0b');
    ctx2d.fillStyle = gBg;
    ctx2d.fillRect(0, 0, W, H);

    var cx = W * 0.5, cy = H * 0.62;
    var esc = 6.2; // 25x25 m -> meia largura 12.5 m
    var h = 12.5;
    var prof = 10.0;
    var a = amostraAtual;
    var p = a.perf;

    function poly(pts, fill, stroke) {
      ctx2d.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var q = projeta(pts[i][0], pts[i][1], pts[i][2], cx, cy, esc);
        if (i === 0) ctx2d.moveTo(q[0], q[1]); else ctx2d.lineTo(q[0], q[1]);
      }
      ctx2d.closePath();
      if (fill) { ctx2d.fillStyle = fill; ctx2d.fill(); }
      if (stroke) { ctx2d.strokeStyle = stroke; ctx2d.lineWidth = 1; ctx2d.stroke(); }
    }

    // Bloco do subsolo (25x25x10 m)
    var corSub = p.subsoloCor;
    var corLencol = '#1d5e87';
    var yLencol = -Math.min(prof - 0.6, p.lencolM);

    // Lado traseiro/esquerdo/direito por ordem de profundidade simples
    var ca = Math.cos(ang), sa = Math.sin(ang);
    var faces = [
      { n: [0, 0, 1], pts: [[-h, -prof, h], [h, -prof, h], [h, 0, h], [-h, 0, h]], cor: corSub },
      { n: [0, 0, -1], pts: [[h, -prof, -h], [-h, -prof, -h], [-h, 0, -h], [h, 0, -h]], cor: corSub },
      { n: [1, 0, 0], pts: [[h, -prof, h], [h, -prof, -h], [h, 0, -h], [h, 0, h]], cor: p.soloCor },
      { n: [-1, 0, 0], pts: [[-h, -prof, -h], [-h, -prof, h], [-h, 0, h], [-h, 0, -h]], cor: p.soloCor }
    ];
    faces.sort(function (u, v) {
      var zu = u.n[0] * sa + u.n[2] * ca;
      var zv = v.n[0] * sa + v.n[2] * ca;
      return zu - zv;
    });
    faces.forEach(function (fc) {
      poly(fc.pts, fc.cor, 'rgba(255,255,255,0.14)');
      // Faixa do lençol freático (ESTIMADO) nas faces frontais
      if (yLencol > -prof) {
        var ptsW = [
          [fc.pts[0][0], -prof, fc.pts[0][2]],
          [fc.pts[1][0], -prof, fc.pts[1][2]],
          [fc.pts[1][0], yLencol, fc.pts[1][2]],
          [fc.pts[0][0], yLencol, fc.pts[0][2]]
        ];
        poly(ptsW, 'rgba(28, 118, 174, 0.55)', 'rgba(110, 200, 255, 0.5)');
      }
      // Camada de serapilheira/cinza no topo do corte (0..-0.4 m)
      var corSerap = a.queimadoAgora ? '#1f1d1c' : (a.cl === 0 ? '#3e2715' : (a.cl === 2 ? '#2f291c' : '#7a6338'));
      var ptsS = [
        [fc.pts[3][0], -0.45, fc.pts[3][2]],
        [fc.pts[2][0], -0.45, fc.pts[2][2]],
        [fc.pts[2][0], 0.0, fc.pts[2][2]],
        [fc.pts[3][0], 0.0, fc.pts[3][2]]
      ];
      poly(ptsS, corSerap, null);
    });

    // Topo do solo (25x25 m)
    var corTopo = a.queimadoAgora ? '#2a2624' : (a.cl === 3 ? '#1e505e' : (a.cl === 0 ? '#364222' : (a.cl === 2 ? '#3e542a' : '#857344')));
    poly([[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]], corTopo, 'rgba(255,220,140,0.45)');

    // Raízes esquemáticas (ESTIMADO)
    if (a.cl !== 3) {
      ctx2d.strokeStyle = a.queimadoAgora ? 'rgba(160,120,85,0.65)' : 'rgba(218,172,110,0.75)';
      ctx2d.lineWidth = 1.6;
      for (var r = 0; r < 9; r++) {
        var angR = r * 0.72;
        var rx = Math.cos(angR) * (1.5 + (r % 3) * 2.2);
        var rz = Math.sin(angR) * (1.5 + ((r + 1) % 3) * 2.2);
        var profR = -Math.min(prof - 0.5, p.raizProfM * (0.55 + 0.45 * ((r % 4) / 3)));
        var q0 = projeta(0, 0, 0, cx, cy, esc);
        var q1 = projeta(rx, profR, rz, cx, cy, esc);
        ctx2d.beginPath();
        ctx2d.moveTo(q0[0], q0[1]);
        ctx2d.quadraticCurveTo((q0[0] + q1[0]) * 0.5, q0[1] + 10, q1[0], q1[1]);
        ctx2d.stroke();
      }
    }

    // Vegetação acima do solo (tronco + copa proporcional à altura MEDIDA/ESTIMADA)
    if (a.altCopa > 1.0 && a.cl !== 3) {
      var hCopaVis = Math.min(28, a.altCopa) * 0.85;
      var pBase = projeta(0, 0, 0, cx, cy, esc);
      var pTopo = projeta(0, hCopaVis, 0, cx, cy, esc);
      ctx2d.strokeStyle = a.queimadoAgora ? '#241f1c' : '#5e432d';
      ctx2d.lineWidth = a.cl === 0 ? 5 : 3;
      ctx2d.beginPath(); ctx2d.moveTo(pBase[0], pBase[1]); ctx2d.lineTo(pTopo[0], pTopo[1]); ctx2d.stroke();

      var rCopa = a.cl === 0 ? 32 : (a.cl === 2 ? 20 : 18);
      ctx2d.fillStyle = a.queimadoAgora ? 'rgba(130, 88, 52, 0.55)' : (a.cl === 0 ? 'rgba(42, 118, 56, 0.78)' : 'rgba(84, 134, 58, 0.78)');
      ctx2d.beginPath(); ctx2d.ellipse(pTopo[0], pTopo[1], rCopa, rCopa * 0.62, 0, 0, 6.2832); ctx2d.fill();
      ctx2d.strokeStyle = 'rgba(255,255,255,0.22)'; ctx2d.lineWidth = 1; ctx2d.stroke();
    }

    // Rótulos no canvas
    ctx2d.fillStyle = '#e5efe8';
    ctx2d.font = '600 11px ui-monospace, Consolas, monospace';
    ctx2d.fillText('25×25 m · arraste para girar', 10, 18);
    ctx2d.fillStyle = '#8ad3ff';
    ctx2d.fillText('Lençol freático ~' + p.lencolM.toFixed(1) + ' m (ESTIMADO)', 10, H - 10);
  }

  // Arrasto horizontal no canvas da biópsia
  if (canvas) {
    var arrastando = false, ultX = 0;
    canvas.addEventListener('pointerdown', function (e) { arrastando = true; ultX = e.clientX; });
    window.addEventListener('pointermove', function (e) {
      if (!arrastando || !aberto) return;
      ang += (e.clientX - ultX) * 0.015;
      ultX = e.clientX;
      desenhaBloco();
    });
    window.addEventListener('pointerup', function () { arrastando = false; });
  }

  function abreEm(x, z, modoRever) {
    amostraAtual = calculaAmostra(x, z, modoRever);
    aberto = true;
    modoSeleciona = false;
    if (btnAtivar) btnAtivar.classList.remove('ligado');
    if (modalEl) modalEl.classList.add('on');
    desenhaBloco();
    if (infoEl) {
      var a = amostraAtual;
      infoEl.innerHTML =
        '<div><b>MEDIDO:</b> ' + a.perf.nome + ' · ponto (' + Math.round(a.x) + ' m, ' + Math.round(a.z) + ' m) · solo ' + Math.round(a.altChao) + ' m (DEM) · ' +
        (a.dosselMedido != null ? ('dossel ' + a.dosselMedido.toFixed(1) + ' m (Meta/WRI CHM)') : ('dossel ~' + a.altCopa.toFixed(1) + ' m (estimado pela classe)')) +
        ' · cicatriz INPE: ' + (a.temCicatriz ? 'SIM' : 'NÃO') + '</div>' +
        '<div style="margin-top:4px"><b>ESTIMADO (literatura):</b> serapilheira combustível ~' + a.serapTha + ' t/ha (~' + a.serapCm + ' cm)' +
        (a.queimadoAgora ? ' (consumida pelo fogo; carvão residual)' : '') +
        ' · lençol freático ~' + a.perf.lencolM.toFixed(1) + ' m · ' + a.perf.raizesDesc +
        '<br>Estratos: ' + a.perf.estratos.join(' · ') + '</div>';
    }
  }

  return {
    modoSelecao: function () { return modoSeleciona; },
    aberto: function () { return aberto; },
    alternaSelecao: function () {
      modoSeleciona = !modoSeleciona;
      if (btnAtivar) btnAtivar.classList.toggle('ligado', modoSeleciona);
      return modoSeleciona;
    },
    abreEm: abreEm,
    fecha: function () {
      aberto = false;
      modoSeleciona = false;
      if (btnAtivar) btnAtivar.classList.remove('ligado');
      if (modalEl) modalEl.classList.remove('on');
    },
    amostraAtual: function () { return amostraAtual; }
  };
}
