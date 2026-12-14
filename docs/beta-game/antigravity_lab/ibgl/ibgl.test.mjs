/* ibgl/ibgl.test.mjs — Unit & Integration Tests for IBGL-OPS (AO São João da Baliza 1001120) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createEnvironmentState, PROVENANCE } from './env_state.js';
import { createBalizaField, latLonToUtmMgrs } from './geo_baliza.js';
import { GEO_UNITS, buildGeologyGrid, sampleGeologyAt, sampleGeologicalTransect } from './geology.js';
import { TRAFFIC_CLASS, computeTrafficabilityGrid, solveTerrainRoute } from './mobility.js';
import { computeOpticalRangeM, computeLineOfSight, computeViewshed } from './visibility.js';
import { BUILT_IN_SCENARIOS, validateMissionScript, createMissionRunner, createSessionRecorder } from './ops_script.js';
import { createAtmosphereSystem } from './atmosphere.js';
import { DEFAULT_LANG, TRANSLATIONS, createI18n } from './i18n.js';
import { createBiomeTreeStreamer } from './biome_trees.js';
import { generateSyntheticTerrain } from './terrain_synth.js';
import { createCanvasGestureController, createOrbitalMapController, isMobileDevice } from './mobile_touch.js';
import {
  RORAIMA_BBOX,
  RORAIMA_MUNICIPALITIES,
  RORAIMA_LANDMARKS,
  isInsideRoraimaBbox,
  clampToRoraima,
  findMunicipalityAt,
  decodeDeltaPolyline,
  clipRoraimaVectorsToSector,
  classifyRoraimaPixel,
  searchRoraimaPlaces,
  nearestFpsSectorForPoint,
  extractPassivesForSector
} from './roraima_state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadBalizaSync() {
  const dirDados = path.resolve(__dirname, '../copias_referencia/dados/1001120');
  const dirSolo = path.resolve(__dirname, '../solo_ia/saida/1001120');
  const dirInfra = path.resolve(__dirname, '../infra/saida/1001120');
  const dirCbers = path.resolve(__dirname, '../cbers2m/saida/1001120');

  const area = JSON.parse(fs.readFileSync(path.join(dirDados, 'area.json'), 'utf8'));
  const infra = JSON.parse(fs.readFileSync(path.join(dirInfra, 'infra.json'), 'utf8'));
  const cbersMeta = JSON.parse(fs.readFileSync(path.join(dirCbers, 'cbers_2m.json'), 'utf8'));
  const soloMeta = JSON.parse(fs.readFileSync(path.join(dirSolo, 'solo_v2.json'), 'utf8'));

  const readInt16 = (dir, name) => {
    const b = fs.readFileSync(path.join(dir, name));
    return new Int16Array(b.buffer, b.byteOffset, b.byteLength / 2);
  };
  const readUint8 = (dir, name) => {
    const b = fs.readFileSync(path.join(dir, name));
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  };

  return createBalizaField({
    area,
    relevo: readInt16(dirDados, area.relevo.arquivo),
    chao: readInt16(dirDados, area.chao.arquivo),
    dossel: readInt16(dirDados, area.dossel.arquivo),
    dossel10: readUint8(dirDados, area.dossel10.arquivo),
    classes: readUint8(dirDados, area.classes.arquivo),
    classesV2: readUint8(dirSolo, 'classes_v2.bin'),
    infra,
    cbersMeta,
    soloMeta
  });
}

test('Geodetics & Multi-Sensor Baliza 1001120 Loader (DEM + dossel10 + classes_v2 + OSM)', () => {
  const utm = latLonToUtmMgrs(0.68987, -59.877369);
  assert.equal(utm.zone, 21);
  assert.equal(utm.band, 'N');
  assert.match(utm.mgrs, /^21N [A-Z]{2} \d{5} \d{5}$/);

  const field = loadBalizaSync();
  assert.equal(field.nr, 201);
  assert.equal(field.nc, 400);
  assert.ok(field.roadPolylines.length > 0, 'OSM roads loaded inside Baliza AO');
  assert.ok(field.contourPolylines.length >= 2, '10m topographic contours extracted');

  const g = field.toGeo(0, 0);
  assert.ok(Math.abs(g.lat - 0.68987) < 0.001);
  assert.ok(Math.abs(g.lon - (-59.877369)) < 0.001);
});

test('Geology & Pedology: Guiana Shield units, wet bearing drop & vertical cross-section', () => {
  const field = loadBalizaSync();
  const geoGrid = buildGeologyGrid(field);
  assert.equal(geoGrid.length, 201 * 201);

  const dryEnv = createEnvironmentState({ weather: 'dry_clear', season: 'dry' });
  const wetEnv = createEnvironmentState({ weather: 'heavy_squall', season: 'wet' });
  wetEnv.state.rainAccumulation = 1.0;

  const pt = field.area.rios[0].pts[0];
  const dryGeo = sampleGeologyAt(field, geoGrid, pt[0], pt[1], dryEnv.state);
  const wetGeo = sampleGeologyAt(field, geoGrid, pt[0], pt[1], wetEnv.state);
  assert.ok(GEO_UNITS.some((u) => u.code === dryGeo.unit.code));
  assert.ok(wetGeo.bearingKpa < dryGeo.bearingKpa, 'wet squall drops soil bearing capacity');

  const transect = sampleGeologicalTransect(field, geoGrid, -650, 380, 480, -320, wetEnv.state, 60);
  assert.equal(transect.samples.length, 61);
  assert.ok(transect.samples[0].bedrockTopASL < transect.samples[0].saproliteBottomASL);
  assert.ok(transect.samples[0].groundASL <= transect.samples[0].canopyTopASL);
});

test('Mobility & A* Route Solver: Weather/season shifts 4x4 trafficability and finds least-cost route', () => {
  const field = loadBalizaSync();
  const geoGrid = buildGeologyGrid(field);
  const dryEnv = createEnvironmentState({ weather: 'dry_clear', season: 'dry' });
  const wetEnv = createEnvironmentState({ weather: 'heavy_squall', season: 'wet' });
  wetEnv.state.rainAccumulation = 1.0;

  const tDry = computeTrafficabilityGrid(field, geoGrid, dryEnv.state, 'wheeled_4x4');
  const tWet = computeTrafficabilityGrid(field, geoGrid, wetEnv.state, 'wheeled_4x4');
  assert.ok(tWet.stats.noGoPct >= tDry.stats.noGoPct, 'wet season increases 4x4 NO-GO area');

  const tFoot = computeTrafficabilityGrid(field, geoGrid, wetEnv.state, 'dismounted');
  const wps = [{ x: 640, z: 720 }, { x: -480, z: -120 }];
  const route = solveTerrainRoute(field, tFoot, wps, wetEnv.state);
  assert.ok(route.pts.length > 20, 'A* solved multi-node route across Baliza');
  assert.ok(route.totalDistM > 1000);
  assert.ok(route.estTimeMin > 5);
});

test('Visibility: Canopy LOS blocking, 360 viewshed & optical range degradation in squall vs thermal', () => {
  const field = loadBalizaSync();
  const atmoSys = createAtmosphereSystem(field.area.lat, field.area.lon);
  const clearEnv = createEnvironmentState({ weather: 'dry_clear', localHour: 11.0 });
  const squallEnv = createEnvironmentState({ weather: 'heavy_squall', localHour: 22.5 });

  const atmoClear = atmoSys.evaluate(0.1, clearEnv.state, { canopyCover: 0.2 }, 10);
  const atmoNightSquall = atmoSys.evaluate(0.1, squallEnv.state, { canopyCover: 0.2 }, 10);

  const rngClear = computeOpticalRangeM(clearEnv.state, atmoClear, 'standard');
  const rngNightStd = computeOpticalRangeM(squallEnv.state, atmoNightSquall, 'standard');
  const rngNightThermal = computeOpticalRangeM(squallEnv.state, atmoNightSquall, 'thermal_sim');

  assert.ok(rngNightStd < rngClear, 'night squall degrades unaided optical range');
  assert.ok(rngNightThermal > rngNightStd, 'simulated thermal penetrates night darkness better than unaided');

  const losNoCanopy = computeLineOfSight(field, { x: -320, z: -380, heightM: 12 }, { x: 360, z: 140, heightM: 2 }, { includeCanopy: false, envState: clearEnv.state, atmo: atmoClear });
  const losCanopy = computeLineOfSight(field, { x: -320, z: -380, heightM: 12 }, { x: 360, z: 140, heightM: 2 }, { includeCanopy: true, envState: clearEnv.state, atmo: atmoClear });
  assert.ok(losCanopy.samples.length > 20);
  assert.ok(losNoCanopy.totalDistM > 500);

  const vs = computeViewshed(field, -320, -380, 15, 1200, true, clearEnv.state, atmoClear, 'standard');
  assert.equal(vs.grid.length, 201 * 201);
  assert.ok(vs.visiblePct > 0 && vs.visiblePct <= 100);
});

test('Scripted Ops Runner, Validation, Session Recorder, Replay & GeoJSON/CSV/AAR Exports', () => {
  const field = loadBalizaSync();
  const bad = validateMissionScript('{bad json');
  assert.equal(bad.valid, false);

  const actions = [];
  const runner = createMissionRunner((ev) => actions.push(ev));
  runner.load(BUILT_IN_SCENARIOS[0]);
  runner.start();
  for (let i = 0; i < 60; i++) runner.step(0.5); // advance 30s
  assert.ok(actions.some((a) => a.action === 'setWeather'));
  assert.ok(actions.some((a) => a.action === 'setSeason'));
  assert.ok(runner.getLogs().length >= 3);

  const rec = createSessionRecorder();
  rec.startRecording(0);
  rec.recordFrame({ x: 100, z: 200, elevASL: 120, mgrs: '21N AA 00000 00000', geoCode: 'LATO', bearingKpa: 210, waterDepth: 0, mudDepth: 0.02, rainMmH: 0, localHour: 8.5, trafficLabel: 'wheeled_4x4' }, 0.3);
  rec.recordFrame({ x: 120, z: 180, elevASL: 121, mgrs: '21N AA 00020 00020', geoCode: 'LATO', bearingKpa: 205, waterDepth: 0, mudDepth: 0.03, rainMmH: 7.5, localHour: 8.6, trafficLabel: 'wheeled_4x4' }, 0.8);
  rec.stopRecording(1.0);

  const aar = JSON.parse(rec.exportAarJson());
  assert.equal(aar.schema, 'IBGL-OPS-AAR-v1');
  assert.equal(aar.frameCount, 2);

  const gj = JSON.parse(rec.exportRouteGeoJson(field, [{ x: 0, z: 0, y: 120 }, { x: 100, z: 100, y: 122 }], [{ x: 0, z: 0, label: 'SP' }]));
  assert.equal(gj.type, 'FeatureCollection');
  assert.equal(gj.features.length, 2);

  const csv = rec.exportTelemetryCsv();
  assert.ok(csv.includes('t_s,x_m,z_m,elev_asl_m,mgrs'));
  assert.ok(csv.split('\n').length === 3);

  const seeked = rec.seek(0.4);
  assert.ok(seeked && seeked.x >= 100);
});

test('Provenance guardrail preserves Measured vs Simulated distinction', () => {
  const env = createEnvironmentState();
  const statuses = new Set(env.state.provenance.map((p) => p.status));
  assert.ok(statuses.has(PROVENANCE.MEASURED));
  assert.ok(statuses.has(PROVENANCE.SIMULATED));
});

test('i18n: Default English US and full 4-language key parity (EN, PT, ES, ZH)', () => {
  assert.equal(DEFAULT_LANG, 'en');
  const i18n = createI18n();
  assert.equal(i18n.getLang(), 'en');

  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  for (const code of ['pt', 'es', 'zh']) {
    const keys = Object.keys(TRANSLATIONS[code]).sort();
    assert.deepEqual(keys, enKeys, `Translation keys mismatch for ${code}`);
    for (const k of keys) {
      assert.ok(typeof TRANSLATIONS[code][k] === 'string' && TRANSLATIONS[code][k].length > 0, `Empty key ${k} in ${code}`);
    }
  }
});

test('Synthetic Unknown Terrain Generator: Jungle Valley vs Savanna Lavrado', () => {
  const synJ = generateSyntheticTerrain({ preset: 'jungle_valley', seed: 1234 });
  const synS = generateSyntheticTerrain({ preset: 'savanna_lavrado', seed: 1234 });

  assert.equal(synJ.isSynthetic, true);
  assert.equal(synJ.nr, 201);
  assert.equal(synJ.nc, 400);
  assert.equal(synS.isSynthetic, true);

  let sumJ = 0, sumS = 0;
  for (let i = 0; i < synJ.canopy10M.length; i++) {
    sumJ += synJ.canopy10M[i];
    sumS += synS.canopy10M[i];
  }
  const meanJ = sumJ / synJ.canopy10M.length;
  const meanS = sumS / synS.canopy10M.length;
  assert.ok(meanJ > meanS + 5.0, `Synthetic jungle CHM (${meanJ.toFixed(1)}m) must exceed savanna (${meanS.toFixed(1)}m)`);
});

test('Biome Tree Streamer: Generates Multi-Species Jungle/Savanna Trees, Tufts, Understory & Grass', () => {
  const field = loadBalizaSync();
  const env = createEnvironmentState({ weather: 'dry_clear', season: 'transition' });
  const streamer = createBiomeTreeStreamer(field);
  const batch = streamer.streamAround(-250, 250, env.state, true);

  assert.ok(batch.trunkCount > 10, `Expected streamed trees on Baliza edge, got ${batch.trunkCount}`);
  assert.ok(batch.branchCount > batch.trunkCount * 3, `Expected curved multi-segment skeletons (${batch.branchCount} vs ${batch.trunkCount} trunks)`);
  const totalTufts = batch.tuftCounts.reduce((a, b) => a + b, 0);
  assert.ok(totalTufts > 0, `Expected 3D foliage tufts, got ${totalTufts}`);
  assert.ok(batch.countsByBiome.jungle > 0, 'Expected Jungle stems near forest');
  assert.ok(batch.countsByBiome.savanna >= 0);

  // Ground-anchored stems (trunks & understory) never spawn in open water or on OSM roads
  for (let i = 0; i < batch.branchCount; i++) {
    const o = i * 16;
    const x = batch.branchData[o];
    const y = batch.branchData[o + 1];
    const z = batch.branchData[o + 2];
    if (y <= field.groundHeight(x, z) + 0.1) {
      assert.notEqual(field.baseLandClass(x, z), 3, 'Never place tree bases in open water');
      assert.ok(field.roadDistance(x, z) >= 6.0, 'Never place tree bases on OSM roads');
    }
  }
  for (let m = 0; m < 3; m++) {
    const arr = batch.understoryByMesh[m];
    for (let i = 0; i < batch.understoryCounts[m]; i++) {
      const x = arr[i * 8];
      const z = arr[i * 8 + 2];
      assert.notEqual(field.baseLandClass(x, z), 3, 'Never place understory in open water');
      assert.ok(field.roadDistance(x, z) >= 5.0, 'Never place understory on OSM roads');
    }
  }

  // Synthetic Savanna (Lavrado) generates 4x4m bunchgrass carpet tiles
  const synSav = generateSyntheticTerrain({ preset: 'savanna_lavrado', seed: 1234 });
  const savStreamer = createBiomeTreeStreamer(synSav);
  const savBatch = savStreamer.streamAround(400, 400, env.state, true);
  assert.ok(
    savBatch.grassDenseCount + savBatch.grassSparseCount > 0,
    `Expected savanna bunchgrass tiles, got dense=${savBatch.grassDenseCount}, sparse=${savBatch.grassSparseCount}`
  );
});

test('10. Mobile Multi-Touch Gesture Controller & Device Detection', () => {
  assert.equal(isMobileDevice({ innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }) }), true);
  assert.equal(isMobileDevice({ innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) }), false);

  let looks = [];
  let pans = [];
  let pinches = [];
  let taps = [];
  const g = createCanvasGestureController({
    onLook: (dx, dy) => looks.push([dx, dy]),
    onPan: (dx, dy) => pans.push([dx, dy]),
    onPinch: (dd, ratio) => pinches.push([dd, ratio]),
    onTap: (x, y) => taps.push([x, y]),
  });

  // Single tap
  g.pointerDown({ pointerId: 1, clientX: 100, clientY: 120, button: 0, pointerType: 'touch' });
  g.pointerMove({ pointerId: 1, clientX: 102, clientY: 121 });
  g.pointerUp({ pointerId: 1, clientX: 102, clientY: 121, button: 0, pointerType: 'touch' });
  assert.equal(taps.length, 1);
  assert.equal(looks.length, 1);

  // Single drag > 5px (no tap)
  g.pointerDown({ pointerId: 2, clientX: 50, clientY: 50, button: 0, pointerType: 'touch' });
  g.pointerMove({ pointerId: 2, clientX: 70, clientY: 60 });
  g.pointerUp({ pointerId: 2, clientX: 70, clientY: 60, button: 0, pointerType: 'touch' });
  assert.equal(taps.length, 1);
  assert.deepEqual(looks[1], [20, 10]);

  // Two-finger pinch + pan
  g.pointerDown({ pointerId: 10, clientX: 100, clientY: 100, pointerType: 'touch' });
  g.pointerDown({ pointerId: 11, clientX: 200, clientY: 100, pointerType: 'touch' });
  assert.equal(g.getActiveCount(), 2);
  g.pointerMove({ pointerId: 11, clientX: 240, clientY: 120 });
  assert.ok(pinches.length >= 1 && pinches[0][0] > 30, 'Pinch distance should increase');
  assert.ok(pans.length >= 1, '2-finger move should emit pan');
  g.pointerUp({ pointerId: 11, clientX: 240, clientY: 120, pointerType: 'touch' });
  g.pointerUp({ pointerId: 10, clientX: 100, clientY: 100, pointerType: 'touch' });
  assert.equal(g.getActiveCount(), 0);

  // Main-Map style MapMode (1-finger touch pan, 2-finger pinch+rotate+tilt, double-tap)
  let mPans = [];
  let mRots = [];
  let mTilts = [];
  let mDbl = [];
  const gMap = createCanvasGestureController({
    isMapMode: () => true,
    onPan: (dx, dy) => mPans.push([dx, dy]),
    onRotate: (da) => mRots.push(da),
    onTilt: (dy) => mTilts.push(dy),
    onDoubleTap: (x, y) => mDbl.push([x, y]),
  });
  gMap.pointerDown({ pointerId: 20, clientX: 100, clientY: 100, pointerType: 'touch' });
  gMap.pointerMove({ pointerId: 20, clientX: 130, clientY: 115 });
  gMap.pointerUp({ pointerId: 20, clientX: 130, clientY: 115, pointerType: 'touch' });
  assert.deepEqual(mPans[0], [30, 15]);

  gMap.pointerDown({ pointerId: 21, clientX: 100, clientY: 200, pointerType: 'touch' });
  gMap.pointerDown({ pointerId: 22, clientX: 200, clientY: 200, pointerType: 'touch' });
  gMap.pointerMove({ pointerId: 21, clientX: 100, clientY: 220 });
  gMap.pointerMove({ pointerId: 22, clientX: 200, clientY: 220 });
  assert.ok(mTilts.length >= 1, 'Parallel 2-finger vertical drag should emit tilt in MapMode');
  gMap.pointerMove({ pointerId: 22, clientX: 200, clientY: 255 });
  assert.ok(mRots.length >= 1, '2-finger twist should emit rotation in MapMode');
  gMap.pointerUp({ pointerId: 22, clientX: 200, clientY: 255, pointerType: 'touch' });
  gMap.pointerUp({ pointerId: 21, clientX: 100, clientY: 220, pointerType: 'touch' });

  // Double-tap within 300ms
  gMap.pointerDown({ pointerId: 30, clientX: 150, clientY: 150, pointerType: 'touch' });
  gMap.pointerUp({ pointerId: 30, clientX: 150, clientY: 150, pointerType: 'touch' });
  gMap.pointerDown({ pointerId: 31, clientX: 152, clientY: 151, pointerType: 'touch' });
  gMap.pointerUp({ pointerId: 31, clientX: 152, clientY: 151, pointerType: 'touch' });
  assert.equal(mDbl.length, 1);

  // Damped Orbital Map Controller
  const mockField = { L: 4000, half: 2000 };
  const orb = createOrbitalMapController({ tx: 0, tz: 0, yaw: 0.4, pitch: -0.7, dist: 500 });
  orb.pan(40, -20, mockField, 600);
  orb.zoomBy(0.8, mockField);
  orb.step(0.05);
  assert.ok(orb.cam.tx !== 0 || orb.cam.tz !== 0, 'Orbital controller should damp toward panned target');
  assert.ok(orb.cam.dist < 500, 'Orbital controller should damp toward zoomed distance');
  orb.snapNorth();
  for (let i = 0; i < 40; i++) orb.step(0.05);
  assert.ok(Math.abs(orb.cam.yaw) < 0.01, 'snapNorth should return yaw smoothly to 0');
  const isTop = orb.toggleTopView();
  assert.equal(isTop, true);
  assert.ok(orb.cam.tPitch < -1.32);
  // Touchpad 2-finger pan (deltaMode===0 + deltaX!==0) vs mouse wheel zoom (deltaY===120)
  const prevDist = orb.cam.tDist;
  orb.handleWheel({ deltaMode: 0, deltaX: 18, deltaY: 12, ctrlKey: false }, mockField, 600);
  assert.equal(orb.cam.tDist, prevDist, 'Touchpad pan should not zoom');
  orb.handleWheel({ deltaMode: 0, deltaX: 0, deltaY: -120, ctrlKey: false }, mockField, 600);
  assert.ok(orb.cam.tDist < prevDist, 'Mouse wheel scroll up should zoom in');
});

test('11. Roraima Statewide Engine: 15 Municipalities, Vectors, Land Cover & Search', () => {
  assert.equal(RORAIMA_MUNICIPALITIES.length, 15);
  assert.ok(RORAIMA_LANDMARKS.length >= 6);
  assert.equal(isInsideRoraimaBbox(2.8208, -60.6720), true);
  assert.equal(isInsideRoraimaBbox(-23.5, -46.6), false);
  const clamped = clampToRoraima(90, -10);
  assert.ok(clamped.lat <= RORAIMA_BBOX[3] && clamped.lon <= RORAIMA_BBOX[2]);

  const docsDir = path.resolve(__dirname, '../../site-teste-novo/docs');
  const muns = JSON.parse(fs.readFileSync(path.join(docsDir, 'leve_mun.json'), 'utf8'));
  const lugares = JSON.parse(fs.readFileSync(path.join(docsDir, 'leve_lugares.json'), 'utf8'));
  const riosJson = JSON.parse(fs.readFileSync(path.join(docsDir, 'rios.json'), 'utf8'));
  const estradasJson = JSON.parse(fs.readFileSync(path.join(docsDir, 'estradas.json'), 'utf8'));

  assert.equal(findMunicipalityAt(2.8208, -60.6720, muns), 'Boa Vista');
  assert.equal(findMunicipalityAt(4.4788, -61.1390, muns), 'Pacaraima');
  assert.equal(findMunicipalityAt(0.9387, -60.4236, muns), 'Rorainópolis');

  const poly = decodeDeltaPolyline(-64.85, -1.6, 10000, [1000, 2000, 50, -50]);
  assert.equal(poly.length, 2);
  assert.ok(Math.abs(poly[0][0] - (-64.75)) < 1e-6);

  // Clip real Roraima roads & rivers around Boa Vista (4x4 km) and macro Roraima (764 km)
  const bvVec = clipRoraimaVectorsToSector(riosJson, estradasJson, 2.8208, -60.6720, 4000, { macroMode: false });
  assert.ok(bvVec.estradas.length > 0, 'Boa Vista 4x4km sector should contain real OSM roads');
  assert.ok(bvVec.rios.length > 0, 'Boa Vista 4x4km sector should contain Rio Branco / igarapés');

  const macroVec = clipRoraimaVectorsToSector(riosJson, estradasJson, 1.85, -61.85, 764000, { macroMode: true });
  assert.ok(macroVec.rios.length > 10 && macroVec.estradas.length > 5, 'State macro mode should include major Roraima rivers & highways');

  // Classification
  const jungle = classifyRoraimaPixel(0, 0, 30, 80, 25, 200, 120);
  assert.equal(jungle.cls, 0);
  assert.ok(jungle.chmM >= 15);
  const tepui = classifyRoraimaPixel(5, 1, 140, 130, 115, 300, 2100);
  assert.equal(tepui.cls, 1);
  assert.ok(tepui.chmM < 3);

  // Accent-insensitive place search
  const resTepequem = searchRoraimaPlaces('tepequem', lugares);
  assert.ok(resTepequem.some((x) => /Tepequ[eé]m/i.test(x.name)));
  const resPac = searchRoraimaPlaces('pacaraima', lugares);
  assert.ok(resPac.length >= 1);

  assert.equal(nearestFpsSectorForPoint(0.69, -59.88), '1001120');
  assert.equal(nearestFpsSectorForPoint(4.14, -59.95), '989572');
});

test('12. Environmental Passives Spatial Extractor (INPE, Queimadas, DETER, PRODES, Hotspots, FUNAI TIs)', () => {
  const docsDir = path.resolve(__dirname, '../../site-teste-novo/docs');
  const readJson = (f) => JSON.parse(fs.readFileSync(path.join(docsDir, f), 'utf8'));
  const passivesData = {
    inpe: readJson('leve_inpe.json'),
    queim: readJson('leve_queim.json'),
    deter: readJson('leve_deter.json'),
    prodes: readJson('leve_prodes.json'),
    calor: readJson('leve_calor.json'),
    ti: readJson('leve_ti.json')
  };

  // Caroebe high-passive coordinate discovered from leve_inpe.json (635 ha fire event)
  const carRes = extractPassivesForSector(passivesData, 1.1094, -59.4730, 4000);
  assert.ok(carRes.summary.inpeCount > 0, `Expected INPE fire events at Caroebe, got ${carRes.summary.inpeCount}`);
  assert.ok(carRes.summary.totalQueimadaHa > 0, `Expected burned hectares > 0, got ${carRes.summary.totalQueimadaHa}`);
  assert.ok(carRes.queimadaRingsForFps.length > 0, 'Expected FPS queimada scar polygons');
  assert.ok(carRes.focosForFps.length > 0, 'Expected FPS focos (real or synthesized scar origins)');
  assert.ok(carRes.summary.primaryPoints.length > 0, 'Expected priority passive anchor points');
  assert.ok(carRes.summary.enemyCountEst >= 4, `Expected >=4 scaled enemies, got ${carRes.summary.enemyCountEst}`);
  for (const ring of carRes.queimadaRingsForFps) {
    for (const [x, z] of ring) {
      assert.ok(Math.abs(x) <= 2040.001 && Math.abs(z) <= 2040.001, `Vertex clamped outside 4x4 km sector: (${x}, ${z})`);
    }
  }

  // Normandia / Raposa Serra do Sol Indigenous Land point (containment inside large TI)
  const tiRes = extractPassivesForSector(passivesData, 3.95, -60.20, 4000);
  assert.ok(tiRes.summary.tiNames.length > 0, `Expected FUNAI Indigenous Land detection, got ${JSON.stringify(tiRes.summary.tiNames)}`);
});
