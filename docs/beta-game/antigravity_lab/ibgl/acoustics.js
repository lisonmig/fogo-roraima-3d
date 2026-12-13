/* ibgl/acoustics.js — Package B: Environmental Sound Propagation & Acoustic Occlusion
   100% procedural Web Audio API (zero external audio files, 0 GPU cost):
   - Real-time acoustic occlusion (canopy foliage density + humidity + distance low-pass filter)
   - 3D PannerNode for nearest stream/river and spatial wildlife vocalizations
   - Surface-specific footsteps (firm_soil, savanna_ground, dry_litter, damp_litter, mud squelch, shallow_water)
   - Physical brush/leaf rustle synced to Package A vegetation contact
   - Open rain vs canopy-occluded rain & dripping leaves
   - AnalyserNode powering the live Bioacoustic Spectrum HUD */

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/** Pure acoustic occlusion calculator — exported for Node unit tests */
export function computeAcousticOcclusion({ canopyCover = 0, humidity = 0.7, rainMmH = 0, waterDepth = 0, agl = 1.7 }) {
  // Dense rainforest canopy + high humidity absorb high frequencies; rain adds masking noise floor
  const canopyAtten = clamp(canopyCover, 0, 1) * 0.58;
  const humidAtten = clamp((humidity - 0.5) * 0.35, 0, 0.22);
  const rainMask = clamp(rainMmH / 20, 0, 0.65);
  const lowpassHz = waterDepth > 0.6 && agl < 1.8
    ? 950
    : clamp(14500 * (1 - canopyAtten * 0.62 - humidAtten * 0.35 - rainMask * 0.25), 2200, 14500);

  const occlusionIndex = clamp(canopyAtten + humidAtten * 0.5, 0, 1);
  return {
    lowpassHz: Math.round(lowpassHz),
    occlusionIndex,
    rainMask,
    environmentLabel: canopyCover > 0.55 ? 'Closed Canopy (Occluded)'
      : canopyCover > 0.22 ? 'Forest Edge (Semi-open)'
      : 'Open Savanna (Unobstructed)'
  };
}

function makeNoiseBuffer(ctx, seconds, pink) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (pink) {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    } else {
      d[i] = w * 0.36;
    }
  }
  return buf;
}

