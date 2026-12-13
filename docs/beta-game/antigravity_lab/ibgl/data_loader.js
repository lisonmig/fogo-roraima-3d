/* ibgl/data_loader.js — Loads REAL 4x4 km Roraima datasets from antigravity_lab/
   Zero external/missing parent dependencies: loads directly from copias_referencia/dados/ and areas_4km/.
   Provides bilinear ground elevation (chao), canopy height (dossel), land-cover class, slope,
   nearest drainage vector, and continuous HAND wetness field for Package A/B/C. */

export const IBGL_SITES = Object.freeze([
  { id: '1001120', name: 'São João da Baliza', biome: 'Dense Forest + Vereda + Savanna', path: '../copias_referencia/dados/1001120/', spawn: [-160, 220] },
  { id: '1013596', name: 'Caracaraí', biome: 'Amazonian Lowland & Igarapés', path: '../copias_referencia/dados/1013596/', spawn: [0, 0] },
  { id: '989572',  name: 'Normandia', biome: 'Lavrado Savanna & Gallery Forest', path: '../copias_referencia/dados/989572/', spawn: [120, -140] },
  { id: '996608',  name: 'Bonfim', biome: 'Savanna-Forest Ecotone', path: '../copias_referencia/dados/996608/', spawn: [-80, 120] },
  { id: '1013587', name: 'Cantá', biome: 'Forest Edge & Agricultural Mosaic', path: '../areas_4km/1013587/', spawn: [60, 60] },
  { id: '996639',  name: 'Amajari', biome: 'Piedmont Forest & Veredas', path: '../areas_4km/996639/', spawn: [-100, -100] }
]);

// Standard land cover classes (classes.bin): 0=mata, 1=lavrado, 2=vereda, 3=agua, 4=sem_dado
// Optional classes_v2.bin adds: 5=roca_pasto, 6=solo_exposto, 7=capoeira_borda
export const CLASS_NAMES = Object.freeze({
  0: 'Dense Forest (Mata)',
  1: 'Savanna (Lavrado)',
  2: 'Palm Swamp (Vereda)',
  3: 'Open Water',
  4: 'Unclassified',
  5: 'Pasture / Clearing',
  6: 'Exposed Soil',
  7: 'Secondary Forest Edge'
});

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/**
 * Computes a deterministic drainage proximity & lowland wetness grid (HAND proxy)
 * from area.rios polylines, ground elevation, and land cover classes.
 * Pure function — testable in Node with synthetic grids.
 */
