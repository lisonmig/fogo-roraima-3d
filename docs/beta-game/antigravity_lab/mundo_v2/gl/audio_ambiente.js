/* gl/audio_ambiente.js — Áudio espacial 3D procedural 100% Web Audio API (zero downloads externos, 0 custo GPU).
   - PannerNode 3D para direção de rio/água e frente de fogo + listener alinhado à pose/yaw da câmera
   - Filtro acústico de ambiente (lavrado aberto × sussurro de copas na mata × eco curto sob pontes × abafado na água)
   - Passos procedurais ao andar a pé (folha seca, areia/lavrado, raso d'água, cinza/carvão)
   - Relógio Biológico de Roraima (alvorada, cigarras, virada crepuscular, sapos/grilos noturnos) com silenciamento na cicatriz
   - AnalyserNode conectado ao bus mestre para o Espectrograma Bioacústico Vivo */

function criaBufferRuido(ctx, seg, rosa) {
  var len = Math.floor(ctx.sampleRate * seg);
  var buf = ctx.createBuffer(1, len, ctx.sampleRate);
  var d = buf.getChannelData(0);
  var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (var i = 0; i < len; i++) {
    var w = Math.random() * 2 - 1;
    if (rosa) {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    } else {
      d[i] = w * 0.35;
    }
  }
  return buf;
}

function periodoPorHora(h) {
  if (h >= 5 && h < 8.5) return 'alvorada';
  if (h >= 8.5 && h < 17) return h >= 10 && h <= 16.5 ? 'cigarras' : 'dia';
  if (h >= 17 && h < 19.25) return 'virada';
  return 'noite';
}

