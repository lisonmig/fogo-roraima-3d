/* ibgl/mobility.js — Terrain Trafficability Classifier & Least-Cost A* Route Solver
   Evaluates GO / SLOW-GO / NO-GO across 201x201 grid from slope grade, mud depth, flooded water depth,
   soil bearing capacity (geology.js), canopy density, and OSM unpaved road corridors.
   Pure ES module (Node + browser compatible). */

import { GEO_UNITS } from './geology.js';

export const MOBILITY_PROFILES = Object.freeze({
  dismounted: {
    id: 'dismounted',
    label: 'Dismounted Patrol (On Foot)',
    maxSpeedKmh: 5.2,
    maxSlopeDeg: 36,
    slowSlopeDeg: 18,
    maxMudM: 0.28,
    maxWaterM: 0.85,
    minBearingKpa: 30,
    canopyMaxM: 45,
    roadBonus: 1.25
  },
  wheeled_4x4: {
    id: 'wheeled_4x4',
    label: '4×4 Light Tactical Vehicle',
    maxSpeedKmh: 42.0,
    maxSlopeDeg: 20,
    slowSlopeDeg: 10,
    maxMudM: 0.14,
    maxWaterM: 0.50,
    minBearingKpa: 105,
    canopyMaxM: 7.0,
    roadBonus: 2.1
  },
  tracked: {
    id: 'tracked',
    label: 'Tracked Utility Vehicle',
    maxSpeedKmh: 28.0,
    maxSlopeDeg: 28,
    slowSlopeDeg: 15,
    maxMudM: 0.24,
    maxWaterM: 0.90,
    minBearingKpa: 65,
    canopyMaxM: 15.0,
    roadBonus: 1.45
  }
});

export const TRAFFIC_CLASS = Object.freeze({
  GO: 0,
  SLOW: 1,
  NOGO: 2
});

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/**
 * Classifies every 20 m DEM node for the chosen mobility profile under live weather & seasonal hydrology.
 */