export function buildHydrologyGrid(area, groundMeters, classes, nr, nc) {
  const L = area.lado_m || 4000;
  const half = L * 0.5;
  const step = L / (nr - 1);
  const distToStream = new Float32Array(nr * nr);
  distToStream.fill(9999);

  // Rasterize distance to all river/drainage segments
  const rios = area.rios || [];
  const segs = [];
  for (let r = 0; r < rios.length; r++) {
    const pts = rios[r].pts || [];
    const halfW = Math.max(2.0, (rios[r].largura_m || 4.0) * 0.5);
    for (let k = 0; k < pts.length - 1; k++) {
      segs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], halfW]);
    }
  }

  // Only update cells within a bounding box of each segment for fast startup (< 12 ms)
  const INFLUENCE = 140;
  for (let s = 0; s < segs.length; s++) {
    const [ax, az, bx, bz, halfW] = segs[s];
    const minX = Math.max(0, Math.floor((Math.min(ax, bx) - INFLUENCE + half) / step));
    const maxX = Math.min(nr - 1, Math.ceil((Math.max(ax, bx) + INFLUENCE + half) / step));
    const minZ = Math.max(0, Math.floor((Math.min(az, bz) - INFLUENCE + half) / step));
    const maxZ = Math.min(nr - 1, Math.ceil((Math.max(az, bz) + INFLUENCE + half) / step));
    const abx = bx - ax, abz = bz - az;
    const ab2 = Math.max(1e-4, abx * abx + abz * abz);

    for (let j = minZ; j <= maxZ; j++) {
      const wz = j * step - half;
      for (let i = minX; i <= maxX; i++) {
        const wx = i * step - half;
        const t = clamp(((wx - ax) * abx + (wz - az) * abz) / ab2, 0, 1);
        const cx = ax + abx * t;
        const cz = az + abz * t;
        const d = Math.max(0, Math.hypot(wx - cx, wz - cz) - halfW);
        const idx = j * nr + i;
        if (d < distToStream[idx]) distToStream[idx] = d;
      }
    }
  }

  // Compute local depression / lowland wetness (0..1) and channel depth carving
  const wetness = new Float32Array(nr * nr);
  const channelCarve = new Float32Array(nr * nr);

  // Local neighborhood mean height (simple 5x5 average) for depression detection
  for (let j = 0; j < nr; j++) {
    for (let i = 0; i < nr; i++) {
      const idx = j * nr + i;
      const d = distToStream[idx];
      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cls = classes[cj * nc + ci];

      // Carve subtle stream bed right along channels
      if (d < 16) {
        const u = 1 - d / 16;
        channelCarve[idx] = 1.15 * u * u;
      }

      // Compute relative elevation vs 80m neighborhood
      let sum = 0, cnt = 0;
      for (let dj = -2; dj <= 2; dj++) {
        const jj = clamp(j + dj, 0, nr - 1);
        for (let di = -2; di <= 2; di++) {
          const ii = clamp(i + di, 0, nr - 1);
          sum += groundMeters[jj * nr + ii];
          cnt++;
        }
      }
      const localRelief = groundMeters[idx] - sum / cnt;
      const lowBonus = clamp(-localRelief / 3.5, 0, 0.65);

      let w = 0;
      if (cls === 3) w = 1.0;
      else if (cls === 2) w = 0.72; // vereda palm swamp is naturally wet
      else if (cls === 0) w = 0.25; // forest retains more humidity than open savanna
      else w = 0.12;

      if (d < 120) {
        w = Math.max(w, Math.exp(-d / 28) * 0.96);
      }
      wetness[idx] = clamp(w + lowBonus * 0.45, 0, 1);
    }
  }

  return { distToStream, wetness, channelCarve, segs };
}

/**
 * Wraps raw typed arrays into a fast, queryable TerrainField object.
 * Usable in both browser and Node unit tests.
 */
