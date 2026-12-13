/* ibgl/ops_script.js — Scripted Ops Scenarios, Session Recorder, After-Action Replay & GIS Exporters
   Supports editable JSON mission scripts with timed environmental/tactical triggers,
   waypoint unit movement, full session telemetry recording, replay scrubbing, and GeoJSON/CSV/AAR exports.
   Pure ES module (Node + browser compatible). */

export const BUILT_IN_SCENARIOS = Object.freeze([
  {
    id: 'ops_wet_crossing',
    title: 'OPS-01: Wet-Season Igarapé Crossing & Mobility Recon',
    description: 'Assess 4×4 vs Dismounted trafficability from the SE vicinal road across Baliza lowlands as a tropical squall floods the drainage corridor.',
    durationS: 48,
    initial: {
      weather: 'humid_mist',
      season: 'transition',
      localHour: 8.5,
      layer: 'mobility',
      profile: 'wheeled_4x4',
      opticalMode: 'standard',
      cameraMode: 'orbital'
    },
    waypoints: [
      { x: 640, z: 720, label: 'SP Vicinal Track' },
      { x: 180, z: 420, label: 'CP-1 Forest Edge' },
      { x: -160, z: 180, label: 'CP-2 Igarapé Crossing' },
      { x: -480, z: -120, label: 'OBJ Ridge Terra Firme' }
    ],
    op: { x: -480, z: -120, heightM: 12, rangeM: 1200 },
    transect: { ax: -650, az: 380, bx: 480, bz: -320 },
    events: [
      { t: 0,  action: 'log', message: 'OPS-01 initiated: 4×4 mobility assessment from SE vicinal track' },
      { t: 6,  action: 'setLayer', value: 'mobility' },
      { t: 12, action: 'setWeather', value: 'tropical_shower', message: 'Tropical shower onset (7.5 mm/h) — monitoring bearing capacity' },
      { t: 18, action: 'setSeason', value: 'wet', message: 'Seasonal water-table surge: floodplain shifting to NO-GO for 4×4' },
      { t: 24, action: 'setProfile', value: 'dismounted', message: 'Switching mobility model to Dismounted Patrol for crossing' },
      { t: 32, action: 'setLayer', value: 'hydrology' },
      { t: 40, action: 'setLayer', value: 'cbers_sat', message: 'Crossing completed; verifying CBERS-4A 2 m terrain signature' }
    ]
  },
  {
    id: 'ops_mist_viewshed',
    title: 'OPS-02: Dawn Valley Mist to Squall — OP Viewshed & Concealment',
    description: 'Evaluate 360° observation coverage & canopy concealment across Baliza central clearing from dawn mist through midday clarity into an afternoon squall.',
    durationS: 45,
    initial: {
      weather: 'humid_mist',
      season: 'transition',
      localHour: 6.2,
      layer: 'viewshed',
      profile: 'dismounted',
      opticalMode: 'standard',
      cameraMode: 'orbital'
    },
    waypoints: [
      { x: -320, z: -380, label: 'OP Alpha (Ridge)' },
      { x: 40, z: -80, label: 'Clearing Edge' },
      { x: 360, z: 140, label: 'Target Corridor' }
    ],
    op: { x: -320, z: -380, heightM: 15, rangeM: 1400 },
    losTarget: { x: 360, z: 140, heightM: 2.0 },
    transect: { ax: -420, az: -420, bx: 440, bz: 220 },
    events: [
      { t: 0,  action: 'log', message: 'OPS-02 initiated: 06:12 dawn mist OP viewshed calibration' },
      { t: 8,  action: 'setTime', value: 10.5, message: '10:30 local — mist dissipating, computing clear canopy viewshed' },
      { t: 11, action: 'setWeather', value: 'dry_clear' },
      { t: 22, action: 'setWeather', value: 'heavy_squall', message: '15:30 Heavy Squall (22 mm/h) — optical range severely degraded' },
      { t: 28, action: 'setOptical', value: 'thermal_sim', message: 'Activating Simulated Thermal (FLIR) comparison' },
      { t: 38, action: 'setOptical', value: 'standard' }
    ]
  },
  {
    id: 'ops_night_geology',
    title: 'OPS-03: Night Terrain Navigation & Geological Transect Survey',
    description: 'Night optical navigation using simulated NVG across a 1.3 km geological transect cutting from Red-Yellow Latosol uplands through an Alluvial Vereda.',
    durationS: 40,
    initial: {
      weather: 'dry_clear',
      season: 'wet',
      localHour: 22.5,
      layer: 'geology',
      profile: 'tracked',
      opticalMode: 'nvg_sim',
      cameraMode: 'orbital'
    },
    waypoints: [
      { x: -580, z: 240, label: 'Transect Start (Upland)' },
      { x: -120, z: 120, label: 'Vereda Alluvium' },
      { x: 420, z: -180, label: 'Laterite Ridge' }
    ],
    op: { x: -580, z: 240, heightM: 3.5, rangeM: 900 },
    transect: { ax: -580, az: 240, bx: 420, bz: -180 },
    events: [
      { t: 0,  action: 'log', message: 'OPS-03 initiated: Night geological transect & bearing survey (NVG Sim)' },
      { t: 10, action: 'setLayer', value: 'geology' },
      { t: 20, action: 'setLayer', value: 'uncertainty', message: 'Inspecting geographic & CHM ±2.8 m uncertainty overlay' },
      { t: 30, action: 'setWeather', value: 'night_rain', message: 'Night canopy rain onset — checking NVG degradation & mud drag' }
    ]
  }
]);

