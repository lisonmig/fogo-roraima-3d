/* ibgl/app.js — IBGL-OPS Desktop Terrain, Geology & Scripted-Ops Workbench Orchestrator */

import { createEnvironmentState, TIME_PRESETS, PROVENANCE } from './env_state.js';
import { loadBalizaDataset } from './geo_baliza.js';
import { GEO_UNITS, buildGeologyGrid, sampleGeologyAt, sampleGeologicalTransect } from './geology.js';
import { MOBILITY_PROFILES, TRAFFIC_CLASS, computeTrafficabilityGrid, solveTerrainRoute } from './mobility.js';
import { computeOpticalRangeM, computeLineOfSight, computeViewshed } from './visibility.js';
import { BUILT_IN_SCENARIOS, createMissionRunner, createSessionRecorder } from './ops_script.js';
import { createAtmosphereSystem } from './atmosphere.js';
import { createAcousticsEngine } from './acoustics.js';
import { createLocomotionController } from './physics_locomotion.js';
import { createGisRenderer } from './renderer_gis.js';
import { createTacticalMap2D, createProfileCanvas } from './tactical_map.js';
import { createI18n } from './i18n.js';
import { createBiomeTreeStreamer } from './biome_trees.js';
import { createOpticsHud } from './optics_hud.js';
import { isMobileDevice, attachIbglTouchControls, createOrbitalMapController, bindFloatingMapControls } from './mobile_touch.js';
import { RORAIMA_SECTORS, loadRealSector } from './terrain_synth.js';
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

