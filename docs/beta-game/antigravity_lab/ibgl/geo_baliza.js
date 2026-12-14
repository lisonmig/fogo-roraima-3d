/* ibgl/geo_baliza.js — Multi-Sensor Geodetic & Terrain Engine for AO São João da Baliza (1001120, 4x4 km)
   Integrates:
   - Copernicus DEM GLO-30 (20 m bare-earth chao.bin + surface relevo.bin)
   - Meta/WRI High-Res Canopy Height Model (10 m dossel10.bin uint8 * 0.25m + 20 m dossel.bin)
   - Sentinel-2 L2A 10 m imagery & 8-class solo_ia land cover (classes_v2.bin) + 5-class baseline (classes.bin)
   - CBERS-4A WPM 2 m central 1600x1600 m orthorectified RGB (cbers_2m.png)
   - OpenStreetMap road vectors (infra.json) & D8 drainage network (area.json rios)
   - Exact WGS84 <-> UTM Zone 21N <-> MGRS coordinate conversion
   Pure ES module (Node + browser compatible). */

export const BALIZA_AO = Object.freeze({
  id: '1001120',
  name: 'São João da Baliza',
  lat: 0.68987,
  lon: -59.877369,
  ladoM: 4000
});

export const CLASS_V2_NAMES = Object.freeze({
  0: 'Dense Forest (Mata)',
  1: 'Savanna (Lavrado)',
  2: 'Palm Swamp (Vereda)',
  3: 'Open Water',
  4: 'Unclassified',
  5: 'Pasture / Clearing (Roça-Pasto)',
  6: 'Exposed Soil / Track',
  7: 'Forest Edge (Capoeira)'
});

const DEG = Math.PI / 180;
const METERS_PER_DEG_LAT = 110574.0;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/**
 * Exact WGS84 -> UTM -> MGRS conversion (valid worldwide, tested for Roraima UTM 20N/21N).
 */
export function latLonToUtmMgrs(lat, lon) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9996;

  const zone = Math.floor((lon + 180) / 6) + 1;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * DEG;
  const phi = lat * DEG;
  const lam = lon * DEG;

  const sinP = Math.sin(phi), cosP = Math.cos(phi), tanP = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * sinP * sinP);
  const T = tanP * tanP;
  const C = ep2 * cosP * cosP;
  const A = cosP * (lam - lon0);

  const M = a * (
    (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * Math.pow(e2, 3) / 256) * phi
    - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * Math.pow(e2, 3) / 1024) * Math.sin(2 * phi)
    + (15 * e2 * e2 / 256 + 45 * Math.pow(e2, 3) / 1024) * Math.sin(4 * phi)
    - (35 * Math.pow(e2, 3) / 3072) * Math.sin(6 * phi)
  );

  const easting = 500000 + k0 * N * (
    A + (1 - T + C) * Math.pow(A, 3) / 6
    + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5) / 120
  );
  let northing = k0 * (
    M + N * tanP * (
      A * A / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4) / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6) / 720
    )
  );
  if (lat < 0) northing += 10000000;

  // MGRS Latitude Band (C..X omitting I,O)
  const bands = 'CDEFGHJKLMNPQRSTUVWXX';
  const bandIdx = clamp(Math.floor((lat + 80) / 8), 0, bands.length - 1);
  const band = bands[bandIdx];

  // MGRS 100km Square Column & Row letters
  const set = ((zone - 1) % 6) + 1;
  const colSets = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
  const colLetters = colSets[(set - 1) % 3];
  const e100k = Math.floor(easting / 100000);
  const colLetter = colLetters[(e100k - 1 + 8) % 8];

  const rowLetters = set % 2 === 1 ? 'ABCDEFGHJKLMNPQRSTUV' : 'FGHJKLMNPQRSTUVABCDE';
  const n100k = Math.floor(northing / 100000) % 20;
  const rowLetter = rowLetters[n100k];

  const e5 = String(Math.floor(easting % 100000)).padStart(5, '0');
  const n5 = String(Math.floor(northing % 100000)).padStart(5, '0');

  return {
    zone,
    band,
    easting: Math.round(easting),
    northing: Math.round(northing),
    mgrs: `${zone}${band} ${colLetter}${rowLetter} ${e5} ${n5}`
  };
}

