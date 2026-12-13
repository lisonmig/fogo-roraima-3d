/* ibgl/geology.js — Guiana Shield / São João da Baliza Geology & Pedology Engine
   Derives geotechnical soil/lithology units, moisture-dependent bearing capacity (kPa),
   water table depth, and vertical geological cross-sections (Litter -> Topsoil -> Saprolite -> Bedrock)
   from Copernicus DEM, D8 hydrology, slope/curvature, Sentinel-2 solo_ia v2, and OSM road corridors.
   All derived geotechnical layers are explicitly flagged MODELED GEOLOGY.
   Pure ES module (Node + browser compatible). */

export const GEO_UNITS = Object.freeze([
  {
    id: 0,
    code: 'ALLUV',
    name: 'Alluvial Hydromorphic Gleysol',
    lithology: 'Quaternary Fluvial Silt-Clay & Peat',
    colorRgb: [54, 134, 186],
    dryBearingKpa: 135,
    wetBearingKpa: 38,
    permeability: 'Low (0.04 m/day)',
    mudRisk: 'High',
    topsoilDepthM: 1.6,
    saproliteDepthM: 4.5,
    description: 'Valley-floor & igarapé floodplain deposits; high water table, rapid mud liquefaction under heavy rainfall or vehicle loads.'
  },
  {
    id: 1,
    code: 'LATO',
    name: 'Red-Yellow Latosol (Oxisol)',
    lithology: 'Weathered Guiana Shield Granite-Gneiss Regolith',
    colorRgb: [194, 118, 66],
    dryBearingKpa: 265,
    wetBearingKpa: 155,
    permeability: 'High (1.8 m/day)',
    mudRisk: 'Low-Moderate',
    topsoilDepthM: 2.1,
    saproliteDepthM: 8.5,
    description: 'Deeply weathered terra-firme upland oxisol under closed canopy; root-mat stabilizes slopes and drains well except during prolonged squalls.'
  },
  {
    id: 2,
    code: 'SAPRO',
    name: 'Lateritic Plinthite & Saprolite Ridge',
    lithology: 'Ironstone Crust / Dissected Precambrian Basement',
    colorRgb: [162, 74, 58],
    dryBearingKpa: 380,
    wetBearingKpa: 270,
    permeability: 'Moderate (0.65 m/day)',
    mudRisk: 'Low',
    topsoilDepthM: 0.9,
    saproliteDepthM: 5.2,
    description: 'Shallow rocky regolith on convex ridge crests and slopes > 9°; high bearing strength, severe erosion & grade limitation for wheeled convoys.'
  },
  {
    id: 3,
    code: 'COMP',
    name: 'Compacted Anthropogenic Oxisol',
    lithology: 'Cleared Pasture & Agricultural Soil (Roça-Pasto)',
    colorRgb: [214, 178, 84],
    dryBearingKpa: 295,
    wetBearingKpa: 130,
    permeability: 'Moderate-Low (0.28 m/day)',
    mudRisk: 'Moderate',
    topsoilDepthM: 1.3,
    saproliteDepthM: 7.4,
    description: 'Cleared pasture oxisol with compacted upper 30 cm crust; firm when dry, forms slick surface ruts when saturated.'
  },
  {
    id: 4,
    code: 'LATE',
    name: 'Exposed Laterite / Unpaved Corridor',
    lithology: 'Compacted Ferruginous Laterite Gravel',
    colorRgb: [232, 206, 146],
    dryBearingKpa: 430,
    wetBearingKpa: 215,
    permeability: 'Low (runoff-dominated)',
    mudRisk: 'Moderate-High in depressions',
    topsoilDepthM: 0.6,
    saproliteDepthM: 6.0,
    description: 'OSM unpaved vicinal tracks and bare soil clearings; highest dry trafficability, prone to rutting in low stream crossings.'
  },
  {
    id: 5,
    code: 'CAPO',
    name: 'Regenerating Capoeira Edge Soil',
    lithology: 'Secondary Forest Humic Oxisol',
    colorRgb: [122, 168, 92],
    dryBearingKpa: 230,
    wetBearingKpa: 120,
    permeability: 'Moderate-High (1.1 m/day)',
    mudRisk: 'Moderate',
    topsoilDepthM: 1.7,
    saproliteDepthM: 7.8,
    description: 'Transitional ecotone between cleared pasture and mature forest; uneven root network and dense low secondary scrub.'
  }
]);

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/**
 * Classifies every 20 m DEM node into one of the 6 geotechnical units.
 */
