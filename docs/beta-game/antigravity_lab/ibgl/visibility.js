/* ibgl/visibility.js — Point-to-Point Line-of-Sight (LOS), 360° OP Viewshed & Atmospheric Optical Degradation
   Evaluates ground DEM obstruction, 10 m Meta/WRI CHM canopy blocking, and weather/night optical limits
   (Standard daylight/night, Simulated NVG, Simulated FLIR Thermal).
   Pure ES module (Node + browser compatible). */

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export const OPTICAL_MODES = Object.freeze({
  standard: { id: 'standard', label: 'Standard Optical (Unaided)' },
  nvg_sim: { id: 'nvg_sim', label: 'Simulated NVG (Image Intensifier)' },
  thermal_sim: { id: 'thermal_sim', label: 'Simulated Thermal (FLIR)' }
});

/**
 * Estimates horizontal visual detection range (m) under rain, fog, humidity, darkness & optical sensor mode.
 * Explicitly a simulated optical model.
 */
export function computeOpticalRangeM(envState, atmo, opticalMode = 'standard') {
  const rain = envState?.rainMmH || 0;
  const fog = envState?.fogDensity || 0;
  const humid = envState?.humidity ?? 0.7;
  const elev = atmo?.sunElevDeg ?? 25;

  // Base meteorological visibility (m)
  const metAtten = 1 + fog * 3.8 + (rain / 8) * 2.2 + Math.max(0, humid - 0.75) * 2.5;
  let baseRange = 2200 / metAtten;

  // Solar darkness penalty
  const daylightFactor = elev >= 2 ? 1.0 : elev <= -6 ? 0.08 : 0.08 + ((elev + 6) / 8) * 0.92;

  if (opticalMode === 'nvg_sim') {
    // NVG recovers darkness up to ~750 m clear night, still degraded by heavy fog/rain
    return clamp(Math.min(1800, baseRange * 0.85) * (0.45 + 0.55 * (1 - fog * 0.6)), 65, 1800);
  }
  if (opticalMode === 'thermal_sim') {
    // Thermal penetrates darkness and light mist well, attenuated by heavy rain
    const rainPen = 1 + (rain / 12) * 1.4 + fog * 1.2;
    return clamp(1900 / rainPen, 110, 1900);
  }
  return clamp(baseRange * daylightFactor, 35, 2200);
}

/**
 * Raymarches point-to-point Line-of-Sight from observer {x, z, heightM} to target {x, z, heightM}.
 */
export function computeLineOfSight(field, obs, tgt, options = {}) {
  const includeCanopy = options.includeCanopy !== false;
  const opticalMode = options.opticalMode || 'standard';
  const opticalRangeM = computeOpticalRangeM(options.envState, options.atmo, opticalMode);

  const dx = tgt.x - obs.x;
  const dz = tgt.z - obs.z;
  const totalDistM = Math.hypot(dx, dz);
  const obsGround = field.elevationASL(obs.x, obs.z);
  const tgtGround = field.elevationASL(tgt.x, tgt.z);
  const obsY = obsGround + (obs.heightM ?? 1.7);
  const tgtY = tgtGround + (tgt.heightM ?? 1.7);

  const azimuthDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const elevAngleDeg = totalDistM > 0.5 ? (Math.atan2(tgtY - obsY, totalDistM) * 180) / Math.PI : 0;

  if (totalDistM < 1) {
    return {
      clear: true,
      blockedBy: 'none',
      blockDistM: null,
      blockPoint: null,
      totalDistM,
      azimuthDeg,
      elevAngleDeg,
      opticalRangeM,
      samples: [{ distM: 0, x: obs.x, z: obs.z, rayASL: obsY, groundASL: obsGround, canopyASL: obsGround + field.canopyHeight(obs.x, obs.z), blocked: false }]
    };
  }

  const stepM = 5.0;
  const nSteps = Math.max(8, Math.ceil(totalDistM / stepM));
  const samples = [];
  let blockedBy = 'none';
  let blockDistM = null;
  let blockPoint = null;

  for (let i = 0; i <= nSteps; i++) {
    const t = i / nSteps;
    const dist = t * totalDistM;
    const x = obs.x + dx * t;
    const z = obs.z + dz * t;
    const rayASL = obsY + (tgtY - obsY) * t;
    const groundASL = field.elevationASL(x, z);
    const chm = field.canopyHeight(x, z);
    const canopyASL = groundASL + chm;

    let hit = false;
    if (i > 0 && i < nSteps) {
      if (groundASL > rayASL + 0.15) {
        hit = true;
        if (blockedBy === 'none') {
          blockedBy = 'terrain';
          blockDistM = dist;
          blockPoint = { x, z, y: groundASL };
        }
      } else if (includeCanopy && dist > 8 && totalDistM - dist > 8 && chm > 2.5 && canopyASL > rayASL) {
        // Foliage crown layer occupies upper ~70% of tree height (clear trunk corridor beneath tall canopy)
        const crownBaseASL = groundASL + chm * 0.30;
        if (rayASL >= crownBaseASL) {
          hit = true;
          if (blockedBy === 'none') {
            blockedBy = 'canopy';
            blockDistM = dist;
            blockPoint = { x, z, y: rayASL };
          }
        }
      }
    }

    samples.push({ distM: dist, x, z, rayASL, groundASL, canopyASL, blocked: hit });
  }

  if (blockedBy === 'none' && totalDistM > opticalRangeM) {
    blockedBy = 'weather_range';
    blockDistM = opticalRangeM;
    const f = opticalRangeM / totalDistM;
    const bx = obs.x + dx * f, bz = obs.z + dz * f;
    blockPoint = { x: bx, z: bz, y: obsY + (tgtY - obsY) * f };
  }

  return {
    clear: blockedBy === 'none',
    blockedBy,
    blockDistM,
    blockPoint,
    totalDistM,
    azimuthDeg,
    elevAngleDeg,
    opticalRangeM,
    obsY,
    tgtY,
    samples
  };
}

