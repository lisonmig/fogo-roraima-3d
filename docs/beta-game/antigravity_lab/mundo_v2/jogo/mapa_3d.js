/* jogo/mapa_3d.js — Mapa Tático 3D Fictício de Roraima (isométrico rotacionável por mouse).
   Renderiza o relevo real do terreno (campo.chao), rios, manchas florestais/lavrado,
   setor ativo de 2 km², posição do jogador, parceiro co-op, objetivos, inimigos e fauna.
   Também atualiza o mini-radar circular da HUD. */

export function criaMapa3D(ctx) {
  ctx = ctx || {};
  var campo = ctx.campo;
  var rotYaw = 0.65;
  var rotPitch = 0.68;
  var zoom = 1.0;
  var marcador = null; // { x, z }

  var gradeN = 28;
  var passo = 1600 / gradeN; // cobre -800..800 m (área de 2 km² + margem)
  var malha = [];

  function geraMalha() {
    malha.length = 0;
    for (var j = 0; j <= gradeN; j++) {
      var linha = [];
      for (var i = 0; i <= gradeN; i++) {
        var x = -800 + i * passo;
        var z = -800 + j * passo;
        var y = campo ? (campo.chao ? campo.chao(x, z) : campo.altura(x, z)) : 0;
        var cl = campo && campo.classe ? campo.classe(x, z) : 1;
        var aq = campo && campo.agua ? campo.agua(x, z) : 0;
        linha.push({ x: x, y: y, z: z, cl: cl, aq: aq });
      }
      malha.push(linha);
    }
  }
  geraMalha();

  function projeta(x, y, z, w, h) {
    var cy = Math.cos(rotYaw), sy = Math.sin(rotYaw);
    var rx = x * cy - z * sy;
    var rz = x * sy + z * cy;
    var cp = Math.cos(rotPitch), sp = Math.sin(rotPitch);
    var py = y * 1.8 * cp - rz * sp;
    var esc = Math.min(w, h) * 0.00046 * zoom;
    return {
      sx: w * 0.5 + rx * esc,
      sy: h * 0.54 - py * esc
    };
  }

  function ligaInteracao(canvas, aoAtualizarMarcador) {
    if (!canvas) return;
    var arrastando = false, ox = 0, oy = 0, moveu = false;
    canvas.addEventListener('mousedown', function (e) {
      arrastando = true; moveu = false; ox = e.clientX; oy = e.clientY;
      canvas.style.cursor = 'grabbing';
    });
    window.addEventListener('mouseup', function (e) {
      if (!arrastando) return;
      arrastando = false;
      canvas.style.cursor = 'grab';
      if (!moveu && e.target === canvas) {
        // Clique simples define marcador tático aproximado no mundo
        var r = canvas.getBoundingClientRect();
        var nx = ((e.clientX - r.left) / r.width - 0.5) * 1400 / zoom;
        var ny = ((e.clientY - r.top) / r.height - 0.54) * 1400 / (zoom * Math.max(0.25, Math.sin(rotPitch)));
        var cy = Math.cos(-rotYaw), sy = Math.sin(-rotYaw);
        marcador = {
          x: Math.max(-700, Math.min(700, nx * cy - ny * sy)),
          z: Math.max(-700, Math.min(700, nx * sy + ny * cy))
        };
        if (aoAtualizarMarcador) aoAtualizarMarcador(marcador);
      }
    });
    window.addEventListener('mousemove', function (e) {
      if (!arrastando) return;
      var dx = e.clientX - ox, dy = e.clientY - oy;
      if (Math.hypot(dx, dy) > 3) moveu = true;
      ox = e.clientX; oy = e.clientY;
      rotYaw += dx * 0.009;
      rotPitch = Math.max(0.25, Math.min(1.35, rotPitch + dy * 0.007));
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      zoom = Math.max(0.6, Math.min(2.6, zoom * Math.exp(-e.deltaY * 0.0012)));
    }, { passive: false });
  }

  function desenhaMapa3D(canvas, dados) {
    if (!canvas) return;
    var w = canvas.width, h = canvas.height;
    var g = canvas.getContext('2d');
    g.clearRect(0, 0, w, h);

    // Fundo tático
    var bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#09120e');
    bg.addColorStop(1, '#122019');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    var yMedio = malha[Math.floor(gradeN / 2)][Math.floor(gradeN / 2)].y;

    // 1. Superfície 3D por polígonos de grade
    for (var j = 0; j < gradeN; j++) {
      for (var i = 0; i < gradeN; i++) {
        var p00 = malha[j][i], p10 = malha[j][i + 1], p11 = malha[j + 1][i + 1], p01 = malha[j + 1][i];
        var s00 = projeta(p00.x, p00.y - yMedio, p00.z, w, h);
        var s10 = projeta(p10.x, p10.y - yMedio, p10.z, w, h);
        var s11 = projeta(p11.x, p11.y - yMedio, p11.z, w, h);
        var s01 = projeta(p01.x, p01.y - yMedio, p01.z, w, h);

        g.beginPath();
        g.moveTo(s00.sx, s00.sy);
        g.lineTo(s10.sx, s10.sy);
        g.lineTo(s11.sx, s11.sy);
        g.lineTo(s01.sx, s01.sy);
        g.closePath();

        if (p00.aq > 0.25) g.fillStyle = 'rgba(42, 134, 178, 0.72)';
        else if (p00.cl === 0) g.fillStyle = 'rgba(34, 96, 52, 0.72)';
        else if (p00.cl === 2) g.fillStyle = 'rgba(56, 118, 86, 0.72)';
        else g.fillStyle = 'rgba(132, 118, 66, 0.62)';
        g.fill();
        g.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        g.lineWidth = 0.7;
        g.stroke();
      }
    }

    // 2. Borda do setor de 2 km² (-707..707)
    var b = 707;
    var corners = [
      projeta(-b, 0, -b, w, h), projeta(b, 0, -b, w, h),
      projeta(b, 0, b, w, h), projeta(-b, 0, b, w, h)
    ];
    g.beginPath();
    corners.forEach(function (c, idx) { if (idx === 0) g.moveTo(c.sx, c.sy); else g.lineTo(c.sx, c.sy); });
    g.closePath();
    g.strokeStyle = 'rgba(240, 185, 91, 0.75)';
    g.lineWidth = 1.6;
    g.stroke();

    function ponto(x, z, cor, raio, rotulo) {
      var yy = (campo ? (campo.chao ? campo.chao(x, z) : campo.altura(x, z)) : 0) - yMedio;
      var s = projeta(x, yy + 6, z, w, h);
      g.beginPath();
      g.arc(s.sx, s.sy, raio, 0, Math.PI * 2);
      g.fillStyle = cor;
      g.fill();
      g.strokeStyle = '#08100c';
      g.lineWidth = 1.2;
      g.stroke();
      if (rotulo) {
        g.fillStyle = '#fff';
        g.font = '600 11px system-ui';
        g.fillText(rotulo, s.sx + raio + 4, s.sy + 3);
      }
    }

    // 3. Pontos táticos
    if (dados.inimigos) dados.inimigos.forEach(function (e) { if (e.estado !== 'derrotado') ponto(e.x, e.z, '#ff5449', 4); });
    if (dados.resgates) dados.resgates.forEach(function (r) { if (!r.resgatado) ponto(r.x, r.z, '#ffd447', 5.5, 'Resgate'); });
    if (dados.animais) dados.animais.slice(0, 18).forEach(function (a) { if (a.ativo) ponto(a.x, a.z, '#d67cff', 3); });
    if (dados.coop && dados.coop.ativo && dados.coop.parceiro.conectado) {
      ponto(dados.coop.parceiro.x, dados.coop.parceiro.z, '#55c2ff', 5.5, dados.coop.parceiro.nome);
    }
    if (marcador) ponto(marcador.x, marcador.z, '#ffaa2b', 6, 'Marcador');
    if (dados.jogador) ponto(dados.jogador.x, dados.jogador.z, '#59e88a', 6.5, 'Você');
  }

  function desenhaMiniMapa(canvas, dados) {
    if (!canvas || !dados.jogador) return;
    var w = canvas.width, h = canvas.height, cx = w * 0.5, cy = h * 0.5;
    var g = canvas.getContext('2d');
    g.clearRect(0, 0, w, h);

    g.save();
    g.beginPath();
    g.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#0d1913';
    g.fillRect(0, 0, w, h);

    var j = dados.jogador;
    var esc = 0.24; // 1 m = 0.24 px (~280 m de raio no radar)
    var sy = Math.sin(j.yaw), cyy = Math.cos(j.yaw);

    function rel(x, z) {
      var dx = x - j.x, dz = z - j.z;
      var rx = dx * cyy - dz * sy;
      var rz = dx * sy + dz * cyy;
      return [cx + rx * esc, cy + rz * esc];
    }

    // Grades suaves
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.arc(cx, cy, 32, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, cy, 56, 0, Math.PI * 2); g.stroke();

    if (dados.inimigos) dados.inimigos.forEach(function (e) {
      if (e.estado === 'derrotado') return;
      var p = rel(e.x, e.z);
      g.fillStyle = '#ff5449'; g.fillRect(p[0] - 2.5, p[1] - 2.5, 5, 5);
    });
    if (dados.resgates) dados.resgates.forEach(function (r) {
      if (r.resgatado) return;
      var p = rel(r.x, r.z);
      g.fillStyle = '#ffd447'; g.beginPath(); g.arc(p[0], p[1], 3.5, 0, Math.PI * 2); g.fill();
    });
    if (marcador) {
      var pm = rel(marcador.x, marcador.z);
      g.fillStyle = '#ffaa2b'; g.beginPath(); g.arc(pm[0], pm[1], 3.5, 0, Math.PI * 2); g.fill();
    }
    g.restore();

    // Seta central do jogador
    g.fillStyle = '#59e88a';
    g.beginPath();
    g.moveTo(cx, cy - 6);
    g.lineTo(cx + 5, cy + 5);
    g.lineTo(cx, cy + 2);
    g.lineTo(cx - 5, cy + 5);
    g.closePath();
    g.fill();
  }

  return {
    geraMalha: geraMalha,
    ligaInteracao: ligaInteracao,
    desenhaMapa3D: desenhaMapa3D,
    desenhaMiniMapa: desenhaMiniMapa,
    marcador: function () { return marcador; },
    defineMarcador: function (m) { marcador = m; }
  };
}
