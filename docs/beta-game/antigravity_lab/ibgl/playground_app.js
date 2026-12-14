/* ibgl/playground_app.js — Separated Terrain Exploration & Unfamiliar Navigation Playground */

import { createEnvironmentState } from './env_state.js';
import { createAtmosphereSystem } from './atmosphere.js';
import { createAcousticsEngine } from './acoustics.js';
import { createLocomotionController } from './physics_locomotion.js';
import { createGisRenderer } from './renderer_gis.js';
import { createTacticalMap2D } from './tactical_map.js';
import { createI18n } from './i18n.js';
import { createBiomeTreeStreamer } from './biome_trees.js';
import { createOpticsHud } from './optics_hud.js';
import { loadRealSector, generateSyntheticTerrain } from './terrain_synth.js';
import { GEO_UNITS, buildGeologyGrid } from './geology.js';
import { TRAFFIC_CLASS, computeTrafficabilityGrid } from './mobility.js';
import { isMobileDevice, attachIbglTouchControls } from './mobile_touch.js';

const $ = (id) => document.getElementById(id);

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function fmtHour(h) {
  const hh = Math.floor(((h % 24) + 24) % 24);
  const mm = Math.floor((h - Math.floor(h)) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

async function main() {
  const i18n = createI18n();
  const qs = new URLSearchParams(location.search);
  if (qs.get('origem') === 'jogo' && !localStorage.getItem('ibgl_ops_lang')) {
    i18n.setLang('pt');
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('../../sw.js').catch(() => {});
  }
  const t = i18n.t;
  $('selLang').value = i18n.getLang();
  i18n.applyDom();
  document.title = t('page_title_sandbox');

  const env = createEnvironmentState({ weather: 'humid_mist', season: 'transition', localHour: 8.5 });
  const acoustics = createAcousticsEngine();
  const glCanvas = $('glCanvas');
  const hudCanvas = $('hudCanvas');
  const mapCanvas = $('mapCanvas');

  const renderer = createGisRenderer(glCanvas);
  const opticsHud = createOpticsHud(hudCanvas);
  const map2d = createTacticalMap2D(mapCanvas);

  let field = null;
  let geoGrid = null;
  let atmoSys = null;
  let treeStreamer = null;
  let groundLoco = null;
  let loadSeq = 0;
  const mobileMode = isMobileDevice();
  let touchCtl = null;
  let touchManual = null;
  function updateTouchPadVisibility() {
    if (!touchCtl) return;
    const vis = touchManual !== null ? touchManual : (mobileMode && sb.camMode !== 'orbital');
    touchCtl.setTouchPadVisible(vis);
    $('btnMobileTouch')?.classList.toggle('active', vis);
  }

  const sb = {
    source: 'real:1001120',
    seed: 4219,
    camMode: 'drone',          // orbital | drone | ground
    opticalMode: 'standard',   // standard | nvg_sim | thermal_sim
    visualGrade: 'photoreal',  // photoreal | tactical
    layer: 'none',             // none | mobility | geology | slope | canopy | hydrology
    overlayAlpha: 0.65,
    traffic: null,
    overlayRGBA: null,
    zoom: 1,
    showCanopy3D: true,
    showTrees: true,
    showMap: !(mobileMode && window.innerHeight <= 460),
    vertExag: 1.3,
    lastPos: { x: -240, z: 220 },
    lastTargetHit: null,
    lastAtmo: null,
    drill: {
      active: false,
      hideBearing: false,
      arrived: false,
      objX: 0,
      objZ: 0,
      objMgrs: '--',
      bearingDeg: 0,
      distM: 0
    }
  };

  const orbitalCam = { tx: -240, tz: 220, yaw: 0.42, pitch: -0.58, dist: 1650 };
  const droneCam = { x: -240, z: 220, agl: 60, yaw: 0.42, pitch: -0.28 };

  function syncDynamicText() {
    if (!field) return;
    document.title = t('page_title_sandbox');
    $('vHour').textContent = fmtHour(env.state.localHour);
    const s = env.state.seasonIndex;
    $('vSeason').textContent = s < 0.33 ? t('season_dry') : s > 0.67 ? t('season_wet') : t('season_trans');
    $('vExag').textContent = `${sb.vertExag.toFixed(1)}×`;
    $('btnZoom').textContent = `${sb.zoom}×`;
    $('btnZoom').classList.toggle('active', sb.zoom > 1);
    $('btnGrade').textContent = sb.visualGrade === 'tactical' ? t('grade_tactical') : t('grade_photoreal');
    $('btnGrade').classList.toggle('active', sb.visualGrade === 'tactical');
    $('selLayer').value = sb.layer;
    $('btnCanopy3d').classList.toggle('active', sb.showCanopy3D);
    $('btnTrees').classList.toggle('active', sb.showTrees);
    $('btnMapToggle').classList.toggle('active', sb.showMap);
    $('miniMapWrap').classList.toggle('hidden', !sb.showMap);
    $('btnHeadlamp').classList.toggle('active', Boolean(env.state.headlampOn));
    $('btnBlindDrop').classList.toggle('active', sb.drill.active);
    $('btnAudio').textContent = acoustics.isActive() ? t('btn_audio_on') : t('btn_audio');
    $('btnToggleBearing').textContent = sb.drill.hideBearing ? t('sb_show_bearing') : t('sb_hide_bearing');

    const badge = $('provBadge');
    if (field.isSynthetic) {
      badge.className = 'badge b-syn';
      badge.textContent = t('badge_synth');
    } else {
      badge.className = 'badge b-meas';
      badge.textContent = t('badge_meas');
    }

    const srcKeyMap = {
      'real:1001120': 'sb_src_1001120',
      'real:1013596': 'sb_src_1013596',
      'real:996608': 'sb_src_996608',
      'real:989572': 'sb_src_989572',
      'syn:jungle_valley': 'sb_src_syn_jungle',
      'syn:savanna_lavrado': 'sb_src_syn_savanna',
      'syn:mixed_transition': 'sb_src_syn_mixed'
    };
    const srcLabel = srcKeyMap[sb.source] ? t(srcKeyMap[sb.source]) : (field.sectorLabel || field.sectorId);
    $('vpTag').textContent = `${field.isSynthetic ? t('badge_synth') : t('badge_meas')} · ${srcLabel}`;
    $('camHint').textContent = sb.camMode === 'ground'
      ? t('cam_hint_ground')
      : sb.camMode === 'drone'
        ? t('cam_hint_drone')
        : t('cam_hint_orbital');
    $('kvSeed').textContent = field.isSynthetic ? String(sb.seed) : t('val_real');
    $('kvObjMgrs').textContent = sb.drill.active ? sb.drill.objMgrs : '--';
  }

  function rebuildOverlay() {
    if (!field) return;
    const nr = field.nr, nc = field.nc;
    if (!sb.overlayRGBA || sb.overlayRGBA.length !== nr * nr * 4) {
      sb.overlayRGBA = new Uint8Array(nr * nr * 4);
    }
    const overlayRGBA = sb.overlayRGBA;
    const layer = sb.layer;

    if (layer === 'none') {
      overlayRGBA.fill(0);
      renderer.uploadOverlayRGBA(overlayRGBA, nr);
      map2d.updateOverlay(overlayRGBA, nr);
      return;
    }

    if (layer === 'mobility') {
      sb.traffic = computeTrafficabilityGrid(field, geoGrid, env.state, 'dismounted');
    }

    for (let j = 0; j < nr; j++) {
      for (let i = 0; i < nr; i++) {
        const idx = j * nr + i;
        const o = idx * 4;
        let r = 0, g = 0, b = 0, a = 0;

        if (layer === 'mobility' && sb.traffic) {
          const c = sb.traffic.clsGrid[idx];
          if (c === TRAFFIC_CLASS.GO) { r = 48; g = 198; b = 104; a = 195; }
          else if (c === TRAFFIC_CLASS.SLOW) { r = 240; g = 184; b = 64; a = 210; }
          else { r = 224; g = 68; b = 52; a = 225; }
        } else if (layer === 'geology') {
          const u = GEO_UNITS[geoGrid[idx]] || GEO_UNITS[1];
          r = u.colorRgb[0]; g = u.colorRgb[1]; b = u.colorRgb[2]; a = 215;
        } else if (layer === 'slope') {
          const sl = field.slopeDegGrid[idx];
          if (sl < 4) { r = 46; g = 168; b = 96; a = 175; }
          else if (sl < 10) { r = 232; g = 196; b = 72; a = 195; }
          else if (sl < 18) { r = 238; g = 122; b = 46; a = 215; }
          else { r = 218; g = 42; b = 48; a = 235; }
        } else if (layer === 'hydrology') {
          const wet = clamp(field.wetness[idx] * (0.55 + 0.55 * env.state.seasonIndex) + env.state.rainAccumulation * 0.35, 0, 1);
          const dS = field.distToStream[idx];
          if (dS < 12 + env.state.seasonIndex * 14) { r = 36; g = 148; b = 238; a = 220; }
          else if (wet > 0.55) { r = 112; g = 88; b = 52; a = 200; }
          else { r = 56; g = 132; b = 86; a = 120; }
        } else if (layer === 'canopy') {
          const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
          const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
          const chm = field.canopy10M[cj * nc + ci];
          if (chm < 3) { r = 228; g = 204; b = 112; a = 150; }
          else if (chm < 14) { r = 82; g = 188; b = 96; a = 190; }
          else { r = 18; g = 112; b = 54; a = 220; }
        }

        overlayRGBA[o] = r;
        overlayRGBA[o + 1] = g;
        overlayRGBA[o + 2] = b;
        overlayRGBA[o + 3] = a;
      }
    }

    renderer.uploadOverlayRGBA(overlayRGBA, nr);
    map2d.updateOverlay(overlayRGBA, nr);
  }

  function rebuild3DVectors() {
    if (!field) return;
    const pos = [], col = [];
    const surfaceY = (x, z, extra = 0) => {
      const gh = field.groundHeight(x, z);
      const chm = sb.showCanopy3D ? field.canopyHeight(x, z) : 0;
      return gh + (chm >= 1.2 ? chm : 0) + extra;
    };
    const pushSeg = (x0, y0, z0, x1, y1, z1, r, g, b, a = 1) => {
      pos.push(x0, y0, z0, x1, y1, z1);
      col.push(r, g, b, a, r, g, b, a);
    };

    field.roadPolylines.forEach((road) => {
      for (let i = 0; i < road.pts.length - 1; i++) {
        const a = road.pts[i], b = road.pts[i + 1];
        if (Math.abs(a[0]) > field.half || Math.abs(a[1]) > field.half) continue;
        pushSeg(a[0], surfaceY(a[0], a[1], 1.6), a[1], b[0], surfaceY(b[0], b[1], 1.6), b[1], 0.94, 0.77, 0.42);
      }
    });

    if (sb.drill.active) {
      const x = sb.drill.objX, z = sb.drill.objZ;
      const y = field.groundHeight(x, z);
      const top = Math.max(y + 48, surfaceY(x, z, 24));
      pushSeg(x, y, z, x, top, z, 0.24, 0.95, 0.78, 1);
      pushSeg(x - 16, top, z, x + 16, top, z, 0.24, 0.95, 0.78, 1);
      pushSeg(x, top, z - 16, x, top, z + 16, 0.24, 0.95, 0.78, 1);
    }

    renderer.uploadTacticalLines(new Float32Array(pos), new Float32Array(col));
  }

  async function loadTerrainSource(sourceStr, newSeed = false) {
    const seq = ++loadSeq;
    $('loader').classList.remove('hidden');
    if (newSeed) sb.seed = ((sb.seed * 1664525 + 1013904223) >>> 0) % 99999 + 100;
    sb.source = sourceStr;

    const [kind, id] = sourceStr.split(':');
    const loaded = kind === 'real'
      ? await loadRealSector(id)
      : generateSyntheticTerrain({ preset: id, seed: sb.seed });
    if (seq !== loadSeq) return;

    field = loaded;
    geoGrid = buildGeologyGrid(field);
    sb.traffic = null;
    atmoSys = createAtmosphereSystem(field.area.lat, field.area.lon);
    treeStreamer = createBiomeTreeStreamer(field);
    const spawn = treeStreamer.findClearSpawn(-240, 220);
    sb.lastPos = { x: spawn.x, z: spawn.z };
    groundLoco = createLocomotionController(field, spawn.x, spawn.z);
    groundLoco.state.yaw = 0.42;
    groundLoco.state.pitch = -0.04;
    sb.lastAtmo = atmoSys.evaluate(0.016, env.state, field.surfaceCondition(spawn.x, spawn.z, env.state), 60);

    renderer.uploadField(field);
    map2d.buildBaseImage(field);

    sb.drill.active = false;
    sb.drill.arrived = false;
    droneCam.x = spawn.x; droneCam.z = spawn.z; droneCam.agl = 60;
    orbitalCam.tx = spawn.x; orbitalCam.tz = spawn.z;

    rebuildOverlay();
    rebuild3DVectors();
    if (sb.showTrees) {
      const initBatch = treeStreamer.streamAround(spawn.x, spawn.z, env.state, true);
      renderer.uploadTreeData(initBatch);
    }

    $('loader').classList.add('hidden');
    syncDynamicText();
  }

  const setoresValidos = ['1001120', '1013596', '996608', '989572'];
  const setorUrl = qs.get('setor');
  const fonteInicial = (setorUrl && setoresValidos.includes(setorUrl)) ? ('real:' + setorUrl) : 'real:1001120';
  if ($('selTerrain')) $('selTerrain').value = fonteInicial;
  await loadTerrainSource(fonteInicial);

  function getActiveCamera() {
    if (sb.camMode === 'ground') {
      const s = groundLoco.state;
      return { eyeX: s.x, eyeY: s.y * sb.vertExag + s.bobY, eyeZ: s.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll };
    }
    if (sb.camMode === 'drone') {
      const gh = field.groundHeight(droneCam.x, droneCam.z);
      const minClear = (sb.showCanopy3D ? field.canopyHeight(droneCam.x, droneCam.z) + 4 : 6);
      const effAgl = Math.max(droneCam.agl, minClear);
      return { eyeX: droneCam.x, eyeY: (gh + effAgl) * sb.vertExag, eyeZ: droneCam.z, yaw: droneCam.yaw, pitch: droneCam.pitch, roll: 0 };
    }
    const cp = Math.cos(orbitalCam.pitch), sp = Math.sin(orbitalCam.pitch);
    const sy = Math.sin(orbitalCam.yaw), cy = Math.cos(orbitalCam.yaw);
    const ty = field.groundHeight(orbitalCam.tx, orbitalCam.tz) * sb.vertExag;
    return {
      eyeX: orbitalCam.tx + sy * cp * orbitalCam.dist,
      eyeY: Math.max(ty + 18, ty - sp * orbitalCam.dist),
      eyeZ: orbitalCam.tz + cy * cp * orbitalCam.dist,
      yaw: orbitalCam.yaw,
      pitch: orbitalCam.pitch,
      roll: 0
    };
  }

  function setCameraMode(mode, px = null, pz = null) {
    const cur = sb.camMode === 'ground'
      ? { x: groundLoco.state.x, z: groundLoco.state.z }
      : sb.camMode === 'drone'
        ? { x: droneCam.x, z: droneCam.z }
        : { x: orbitalCam.tx, z: orbitalCam.tz };
    sb.lastPos = cur;

    const tx = clamp(px ?? cur.x, -field.half + 20, field.half - 20);
    const tz = clamp(pz ?? cur.z, -field.half + 20, field.half - 20);

    sb.camMode = mode;
    $('selCamMode').value = mode;
    if (mode === 'ground') {
      const clear = treeStreamer.findClearSpawn(tx, tz);
      groundLoco.teleport(clear.x, clear.z, 1.7, groundLoco.state.yaw, -0.04);
      droneCam.x = clear.x; droneCam.z = clear.z;
      orbitalCam.tx = clear.x; orbitalCam.tz = clear.z;
    } else if (mode === 'drone') {
      droneCam.x = tx;
      droneCam.z = tz;
      orbitalCam.tx = tx;
      orbitalCam.tz = tz;
    } else {
      orbitalCam.tx = tx;
      orbitalCam.tz = tz;
    }
    treeStreamer.invalidate();
    updateTouchPadVisibility();
    syncDynamicText();
  }

  function startBlindDrop() {
    const pickDryPoint = () => {
      for (let k = 0; k < 40; k++) {
        const rx = (Math.random() - 0.5) * 2600;
        const rz = (Math.random() - 0.5) * 2600;
        if (field.baseLandClass(rx, rz) !== 3) return [rx, rz];
      }
      return [-240, 220];
    };
    const [rawSx, rawSz] = pickDryPoint();
    const spawn = treeStreamer.findClearSpawn(rawSx, rawSz);
    let ox = spawn.x + 520, oz = spawn.z - 320;
    for (let k = 0; k < 24; k++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 480 + Math.random() * 450;
      const cx = clamp(spawn.x + Math.cos(ang) * dist, -1750, 1750);
      const cz = clamp(spawn.z + Math.sin(ang) * dist, -1750, 1750);
      if (field.baseLandClass(cx, cz) !== 3) { ox = cx; oz = cz; break; }
    }

    const gObj = field.toGeo(ox, oz);
    sb.drill.active = true;
    sb.drill.arrived = false;
    sb.drill.objX = ox;
    sb.drill.objZ = oz;
    sb.drill.objMgrs = gObj.mgrs;
    sb.showMap = false; // Blind navigation start!
    rebuild3DVectors();
    setCameraMode(sb.camMode === 'orbital' ? 'ground' : sb.camMode, spawn.x, spawn.z);
    syncDynamicText();
  }

  // ---- Event Listeners ----
  $('selLang').addEventListener('change', (e) => {
    i18n.setLang(e.target.value);
    i18n.applyDom();
    syncDynamicText();
  });
  $('selTerrain').addEventListener('change', (e) => loadTerrainSource(e.target.value, false));
  $('btnNewSeed').addEventListener('click', () => {
    if (!sb.source.startsWith('syn:')) {
      $('selTerrain').value = 'syn:jungle_valley';
      loadTerrainSource('syn:jungle_valley', true);
    } else {
      loadTerrainSource(sb.source, true);
    }
  });
  $('selCamMode').addEventListener('change', (e) => setCameraMode(e.target.value));
  $('selOptical').addEventListener('change', (e) => { sb.opticalMode = e.target.value; });
  $('selLayer').addEventListener('change', (e) => { sb.layer = e.target.value; rebuildOverlay(); syncDynamicText(); });
  $('btnZoom').addEventListener('click', () => { sb.zoom = sb.zoom === 1 ? 4 : sb.zoom === 4 ? 8 : 1; syncDynamicText(); });
  $('btnGrade').addEventListener('click', () => {
    sb.visualGrade = sb.visualGrade === 'photoreal' ? 'tactical' : 'photoreal';
    if (sb.visualGrade === 'tactical' && sb.layer === 'none') {
      sb.layer = 'mobility';
      rebuildOverlay();
    }
    syncDynamicText();
  });
  $('btnCanopy3d').addEventListener('click', () => { sb.showCanopy3D = !sb.showCanopy3D; rebuild3DVectors(); syncDynamicText(); });
  $('btnTrees').addEventListener('click', () => { sb.showTrees = !sb.showTrees; treeStreamer.invalidate(); syncDynamicText(); });
  $('btnMapToggle').addEventListener('click', () => { sb.showMap = !sb.showMap; syncDynamicText(); });

  // Exploration Presets
  $('btnPreOpt3').addEventListener('click', () => {
    sb.showTrees = false;
    sb.showCanopy3D = true;
    sb.visualGrade = 'photoreal';
    setCameraMode('drone');
  });
  $('btnPreJungle').addEventListener('click', async () => {
    $('selTerrain').value = 'real:1001120';
    if (sb.source !== 'real:1001120') await loadTerrainSource('real:1001120');
    sb.showTrees = true;
    sb.showCanopy3D = true;
    sb.visualGrade = 'photoreal';
    setCameraMode('ground', -240, 220);
  });
  $('btnPreSavanna').addEventListener('click', async () => {
    $('selTerrain').value = 'real:996608';
    if (sb.source !== 'real:996608') await loadTerrainSource('real:996608');
    sb.showTrees = true;
    sb.showCanopy3D = true;
    sb.visualGrade = 'photoreal';
    setCameraMode('drone', 0, 0);
  });
  $('btnPreTactical').addEventListener('click', () => {
    sb.visualGrade = 'tactical';
    if (sb.layer === 'none') {
      sb.layer = 'mobility';
      rebuildOverlay();
    }
    syncDynamicText();
  });

  $('btnBlindDrop').addEventListener('click', startBlindDrop);
  $('btnToggleBearing').addEventListener('click', () => {
    sb.drill.hideBearing = !sb.drill.hideBearing;
    syncDynamicText();
  });

  document.querySelectorAll('[data-weather]').forEach((btn) => {
    btn.addEventListener('click', () => {
      env.applyWeatherPreset(btn.dataset.weather);
      document.querySelectorAll('[data-weather]').forEach((b) => b.classList.toggle('active', b === btn));
      $('slHour').value = String(env.state.localHour);
      if (sb.layer === 'mobility' || sb.layer === 'hydrology') rebuildOverlay();
      syncDynamicText();
    });
  });
  $('slHour').addEventListener('input', (e) => { env.state.localHour = parseFloat(e.target.value); syncDynamicText(); });
  $('slSeason').addEventListener('input', (e) => {
    env.setSeasonIndex(parseFloat(e.target.value) / 100);
    if (sb.layer === 'mobility' || sb.layer === 'hydrology') rebuildOverlay();
    syncDynamicText();
  });
  $('slExag').addEventListener('input', (e) => { sb.vertExag = parseFloat(e.target.value); syncDynamicText(); });
  $('btnHeadlamp').addEventListener('click', () => { env.state.headlampOn = !env.state.headlampOn; syncDynamicText(); });
  $('btnAudio').addEventListener('click', () => { acoustics.toggle(); $('btnAudio').classList.toggle('active', acoustics.isActive()); syncDynamicText(); });

  // Input Controls
  const keys = Object.create(null);
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === 'z' && !e.repeat) $('btnZoom').click();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  let pinchAccum = 0;
  touchCtl = attachIbglTouchControls({
    glCanvas,
    touchPadEl: $('ibglTouchPad'),
    joyBaseEl: $('ibglJoyBase'),
    joyKnobEl: $('ibglJoyKnob'),
    btnUpEl: $('ibglBtnUp'),
    btnDownEl: $('ibglBtnDown'),
    btnZoomEl: $('ibglBtnZoom'),
    btnBoostEl: $('ibglBtnBoost'),
    onLook(dx, dy) {
      const sens = sb.zoom === 8 ? 0.25 : sb.zoom === 4 ? 0.5 : 1.0;
      if (sb.camMode === 'ground') {
        groundLoco.state.yaw -= dx * 0.004 * sens;
        groundLoco.state.pitch = clamp(groundLoco.state.pitch - dy * 0.0035 * sens, -1.4, 1.3);
      } else if (sb.camMode === 'drone') {
        droneCam.yaw -= dx * 0.0045 * sens;
        droneCam.pitch = clamp(droneCam.pitch - dy * 0.004 * sens, -1.45, 0.45);
      } else {
        orbitalCam.yaw -= dx * 0.005 * sens;
        orbitalCam.pitch = clamp(orbitalCam.pitch - dy * 0.0045 * sens, -1.48, -0.10);
      }
    },
    onPan(dx, dy) {
      if (sb.camMode !== 'orbital') return;
      const sy = Math.sin(orbitalCam.yaw), cy = Math.cos(orbitalCam.yaw);
      const scale = orbitalCam.dist * 0.0014;
      orbitalCam.tx = clamp(orbitalCam.tx - (cy * dx - sy * dy) * scale, -field.half, field.half);
      orbitalCam.tz = clamp(orbitalCam.tz - (-sy * dx - cy * dy) * scale, -field.half, field.half);
    },
    onPinch(ddist, ratio) {
      if (sb.camMode === 'orbital') {
        orbitalCam.dist = clamp(orbitalCam.dist / clamp(ratio, 0.75, 1.35), 55, 5200);
      } else if (sb.camMode === 'drone') {
        droneCam.agl = clamp(droneCam.agl - ddist * 0.35, 18, 240);
      } else {
        pinchAccum += ddist;
        if (pinchAccum > 38) {
          sb.zoom = sb.zoom === 1 ? 4 : 8;
          pinchAccum = 0;
          syncDynamicText();
        } else if (pinchAccum < -38) {
          sb.zoom = sb.zoom === 8 ? 4 : 1;
          pinchAccum = 0;
          syncDynamicText();
        }
      }
    },
    onZoomToggle() { $('btnZoom').click(); }
  });
  updateTouchPadVisibility();
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
  });

  // Mobile Side Panel Drawer & Touch Pad Toggle
  const sideEl = $('sidePanel');
  const backdropEl = $('drawerBackdrop');
  function closeMobileDrawer() {
    sideEl?.classList.remove('drawer-open');
    backdropEl?.classList.remove('open');
    $('btnMobilePanel')?.classList.remove('active');
  }
  $('btnMobilePanel')?.addEventListener('click', () => {
    const opening = !sideEl?.classList.contains('drawer-open');
    if (opening) {
      sideEl?.classList.add('drawer-open');
      backdropEl?.classList.add('open');
      $('btnMobilePanel')?.classList.add('active');
    } else {
      closeMobileDrawer();
    }
  });
  $('btnMobileTouch')?.addEventListener('click', () => {
    touchManual = !touchCtl.isTouchPadVisible();
    updateTouchPadVisibility();
  });
  $('btnSideClose')?.addEventListener('click', closeMobileDrawer);
  backdropEl?.addEventListener('click', closeMobileDrawer);
  window.addEventListener('resize', () => {
    renderer.resize();
    opticsHud.resize();
  });
  glCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (sb.camMode === 'orbital') {
      orbitalCam.dist = clamp(orbitalCam.dist * Math.exp(e.deltaY * 0.0012), 55, 5200);
    } else if (sb.camMode === 'drone') {
      droneCam.agl = clamp(droneCam.agl + e.deltaY * 0.08, 18, 240);
    } else if (sb.camMode === 'ground') {
      sb.zoom = e.deltaY < 0 ? (sb.zoom === 1 ? 4 : 8) : (sb.zoom === 8 ? 4 : 1);
      syncDynamicText();
    }
  }, { passive: false });

  mapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
  mapCanvas.addEventListener('pointerdown', (e) => {
    if (!field) return;
    const pt = map2d.clientToWorld(e.clientX, e.clientY, field);
    if (!pt) return;
    if (sb.camMode === 'orbital') {
      orbitalCam.tx = pt.x; orbitalCam.tz = pt.z;
    } else if (sb.camMode === 'drone') {
      droneCam.x = pt.x; droneCam.z = pt.z;
    } else {
      const clear = treeStreamer.findClearSpawn(pt.x, pt.z);
      groundLoco.teleport(clear.x, clear.z, 1.7, groundLoco.state.yaw, -0.04);
    }
    treeStreamer.invalidate();
    updateTouchPadVisibility();
    syncDynamicText();
  });

  // Main Loop
  let lastT = performance.now();
  let fpsCount = 0, fpsTimer = lastT, fpsVal = 60, hudTimer = 0, rayTimer = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    env.step(dt);

    const tAxes = touchCtl ? touchCtl.getAxes() : { fwd: 0, right: 0, up: 0, boost: false };
    const fwd = clamp((keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) + tAxes.fwd, -1, 1);
    const right = clamp((keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + tAxes.right, -1, 1);
    const upIn = clamp((keys.e ? 1 : 0) - (keys.q ? 1 : 0) + tAxes.up, -1, 1);
    const boost = Boolean(keys.shift || tAxes.boost);
    if (sb.camMode === 'ground') {
      groundLoco.step(dt, { forward: fwd, right, up: 0, run: boost }, env.state);
    } else if (sb.camMode === 'drone') {
      const spd = (boost ? 85 : 34) * dt;
      const sy = Math.sin(droneCam.yaw), cy = Math.cos(droneCam.yaw);
      droneCam.x = clamp(droneCam.x + (-sy * fwd + cy * right) * spd, -field.half + 20, field.half - 20);
      droneCam.z = clamp(droneCam.z + (-cy * fwd - sy * right) * spd, -field.half + 20, field.half - 20);
      if (upIn !== 0) droneCam.agl = clamp(droneCam.agl + upIn * 36 * dt, 18, 240);
    } else if (fwd !== 0 || right !== 0) {
      const spd = orbitalCam.dist * 0.55 * dt * (boost ? 2.0 : 1.0);
      const sy = Math.sin(orbitalCam.yaw), cy = Math.cos(orbitalCam.yaw);
      orbitalCam.tx = clamp(orbitalCam.tx + (-sy * fwd + cy * right) * spd, -field.half, field.half);
      orbitalCam.tz = clamp(orbitalCam.tz + (-cy * fwd - sy * right) * spd, -field.half, field.half);
    }

    const cam = getActiveCamera();
    field._vertExag = sb.vertExag;
    const surf = field.surfaceCondition(cam.eyeX, cam.eyeZ, env.state);
    sb.lastAtmo = atmoSys.evaluate(dt, env.state, surf, sb.camMode === 'ground' ? groundLoco.state.agl : 80);

    const streamVec = field.nearestStreamVector(cam.eyeX, cam.eyeZ);
    acoustics.update(dt, {
      envState: env.state,
      atmo: sb.lastAtmo,
      loco: sb.camMode === 'ground' ? groundLoco.state : { yaw: cam.yaw, agl: 60, speed: 0, brushContact: 0, stepTriggered: false, surface: surf },
      streamVec,
      ecoSummary: { chorusLevel: 0.6, birdChorus: 0.5, cicadaChorus: 0.2, frogChorus: 0.2 }
    });

    if (sb.showTrees) {
      const camAgl = cam.eyeY / Math.max(0.5, sb.vertExag) - field.groundHeight(cam.eyeX, cam.eyeZ);
      if (camAgl < 480) {
        const batch = treeStreamer.streamAround(cam.eyeX, cam.eyeZ, env.state);
        if (batch.dirty) renderer.uploadTreeData(batch);
      }
    }

    // Update Blind-Navigation Drill telemetry
    if (sb.drill.active) {
      const dx = sb.drill.objX - cam.eyeX;
      const dz = sb.drill.objZ - cam.eyeZ;
      sb.drill.distM = Math.hypot(dx, dz);
      // Forward is (-sin(yaw), -cos(yaw)): North (0, -1) = 0 deg, East (1, 0) = 90 deg
      sb.drill.bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
      if (sb.drill.distM <= 35) sb.drill.arrived = true;
    }

    const activeAlpha = sb.layer === 'none' ? 0 : sb.overlayAlpha;
    const rStats = renderer.render({
      field,
      cam,
      envState: env.state,
      atmo: sb.lastAtmo,
      opts: {
        overlayAlpha: activeAlpha,
        showContours: true,
        showGrid: true,
        showCanopy3D: sb.showCanopy3D,
        showTrees: sb.showTrees,
        showCbersBox: Boolean(field.cbersImg),
        vertExag: sb.vertExag,
        opticalMode: sb.opticalMode,
        visualGrade: sb.visualGrade,
        fovDeg: sb.zoom === 8 ? 9 : sb.zoom === 4 ? 18 : 56,
        camMode: sb.camMode,
        playerPos: [groundLoco.state.x, groundLoco.state.y, groundLoco.state.z]
      }
    });

    if (now - rayTimer >= 95) {
      rayTimer = now;
      const skipR = sb.showTrees ? (sb.camMode === 'ground' ? 88 : sb.camMode === 'drone' ? 100 : 0) : 0;
      sb.lastTargetHit = renderer.raycastCenter(field, sb.vertExag, sb.showCanopy3D, skipR);
    }

    opticsHud.draw({
      cam,
      mode: sb.camMode,
      opticalMode: sb.opticalMode,
      zoom: sb.zoom,
      visualGrade: sb.visualGrade,
      loco: sb.camMode === 'ground' ? groundLoco.state : null,
      atmo: sb.lastAtmo,
      envState: env.state,
      field,
      targetHit: sb.lastTargetHit,
      showTrees: sb.showTrees,
      showCanopy3D: sb.showCanopy3D,
      isSynthetic: Boolean(field.isSynthetic),
      t,
      drill: sb.drill.active ? sb.drill : null
    });

    if (sb.showMap) {
      map2d.draw({
        field,
        state: {
          layer: sb.layer === 'none' ? 'cbers_sat' : sb.layer,
          overlayAlpha: activeAlpha,
          showContours: true,
          showGrid: true,
          cam,
          waypoints: sb.drill.active ? [{ x: sb.drill.objX, z: sb.drill.objZ }] : null
        },
        t
      });
    }

    fpsCount++;
    if (now - fpsTimer >= 500) {
      fpsVal = (fpsCount * 1000) / (now - fpsTimer);
      fpsCount = 0;
      fpsTimer = now;
    }
    if (now - hudTimer >= 250) {
      hudTimer = now;
      $('perfTag').textContent = `${fpsVal.toFixed(0)} FPS · ${rStats.draws} ${t('perf_draws')}`;
      const geo = field.toGeo(cam.eyeX, cam.eyeZ);
      const elevM = field.elevationASL(cam.eyeX, cam.eyeZ);
      $('coordStrip').textContent = `MGRS ${geo.mgrs} · ${t('strip_elev').toUpperCase()} ${elevM.toFixed(1)}m · ${t('strip_chm').toUpperCase()} ${surf.canopyHeight.toFixed(1)}m`;
      const bioKey = surf.cls === 0 ? 'biome_mata' : surf.cls === 1 ? 'biome_lavrado' : surf.cls === 2 ? 'biome_vereda' : 'biome_water';
      $('kvBiome').textContent = t(bioKey);
      const cnt = treeStreamer.getLastBatch().countsByBiome;
      $('kvTrees').textContent = sb.showTrees ? `${cnt.jungle}/${cnt.savanna}/${cnt.palm}` : t('trees_off_opt3');
      $('kvObjDist').textContent = sb.drill.active ? (sb.drill.arrived ? t('hud_arrived') : `${Math.round(sb.drill.distM)} m`) : '--';
    }
  }

  const btnLancar = $('btnLancarMissaoFPS');
  if (btnLancar) {
    btnLancar.addEventListener('click', () => {
      const climaMap = {
        dry_clear: 'limpo',
        humid_mist: 'nublado',
        tropical_shower: 'chuva_tropical',
        heavy_squall: 'tempestade',
        night_rain: 'tempestade'
      };
      const regiaoId = (sb.source && sb.source.startsWith('real:')) ? sb.source.slice(5) : '1013596';
      const spRaw = sb.lastPos || { x: 0, z: 0 };
      const obj = sb.drill && sb.drill.active
        ? { x: clamp(sb.drill.objX || 0, -620, 620), z: clamp(sb.drill.objZ || 0, -620, 620), mgrs: sb.drill.objMgrs }
        : null;
      const wId = env.state.weatherPreset || 'humid_mist';
      const plano = {
        origem: 'ibgl_sandbox',
        regiaoId,
        clima: climaMap[wId] || 'dinamico',
        hora: env.state.localHour,
        spawnX: Math.round(clamp(spRaw.x || 0, -580, 580)),
        spawnZ: Math.round(clamp(spRaw.z || 0, -580, 580)),
        alvoX: obj ? Math.round(obj.x) : null,
        alvoZ: obj ? Math.round(obj.z) : null,
        alvoMgrs: obj ? obj.mgrs : null,
        resumo: 'IBGL-Sandbox · Setor ' + regiaoId + ' · ' + fmtHour(env.state.localHour) + ' · ' + wId,
        timestamp: Date.now()
      };
      try { localStorage.setItem('guardiao_rr_plano_ibgl', JSON.stringify(plano)); } catch (e) {}
      location.href = '../mundo_v2/jogo.html?id=' + encodeURIComponent(regiaoId) + '&plano=ibgl&auto=1';
    });
  }

  window.__ibglSandbox = { getField: () => field, sb, treeStreamer, env, i18n, startBlindDrop, loadTerrainSource };
  requestAnimationFrame(frame);
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById('loaderMsg');
  if (el) el.textContent = 'Error loading Playground: ' + (err && err.message ? err.message : err);
});
