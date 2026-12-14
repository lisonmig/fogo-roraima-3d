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
import { generateSyntheticTerrain as _unusedGen } from './terrain_synth.js';
import { GEO_UNITS, buildGeologyGrid } from './geology.js';
import { TRAFFIC_CLASS, computeTrafficabilityGrid } from './mobility.js';
import { isMobileDevice, attachIbglTouchControls, createOrbitalMapController, bindFloatingMapControls } from './mobile_touch.js';
import { RORAIMA_SECTORS, loadRealSector, generateSyntheticTerrain } from './terrain_synth.js';
import {
  RORAIMA_MUNICIPALITIES,
  RORAIMA_LANDMARKS,
  loadRoraimaMacroField,
  loadRoraimaSectorAt,
  loadStatePassives,
  extractPassivesForSector,
  rasterizePassivesOverlay,
  findMunicipalityAt
} from './roraima_state.js';
import { createRoraimaAtlasModal } from './roraima_atlas_ui.js';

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
    navigator.serviceWorker.register('../sw_app.js').catch(() => {});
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

  const orbCtl = createOrbitalMapController({ tx: -240, tz: 220, yaw: 0.08, pitch: -0.78, dist: 1650 });
  const orbitalCam = orbCtl.cam;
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
    const backOps = document.querySelector('a[href^="index.html"]');
    if (backOps) {
      if (field.isStateMacro) backOps.href = 'index.html?setor=state:roraima';
      else if (field.sectorId && !field.sectorId.startsWith('rr:') && !field.isSynthetic) backOps.href = `index.html?setor=${encodeURIComponent(field.sectorId)}`;
      else if (!field.isSynthetic) backOps.href = `index.html?lat=${field.area.lat.toFixed(4)}&lon=${field.area.lon.toFixed(4)}&nome=${encodeURIComponent(field.municipality || 'Roraima')}`;
      else backOps.href = 'index.html';
    }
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

    if (layer === 'passivos') {
      const ovSize = field.isStateMacro ? 1024 : 512;
      sb.overlayRGBA = rasterizePassivesOverlay(field, null, ovSize);
      renderer.uploadOverlayRGBA(sb.overlayRGBA, ovSize);
      map2d.updateOverlay(sb.overlayRGBA, ovSize);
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

    if (Array.isArray(field.municipalityPolylines)) {
      field.municipalityPolylines.forEach((mp) => {
        const pts = mp.pts || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          pushSeg(a[0], surfaceY(a[0], a[1], 35), a[1], b[0], surfaceY(b[0], b[1], 35), b[1], 0.45, 0.94, 0.68, 0.9);
        }
      });
    }

    if (sb.drill.active) {
      const x = sb.drill.objX, z = sb.drill.objZ;
      const y = field.groundHeight(x, z);
      const top = Math.max(y + 48, surfaceY(x, z, 24));
      pushSeg(x, y, z, x, top, z, 0.24, 0.95, 0.78, 1);
      pushSeg(x - 16, top, z, x + 16, top, z, 0.24, 0.95, 0.78, 1);
      pushSeg(x, top, z - 16, x, top, z + 16, 0.24, 0.95, 0.78, 1);
    }

    if (field.passives) {
      const hOff = field.isStateMacro ? 65 : 2.5;
      const ringAlpha = field.isStateMacro ? 0.50 : 0.85;
      const drawRings3D = (list, r, g, b, step = 1) => {
        if (!Array.isArray(list)) return;
        for (let k = 0; k < list.length; k++) {
          const pts = list[k].pts;
          if (!pts || pts.length < 3) continue;
          for (let i = 0; i < pts.length; i += step) {
            const p0 = pts[i], p1 = pts[(i + step) % pts.length];
            pushSeg(p0[0], surfaceY(p0[0], p0[1], hOff), p0[1], p1[0], surfaceY(p1[0], p1[1], hOff), p1[1], r, g, b, ringAlpha);
          }
        }
      };
      drawRings3D(field.passives.inpeRings, 1.0, 0.32, 0.22, field.isStateMacro ? 2 : 1);
      drawRings3D(field.passives.deterRings, 0.92, 0.40, 1.0, field.isStateMacro ? 2 : 1);
      if (!field.isStateMacro) drawRings3D(field.passives.queimRings, 1.0, 0.60, 0.26, 1);
    }

    renderer.uploadTacticalLines(new Float32Array(pos), new Float32Array(col));
  }

  let pendingDropPt = { lat: 2.8208, lon: -60.6720, name: 'Boa Vista' };
  let pendingCamAfterLoad = null;

  function populateTerrainSelector() {
    const sel = $('selTerrain');
    if (!sel) return;
    sel.innerHTML = '';

    const ogState = document.createElement('optgroup');
    ogState.label = '🌎 Visão Estadual';
    const oSt = document.createElement('option');
    oSt.value = 'state:roraima';
    oSt.textContent = '🏔 Roraima Inteira (Macro 3D · 15 Mun.)';
    ogState.appendChild(oSt);
    sel.appendChild(ogState);

    const ogReal = document.createElement('optgroup');
    ogReal.label = '🛰 Setores HD Locais (4×4 km)';
    RORAIMA_SECTORS.forEach((s) => {
      const o = document.createElement('option');
      o.value = `real:${s.id}`;
      o.textContent = `Real · ${s.name}`;
      ogReal.appendChild(o);
    });
    sel.appendChild(ogReal);

    const ogMun = document.createElement('optgroup');
    ogMun.label = '📍 Todos os 15 Municípios de Roraima';
    RORAIMA_MUNICIPALITIES.forEach((m) => {
      const o = document.createElement('option');
      o.value = `mun:${m.id}`;
      o.textContent = `${m.name} (${m.biome})`;
      ogMun.appendChild(o);
    });
    sel.appendChild(ogMun);

    const ogLm = document.createElement('optgroup');
    ogLm.label = '⛰ Marcos Naturais & Fronteiras';
    RORAIMA_LANDMARKS.forEach((lm) => {
      const o = document.createElement('option');
      o.value = `lm:${lm.id}`;
      o.textContent = lm.name;
      ogLm.appendChild(o);
    });
    sel.appendChild(ogLm);

    const ogSyn = document.createElement('optgroup');
    ogSyn.label = '🎲 Terrenos Sintéticos Desconhecidos';
    [
      ['syn:jungle_valley', 'Synthetic · Unknown Jungle Valley'],
      ['syn:savanna_lavrado', 'Synthetic · Unknown Savanna (Lavrado)'],
      ['syn:mixed_transition', 'Synthetic · Unknown Mixed Riverine']
    ].forEach(([val, lbl]) => {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = lbl;
      ogSyn.appendChild(o);
    });
    sel.appendChild(ogSyn);

    const oCust = document.createElement('option');
    oCust.value = 'custom';
    oCust.textContent = '📌 Ponto Customizado RR (4×4 km)';
    oCust.hidden = true;
    sel.appendChild(oCust);
  }
  populateTerrainSelector();

  const atlasModal = createRoraimaAtlasModal({
    onSelectMacro: () => loadTerrainSource('state:roraima', false),
    onSelectBundled: (s) => loadTerrainSource(`real:${s.id}`, false),
    onSelectPoint: (pt) => loadTerrainSource(`rr:${pt.lat.toFixed(4)},${pt.lon.toFixed(4)}|${pt.name || ''}`, false),
    onInvestigateFps: (pt) => launchFpsAt({
      lat: pt.lat,
      lon: pt.lon,
      name: pt.name || pt.mun || 'Roraima',
      summary: pt.summary || null
    })
  });

  async function loadTerrainSource(sourceStr, newSeed = false) {
    const seq = ++loadSeq;
    $('loader').classList.remove('hidden');
    $('macroDropBar')?.classList.add('hidden');
    if (newSeed) sb.seed = ((sb.seed * 1664525 + 1013904223) >>> 0) % 99999 + 100;
    sb.source = sourceStr;

    const colon = sourceStr.indexOf(':');
    const kind = colon >= 0 ? sourceStr.slice(0, colon) : sourceStr;
    const rest = colon >= 0 ? sourceStr.slice(colon + 1) : '';

    let loaded;
    if (sourceStr === 'state:roraima') {
      loaded = await loadRoraimaMacroField();
    } else if (kind === 'real') {
      loaded = await loadRealSector(rest);
    } else if (kind === 'mun') {
      const m = RORAIMA_MUNICIPALITIES.find((x) => x.id === rest || x.name.toLowerCase() === rest.toLowerCase()) || RORAIMA_MUNICIPALITIES[2];
      loaded = await loadRoraimaSectorAt({ lat: m.lat, lon: m.lon, name: m.name });
    } else if (kind === 'lm') {
      const lm = RORAIMA_LANDMARKS.find((x) => x.id === rest) || RORAIMA_LANDMARKS[0];
      loaded = await loadRoraimaSectorAt({ lat: lm.lat, lon: lm.lon, name: lm.name.split(' (')[0] });
    } else if (kind === 'rr') {
      const [coordsPart, customName = ''] = rest.split('|');
      const [latS, lonS] = coordsPart.split(',');
      loaded = await loadRoraimaSectorAt({ lat: parseFloat(latS), lon: parseFloat(lonS), name: customName });
    } else {
      loaded = generateSyntheticTerrain({ preset: rest, seed: sb.seed });
    }
    if (seq !== loadSeq) return;
    if (loaded && !loaded.passives && !loaded.isSynthetic) {
      const pd = await loadStatePassives().catch(() => null);
      if (pd) loaded.passives = extractPassivesForSector(pd, loaded.area.lat, loaded.area.lon, loaded.L);
    }

    field = loaded;
    geoGrid = buildGeologyGrid(field);
    sb.traffic = null;
    atmoSys = createAtmosphereSystem(field.area.lat, field.area.lon);
    treeStreamer = createBiomeTreeStreamer(field);
    const spawn = field.isStateMacro ? { x: 0, z: 0 } : treeStreamer.findClearSpawn(-240, 220);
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
    orbCtl.reset({
      tx: spawn.x,
      tz: spawn.z,
      yaw: 0.08,
      pitch: field.isStateMacro ? -0.82 : -0.68,
      dist: field.isStateMacro ? field.L * 0.46 : 1650,
      immediate: true
    });

    if (field.isStateMacro) {
      sb.camMode = 'orbital';
      $('selCamMode').value = 'orbital';
      if (sb.layer === 'none') sb.layer = 'passivos';
    } else if (pendingCamAfterLoad) {
      sb.camMode = pendingCamAfterLoad;
      $('selCamMode').value = pendingCamAfterLoad;
      pendingCamAfterLoad = null;
    }

    if ($('selTerrain')) {
      $('selTerrain').value = $('selTerrain').querySelector(`option[value="${sourceStr}"]`) ? sourceStr : 'custom';
    }

    rebuildOverlay();
    rebuild3DVectors();
    if (sb.showTrees && !field.isStateMacro) {
      const initBatch = treeStreamer.streamAround(spawn.x, spawn.z, env.state, true);
      renderer.uploadTreeData(initBatch);
    }

    atlasModal.updateActiveMarker(field.area.lat, field.area.lon);
    updateTouchPadVisibility();
    $('loader').classList.add('hidden');
    syncDynamicText();
  }

  const setoresValidos = RORAIMA_SECTORS.map((s) => s.id);
  const setorUrl = qs.get('setor');
  const munUrl = qs.get('mun');
  const latUrl = parseFloat(qs.get('lat'));
  const lonUrl = parseFloat(qs.get('lon'));
  let fonteInicial = 'real:1001120';
  if (setorUrl) {
    fonteInicial = setorUrl.includes(':') ? setorUrl : (setoresValidos.includes(setorUrl) ? `real:${setorUrl}` : 'real:1001120');
  } else if (munUrl) {
    const mFound = RORAIMA_MUNICIPALITIES.find((m) => m.id === munUrl || m.name.toLowerCase() === munUrl.toLowerCase());
    if (mFound) fonteInicial = `mun:${mFound.id}`;
  } else if (Number.isFinite(latUrl) && Number.isFinite(lonUrl)) {
    fonteInicial = `rr:${latUrl.toFixed(4)},${lonUrl.toFixed(4)}|${qs.get('nome') || ''}`;
  }
  if ($('selTerrain')) $('selTerrain').value = fonteInicial;
  await loadTerrainSource(fonteInicial);

  function getActiveCamera() {
    const effExag = sb.vertExag * (field.macroVertBoost || 1.0);
    if (sb.camMode === 'ground') {
      const s = groundLoco.state;
      return { eyeX: s.x, eyeY: s.y * effExag + s.bobY, eyeZ: s.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll };
    }
    if (sb.camMode === 'drone') {
      const gh = field.groundHeight(droneCam.x, droneCam.z);
      const minClear = (sb.showCanopy3D ? field.canopyHeight(droneCam.x, droneCam.z) + 4 : 6);
      const effAgl = Math.max(droneCam.agl, minClear);
      return { eyeX: droneCam.x, eyeY: (gh + effAgl) * effExag, eyeZ: droneCam.z, yaw: droneCam.yaw, pitch: droneCam.pitch, roll: 0 };
    }
    const cp = Math.cos(orbitalCam.pitch), sp = Math.sin(orbitalCam.pitch);
    const sy = Math.sin(orbitalCam.yaw), cy = Math.cos(orbitalCam.yaw);
    const ty = field.groundHeight(orbitalCam.tx, orbitalCam.tz) * effExag;
    return {
      eyeX: orbitalCam.tx + sy * cp * orbitalCam.dist,
      eyeY: Math.max(ty + (field.isStateMacro ? 2500 : 18), ty - sp * orbitalCam.dist),
      eyeZ: orbitalCam.tz + cy * cp * orbitalCam.dist,
      yaw: orbitalCam.yaw,
      pitch: orbitalCam.pitch,
      roll: 0
    };
  }

  function setCameraMode(mode, px = null, pz = null) {
    if ((mode === 'ground' || mode === 'drone') && field.isStateMacro) {
      const gx = px ?? orbitalCam.tx;
      const gz = pz ?? orbitalCam.tz;
      const g = field.toGeo(gx, gz);
      pendingCamAfterLoad = mode;
      loadTerrainSource(`rr:${g.lat.toFixed(4)},${g.lon.toFixed(4)}|`, false);
      return;
    }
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
        orbCtl.look(dx, dy, sens);
      }
    },
    isMapMode: () => sb.camMode === 'orbital',
    onPan(dx, dy) {
      if (sb.camMode !== 'orbital') return;
      orbCtl.pan(dx, dy, field, glCanvas.clientHeight || 600);
    },
    onRotate(dAngle) {
      if (sb.camMode === 'orbital') orbCtl.rotate(dAngle);
    },
    onTilt(dcy) {
      if (sb.camMode === 'orbital') orbCtl.tilt(dcy);
    },
    onPinch(ddist, ratio) {
      if (sb.camMode === 'orbital') {
        orbCtl.pinch(ratio, field);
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
    onDoubleTap(clientX, clientY) {
      if (sb.camMode !== 'orbital') return;
      const hit = renderer.pickTerrainPoint(clientX, clientY, field, sb.vertExag, false);
      if (hit) orbCtl.flyTo(hit.x, hit.z, field, 0.54);
      else orbCtl.zoomBy(0.58, field);
    },
    onTap(clientX, clientY) {
      if (!field || !field.isStateMacro) return;
      const hit = renderer.pickTerrainPoint(clientX, clientY, field, sb.vertExag, false);
      if (!hit) return;
      const geo = field.toGeo(hit.x, hit.z);
      const munName = findMunicipalityAt(geo.lat, geo.lon);
      pendingDropPt = { lat: geo.lat, lon: geo.lon, name: munName };
      const txtEl = $('macroDropTxt');
      if (txtEl) txtEl.textContent = `${munName} · Elev ${Math.round(field.elevationASL(hit.x, hit.z))}m · ${geo.mgrs}`;
      $('macroDropBar')?.classList.remove('hidden');
      loadStatePassives().then((pd) => {
        if (!field.isStateMacro || !pendingDropPt) return;
        const regPass = extractPassivesForSector(pd, geo.lat, geo.lon, 4000);
        const s = regPass.summary;
        pendingDropPt.summary = s;
        if ($('macroDropTxt')) {
          $('macroDropTxt').textContent = `${munName} · 🔥 ${s.totalQueimadaHa}ha · DETER ${s.deterCount} · Focos ${s.hotspotCount} (${s.threatLevel})`;
        }
      }).catch(() => {});
    },
    onZoomToggle() { $('btnZoom').click(); }
  });
  const floatingHud = bindFloatingMapControls({
    btnCompass: $('btnCompass'),
    compassNeedle: $('compassNeedle'),
    btnZoomIn: $('btnZoomIn'),
    btnZoomOut: $('btnZoomOut'),
    btnTopView: $('btnTopView'),
    btnHome: $('btnHomeRR'),
    btnCamadas: $('btnCamadasFab'),
    camadasPopover: $('camadasPopover'),
    btnMacroClose: $('btnMacroClose'),
    macroDropBar: $('macroDropBar'),
    onZoomIn() {
      if (sb.camMode === 'orbital') orbCtl.zoomBy(0.68, field);
      else if (sb.camMode === 'drone') droneCam.agl = clamp(droneCam.agl - 24, 18, 240);
      else { sb.zoom = sb.zoom === 1 ? 4 : 8; syncDynamicText(); }
    },
    onZoomOut() {
      if (sb.camMode === 'orbital') orbCtl.zoomBy(1.45, field);
      else if (sb.camMode === 'drone') droneCam.agl = clamp(droneCam.agl + 24, 18, 240);
      else { sb.zoom = sb.zoom === 8 ? 4 : 1; syncDynamicText(); }
    },
    onSnapNorth() { orbCtl.snapNorth(); },
    onToggleTopView() {
      if (sb.camMode !== 'orbital') setCameraMode('orbital');
      return orbCtl.toggleTopView();
    },
    onHome() {
      if (field?.isStateMacro) {
        orbCtl.reset({ tx: 0, tz: 0, yaw: 0.08, pitch: -0.82, dist: field.L * 0.46, immediate: false });
      } else {
        loadTerrainSource('state:roraima', false);
      }
    },
    onSelectLayer(layer) {
      sb.layer = layer;
      if ($('selLayer')) $('selLayer').value = layer;
      rebuildOverlay();
      syncDynamicText();
    },
    onSelectCamMode(mode) { setCameraMode(mode); },
    onToggleFlag(flag) {
      if (flag === 'trees') $('btnTrees')?.click();
      else if (flag === 'chm3d') $('btnCanopy3d')?.click();
      else if (flag === 'map2d') $('btnMapToggle')?.click();
    }
  });
  $('btnMapaRR')?.addEventListener('click', () => atlasModal.open({ lat: field.area.lat, lon: field.area.lon, name: field.municipality || '' }));
  $('btnMacroDescend')?.addEventListener('click', () => {
    if (pendingDropPt) loadTerrainSource(`rr:${pendingDropPt.lat.toFixed(4)},${pendingDropPt.lon.toFixed(4)}|${pendingDropPt.name || ''}`, false);
  });
  $('btnMacroFps')?.addEventListener('click', () => {
    if (pendingDropPt) {
      launchFpsAt({
        lat: pendingDropPt.lat,
        lon: pendingDropPt.lon,
        name: pendingDropPt.name || 'Roraima',
        summary: pendingDropPt.summary || null
      });
    }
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
      orbCtl.handleWheel(e, field, glCanvas.clientHeight || 600);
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
      orbCtl.flyTo(pt.x, pt.z, field, 1);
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
    } else {
      orbCtl.handleKeys(keys, dt, field, boost);
    }
    orbCtl.step(dt);
    floatingHud.sync({
      yaw: orbitalCam.yaw,
      pitch: orbitalCam.pitch,
      layer: sb.layer,
      camMode: sb.camMode,
      flags: { trees: sb.showTrees, chm3d: sb.showCanopy3D, map2d: sb.showMap }
    });

    const cam = getActiveCamera();
    field._vertExag = sb.vertExag * (field.macroVertBoost || 1.0);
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

    if (!field.isStateMacro && sb.showTrees) {
      const camAgl = cam.eyeY / Math.max(0.5, field._vertExag) - field.groundHeight(cam.eyeX, cam.eyeZ);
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
      drill: sb.drill.active ? sb.drill : null,
      projectToScreen: renderer.projectToScreen,
      municipalities: RORAIMA_MUNICIPALITIES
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

  function launchFpsAt({ lat, lon, name = '', spawnX = 0, spawnZ = 0, alvoX = null, alvoZ = null, summary = null } = {}) {
    const climaMap = {
      dry_clear: 'limpo',
      humid_mist: 'nublado',
      tropical_shower: 'chuva_tropical',
      heavy_squall: 'tempestade',
      night_rain: 'tempestade'
    };
    const tLat = Number.isFinite(lat) ? lat : field.area.lat;
    const tLon = Number.isFinite(lon) ? lon : field.area.lon;
    const targetName = name || field.municipality || field.sectorLabel || 'Roraima';
    const sum = summary || (!field.isStateMacro ? field.passives?.summary : null);
    const wId = env.state.weatherPreset || 'humid_mist';
    const sx = field.isStateMacro ? 0 : Math.round(clamp(spawnX || 0, -580, 580));
    const sz = field.isStateMacro ? 0 : Math.round(clamp(spawnZ || 0, -580, 580));
    const plano = {
      origem: 'ibgl_sandbox',
      lat: Number(tLat.toFixed(5)),
      lon: Number(tLon.toFixed(5)),
      nome: targetName,
      municipio: field.municipality || targetName,
      clima: climaMap[wId] || 'dinamico',
      hora: env.state.localHour,
      spawnX: sx,
      spawnZ: sz,
      alvoX: Number.isFinite(alvoX) ? Math.round(clamp(alvoX, -620, 620)) : (sum?.primaryPoints?.[0]?.x ?? null),
      alvoZ: Number.isFinite(alvoZ) ? Math.round(clamp(alvoZ, -620, 620)) : (sum?.primaryPoints?.[0]?.z ?? null),
      passivosSummary: sum || null,
      resumo: `IBGL-Sandbox · ${targetName} (${tLat.toFixed(4)}, ${tLon.toFixed(4)}) · ${fmtHour(env.state.localHour)} · ${wId}`,
      timestamp: Date.now()
    };
    try { localStorage.setItem('guardiao_rr_plano_ibgl', JSON.stringify(plano)); } catch (e) {}
    location.href =
      `../mundo_v2/jogo.html?plano=ibgl&lat=${tLat.toFixed(5)}&lon=${tLon.toFixed(5)}&nome=${encodeURIComponent(targetName)}&auto=1`;
  }

  const btnLancar = $('btnLancarMissaoFPS');
  if (btnLancar) {
    btnLancar.addEventListener('click', () => {
      if (field.isStateMacro && pendingDropPt && Number.isFinite(pendingDropPt.lat)) {
        launchFpsAt({
          lat: pendingDropPt.lat,
          lon: pendingDropPt.lon,
          name: pendingDropPt.name || 'Roraima',
          summary: pendingDropPt.summary || null
        });
        return;
      }
      const spRaw = sb.lastPos || { x: 0, z: 0 };
      const obj = sb.drill && sb.drill.active
        ? { x: clamp(sb.drill.objX || 0, -620, 620), z: clamp(sb.drill.objZ || 0, -620, 620) }
        : null;
      launchFpsAt({
        lat: field.area.lat,
        lon: field.area.lon,
        name: field.municipality || field.sectorLabel || 'Roraima',
        spawnX: spRaw.x || 0,
        spawnZ: spRaw.z || 0,
        alvoX: obj ? obj.x : null,
        alvoZ: obj ? obj.z : null,
        summary: field.passives?.summary || null
      });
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