export function computeTrafficabilityGrid(field, geoGrid, envState, profileId = 'dismounted') {
  const prof = MOBILITY_PROFILES[profileId] || MOBILITY_PROFILES.dismounted;
  const nr = field.nr;
  const nc = field.nc;
  const total = nr * nr;

  const clsGrid = new Uint8Array(total);
  const speedGrid = new Float32Array(total);
  const costGrid = new Float32Array(total);

  const rainFactor = clamp((envState.rainAccumulation || 0) * 0.75 + (envState.rainMmH || 0) / 30, 0, 1);
  const seasonW = envState.seasonIndex ?? 0.5;
  const waterLift = Math.max(0, envState.waterTableOffsetM || 0);

  let goCount = 0, slowCount = 0, nogoCount = 0;

  for (let j = 0; j < nr; j++) {
    for (let i = 0; i < nr; i++) {
      const idx = j * nr + i;
      const slope = field.slopeDegGrid[idx];
      const dStream = field.distToStream[idx];
      const dRoad = field.distToRoad[idx];
      const wet0 = field.wetness[idx];

      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cIdx = cj * nc + ci;
      const cls = field.classes[cIdx];
      const canopy = field.canopy10M[cIdx];

      const soilMoisture = clamp(
        wet0 * (0.55 + 0.55 * seasonW) + (envState.baseSoilMoisture ?? 0.45) * 0.32 + rainFactor * 0.38,
        0, 1
      );

      let waterDepth = 0;
      if (cls === 3) {
        waterDepth = 0.85 + waterLift * 0.6;
      } else {
        const streamFlood = dStream < (6 + seasonW * 18 + rainFactor * 10)
          ? clamp(1 - dStream / (8 + seasonW * 20 + rainFactor * 12), 0, 1) * (0.28 + waterLift * 0.55 + rainFactor * 0.22)
          : 0;
        const veredaFlood = cls === 2 && (seasonW > 0.45 || rainFactor > 0.5)
          ? clamp((soilMoisture - 0.68) * 1.4, 0, 0.42)
          : 0;
        waterDepth = Math.max(streamFlood, veredaFlood);
      }

      const mudDepth = waterDepth > 0.25
        ? 0.08
        : clamp((soilMoisture - 0.54) / 0.46, 0, 1) * (cls === 2 ? 0.28 : cls === 0 ? 0.22 : dRoad < 8 ? 0.14 : 0.16);

      const unit = GEO_UNITS[geoGrid[idx]] || GEO_UNITS[1];
      const bearingKpa = unit.dryBearingKpa + (unit.wetBearingKpa - unit.dryBearingKpa) * Math.pow(soilMoisture, 1.35);

      const onRoad = dRoad < 7.0;
      const roadBridgeBypass = onRoad && waterDepth < 0.45;

      // Hard NO-GO rules
      let tCls = TRAFFIC_CLASS.GO;
      if (
        slope > prof.maxSlopeDeg ||
        waterDepth > prof.maxWaterM ||
        (!roadBridgeBypass && mudDepth > prof.maxMudM) ||
        (!onRoad && canopy > prof.canopyMaxM && prof.id !== 'dismounted') ||
        (!onRoad && bearingKpa < prof.minBearingKpa && mudDepth > 0.06)
      ) {
        tCls = TRAFFIC_CLASS.NOGO;
      } else if (
        slope > prof.slowSlopeDeg ||
        waterDepth > 0.06 ||
        mudDepth > 0.05 ||
        (!onRoad && canopy > 8 && prof.id === 'dismounted') ||
        (!onRoad && bearingKpa < prof.minBearingKpa * 1.25)
      ) {
        tCls = TRAFFIC_CLASS.SLOW;
      }

      // Compute speed (km/h) and A* traversal cost (seconds per meter)
      let speed = prof.maxSpeedKmh;
      if (onRoad) {
        speed = prof.maxSpeedKmh * (mudDepth > 0.06 ? 0.68 : 1.0);
      } else {
        const slopePen = clamp(1 - (slope / prof.maxSlopeDeg) * 0.65, 0.2, 1.0);
        const mudPen = clamp(1 - (mudDepth / prof.maxMudM) * 0.65, 0.22, 1.0);
        const waterPen = clamp(1 - (waterDepth / prof.maxWaterM) * 0.72, 0.18, 1.0);
        const vegPen = prof.id === 'dismounted'
          ? clamp(1 - (canopy / 28) * 0.42, 0.50, 1.0)
          : clamp(1 - (canopy / prof.canopyMaxM) * 0.65, 0.25, 1.0);
        speed *= slopePen * mudPen * waterPen * vegPen;
      }

      if (tCls === TRAFFIC_CLASS.NOGO) {
        speed = Math.max(0.25, speed * 0.15);
        nogoCount++;
      } else if (tCls === TRAFFIC_CLASS.SLOW) {
        speed = Math.min(speed, prof.maxSpeedKmh * 0.55);
        slowCount++;
      } else {
        goCount++;
      }

      const speedMs = Math.max(0.12, speed / 3.6);
      // Penalty multiplier discourages cutting across NO-GO unless no feasible path exists
      const classMult = tCls === TRAFFIC_CLASS.GO ? 1.0 : tCls === TRAFFIC_CLASS.SLOW ? 2.1 : 18.0;
      const roadPref = onRoad ? (1 / prof.roadBonus) : 1.0;

      clsGrid[idx] = tCls;
      speedGrid[idx] = speed;
      costGrid[idx] = (1.0 / speedMs) * classMult * roadPref;
    }
  }

  return {
    profile: prof,
    clsGrid,
    speedGrid,
    costGrid,
    stats: {
      goPct: (goCount / total) * 100,
      slowPct: (slowCount / total) * 100,
      noGoPct: (nogoCount / total) * 100
    }
  };
}

