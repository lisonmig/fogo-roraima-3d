/* medidor.js — medidor no topo, qualidade automática e resultado do percurso (?medir=1).
   fps médio e "1% pior" saem de uma janela de ~600 quadros (tempo entre quadros, não CPU).
   CPU por quadro = do início do quadro até depois do render (o que o JavaScript gastou;
   a GPU trabalha depois e não aparece aqui). Sem alocação por quadro. */

var JANELA = 600, FASES = ['alto', 'medio', 'chao'];
var FPS_ALVO = 50, FPS_BOM = 58, ESCALA_MIN = 0.7, ESCALA_PASSO = 0.1;

function pct(v, n, p, tmp) {
  tmp.set(v.subarray(0, n)); var s = tmp.subarray(0, n); s.sort(); return s[Math.min(n - 1, Math.floor(n * p))];
}

export function criaMedidor(els, cfg) {
  var dt = new Float32Array(JANELA), cpu = new Float32Array(JANELA), js = new Float32Array(JANELA), tmp = new Float32Array(JANELA), n = 0, ip = 0;
  var M = {
    fps: 0, fps1: 0, cpuMs: 0, jsMs: 0, nivel: cfg.nivel, escala: cfg.escala, auto: cfg.auto, mudancas: 0,
    draws: 0, tris: 0, blocos: 0, pendentes: 0, instancias: 0, fase: 'alto', ultimoAviso: '', historico: []
  };
  var fases = {}, tTexto = 0, tCtl = 0, lento = 0, bom = 0, dwell = 0, t0 = performance.now(), aguarda = 3000;
  FASES.forEach(function (f) { fases[f] = { dt: new Float32Array(6000), n: 0, cpu: 0, tris: 0, draws: 0, maxTris: 0, maxDraws: 0, blocos: 0 }; });

  M.quadro = function (dtMs, cpuMs, jsMs) {
    dt[ip] = dtMs; cpu[ip] = cpuMs; js[ip] = jsMs; ip = (ip + 1) % JANELA; if (n < JANELA) n++;
    var f = fases[M.fase];
    if (f && f.n < 6000 && cfg.medindo()) {
      f.dt[f.n++] = dtMs; f.cpu += cpuMs; f.tris += M.tris; f.draws += M.draws; f.blocos += M.blocos;
      if (M.tris > f.maxTris) f.maxTris = M.tris; if (M.draws > f.maxDraws) f.maxDraws = M.draws;
    }
  };

  function recalcula() {
    if (n < 5) return;
    var s = 0, c = 0, j = 0;
    for (var i = 0; i < n; i++) { s += dt[i]; c += cpu[i]; j += js[i]; }
    M.jsMs = j / n;
    M.fps = 1000 * n / s; M.cpuMs = c / n; M.fps1 = 1000 / pct(dt, n, 0.99, tmp);
  }

  /* qualidade automática INTELIGENTE: cada ajuste é conferido 4 s depois; se o fps não melhorou >= 8% o ajuste é
     DESFEITO e a causa fica marcada ("não é pixel" / "não é geometria"). Resolução nunca abaixo de 70%. */
  var acao = null, naoPixel = false, naoGeo = false, subirApos = 0, avisouFim = false;
  function fpsUltimos(seg) { // média dos últimos `seg` s (tempo real)
    var s = 0, k = 0, i = 1;
    while (i <= n && s < seg * 1000) { s += dt[(ip - i + JANELA) % JANELA]; k++; i++; }
    return s ? 1000 * k / s : 0;
  }
  function registra(agora, txt) { M.historico.push(((agora - t0) / 1000).toFixed(0) + 's ' + txt); }
  function aplica(agora) { dwell = agora; M.mudancas++; cfg.aoMudar(M.nivel, M.escala); }
  function controla(agora) {
    if (!M.auto || agora - t0 < aguarda) return;
    if (acao) {
      if (agora - acao.t < 4000) return;
      var depois = fpsUltimos(3.5), ganho = acao.fps ? (depois - acao.fps) / acao.fps : 0;
      if (ganho < 0.08) {
        M.escala = acao.antes.escala; M.nivel = acao.antes.nivel;
        if (acao.tipo === 'res') naoPixel = true; else naoGeo = true;
        registra(agora, 'DESFEITO ' + acao.tipo + ': ganho ' + (ganho * 100).toFixed(0) + '% < 8% (' + (acao.tipo === 'res' ? 'não é pixel' : 'não é geometria') + ') -> N' + M.nivel + ' ' + Math.round(M.escala * 100) + '%');
        aplica(agora);
      } else registra(agora, 'mantido ' + acao.tipo + ': +' + (ganho * 100).toFixed(0) + '% (' + acao.fps.toFixed(0) + ' -> ' + depois.toFixed(0) + ' fps)');
      acao = null; dwell = agora; lento = 0; bom = 0; return;
    }
    if (agora - dwell < 3000) return;
    var fpsRec = fpsUltimos(1.5);
    if (fpsRec < FPS_ALVO) { lento++; bom = 0; } else if (fpsRec > FPS_BOM) { bom++; lento = 0; } else { lento = 0; bom = 0; }
    if (lento >= 2) {
      lento = 0;
      var antes = { escala: M.escala, nivel: M.nivel };
      if (!naoPixel && M.escala > ESCALA_MIN + 1e-6) {
        M.escala = Math.max(ESCALA_MIN, +(M.escala - ESCALA_PASSO).toFixed(2));
        acao = { tipo: 'res', antes: antes, fps: fpsRec, t: agora }; registra(agora, 'res ' + Math.round(antes.escala * 100) + '% -> ' + Math.round(M.escala * 100) + '% (fps ' + fpsRec.toFixed(0) + ' < ' + FPS_ALVO + ')');
        aplica(agora);
      } else if (!naoGeo && M.nivel > 1) {
        M.nivel--; M.escala = Math.max(M.escala, 0.75);
        acao = { tipo: 'nivel', antes: antes, fps: fpsRec, t: agora }; registra(agora, 'N' + antes.nivel + ' -> N' + M.nivel + ' (fps ' + fpsRec.toFixed(0) + ' < ' + FPS_ALVO + ')');
        aplica(agora);
      } else if (!avisouFim) { avisouFim = true; registra(agora, 'nada mais a baixar sem efeito (pixel e geometria já testados): o limite é outro (CPU/GPU/clock)'); }
    } else if (bom >= 8 && agora > subirApos) {
      var subiu = false;
      if (M.escala < 1 - 1e-6 && !naoPixel) { M.escala = Math.min(1, +(M.escala + 0.05).toFixed(2)); subiu = true; }
      else if (M.nivel < 3 && bom >= 14) { M.nivel++; subiu = true; }
      if (subiu) { bom = 0; subirApos = agora + 20000; registra(agora, 'sobe -> N' + M.nivel + ' ' + Math.round(M.escala * 100) + '% (fps ' + fpsRec.toFixed(0) + ' > ' + FPS_BOM + ')'); aplica(agora); }
    }
  }

  M.texto = function () {
    return 'fps ' + M.fps.toFixed(0) + ' (1% pior ' + M.fps1.toFixed(0) + ') · CPU ' + M.cpuMs.toFixed(1) + ' ms · N' + M.nivel + ' · res ' + Math.round(M.escala * 100) + '%' + (M.auto ? '' : ' fixo') +
      ' · desenhos ' + M.draws + ' · triângulos ' + (M.tris / 1000).toFixed(1) + ' mil · blocos ' + M.blocos + ' (fila ' + M.pendentes + ') · plantas ' + M.instancias;
  };

  M.atualiza = function (agora) {
    if (agora - tTexto > 400) { tTexto = agora; recalcula(); els.texto.textContent = M.texto(); }
    if (agora - tCtl > 1000) { tCtl = agora; controla(agora); }
  };

  M.copiavel = function (extra) {
    recalcula();
    return ['MEDIÇÃO mundo/ ' + new Date().toISOString(), extra, M.texto(), 'histórico de qualidade: ' + (M.historico.join(' | ') || '(sem mudanças)')].join('\n');
  };

  M.zeraFases = function () { FASES.forEach(function (k) { var f = fases[k]; f.n = 0; f.cpu = f.tris = f.draws = f.maxTris = f.maxDraws = f.blocos = 0; }); };

  /* relatório do percurso: veredito primeiro, depois fps por trecho (texto curto: cabe em 800x1205) */
  M.relatorio = function (gpu) {
    var nomes = { alto: 'ALTO', medio: 'MÉDIO', chao: 'CHÃO' }, linhas = [], minFps = Infinity, maxT = 0, maxD = 0, i, soft = /swiftshader|software|llvmpipe/i.test(gpu || '');
    FASES.forEach(function (k) {
      var f = fases[k];
      if (f.n < 5) { linhas.push(nomes[k] + ': sem amostras'); return; }
      var s = 0; for (i = 0; i < f.n; i++) s += f.dt[i];
      var p99 = pct(f.dt, f.n, 0.99, tmp.length >= f.n ? tmp : new Float32Array(f.n)), fps = 1000 * f.n / s;
      if (fps < minFps) minFps = fps; if (f.maxTris > maxT) maxT = f.maxTris; if (f.maxDraws > maxD) maxD = f.maxDraws;
      linhas.push(nomes[k] + ': ' + fps.toFixed(0) + ' fps · pior 1%: ' + (1000 / p99).toFixed(0) + ' · CPU ' + (f.cpu / f.n).toFixed(1) + ' ms');
    });
    var ok = minFps >= 50, veredito = soft ? 'SEM VALOR: GPU por software (não é o tablet)' : ok ? 'APROVADO (≥ 50 fps em todos os trechos)' : 'NÃO APROVADO (< 50 fps em algum trecho)';
    linhas.push('nível final N' + M.nivel + ' · resolução ' + Math.round(M.escala * 100) + '% · mudanças de qualidade: ' + M.mudancas);
    linhas.push('desenhos (máx) ' + maxD + ' · triângulos (máx) ' + (maxT / 1000).toFixed(0) + ' mil');
    return { ok: ok && !soft, veredito: veredito, texto: linhas.join('\n') };
  };
  M.fasesDados = function () { return fases; };
  return M;
}