export function createTerrainField({ area, relevo, chao, dossel, classes, classesV2, corImg = null, siteMeta = null }) {
  const L = area.lado_m || 4000;
  const half = L * 0.5;
  const nr = area.relevo.n || 201;
  const nc = area.classes.n || 400;
  const pr = L / (nr - 1);
  const pc = L / nc;

  const baseM = area.relevo.base_m || 0;
  const unRel = area.relevo.unidade_m ?? 0.1;
  const unChao = area.chao?.unidade_m ?? 0.1;
  const baseChao = area.chao?.base_m ?? baseM;
  const unDos = area.dossel?.unidade_m ?? 0.1;
  const baseDos = area.dossel?.base_m ?? 0;

  const groundM = new Float32Array(nr * nr);
  const canopyM = new Float32Array(nr * nr);

  for (let i = 0; i < nr * nr; i++) {
    const rH = relevo[i] * unRel;
    const cH = chao ? chao[i] * unChao + (baseChao - baseM) : rH;
    groundM[i] = Math.min(rH, cH);
    canopyM[i] = dossel ? Math.max(0, dossel[i] * unDos + baseDos) : 0;
  }

  const hydro = buildHydrologyGrid(area, groundM, classes, nr, nc);

  // Apply gentle stream bed carving to groundM so flooded channels sit below banks
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < nr * nr; i++) {
    groundM[i] -= hydro.channelCarve[i];
    if (groundM[i] < minY) minY = groundM[i];
    if (groundM[i] > maxY) maxY = groundM[i];
  }

  function sampleGrid(arr, x, z) {
    const fx = clamp((x + half) / pr, 0, nr - 1.001);
    const fz = clamp((z + half) / pr, 0, nr - 1.001);
    const i = fx | 0, j = fz | 0;
    const tx = fx - i, tz = fz - j;
    const k = j * nr + i;
    return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - tz) +
           (arr[k + nr] * (1 - tx) + arr[k + nr + 1] * tx) * tz;
  }

  function groundHeight(x, z) {
    return sampleGrid(groundM, x, z);
  }

  function canopyHeight(x, z) {
    return sampleGrid(canopyM, x, z);
  }

  function baseWetness(x, z) {
    return sampleGrid(hydro.wetness, x, z);
  }

  function streamDistance(x, z) {
    return sampleGrid(hydro.distToStream, x, z);
  }

  function landClass(x, z) {
    const i = clamp(Math.floor((x + half) / pc), 0, nc - 1);
    const j = clamp(Math.floor((z + half) / pc), 0, nc - 1);
    const idx = j * nc + i;
    return classesV2 ? classesV2[idx] : classes[idx];
  }

  function baseLandClass(x, z) {
    const i = clamp(Math.floor((x + half) / pc), 0, nc - 1);
    const j = clamp(Math.floor((z + half) / pc), 0, nc - 1);
    return classes[j * nc + i];
  }

  function slopeAndNormal(x, z) {
    const e = 3.0;
    const hx0 = groundHeight(x - e, z);
    const hx1 = groundHeight(x + e, z);
    const hz0 = groundHeight(x, z - e);
    const hz1 = groundHeight(x, z + e);
    const gx = (hx1 - hx0) / (2 * e);
    const gz = (hz1 - hz0) / (2 * e);
    const invLen = 1 / Math.hypot(-gx, 1, -gz);
    return {
      nx: -gx * invLen,
      ny: invLen,
      nz: -gz * invLen,
      gx,
      gz,
      slope: Math.hypot(gx, gz) // tan(theta)
    };
  }

  function nearestStreamVector(x, z) {
    let bestD2 = Infinity;
    let bestDx = 1, bestDz = 0;
    const segs = hydro.segs;
    for (let s = 0; s < segs.length; s++) {
      const [ax, az, bx, bz] = segs[s];
      const abx = bx - ax, abz = bz - az;
      const ab2 = Math.max(1e-4, abx * abx + abz * abz);
      const t = clamp(((x - ax) * abx + (z - az) * abz) / ab2, 0, 1);
      const dx = (ax + abx * t) - x;
      const dz = (az + abz * t) - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestDx = dx;
        bestDz = dz;
      }
    }
    const dist = Math.sqrt(bestD2);
    return {
      dist: Number.isFinite(dist) ? dist : 9999,
      angle: Math.atan2(bestDz, bestDx),
      dx: bestDx,
      dz: bestDz
    };
  }

  /**
   * Computes dynamic surface hydrology (Package A + C):
   * combines measured terrain/drainage with simulated season water table & rainfall.
   */
  function surfaceCondition(x, z, envState) {
    const cls = baseLandClass(x, z);
    const wet0 = baseWetness(x, z);
    const dStream = streamDistance(x, z);
    const canopy = canopyHeight(x, z);
    const canopyCover = clamp(canopy / 18.0, 0, 1);

    const rainFactor = clamp((envState.rainAccumulation || 0) * 0.75 + (envState.rainMmH || 0) / 30, 0, 1);
    const seasonW = envState.seasonIndex ?? 0.5;
    const soilMoisture = clamp(
      wet0 * (0.55 + 0.55 * seasonW) + (envState.baseSoilMoisture ?? 0.45) * 0.32 + rainFactor * 0.38,
      0, 1
    );

    // Flooded water depth (m): streams, open water, and flooded veredas during wet season / heavy rain
    let waterDepth = 0;
    if (cls === 3) {
      waterDepth = 0.85 + Math.max(0, envState.waterTableOffsetM || 0) * 0.6;
    } else {
      const streamFlood = dStream < (6 + seasonW * 18 + rainFactor * 10)
        ? clamp(1 - dStream / (8 + seasonW * 20 + rainFactor * 12), 0, 1) * (0.28 + Math.max(0, envState.waterTableOffsetM || 0) * 0.55 + rainFactor * 0.22)
        : 0;
      const veredaFlood = cls === 2 && (seasonW > 0.45 || rainFactor > 0.5)
        ? clamp((soilMoisture - 0.68) * 1.4, 0, 0.42)
        : 0;
      waterDepth = Math.max(streamFlood, veredaFlood);
    }

    // Mud depth (m): saturated soil when not deeply submerged
    const mudDepth = waterDepth > 0.25
      ? 0.08
      : clamp((soilMoisture - 0.54) / 0.46, 0, 1) * (cls === 2 ? 0.28 : cls === 0 ? 0.22 : 0.16);

    let surfaceType = 'firm_soil';
    if (waterDepth >= 0.08) surfaceType = 'shallow_water';
    else if (mudDepth >= 0.05) surfaceType = 'mud';
    else if (cls === 0 || canopyCover > 0.45) surfaceType = envState.litterDryness > 0.45 && rainFactor < 0.25 ? 'dry_litter' : 'damp_litter';
    else surfaceType = 'savanna_ground';

    return {
      cls,
      clsName: CLASS_NAMES[landClass(x, z)] || CLASS_NAMES[cls],
      canopyHeight: canopy,
      canopyCover,
      soilMoisture,
      mudDepth,
      waterDepth,
      surfaceType,
      streamDist: dStream
    };
  }

  /** Finds a scenic ecotone spawn point near forest edge + stream/vereda */
  function pickInterestingSpawn() {
    let bestX = 0, bestZ = 0, bestScore = -1;
    for (let z = -1200; z <= 1200; z += 40) {
      for (let x = -1200; x <= 1200; x += 40) {
        const c = canopyHeight(x, z);
        const dS = streamDistance(x, z);
        const cls = baseLandClass(x, z);
        const cNear = Math.max(canopyHeight(x + 30, z), canopyHeight(x - 30, z), canopyHeight(x, z + 30), canopyHeight(x, z - 30));
        // Prefer dry forest edge / clearing overlooking tall >16m forest and 14-48m from a stream
        let score = 0;
        if (c > 3 && c < 14) score += 2.2;
        if (cNear > 16) score += 2.4;
        if (dS >= 14 && dS <= 48) score += 3.0;
        if (cls === 0 || cls === 2) score += 1.4;
        if (score > bestScore) {
          bestScore = score;
          bestX = x;
          bestZ = z;
        }
      }
    }
    return [bestX, bestZ];
  }

  return {
    area,
    siteMeta,
    L,
    half,
    nr,
    nc,
    pr,
    pc,
    baseM,
    minY,
    maxY,
    groundM,
    canopyM,
    classes,
    classesV2,
    hydro,
    corImg,
    groundHeight,
    canopyHeight,
    baseWetness,
    streamDistance,
    landClass,
    baseLandClass,
    slopeAndNormal,
    nearestStreamVector,
    surfaceCondition,
    pickInterestingSpawn
  };
}