class MinHeap {
  constructor() { this.nodes = []; }
  push(idx, f) {
    const a = this.nodes;
    a.push([idx, f]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][1] <= a[i][1]) break;
      const t = a[p]; a[p] = a[i]; a[i] = t;
      i = p;
    }
  }
  pop() {
    const a = this.nodes;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      while (true) {
        let best = i, l = i * 2 + 1, r = i * 2 + 2;
        if (l < n && a[l][1] < a[best][1]) best = l;
        if (r < n && a[r][1] < a[best][1]) best = r;
        if (best === i) break;
        const t = a[i]; a[i] = a[best]; a[best] = t;
        i = best;
      }
    }
    return top[0];
  }
  get size() { return this.nodes.length; }
}

function worldToNode(field, x, z) {
  const i = clamp(Math.round((x + field.half) / field.pr), 0, field.nr - 1);
  const j = clamp(Math.round((z + field.half) / field.pr), 0, field.nr - 1);
  return { i, j, idx: j * field.nr + i };
}

function solveSegmentAStar(field, traffic, ax, az, bx, bz) {
  const nr = field.nr, pr = field.pr, half = field.half;
  const start = worldToNode(field, ax, az);
  const goal = worldToNode(field, bx, bz);
  const total = nr * nr;

  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const hScale = 1.0 / ((traffic.profile.maxSpeedKmh / 3.6) * traffic.profile.roadBonus);
  const heap = new MinHeap();
  gScore[start.idx] = 0;
  heap.push(start.idx, Math.hypot(goal.i - start.i, goal.j - start.j) * pr * hScale);

  const dirs = [
    [-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1],
    [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, 1, Math.SQRT2]
  ];

  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goal.idx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;

    const ci = cur % nr, cj = (cur / nr) | 0;
    const gCur = gScore[cur];
    const hCur = field.groundM[cur];

    for (let d = 0; d < 8; d++) {
      const ni = ci + dirs[d][0];
      const nj = cj + dirs[d][1];
      if (ni < 0 || ni >= nr || nj < 0 || nj >= nr) continue;
      const nIdx = nj * nr + ni;
      if (closed[nIdx]) continue;

      const stepM = dirs[d][2] * pr;
      const dh = field.groundM[nIdx] - hCur;
      const climbPenalty = dh > 0 ? 1.0 + (dh / stepM) * 1.4 : 1.0;
      const avgCost = 0.5 * (traffic.costGrid[cur] + traffic.costGrid[nIdx]);
      const tentG = gCur + stepM * avgCost * climbPenalty;

      if (tentG < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentG;
        const f = tentG + Math.hypot(goal.i - ni, goal.j - nj) * pr * hScale;
        heap.push(nIdx, f);
      }
    }
  }

  const nodePath = [];
  let c = goal.idx;
  if (cameFrom[c] === -1 && c !== start.idx) return null;
  while (c !== -1) {
    nodePath.push(c);
    if (c === start.idx) break;
    c = cameFrom[c];
  }
  nodePath.reverse();

  return nodePath.map((idx) => {
    const i = idx % nr, j = (idx / nr) | 0;
    return {
      x: i * pr - half,
      z: j * pr - half,
      idx
    };
  });
}

/**
 * Solves multi-waypoint least-cost terrain route and extracts tactical mobility analytics.
 */