/** Converts local AO meters (x East, z South from AO center) to WGS84, UTM & MGRS */
export function localToGeo(area, x, z) {
  const lat0 = area?.lat ?? BALIZA_AO.lat;
  const lon0 = area?.lon ?? BALIZA_AO.lon;
  const mPerDegLon = 111320.0 * Math.cos(lat0 * DEG);
  const lat = lat0 - z / METERS_PER_DEG_LAT;
  const lon = lon0 + x / Math.max(1e-3, mPerDegLon);
  const utm = latLonToUtmMgrs(lat, lon);
  return { lat, lon, ...utm };
}

function buildDistanceField(segs, nr, L, influenceM) {
  const half = L * 0.5;
  const step = L / (nr - 1);
  const distGrid = new Float32Array(nr * nr);
  distGrid.fill(9999);

  for (let s = 0; s < segs.length; s++) {
    const [ax, az, bx, bz, halfW] = segs[s];
    const minX = Math.max(0, Math.floor((Math.min(ax, bx) - influenceM + half) / step));
    const maxX = Math.min(nr - 1, Math.ceil((Math.max(ax, bx) + influenceM + half) / step));
    const minZ = Math.max(0, Math.floor((Math.min(az, bz) - influenceM + half) / step));
    const maxZ = Math.min(nr - 1, Math.ceil((Math.max(az, bz) + influenceM + half) / step));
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
        if (d < distGrid[idx]) distGrid[idx] = d;
      }
    }
  }
  return distGrid;
}