export function buildGeologyGrid(field) {
  const nr = field.nr;
  const nc = field.nc;
  const grid = new Uint8Array(nr * nr);

  for (let j = 0; j < nr; j++) {
    for (let i = 0; i < nr; i++) {
      const idx = j * nr + i;
      const dStream = field.distToStream[idx];
      const dRoad = field.distToRoad[idx];
      const slope = field.slopeDegGrid[idx];
      const curv = field.curvatureGrid[idx];
      const wet = field.wetness[idx];

      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const cIdx = cj * nc + ci;
      const clsV2 = field.classesV2 ? field.classesV2[cIdx] : field.classes[cIdx];

      let unitId = 1; // Default LATO
      if (dRoad < 9 || clsV2 === 6) {
        unitId = 4; // LATE exposed laterite / road
      } else if (clsV2 === 3 || clsV2 === 2 || dStream < 22 || wet > 0.68) {
        unitId = 0; // ALLUV hydromorphic floodplain
      } else if (slope > 9.0 || (slope > 5.5 && curv > 0.35)) {
        unitId = 2; // SAPRO lateritic ridge
      } else if (clsV2 === 5 || clsV2 === 1) {
        unitId = 3; // COMP pasture/clearing
      } else if (clsV2 === 7) {
        unitId = 5; // CAPO forest edge
      } else {
        unitId = 1; // LATO terra firme upland
      }
      grid[idx] = unitId;
    }
  }
  return grid;
}

export function geologyUnitAt(field, geoGrid, x, z) {
  const fx = clamp((x + field.half) / field.pr, 0, field.nr - 1);
  const fz = clamp((z + field.half) / field.pr, 0, field.nr - 1);
  const i = Math.round(fx), j = Math.round(fz);
  return GEO_UNITS[geoGrid[j * field.nr + i]] || GEO_UNITS[1];
}

export function sampleGeologyAt(field, geoGrid, x, z, envState) {
  const unit = geologyUnitAt(field, geoGrid, x, z);
  const surf = field.surfaceCondition(x, z, envState);
  const elevASL = field.elevationASL(x, z);

  // Bearing capacity decreases nonlinearly with soil saturation
  const sat = clamp(surf.soilMoisture, 0, 1);
  const bearingKpa = Math.round(unit.dryBearingKpa + (unit.wetBearingKpa - unit.dryBearingKpa) * Math.pow(sat, 1.35));

  // Water table depth relative to ground surface (positive = below ground, negative = flooded above ground)
  const seasonLift = envState.waterTableOffsetM || 0;
  const rainLift = clamp((envState.rainAccumulation || 0) * 0.45, 0, 0.45);
  const streamEffect = clamp(surf.streamDist / 38, 0, 1);
  let waterTableDepthM = (unit.id === 0 ? 0.55 : unit.id === 2 ? 4.2 : 2.6) * streamEffect + 0.35 - seasonLift - rainLift;
  if (surf.waterDepth > 0.02) waterTableDepthM = -surf.waterDepth;

  return {
    unit,
    elevASL,
    slopeDeg: surf.slopeDeg,
    canopyHeightM: surf.canopyHeight,
    soilMoisture: sat,
    bearingKpa,
    waterTableDepthM,
    mudDepthM: surf.mudDepth,
    waterDepthM: surf.waterDepth,
    provenance: 'MODELED GEOLOGY (DEM + D8 + Sentinel-2 solo_ia)'
  };
}

/**
 * Generates vertical geological & canopy cross-section samples along transect A -> B.
 */
export function sampleGeologicalTransect(field, geoGrid, ax, az, bx, bz, envState, samples = 110) {
  const totalDistM = Math.hypot(bx - ax, bz - az);
  const pts = [];
  let minElev = Infinity, maxElev = -Infinity;

  for (let s = 0; s <= samples; s++) {
    const t = s / samples;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const info = sampleGeologyAt(field, geoGrid, x, z, envState);
    const u = info.unit;
    const g = info.elevASL;
    const canopyTopASL = g + info.canopyHeightM;
    const litterBottomASL = g - (info.canopyHeightM > 6 ? 0.35 : 0.12);
    const topsoilBottomASL = g - u.topsoilDepthM;
    const saproliteBottomASL = topsoilBottomASL - u.saproliteDepthM;
    const bedrockTopASL = saproliteBottomASL - 3.5;
    const waterTableASL = g - info.waterTableDepthM;
    const floodSurfaceASL = info.waterDepthM > 0.02 ? g + info.waterDepthM : g;

    if (bedrockTopASL < minElev) minElev = bedrockTopASL;
    if (canopyTopASL > maxElev) maxElev = canopyTopASL;

    pts.push({
      distM: t * totalDistM,
      x,
      z,
      groundASL: g,
      canopyTopASL,
      litterBottomASL,
      topsoilBottomASL,
      saproliteBottomASL,
      bedrockTopASL,
      waterTableASL,
      floodSurfaceASL,
      geoUnitId: u.id,
      geoCode: u.code,
      geoColor: u.colorRgb,
      slopeDeg: info.slopeDeg,
      bearingKpa: info.bearingKpa,
      mudDepthM: info.mudDepthM,
      waterDepthM: info.waterDepthM
    });
  }

  return {
    ax, az, bx, bz,
    totalDistM,
    minElev,
    maxElev,
    samples: pts
  };
}