export function validateMissionScript(input) {
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input);
    } catch (e) {
      return { valid: false, script: null, error: 'Invalid JSON: ' + e.message };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { valid: false, script: null, error: 'Mission script must be a JSON object.' };
  }
  if (!Array.isArray(obj.waypoints) || obj.waypoints.length < 2) {
    return { valid: false, script: null, error: 'Script requires at least 2 waypoints [{x, z}, ...].' };
  }
  const durationS = Number(obj.durationS) > 0 ? Number(obj.durationS) : 30;
  const events = Array.isArray(obj.events)
    ? obj.events.slice().sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  return {
    valid: true,
    script: {
      id: obj.id || 'custom_ops',
      title: obj.title || 'Custom Scripted Operation',
      description: obj.description || '',
      durationS,
      initial: obj.initial || {},
      waypoints: obj.waypoints,
      op: obj.op || null,
      losTarget: obj.losTarget || null,
      transect: obj.transect || null,
      events
    },
    error: null
  };
}

export function createMissionRunner(onAction) {
  let script = null;
  let running = false;
  let elapsed = 0;
  let nextEventIdx = 0;
  let logs = [];

  function log(t, msg) {
    logs.push({ t: +t.toFixed(1), message: msg });
  }

  function load(newScript) {
    const res = validateMissionScript(newScript);
    if (!res.valid) throw new Error(res.error);
    script = res.script;
    reset();
    return script;
  }

  function reset() {
    running = false;
    elapsed = 0;
    nextEventIdx = 0;
    logs = [];
    if (script && onAction) {
      onAction({ action: 'init', script });
    }
  }

  function start() {
    if (!script) return false;
    running = true;
    return true;
  }

  function pause() {
    running = false;
  }

  function unitPositionAt(tNorm) {
    if (!script || !script.waypoints || script.waypoints.length < 2) return null;
    const wps = script.waypoints;
    const segs = wps.length - 1;
    const f = Math.max(0, Math.min(1, tNorm)) * segs;
    const idx = Math.min(segs - 1, Math.floor(f));
    const lt = f - idx;
    const a = wps[idx], b = wps[idx + 1];
    return {
      x: a.x + (b.x - a.x) * lt,
      z: a.z + (b.z - a.z) * lt,
      yaw: Math.atan2(-(b.x - a.x), -(b.z - a.z)),
      legIndex: idx
    };
  }

  function step(dt) {
    if (!running || !script) return null;
    elapsed = Math.min(script.durationS, elapsed + Math.max(0, dt));

    while (nextEventIdx < script.events.length && script.events[nextEventIdx].t <= elapsed) {
      const ev = script.events[nextEventIdx++];
      if (ev.message) log(elapsed, ev.message);
      if (onAction) onAction(ev);
    }

    const pos = unitPositionAt(elapsed / script.durationS);
    if (elapsed >= script.durationS) {
      running = false;
      log(elapsed, 'Scenario timeline complete.');
    }
    return { elapsed, durationS: script.durationS, running, unitPos: pos };
  }

  return {
    load,
    start,
    pause,
    reset,
    step,
    isRunning: () => running,
    getElapsed: () => elapsed,
    getScript: () => script,
    getLogs: () => logs
  };
}

