/* ibgl/ecology.js — Package C: Ecological Realism
   - Realistic curved quadratic Bézier Amazonian branching trees (adapted from mundo_v2/gl/arvore.js):
     Ingá, Castanheira (emergent with flared sapopema buttress roots), Embaúba, Louro, Apuí (aerial roots),
     Caimbé (savanna), and Buriti fan-palm (veredas)
   - Branch-tip 3D foliage tufts split into hardwood canopy tufts & Buriti fan-palm crowns (analytic leaf shaders)
   - Volumetric sunbeam shafts (god rays) anchored at forest clearings
   - Interactive botanical understory (ferns, heliconia, palm saplings, savanna grass blades)
   - Autonomous reactive 3D wildlife (foraging/flushing birds & sunlit Morpho butterflies)
   Pure ES module (browser + Node testable). */

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function hash2(ix, iz, salt = 0) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function addScaled(a, b, k) {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}
function bez3(p0, p1, p2, t) {
  const s = 1 - t;
  return [
    s * s * p0[0] + 2 * s * t * p1[0] + t * t * p2[0],
    s * s * p0[1] + 2 * s * t * p1[1] + t * t * p2[1],
    s * s * p0[2] + 2 * s * t * p1[2] + t * t * p2[2]
  ];
}
function rotAround(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  const x = cross3(axis, v);
  return [
    v[0] * c + x[0] * s + axis[0] * d * (1 - c),
    v[1] * c + x[1] * s + axis[1] * d * (1 - c),
    v[2] * c + x[2] * s + axis[2] * d * (1 - c)
  ];
}
function perpRand(dir, rng) {
  const r = norm3(cross3(dir, Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return rotAround(r, dir, rng() * Math.PI * 2);
}

// leafStyle: 0=ingá pinnate compound, 1=castanheira/broadleaf, 2=embaúba palmate lobed, 3=buriti fan, 4=louro fine pinnate
const SPECIES = [
  { id: 0, name: 'ingá',        leafStyle: 0, forq: 0.32, torto: 0.36, nP: [3, 4], ang: 56, sobe: 0.22, sinu: 0.45, levels: 2, sons: [2, 3], shrink: 0.66, taper: 0.62, lenP: 0.28, tuftR: [2.3, 3.2], tips: 3, flat: 0.42, buttress: 0.25 },
  { id: 1, name: 'castanheira', leafStyle: 1, forq: 0.48, torto: 0.06, nP: [4, 5], ang: 58, sobe: 0.14, sinu: 0.28, levels: 2, sons: [2, 3], shrink: 0.68, taper: 0.64, lenP: 0.25, tuftR: [2.9, 4.1], tips: 3, flat: 0.78, buttress: 0.85 },
  { id: 2, name: 'embaúba',     leafStyle: 2, forq: 0.48, torto: 0.08, nP: [3, 4], ang: 46, sobe: 0.85, sinu: 0.10, levels: 1, sons: [2, 2], shrink: 0.58, taper: 0.68, lenP: 0.24, tuftR: [2.0, 2.8], tips: 2, flat: 0.08, buttress: 0.05 },
  { id: 3, name: 'louro',       leafStyle: 4, forq: 0.40, torto: 0.12, nP: [4, 5], ang: 48, sobe: 0.28, sinu: 0.26, levels: 2, sons: [2, 3], shrink: 0.64, taper: 0.60, lenP: 0.25, tuftR: [2.2, 3.1], tips: 3, flat: 0.30, buttress: 0.40 },
  { id: 4, name: 'apuí',        leafStyle: 1, forq: 0.36, torto: 0.14, nP: [4, 5], ang: 60, sobe: 0.20, sinu: 0.34, levels: 2, sons: [2, 3], shrink: 0.64, taper: 0.62, lenP: 0.27, tuftR: [2.3, 3.3], tips: 3, flat: 0.48, buttress: 0.55, aerialRoots: 4 },
  { id: 5, name: 'caimbé',      leafStyle: 1, forq: 0.25, torto: 0.54, nP: [3, 4], ang: 62, sobe: 0.16, sinu: 0.56, levels: 2, sons: [2, 2], shrink: 0.68, taper: 0.65, lenP: 0.34, tuftR: [1.6, 2.4], tips: 3, flat: 0.70, buttress: 0.15 }
];

const MAX_BRANCH_SEGS = 4800;
const MAX_CANOPY_TUFTS = 8500;
const MAX_PALM_TUFTS = 600;

/**
 * Generates curved quadratic Bézier branches (16 floats/seg) + branch-tip foliage tufts (8 floats/tuft).
 * Branch segment layout (16 floats):
 *   i0: [p0x, p0y, p0z, r0]
 *   i1: [p1x, p1y, p1z, r1]
 *   i2: [p2x, p2y, p2z, tipo + tint * 0.99]  (tipo: 0=bark, 1=palm stem, 2=aerial root)
 *   i3: [groundY, sapopema, isRoot, phase]
 * Tuft layout (8 floats):
 *   t0: [x, y, z, radius]
 *   t1: [leafStyle, tint, yaw, shelter]
 */
function appendCurvedTree(sp, x, y0, z, h, dap, seed, detailLevel, outBranches, outCanopyTufts) {
  if (outBranches.length / 16 >= MAX_BRANCH_SEGS) return;
  const rng = mulberry32(seed);
  const tint = rng() * 0.95;
  const phase = rng() * Math.PI * 2;
  const hF = h * sp.forq;
  const rT = Math.max(0.08, dap * 0.5);
  const az = rng() * Math.PI * 2;
  const bendDir = [Math.cos(az), 0, Math.sin(az)];

  const base = [x, y0 - 0.25, z];
  const fork = [x + bendDir[0] * sp.torto * hF * 0.45, y0 + hF, z + bendDir[2] * sp.torto * hF * 0.45];
  const mid = [
    (base[0] + fork[0]) * 0.5 + Math.cos(az + 1.8) * sp.torto * hF * 0.32,
    y0 + hF * 0.5,
    (base[2] + fork[2]) * 0.5 + Math.sin(az + 1.8) * sp.torto * hF * 0.32
  ];

  outBranches.push(
    base[0], base[1], base[2], rT,
    mid[0], mid[1], mid[2], rT * 0.76,
    fork[0], fork[1], fork[2], tint,
    y0, sp.buttress || 0, 0, phase
  );

  const maxLevels = detailLevel === 0 ? -1 : (detailLevel === 1 ? Math.min(1, sp.levels) : sp.levels);
  const dirT = norm3([fork[0] - mid[0], fork[1] - mid[1], fork[2] - mid[2]]);

  if (maxLevels < 0) {
    // Distant silhouette tree: trunk + 2 broad leaf-carved crown tufts (saves branches, keeps 100% leafy horizon)
    for (let k = 0; k < 2 && outCanopyTufts.length / 8 < MAX_CANOPY_TUFTS; k++) {
      const a = az + k * 2.4;
      const offR = h * 0.12;
      outCanopyTufts.push(
        fork[0] + Math.cos(a) * offR,
        fork[1] + h * (0.24 + k * 0.12),
        fork[2] + Math.sin(a) * offR,
        clamp(h * 0.28, 3.2, 7.2),
        sp.leafStyle,
        tint,
        rng() * Math.PI * 2,
        clamp(h / 26, 0.15, 1.0)
      );
    }
    return;
  }

  function addLeafTufts(p0, p1, p2, isMid) {
    if (outCanopyTufts.length / 8 >= MAX_CANOPY_TUFTS) return;
    const ts = isMid ? [0.65] : (sp.tips >= 3 ? [0.58, 0.84, 1.0] : [0.76, 1.0]);
    const outDir = norm3([p2[0] - x, 0, p2[2] - z]);
    for (let k = 0; k < ts.length && outCanopyTufts.length / 8 < MAX_CANOPY_TUFTS; k++) {
      const q = bez3(p0, p1, p2, ts[k]);
      const rr = (sp.tuftR[0] + (sp.tuftR[1] - sp.tuftR[0]) * rng()) * clamp(h / 18, 0.65, 1.38) * (isMid ? 0.85 : 1.0) * (detailLevel === 0 ? 1.35 : 1.0);
      outCanopyTufts.push(
        q[0] + outDir[0] * rr * 0.25,
        q[1] + rr * 0.16,
        q[2] + outDir[2] * rr * 0.25,
        rr,
        sp.leafStyle,
        tint,
        rng() * Math.PI * 2,
        clamp(h / 26, 0.15, 1.0)
      );
    }
  }

  function branch(p0, dir, len, r, lvl) {
    if (outBranches.length / 16 >= MAX_BRANCH_SEGS) return;
    const lat = perpRand(dir, rng);
    const p2 = addScaled(p0, dir, len);
    const p1 = addScaled(addScaled(addScaled(p0, dir, len * 0.5), lat, len * sp.sinu * (rng() - 0.35)), [0, 1, 0], len * sp.sobe * 0.28);
    const r1 = r * (lvl >= maxLevels ? 0.32 : 0.70);
    outBranches.push(
      p0[0], p0[1], p0[2], r,
      p1[0], p1[1], p1[2], r1,
      p2[0], p2[1], p2[2], tint,
      y0, 0, 0, phase
    );

    if (sp.aerialRoots && lvl === 0 && detailLevel >= 1) {
      const rootCount = detailLevel >= 2 ? 2 : 1;
      for (let ar = 0; ar < rootCount && outBranches.length / 16 < MAX_BRANCH_SEGS; ar++) {
        const q = bez3(p0, p1, p2, 0.35 + 0.5 * rng());
        const jx = (rng() - 0.5) * 0.8, jz = (rng() - 0.5) * 0.8;
        outBranches.push(
          q[0], q[1], q[2], 0.025,
          q[0] + jx * 0.4, (q[1] + y0) * 0.5, q[2] + jz * 0.4, 0.032,
          q[0] + jx, y0 - 0.2, q[2] + jz, 2 + tint,
          y0, 0, 1, phase
        );
      }
    }

    if (lvl >= maxLevels) {
      addLeafTufts(p0, p1, p2, false);
      return;
    }
    if (lvl === maxLevels - 1) addLeafTufts(p0, p1, p2, true);

    const nSons = sp.sons[0] + Math.floor(rng() * (sp.sons[1] - sp.sons[0] + 1));
    for (let i = 0; i < nSons; i++) {
      const t = 0.55 + 0.42 * (nSons === 1 ? 1 : i / (nSons - 1));
      const q = bez3(p0, p1, p2, t);
      let d = rotAround(dir, perpRand(dir, rng), (26 + rng() * 24) * Math.PI / 180);
      d = norm3([d[0], d[1] * (1 - sp.flat * 0.55) + sp.sobe * 0.22, d[2]]);
      branch(q, d, len * sp.shrink * (0.82 + 0.36 * rng()), Math.min(r1 * 1.05, r * sp.taper), lvl + 1);
    }
  }

  const nP = detailLevel === 0 ? 3 : (sp.nP[0] + Math.floor(rng() * (sp.nP[1] - sp.nP[0] + 1)));
  const lenP = h * sp.lenP;
  for (let i = 0; i < nP; i++) {
    const aa = (i / nP) * Math.PI * 2 + rng() * 0.55;
    const ab = (sp.ang + (rng() - 0.5) * 16) * Math.PI / 180;
    const d0 = norm3([Math.sin(ab) * Math.cos(aa) + dirT[0] * 0.28, Math.cos(ab), Math.sin(ab) * Math.sin(aa) + dirT[2] * 0.28]);
    branch(fork, d0, lenP * (0.82 + 0.36 * rng()), rT * 0.62, 0);
  }
}

function appendBuritiPalm(x, y0, z, h, seed, outBranches, outPalmTufts) {
  if (outBranches.length / 16 >= MAX_BRANCH_SEGS || outPalmTufts.length / 8 >= MAX_PALM_TUFTS) return;
  const rng = mulberry32(seed);
  const leanA = rng() * Math.PI * 2;
  const lean = 0.45 + rng() * 0.9;
  const phase = rng() * Math.PI * 2;
  const top = [x + Math.cos(leanA) * lean, y0 + h, z + Math.sin(leanA) * lean];
  const mid = [x + Math.cos(leanA) * lean * 0.35, y0 + h * 0.52, z + Math.sin(leanA) * lean * 0.35];
  outBranches.push(
    x, y0 - 0.2, z, 0.24,
    mid[0], mid[1], mid[2], 0.17,
    top[0], top[1], top[2], 1 + rng() * 0.5,
    y0, 0, 0, phase
  );
  outPalmTufts.push(top[0], top[1] + 0.3, top[2], 3.1 + rng() * 0.8, 3, rng(), rng() * Math.PI * 2, 0.85);
}

/**
 * Generates deterministic multi-strata curved rainforest trees, branch-tip 3D leaf tufts,
 * Buriti palm crowns, volumetric god-ray anchors, and pushable botanical understory around (centerX, centerZ).
 */
export function buildForestStrata(field, centerX, centerZ, options = {}) {
  const treeRadius = options.treeRadius ?? 185;
  const underRadius = options.underRadius ?? 56;
  const maxUnder = options.maxUnder ?? 2200;

  const branchArr = [];
  const canopyTuftArr = [];
  const palmTuftArr = [];
  const rayArr = [];
  let treeCount = 0;

  const treeStep = 11;
  const gx0 = Math.floor((centerX - treeRadius) / treeStep);
  const gx1 = Math.floor((centerX + treeRadius) / treeStep);
  const gz0 = Math.floor((centerZ - treeRadius) / treeStep);
  const gz1 = Math.floor((centerZ + treeRadius) / treeStep);

  // Collect and sort tree cells closest-first so foreground trees NEVER lose foliage tufts to far-edge budget
  const candidates = [];
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const rx = hash2(gx, gz, 11);
      const rz = hash2(gx, gz, 23);
      const wx = (gx + 0.14 + 0.72 * rx) * treeStep;
      const wz = (gz + 0.14 + 0.72 * rz) * treeStep;
      const dist = Math.hypot(wx - centerX, wz - centerZ);
      if (dist > treeRadius) continue;
      if (Math.abs(wx) > field.half - 20 || Math.abs(wz) > field.half - 20) continue;
      candidates.push({ gx, gz, rx, rz, wx, wz, dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  for (let i = 0; i < candidates.length; i++) {
    const { gx, gz, rx, rz, wx, wz, dist } = candidates[i];
    const cls = field.baseLandClass(wx, wz);
    if (cls === 3) continue;
    const dStream = field.streamDistance(wx, wz);
    if (dStream < 4.5) continue;

    const dossel = field.canopyHeight(wx, wz);
    const roll = hash2(gx, gz, 37);
    const seed = (Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663)) >>> 0;
    const wy = field.groundHeight(wx, wz);

    const detail = dist < 48 ? 2 : (dist < 110 ? 1 : 0);

    if (cls === 2) {
      if (roll > 0.42) continue;
      const h = Math.max(10.5, dossel * (0.88 + 0.32 * hash2(gx, gz, 41)));
      appendBuritiPalm(wx, wy, wz, h, seed, branchArr, palmTuftArr);
      treeCount++;
    } else if (cls === 0 || dossel >= 7.5) {
      const prob = dist < 90 ? 0.74 : 0.54;
      if (roll > prob) continue;
      const spRoll = hash2(gx, gz, 53);
      let spIdx = 3;
      if (dossel > 20 && spRoll > 0.72) spIdx = 1;
      else if (spRoll < 0.24) spIdx = 0;
      else if (spRoll < 0.34) spIdx = 2;
      else if (spRoll > 0.86) spIdx = 4;
      const sp = SPECIES[spIdx];
      const h = clamp(Math.max(9.5, dossel) * (spIdx === 1 ? 1.16 : (0.76 + 0.34 * hash2(gx, gz, 59))), 8.5, 36);
      const dap = clamp(0.24 + h * 0.023, 0.24, 1.30);
      appendCurvedTree(sp, wx, wy, wz, h, dap, seed, detail, branchArr, canopyTuftArr);
      treeCount++;

      if (dist > 8 && dist < 52 && rayArr.length < 16 * 6 && hash2(gx, gz, 73) > 0.76) {
        rayArr.push(wx + (rx - 0.5) * 5, wy - 0.5, wz + (rz - 0.5) * 5, 2.6 + 2.4 * rx, rx * 6.28, 0.13 + 0.09 * rz);
      }
    } else if (cls === 1) {
      if (roll > 0.13) continue;
      const h = 4.2 + 3.8 * hash2(gx, gz, 67);
      const dap = 0.20 + 0.16 * hash2(gx, gz, 71);
      appendCurvedTree(SPECIES[5], wx, wy, wz, h, dap, seed, detail, branchArr, canopyTuftArr);
      treeCount++;
    }
  }

  // Interactive botanical understory (Package A radial push + Package B wind gusts)
  const underStep = 2.4;
  const ux0 = Math.floor((centerX - underRadius) / underStep);
  const ux1 = Math.floor((centerX + underRadius) / underStep);
  const uz0 = Math.floor((centerZ - underRadius) / underStep);
  const uz1 = Math.floor((centerZ + underRadius) / underStep);

  const understory = new Float32Array(maxUnder * 8);
  let underCount = 0;

  const gridN = 64;
  const densityGrid = new Float32Array(gridN * gridN);
  const gridSpan = underRadius * 2;

  for (let uz = uz0; uz <= uz1 && underCount < maxUnder; uz++) {
    for (let ux = ux0; ux <= ux1 && underCount < maxUnder; ux++) {
      const rx = hash2(ux, uz, 101);
      const rz = hash2(ux, uz, 103);
      const wx = (ux + 0.1 + 0.8 * rx) * underStep;
      const wz = (uz + 0.1 + 0.8 * rz) * underStep;
      const dist = Math.hypot(wx - centerX, wz - centerZ);
      if (dist > underRadius) continue;
      if (Math.abs(wx) > field.half - 15 || Math.abs(wz) > field.half - 15) continue;

      const cls = field.baseLandClass(wx, wz);
      if (cls === 3) continue;
      const dStream = field.streamDistance(wx, wz);
      if (dStream < 2.6) continue;

      const dossel = field.canopyHeight(wx, wz);
      const roll = hash2(ux, uz, 107);
      const inForest = cls === 0 || dossel >= 7.0;

      let kind = 3;
      let scale = 0.72;
      let contactWeight = 0.3;

      if (inForest) {
        if (roll > 0.72) continue;
        const r2 = hash2(ux, uz, 109);
        if (r2 < 0.46) { kind = 0; scale = 0.55 + 0.45 * hash2(ux, uz, 113); contactWeight = 0.75; }
        else if (r2 < 0.78) { kind = 1; scale = 0.65 + 0.52 * hash2(ux, uz, 127); contactWeight = 0.92; }
        else { kind = 2; scale = 0.75 + 0.60 * hash2(ux, uz, 131); contactWeight = 1.0; }
      } else if (cls === 2) {
        if (roll > 0.75) continue;
        kind = hash2(ux, uz, 137) < 0.55 ? 0 : 2;
        scale = 0.60 + 0.55 * hash2(ux, uz, 139);
        contactWeight = 0.85;
      } else {
        if (roll > 0.56) continue;
        kind = 3;
        scale = 0.38 + 0.44 * hash2(ux, uz, 149);
        contactWeight = 0.35;
      }

      const wy = field.groundHeight(wx, wz);
      const shelter = clamp(dossel / 20, 0, 1);
      const off = underCount * 8;
      understory[off] = wx;
      understory[off + 1] = wy;
      understory[off + 2] = wz;
      understory[off + 3] = scale;
      understory[off + 4] = kind;
      understory[off + 5] = hash2(ux, uz, 151);
      understory[off + 6] = shelter;
      understory[off + 7] = hash2(ux, uz, 157) * Math.PI * 2;
      underCount++;

      const gi = clamp(Math.floor(((wx - (centerX - underRadius)) / gridSpan) * gridN), 0, gridN - 1);
      const gj = clamp(Math.floor(((wz - (centerZ - underRadius)) / gridSpan) * gridN), 0, gridN - 1);
      const gIdx = gj * gridN + gi;
      densityGrid[gIdx] = clamp(densityGrid[gIdx] + contactWeight * 0.42, 0, 1);
    }
  }

  function foliageDensityAt(x, z) {
    const u = (x - (centerX - underRadius)) / gridSpan;
    const v = (z - (centerZ - underRadius)) / gridSpan;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const gi = clamp(Math.floor(u * gridN), 0, gridN - 1);
    const gj = clamp(Math.floor(v * gridN), 0, gridN - 1);
    return densityGrid[gj * gridN + gi];
  }

  const branchCount = branchArr.length / 16;
  const canopyTuftCount = canopyTuftArr.length / 8;
  const palmTuftCount = palmTuftArr.length / 8;

  return {
    centerX,
    centerZ,
    treeRadius,
    underRadius,
    treeCount,
    branches: new Float32Array(branchArr),
    branchCount,
    canopyTufts: new Float32Array(canopyTuftArr),
    canopyTuftCount,
    palmTufts: new Float32Array(palmTuftArr),
    palmTuftCount,
    tuftCount: canopyTuftCount + palmTuftCount,
    godRays: new Float32Array(rayArr),
    godRayCount: rayArr.length / 6,
    understory: understory.subarray(0, underCount * 8),
    underCount,
    foliageDensityAt
  };
}

/**
 * Autonomous Wildlife Simulation (Package C — Option 07)
 */
export function createWildlifeSystem(field, spawnX = 0, spawnZ = 0) {
  const BIRD_COUNT = 34;
  const BUTTERFLY_COUNT = 26;
  const agents = [];

  for (let i = 0; i < BIRD_COUNT; i++) {
    const a = (i / BIRD_COUNT) * Math.PI * 2 + (i % 5) * 0.25;
    const r = 18 + (i % 9) * 14;
    const x = clamp(spawnX + Math.cos(a) * r, -field.half + 30, field.half - 30);
    const z = clamp(spawnZ + Math.sin(a) * r, -field.half + 30, field.half - 30);
    const g = field.groundHeight(x, z);
    const c = Math.max(9, field.canopyHeight(x, z));
    agents.push({
      type: 'bird',
      species: i % 3 === 0 ? 'macaw' : i % 3 === 1 ? 'toucan' : 'songbird',
      x,
      y: g + c + 3,
      z,
      vx: Math.cos(a + 1.4) * 4.5,
      vy: 0,
      vz: Math.sin(a + 1.4) * 4.5,
      homeX: x,
      homeZ: z,
      yaw: a + 1.4,
      wingPhase: i * 1.1,
      wingFreq: 6.5 + (i % 4) * 1.4,
      scale: i % 3 === 0 ? 0.92 : 0.62,
      state: 'foraging',
      flushTimer: 0
    });
  }

  for (let i = 0; i < BUTTERFLY_COUNT; i++) {
    const a = (i / BUTTERFLY_COUNT) * Math.PI * 2;
    const r = 5 + (i % 7) * 5.8;
    const x = clamp(spawnX + Math.cos(a) * r, -field.half + 20, field.half - 20);
    const z = clamp(spawnZ + Math.sin(a) * r, -field.half + 20, field.half - 20);
    const g = field.groundHeight(x, z);
    agents.push({
      type: 'butterfly',
      species: 'morpho',
      x,
      y: g + 1.3 + (i % 4) * 0.45,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      homeX: x,
      homeZ: z,
      yaw: a,
      wingPhase: i * 2.1,
      wingFreq: 13.5,
      scale: 0.22,
      state: 'foraging',
      flushTimer: 0
    });
  }

  const gpuBuffer = new Float32Array(agents.length * 8);
  let disturbanceMemory = 0;

  let summary = {
    dominantState: 'Foraging',
    flushedCount: 0,
    shelteringCount: 0,
    activeButterflies: 0,
    birdChorus: 0.5,
    cicadaChorus: 0.2,
    frogChorus: 0.1,
    chorusLevel: 0.5,
    disturbance: 0
  };

  function step(dt, { envState, atmo, loco, streamDist }) {
    const d = clamp(dt || 0, 0, 0.1);
    const heavyRain = envState.rainMmH > 6.0;
    const lightRain = envState.rainMmH > 1.2;
    const isNight = atmo.isNight;
    const obsNoise = loco.movementNoise || 0;

    if (obsNoise > 0.32) disturbanceMemory = clamp(disturbanceMemory + obsNoise * d * 0.85, 0, 1);
    else disturbanceMemory = clamp(disturbanceMemory - d * 0.16, 0, 1);

    let flushedCount = 0, shelteringCount = 0, activeButterflies = 0;

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const dxObs = a.x - loco.x;
      const dzObs = a.z - loco.z;
      const distObs = Math.hypot(dxObs, dzObs);

      const leash = a.type === 'bird' ? 195 : 48;
      if (distObs > leash) {
        const ang = Math.atan2(dzObs, dxObs) + Math.PI + (hash2(i, Math.floor(envState.simTimeS), 7) - 0.5) * 1.4;
        const nr = leash * (0.45 + 0.35 * ((i % 5) / 5));
        a.x = clamp(loco.x + Math.cos(ang) * nr, -field.half + 25, field.half - 25);
        a.z = clamp(loco.z + Math.sin(ang) * nr, -field.half + 25, field.half - 25);
        a.homeX = a.x;
        a.homeZ = a.z;
        const g = field.groundHeight(a.x, a.z);
        a.y = a.type === 'bird' ? g + Math.max(9, field.canopyHeight(a.x, a.z)) : g + 1.5;
      }

      if (a.type === 'bird') {
        const alertRadius = 16 + obsNoise * 38;
        if (heavyRain || isNight) {
          a.state = 'sheltering'; a.flushTimer = 0; shelteringCount++;
        } else if (distObs < alertRadius && (obsNoise > 0.28 || distObs < 14)) {
          a.state = 'flushed'; a.flushTimer = 4.5;
        } else if (a.flushTimer > 0) {
          a.flushTimer -= d; a.state = 'flushed';
        } else if (distObs < alertRadius * 1.35 && obsNoise > 0.18) {
          a.state = 'alert';
        } else {
          a.state = 'foraging';
        }

        const g = field.groundHeight(a.x, a.z);
        const canopy = Math.max(8, field.canopyHeight(a.x, a.z));

        if (a.state === 'sheltering') {
          a.vx *= Math.exp(-d * 3.5);
          a.vz *= Math.exp(-d * 3.5);
          a.y += ((g + Math.max(5, canopy * 0.68)) - a.y) * (1 - Math.exp(-d * 2.5));
          a.wingPhase += d * 1.5;
        } else if (a.state === 'flushed') {
          flushedCount++;
          const invD = 1 / Math.max(1, distObs);
          a.vx += (dxObs * invD * 14 - a.vx) * (1 - Math.exp(-d * 5.0));
          a.vz += (dzObs * invD * 14 - a.vz) * (1 - Math.exp(-d * 5.0));
          a.y += ((g + canopy + 14) - a.y) * (1 - Math.exp(-d * 2.2));
          a.wingPhase += d * a.wingFreq * 1.85;
        } else {
          const orbitAng = envState.simTimeS * (0.26 + (i % 4) * 0.06) + i;
          const wantVx = Math.cos(orbitAng) * 5.8 + (a.homeX - a.x) * 0.12 + atmo.windVec[0] * 0.15;
          const wantVz = Math.sin(orbitAng) * 5.8 + (a.homeZ - a.z) * 0.12 + atmo.windVec[1] * 0.15;
          a.vx += (wantVx - a.vx) * (1 - Math.exp(-d * 2.2));
          a.vz += (wantVz - a.vz) * (1 - Math.exp(-d * 2.2));
          a.y += ((g + canopy + 4.0 + Math.sin(envState.simTimeS * 0.9 + i) * 2.8) - a.y) * (1 - Math.exp(-d * 1.8));
          a.wingPhase += d * a.wingFreq;
        }

        a.x = clamp(a.x + a.vx * d, -field.half + 20, field.half - 20);
        a.z = clamp(a.z + a.vz * d, -field.half + 20, field.half - 20);
        if (Math.hypot(a.vx, a.vz) > 0.3) a.yaw = Math.atan2(a.vx, a.vz);

        const off = i * 8;
        gpuBuffer[off] = a.x; gpuBuffer[off + 1] = a.y; gpuBuffer[off + 2] = a.z; gpuBuffer[off + 3] = a.yaw;
        gpuBuffer[off + 4] = Math.sin(a.wingPhase) * (a.state === 'sheltering' ? 0.15 : 0.95);
        gpuBuffer[off + 5] = a.scale;
        gpuBuffer[off + 6] = a.species === 'macaw' ? 0 : a.species === 'toucan' ? 1 : 2;
        gpuBuffer[off + 7] = a.state === 'sheltering' && isNight ? 0.25 : 1.0;
      } else {
        const activeB = !isNight && !lightRain && atmo.windSpeed < 9.5;
        if (activeB) {
          activeButterflies++;
          a.state = distObs < 5 && obsNoise > 0.25 ? 'flushed' : 'foraging';
          const flutter = envState.simTimeS * 1.8 + i * 1.7;
          let wx = Math.cos(flutter) * 1.5 + (a.homeX - a.x) * 0.25;
          let wz = Math.sin(flutter * 1.3) * 1.5 + (a.homeZ - a.z) * 0.25;
          if (a.state === 'flushed') {
            const invD = 1 / Math.max(0.5, distObs);
            wx += dxObs * invD * 4.0;
            wz += dzObs * invD * 4.0;
          }
          a.vx += (wx - a.vx) * (1 - Math.exp(-d * 4));
          a.vz += (wz - a.vz) * (1 - Math.exp(-d * 4));
          a.x = clamp(a.x + a.vx * d, -field.half + 15, field.half - 15);
          a.z = clamp(a.z + a.vz * d, -field.half + 15, field.half - 15);
          const g = field.groundHeight(a.x, a.z);
          a.y = g + 1.2 + Math.sin(flutter * 1.9) * 0.65;
          a.yaw = Math.atan2(a.vx, a.vz);
          a.wingPhase += d * a.wingFreq;
        } else {
          a.state = 'sheltering';
        }
        const off = i * 8;
        gpuBuffer[off] = a.x; gpuBuffer[off + 1] = a.y; gpuBuffer[off + 2] = a.z; gpuBuffer[off + 3] = a.yaw;
        gpuBuffer[off + 4] = Math.sin(a.wingPhase);
        gpuBuffer[off + 5] = a.scale;
        gpuBuffer[off + 6] = 3;
        gpuBuffer[off + 7] = activeB ? 1.0 : 0.0;
      }
    }

    const h = envState.localHour;
    const rainSuppression = clamp(1 - envState.rainMmH / 10, 0.1, 1);
    const startleSuppression = clamp(1 - disturbanceMemory * 0.82, 0.12, 1);
    const habitatForest = clamp(loco.surface.canopyCover * 0.85 + 0.25, 0, 1);
    const wetBonus = clamp((envState.seasonIndex ?? 0.5) * 0.6 + envState.humidity * 0.4 + (streamDist < 90 ? 0.35 : 0), 0.15, 1.2);

    const dawnPeak = Math.exp(-Math.pow((h - 6.6) / 1.8, 2));
    const duskPeak = Math.exp(-Math.pow((h - 17.8) / 1.4, 2));
    const middayFactor = h >= 8 && h <= 17 ? 0.65 : 0;
    const birdChorus = clamp((dawnPeak * 1.15 + duskPeak * 0.9 + middayFactor) * habitatForest * rainSuppression * startleSuppression * (isNight ? 0.05 : 1), 0, 1);

    const cicadaWindow = h >= 10 && h <= 18.5 ? Math.sin(((h - 10) / 8.5) * Math.PI) : 0;
    const cicadaChorus = clamp(cicadaWindow * (1 - envState.rainMmH / 6) * (0.45 + 0.55 * (1 - (envState.seasonIndex ?? 0.5) * 0.3)) * habitatForest, 0, 1);

    const nightWindow = (h >= 17.5 || h <= 6.2) ? 1.0 : (envState.rainMmH > 1.5 ? 0.55 : 0.12);
    const frogChorus = clamp(nightWindow * wetBonus * startleSuppression * clamp(1 - envState.rainMmH / 24, 0.35, 1), 0, 1);
    const chorusLevel = clamp(Math.max(birdChorus, cicadaChorus * 0.85, frogChorus), 0, 1);

    let dominantState = 'Foraging';
    if (heavyRain) dominantState = 'Sheltering from rain';
    else if (isNight) dominantState = frogChorus > 0.35 ? 'Nocturnal amphibian chorus' : 'Nocturnal rest';
    else if (flushedCount >= 3) dominantState = `Flushed (${flushedCount} startled)`;
    else if (disturbanceMemory > 0.45) dominantState = 'Alert / Quieted';

    summary = {
      dominantState,
      flushedCount,
      shelteringCount,
      activeButterflies,
      birdChorus,
      cicadaChorus,
      frogChorus,
      chorusLevel,
      disturbance: disturbanceMemory
    };
    return summary;
  }

  return {
    agents,
    gpuBuffer,
    count: agents.length,
    getSummary: () => summary,
    step
  };
}