export function criaAudioAmbiente() {
  var ctx = null;
  var master = null;
  var analyser = null;
  var fAmbiente = null;
  var gEco = null;
  var gVento = null, fVento = null;
  var gCopas = null;
  var gChuva = null;
  var gAgua = null, pAgua = null;
  var gFogo = null, pFogo = null;
  var bufBranco = null, bufRosa = null;
  var ativo = false;
  var proxAve = 0;
  var proxCigarra = 0;
  var proxSapo = 0;
  var proxEstalo = 0;
  var proxPasso = 0;
  var estadoInfo = { periodo: 'dia', biofonia: 1, queimado: false, chao: 'lavrado', ambiente: 'aberto' };

  function setPannerPos(panner, x, y, z, agora) {
    if (!panner) return;
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(x, agora, 0.08);
      panner.positionY.setTargetAtTime(y, agora, 0.08);
      panner.positionZ.setTargetAtTime(z, agora, 0.08);
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }
  }

  function garanteAudio() {
    if (ctx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.0001;

    fAmbiente = ctx.createBiquadFilter();
    fAmbiente.type = 'lowpass';
    fAmbiente.frequency.value = 14000;
    fAmbiente.Q.value = 0.6;

    // Eco curto opcional para pontes / concreto / estruturas
    var delayEco = ctx.createDelay(0.25);
    delayEco.delayTime.value = 0.055;
    gEco = ctx.createGain();
    gEco.gain.value = 0.0;

    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;

    master.connect(fAmbiente);
    fAmbiente.connect(analyser);
    fAmbiente.connect(delayEco);
    delayEco.connect(gEco);
    gEco.connect(analyser);
    analyser.connect(ctx.destination);

    bufRosa = criaBufferRuido(ctx, 3.0, true);
    bufBranco = criaBufferRuido(ctx, 2.0, false);

    // 1. Vento
    var sVento = ctx.createBufferSource();
    sVento.buffer = bufRosa; sVento.loop = true;
    fVento = ctx.createBiquadFilter();
    fVento.type = 'bandpass'; fVento.frequency.value = 280; fVento.Q.value = 0.85;
    gVento = ctx.createGain(); gVento.gain.value = 0;
    sVento.connect(fVento); fVento.connect(gVento); gVento.connect(master);
    sVento.start();

    // 1b. Sussurro de copas na mata
    var sCopas = ctx.createBufferSource();
    sCopas.buffer = bufRosa; sCopas.loop = true;
    var fCopas = ctx.createBiquadFilter();
    fCopas.type = 'bandpass'; fCopas.frequency.value = 920; fCopas.Q.value = 1.1;
    gCopas = ctx.createGain(); gCopas.gain.value = 0;
    sCopas.connect(fCopas); fCopas.connect(gCopas); gCopas.connect(master);
    sCopas.start();

    // 2. Chuva
    var sChuva = ctx.createBufferSource();
    sChuva.buffer = bufBranco; sChuva.loop = true;
    var fChuva = ctx.createBiquadFilter();
    fChuva.type = 'bandpass'; fChuva.frequency.value = 1650; fChuva.Q.value = 0.7;
    gChuva = ctx.createGain(); gChuva.gain.value = 0;
    sChuva.connect(fChuva); fChuva.connect(gChuva); gChuva.connect(master);
    sChuva.start();

    // 3. Rio / igarapé com PannerNode 3D
    var sAgua = ctx.createBufferSource();
    sAgua.buffer = bufRosa; sAgua.loop = true;
    var fAgua = ctx.createBiquadFilter();
    fAgua.type = 'bandpass'; fAgua.frequency.value = 460; fAgua.Q.value = 1.4;
    gAgua = ctx.createGain(); gAgua.gain.value = 0;
    pAgua = ctx.createPanner();
    pAgua.panningModel = 'equalpower';
    pAgua.distanceModel = 'inverse';
    pAgua.refDistance = 12;
    pAgua.maxDistance = 400;
    sAgua.connect(fAgua); fAgua.connect(gAgua); gAgua.connect(pAgua); pAgua.connect(master);
    sAgua.start();

    // 4. Combustão grave do fogo com PannerNode 3D
    var sFogo = ctx.createBufferSource();
    sFogo.buffer = bufRosa; sFogo.loop = true;
    var fFogo = ctx.createBiquadFilter();
    fFogo.type = 'lowpass'; fFogo.frequency.value = 145;
    gFogo = ctx.createGain(); gFogo.gain.value = 0;
    pFogo = ctx.createPanner();
    pFogo.panningModel = 'equalpower';
    pFogo.distanceModel = 'inverse';
    pFogo.refDistance = 16;
    pFogo.maxDistance = 500;
    sFogo.connect(fFogo); fFogo.connect(gFogo); gFogo.connect(pFogo); pFogo.connect(master);
    sFogo.start();

    return true;
  }

  function tocaAve(agora, ganho) {
    if (!ctx || !master) return;
    var f0 = 1750 + Math.random() * 1550;
    var f1 = f0 * (0.72 + Math.random() * 0.58);
    var dur = 0.09 + Math.random() * 0.12;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, agora);
    osc.frequency.exponentialRampToValueAtTime(Math.max(400, f1), agora + dur);
    g.gain.setValueAtTime(0.0001, agora);
    g.gain.exponentialRampToValueAtTime(0.026 * (ganho || 1), agora + dur * 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    osc.connect(g); g.connect(master);
    osc.start(agora); osc.stop(agora + dur + 0.02);
  }

  function tocaCigarra(agora, ganho) {
    if (!ctx || !master) return;
    var dur = 0.55 + Math.random() * 0.45;
    var car = ctx.createOscillator();
    var mod = ctx.createOscillator();
    var mg = ctx.createGain();
    var g = ctx.createGain();
    car.type = 'sawtooth';
    car.frequency.value = 4100 + Math.random() * 900;
    mod.type = 'sine';
    mod.frequency.value = 32 + Math.random() * 14;
    mg.gain.value = 260;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 4400; bp.Q.value = 2.2;
    g.gain.setValueAtTime(0.0001, agora);
    g.gain.exponentialRampToValueAtTime(0.015 * (ganho || 1), agora + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    mod.connect(mg); mg.connect(car.frequency);
    car.connect(bp); bp.connect(g); g.connect(master);
    car.start(agora); mod.start(agora);
    car.stop(agora + dur + 0.02); mod.stop(agora + dur + 0.02);
  }

  function tocaSapo(agora, ganho) {
    if (!ctx || !master) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    var dur = 0.14 + Math.random() * 0.09;
    var f0 = 260 + Math.random() * 160;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f0, agora);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.45, agora + dur * 0.5);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.9, agora + dur);
    g.gain.setValueAtTime(0.0001, agora);
    g.gain.exponentialRampToValueAtTime(0.025 * (ganho || 1), agora + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    osc.connect(g); g.connect(master);
    osc.start(agora); osc.stop(agora + dur + 0.02);
  }

  function tocaEstalo(agora, forca) {
    if (!ctx || !master || !bufBranco) return;
    var s = ctx.createBufferSource();
    s.buffer = bufBranco;
    var f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800 + Math.random() * 2000;
    f.Q.value = 2.6;
    var g = ctx.createGain();
    var amp = Math.min(0.14, 0.04 + 0.10 * forca);
    var dur = 0.024 + Math.random() * 0.022;
    g.gain.setValueAtTime(amp, agora);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    s.connect(f); f.connect(g); g.connect(pFogo || master);
    s.start(agora, Math.random() * 1.4, dur + 0.01);
  }

  function tocaPasso(agora, tipo) {
    if (!ctx || !master || !bufBranco || !bufRosa) return;
    var s = ctx.createBufferSource();
    var f = ctx.createBiquadFilter();
    var g = ctx.createGain();
    var dur = 0.08, amp = 0.045;
    if (tipo === 'agua_rasa') {
      s.buffer = bufBranco; f.type = 'bandpass'; f.frequency.value = 1250 + Math.random() * 450; f.Q.value = 1.1;
      dur = 0.13; amp = 0.065;
    } else if (tipo === 'folha_seca') {
      s.buffer = bufBranco; f.type = 'highpass'; f.frequency.value = 2400 + Math.random() * 900; f.Q.value = 1.4;
      dur = 0.075; amp = 0.055;
    } else if (tipo === 'cinza') {
      s.buffer = bufBranco; f.type = 'bandpass'; f.frequency.value = 3200 + Math.random() * 1200; f.Q.value = 2.8;
      dur = 0.055; amp = 0.048;
    } else {
      s.buffer = bufRosa; f.type = 'lowpass'; f.frequency.value = 620 + Math.random() * 180;
      dur = 0.07; amp = 0.055;
    }
    g.gain.setValueAtTime(0.0001, agora);
    g.gain.exponentialRampToValueAtTime(amp, agora + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(agora, Math.random() * 0.9, dur + 0.02);
  }

  return {
    ativo: function () { return ativo; },
    getAnalyser: function () { return analyser; },
    estadoBiofonia: function () { return estadoInfo; },
    alterna: function () {
      if (!ativo) {
        if (!garanteAudio()) return false;
        if (ctx.state === 'suspended') ctx.resume();
        ativo = true;
        master.gain.setTargetAtTime(0.78, ctx.currentTime, 0.15);
      } else {
        ativo = false;
        if (ctx && master) master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      }
      return ativo;
    },
    atualiza: function (dt, st) {
      if (!ativo || !ctx || ctx.state !== 'running') return;
      var agora = ctx.currentTime;
      var agl = Math.max(0, st.agl || 0);
      var vel = Math.max(0, st.vel || 0);
      var chuva = Math.max(0, st.chuva || 0);
      var agua = Math.max(0, Math.min(1, st.agua || 0));
      var mata = Math.max(0, Math.min(1, st.mata || 0));
      var fogo = Math.max(0, Math.min(1, st.fogo || 0));
      var solY = st.solY == null ? 0.4 : st.solY;
      var queimado = !!st.queimado;
      var infraPerto = !!st.infraPerto;
      var hora = st.horaLocal == null ? (solY > 0.15 ? 13 : (solY > -0.05 ? 18 : 22)) : st.horaLocal;
      var periodo = periodoPorHora(hora);

      // Atualiza listener 3D (orientação da câmera)
      var yaw = st.yaw || 0;
      var fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      if (ctx.listener.forwardX) {
        ctx.listener.positionX.setTargetAtTime(0, agora, 0.05);
        ctx.listener.positionY.setTargetAtTime(0, agora, 0.05);
        ctx.listener.positionZ.setTargetAtTime(0, agora, 0.05);
        ctx.listener.forwardX.setTargetAtTime(fx, agora, 0.05);
        ctx.listener.forwardY.setTargetAtTime(0, agora, 0.05);
        ctx.listener.forwardZ.setTargetAtTime(fz, agora, 0.05);
      }

      // Posiciona PannerNodes de água e fogo em 3D relativo à câmera
      var angA = (st.aguaAng != null) ? st.aguaAng : (yaw + 0.8);
      setPannerPos(pAgua, Math.cos(angA) * 18, -Math.min(12, agl * 0.4), Math.sin(angA) * 18, agora);
      var angF = (st.fogoAng != null) ? st.fogoAng : (yaw - 0.5);
      setPannerPos(pFogo, Math.cos(angF) * 22, -Math.min(12, agl * 0.3), Math.sin(angF) * 22, agora);

      // Filtro acústico do ambiente
      var chaoTipo = queimado ? 'cinza' : (agua > 0.42 ? 'agua_rasa' : (mata > 0.45 ? 'folha_seca' : 'areia'));
      var amb = agua > 0.72 && agl < 1.8 ? 'agua' : (infraPerto ? 'ponte' : (mata > 0.45 && agl < 24 ? 'mata' : 'aberto'));
      var freqAmb = amb === 'agua' ? 950 : (amb === 'mata' ? 7600 : 14000);
      fAmbiente.frequency.setTargetAtTime(freqAmb, agora, 0.16);
      gEco.gain.setTargetAtTime(amb === 'ponte' ? 0.24 : 0.0, agora, 0.12);

      var vFator = Math.min(1, vel / 90.0 + Math.min(1, agl / 1200.0) * 0.45);
      fVento.frequency.setTargetAtTime(160 + vFator * 760, agora, 0.12);
      gVento.gain.setTargetAtTime((0.03 + vFator * 0.24) * (amb === 'mata' ? 0.65 : 1.0), agora, 0.15);
      gCopas.gain.setTargetAtTime(mata * Math.max(0, 1 - agl / 32) * (0.04 + 0.08 * Math.min(1, vel / 12 + 0.3)), agora, 0.2);

      var chuvaG = chuva > 0.05 ? Math.min(0.28, 0.04 + Math.sqrt(chuva / 12.0) * 0.22) : 0.0;
      gChuva.gain.setTargetAtTime(chuvaG, agora, 0.2);

      var pertoChao = Math.max(0, 1 - agl / 110.0);
      gAgua.gain.setTargetAtTime(agua * pertoChao * 0.20, agora, 0.2);
      gFogo.gain.setTargetAtTime(fogo * 0.36, agora, 0.12);

      if (fogo > 0.12 && agora >= proxEstalo) {
        tocaEstalo(agora, fogo);
        proxEstalo = agora + 0.04 + Math.random() * (0.28 - 0.20 * fogo);
      }

      // Passos procedurais ao andar a pé
      if (agl < 3.5 && vel > 0.35 && agora >= proxPasso) {
        tocaPasso(agora, chaoTipo);
        proxPasso = agora + Math.max(0.24, Math.min(0.58, 1.35 / Math.max(vel, 2.2)));
      }

      // Relógio biológico de Roraima: biofonia silencia na cicatriz queimada!
      var biofonia = queimado ? 0.04 : (agl < 130 && chuva < 1.8 ? Math.max(0.15, mata) : 0);
      estadoInfo = { periodo: periodo, biofonia: biofonia, queimado: queimado, chao: chaoTipo, ambiente: amb };

      if (biofonia > 0.12 && mata > 0.22) {
        if ((periodo === 'alvorada' || periodo === 'dia' || periodo === 'virada') && agora >= proxAve) {
          var multA = periodo === 'alvorada' ? 1.35 : (periodo === 'virada' ? 1.15 : 0.85);
          tocaAve(agora, multA * biofonia);
          if (Math.random() < (periodo === 'alvorada' ? 0.65 : 0.35)) tocaAve(agora + 0.15, multA * biofonia);
          proxAve = agora + (periodo === 'alvorada' ? 0.8 + Math.random() * 1.4 : 2.0 + Math.random() * 3.0);
        }
        if ((periodo === 'cigarras' || periodo === 'virada') && agora >= proxCigarra) {
          tocaCigarra(agora, biofonia);
          proxCigarra = agora + 1.4 + Math.random() * 2.2;
        }
        if ((periodo === 'noite' || periodo === 'virada') && agora >= proxSapo) {
          tocaSapo(agora, biofonia);
          proxSapo = agora + 0.55 + Math.random() * 1.3;
        }
      }
    }
  };
}