function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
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
  document.title = t('page_title_ops');

  async function fetchFieldBySpec(spec) {
    let loaded;
    if (spec === 'state:roraima') loaded = await loadRoraimaMacroField();
    else if (typeof spec === 'string' && spec.startsWith('hd:')) loaded = await loadRealSector(spec.slice(3));
    else if (typeof spec === 'string' && spec.startsWith('mun:')) {
      const id = spec.slice(4);
      const m = RORAIMA_MUNICIPALITIES.find((x) => x.id === id || x.name.toLowerCase() === id.toLowerCase()) || RORAIMA_MUNICIPALITIES[2];
      loaded = await loadRoraimaSectorAt({ lat: m.lat, lon: m.lon, name: m.name });
    } else if (typeof spec === 'string' && spec.startsWith('lm:')) {
      const id = spec.slice(3);
      const lm = RORAIMA_LANDMARKS.find((x) => x.id === id) || RORAIMA_LANDMARKS[0];
      loaded = await loadRoraimaSectorAt({ lat: lm.lat, lon: lm.lon, name: lm.name.split(' (')[0] });
    } else if (spec && typeof spec === 'object' && Number.isFinite(spec.lat) && Number.isFinite(spec.lon)) {
      loaded = await loadRoraimaSectorAt({ lat: spec.lat, lon: spec.lon, name: spec.name || '' });
    } else {
      loaded = await loadBalizaDataset();
    }
    if (loaded && !loaded.passives) {
      const pd = await loadStatePassives().catch(() => null);
      if (pd) loaded.passives = extractPassivesForSector(pd, loaded.area.lat, loaded.area.lon, loaded.L);
    }
    return loaded;
  }

  let activeSpec = 'state:roraima';
  const urlSetor = qs.get('setor');
  const urlMun = qs.get('mun');
  const urlLat = parseFloat(qs.get('lat'));
  const urlLon = parseFloat(qs.get('lon'));
  if (urlSetor) {
    activeSpec = urlSetor.includes(':') ? urlSetor : `hd:${urlSetor}`;
  } else if (urlMun) {
    const mFound = RORAIMA_MUNICIPALITIES.find((m) => m.id === urlMun || m.name.toLowerCase() === urlMun.toLowerCase());
    if (mFound) activeSpec = `mun:${mFound.id}`;
  } else if (Number.isFinite(urlLat) && Number.isFinite(urlLon)) {
    activeSpec = { lat: urlLat, lon: urlLon, name: qs.get('nome') || '' };
  }

  const env = createEnvironmentState({ weather: 'humid_mist', season: 'transition', localHour: 8.5 });
  let field;
  try {
    field = await fetchFieldBySpec(activeSpec);
  } catch (err) {
    console.warn('Fallback to Baliza dataset:', err);
    activeSpec = 'hd:1001120';
    field = await loadBalizaDataset();
  }
  let geoGrid = buildGeologyGrid(field);
  let atmoSys = createAtmosphereSystem(field.area.lat, field.area.lon);
  const acoustics = createAcousticsEngine();
  const recorder = createSessionRecorder();
  let treeStreamer = createBiomeTreeStreamer(field);

  const glCanvas = $('glCanvas');
  const mapCanvas = $('mapCanvas');
  const profileCanvas = $('profileCanvas');
  const hudCanvas = $('hudCanvas');

  const renderer = createGisRenderer(glCanvas);
  const map2d = createTacticalMap2D(mapCanvas);
  const profChart = createProfileCanvas(profileCanvas);
  const opticsHud = createOpticsHud(hudCanvas);

  renderer.uploadField(field);
  map2d.buildBaseImage(field);

  let groundLoco = createLocomotionController(field, -180, 180);
  const mobileMode = isMobileDevice();
  let touchCtl = null;
  let touchManual = null;
  function updateTouchPadVisibility() {
    if (!touchCtl) return;
    const vis = touchManual !== null ? touchManual : (mobileMode && wb.camMode !== 'orbital');
    touchCtl.setTouchPadVisible(vis);
    $('btnMobileTouch')?.classList.toggle('active', vis);
  }

  // Workbench state
  const wb = {
    layout: mobileMode ? '3d' : 'split',            // split | 3d | 2d
    layer: field.isStateMacro ? 'passivos' : 'cbers_sat',
    overlayAlpha: 0.68,
    camMode: 'orbital',         // orbital | drone | ground
    opticalMode: 'standard',    // standard | nvg_sim | thermal_sim
    visualGrade: 'photoreal',   // photoreal | tactical
    zoom: 1,                    // 1 | 4 | 8
    showContours: true,
    showGrid: true,
    showCanopy3D: false,
    showTrees: true,
    showCbersBox: true,
    vertExag: 1.3,
    activeTool: 'inspect',      // inspect | waypoint | transect | los | op | drop_eye
    profileMode: 'geology',     // geology | los | route
    mobilityProfile: 'wheeled_4x4',
    includeCanopyLOS: true,
    op: { x: -320, z: -380, heightM: 12, rangeM: 1200 },
    losTarget: { x: 360, z: 140, heightM: 2.0 },
    transect: { ax: -650, az: 380, bx: 480, bz: -320 },
    transectStage: 0,
    waypoints: [
      { x: 640, z: 720, label: 'SP Track' },
      { x: 180, z: 420, label: 'CP-1 Edge' },
      { x: -160, z: 180, label: 'CP-2 Crossing' },
      { x: -480, z: -120, label: 'OBJ Ridge' }
    ],
    inspectPt: { x: 0, z: 0 },
    unitPos: null,
    traffic: null,
    route: null,
    viewshed: null,
    losResult: null,
    transectData: null,
    lastTargetHit: null,
    lastAtmo: atmoSys.evaluate(0.016, env.state, field.surfaceCondition(0, 0, env.state), 200)
  };

  // Orbital GIS & Drone Recon cameras (Main-Map damped orbital controller)
  const orbCtl = createOrbitalMapController({
    tx: 0,
    tz: 0,
    yaw: 0.08,
    pitch: -0.82,
    dist: field.isStateMacro ? field.L * 0.46 : 2450
  });
  const orbitalCam = orbCtl.cam;
  const droneCam = {
    x: -180,
    z: 180,
    agl: 60,
    yaw: 0.42,
    pitch: -0.32
  };

  function getActiveCamera() {
    const effExag = wb.vertExag * (field.macroVertBoost || 1.0);
    if (wb.camMode === 'ground') {
      const s = groundLoco.state;
      return {
        eyeX: s.x,
        eyeY: s.y * effExag + s.bobY,
        eyeZ: s.z,
        yaw: s.yaw,
        pitch: s.pitch,
        roll: s.roll
      };
    }
    if (wb.camMode === 'drone') {
      const gh = field.groundHeight(droneCam.x, droneCam.z);
      const minClear = (wb.showCanopy3D ? field.canopyHeight(droneCam.x, droneCam.z) + 4 : 6);
      const effAgl = Math.max(droneCam.agl, minClear);
      return {
        eyeX: droneCam.x,
        eyeY: (gh + effAgl) * effExag,
        eyeZ: droneCam.z,
        yaw: droneCam.yaw,
        pitch: droneCam.pitch,
        roll: 0
      };
    }
    const cp = Math.cos(orbitalCam.pitch);
    const sp = Math.sin(orbitalCam.pitch);
    const sy = Math.sin(orbitalCam.yaw);
    const cy = Math.cos(orbitalCam.yaw);
    const ty = field.groundHeight(orbitalCam.tx, orbitalCam.tz) * effExag;
    // Camera looks along (-sy*cp, sp, -cy*cp), so eye sits opposite that vector
    return {
      eyeX: orbitalCam.tx + sy * cp * orbitalCam.dist,
      eyeY: Math.max(ty + (field.isStateMacro ? 2500 : 18), ty - sp * orbitalCam.dist),
      eyeZ: orbitalCam.tz + cy * cp * orbitalCam.dist,
      yaw: orbitalCam.yaw,
      pitch: orbitalCam.pitch,
      roll: 0
    };
  }

  // ---- Analytical Updates & Overlay Texture Generation ----
  let overlayRGBA = new Uint8Array(field.nr * field.nr * 4);

  function rebuildOverlayTexture() {
    const nr = field.nr, nc = field.nc;
    const layer = wb.layer;

    if (layer === 'passivos') {
      const ovSize = field.isStateMacro ? 1024 : 512;
      overlayRGBA = rasterizePassivesOverlay(field, null, ovSize);
      renderer.uploadOverlayRGBA(overlayRGBA, ovSize);
      map2d.updateOverlay(overlayRGBA, ovSize);
      return;
    }

    for (let j = 0; j < nr; j++) {
      for (let i = 0; i < nr; i++) {
        const idx = j * nr + i;
        const o = idx * 4;
        let r = 0, g = 0, b = 0, a = 0;

        if (layer === 'mobility' && wb.traffic) {
          const c = wb.traffic.clsGrid[idx];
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
        } else if (layer === 'viewshed' && wb.viewshed) {
          const v = wb.viewshed.grid[idx];
          if (v === 2) { r = 64; g = 224; b = 124; a = 205; }
          else if (v === 3) { r = 238; g = 192; b = 68; a = 185; }
          else if (v === 1) { r = 175; g = 48; b = 48; a = 150; }
          else { a = 0; }
        } else if (layer === 'uncertainty') {
          const u = field.uncertaintyGrid[idx];
          r = Math.round(40 + u * 210);
          g = Math.round(210 - u * 140);
          b = Math.round(90 - u * 50);
          a = 195;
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

  function rebuild3DTacticalLines() {
    const pos = [], col = [];
    const surfaceY = (x, z, extra = 0) => {
      const gh = field.groundHeight(x, z);
      const chm = wb.showCanopy3D ? field.canopyHeight(x, z) : 0;
      return gh + (chm >= 1.2 ? chm : 0) + extra;
    };
    const pushSeg = (x0, y0, z0, x1, y1, z1, r, g, b, a = 1) => {
      pos.push(x0, y0, z0, x1, y1, z1);
      col.push(r, g, b, a, r, g, b, a);
    };
    const pushBeacon = (x, z, h, r, g, b) => {
      const y = field.groundHeight(x, z);
      const top = Math.max(y + h, surfaceY(x, z, 14));
      pushSeg(x, y, z, x, top, z, r, g, b, 1);
      pushSeg(x - 14, top, z, x + 14, top, z, r, g, b, 1);
      pushSeg(x, top, z - 14, x, top, z + 14, r, g, b, 1);
    };

    // 1. OSM Roads
    field.roadPolylines.forEach((road) => {
      for (let i = 0; i < road.pts.length - 1; i++) {
        const a = road.pts[i], b = road.pts[i + 1];
        if (Math.abs(a[0]) > field.half || Math.abs(a[1]) > field.half) continue;
        pushSeg(a[0], surfaceY(a[0], a[1], 1.6), a[1], b[0], surfaceY(b[0], b[1], 1.6), b[1], 0.94, 0.77, 0.42);
      }
    });

    // 2. A* Route & Waypoints
    if (wb.route && wb.route.pts && wb.route.pts.length >= 2) {
      for (let i = 0; i < wb.route.pts.length - 1; i++) {
        const a = wb.route.pts[i], b = wb.route.pts[i + 1];
        const ya = surfaceY(a.x, a.z, 2.8), yb = surfaceY(b.x, b.z, 2.8);
        const c = a.cls === 0 ? [0.24, 0.95, 0.78] : a.cls === 1 ? [0.95, 0.72, 0.25] : [0.94, 0.30, 0.25];
        pushSeg(a.x, ya, a.z, b.x, yb, b.z, c[0], c[1], c[2]);
      }
    }
    wb.waypoints.forEach((wp) => pushBeacon(wp.x, wp.z, 34, 0.24, 0.95, 0.78));

    // 3. Geological Transect A -> B
    if (wb.transect) {
      const N = 40;
      for (let i = 0; i < N; i++) {
        const t0 = i / N, t1 = (i + 1) / N;
        const x0 = wb.transect.ax + (wb.transect.bx - wb.transect.ax) * t0;
        const z0 = wb.transect.az + (wb.transect.bz - wb.transect.az) * t0;
        const x1 = wb.transect.ax + (wb.transect.bx - wb.transect.ax) * t1;
        const z1 = wb.transect.az + (wb.transect.bz - wb.transect.az) * t1;
        pushSeg(x0, surfaceY(x0, z0, 2.4), z0, x1, surfaceY(x1, z1, 2.4), z1, 0.91, 0.42, 1.0);
      }
      pushBeacon(wb.transect.ax, wb.transect.az, 38, 0.91, 0.42, 1.0);
      pushBeacon(wb.transect.bx, wb.transect.bz, 38, 0.91, 0.42, 1.0);
    }

    // 4. OP & Point-to-Point LOS Sightline
    if (wb.op) pushBeacon(wb.op.x, wb.op.z, Math.max(28, wb.op.heightM + 22), 1.0, 0.61, 0.23);
    if (wb.losTarget) pushBeacon(wb.losTarget.x, wb.losTarget.z, 30, 1.0, 0.85, 0.54);
    if (wb.losResult && wb.op && wb.losTarget) {
      const oy = (wb.losResult.obsY - field.baseM);
      const ty = (wb.losResult.tgtY - field.baseM);
      if (wb.losResult.clear) {
        pushSeg(wb.op.x, oy, wb.op.z, wb.losTarget.x, ty, wb.losTarget.z, 0.29, 0.84, 0.53);
      } else if (wb.losResult.blockPoint) {
        const bp = wb.losResult.blockPoint;
        const by = bp.y - field.baseM;
        pushSeg(wb.op.x, oy, wb.op.z, bp.x, by, bp.z, 0.29, 0.84, 0.53);
        pushSeg(bp.x, by, bp.z, wb.losTarget.x, ty, wb.losTarget.z, 1.0, 0.28, 0.28);
        pushBeacon(bp.x, bp.z, 26, 1.0, 0.25, 0.25);
      }
    }

    // 5. Scripted Unit Marker
    if (wb.unitPos) pushBeacon(wb.unitPos.x, wb.unitPos.z, 46, 1.0, 1.0, 1.0);

    // 6. 15 Municipality Borders in Statewide Macro 3D
    if (Array.isArray(field.municipalityPolylines)) {
      field.municipalityPolylines.forEach((mp) => {
        const pts = mp.pts || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          pushSeg(a[0], surfaceY(a[0], a[1], 35), a[1], b[0], surfaceY(b[0], b[1], 35), b[1], 0.45, 0.94, 0.68, 0.9);
        }
      });
    }

    // 7. Real Environmental Passives 3D Scar Outlines & Active Hotspot Beacons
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
      if (!field.isStateMacro) {
        drawRings3D(field.passives.queimRings, 1.0, 0.60, 0.26, 1);
        drawRings3D(field.passives.tiRings, 0.24, 0.95, 0.78, 1);
      }
      if (Array.isArray(field.passives.hotspots)) {
        const maxPins = field.isStateMacro ? 140 : 40;
        const stepH = Math.max(1, Math.floor(field.passives.hotspots.length / maxPins));
        for (let i = 0; i < field.passives.hotspots.length; i += stepH) {
          const hs = field.passives.hotspots[i];
          if (field.isStateMacro) {
            const y = surfaceY(hs.x, hs.z, 20);
            pushSeg(hs.x, y, hs.z, hs.x, y + 220, hs.z, 1.0, 0.62, 0.24, 0.45);
          } else {
            pushBeacon(hs.x, hs.z, 36, 1.0, 0.88, 0.26);
          }
        }
      }
    }

    renderer.uploadTacticalLines(new Float32Array(pos), new Float32Array(col));
  }

  function recomputeMobilityAndRoute() {
    wb.traffic = computeTrafficabilityGrid(field, geoGrid, env.state, wb.mobilityProfile);
    wb.route = solveTerrainRoute(field, wb.traffic, wb.waypoints, env.state);

    const st = wb.traffic.stats;
    $('mobStats').textContent = `${Math.round(st.goPct)}% / ${Math.round(st.slowPct)}% / ${Math.round(st.noGoPct)}%`;
    if (wb.route && wb.route.pts.length >= 2) {
      $('rtDist').textContent = `${(wb.route.totalDistM / 1000).toFixed(2)} km`;
      $('rtTime').textContent = `${wb.route.estTimeMin.toFixed(1)} min`;
      $('rtElev').textContent = `+${Math.round(wb.route.ascentM)}m / -${Math.round(wb.route.descentM)}m`;
      $('rtCross').textContent = `${wb.route.crossings}`;
      $('rtSplit').textContent = `${Math.round(wb.route.goPct)}% / ${Math.round(wb.route.slowPct)}% / ${Math.round(wb.route.noGoPct)}%`;
      const bnItems = wb.route.bottleneckItems || [];
      $('rtBottlenecks').textContent = bnItems.length
        ? bnItems.map((it) => t(it.key, it.vars)).join(' · ')
        : wb.route.bottlenecks.join(' · ');
    } else {
      $('rtDist').textContent = '--'; $('rtTime').textContent = '--'; $('rtElev').textContent = '--';
      $('rtCross').textContent = '--'; $('rtSplit').textContent = '--';
      $('rtBottlenecks').textContent = t('msg_add_wps');
    }

    const wpList = $('wpList');
    wpList.innerHTML = '';
    wb.waypoints.forEach((wp, i) => {
      const g = field.toGeo(wp.x, wp.z);
      const div = document.createElement('div');
      div.className = 'leg-item';
      div.innerHTML = `<span class="swatch" style="background:var(--cyan)"></span><span>WP${i + 1}: ${wp.label || ''} (${g.mgrs})</span>`;
      wpList.appendChild(div);
    });
  }

  function recomputeVisibility() {
    wb.viewshed = computeViewshed(
      field,
      wb.op.x,
      wb.op.z,
      wb.op.heightM,
      wb.op.rangeM,
      wb.includeCanopyLOS,
      env.state,
      wb.lastAtmo,
      wb.opticalMode
    );
    wb.losResult = computeLineOfSight(
      field,
      { x: wb.op.x, z: wb.op.z, heightM: wb.op.heightM },
      wb.losTarget,
      { includeCanopy: wb.includeCanopyLOS, envState: env.state, atmo: wb.lastAtmo, opticalMode: wb.opticalMode }
    );

    const optR = computeOpticalRangeM(env.state, wb.lastAtmo, wb.opticalMode);
    $('visOptRange').textContent = `${Math.round(optR)} m`;
    $('visCovPct').textContent = `${wb.viewshed.visiblePct.toFixed(1)}%`;
    if (wb.losResult.clear) {
      $('visLosStatus').textContent = t('los_clear');
    } else {
      const blkLbl = t('blk_' + wb.losResult.blockedBy);
      $('visLosStatus').textContent = t('los_blocked_by', { by: blkLbl, dist: Math.round(wb.losResult.blockDistM) });
    }
    $('visLosStatus').style.color = wb.losResult.clear ? 'var(--green)' : 'var(--red)';
    $('visLosDist').textContent = `${Math.round(wb.losResult.totalDistM)} m / ${wb.losResult.azimuthDeg.toFixed(0)}°`;
  }

  function recomputeGeologyTransect() {
    wb.transectData = sampleGeologicalTransect(
      field, geoGrid, wb.transect.ax, wb.transect.az, wb.transect.bx, wb.transect.bz, env.state, 110
    );
    inspectCoordinate(wb.inspectPt.x, wb.inspectPt.z);
  }

  function inspectCoordinate(x, z) {
    wb.inspectPt = { x: clamp(x, -field.half, field.half), z: clamp(z, -field.half, field.half) };
    const geo = field.toGeo(wb.inspectPt.x, wb.inspectPt.z);
    const pedo = sampleGeologyAt(field, geoGrid, wb.inspectPt.x, wb.inspectPt.z, env.state);
    const surf = field.surfaceCondition(wb.inspectPt.x, wb.inspectPt.z, env.state);

    let tClsKey = 'cls_go';
    if (wb.traffic) {
      const gi = clamp(Math.round((wb.inspectPt.x + field.half) / field.pr), 0, field.nr - 1);
      const gj = clamp(Math.round((wb.inspectPt.z + field.half) / field.pr), 0, field.nr - 1);
      const c = wb.traffic.clsGrid[gj * field.nr + gi];
      tClsKey = c === TRAFFIC_CLASS.GO ? 'cls_go' : c === TRAFFIC_CLASS.SLOW ? 'cls_slow' : 'cls_nogo';
    }
    const uCode = pedo.unit.code;
    const profKey = wb.mobilityProfile === 'dismounted' ? 'prof_foot_short' : wb.mobilityProfile === 'tracked' ? 'prof_tracked_short' : 'prof_4x4_short';

    $('geoUnit').textContent = `${uCode} — ${t('geo_' + uCode + '_name')}`;
    $('geoLith').textContent = t('geo_' + uCode + '_lith');
    $('geoBear').textContent = `${pedo.bearingKpa} kPa`;
    $('geoPerm').textContent = t('geo_' + uCode + '_perm');
    $('geoWt').textContent = pedo.waterTableDepthM >= 0
      ? t('geo_wt_below', { m: pedo.waterTableDepthM.toFixed(2) })
      : t('geo_wt_flooded', { m: (-pedo.waterTableDepthM).toFixed(2) });
    $('geoMud').textContent = `${(pedo.mudDepthM * 100).toFixed(0)} cm / ${(pedo.waterDepthM * 100).toFixed(0)} cm`;
    $('geoDesc').textContent = t('geo_' + uCode + '_desc');

    const coordText =
      `MGRS ${geo.mgrs} · UTM ${geo.zone}${geo.band} ${geo.easting}E ${geo.northing}N · ` +
      `${geo.lat.toFixed(5)}°, ${geo.lon.toFixed(5)}° · ` +
      `${t('strip_elev')} ${pedo.elevASL.toFixed(1)} ${t('strip_asl')} · ${t('strip_slope')} ${surf.slopeDeg.toFixed(1)}° · ${t('strip_chm')} ${surf.canopyHeight.toFixed(1)} m · ` +
      `${t('strip_geo')} ${uCode} (${pedo.bearingKpa} kPa) · ${t(profKey)}: ${t(tClsKey)}`;
    $('coordStrip').textContent = coordText;

    if (field.isStateMacro) {
      const munName = findMunicipalityAt(geo.lat, geo.lon);
      pendingDropPt = { lat: geo.lat, lon: geo.lon, name: munName };
      let passTxt = '';
      loadStatePassives().then((pd) => {
        if (!field.isStateMacro || !pendingDropPt) return;
        const regPass = extractPassivesForSector(pd, geo.lat, geo.lon, 4000);
        const s = regPass.summary;
        pendingDropPt.summary = s;
        const tiTag = s.tiNames.length ? ` · TI ${s.tiNames[0]}` : '';
        passTxt = ` · 🔥 ${s.totalQueimadaHa}ha · DETER ${s.deterCount} · Focos ${s.hotspotCount}${tiTag} (${s.threatLevel})`;
        const txtEl = $('macroDropTxt');
        if (txtEl) txtEl.textContent = `${munName} · Elev ${Math.round(pedo.elevASL)}m${passTxt}`;
        if ($('inspPassivos')) {
          $('inspPassivos').innerHTML = `<strong>📍 ${munName} (${s.threatLevel})</strong> · Queimada ${s.totalQueimadaHa} ha · DETER ${s.deterCount} · Focos ${s.hotspotCount}${tiTag}`;
        }
      }).catch(() => {});
      const txtEl = $('macroDropTxt');
      if (txtEl) txtEl.textContent = `${munName} · Elev ${Math.round(pedo.elevASL)}m · ${geo.mgrs}`;
      $('macroDropBar')?.classList.remove('hidden');
    } else {
      $('macroDropBar')?.classList.add('hidden');
      const s = field.passives?.summary;
      if ($('inspPassivos') && s) {
        const tiTag = s.tiNames.length ? ` · TI ${s.tiNames.join(', ')}` : '';
        $('inspPassivos').innerHTML =
          `<strong>🔥 Passivos (${s.threatLevel} · ~${s.enemyCountEst} hostis)</strong>: ` +
          `${s.totalQueimadaHa} ha queim. · DETER ${s.deterCount} (${s.deterHa} ha) · PRODES ${s.prodesCount} · Focos ${s.hotspotCount}${tiTag}`;
      }
    }
  }

  function refreshAllAnalytics() {
    recomputeMobilityAndRoute();
    recomputeVisibility();
    recomputeGeologyTransect();
    rebuildOverlayTexture();
    rebuild3DTacticalLines();
    drawBottomProfile();
  }

  function drawBottomProfile() {
    profChart.draw({
      mode: wb.profileMode,
      transect: wb.transectData,
      losResult: wb.losResult,
      route: wb.route,
      t
    });
    if (wb.profileMode === 'geology' && wb.transectData) {
      $('profileSummary').textContent = t('prof_sum_geo', { dist: Math.round(wb.transectData.totalDistM) });
    } else if (wb.profileMode === 'los' && wb.losResult) {
      $('profileSummary').textContent = t('prof_sum_los', {
        status: wb.losResult.clear ? t('los_clear_full') : t('los_blocked'),
        opt: Math.round(wb.losResult.opticalRangeM)
      });
    } else if (wb.profileMode === 'route' && wb.route) {
      $('profileSummary').textContent = t('prof_sum_route', {
        km: (wb.route.totalDistM / 1000).toFixed(2),
        min: wb.route.estTimeMin.toFixed(1)
      });
    }
  }

  // ---- Interactive Tool Dispatch (shared 1:1 between 3D Viewport and 2D Tactical Map) ----
  function handleTerrainAction(x, z) {
    const tool = wb.activeTool;
    if (tool === 'inspect') {
      inspectCoordinate(x, z);
    } else if (tool === 'waypoint') {
      wb.waypoints.push({ x, z, label: `WP-${wb.waypoints.length + 1}` });
      recomputeMobilityAndRoute();
      rebuild3DTacticalLines();
      wb.profileMode = 'route';
      syncProfileTabs();
      drawBottomProfile();
      recorder.addEvent('WAYPOINT', `Added WP-${wb.waypoints.length} at (${Math.round(x)}, ${Math.round(z)})`, env.state.simTimeS);
    } else if (tool === 'transect') {
      if (wb.transectStage === 0) {
        wb.transect.ax = x; wb.transect.az = z;
        wb.transectStage = 1;
        $('toolStatus').textContent = t('hint_transect_b');
      } else {
        wb.transect.bx = x; wb.transect.bz = z;
        wb.transectStage = 0;
        wb.profileMode = 'geology';
        syncProfileTabs();
        recomputeGeologyTransect();
        rebuild3DTacticalLines();
        drawBottomProfile();
        $('toolStatus').textContent = t('hint_transect_done');
      }
    } else if (tool === 'los') {
      wb.losTarget = { x, z, heightM: 2.0 };
      wb.profileMode = 'los';
      syncProfileTabs();
      recomputeVisibility();
      rebuild3DTacticalLines();
      drawBottomProfile();
    } else if (tool === 'op') {
      wb.op.x = x; wb.op.z = z;
      wb.layer = 'viewshed';
      $('selLayer').value = 'viewshed';
      recomputeVisibility();
      rebuildOverlayTexture();
      rebuild3DTacticalLines();
      drawBottomProfile();
    } else if (tool === 'drop_eye') {
      setCameraMode('ground', x, z);
    }
    inspectCoordinate(x, z);
  }

  // ---- Scripted Mission Runner ----
  function appendOpsLog(msg) {
    const el = $('opsLog');
    const div = document.createElement('div');
    div.textContent = msg;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  const runner = createMissionRunner((ev) => {
    if (ev.action === 'init') {
      const s = ev.script;
      const ini = s.initial || {};
      if (ini.weather) env.applyWeatherPreset(ini.weather);
      if (ini.season) env.applySeasonPreset(ini.season);
      if (typeof ini.localHour === 'number') env.state.localHour = ini.localHour;
      if (ini.layer) { wb.layer = ini.layer; $('selLayer').value = ini.layer; }
      if (ini.profile) wb.mobilityProfile = ini.profile;
      if (ini.opticalMode) { wb.opticalMode = ini.opticalMode; $('selOptical').value = ini.opticalMode; }
      wb.waypoints = (s.waypoints || []).map((w) => ({ ...w }));
      if (s.op) wb.op = { ...s.op };
      if (s.losTarget) wb.losTarget = { ...s.losTarget };
      if (s.transect) wb.transect = { ...s.transect };
      wb.unitPos = wb.waypoints[0] ? { x: wb.waypoints[0].x, z: wb.waypoints[0].z } : null;
      $('opsLog').innerHTML = '';
      appendOpsLog(`[T+0.0s] ${t('ops_loaded', { title: t('scen_' + s.id) || s.title })}`);
      syncEnvControls();
      syncMobilityButtons();
      refreshAllAnalytics();
      return;
    }

    if (ev.action === 'setLayer') {
      wb.layer = ev.value;
      $('selLayer').value = ev.value;
      rebuildOverlayTexture();
    } else if (ev.action === 'setWeather') {
      env.applyWeatherPreset(ev.value);
      syncEnvControls();
      refreshAllAnalytics();
    } else if (ev.action === 'setSeason') {
      env.applySeasonPreset(ev.value);
      syncEnvControls();
      refreshAllAnalytics();
    } else if (ev.action === 'setTime') {
      env.state.localHour = Number(ev.value);
      syncEnvControls();
      refreshAllAnalytics();
    } else if (ev.action === 'setProfile') {
      wb.mobilityProfile = ev.value;
      syncMobilityButtons();
      refreshAllAnalytics();
    } else if (ev.action === 'setOptical') {
      wb.opticalMode = ev.value;
      $('selOptical').value = ev.value;
      recomputeVisibility();
      rebuildOverlayTexture();
    }
    if (ev.message) {
      appendOpsLog(`[T+${runner.getElapsed().toFixed(1)}s] ${ev.message}`);
      recorder.addEvent(ev.action.toUpperCase(), ev.message, env.state.simTimeS);
    }
  });

  // ---- Populate UI Legends, Scenarios & Provenance ----
  function renderGeoLegend() {
    const geoLeg = $('geoLegend');
    geoLeg.innerHTML = '';
    GEO_UNITS.forEach((u) => {
      const div = document.createElement('div');
      div.className = 'leg-item';
      div.innerHTML = `<span class="swatch" style="background:rgb(${u.colorRgb.join(',')})"></span><span><strong>${u.code}</strong> · ${t('geo_' + u.code + '_name')} (${u.dryBearingKpa}/${u.wetBearingKpa} kPa)</span>`;
      geoLeg.appendChild(div);
    });
  }
  renderGeoLegend();

  const selScen = $('selScenario');
  function renderScenarioOptions() {
    const prev = selScen.value || BUILT_IN_SCENARIOS[0].id;
    selScen.innerHTML = '';
    BUILT_IN_SCENARIOS.forEach((sc) => {
      const opt = document.createElement('option');
      opt.value = sc.id;
      const locTitle = t('scen_' + sc.id);
      opt.textContent = locTitle.startsWith('scen_') ? sc.title : locTitle;
      selScen.appendChild(opt);
    });
    selScen.value = prev;
  }
  renderScenarioOptions();

  function loadScenarioById(id) {
    const sc = BUILT_IN_SCENARIOS.find((s) => s.id === id) || BUILT_IN_SCENARIOS[0];
    $('scriptEditor').value = JSON.stringify(sc, null, 2);
    runner.load(sc);
  }

  // Provenance Modal
  function populateProvenance() {
    const list = $('provList');
    list.innerHTML = '';
    env.state.provenance.forEach((p) => {
      const cls = p.status === PROVENANCE.MEASURED ? 'b-meas' : p.status === PROVENANCE.MODELED ? 'b-mod' : 'b-sim';
      const lbl = p.status === PROVENANCE.MEASURED ? t('prov_badge_meas') : p.status === PROVENANCE.MODELED ? t('prov_badge_mod') : t('prov_badge_sim');
      const desc = t('prov_' + p.key);
      const li = document.createElement('li');
      li.innerHTML = `<span class="badge ${cls}">${lbl}</span><span>${desc.startsWith('prov_') ? p.label : desc}</span>`;
      list.appendChild(li);
    });
    if (field.cbersMeta) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="badge b-meas">${t('prov_badge_meas2m')}</span><span>CBERS-4A WPM (${field.cbersMeta.cena_id}, ${field.cbersMeta.data_cena})</span>`;
      list.prepend(li);
    }
    const srcEl = $('provSources');
    const srcs = (field.area.fontes || []).map((f) => `<div><strong>${f.o_que}:</strong> ${f.fonte} (${f.data})</div>`);
    if (field.infra) srcs.push(`<div><strong>${t('prov_lbl_roads')}</strong> ${field.infra.fonte}</div>`);
    if (field.soloMeta) srcs.push(`<div><strong>${t('prov_lbl_soilv2')}</strong> ${field.soloMeta.aviso}</div>`);
    srcEl.innerHTML = srcs.join('');
  }
  populateProvenance();

  // ---- UI Sync & Event Listeners ----
  function syncDynamicI18n() {
    document.title = t('page_title_ops');
    const s = env.state;
    $('vSeason').textContent = s.seasonIndex < 0.33 ? t('season_dry') : s.seasonIndex > 0.67 ? t('season_wet') : t('season_trans');
    $('btnCanopyBlock').textContent = `${t('btn_chm_block')}: ${wb.includeCanopyLOS ? t('state_on') : t('state_off')}`;
    $('btnAudio').textContent = acoustics.isActive() ? t('btn_audio_on') : t('btn_audio');
    $('btnGrade').textContent = wb.visualGrade === 'tactical' ? t('grade_tactical') : t('grade_photoreal');
    $('btnGrade').classList.toggle('active', wb.visualGrade === 'tactical');
    $('btnZoom').textContent = `${wb.zoom}×`;
    $('btnZoom').classList.toggle('active', wb.zoom > 1);
    const tag = $('vp3dTag');
    if (tag) {
      tag.textContent = field.isStateMacro
        ? `${field.sectorLabel} · ${field.dataProvenance || ''}`
        : (field.sectorLabel ? `${field.sectorLabel} · ${field.dataProvenance || t('vp_3d_tag')}` : (wb.showCanopy3D ? t('vp_3d_tag_chm') : t('vp_3d_tag')));
    }
    const lnkPg = $('lnkPlayground');
    if (lnkPg) {
      if (field.isStateMacro) lnkPg.href = 'playground.html?setor=state:roraima';
      else if (field.sectorId && !field.sectorId.startsWith('rr:')) lnkPg.href = `playground.html?setor=${encodeURIComponent(field.sectorId)}`;
      else lnkPg.href = `playground.html?lat=${field.area.lat.toFixed(4)}&lon=${field.area.lon.toFixed(4)}&nome=${encodeURIComponent(field.municipality || 'Roraima')}`;
    }
    $('camHint').textContent = wb.camMode === 'ground'
      ? t('cam_hint_ground')
      : wb.camMode === 'drone'
        ? t('cam_hint_drone')
        : t('cam_hint_orbital');
    const hints = {
      inspect: t('hint_inspect'),
      waypoint: t('hint_waypoint'),
      transect: t('hint_transect'),
      los: t('hint_los'),
      op: t('hint_op'),
      drop_eye: t('hint_drop_eye')
    };
    $('toolStatus').textContent = hints[wb.activeTool] || '';
    $('btnRec').textContent = recorder.isRecording() ? t('btn_rec_stop') : t('btn_rec_start');
    $('btnReplayPlay').textContent = recorder.isReplaying() ? t('btn_replay_pause') : t('btn_replay_play');
  }

  function syncEnvControls() {
    const s = env.state;
    $('slRain').value = s.rainMmH; $('vRain').textContent = `${s.rainMmH.toFixed(1)} mm/h`;
    $('slFog').value = Math.round(s.fogDensity * 100); $('vFog').textContent = `${Math.round(s.fogDensity * 100)}%`;
    $('slHumid').value = Math.round(s.humidity * 100); $('vHumid').textContent = `${Math.round(s.humidity * 100)}%`;
    $('slWind').value = s.windSpeed.toFixed(1); $('vWind').textContent = `${s.windSpeed.toFixed(1)} m/s`;
    $('slHour').value = s.localHour.toFixed(2); $('vHour').textContent = fmtHour(s.localHour);
    $('slSeason').value = Math.round(s.seasonIndex * 100);
    $('vSeason').textContent = s.seasonIndex < 0.33 ? t('season_dry') : s.seasonIndex > 0.67 ? t('season_wet') : t('season_trans');
    document.querySelectorAll('[data-weather]').forEach((b) => b.classList.toggle('active', b.dataset.weather === s.weatherPreset));
    $('btnHeadlamp').classList.toggle('active', s.headlampOn);
  }

  function syncMobilityButtons() {
    document.querySelectorAll('[data-profile]').forEach((b) => b.classList.toggle('active', b.dataset.profile === wb.mobilityProfile));
  }

  function syncProfileTabs() {
    document.querySelectorAll('[data-prof]').forEach((b) => b.classList.toggle('active', b.dataset.prof === wb.profileMode));
  }

  function setLayout(mode) {
    wb.layout = mode;
    document.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('active', b.dataset.layout === mode));
    const vp = $('viewports');
    vp.classList.toggle('mode-3d', mode === '3d');
    vp.classList.toggle('mode-2d', mode === '2d');
    if (mode !== '2d') {
      renderer.resize();
      opticsHud.resize();
    }
  }

  let pendingDropPt = { lat: 2.8208, lon: -60.6720, name: 'Boa Vista' };
  let pendingCamAfterLoad = null;
  let sectorLoadSeq = 0;

  function applyScaleProportions() {
    const s = (field.half || 2000) / 2000;
    wb.op = { x: -320 * s, z: -380 * s, heightM: 12, rangeM: field.isStateMacro ? 95000 : 1200 };
    wb.losTarget = { x: 360 * s, z: 140 * s, heightM: 2.0 };
    wb.transect = { ax: -650 * s, az: 380 * s, bx: 480 * s, bz: -320 * s };
    wb.waypoints = [
      { x: 640 * s, z: 720 * s, label: 'SP Track' },
      { x: 180 * s, z: 420 * s, label: 'CP-1 Edge' },
      { x: -160 * s, z: 180 * s, label: 'CP-2 Crossing' },
      { x: -480 * s, z: -120 * s, label: 'OBJ Ridge' }
    ];
    wb.inspectPt = { x: 0, z: 0 };
    $('slVisRange').max = field.isStateMacro ? '180000' : '2500';
    $('slVisRange').step = field.isStateMacro ? '5000' : '50';
    $('slVisRange').value = String(wb.op.rangeM);
    $('vVisRange').textContent = wb.op.rangeM >= 5000 ? `${Math.round(wb.op.rangeM / 1000)} km` : `${wb.op.rangeM} m`;
  }

  function populateSectorSelector() {
    const sel = $('selSector');
    if (!sel) return;
    sel.innerHTML = '';
    const ogMacro = document.createElement('optgroup');
    ogMacro.label = '🌎 Visão Estadual';
    const oMacro = document.createElement('option');
    oMacro.value = 'state:roraima';
    oMacro.textContent = '🏔 Roraima Inteira (Macro 3D · 15 Mun.)';
    ogMacro.appendChild(oMacro);
    sel.appendChild(ogMacro);

    const ogHd = document.createElement('optgroup');
    ogHd.label = '🛰 Setores HD Locais (CBERS 2m / Copernicus)';
    RORAIMA_SECTORS.forEach((s) => {
      const o = document.createElement('option');
      o.value = `hd:${s.id}`;
      o.textContent = `★ ${s.name}`;
      ogHd.appendChild(o);
    });
    sel.appendChild(ogHd);

    const ogMun = document.createElement('optgroup');
    ogMun.label = '📍 15 Municípios de Roraima (4×4 km)';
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

    const oCustom = document.createElement('option');
    oCustom.value = 'custom';
    oCustom.textContent = '📌 Ponto Customizado no Mapa RR';
    oCustom.hidden = true;
    sel.appendChild(oCustom);
    sel.value = typeof activeSpec === 'string' ? activeSpec : 'custom';
  }
  populateSectorSelector();

  async function loadIbglSector(spec) {
    const seq = ++sectorLoadSeq;
    $('loader').classList.remove('hidden');
    $('macroDropBar')?.classList.add('hidden');
    try {
      const nextField = await fetchFieldBySpec(spec);
      if (seq !== sectorLoadSeq) return;
      activeSpec = spec;
      field = nextField;
      geoGrid = buildGeologyGrid(field);
      atmoSys = createAtmosphereSystem(field.area.lat, field.area.lon);
      treeStreamer = createBiomeTreeStreamer(field);
      groundLoco = createLocomotionController(field, 0, 0);
      if (overlayRGBA.length !== field.nr * field.nr * 4) {
        overlayRGBA = new Uint8Array(field.nr * field.nr * 4);
      }

      renderer.uploadField(field);
      map2d.buildBaseImage(field);

      orbitalCam.tx = 0;
      orbitalCam.tz = 0;
      orbCtl.reset({
        tx: 0,
        tz: 0,
        yaw: 0.08,
        pitch: field.isStateMacro ? -0.82 : -0.68,
        dist: field.isStateMacro ? field.L * 0.46 : 2450,
        immediate: true
      });
      droneCam.x = 0;
      droneCam.z = 0;

      if (field.isStateMacro) {
        wb.camMode = 'orbital';
        $('selCamMode').value = 'orbital';
        wb.layer = 'passivos';
        $('selLayer').value = 'passivos';
      } else if (pendingCamAfterLoad) {
        wb.camMode = pendingCamAfterLoad;
        $('selCamMode').value = pendingCamAfterLoad;
        pendingCamAfterLoad = null;
      }

      applyScaleProportions();
      populateProvenance();
      refreshAllAnalytics();
      if ($('selSector')) {
        $('selSector').value = typeof spec === 'string' && $('selSector').querySelector(`option[value="${spec}"]`) ? spec : 'custom';
      }
      atlasModal.updateActiveMarker(field.area.lat, field.area.lon);
      updateTouchPadVisibility();
      syncDynamicI18n();
    } catch (err) {
      console.error('Erro ao trocar setor IBGL:', err);
    } finally {
      $('loader').classList.add('hidden');
    }
  }

  const atlasModal = createRoraimaAtlasModal({
    onSelectMacro: () => loadIbglSector('state:roraima'),
    onSelectBundled: (s) => loadIbglSector(`hd:${s.id}`),
    onSelectPoint: (pt) => loadIbglSector({ lat: pt.lat, lon: pt.lon, name: pt.name || '' }),
    onInvestigateFps: (pt) => launchFpsAt({
      lat: pt.lat,
      lon: pt.lon,
      name: pt.name || pt.mun || 'Roraima',
      summary: pt.summary || null
    })
  });

  function setCameraMode(mode, px = null, pz = null) {
    if ((mode === 'ground' || mode === 'drone') && field.isStateMacro) {
      const gx = px ?? wb.inspectPt.x ?? orbitalCam.tx;
      const gz = pz ?? wb.inspectPt.z ?? orbitalCam.tz;
      const g = field.toGeo(gx, gz);
      pendingCamAfterLoad = mode;
      loadIbglSector({ lat: g.lat, lon: g.lon, name: '' });
      return;
    }
    wb.camMode = mode;
    $('selCamMode').value = mode;
    const ax = px ?? wb.inspectPt.x;
    const az = pz ?? wb.inspectPt.z;
    if (mode === 'ground') {
      if (wb.layout === '2d') setLayout('split');
      groundLoco.teleport(ax, az, 1.7, groundLoco.state.yaw, -0.04);
    } else if (mode === 'drone') {
      if (wb.layout === '2d') setLayout('split');
      droneCam.x = ax;
      droneCam.z = az;
    }
    treeStreamer.invalidate();
    updateTouchPadVisibility();
    syncDynamicI18n();
  }

  $('selSector')?.addEventListener('change', (e) => {
    if (e.target.value && e.target.value !== 'custom') loadIbglSector(e.target.value);
  });
  $('btnMapaRR')?.addEventListener('click', () => atlasModal.open({ lat: field.area.lat, lon: field.area.lon, name: field.municipality || '' }));
  $('btnInspAtlas')?.addEventListener('click', () => atlasModal.open({ lat: field.area.lat, lon: field.area.lon, name: field.municipality || '' }));
  $('btnMacroDescend')?.addEventListener('click', () => {
    if (pendingDropPt) loadIbglSector(pendingDropPt);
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
  document.querySelectorAll('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [dxKm, dzKm] = btn.dataset.step.split(',').map(Number);
      const curLat = field.area.lat;
      const curLon = field.area.lon;
      const dLat = (-dzKm * 4000) / 110574;
      const dLon = (dxKm * 4000) / (111320 * Math.cos((curLat * Math.PI) / 180));
      loadIbglSector({ lat: curLat + dLat, lon: curLon + dLon, name: '' });
    });
  });

  // Top Bar Listeners
  $('selLang').addEventListener('change', (e) => {
    i18n.setLang(e.target.value);
    i18n.applyDom();
    renderGeoLegend();
    renderScenarioOptions();
    populateProvenance();
    syncDynamicI18n();
    syncEnvControls();
    recomputeMobilityAndRoute();
    recomputeVisibility();
    inspectCoordinate(wb.inspectPt.x, wb.inspectPt.z);
    drawBottomProfile();
  });

  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => setLayout(btn.dataset.layout));
  });

  $('selLayer').addEventListener('change', (e) => { wb.layer = e.target.value; rebuildOverlayTexture(); });
  $('selOptical').addEventListener('change', (e) => { wb.opticalMode = e.target.value; recomputeVisibility(); rebuildOverlayTexture(); });
  $('selCamMode').addEventListener('change', (e) => setCameraMode(e.target.value));
  $('btnZoom').addEventListener('click', () => {
    wb.zoom = wb.zoom === 1 ? 4 : wb.zoom === 4 ? 8 : 1;
    syncDynamicI18n();
  });
  $('btnGrade').addEventListener('click', () => {
    wb.visualGrade = wb.visualGrade === 'photoreal' ? 'tactical' : 'photoreal';
    syncDynamicI18n();
  });
  $('btnContours').addEventListener('click', () => { wb.showContours = !wb.showContours; $('btnContours').classList.toggle('active', wb.showContours); });
  $('btnGrid').addEventListener('click', () => { wb.showGrid = !wb.showGrid; $('btnGrid').classList.toggle('active', wb.showGrid); });
  $('btnCanopy3d').addEventListener('click', () => {
    wb.showCanopy3D = !wb.showCanopy3D;
    $('btnCanopy3d').classList.toggle('active', wb.showCanopy3D);
    if (wb.showCanopy3D && wb.layout === '2d') setLayout('split');
    syncDynamicI18n();
    rebuild3DTacticalLines();
  });
  $('btnTrees').addEventListener('click', () => {
    wb.showTrees = !wb.showTrees;
    $('btnTrees').classList.toggle('active', wb.showTrees);
    if (wb.showTrees && wb.layout === '2d') setLayout('split');
    treeStreamer.invalidate();
  });
  $('slExag').addEventListener('input', (e) => { wb.vertExag = parseFloat(e.target.value); $('vExag').textContent = `${wb.vertExag.toFixed(1)}×`; });
  $('btnProv').addEventListener('click', () => $('provModal').classList.remove('hidden'));
  $('btnProvClose').addEventListener('click', () => $('provModal').classList.add('hidden'));

  // Tool & Inspector Tab Listeners
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      wb.activeTool = btn.dataset.tool;
      wb.transectStage = 0;
      document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b === btn));
      syncDynamicI18n();
    });
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-body').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(btn.dataset.tab).classList.add('active');
    });
  });

  document.querySelectorAll('[data-prof]').forEach((btn) => {
    btn.addEventListener('click', () => {
      wb.profileMode = btn.dataset.prof;
      syncProfileTabs();
      drawBottomProfile();
    });
  });

  // Mobility Controls
  document.querySelectorAll('[data-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      wb.mobilityProfile = btn.dataset.profile;
      syncMobilityButtons();
      recomputeMobilityAndRoute();
      if (wb.layer === 'mobility') rebuildOverlayTexture();
      rebuild3DTacticalLines();
      drawBottomProfile();
    });
  });
  $('btnSolveRoute').addEventListener('click', () => { recomputeMobilityAndRoute(); rebuild3DTacticalLines(); drawBottomProfile(); });
  $('btnClearRoute').addEventListener('click', () => { wb.waypoints = []; recomputeMobilityAndRoute(); rebuild3DTacticalLines(); drawBottomProfile(); });

  // Geology quick buttons
  $('btnGeoOverlay').addEventListener('click', () => { wb.layer = 'geology'; $('selLayer').value = 'geology'; rebuildOverlayTexture(); });
  $('btnGeoProfile').addEventListener('click', () => { wb.profileMode = 'geology'; syncProfileTabs(); drawBottomProfile(); });

  // Visibility Controls
  document.querySelectorAll('[data-oph]').forEach((btn) => {
    btn.addEventListener('click', () => {
      wb.op.heightM = parseFloat(btn.dataset.oph);
      document.querySelectorAll('[data-oph]').forEach((b) => b.classList.toggle('active', b === btn));
      recomputeVisibility(); rebuildOverlayTexture(); rebuild3DTacticalLines(); drawBottomProfile();
    });
  });
  $('slVisRange').addEventListener('input', (e) => {
    wb.op.rangeM = parseFloat(e.target.value);
    $('vVisRange').textContent = `${wb.op.rangeM} m`;
    recomputeVisibility(); rebuildOverlayTexture();
  });
  $('btnCanopyBlock').addEventListener('click', () => {
    wb.includeCanopyLOS = !wb.includeCanopyLOS;
    $('btnCanopyBlock').classList.toggle('active', wb.includeCanopyLOS);
    syncDynamicI18n();
    recomputeVisibility(); rebuildOverlayTexture(); rebuild3DTacticalLines(); drawBottomProfile();
  });
  $('btnRunViewshed').addEventListener('click', () => {
    wb.layer = 'viewshed'; $('selLayer').value = 'viewshed';
    recomputeVisibility(); rebuildOverlayTexture();
  });

  // Atmo / Env Controls
  document.querySelectorAll('[data-weather]').forEach((btn) => {
    btn.addEventListener('click', () => { env.applyWeatherPreset(btn.dataset.weather); syncEnvControls(); refreshAllAnalytics(); });
  });
  document.querySelectorAll('[data-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = TIME_PRESETS[btn.dataset.time];
      if (p) { env.state.localHour = p.hour; env.state.headlampOn = p.id === 'night'; syncEnvControls(); refreshAllAnalytics(); }
    });
  });
  $('slRain').addEventListener('input', (e) => { env.state.rainMmH = parseFloat(e.target.value); env.state.weatherPreset = 'custom'; syncEnvControls(); refreshAllAnalytics(); });
  $('slFog').addEventListener('input', (e) => { env.state.fogDensity = parseFloat(e.target.value) / 100; env.state.weatherPreset = 'custom'; syncEnvControls(); refreshAllAnalytics(); });
  $('slHumid').addEventListener('input', (e) => { env.state.humidity = parseFloat(e.target.value) / 100; env.state.weatherPreset = 'custom'; syncEnvControls(); refreshAllAnalytics(); });
  $('slWind').addEventListener('input', (e) => { env.state.windSpeed = parseFloat(e.target.value); env.state.weatherPreset = 'custom'; syncEnvControls(); });
  $('slHour').addEventListener('input', (e) => { env.state.localHour = parseFloat(e.target.value); syncEnvControls(); refreshAllAnalytics(); });
  $('slSeason').addEventListener('input', (e) => { env.setSeasonIndex(parseFloat(e.target.value) / 100); syncEnvControls(); refreshAllAnalytics(); });
  $('btnHeadlamp').addEventListener('click', () => { env.state.headlampOn = !env.state.headlampOn; syncEnvControls(); });
  $('btnAudio').addEventListener('click', () => {
    const on = acoustics.toggle();
    $('btnAudio').classList.toggle('active', on);
    syncDynamicI18n();
  });

  // Ops Script, Recorder & Exporter Listeners
  selScen.addEventListener('change', () => loadScenarioById(selScen.value));
  $('btnRunScript').addEventListener('click', () => {
    if (!recorder.isRecording()) {
      recorder.startRecording(env.state.simTimeS);
      $('btnRec').classList.add('danger');
      $('btnRec').textContent = t('btn_rec_stop');
    }
    runner.start();
  });
  $('btnPauseScript').addEventListener('click', () => runner.pause());
  $('btnResetScript').addEventListener('click', () => runner.reset());
  $('btnApplyScript').addEventListener('click', () => {
    try {
      runner.load($('scriptEditor').value);
      appendOpsLog(t('ops_custom_ok'));
    } catch (e) {
      appendOpsLog(t('ops_err', { msg: e.message }));
    }
  });

  $('btnRec').addEventListener('click', () => {
    if (!recorder.isRecording()) {
      recorder.startRecording(env.state.simTimeS);
      $('btnRec').classList.add('danger');
      $('btnRec').textContent = t('btn_rec_stop');
    } else {
      recorder.stopRecording(env.state.simTimeS);
      $('btnRec').classList.remove('danger');
      $('btnRec').textContent = t('btn_rec_start');
      $('slReplay').max = Math.max(0.1, recorder.getDuration()).toFixed(1);
    }
  });
  $('btnReplayPlay').addEventListener('click', () => {
    if (!recorder.getFrames().length) return;
    if (recorder.isRecording()) $('btnRec').click();
    const on = !recorder.isReplaying();
    recorder.setReplaying(on);
    $('btnReplayPlay').textContent = on ? t('btn_replay_pause') : t('btn_replay_play');
  });
  $('slReplay').addEventListener('input', (e) => {
    const frame = recorder.seek(parseFloat(e.target.value));
    if (frame) applyReplayFrame(frame);
  });

  $('btnExpAar').addEventListener('click', () => downloadText('ibgl_ops_aar.json', recorder.exportAarJson(), 'application/json'));
  $('btnExpGeo').addEventListener('click', () => downloadText('ibgl_ops_route.geojson', recorder.exportRouteGeoJson(field, wb.route?.pts, wb.waypoints), 'application/geo+json'));
  $('btnExpCsv').addEventListener('click', () => downloadText('ibgl_ops_telemetry.csv', recorder.exportTelemetryCsv(), 'text/csv'));

  function applyReplayFrame(f) {
    wb.unitPos = { x: f.x, z: f.z };
    $('vReplay').textContent = `${f.t.toFixed(1)} s`;
    $('slReplay').value = f.t;
    rebuild3DTacticalLines();
  }

  // ---- Input Handling on 3D Canvas & 2D Map ----
  const keys = Object.create(null);
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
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
      const sens = wb.zoom === 8 ? 0.25 : wb.zoom === 4 ? 0.5 : 1.0;
      if (wb.camMode === 'ground') {
        groundLoco.state.yaw -= dx * 0.004 * sens;
        groundLoco.state.pitch = clamp(groundLoco.state.pitch - dy * 0.0035 * sens, -1.4, 1.3);
      } else if (wb.camMode === 'drone') {
        droneCam.yaw -= dx * 0.0045 * sens;
        droneCam.pitch = clamp(droneCam.pitch - dy * 0.004 * sens, -1.45, 0.45);
      } else {
        orbCtl.look(dx, dy, sens);
      }
    },
    isMapMode: () => wb.camMode === 'orbital',
    onPan(dx, dy) {
      if (wb.camMode !== 'orbital') return;
      orbCtl.pan(dx, dy, field, glCanvas.clientHeight || 600);
    },
    onRotate(dAngle) {
      if (wb.camMode === 'orbital') orbCtl.rotate(dAngle);
    },
    onTilt(dcy) {
      if (wb.camMode === 'orbital') orbCtl.tilt(dcy);
    },
    onPinch(ddist, ratio) {
      if (wb.camMode === 'orbital') {
        orbCtl.pinch(ratio, field);
      } else if (wb.camMode === 'drone') {
        droneCam.agl = clamp(droneCam.agl - ddist * 0.35, 18, 240);
      } else {
        pinchAccum += ddist;
        if (pinchAccum > 38) {
          wb.zoom = wb.zoom === 1 ? 4 : 8;
          pinchAccum = 0;
          syncDynamicI18n();
        } else if (pinchAccum < -38) {
          wb.zoom = wb.zoom === 8 ? 4 : 1;
          pinchAccum = 0;
          syncDynamicI18n();
        }
      }
    },
    onTap(clientX, clientY) {
      const hit = renderer.pickTerrainPoint(clientX, clientY, field, wb.vertExag, wb.showCanopy3D);
      if (hit) handleTerrainAction(hit.x, hit.z);
    },
    onDoubleTap(clientX, clientY) {
      if (wb.camMode !== 'orbital') return;
      const hit = renderer.pickTerrainPoint(clientX, clientY, field, wb.vertExag, wb.showCanopy3D);
      if (hit) orbCtl.flyTo(hit.x, hit.z, field, 0.54);
      else orbCtl.zoomBy(0.58, field);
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
      if (wb.camMode === 'orbital') orbCtl.zoomBy(0.68, field);
      else if (wb.camMode === 'drone') droneCam.agl = clamp(droneCam.agl - 24, 18, 240);
      else { wb.zoom = wb.zoom === 1 ? 4 : 8; syncDynamicI18n(); }
    },
    onZoomOut() {
      if (wb.camMode === 'orbital') orbCtl.zoomBy(1.45, field);
      else if (wb.camMode === 'drone') droneCam.agl = clamp(droneCam.agl + 24, 18, 240);
      else { wb.zoom = wb.zoom === 8 ? 4 : 1; syncDynamicI18n(); }
    },
    onSnapNorth() { orbCtl.snapNorth(); },
    onToggleTopView() {
      if (wb.camMode !== 'orbital') setCameraMode('orbital');
      return orbCtl.toggleTopView();
    },
    onHome() {
      if (field.isStateMacro) {
        orbCtl.reset({ tx: 0, tz: 0, yaw: 0.08, pitch: -0.82, dist: field.L * 0.46, immediate: false });
      } else {
        loadIbglSector('state:roraima');
      }
    },
    onSelectLayer(layer) {
      wb.layer = layer;
      if ($('selLayer')) $('selLayer').value = layer;
      rebuildOverlayTexture();
    },
    onSelectCamMode(mode) { setCameraMode(mode); },
    onToggleFlag(flag) {
      if (flag === 'contours') $('btnContours')?.click();
      else if (flag === 'grid') $('btnGrid')?.click();
      else if (flag === 'trees') $('btnTrees')?.click();
      else if (flag === 'chm3d') $('btnCanopy3d')?.click();
      else if (flag === 'split2d') setLayout(wb.layout === 'split' ? '3d' : 'split');
    }
  });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
  });

  // Mobile Drawers & Touch Controls
  const inspectorEl = $('inspector');
  const dockEl = $('bottomDock');
  const backdropEl = $('drawerBackdrop');
  function closeMobileDrawers() {
    inspectorEl?.classList.remove('drawer-open');
    dockEl?.classList.remove('drawer-open');
    backdropEl?.classList.remove('open');
    $('btnMobilePanel')?.classList.remove('active');
    $('btnMobileProfile')?.classList.remove('active');
  }
  $('btnMobilePanel')?.addEventListener('click', () => {
    const opening = !inspectorEl?.classList.contains('drawer-open');
    closeMobileDrawers();
    if (opening && inspectorEl) {
      inspectorEl.classList.add('drawer-open');
      backdropEl?.classList.add('open');
      $('btnMobilePanel')?.classList.add('active');
    }
  });
  $('btnMobileProfile')?.addEventListener('click', () => {
    const opening = !dockEl?.classList.contains('drawer-open');
    closeMobileDrawers();
    if (opening && dockEl) {
      dockEl.classList.add('drawer-open');
      backdropEl?.classList.add('open');
      $('btnMobileProfile')?.classList.add('active');
      requestAnimationFrame(() => drawBottomProfile());
    }
  });
  $('btnMobileTouch')?.addEventListener('click', () => {
    touchManual = !touchCtl.isTouchPadVisible();
    updateTouchPadVisibility();
  });
  $('btnInspectorClose')?.addEventListener('click', closeMobileDrawers);
  $('btnDockClose')?.addEventListener('click', closeMobileDrawers);
  backdropEl?.addEventListener('click', closeMobileDrawers);
  window.addEventListener('resize', () => {
    if (wb.layout !== '2d') {
      renderer.resize();
      opticsHud.resize();
    }
  });
  glCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (wb.camMode === 'orbital') {
      orbCtl.handleWheel(e, field, glCanvas.clientHeight || 600);
    }
  }, { passive: false });

  mapCanvas.addEventListener('pointerdown', (e) => {
    const pt = map2d.clientToWorld(e.clientX, e.clientY, field);
    if (!pt) return;
    if (e.button === 2 || e.shiftKey) {
      orbCtl.flyTo(pt.x, pt.z, field, 1);
    } else {
      handleTerrainAction(pt.x, pt.z);
    }
  });
  mapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Initialize Scenario 1 + Analytics
  loadScenarioById(BUILT_IN_SCENARIOS[0].id);
  const preferPassivos = field.isStateMacro || qs.get('origem') === 'jogo' || Number.isFinite(urlLat);
  if (field.isStateMacro) {
    applyScaleProportions();
  }
  if (preferPassivos) {
    wb.layer = 'passivos';
    $('selLayer').value = 'passivos';
  }
  setLayout(wb.layout);
  updateTouchPadVisibility();
  syncDynamicI18n();
  if (preferPassivos) {
    inspectCoordinate(0, 0);
    if (field.isStateMacro) refreshAllAnalytics();
    else {
      rebuildOverlayTexture();
      rebuild3DTacticalLines();
    }
  }
  $('loader').classList.add('hidden');

  // ---- Main Render & Simulation Loop ----
  let lastT = performance.now();
  let fpsCount = 0, fpsTimer = lastT, fpsVal = 60, hudTimer = 0, rayTimer = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    env.step(dt);

    // Camera movement
    const tAxes = touchCtl ? touchCtl.getAxes() : { fwd: 0, right: 0, up: 0, boost: false };
    const fwd = clamp((keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) + tAxes.fwd, -1, 1);
    const right = clamp((keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + tAxes.right, -1, 1);
    const upIn = clamp((keys.e ? 1 : 0) - (keys.q ? 1 : 0) + tAxes.up, -1, 1);
    const boost = Boolean(keys.shift || tAxes.boost);
    if (wb.camMode === 'ground') {
      groundLoco.step(dt, { forward: fwd, right, up: 0, run: boost }, env.state);
    } else if (wb.camMode === 'drone') {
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
      layer: wb.layer,
      camMode: wb.camMode,
      flags: { contours: wb.showContours, grid: wb.showGrid, trees: wb.showTrees, chm3d: wb.showCanopy3D, split2d: wb.layout === 'split' }
    });

    // Scripted mission runner step
    if (runner.isRunning()) {
      const stepRes = runner.step(dt);
      if (stepRes && stepRes.unitPos) {
        wb.unitPos = stepRes.unitPos;
        rebuild3DTacticalLines();
      }
      $('scriptClock').textContent = `T+${runner.getElapsed().toFixed(1)}s / ${runner.getScript().durationS.toFixed(1)}s · ${t('ops_running')}`;
    } else if (runner.getScript()) {
      $('scriptClock').textContent = `T+${runner.getElapsed().toFixed(1)}s / ${runner.getScript().durationS.toFixed(1)}s · ${runner.getElapsed() > 0 ? t('ops_paused') : t('ops_ready')}`;
    }

    // Replay playback
    if (recorder.isReplaying()) {
      const rFrame = recorder.stepReplay(dt, parseFloat($('selReplaySpd').value) || 1);
      if (rFrame) applyReplayFrame(rFrame);
      else $('btnReplayPlay').textContent = t('btn_replay_play');
    }

    const activePos = wb.unitPos || (wb.camMode === 'ground' ? groundLoco.state : wb.inspectPt);
    const activeSurf = field.surfaceCondition(activePos.x, activePos.z, env.state);
    wb.lastAtmo = atmoSys.evaluate(dt, env.state, activeSurf, wb.camMode === 'ground' ? groundLoco.state.agl : 180);

    // Record telemetry snapshot if REC active
    if (recorder.isRecording()) {
      const g = field.toGeo(activePos.x, activePos.z);
      const pedo = sampleGeologyAt(field, geoGrid, activePos.x, activePos.z, env.state);
      recorder.recordFrame({
        x: activePos.x,
        z: activePos.z,
        elevASL: pedo.elevASL,
        mgrs: g.mgrs,
        geoCode: pedo.unit.code,
        bearingKpa: pedo.bearingKpa,
        waterDepth: activeSurf.waterDepth,
        mudDepth: activeSurf.mudDepth,
        rainMmH: env.state.rainMmH,
        localHour: env.state.localHour,
        trafficLabel: wb.mobilityProfile
      }, env.state.simTimeS);
      $('slReplay').max = Math.max(0.1, recorder.getDuration()).toFixed(1);
    }

    // Update 3D audio
    const streamVec = field.nearestStreamVector(activePos.x, activePos.z);
    acoustics.update(dt, {
      envState: env.state,
      atmo: wb.lastAtmo,
      loco: wb.camMode === 'ground' ? groundLoco.state : { yaw: orbitalCam.yaw, agl: 120, speed: 0, brushContact: 0, stepTriggered: false, surface: activeSurf },
      streamVec,
      ecoSummary: { chorusLevel: 0.6, birdChorus: 0.5, cicadaChorus: 0.2, frogChorus: 0.2 }
    });

    const cam = getActiveCamera();
    field._vertExag = wb.vertExag * (field.macroVertBoost || 1.0);
    if (!field.isStateMacro && wb.showTrees && wb.layout !== '2d') {
      const camAgl = cam.eyeY / Math.max(0.5, field._vertExag) - field.groundHeight(cam.eyeX, cam.eyeZ);
      if (camAgl < 480) {
        const batch = treeStreamer.streamAround(cam.eyeX, cam.eyeZ, env.state);
        if (batch.dirty) renderer.uploadTreeData(batch);
      }
    }

    const rStats = wb.layout !== '2d'
      ? renderer.render({
          field,
          cam,
          envState: env.state,
          atmo: wb.lastAtmo,
          opts: {
            overlayAlpha: wb.layer === 'cbers_sat' ? 0 : wb.overlayAlpha,
            showContours: wb.showContours,
            showGrid: wb.showGrid,
            showCanopy3D: wb.showCanopy3D,
            showTrees: wb.showTrees,
            showCbersBox: wb.showCbersBox,
            vertExag: wb.vertExag,
            opticalMode: wb.opticalMode,
            visualGrade: wb.visualGrade,
            fovDeg: wb.zoom === 8 ? 9 : wb.zoom === 4 ? 18 : 56,
            camMode: wb.camMode,
            playerPos: [groundLoco.state.x, groundLoco.state.y, groundLoco.state.z]
          }
        })
      : { draws: 0 };

    if (wb.layout !== '2d') {
      if (now - rayTimer >= 95) {
        rayTimer = now;
        const skipR = wb.showTrees ? (wb.camMode === 'ground' ? 88 : wb.camMode === 'drone' ? 100 : 0) : 0;
        wb.lastTargetHit = renderer.raycastCenter(field, wb.vertExag, wb.showCanopy3D, skipR);
      }
      opticsHud.draw({
        cam,
        mode: wb.camMode,
        opticalMode: wb.opticalMode,
        zoom: wb.zoom,
        visualGrade: wb.visualGrade,
        loco: wb.camMode === 'ground' ? groundLoco.state : null,
        atmo: wb.lastAtmo,
        envState: env.state,
        field,
        targetHit: wb.lastTargetHit,
        showTrees: wb.showTrees,
        showCanopy3D: wb.showCanopy3D,
        isSynthetic: false,
        t,
        projectToScreen: renderer.projectToScreen,
        municipalities: RORAIMA_MUNICIPALITIES
      });
    }

    if (wb.layout !== '3d') {
      map2d.draw({ field, state: { ...wb, cam }, t });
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
    const wId = env.state.weatherPreset || 'humid_mist';
    const sum = summary || (!field.isStateMacro ? field.passives?.summary : null);
    const sx = field.isStateMacro ? 0 : Math.round(clamp(spawnX || 0, -580, 580));
    const sz = field.isStateMacro ? 0 : Math.round(clamp(spawnZ || 0, -580, 580));
    const plano = {
      origem: 'ibgl_ops',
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
      resumo: `IBGL-OPS · ${targetName} (${tLat.toFixed(4)}, ${tLon.toFixed(4)}) · ${fmtHour(env.state.localHour)} · ${wId}`,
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
      const spRaw = wb.camMode === 'ground'
        ? { x: groundLoco.state.x, z: groundLoco.state.z }
        : (wb.waypoints && wb.waypoints.length ? wb.waypoints[0] : (wb.inspectPt || { x: 0, z: 0 }));
      const objRaw = (wb.waypoints && wb.waypoints.length > 1)
        ? wb.waypoints[wb.waypoints.length - 1]
        : (wb.losTarget || null);
      const geo = field.toGeo(spRaw.x || 0, spRaw.z || 0);
      launchFpsAt({
        lat: field.isStateMacro ? geo.lat : field.area.lat,
        lon: field.isStateMacro ? geo.lon : field.area.lon,
        name: field.municipality || field.sectorLabel || 'Roraima',
        spawnX: spRaw.x || 0,
        spawnZ: spRaw.z || 0,
        alvoX: objRaw ? objRaw.x : null,
        alvoZ: objRaw ? objRaw.z : null,
        summary: field.passives?.summary || null
      });
    });
  }

  window.__ibglOps = { getField: () => field, getGeoGrid: () => geoGrid, loadIbglSector, wb, env, runner, recorder, orbitalCam, droneCam, groundLoco, i18n, refreshAllAnalytics };
  requestAnimationFrame(frame);
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById('loaderMsg');
  if (el) el.textContent = 'Error loading IBGL-OPS: ' + (err && err.message ? err.message : err);
});