export function createBalizaField({
  area,
  relevo,
  chao = null,
  dossel = null,
  dossel10 = null,
  classes,
  classesV2 = null,
  infra = null,
  corImg = null,
  cbersImg = null,
  cbersMeta = null,
  soloMeta = null
}) {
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
  const unDos10 = area.dossel10?.unidade_m ?? 0.25;

  const groundM = new Float32Array(nr * nr);
  const canopy20M = new Float32Array(nr * nr);
  const canopy10M = new Float32Array(nc * nc);

  for (let i = 0; i < nr * nr; i++) {
    const rH = relevo[i] * unRel;
    const cH = chao ? chao[i] * unChao + (baseChao - baseM) : rH;
    groundM[i] = Math.min(rH, cH);
    canopy20M[i] = dossel ? Math.max(0, dossel[i] * unDos + baseDos) : 0;
  }

  for (let i = 0; i < nc * nc; i++) {
    if (dossel10 && dossel10.length === nc * nc) {
      canopy10M[i] = dossel10[i] * unDos10;
    } else {
      const gx = clamp(Math.floor(((i % nc) / nc) * (nr - 1)), 0, nr - 1);
      const gz = clamp(Math.floor((Math.floor(i / nc) / nc) * (nr - 1)), 0, nr - 1);
      canopy10M[i] = canopy20M[gz * nr + gx];
    }
  }

  // Extract river segments
  const streamSegs = [];
  const rios = area.rios || [];
  for (let r = 0; r < rios.length; r++) {
    const pts = rios[r].pts || [];
    const hw = Math.max(2.0, (rios[r].largura_m || 4.0) * 0.5);
    for (let k = 0; k < pts.length - 1; k++) {
      streamSegs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], hw]);
    }
  }

  // Extract OSM road segments clipped to [-half-200, half+200]
  const roadPolylines = [];
  const roadSegs = [];
  if (infra && Array.isArray(infra.estradas)) {
    infra.estradas.forEach((road) => {
      const pts = road.pts || [];
      const hw = Math.max(2.5, (road.largura_m || 6.0) * 0.5);
      const clipped = [];
      const clipPad = Math.max(300, pr * 2);
      for (let k = 0; k < pts.length; k++) {
        const px = pts[k][0], pz = pts[k][1];
        if (Math.abs(px) <= half + clipPad && Math.abs(pz) <= half + clipPad) {
          clipped.push([px, pz]);
        }
        if (k < pts.length - 1) {
          const ax = pts[k][0], az = pts[k][1], bx = pts[k + 1][0], bz = pts[k + 1][1];
          if ((Math.abs(ax) <= half + clipPad && Math.abs(az) <= half + clipPad) ||
              (Math.abs(bx) <= half + clipPad && Math.abs(bz) <= half + clipPad)) {
            roadSegs.push([ax, az, bx, bz, hw]);
          }
        }
      }
      if (clipped.length >= 2) {
        roadPolylines.push({ tipo: road.tipo || 'unclassified', widthM: road.largura_m || 6.0, pts: clipped });
      }
    });
  }

  const distToStream = buildDistanceField(streamSegs, nr, L, Math.max(160, pr * 2.5));
  const distToRoad = buildDistanceField(roadSegs, nr, L, Math.max(180, pr * 2.5));

  // Carve stream beds gently & compute HAND wetness proxy
  const wetness = new Float32Array(nr * nr);
  const channelCarve = new Float32Array(nr * nr);

  for (let j = 0; j < nr; j++) {
    for (let i = 0; i < nr; i++) {
      const idx = j * nr + i;
      const d = distToStream[idx];
      if (L <= 20000 && d < 16) {
        const u = 1 - d / 16;
        channelCarve[idx] = 1.1 * u * u;
      }

      let sum = 0, cnt = 0;
      for (let dj = -2; dj <= 2; dj++) {
        const jj = clamp(j + dj, 0, nr - 1);
        for (let di = -2; di <= 2; di++) {
          const ii = clamp(i + di, 0, nr - 1);
          sum += groundM[jj * nr + ii];
          cnt++;
        }
      }
      const localRelief = groundM[idx] - sum / cnt;
      const lowBonus = clamp(-localRelief / 3.5, 0, 0.65);

      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cls = classes[cj * nc + ci];

      let w = cls === 3 ? 1.0 : cls === 2 ? 0.72 : cls === 0 ? 0.25 : 0.14;
      if (d < 120) w = Math.max(w, Math.exp(-d / 28) * 0.96);
      wetness[idx] = clamp(w + lowBonus * 0.45, 0, 1);
    }
  }

  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < nr * nr; i++) {
    groundM[i] -= channelCarve[i];
    if (groundM[i] < minY) minY = groundM[i];
    if (groundM[i] > maxY) maxY = groundM[i];
  }

  // Precompute slope (deg), Laplacian curvature & geographic uncertainty grid
  const slopeDegGrid = new Float32Array(nr * nr);
  const curvatureGrid = new Float32Array(nr * nr);
  const uncertaintyGrid = new Float32Array(nr * nr);
  const cbersHalf = (cbersMeta?.lado_m || 1600) * 0.5;

  for (let j = 0; j < nr; j++) {
    const wz = j * pr - half;
    const j0 = Math.max(0, j - 1), j1 = Math.min(nr - 1, j + 1);
    for (let i = 0; i < nr; i++) {
      const wx = i * pr - half;
      const i0 = Math.max(0, i - 1), i1 = Math.min(nr - 1, i + 1);
      const idx = j * nr + i;

      const hx0 = groundM[j * nr + i0], hx1 = groundM[j * nr + i1];
      const hz0 = groundM[j0 * nr + i], hz1 = groundM[j1 * nr + i];
      const dxSpan = Math.max(1, (i1 - i0) * pr);
      const dzSpan = Math.max(1, (j1 - j0) * pr);
      const gx = (hx1 - hx0) / dxSpan;
      const gz = (hz1 - hz0) / dzSpan;
      slopeDegGrid[idx] = Math.atan(Math.hypot(gx, gz)) / DEG;

      // Positive = convex ridge crest, negative = concave hollow/valley
      const meanNbr = (hx0 + hx1 + hz0 + hz1) * 0.25;
      curvatureGrid[idx] = groundM[idx] - meanNbr;

      // Spatial & sensor uncertainty (0 = high confidence CBERS 2m open, 1 = high CHM/DEM canopy ambiguity)
      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cH = canopy10M[cj * nc + ci];
      const inCbers = Boolean(cbersMeta || cbersImg) && Math.abs(wx) <= cbersHalf && Math.abs(wz) <= cbersHalf;
      let unc = inCbers ? 0.14 : 0.34;
      unc += clamp(cH / 32, 0, 0.45); // Meta/WRI CHM ±2.8 m & Copernicus DEM canopy penetration bias
      if (distToStream[idx] < 24) unc += 0.16; // D8 inferred drainage uncertainty
      uncertaintyGrid[idx] = clamp(unc, 0, 1);
    }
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

  function elevationASL(x, z) {
    return baseM + groundHeight(x, z);
  }

  function canopyHeight(x, z) {
    const fx = clamp((x + half) / pc - 0.5, 0, nc - 1.001);
    const fz = clamp((z + half) / pc - 0.5, 0, nc - 1.001);
    const i = fx | 0, j = fz | 0;
    const tx = fx - i, tz = fz - j;
    const k = j * nc + i;
    return (canopy10M[k] * (1 - tx) + canopy10M[k + 1] * tx) * (1 - tz) +
           (canopy10M[k + nc] * (1 - tx) + canopy10M[k + nc + 1] * tx) * tz;
  }

  function baseLandClass(x, z) {
    const i = clamp(Math.floor((x + half) / pc), 0, nc - 1);
    const j = clamp(Math.floor((z + half) / pc), 0, nc - 1);
    return classes[j * nc + i];
  }

  function landClassV2(x, z) {
    const i = clamp(Math.floor((x + half) / pc), 0, nc - 1);
    const j = clamp(Math.floor((z + half) / pc), 0, nc - 1);
    const idx = j * nc + i;
    return classesV2 ? classesV2[idx] : classes[idx];
  }

  function slopeAndNormal(x, z) {
    const e = Math.max(3.0, pr * 0.25);
    const hx0 = groundHeight(x - e, z);
    const hx1 = groundHeight(x + e, z);
    const hz0 = groundHeight(x, z - e);
    const hz1 = groundHeight(x, z + e);
    const gx = (hx1 - hx0) / (2 * e);
    const gz = (hz1 - hz0) / (2 * e);
    const invLen = 1 / Math.hypot(-gx, 1, -gz);
    const slope = Math.hypot(gx, gz);
    return {
      nx: -gx * invLen,
      ny: invLen,
      nz: -gz * invLen,
      gx,
      gz,
      slope,
      slopeDeg: Math.atan(slope) / DEG
    };
  }

  function baseWetness(x, z) { return sampleGrid(wetness, x, z); }
  function streamDistance(x, z) { return sampleGrid(distToStream, x, z); }
  function roadDistance(x, z) { return sampleGrid(distToRoad, x, z); }
  function uncertaintyAt(x, z) { return sampleGrid(uncertaintyGrid, x, z); }
  function curvatureAt(x, z) { return sampleGrid(curvatureGrid, x, z); }

  function nearestStreamVector(x, z) {
    let bestD2 = Infinity, bestDx = 1, bestDz = 0;
    for (let s = 0; s < streamSegs.length; s++) {
      const [ax, az, bx, bz] = streamSegs[s];
      const abx = bx - ax, abz = bz - az;
      const ab2 = Math.max(1e-4, abx * abx + abz * abz);
      const t = clamp(((x - ax) * abx + (z - az) * abz) / ab2, 0, 1);
      const dx = (ax + abx * t) - x;
      const dz = (az + abz * t) - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestDx = dx; bestDz = dz; }
    }
    const dist = Math.sqrt(bestD2);
    return { dist: Number.isFinite(dist) ? dist : 9999, angle: Math.atan2(bestDz, bestDx), dx: bestDx, dz: bestDz };
  }

  function surfaceCondition(x, z, envState) {
    const cls = baseLandClass(x, z);
    const clsV2 = landClassV2(x, z);
    const wet0 = baseWetness(x, z);
    const dStream = streamDistance(x, z);
    const dRoad = roadDistance(x, z);
    const canopy = canopyHeight(x, z);
    const canopyCover = clamp(canopy / 18.0, 0, 1);
    const slope = slopeAndNormal(x, z).slopeDeg;

    const rainFactor = clamp((envState.rainAccumulation || 0) * 0.75 + (envState.rainMmH || 0) / 30, 0, 1);
    const seasonW = envState.seasonIndex ?? 0.5;
    const soilMoisture = clamp(
      wet0 * (0.55 + 0.55 * seasonW) + (envState.baseSoilMoisture ?? 0.45) * 0.32 + rainFactor * 0.38,
      0, 1
    );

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

    const mudDepth = waterDepth > 0.25
      ? 0.08
      : clamp((soilMoisture - 0.54) / 0.46, 0, 1) * (cls === 2 ? 0.28 : cls === 0 ? 0.22 : dRoad < 8 ? 0.14 : 0.16);

    let surfaceType = 'firm_soil';
    if (waterDepth >= 0.08) surfaceType = 'shallow_water';
    else if (mudDepth >= 0.05) surfaceType = 'mud';
    else if (dRoad < 6) surfaceType = 'unpaved_road';
    else if (cls === 0 || canopyCover > 0.45) surfaceType = envState.litterDryness > 0.45 && rainFactor < 0.25 ? 'dry_litter' : 'damp_litter';
    else surfaceType = 'savanna_ground';

    return {
      cls,
      clsV2,
      clsName: CLASS_V2_NAMES[clsV2] || CLASS_V2_NAMES[cls],
      canopyHeight: canopy,
      canopyCover,
      slopeDeg: slope,
      soilMoisture,
      mudDepth,
      waterDepth,
      surfaceType,
      streamDist: dStream,
      roadDist: dRoad
    };
  }

  // Build contours cache (10 m for 4km sectors, auto-scaled for high-relief or Macro 3D)
  const contourStep = L > 20000 ? 200 : (maxY - minY > 380 ? 50 : maxY - minY > 150 ? 25 : 10);
  const contourPolylines = extractContourSegments(groundM, nr, pr, half, baseM, contourStep);

  return {
    area,
    siteMeta: area.id === '1001120'
      ? BALIZA_AO
      : { id: area.id || 'rr', name: area.name || area.id || 'Roraima', lat: area.lat ?? BALIZA_AO.lat, lon: area.lon ?? BALIZA_AO.lon, ladoM: L },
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
    canopy20M,
    canopy10M,
    classes,
    classesV2,
    infra,
    roadPolylines,
    roadSegs,
    streamSegs,
    distToStream,
    distToRoad,
    wetness,
    slopeDegGrid,
    curvatureGrid,
    uncertaintyGrid,
    contourPolylines,
    corImg,
    cbersImg,
    cbersMeta,
    soloMeta,
    groundHeight,
    elevationASL,
    canopyHeight,
    baseLandClass,
    landClassV2,
    slopeAndNormal,
    baseWetness,
    streamDistance,
    roadDistance,
    uncertaintyAt,
    curvatureAt,
    nearestStreamVector,
    surfaceCondition,
    toGeo: (x, z) => localToGeo(area, x, z)
  };
}

