/* jogo/audio_jogo.js — Sistema de Áudio 3D Espacial e Binaural (Web Audio API).
   Integra o ambiente procedural de gl/audio_ambiente.js e adiciona:
   - Respiração dinâmica do personagem (calma x ofegante x subaquática)
   - Galhos quebrando e folhagem ao atravessar vegetação densa
   - Disparos de armas fictícias, recarga, impactos, explosões e obturador fotográfico
   - Trovões espacializados com eco de mata
   - Chamados espaciais 3D de fauna (onça, arara, bugio) via PannerNode */

import { criaAudioAmbiente } from '../gl/audio_ambiente.js';

export function criaAudioJogo() {
  var baseAmb = criaAudioAmbiente();
  var ctx = null;
  var master = null;
  var volume = 0.8;
  var proxResp = 0;
  var proxGalho = 0;
  var proxFaunaSom = 4;

  function garante() {
    if (!baseAmb.ativo()) {
      baseAmb.alterna();
    }
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    return true;
  }

  function criaPanner(x, y, z) {
    if (!ctx) return null;
    if (ctx.createPanner) {
      var p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 6;
      p.maxDistance = 300;
      p.positionX ? p.positionX.setValueAtTime(x, ctx.currentTime) : p.setPosition(x, y, z);
      p.connect(master);
      return p;
    }
    return master;
  }

  function ruidoCurto(dur, freq, tipo, q, ganho, dest) {
    if (!ctx || !master) return;
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var f = ctx.createBiquadFilter();
    f.type = tipo || 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q || 1.0;
    var g = ctx.createGain();
    var agora = ctx.currentTime;
    g.gain.setValueAtTime(ganho, agora);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest || master);
    src.start(agora);
  }

  function tocaTiro(tipoArma, x, y, z) {
    if (!garante()) return;
    var dest = (x != null) ? criaPanner(x, y, z) : master;
    var agora = ctx.currentTime;
    if (tipoArma === 'camera') {
      // Obturador mecânico
      ruidoCurto(0.035, 3600, 'highpass', 2.0, 0.25, master);
      setTimeout(function () { ruidoCurto(0.028, 2800, 'highpass', 2.0, 0.18, master); }, 45);
      return;
    }
    if (tipoArma === 'bio') {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1150, agora);
      osc.frequency.exponentialRampToValueAtTime(280, agora + 0.16);
      g.gain.setValueAtTime(0.18, agora);
      g.gain.exponentialRampToValueAtTime(0.0001, agora + 0.17);
      osc.connect(g); g.connect(dest);
      osc.start(agora); osc.stop(agora + 0.18);
      return;
    }
    var grave = tipoArma === 'escopeta' ? 140 : 210;
    var dur = tipoArma === 'escopeta' ? 0.28 : 0.15;
    ruidoCurto(dur, tipoArma === 'escopeta' ? 950 : 1450, 'lowpass', 0.8, tipoArma === 'escopeta' ? 0.52 : 0.36, dest);
    var oscT = ctx.createOscillator();
    var gT = ctx.createGain();
    oscT.type = 'triangle';
    oscT.frequency.setValueAtTime(grave, agora);
    oscT.frequency.exponentialRampToValueAtTime(42, agora + dur * 0.8);
    gT.gain.setValueAtTime(0.4, agora);
    gT.gain.exponentialRampToValueAtTime(0.0001, agora + dur * 0.85);
    oscT.connect(gT); gT.connect(dest);
    oscT.start(agora); oscT.stop(agora + dur);
  }

  function tocaExplosao(relX, relY, relZ) {
    if (!garante()) return;
    var dest = criaPanner(relX, relY, relZ);
    ruidoCurto(0.95, 240, 'lowpass', 0.7, 0.75, dest);
    ruidoCurto(0.45, 950, 'bandpass', 0.9, 0.45, dest);
  }

  function tocaTrovao(forca, ang) {
    if (!garante()) return;
    var dest = criaPanner(Math.cos(ang) * 45, 25, Math.sin(ang) * 45);
    ruidoCurto(1.8 + forca * 1.1, 145, 'lowpass', 0.65, 0.35 + forca * 0.35, dest);
  }

  function tocaRecarga() {
    if (!garante()) return;
    ruidoCurto(0.06, 2200, 'bandpass', 2.4, 0.14, master);
    setTimeout(function () { ruidoCurto(0.07, 1700, 'bandpass', 2.2, 0.18, master); }, 240);
  }

  function tocaGalho() {
    if (!garante()) return;
    ruidoCurto(0.06, 1950 + Math.random() * 900, 'bandpass', 3.2, 0.12, master);
  }

  function tocaUsoItem(tipo) {
    if (!garante()) return;
    var agora = ctx.currentTime;
    if (tipo === 'agua_pura') {
      [0, 0.19, 0.38].forEach(function (off, i) {
        setTimeout(function () {
          ruidoCurto(0.11, 520 + i * 160, 'bandpass', 3.5, 0.18, master);
        }, Math.round(off * 1000));
      });
    } else if (tipo === 'kit_medico') {
      ruidoCurto(0.22, 1200, 'bandpass', 1.8, 0.15, master);
      var o1 = ctx.createOscillator(), g1 = ctx.createGain();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(440, agora);
      o1.frequency.exponentialRampToValueAtTime(660, agora + 0.25);
      g1.gain.setValueAtTime(0.001, agora);
      g1.gain.linearRampToValueAtTime(0.09, agora + 0.04);
      g1.gain.exponentialRampToValueAtTime(0.0001, agora + 0.32);
      o1.connect(g1); g1.connect(master);
      o1.start(agora); o1.stop(agora + 0.34);
    } else {
      [392, 523.25, 659.25].forEach(function (freq, idx) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        var t0 = agora + idx * 0.09;
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.08, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
        o.connect(g); g.connect(master);
        o.start(t0); o.stop(t0 + 0.24);
      });
    }
  }

  function tocaEspecialFogo(modo) {
    if (!garante()) return;
    if (modo === 'chamas') {
      ruidoCurto(0.55, 280, 'bandpass', 1.2, 0.42, master);
      setTimeout(function () { ruidoCurto(0.4, 620, 'bandpass', 1.5, 0.26, master); }, 120);
    } else {
      ruidoCurto(0.50, 950, 'highpass', 1.1, 0.35, master);
    }
  }

  function tocaRespiracao(fadiga) {
    if (!ctx || !master) return;
    var amp = 0.018 + fadiga * 0.055;
    ruidoCurto(0.32, 420 + fadiga * 280, 'bandpass', 1.4, amp, master);
  }

  function tocaChamadoFauna(tipo, relX, relZ) {
    if (!ctx || !master) return;
    var agora = ctx.currentTime;
    var dest = criaPanner(relX, 2, relZ);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    if (tipo === 'onca') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, agora);
      osc.frequency.exponentialRampToValueAtTime(62, agora + 0.55);
      g.gain.setValueAtTime(0.001, agora);
      g.gain.linearRampToValueAtTime(0.14, agora + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, agora + 0.6);
      osc.connect(g); g.connect(dest);
      osc.start(agora); osc.stop(agora + 0.62);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450, agora);
      osc.frequency.exponentialRampToValueAtTime(880, agora + 0.22);
      g.gain.setValueAtTime(0.001, agora);
      g.gain.linearRampToValueAtTime(0.09, agora + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, agora + 0.25);
      osc.connect(g); g.connect(dest);
      osc.start(agora); osc.stop(agora + 0.26);
    }
  }

  function atualiza(dt, st) {
    if (!ctx || ctx.state !== 'running') return;
    var agora = ctx.currentTime;

    // Atualiza listener 3D
    var yaw = st.yaw || 0;
    if (ctx.listener.forwardX) {
      ctx.listener.forwardX.setTargetAtTime(-Math.sin(yaw), agora, 0.05);
      ctx.listener.forwardY.setTargetAtTime(0, agora, 0.05);
      ctx.listener.forwardZ.setTargetAtTime(-Math.cos(yaw), agora, 0.05);
    }

    // Repassa estado para a paisagem sonora ambiental base
    if (baseAmb.ativo()) {
      baseAmb.atualiza(dt, {
        agl: st.agl || 1.7,
        vel: st.vel || 0,
        yaw: yaw,
        chuva: st.chuva || 0,
        agua: st.agua || 0,
        mata: st.mata || 0,
        fogo: st.fogo || 0,
        queimado: !!st.queimado,
        horaLocal: st.horaDia,
        infraPerto: !!st.infraPerto,
        solY: st.solY
      });
    }

    // Respiração do personagem proporcional à fadiga
    proxResp -= dt;
    if (proxResp <= 0) {
      if ((st.fadiga || 0) > 0.22 && !st.mergulhando) {
        tocaRespiracao(st.fadiga);
      }
      proxResp = Math.max(0.55, 2.2 - (st.fadiga || 0) * 1.45);
    }

    // Galhos quebrando e folhagem ao andar dentro da mata
    proxGalho -= dt;
    if (st.naVegetacao && (st.vel || 0) > 1.8 && proxGalho <= 0) {
      tocaGalho();
      proxGalho = 0.65 + Math.random() * 1.3;
    }

    // Chamados ocasionais de fauna espacializados
    proxFaunaSom -= dt;
    if (proxFaunaSom <= 0) {
      var ang = Math.random() * Math.PI * 2;
      var dist = 25 + Math.random() * 35;
      var noite = st.horaDia < 5.8 || st.horaDia >= 18.2;
      tocaChamadoFauna(noite ? 'onca' : 'arara', Math.cos(ang) * dist, Math.sin(ang) * dist);
      proxFaunaSom = 7 + Math.random() * 9;
    }
  }

  return {
    garante: garante,
    defineVolume: function (v) {
      volume = Math.max(0, Math.min(1, v));
      if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    },
    tocaTiro: tocaTiro,
    tocaExplosao: tocaExplosao,
    tocaTrovao: tocaTrovao,
    tocaRecarga: tocaRecarga,
    tocaGalho: tocaGalho,
    tocaUsoItem: tocaUsoItem,
    tocaEspecialFogo: tocaEspecialFogo,
    atualiza: atualiza,
    ativo: function () { return !!(ctx && ctx.state === 'running'); }
  };
}