export function createSessionRecorder() {
  let recording = false;
  let startTimeS = 0;
  let lastSampleS = -1e9;
  let frames = [];
  let events = [];
  let replayTime = 0;
  let replaying = false;

  function startRecording(simTimeS = 0) {
    recording = true;
    replaying = false;
    startTimeS = simTimeS;
    lastSampleS = -1e9;
    frames = [];
    events = [{ t: 0, type: 'REC_START', detail: 'Session recording started' }];
  }

  function stopRecording(simTimeS = 0) {
    if (!recording) return;
    recording = false;
    events.push({ t: +(simTimeS - startTimeS).toFixed(2), type: 'REC_STOP', detail: `Recorded ${frames.length} frames` });
  }

  function addEvent(type, detail, simTimeS = 0) {
    if (!recording) return;
    events.push({ t: +(simTimeS - startTimeS).toFixed(2), type, detail });
  }

  function recordFrame(snapshot, simTimeS = 0) {
    if (!recording) return;
    const t = simTimeS - startTimeS;
    if (t - lastSampleS < 0.25) return; // 4 Hz clean telemetry sampling
    lastSampleS = t;
    frames.push({ t: +t.toFixed(2), ...snapshot });
  }

  function getDuration() {
    return frames.length ? frames[frames.length - 1].t : 0;
  }

  function seek(tSec) {
    const dur = getDuration();
    replayTime = Math.max(0, Math.min(dur, tSec));
    return sampleAt(replayTime);
  }

  function sampleAt(tSec) {
    if (!frames.length) return null;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t >= tSec) return frames[i];
    }
    return frames[frames.length - 1];
  }

  function stepReplay(dt, speed = 1) {
    if (!replaying || !frames.length) return null;
    const dur = getDuration();
    replayTime += dt * speed;
    if (replayTime >= dur) {
      replayTime = dur;
      replaying = false;
    }
    return sampleAt(replayTime);
  }

  function exportAarJson() {
    return JSON.stringify({
      schema: 'IBGL-OPS-AAR-v1',
      ao: '1001120_sao_joao_da_baliza',
      disclaimer: 'Measured terrain (DEM/Sentinel-2/CBERS-4A) combined with simulated operational conditions.',
      frameCount: frames.length,
      durationS: getDuration(),
      events,
      frames
    }, null, 2);
  }

  function exportRouteGeoJson(field, routePts, waypoints) {
    const features = [];
    if (routePts && routePts.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { name: 'IBGL-OPS Computed Route', ao: '1001120' },
        geometry: {
          type: 'LineString',
          coordinates: routePts.map((p) => {
            const g = field.toGeo(p.x, p.z);
            return [+g.lon.toFixed(6), +g.lat.toFixed(6), +p.y.toFixed(1)];
          })
        }
      });
    }
    if (waypoints) {
      waypoints.forEach((wp, idx) => {
        const g = field.toGeo(wp.x, wp.z);
        features.push({
          type: 'Feature',
          properties: { waypoint: idx + 1, label: wp.label || `WP-${idx + 1}`, mgrs: g.mgrs },
          geometry: { type: 'Point', coordinates: [+g.lon.toFixed(6), +g.lat.toFixed(6)] }
        });
      });
    }
    return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
  }

  function exportTelemetryCsv() {
    const header = 't_s,x_m,z_m,elev_asl_m,mgrs,geo_code,bearing_kpa,water_m,mud_m,rain_mmh,local_hour,traffic_cls';
    const rows = frames.map((f) => [
      f.t, f.x?.toFixed(1), f.z?.toFixed(1), f.elevASL?.toFixed(1),
      `"${f.mgrs || ''}"`, f.geoCode || '', f.bearingKpa ?? '',
      f.waterDepth?.toFixed(2) ?? 0, f.mudDepth?.toFixed(2) ?? 0,
      f.rainMmH?.toFixed(1) ?? 0, f.localHour?.toFixed(2) ?? '', f.trafficLabel || ''
    ].join(','));
    return [header, ...rows].join('\n');
  }

  return {
    startRecording,
    stopRecording,
    addEvent,
    recordFrame,
    isRecording: () => recording,
    isReplaying: () => replaying,
    setReplaying: (v) => { replaying = Boolean(v); },
    getReplayTime: () => replayTime,
    getDuration,
    seek,
    stepReplay,
    getFrames: () => frames,
    getEvents: () => events,
    exportAarJson,
    exportRouteGeoJson,
    exportTelemetryCsv
  };
}