/** Extracts marching-squares iso-contour line segments every `intervalM` meters */
function extractContourSegments(groundM, nr, pr, half, baseM, intervalM = 10) {
  let minE = Infinity, maxE = -Infinity;
  for (let i = 0; i < groundM.length; i++) {
    const e = baseM + groundM[i];
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
  }
  const startLv = Math.ceil(minE / intervalM) * intervalM;
  const levels = [];
  for (let lv = startLv; lv <= maxE; lv += intervalM) {
    const segs = [];
    const target = lv - baseM;
    for (let j = 0; j < nr - 1; j++) {
      const z0 = j * pr - half, z1 = z0 + pr;
      for (let i = 0; i < nr - 1; i++) {
        const x0 = i * pr - half, x1 = x0 + pr;
        const v0 = groundM[j * nr + i] - target;
        const v1 = groundM[j * nr + i + 1] - target;
        const v2 = groundM[(j + 1) * nr + i + 1] - target;
        const v3 = groundM[(j + 1) * nr + i] - target;
        const pts = [];
        if ((v0 >= 0) !== (v1 >= 0)) pts.push([x0 + (x1 - x0) * (v0 / (v0 - v1)), z0]);
        if ((v1 >= 0) !== (v2 >= 0)) pts.push([x1, z0 + (z1 - z0) * (v1 / (v1 - v2))]);
        if ((v2 >= 0) !== (v3 >= 0)) pts.push([x1 + (x0 - x1) * (v2 / (v2 - v3)), z1]);
        if ((v3 >= 0) !== (v0 >= 0)) pts.push([x0, z1 + (z0 - z1) * (v3 / (v3 - v0))]);
        if (pts.length >= 2) segs.push(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
      }
    }
    if (segs.length) levels.push({ elevM: lv, segs: new Float32Array(segs) });
  }
  return levels;
}

async function fetchBin(url, Ctor, expectedLen) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = await res.arrayBuffer();
  const arr = new Ctor(buf);
  if (expectedLen && arr.length !== expectedLen) {
    throw new Error(`Unexpected length for ${url}: ${arr.length} vs ${expectedLen}`);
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

export async function loadBalizaDataset() {
  const baseDados = '../copias_referencia/dados/1001120/';
  const baseSolo = '../solo_ia/saida/1001120/';
  const baseCbers = '../cbers2m/saida/1001120/';
  const baseInfra = '../infra/saida/1001120/';

  const [area, infra, cbersMeta, soloMeta] = await Promise.all([
    fetch(baseDados + 'area.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch(baseInfra + 'infra.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(baseCbers + 'cbers_2m.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(baseSolo + 'solo_v2.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  ]);

  const nr = area.relevo.n;
  const nc = area.classes.n;

  const [relevo, chao, dossel, dossel10, classes, classesV2, corImg, cbersImg] = await Promise.all([
    fetchBin(baseDados + area.relevo.arquivo, Int16Array, nr * nr),
    fetchBin(baseDados + area.chao.arquivo, Int16Array, nr * nr).catch(() => null),
    fetchBin(baseDados + area.dossel.arquivo, Int16Array, nr * nr).catch(() => null),
    area.dossel10 ? fetchBin(baseDados + area.dossel10.arquivo, Uint8Array, nc * nc).catch(() => null) : Promise.resolve(null),
    fetchBin(baseDados + area.classes.arquivo, Uint8Array, nc * nc),
    fetchBin(baseSolo + 'classes_v2.bin', Uint8Array, nc * nc).catch(() => null),
    loadImage(baseDados + area.cor.arquivo),
    loadImage(baseCbers + 'cbers_2m.png')
  ]);

  return createBalizaField({
    area,
    relevo,
    chao,
    dossel,
    dossel10,
    classes,
    classesV2,
    infra,
    corImg,
    cbersImg,
    cbersMeta,
    soloMeta
  });
}