export function createAcousticsEngine() {
  let ctx = null;
  let master = null;
  let analyser = null;
  let fOcclusion = null;
  let gWind = null, fWind = null;
  let gCanopyWind = null;
  let gRainOpen = null, gRainCanopy = null;
  let gBrush = null, fBrush = null;
  let gStream = null, pStream = null;
  let bufWhite = null, bufPink = null;
  let active = false;

  let nextBird = 0;
  let nextCicada = 0;
  let nextFrog = 0;
  let nextDrip = 0;

  let telemetry = {
    active: false,
    lowpassHz: 14500,
    occlusionIndex: 0,
    environmentLabel: 'Muted',
    bioActivity: 0
  };

  function setPanner(panner, x, y, z, now) {
    if (!panner) return;
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(x, now, 0.08);
      panner.positionY.setTargetAtTime(y, now, 0.08);
      panner.positionZ.setTargetAtTime(z, now, 0.08);
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }
  }

  function ensureContext() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = 0.0001;

    fOcclusion = ctx.createBiquadFilter();
    fOcclusion.type = 'lowpass';
    fOcclusion.frequency.value = 14000;
    fOcclusion.Q.value = 0.65;

    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;

    master.connect(fOcclusion);
    fOcclusion.connect(analyser);
    analyser.connect(ctx.destination);

    bufPink = makeNoiseBuffer(ctx, 3.0, true);
    bufWhite = makeNoiseBuffer(ctx, 2.0, false);

    // 1. Open wind
    const sWind = ctx.createBufferSource();
    sWind.buffer = bufPink; sWind.loop = true;
    fWind = ctx.createBiquadFilter();
    fWind.type = 'bandpass'; fWind.frequency.value = 260; fWind.Q.value = 0.9;
    gWind = ctx.createGain(); gWind.gain.value = 0;
    sWind.connect(fWind); fWind.connect(gWind); gWind.connect(master);
    sWind.start();

    // 2. Canopy leaf-wind whisper
    const sCan = ctx.createBufferSource();
    sCan.buffer = bufPink; sCan.loop = true;
    const fCan = ctx.createBiquadFilter();
    fCan.type = 'bandpass'; fCan.frequency.value = 960; fCan.Q.value = 1.1;
    gCanopyWind = ctx.createGain(); gCanopyWind.gain.value = 0;
    sCan.connect(fCan); fCan.connect(gCanopyWind); gCanopyWind.connect(master);
    sCan.start();

    // 3. Rain (open high hiss + canopy-occluded duller pattering)
    const sRainO = ctx.createBufferSource();
    sRainO.buffer = bufWhite; sRainO.loop = true;
    const fRainO = ctx.createBiquadFilter();
    fRainO.type = 'bandpass'; fRainO.frequency.value = 2200; fRainO.Q.value = 0.6;
    gRainOpen = ctx.createGain(); gRainOpen.gain.value = 0;
    sRainO.connect(fRainO); fRainO.connect(gRainOpen); gRainOpen.connect(master);
    sRainO.start();

    const sRainC = ctx.createBufferSource();
    sRainC.buffer = bufPink; sRainC.loop = true;
    const fRainC = ctx.createBiquadFilter();
    fRainC.type = 'bandpass'; fRainC.frequency.value = 720; fRainC.Q.value = 0.9;
    gRainCanopy = ctx.createGain(); gRainCanopy.gain.value = 0;
    sRainC.connect(fRainC); fRainC.connect(gRainCanopy); gRainCanopy.connect(master);
    sRainC.start();

    // 4. Physical foliage brush-through rustle (Package A <-> B bridge)
    const sBrush = ctx.createBufferSource();
    sBrush.buffer = bufWhite; sBrush.loop = true;
    fBrush = ctx.createBiquadFilter();
    fBrush.type = 'bandpass'; fBrush.frequency.value = 2900; fBrush.Q.value = 1.3;
    gBrush = ctx.createGain(); gBrush.gain.value = 0;
    sBrush.connect(fBrush); fBrush.connect(gBrush); gBrush.connect(master);
    sBrush.start();

    // 5. Spatial 3D stream / igarapé PannerNode
    const sStream = ctx.createBufferSource();
    sStream.buffer = bufPink; sStream.loop = true;
    const fStream = ctx.createBiquadFilter();
    fStream.type = 'bandpass'; fStream.frequency.value = 520; fStream.Q.value = 1.25;
    gStream = ctx.createGain(); gStream.gain.value = 0;
    pStream = ctx.createPanner();
    pStream.panningModel = 'equalpower';
    pStream.distanceModel = 'inverse';
    pStream.refDistance = 10;
    pStream.maxDistance = 260;
    sStream.connect(fStream); fStream.connect(gStream); gStream.connect(pStream); pStream.connect(master);
    sStream.start();

    return true;
  }

  function triggerFootstep(surfaceType, speedNorm) {
    if (!active || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();

    let dur = 0.08, amp = 0.06 * (0.6 + 0.6 * speedNorm);
    if (surfaceType === 'shallow_water') {
      s.buffer = bufWhite; f.type = 'bandpass'; f.frequency.value = 1150 + Math.random() * 550; f.Q.value = 0.9;
      dur = 0.16; amp *= 1.45;
    } else if (surfaceType === 'mud') {
      // Wet squelchy mud step
      s.buffer = bufPink; f.type = 'bandpass'; f.frequency.value = 420 + Math.random() * 260; f.Q.value = 2.8;
      f.frequency.exponentialRampToValueAtTime(1180, now + 0.085);
      dur = 0.13; amp *= 1.35;
    } else if (surfaceType === 'dry_litter') {
      s.buffer = bufWhite; f.type = 'highpass'; f.frequency.value = 2400 + Math.random() * 900; f.Q.value = 1.3;
      dur = 0.085; amp *= 1.15;
    } else if (surfaceType === 'damp_litter') {
      s.buffer = bufPink; f.type = 'bandpass'; f.frequency.value = 950 + Math.random() * 350; f.Q.value = 1.2;
      dur = 0.08; amp *= 0.9;
    } else {
      s.buffer = bufPink; f.type = 'lowpass'; f.frequency.value = 540 + Math.random() * 180;
      dur = 0.07; amp *= 0.95;
    }

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.002, amp), now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(now, Math.random() * 0.8, dur + 0.02);
  }

  function playCanopyDrip(now) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f0 = 900 + Math.random() * 700;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.65, now + 0.035);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.018, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(g); g.connect(master);
    osc.start(now); osc.stop(now + 0.05);
  }

  function playSpatialBird(now, gain, angleRad) {
    const pan = ctx.createPanner();
    pan.panningModel = 'equalpower';
    const r = 14 + Math.random() * 24;
    setPanner(pan, Math.cos(angleRad) * r, 5 + Math.random() * 12, Math.sin(angleRad) * r, now);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f0 = 1650 + Math.random() * 1750;
    const dur = 0.09 + Math.random() * 0.13;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(550, f0 * (0.72 + Math.random() * 0.55)), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.032 * gain, now + dur * 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g); g.connect(pan); pan.connect(master);
    osc.start(now); osc.stop(now + dur + 0.03);
  }

  function playCicada(now, gain) {
    const dur = 0.5 + Math.random() * 0.45;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    car.type = 'sawtooth'; car.frequency.value = 4100 + Math.random() * 850;
    mod.type = 'sine'; mod.frequency.value = 30 + Math.random() * 16;
    mg.gain.value = 240;
    bp.type = 'bandpass'; bp.frequency.value = 4500; bp.Q.value = 2.4;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.016 * gain, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    mod.connect(mg); mg.connect(car.frequency);
    car.connect(bp); bp.connect(g); g.connect(master);
    car.start(now); mod.start(now);
    car.stop(now + dur + 0.03); mod.stop(now + dur + 0.03);
  }

  function playFrog(now, gain, angleRad) {
    const pan = ctx.createPanner();
    pan.panningModel = 'equalpower';
    const r = 8 + Math.random() * 18;
    setPanner(pan, Math.cos(angleRad) * r, -0.8, Math.sin(angleRad) * r, now);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const dur = 0.13 + Math.random() * 0.09;
    const f0 = 240 + Math.random() * 190;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.48, now + dur * 0.45);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.88, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.032 * gain, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g); g.connect(pan); pan.connect(master);
    osc.start(now); osc.stop(now + dur + 0.03);
  }

  function toggle() {
    if (!active) {
      if (!ensureContext()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      active = true;
      master.gain.setTargetAtTime(0.82, ctx.currentTime, 0.15);
    } else {
      active = false;
      if (ctx && master) master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
    }
    telemetry.active = active;
    return active;
  }

  function update(dt, { envState, atmo, loco, streamVec, ecoSummary }) {
    const occ = computeAcousticOcclusion({
      canopyCover: atmo.canopyCover,
      humidity: envState.humidity,
      rainMmH: envState.rainMmH,
      waterDepth: loco.surface.waterDepth,
      agl: loco.agl
    });

    telemetry = {
      active,
      lowpassHz: occ.lowpassHz,
      occlusionIndex: occ.occlusionIndex,
      environmentLabel: occ.environmentLabel,
      bioActivity: ecoSummary ? ecoSummary.chorusLevel : 0
    };

    if (!active || !ctx || ctx.state !== 'running') return telemetry;
    const now = ctx.currentTime;

    // 3D Listener orientation
    const fx = -Math.sin(loco.yaw), fz = -Math.cos(loco.yaw);
    if (ctx.listener.forwardX) {
      ctx.listener.positionX.setTargetAtTime(0, now, 0.05);
      ctx.listener.positionY.setTargetAtTime(0, now, 0.05);
      ctx.listener.positionZ.setTargetAtTime(0, now, 0.05);
      ctx.listener.forwardX.setTargetAtTime(fx, now, 0.05);
      ctx.listener.forwardY.setTargetAtTime(0, now, 0.05);
      ctx.listener.forwardZ.setTargetAtTime(fz, now, 0.05);
    }

    // Apply acoustic occlusion filter
    fOcclusion.frequency.setTargetAtTime(occ.lowpassHz, now, 0.18);

    // Wind & canopy whisper
    const windNorm = clamp(atmo.windSpeed / 16, 0, 1);
    fWind.frequency.setTargetAtTime(160 + windNorm * 620, now, 0.14);
    gWind.gain.setTargetAtTime((0.02 + windNorm * 0.22) * atmo.windShelter, now, 0.18);
    gCanopyWind.gain.setTargetAtTime(atmo.canopyCover * (0.03 + windNorm * 0.18), now, 0.2);

    // Rain: split between open rain hiss and canopy-occluded dull pattering + leaf drips
    const rainBase = envState.rainMmH > 0.1 ? clamp(0.04 + Math.sqrt(envState.rainMmH / 16) * 0.28, 0, 0.34) : 0;
    gRainOpen.gain.setTargetAtTime(rainBase * (1 - atmo.canopyRainOcclusion * 0.72), now, 0.2);
    gRainCanopy.gain.setTargetAtTime(rainBase * (0.25 + atmo.canopyRainOcclusion * 0.95), now, 0.2);

    if ((envState.rainMmH > 0.5 || envState.rainAccumulation > 0.35) && atmo.canopyCover > 0.35 && now >= nextDrip) {
      playCanopyDrip(now);
      nextDrip = now + 0.18 + Math.random() * (0.85 - Math.min(0.6, envState.rainAccumulation * 0.55));
    }

    // Physical foliage brush rustle (Package A -> Package B)
    const brushGain = clamp(loco.brushContact * 0.16, 0, 0.16);
    fBrush.frequency.setTargetAtTime(2200 + loco.speed * 260, now, 0.08);
    gBrush.gain.setTargetAtTime(brushGain, now, 0.07);

    // Spatial 3D stream audio
    const sDist = streamVec ? streamVec.dist : 999;
    const streamProx = clamp(1 - sDist / 160, 0, 1);
    const streamGain = streamProx * streamProx * (0.14 + (envState.seasonIndex ?? 0.5) * 0.12) * clamp(1 - loco.agl / 120, 0, 1);
    if (streamVec) {
      const r = clamp(sDist, 6, 120);
      setPanner(pStream, Math.cos(streamVec.angle) * r, -Math.min(10, loco.agl * 0.5), Math.sin(streamVec.angle) * r, now);
    }
    gStream.gain.setTargetAtTime(streamGain, now, 0.2);

    // Footsteps from Package A stride events
    if (loco.stepTriggered) {
      triggerFootstep(loco.surface.surfaceType, clamp(loco.speed / 5.0, 0, 1));
    }

    // Wildlife bioacoustics synced to Package C ecology state
    if (ecoSummary && ecoSummary.chorusLevel > 0.08) {
      const h = envState.localHour;
      const chorus = ecoSummary.chorusLevel;
      if (ecoSummary.birdChorus > 0.12 && now >= nextBird) {
        const ang = Math.random() * Math.PI * 2;
        playSpatialBird(now, ecoSummary.birdChorus, ang);
        if (h >= 5.3 && h <= 8.5 && Math.random() < 0.55) {
          playSpatialBird(now + 0.16, ecoSummary.birdChorus * 0.85, ang + 0.3);
        }
        nextBird = now + (1.1 + Math.random() * 2.4) / Math.max(0.35, ecoSummary.birdChorus);
      }
      if (ecoSummary.cicadaChorus > 0.12 && now >= nextCicada) {
        playCicada(now, ecoSummary.cicadaChorus);
        nextCicada = now + 1.4 + Math.random() * 2.4;
      }
      if (ecoSummary.frogChorus > 0.12 && now >= nextFrog) {
        const ang = streamVec && streamVec.dist < 140 ? streamVec.angle + (Math.random() - 0.5) * 0.8 : Math.random() * Math.PI * 2;
        playFrog(now, ecoSummary.frogChorus, ang);
        nextFrog = now + (0.45 + Math.random() * 1.1) / Math.max(0.4, chorus);
      }
    }

    return telemetry;
  }

  return {
    toggle,
    isActive: () => active,
    getAnalyser: () => analyser,
    getTelemetry: () => telemetry,
    update
  };
}