/**
 * Computes 201x201 360° Viewshed from Observation Post (opX, opZ, opHeightM).
 * Status values: 0 = out of range, 1 = terrain/canopy blocked, 2 = visible (clear), 3 = visible (weather-attenuated).
 */
export function computeViewshed(field, opX, opZ, opHeightM = 3.0, maxRangeM = 1200, includeCanopy = true, envState = {}, atmo = {}, opticalMode = 'standard') {
  const nr = field.nr;
  const pr = field.pr;
  const half = field.half;
  const grid = new Uint8Array(nr * nr);

  const opGround = field.elevationASL(opX, opZ);
  const opY = opGround + opHeightM;
  const opticalRangeM = computeOpticalRangeM(envState, atmo, opticalMode);
  const effRange = Math.min(maxRangeM, opticalRangeM);

  let inRange = 0, visibleCount = 0;

  // Sweep 360 radial rays every 1.25 deg (288 rays) using horizon max-elevation tracking
  const nRays = 288;
  const stepM = 14;
  for (let r = 0; r < nRays; r++) {
    const ang = (r / nRays) * Math.PI * 2;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    let maxElevSlope = -Infinity;

    for (let d = stepM; d <= maxRangeM; d += stepM) {
      const wx = opX + cosA * d;
      const wz = opZ + sinA * d;
      if (Math.abs(wx) > half || Math.abs(wz) > half) break;

      const gi = clamp(Math.round((wx + half) / pr), 0, nr - 1);
      const gj = clamp(Math.round((wz + half) / pr), 0, nr - 1);
      const idx = gj * nr + gi;

      const gASL = field.elevationASL(wx, wz);
      const tgtSlope = (gASL + 1.5 - opY) / d; // target at 1.5 m standing height

      if (d > effRange) {
        if (grid[idx] === 0) grid[idx] = 1; // weather-obscured
      } else if (tgtSlope >= maxElevSlope) {
        grid[idx] = d > effRange * 0.72 ? 3 : 2;
      } else if (grid[idx] === 0) {
        grid[idx] = 1;
      }

      const groundSlope = (gASL - opY) / d;
      if (groundSlope > maxElevSlope) maxElevSlope = groundSlope;
      if (includeCanopy && d > 36) {
        const chm = field.canopyHeight(wx, wz);
        if (chm > 3.0) {
          const canSlope = (gASL + chm * 0.82 - opY) / d;
          if (canSlope > maxElevSlope) maxElevSlope = canSlope;
        }
      }
    }
  }

  // Fill exact radius stats cleanly across 201x201 nodes
  for (let j = 0; j < nr; j++) {
    const wz = j * pr - half;
    for (let i = 0; i < nr; i++) {
      const wx = i * pr - half;
      const d = Math.hypot(wx - opX, wz - opZ);
      const idx = j * nr + i;
      if (d <= maxRangeM) {
        inRange++;
        if (d < 22) grid[idx] = 2;
        else if (grid[idx] === 0) grid[idx] = 1;
        if (grid[idx] === 2 || grid[idx] === 3) visibleCount++;
      } else {
        grid[idx] = 0;
      }
    }
  }

  return {
    opX,
    opZ,
    opY,
    maxRangeM,
    opticalRangeM,
    grid,
    visiblePct: inRange > 0 ? (visibleCount / inRange) * 100 : 0
  };
}