export function solveTerrainRoute(field, traffic, waypoints, envState) {
  if (!waypoints || waypoints.length < 2) {
    return { pts: [], totalDistM: 0, estTimeMin: 0, ascentM: 0, descentM: 0, crossings: 0, goPct: 100, slowPct: 0, noGoPct: 0, bottlenecks: [], bottleneckItems: [], reachable: false };
  }

  const rawPts = [];
  for (let w = 0; w < waypoints.length - 1; w++) {
    const seg = solveSegmentAStar(field, traffic, waypoints[w].x, waypoints[w].z, waypoints[w + 1].x, waypoints[w + 1].z);
    if (!seg) continue;
    for (let k = w === 0 ? 0 : 1; k < seg.length; k++) {
      rawPts.push(seg[k]);
    }
  }

  if (rawPts.length < 2) {
    return {
      pts: [], totalDistM: 0, estTimeMin: 0, ascentM: 0, descentM: 0, crossings: 0,
      goPct: 0, slowPct: 0, noGoPct: 100,
      bottlenecks: ['No valid path found'],
      bottleneckItems: [{ key: 'bn_nopath', vars: {} }],
      reachable: false
    };
  }

  let totalDistM = 0, estTimeSec = 0, ascentM = 0, descentM = 0;
  let goN = 0, slowN = 0, nogoN = 0, crossings = 0, inWater = false;
  let maxSlope = 0, maxWater = 0, maxMud = 0;
  const pts = [];

  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    const surf = field.surfaceCondition(p.x, p.z, envState);
    const elev = field.elevationASL(p.x, p.z);
    const tCls = traffic.clsGrid[p.idx];
    const spd = traffic.speedGrid[p.idx];

    if (i > 0) {
      const prev = pts[i - 1];
      const ds = Math.hypot(p.x - prev.x, p.z - prev.z);
      totalDistM += ds;
      estTimeSec += ds / Math.max(0.12, spd / 3.6);
      const dy = elev - prev.y;
      if (dy > 0) ascentM += dy;
      else descentM -= dy;
    }

    if (tCls === TRAFFIC_CLASS.GO) goN++;
    else if (tCls === TRAFFIC_CLASS.SLOW) slowN++;
    else nogoN++;

    if (surf.waterDepth >= 0.08 && !inWater) {
      crossings++;
      inWater = true;
    } else if (surf.waterDepth < 0.05) {
      inWater = false;
    }

    if (surf.slopeDeg > maxSlope) maxSlope = surf.slopeDeg;
    if (surf.waterDepth > maxWater) maxWater = surf.waterDepth;
    if (surf.mudDepth > maxMud) maxMud = surf.mudDepth;

    pts.push({
      x: p.x,
      z: p.z,
      y: elev,
      distM: totalDistM,
      cls: tCls,
      speedKmh: spd,
      slopeDeg: surf.slopeDeg,
      waterDepth: surf.waterDepth,
      mudDepth: surf.mudDepth
    });
  }

  const bottlenecks = [];
  const bottleneckItems = [];
  if (nogoN > 0) {
    bottlenecks.push(`${nogoN} NO-GO grid node(s) forced along corridor`);
    bottleneckItems.push({ key: 'bn_nogo', vars: { n: nogoN } });
  }
  if (crossings > 0) {
    const cm = (maxWater * 100).toFixed(0);
    bottlenecks.push(`${crossings} flooded drainage crossing(s) (max ${cm} cm)`);
    bottleneckItems.push({ key: 'bn_cross', vars: { n: crossings, cm } });
  }
  if (maxMud >= 0.08) {
    const cm = (maxMud * 100).toFixed(0);
    bottlenecks.push(`Mud risk along lowlands (max ${cm} cm)`);
    bottleneckItems.push({ key: 'bn_mud', vars: { cm } });
  }
  if (maxSlope > traffic.profile.slowSlopeDeg) {
    const deg = maxSlope.toFixed(1);
    bottlenecks.push(`Steep grade up to ${deg}°`);
    bottleneckItems.push({ key: 'bn_slope', vars: { deg } });
  }
  if (!bottlenecks.length) {
    bottlenecks.push('Route unobstructed under current conditions');
    bottleneckItems.push({ key: 'bn_clear', vars: {} });
  }

  const n = pts.length;
  return {
    pts,
    totalDistM,
    estTimeMin: estTimeSec / 60,
    ascentM,
    descentM,
    crossings,
    goPct: (goN / n) * 100,
    slowPct: (slowN / n) * 100,
    noGoPct: (nogoN / n) * 100,
    bottlenecks,
    bottleneckItems,
    reachable: nogoN === 0
  };
}