async function fetchBin(url, TypedArrayCtor, expectedLen) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = await res.arrayBuffer();
  const arr = new TypedArrayCtor(buf);
  if (expectedLen && arr.length !== expectedLen) {
    throw new Error(`Unexpected size for ${url}: ${arr.length} vs ${expectedLen}`);
  }
  return arr;
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function loadSiteField(siteId) {
  const meta = IBGL_SITES.find((s) => s.id === siteId) || IBGL_SITES[0];
  const base = meta.path;
  const areaRes = await fetch(base + 'area.json', { cache: 'no-cache' });
  if (!areaRes.ok) throw new Error(`Could not load ${base}area.json`);
  const area = await areaRes.json();

  const nr = area.relevo.n;
  const nc = area.classes.n;

  const [relevo, chao, dossel, classes, corImg, classesV2] = await Promise.all([
    fetchBin(base + area.relevo.arquivo, Int16Array, nr * nr),
    area.chao ? fetchBin(base + area.chao.arquivo, Int16Array, nr * nr).catch(() => null) : Promise.resolve(null),
    area.dossel ? fetchBin(base + area.dossel.arquivo, Int16Array, nr * nr).catch(() => null) : Promise.resolve(null),
    fetchBin(base + area.classes.arquivo, Uint8Array, nc * nc),
    area.cor ? loadImage(base + area.cor.arquivo) : Promise.resolve(null),
    fetchBin(`../solo_ia/saida/${meta.id}/classes_v2.bin`, Uint8Array, nc * nc).catch(() => null)
  ]);

  return createTerrainField({ area, relevo, chao, dossel, classes, classesV2, corImg, siteMeta: meta });
}
