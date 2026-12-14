/* ibgl/roraima_state.js — Statewide Roraima Engine (15 Municipalities, 224,300 km²)
   Unifies:
   - Live AWS Terrarium DEM tiles + Esri/EOX high-res satellite imagery
   - Bundled statewide Roraima datasets (relevo.png, cobertura.png, vegetacao_inpe.png,
     imagem.webp, rios.json, estradas.json, leve_mun.json, leve_lugares.json)
   - Bundled HD CBERS-4A 2m patches (Boa Vista, Serra do Tepequém, etc.)
   - Both Statewide Macro 3D view ('state:roraima') and on-demand 4x4 km tactical sectors anywhere in Roraima.
   Pure ES module (Node + browser compatible). */

import { createBalizaField } from './geo_baliza.js';

export const RORAIMA_BBOX = Object.freeze([-64.85, -1.60, -58.85, 5.30]); // [W, S, E, N]
export const RORAIMA_CENTER = Object.freeze({ lat: 1.85, lon: -61.85 });

export const RORAIMA_MUNICIPALITIES = Object.freeze([
  { id: 'alto_alegre', name: 'Alto Alegre', lat: 2.9901, lon: -61.3090, biome: 'Transition / Lavrado', desc: 'Rios Mucajaí, Uraricoera e proximidade à Ilha de Maracá.' },
  { id: 'amajari', name: 'Amajari', lat: 3.6524, lon: -61.4194, biome: 'Highland & Savanna', desc: 'Corredor da Serra do Tepequém e alto Rio Uraricoera.' },
  { id: 'boa_vista', name: 'Boa Vista', lat: 2.8208, lon: -60.6720, biome: 'Savanna (Lavrado)', desc: 'Capital estadual na planície do Rio Branco (c/ CBERS-4A 2m).' },
  { id: 'bonfim', name: 'Bonfim', lat: 3.3614, lon: -59.8427, biome: 'Savanna / Lavrado', desc: 'Fronteira leste com a Guiana (Rio Tacutu) e veredas.' },
  { id: 'canta', name: 'Cantá', lat: 2.6099, lon: -60.6058, biome: 'Transition / Serra Grande', desc: 'Serra Grande e ecótono lavrado-mata ao leste do Rio Branco.' },
  { id: 'caracarai', name: 'Caracaraí', lat: 1.8274, lon: -61.1249, biome: 'Riverine Jungle', desc: 'Porto do Rio Branco, corredeiras do Bem-Querer e PN Viruá.' },
  { id: 'caroebe', name: 'Caroebe', lat: 0.8809, lon: -59.6964, biome: 'Dense Jungle', desc: 'Sudeste florestal amazônico e bacia do Rio Jatapu.' },
  { id: 'iracema', name: 'Iracema', lat: 2.1665, lon: -61.0513, biome: 'Jungle & Serrotes', desc: 'Vale do Rio Mucajaí e relevo dissecado oeste.' },
  { id: 'mucajai', name: 'Mucajaí', lat: 2.4486, lon: -60.9200, biome: 'Transition Forest', desc: 'Médio Rio Mucajaí, vicinais agrícolas e mata ciliar.' },
  { id: 'normandia', name: 'Normandia', lat: 3.8792, lon: -59.6293, biome: 'Highland Savanna', desc: 'Campos do Rio Maú/Ireng na Raposa Serra do Sol.' },
  { id: 'pacaraima', name: 'Pacaraima', lat: 4.4788, lon: -61.1390, biome: 'Montane & Escarpment', desc: 'Planalto da fronteira norte (BV-8, ~920 m altitude).' },
  { id: 'rorainopolis', name: 'Rorainópolis', lat: 0.9387, lon: -60.4236, biome: 'Dense Amazon Jungle', desc: 'Sul florestal na BR-174 e baixadas aluviais do Anauá/Jauaperi.' },
  { id: 'sao_joao_baliza', name: 'São João da Baliza', lat: 0.9517, lon: -59.9133, biome: 'Dense Jungle', desc: 'Frente sul na BR-210 com relevo ondulado amazônico.' },
  { id: 'sao_luiz_anaua', name: 'São Luiz do Anauá', lat: 1.0171, lon: -60.0372, biome: 'Dense Jungle', desc: 'Planícies e terra-firme do Rio Anauá (sul de Roraima).' },
  { id: 'uiramuta', name: 'Uiramutã', lat: 4.5958, lon: -60.1625, biome: 'Tepui & Highland Lavrado', desc: 'Extremo norte montanhoso (Monte Caburaí, Maú e Serra do Sol).' }
]);

export const RORAIMA_LANDMARKS = Object.freeze([
  { id: 'monte_roraima', name: 'Monte Roraima (Tepui 2.620 m)', lat: 5.1433, lon: -60.7625, mun: 'Uiramutã', biome: 'Tepui Summit' },
  { id: 'tepequem', name: 'Serra do Tepequém (Platô + CBERS 2m)', lat: 3.7710, lon: -61.7160, mun: 'Amajari', biome: 'Plateau & Cascades' },
  { id: 'boa_vista_cbers', name: 'Boa Vista Orla / Rio Branco (CBERS 2m)', lat: 2.8235, lon: -60.6758, mun: 'Boa Vista', biome: 'Urban / Savanna' },
  { id: 'maraca', name: 'Estação Ecológica Ilha de Maracá', lat: 3.3620, lon: -61.4338, mun: 'Alto Alegre / Amajari', biome: 'Riverine Island Forest' },
  { id: 'virua', name: 'Parque Nacional do Viruá (Campinarana)', lat: 1.4856, lon: -60.9924, mun: 'Caracaraí', biome: 'Flooded Savanna & Forest' },
  { id: 'surucucu', name: 'Serra de Surucucu (Planalto Oeste)', lat: 2.8350, lon: -63.6495, mun: 'Alto Alegre / Mucajaí', biome: 'Montane Jungle' },
  { id: 'boiacu', name: 'Santa Maria do Boiaçu (Baixo Rio Branco)', lat: -0.5086, lon: -61.7841, mun: 'Caracaraí / Rorainópolis', biome: 'Igapó Floodplain' },
  { id: 'foz_rio_branco', name: 'Foz do Rio Branco (Extremo Sul)', lat: -1.3963, lon: -61.8463, mun: 'Caracaraí / Rorainópolis', biome: 'Deep Amazon Basin' }
]);

export const STATE_LC_RGB = Object.freeze([
  [38, 110, 52],   // 0 Forest (#266e34)
  [214, 182, 74],  // 1 Lavrado / Grassland (#d6b64a)
  [232, 160, 96],  // 2 Cropland / Shrub / Mosaic (#e8a060)
  [200, 110, 200], // 3 Urban / Built-up (#c86ec8)
  [64, 160, 170],  // 4 Wetlands / Vereda (#40a0aa)
  [220, 40, 40],   // 5 Bare / Burned / Rock (#dc2828)
  [70, 120, 200],  // 6 Water (#4678c8)
  [150, 150, 150]  // 7 Unclassified (#969696)
]);

export const VEG_INPE_RGB = Object.freeze([
  [38, 92, 52],    // 0 Forest
  [176, 168, 118], // 1 Non-forest / Savanna
  [196, 196, 196], // 2 Deforestation / Cloud
  [70, 130, 190],  // 3 Water
  [60, 62, 66]     // 4 Other
]);

const DEG = Math.PI / 180;
const M_PER_DEG_LAT = 110574.0;
const M_PER_DEG_LON_EQ = 111320.0;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function normalizeStr(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isInsideRoraimaBbox(lat, lon) {
  const [W, S, E, N] = RORAIMA_BBOX;
  return Number.isFinite(lat) && Number.isFinite(lon) && lon >= W && lon <= E && lat >= S && lat <= N;
}

export function clampToRoraima(lat, lon) {
  const [W, S, E, N] = RORAIMA_BBOX;
  return {
    lat: clamp(Number(lat) || RORAIMA_CENTER.lat, S + 0.02, N - 0.02),
    lon: clamp(Number(lon) || RORAIMA_CENTER.lon, W + 0.02, E - 0.02)
  };
}

export function lonLatToLocalMeters(lon, lat, lat0, lon0) {
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * DEG);
  return [(lon - lon0) * kx, -(lat - lat0) * M_PER_DEG_LAT];
}

export function pointInFlatRing(lon, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 6) return false;
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1];
    const xj = ring[j], yj = ring[j + 1];
    const intersect = (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findMunicipalityAt(lat, lon, munList = null) {
  if (Array.isArray(munList) && munList.length) {
    for (let i = 0; i < munList.length; i++) {
      const m = munList[i];
      if (m && m.r && pointInFlatRing(lon, lat, m.r)) return m.n;
    }
  }
  let bestName = 'Boa Vista';
  let bestD2 = Infinity;
  const cosL = Math.cos(lat * DEG);
  for (let i = 0; i < RORAIMA_MUNICIPALITIES.length; i++) {
    const m = RORAIMA_MUNICIPALITIES[i];
    const dx = (lon - m.lon) * cosL;
    const dy = lat - m.lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestName = m.name;
    }
  }
  return bestName;
}

/**
 * Decodes delta-encoded polylines used by rios.json (`startOffset = 0`)
 * and estradas.json (`startOffset = 3` after `[c, n, m]`).
 */
export function decodeDeltaPolyline(ox, oy, q, coordsSlice) {
  if (!Array.isArray(coordsSlice) || coordsSlice.length < 4) return [];
  let x = coordsSlice[0];
  let y = coordsSlice[1];
  const pts = [[ox + x / q, oy + y / q]];
  for (let k = 2; k + 1 < coordsSlice.length; k += 2) {
    x += coordsSlice[k];
    y += coordsSlice[k + 1];
    pts.push([ox + x / q, oy + y / q]);
  }
  return pts;
}

/**
 * Clips Roraima state rivers (rios.json) and roads (estradas.json) into local meters
 * around `(lat0, lon0)` for a sector of width `ladoM`.
 */
export function clipRoraimaVectorsToSector(riosJson, estradasJson, lat0, lon0, ladoM, opts = {}) {
  const half = ladoM * 0.5;
  const macroMode = opts.macroMode ?? (ladoM > 20000);
  const margin = half + Math.max(300, ladoM * 0.03);
  const decimateStep = macroMode ? 4 : 1;

  const rios = [];
  if (riosJson && Array.isArray(riosJson.origin) && Array.isArray(riosJson.lines)) {
    const [ox, oy] = riosJson.origin;
    const q = riosJson.q || 10000;
    const rLines = riosJson.lines;
    for (let i = 0; i < rLines.length; i++) {
      const l = rLines[i];
      if (!l || l.length < 6) continue;
      const major = l[0];
      if (macroMode && !major) continue;
      const geoPts = decodeDeltaPolyline(ox, oy, q, l.slice(2));
      const local = [];
      let anyInside = false;
      for (let k = 0; k < geoPts.length; k += decimateStep) {
        const [px, pz] = lonLatToLocalMeters(geoPts[k][0], geoPts[k][1], lat0, lon0);
        if (Math.abs(px) <= margin && Math.abs(pz) <= margin) {
          local.push([px, pz]);
          anyInside = true;
        } else if (local.length > 0 && Math.abs(px) <= margin * 1.35 && Math.abs(pz) <= margin * 1.35) {
          local.push([px, pz]);
        }
      }
      if (anyInside && local.length >= 2) {
        rios.push({
          major: Boolean(major),
          largura_m: major ? (macroMode ? 1800 : 28) : 8,
          pts: local
        });
      }
    }
  }

  const estradas = [];
  const tipoList = ['primary', 'secondary', 'unclassified', 'track'];
  const widthList = macroMode ? [2200, 1600, 900, 600] : [10, 8, 6, 4.5];
  if (estradasJson && Array.isArray(estradasJson.origin) && Array.isArray(estradasJson.ways)) {
    const [ox, oy] = estradasJson.origin;
    const q = estradasJson.q || 10000;
    const ways = estradasJson.ways;
    for (let i = 0; i < ways.length; i++) {
      const w = ways[i];
      if (!w || w.length < 7) continue;
      const c = clamp(w[0] | 0, 0, 3);
      if (macroMode && c > 1) continue;
      const geoPts = decodeDeltaPolyline(ox, oy, q, w.slice(3));
      const local = [];
      let anyInside = false;
      for (let k = 0; k < geoPts.length; k += decimateStep) {
        const [px, pz] = lonLatToLocalMeters(geoPts[k][0], geoPts[k][1], lat0, lon0);
        if (Math.abs(px) <= margin && Math.abs(pz) <= margin) {
          local.push([px, pz]);
          anyInside = true;
        } else if (local.length > 0 && Math.abs(px) <= margin * 1.35 && Math.abs(pz) <= margin * 1.35) {
          local.push([px, pz]);
        }
      }
      if (anyInside && local.length >= 2) {
        estradas.push({
          tipo: tipoList[c],
          largura_m: widthList[c],
          pts: local
        });
      }
    }
  }

  return { rios, estradas };
}

function nearestPaletteIndex(r, g, b, pal) {
  let best = 0;
  let bestD = 1e9;
  for (let i = 0; i < pal.length; i++) {
    const p = pal[i];
    const d = Math.abs(r - p[0]) + Math.abs(g - p[1]) + Math.abs(b - p[2]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Fuses land-cover class index (`cobertura.png`), INPE PRODES index (`vegetacao_inpe.png`),
 * high-res satellite RGB (`Esri/EOX/imagem.webp`), stream distance, and elevation into
 * IBGL `{ cls: 0..3, clsV2: 0..7, chmM: number }`.
 */
export function classifyRoraimaPixel(lcIdx, vegIdx, satR = 60, satG = 95, satB = 50, streamDistM = 999, elevM = 120) {
  const highTepui = elevM > 1450;
  const waterSat = satB > satG + 8 && satB > satR + 14 && satB < 165;
  const vegGreen = satG - Math.max(satR, satB * 0.9);
  const brightSoil = satR > 125 && satG > 105 && satR >= satG - 4 && vegGreen < 8;

  if (lcIdx === 6 || vegIdx === 3 || waterSat || streamDistM < 10) {
    return { cls: 3, clsV2: 3, chmM: 0 };
  }
  if (lcIdx === 4 || (streamDistM < 45 && lcIdx !== 3)) {
    const chm = highTepui ? 5.5 : 13.5;
    return { cls: 2, clsV2: 2, chmM: chm };
  }
  if (lcIdx === 3 || lcIdx === 5 || highTepui) {
    return { cls: 1, clsV2: 6, chmM: highTepui ? 1.2 : 1.5 };
  }
  if (lcIdx === 0 || (vegIdx === 0 && vegGreen > 6 && !brightSoil)) {
    const dense = vegGreen > 14;
    const chm = highTepui ? 4.0 : clamp((dense ? 22 : 17) + (vegGreen * 0.25), 11, 31);
    return { cls: 0, clsV2: dense ? 0 : 7, chmM: chm };
  }
  if (lcIdx === 2) {
    if (vegGreen > 10) return { cls: 0, clsV2: 7, chmM: 12.5 };
    return { cls: 1, clsV2: 5, chmM: 2.2 };
  }
  // lcIdx === 1 (Lavrado/Grassland) or fallback
  if (brightSoil && lcIdx !== 1) return { cls: 1, clsV2: 6, chmM: 0.8 };
  return { cls: 1, clsV2: 1, chmM: clamp(1.2 + Math.max(0, vegGreen) * 0.15, 0.5, 4.5) };
}

export function searchRoraimaPlaces(query, lugares = [], municipalities = RORAIMA_MUNICIPALITIES, landmarks = RORAIMA_LANDMARKS, limit = 25) {
  const q = normalizeStr(query);
  const results = [];
  const push = (item) => {
    if (results.length >= limit) return;
    if (!q || normalizeStr(item.name).includes(q) || normalizeStr(item.sub).includes(q)) {
      results.push(item);
    }
  };

  for (let i = 0; i < municipalities.length; i++) {
    const m = municipalities[i];
    push({ kind: 'mun', id: m.id, name: m.name, sub: `Município · ${m.biome}`, lat: m.lat, lon: m.lon });
  }
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    push({ kind: 'lm', id: lm.id, name: lm.name, sub: `${lm.mun} · ${lm.biome}`, lat: lm.lat, lon: lm.lon });
  }
  if (Array.isArray(lugares)) {
    for (let i = 0; i < lugares.length; i++) {
      const p = lugares[i];
      if (!Array.isArray(p) || p.length < 3) continue;
      if (p[3] === 1 && !q) continue; // Only include streets when searching explicitly
      const kindLbl = p[3] === 1 ? 'Via / Logradouro' : 'Localidade / Comunidade';
      push({ kind: 'place', id: `pl_${i}`, name: p[0], sub: kindLbl, lat: p[2], lon: p[1] });
    }
  }
  return results;
}

export function nearestFpsSectorForPoint(lat, lon) {
  const anchors = [
    { id: '1001120', lat: 0.68987, lon: -59.877369 },
    { id: '1013596', lat: 1.91007, lon: -61.359077 },
    { id: '996608', lat: 2.694524, lon: -60.181692 },
    { id: '989572', lat: 4.138068, lon: -59.949811 }
  ];
  let best = anchors[0].id;
  let bestD2 = Infinity;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const d2 = (lat - a.lat) * (lat - a.lat) + (lon - a.lon) * (lon - a.lon);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = a.id;
    }
  }
  return best;
}

// ---- Browser Async Statewide Asset Loader & Tile Fusion ----
let cachedBaseUrl = null;
let cachedMunsJson = null;
let cachedAssetsPromise = null;
let cachedPassivesPromise = null;

export async function resolveStateBaseUrl() {
  if (cachedBaseUrl) return cachedBaseUrl;
  const candidates = ['../../../', '../../site-teste-novo/docs/'];
  for (let i = 0; i < candidates.length; i++) {
    try {
      const r = await fetch(candidates[i] + 'leve_mun.json', { cache: 'no-cache' });
      if (r.ok) {
        cachedMunsJson = await r.json();
        cachedBaseUrl = candidates[i];
        return cachedBaseUrl;
      }
    } catch {}
  }
  throw new Error('Dados estaduais de Roraima (leve_mun.json, relevo.png) não encontrados.');
}

function loadImageWithTimeout(url, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      img.onload = img.onerror = null;
      resolve(null);
    }, timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function imageToCanvasData(img) {
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth || img.width;
  cv.height = img.naturalHeight || img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
  return { width: cv.width, height: cv.height, data, canvas: cv };
}

export async function loadStateAssets() {
  if (cachedAssetsPromise) return cachedAssetsPromise;
  cachedAssetsPromise = (async () => {
    const base = await resolveStateBaseUrl();
    const [muns, lugares, riosJson, estradasJson, hImg, lcImg, vegImg, satImg] = await Promise.all([
      cachedMunsJson ? Promise.resolve(cachedMunsJson) : fetch(base + 'leve_mun.json', { cache: 'no-cache' }).then((r) => r.json()),
      fetch(base + 'leve_lugares.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch(base + 'rios.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(base + 'estradas.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      loadImageWithTimeout(base + 'relevo.png', 15000),
      loadImageWithTimeout(base + 'cobertura.png', 15000),
      loadImageWithTimeout(base + 'vegetacao_inpe.png', 15000),
      loadImageWithTimeout(base + 'imagem.webp', 15000).then((im) => im || loadImageWithTimeout(base + 'imagem.jpg', 15000))
    ]);

    if (!hImg) throw new Error('Falha ao carregar relevo.png estadual.');
    const hRaw = imageToCanvasData(hImg);
    const elevGrid = new Float32Array(hRaw.width * hRaw.height);
    for (let i = 0; i < elevGrid.length; i++) {
      elevGrid[i] = hRaw.data[i * 4] * 256 + hRaw.data[i * 4 + 1];
    }

    const lcRaw = lcImg ? imageToCanvasData(lcImg) : null;
    const vegRaw = vegImg ? imageToCanvasData(vegImg) : null;
    const satRaw = satImg ? imageToCanvasData(satImg) : null;

    return {
      base,
      bbox: RORAIMA_BBOX,
      muns,
      lugares,
      riosJson,
      estradasJson,
      elevW: hRaw.width,
      elevH: hRaw.height,
      elevGrid,
      lcRaw,
      vegRaw,
      satRaw,
      satImg
    };
  })().catch((err) => {
    cachedAssetsPromise = null;
    throw err;
  });
  return cachedAssetsPromise;
}

export function sampleStateElevationAt(assets, lat, lon) {
  const [W, S, E, N] = assets.bbox;
  const w = assets.elevW;
  const h = assets.elevH;
  const gx = clamp(((lon - W) / (E - W)) * (w - 1), 0, w - 1.001);
  const gy = clamp(((N - lat) / (N - S)) * (h - 1), 0, h - 1.001);
  const x0 = gx | 0;
  const y0 = gy | 0;
  const fx = gx - x0;
  const fy = gy - y0;
  const g = assets.elevGrid;
  const idx = y0 * w + x0;
  return (
    g[idx] * (1 - fx) * (1 - fy) +
    g[idx + 1] * fx * (1 - fy) +
    g[idx + w] * (1 - fx) * fy +
    g[idx + w + 1] * fx * fy
  );
}

function sampleRawRgbAt(raw, bbox, lat, lon) {
  if (!raw) return [60, 95, 50];
  const [W, S, E, N] = bbox;
  const x = clamp(Math.floor(((lon - W) / (E - W)) * (raw.width - 1)), 0, raw.width - 1);
  const y = clamp(Math.floor(((N - lat) / (N - S)) * (raw.height - 1)), 0, raw.height - 1);
  const k = (y * raw.width + x) * 4;
  return [raw.data[k], raw.data[k + 1], raw.data[k + 2]];
}

// Tile helpers
function lon2tileX(lon, z) { return ((lon + 180) / 360) * (2 ** z); }
function lat2tileY(lat, z) {
  const r = lat * DEG;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * (2 ** z);
}
function tileX2lon(tx, z) { return (tx / (2 ** z)) * 360 - 180; }
function tileY2lat(ty, z) { return Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / (2 ** z)))) / DEG; }

async function fetchTerrariumDemGrid(wLon, sLat, eLon, nLat, nr) {
  const z = 12;
  const x0 = Math.floor(lon2tileX(wLon, z));
  const x1 = Math.floor(lon2tileX(eLon, z));
  const y0 = Math.floor(lat2tileY(nLat, z));
  const y1 = Math.floor(lat2tileY(sLat, z));
  const tw = x1 - x0 + 1;
  const th = y1 - y0 + 1;
  if (tw <= 0 || th <= 0 || tw * th > 6) return null;

  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      jobs.push(
        loadImageWithTimeout(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`, 4500)
          .then((img) => ({ tx, ty, img }))
      );
    }
  }
  const tiles = await Promise.all(jobs);
  if (tiles.some((t) => !t.img)) return null;

  const cv = document.createElement('canvas');
  cv.width = tw * 256;
  cv.height = th * 256;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    ctx.drawImage(t.img, (t.tx - x0) * 256, (t.ty - y0) * 256);
  }
  const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const minTX = x0, minTY = y0;
  const out = new Float32Array(nr * nr);

  for (let j = 0; j < nr; j++) {
    const lat = nLat - (j / (nr - 1)) * (nLat - sLat);
    const pyF = (lat2tileY(lat, z) - minTY) * 256;
    const py0 = clamp(Math.floor(pyF), 0, cv.height - 2);
    const fy = clamp(pyF - py0, 0, 1);
    for (let i = 0; i < nr; i++) {
      const lon = wLon + (i / (nr - 1)) * (eLon - wLon);
      const pxF = (lon2tileX(lon, z) - minTX) * 256;
      const px0 = clamp(Math.floor(pxF), 0, cv.width - 2);
      const fx = clamp(pxF - px0, 0, 1);

      const dec = (ix, iy) => {
        const k = (iy * cv.width + ix) * 4;
        return px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
      };
      const e00 = dec(px0, py0);
      const e10 = dec(px0 + 1, py0);
      const e01 = dec(px0, py0 + 1);
      const e11 = dec(px0 + 1, py0 + 1);
      out[j * nr + i] =
        e00 * (1 - fx) * (1 - fy) +
        e10 * fx * (1 - fy) +
        e01 * (1 - fx) * fy +
        e11 * fx * fy;
    }
  }
  return out;
}

async function fetchSatelliteCanvas(wLon, sLat, eLon, nLat, assets) {
  const pxSize = 512;
  const cv = document.createElement('canvas');
  cv.width = pxSize;
  cv.height = pxSize;
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  // Attempt 1: Esri World Imagery z=14 tiles
  const z = 14;
  const x0 = Math.floor(lon2tileX(wLon, z));
  const x1 = Math.floor(lon2tileX(eLon, z));
  const y0 = Math.floor(lat2tileY(nLat, z));
  const y1 = Math.floor(lat2tileY(sLat, z));
  const total = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (total > 0 && total <= 9) {
    const jobs = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        jobs.push(
          loadImageWithTimeout(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`, 4500)
            .then((img) => ({ tx, ty, img }))
        );
      }
    }
    const tiles = await Promise.all(jobs);
    if (tiles.every((t) => t.img)) {
      const fx = (lo) => ((lo - wLon) / (eLon - wLon)) * pxSize;
      const fy = (la) => ((nLat - la) / (nLat - sLat)) * pxSize;
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        const X = Math.floor(fx(tileX2lon(t.tx, z)));
        const Y = Math.floor(fy(tileY2lat(t.ty, z)));
        const W = Math.ceil(fx(tileX2lon(t.tx + 1, z))) - X;
        const H = Math.ceil(fy(tileY2lat(t.ty + 1, z))) - Y;
        ctx.drawImage(t.img, X, Y, W, H);
      }
      return { canvas: cv, source: 'Esri World Imagery' };
    }
  }

  // Attempt 2: EOX Sentinel-2 Cloudless 2025 WMS
  const bboxStr = [wLon, sLat, eLon, nLat].map((v) => v.toFixed(5)).join(',');
  const eoxImg = await loadImageWithTimeout(
    `https://tiles.maps.eox.at/wms?service=WMS&request=GetMap&version=1.1.1&layers=s2cloudless-2025&styles=&srs=EPSG:4326&format=image/jpeg&width=${pxSize}&height=${pxSize}&bbox=${bboxStr}`,
    4500
  );
  if (eoxImg) {
    ctx.drawImage(eoxImg, 0, 0, pxSize, pxSize);
    return { canvas: cv, source: 'EOX Sentinel-2 2025' };
  }

  // Fallback 3: Local statewide imagem.webp crop
  if (assets.satImg) {
    const [W, S, E, N] = assets.bbox;
    const iw = assets.satRaw.width;
    const ih = assets.satRaw.height;
    const sx = clamp(((wLon - W) / (E - W)) * iw, 0, iw - 2);
    const sy = clamp(((N - nLat) / (N - S)) * ih, 0, ih - 2);
    const sw = clamp(((eLon - wLon) / (E - W)) * iw, 2, iw - sx);
    const sh = clamp(((nLat - sLat) / (N - S)) * ih, 2, ih - sy);
    ctx.drawImage(assets.satImg, sx, sy, sw, sh, 0, 0, pxSize, pxSize);
    return { canvas: cv, source: 'Base Sentinel-2 RR (local)' };
  }

  ctx.fillStyle = '#254229';
  ctx.fillRect(0, 0, pxSize, pxSize);
  return { canvas: cv, source: 'Fallback' };
}

/**
 * Loads the ENTIRE state of Roraima as a 3D Macro Field (`L = 764 km`, 15 municipalities).
 */
export async function loadRoraimaMacroField() {
  const assets = await loadStateAssets();
  const L = 764000;
  const half = L * 0.5;
  const nr = 201;
  const nc = 400;
  const pr = L / (nr - 1);
  const pc = L / nc;
  const lat0 = RORAIMA_CENTER.lat;
  const lon0 = RORAIMA_CENTER.lon;
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * DEG);

  const elevRaw = new Float32Array(nr * nr);
  let minE = Infinity;
  let maxE = -Infinity;
  for (let j = 0; j < nr; j++) {
    const wz = j * pr - half;
    const lat = lat0 - wz / M_PER_DEG_LAT;
    for (let i = 0; i < nr; i++) {
      const wx = i * pr - half;
      const lon = lon0 + wx / kx;
      const inside = isInsideRoraimaBbox(lat, lon);
      const e = inside ? sampleStateElevationAt(assets, lat, lon) : 35;
      elevRaw[j * nr + i] = e;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
  }
  const baseM = Math.floor(minE);
  const scaleElev = Math.max(0.1, Math.ceil(((maxE - baseM) / 30000) * 10) / 10);
  const relevo = new Int16Array(nr * nr);
  const chao = new Int16Array(nr * nr);
  const dossel = new Int16Array(nr * nr);
  for (let i = 0; i < nr * nr; i++) {
    const v = Math.round((elevRaw[i] - baseM) / scaleElev);
    relevo[i] = v;
    chao[i] = v;
    dossel[i] = 0;
  }

  // Build high-resolution square-projected satellite canvas (1024x1024) matching `(wx, wz)` 1:1
  const corSize = 1024;
  const corCanvas = document.createElement('canvas');
  corCanvas.width = corSize;
  corCanvas.height = corSize;
  const corCtx = corCanvas.getContext('2d', { willReadFrequently: true });
  if (assets.satImg) {
    const [W, S, E, N] = assets.bbox;
    const iw = assets.satRaw.width;
    const ih = assets.satRaw.height;
    const dx0 = ((W - lon0) * kx + half) / L * corSize;
    const dx1 = ((E - lon0) * kx + half) / L * corSize;
    const dy0 = (half - (N - lat0) * M_PER_DEG_LAT) / L * corSize;
    const dy1 = (half - (S - lat0) * M_PER_DEG_LAT) / L * corSize;
    corCtx.fillStyle = '#070b09';
    corCtx.fillRect(0, 0, corSize, corSize);
    corCtx.drawImage(assets.satImg, 0, 0, iw, ih, dx0, dy0, dx1 - dx0, dy1 - dy0);
  }
  const corData = corCtx.getImageData(0, 0, corSize, corSize).data;

  const classes = new Uint8Array(nc * nc);
  const classesV2 = new Uint8Array(nc * nc);
  const dossel10 = new Uint8Array(nc * nc);
  for (let j = 0; j < nc; j++) {
    const wz = j * pc - half;
    const lat = lat0 - wz / M_PER_DEG_LAT;
    const sy = clamp(Math.floor((j / nc) * corSize), 0, corSize - 1);
    for (let i = 0; i < nc; i++) {
      const wx = i * pc - half;
      const lon = lon0 + wx / kx;
      const sx = clamp(Math.floor((i / nc) * corSize), 0, corSize - 1);
      const sk = (sy * corSize + sx) * 4;
      const [lcR, lcG, lcB] = sampleRawRgbAt(assets.lcRaw, assets.bbox, lat, lon);
      const [vgR, vgG, vgB] = sampleRawRgbAt(assets.vegRaw, assets.bbox, lat, lon);
      const lcIdx = nearestPaletteIndex(lcR, lcG, lcB, STATE_LC_RGB);
      const vegIdx = nearestPaletteIndex(vgR, vgG, vgB, VEG_INPE_RGB);
      const res = classifyRoraimaPixel(lcIdx, vegIdx, corData[sk], corData[sk + 1], corData[sk + 2], 500, sampleStateElevationAt(assets, lat, lon));
      const idx = j * nc + i;
      classes[idx] = res.cls;
      classesV2[idx] = res.clsV2;
      dossel10[idx] = Math.round(clamp(res.chmM / 0.25, 0, 255));
    }
  }

  const [vecs, passivesData] = await Promise.all([
    Promise.resolve(clipRoraimaVectorsToSector(assets.riosJson, assets.estradasJson, lat0, lon0, L, { macroMode: true })),
    loadStatePassives().catch(() => null)
  ]);
  const passives = passivesData ? extractPassivesForSector(passivesData, lat0, lon0, L) : null;
  const municipalityPolylines = (assets.muns || []).map((m) => {
    const pts = [];
    const ring = m.r || [];
    for (let k = 0; k + 1 < ring.length; k += 2) {
      pts.push(lonLatToLocalMeters(ring[k], ring[k + 1], lat0, lon0));
    }
    return { name: m.n, pts };
  });

  const area = {
    v: 2,
    id: 'state:roraima',
    lat: lat0,
    lon: lon0,
    lado_m: L,
    relevo: { n: nr, passo_m: pr, base_m: baseM, unidade_m: scaleElev },
    chao: { n: nr, base_m: baseM, unidade_m: scaleElev },
    dossel: { n: nr, base_m: 0, unidade_m: 0.1 },
    dossel10: { n: nc, unidade_m: 0.25 },
    classes: { n: nc, passo_m: pc },
    rios: vecs.rios
  };

  const field = createBalizaField({
    area,
    relevo,
    chao,
    dossel,
    dossel10,
    classes,
    classesV2,
    infra: { estradas: vecs.estradas },
    corImg: corCanvas,
    cbersImg: null,
    cbersMeta: null,
    soloMeta: null
  });

  field.isStateMacro = true;
  field.macroVertBoost = 16.0;
  field.isSynthetic = false;
  field.sectorId = 'state:roraima';
  field.sectorLabel = 'Roraima Inteira (15 Municípios · Macro 3D)';
  field.municipality = 'Todo o Estado (RR)';
  field.municipalityPolylines = municipalityPolylines;
  field.passives = passives;
  field.dataProvenance = 'Terrarium/SRTM DEM Estadual + Sentinel-2 + MODIS/PRODES + OSM';
  return field;
}

// ---- Statewide Environmental Passives (INPE, Burn Scars, DETER, PRODES, Hotspots, FUNAI TIs) ----
function flatRingBbox(ring) {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (let k = 0; k + 1 < ring.length; k += 2) {
    const lon = ring[k], lat = ring[k + 1];
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLon, minLat, maxLon, maxLat];
}

function getRings(rec) {
  if (!rec || !Array.isArray(rec.r) || !rec.r.length) return [];
  if (typeof rec.r[0] === 'number') return [rec.r];
  return rec.r.filter((rg) => Array.isArray(rg) && rg.length >= 6);
}

export function attachPassivesBboxes(list) {
  if (!Array.isArray(list)) return [];
  for (let i = 0; i < list.length; i++) {
    const rec = list[i];
    if (!rec || rec._bbox) continue;
    const rings = getRings(rec);
    if (!rings.length) {
      rec._bbox = [999, 999, -999, -999];
      continue;
    }
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (let r = 0; r < rings.length; r++) {
      const [a, b, c, d] = flatRingBbox(rings[r]);
      if (a < minLon) minLon = a;
      if (b < minLat) minLat = b;
      if (c > maxLon) maxLon = c;
      if (d > maxLat) maxLat = d;
    }
    rec._bbox = [minLon, minLat, maxLon, maxLat];
  }
  return list;
}

export async function loadStatePassives() {
  if (cachedPassivesPromise) return cachedPassivesPromise;
  cachedPassivesPromise = (async () => {
    const base = await resolveStateBaseUrl();
    const fetchJson = (file) => fetch(base + file, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    const [inpe, queim, deter, prodes, calor, ti] = await Promise.all([
      fetchJson('leve_inpe.json'),
      fetchJson('leve_queim.json'),
      fetchJson('leve_deter.json'),
      fetchJson('leve_prodes.json'),
      fetchJson('leve_calor.json'),
      fetchJson('leve_ti.json')
    ]);
    return {
      inpe: attachPassivesBboxes(inpe),
      queim: attachPassivesBboxes(queim),
      deter: attachPassivesBboxes(deter),
      prodes: attachPassivesBboxes(prodes),
      calor: Array.isArray(calor) ? calor : [],
      ti: attachPassivesBboxes(ti)
    };
  })().catch((err) => {
    cachedPassivesPromise = null;
    throw err;
  });
  return cachedPassivesPromise;
}

function bboxOverlaps(bb, w, s, e, n) {
  return bb[2] >= w && bb[0] <= e && bb[3] >= s && bb[1] <= n;
}

function clampLocalRing(ring, lat0, lon0, limM, decimateStep = 1) {
  const pts = [];
  let sumX = 0, sumZ = 0;
  for (let k = 0; k + 1 < ring.length; k += 2 * decimateStep) {
    const [px, pz] = lonLatToLocalMeters(ring[k], ring[k + 1], lat0, lon0);
    const cx = clamp(px, -limM, limM);
    const cz = clamp(pz, -limM, limM);
    pts.push([cx, cz]);
    sumX += cx;
    sumZ += cz;
  }
  if (pts.length < 3) return null;
  const cx = sumX / pts.length;
  const cz = sumZ / pts.length;
  return { pts, cx, cz };
}

/**
 * Pure spatial extractor: clips statewide passives (INPE fire events, burn scars,
 * DETER alerts, PRODES deforestation, hotspots, FUNAI Indigenous Lands) around `(lat0, lon0)`.
 */
export function extractPassivesForSector(passivesData, lat0, lon0, ladoM = 4000) {
  const empty = {
    inpeRings: [], queimRings: [], deterRings: [], prodesRings: [], tiRings: [],
    hotspots: [], queimadaRingsForFps: [], focosForFps: [],
    summary: {
      totalQueimadaHa: 0, inpeCount: 0, queimCount: 0, deterCount: 0, deterHa: 0,
      prodesCount: 0, prodesHa: 0, hotspotCount: 0, tiNames: [], latestDate: '',
      threatLevel: 'BAIXA', enemyCountEst: 2, primaryPoints: []
    }
  };
  if (!passivesData) return empty;

  const half = ladoM * 0.5;
  const macroMode = ladoM > 20000;
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * DEG);
  const dLon = half / kx;
  const dLat = half / M_PER_DEG_LAT;
  const wLon = lon0 - dLon, eLon = lon0 + dLon, sLat = lat0 - dLat, nLat = lat0 + dLat;
  const fpsLim = half + 40;
  const dec = macroMode ? 2 : 1;

  const inpeRings = [];
  const queimRings = [];
  const deterRings = [];
  const prodesRings = [];
  const tiRings = [];
  const hotspots = [];
  const queimadaRingsForFps = [];
  const focosForFps = [];
  const candidates = [];

  let totalQueimadaHa = 0, inpeCount = 0, queimCount = 0, deterCount = 0, deterHa = 0;
  let prodesCount = 0, prodesHa = 0;
  let latestDate = '';
  const tiNamesSet = new Set();

  const noteDate = (d) => {
    if (d && typeof d === 'string' && d > latestDate) latestDate = d;
  };

  const scanPolygons = (list, kind, outList, pushForFps) => {
    if (!Array.isArray(list) || !list.length) return;
    attachPassivesBboxes(list);
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      const bb = rec._bbox;
      if (!bb || !bboxOverlaps(bb, wLon, sLat, eLon, nLat)) continue;
      const rings = getRings(rec);
      let matched = false;
      let firstCent = null;
      for (let r = 0; r < rings.length; r++) {
        const rg = rings[r];
        let anyVertexInside = false;
        for (let k = 0; k + 1 < rg.length; k += 2) {
          if (rg[k] >= wLon && rg[k] <= eLon && rg[k + 1] >= sLat && rg[k + 1] <= nLat) {
            anyVertexInside = true;
            break;
          }
        }
        const centerInside = pointInFlatRing(lon0, lat0, rg);
        if (!anyVertexInside && !centerInside && !macroMode) {
          // Bbox overlap without vertex or center inside: still keep if relatively compact
          const spanLon = bb[2] - bb[0], spanLat = bb[3] - bb[1];
          if (spanLon > dLon * 4 && spanLat > dLat * 4) continue;
        }
        const projected = clampLocalRing(rg, lat0, lon0, macroMode ? half : fpsLim, dec);
        if (!projected) continue;
        matched = true;
        if (!firstCent) firstCent = { x: projected.cx, z: projected.cz };
        outList.push({
          pts: projected.pts,
          cx: projected.cx,
          cz: projected.cz,
          ha: Number(rec.ha || (rec.k ? rec.k * 100 : 0)),
          label: rec.ti || rec.n || (kind === 'deter' ? 'Alerta DETER' : kind === 'prodes' ? 'PRODES' : 'Cicatriz'),
          date: rec.b || rec.a || rec.d || (rec.y ? String(rec.y) : ''),
          mun: rec.m || ''
        });
        if (pushForFps && !macroMode) {
          queimadaRingsForFps.push(projected.pts);
        }
      }
      if (!matched) continue;
      if (kind === 'inpe') {
        inpeCount++;
        const ha = Number(rec.ha || 0);
        totalQueimadaHa += ha;
        noteDate(rec.b || rec.a);
        if (firstCent) {
          candidates.push({
            prio: 2,
            x: firstCent.x,
            z: firstCent.z,
            tipo: 'inpe',
            label: `${rec.ti || 'Incêndio INPE'} (${Math.round(ha)} ha)`,
            ha: Math.round(ha),
            data: rec.b || rec.a || ''
          });
        }
      } else if (kind === 'queim') {
        queimCount++;
        const ha = Number(rec.k || 0) * 100;
        totalQueimadaHa += ha;
        noteDate(rec.d);
        if (firstCent) {
          candidates.push({
            prio: 3,
            x: firstCent.x,
            z: firstCent.z,
            tipo: 'queim',
            label: `Cicatriz (${Math.round(ha)} ha)`,
            ha: Math.round(ha),
            data: rec.d || ''
          });
        }
      } else if (kind === 'deter') {
        deterCount++;
        const ha = Number(rec.k || 0) * 100;
        deterHa += ha;
        noteDate(rec.d);
        if (firstCent) {
          candidates.push({
            prio: 2,
            x: firstCent.x,
            z: firstCent.z,
            tipo: 'deter',
            label: `Alerta DETER (${Math.round(ha)} ha)`,
            ha: Math.round(ha),
            data: rec.d || ''
          });
        }
      } else if (kind === 'prodes') {
        prodesCount++;
        const ha = Number(rec.k || 0) * 100;
        prodesHa += ha;
        if (firstCent && candidates.length < 10) {
          candidates.push({
            prio: 4,
            x: firstCent.x,
            z: firstCent.z,
            tipo: 'prodes',
            label: `Desmatamento PRODES ${rec.y || ''}`.trim(),
            ha: Math.round(ha),
            data: rec.y ? String(rec.y) : ''
          });
        }
      } else if (kind === 'ti') {
        if (rec.n) tiNamesSet.add(rec.n);
      }
    }
  };

  scanPolygons(passivesData.inpe, 'inpe', inpeRings, true);
  scanPolygons(passivesData.queim, 'queim', queimRings, true);
  scanPolygons(passivesData.deter, 'deter', deterRings, false);
  // Skip giant 6770 PRODES scan inside macro overlay loop beyond compact sampling, keep all for 4x4km
  if (!macroMode || prodesCount < 2500) {
    scanPolygons(passivesData.prodes, 'prodes', prodesRings, false);
  }
  scanPolygons(passivesData.ti, 'ti', tiRings, false);

  if (Array.isArray(passivesData.calor)) {
    for (let i = 0; i < passivesData.calor.length; i++) {
      const c = passivesData.calor[i];
      if (!Array.isArray(c) || c.length < 2) continue;
      const lon = c[0], lat = c[1];
      if (lon < wLon || lon > eLon || lat < sLat || lat > nLat) continue;
      const [px, pz] = lonLatToLocalMeters(lon, lat, lat0, lon0);
      hotspots.push({ x: px, z: pz, lat, lon });
      if (!macroMode && focosForFps.length < 16) {
        focosForFps.push({ x: px, z: pz, t_h: focosForFps.length * 0.5 });
      }
      if (!macroMode) {
        candidates.push({ prio: 1, x: px, z: pz, tipo: 'foco', label: 'Foco de Calor Ativo', ha: 0, data: 'Ativo' });
      }
    }
  }

  // Ensure FPS timeline simulation works whenever burn scars exist even without active thermal pixel
  if (!macroMode && queimadaRingsForFps.length > 0 && focosForFps.length === 0) {
    for (let i = 0; i < Math.min(3, inpeRings.length + queimRings.length); i++) {
      const src = i < inpeRings.length ? inpeRings[i] : queimRings[i - inpeRings.length];
      if (src) focosForFps.push({ x: src.cx, z: src.cz, t_h: i * 1.0 });
    }
  }

  candidates.sort((a, b) => (a.prio - b.prio) || ((b.ha || 0) - (a.ha || 0)));
  const playableLim = Math.max(180, Math.min(820, half * 0.42));
  const primaryPoints = [];
  for (let i = 0; i < candidates.length && primaryPoints.length < 6; i++) {
    const c = candidates[i];
    const rx = clamp(c.x, -playableLim, playableLim);
    const rz = clamp(c.z, -playableLim, playableLim);
    if (primaryPoints.some((p) => Math.hypot(p.x - rx, p.z - rz) < 95)) continue;
    primaryPoints.push({ x: Math.round(rx), z: Math.round(rz), tipo: c.tipo, label: c.label, ha: c.ha, data: c.data });
  }

  const score = (inpeCount * 2) + (queimCount * 1.5) + (deterCount * 1.5) + (hotspots.length * 2.5) + Math.min(4, prodesCount * 0.35);
  let threatLevel = 'BAIXA';
  if (score >= 10 || totalQueimadaHa >= 500 || hotspots.length >= 3) threatLevel = 'CRÍTICA';
  else if (score >= 4 || totalQueimadaHa >= 80 || deterCount >= 2 || hotspots.length >= 1) threatLevel = 'ALTA';
  else if (score >= 1 || prodesCount >= 1 || tiNamesSet.size > 0) threatLevel = 'MODERADA';

  const enemyCountEst = threatLevel === 'CRÍTICA' ? 10 : threatLevel === 'ALTA' ? 7 : threatLevel === 'MODERADA' ? 4 : 2;

  return {
    inpeRings,
    queimRings,
    deterRings,
    prodesRings,
    tiRings,
    hotspots,
    queimadaRingsForFps,
    focosForFps,
    primaryPoints,
    summary: {
      totalQueimadaHa: Math.round(totalQueimadaHa),
      inpeCount,
      queimCount,
      deterCount,
      deterHa: Math.round(deterHa),
      prodesCount,
      prodesHa: Math.round(prodesHa),
      hotspotCount: hotspots.length,
      tiNames: Array.from(tiNamesSet),
      latestDate,
      threatLevel,
      enemyCountEst,
      primaryPoints
    }
  };
}

/**
 * Rasterizes environmental passives onto the `nr x nr` RGBA overlay texture shared by 3D shader and 2D map.
 */
export function rasterizePassivesOverlay(field, filters = null, size = null) {
  const targetSize = size != null ? (size | 0) : (field?.isStateMacro ? 1024 : 512);
  const nr = Math.max(field.nr || 201, targetSize);
  const out = new Uint8Array(nr * nr * 4);
  const pass = field && field.passives;
  if (!pass || typeof document === 'undefined') return out;

  const f = {
    inpe: true,
    queim: true,
    deter: true,
    prodes: true,
    calor: true,
    ti: true,
    ...(filters || {})
  };
  const cv = document.createElement('canvas');
  cv.width = nr;
  cv.height = nr;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const half = field.half;
  const L = field.L;
  const resScale = nr >= 1024 ? 1.0 : 0.72;
  const toPx = (v) => ((v + half) / L) * nr;

  const drawRings = (list, fillStyle, strokeStyle, lineW = 1.0) => {
    if (!Array.isArray(list) || !list.length) return;
    ctx.beginPath();
    for (let i = 0; i < list.length; i++) {
      const pts = list[i].pts;
      if (!pts || pts.length < 3) continue;
      for (let k = 0; k < pts.length; k++) {
        const px = toPx(pts[k][0]), py = toPx(pts[k][1]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    if (fillStyle) { ctx.fillStyle = fillStyle; ctx.fill(); }
    if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.lineWidth = lineW * resScale; ctx.stroke(); }
  };

  if (f.ti) drawRings(pass.tiRings, 'rgba(62, 232, 210, 0.08)', 'rgba(92, 245, 224, 0.50)', 1.2);
  if (f.prodes) drawRings(pass.prodesRings, 'rgba(214, 152, 62, 0.24)', 'rgba(240, 184, 87, 0.44)', 0.8);
  if (f.deter) drawRings(pass.deterRings, 'rgba(212, 76, 206, 0.30)', 'rgba(240, 130, 236, 0.56)', 0.9);
  if (f.queim) drawRings(pass.queimRings, 'rgba(232, 108, 44, 0.30)', 'rgba(245, 146, 68, 0.54)', 0.9);
  if (f.inpe) drawRings(pass.inpeRings, 'rgba(236, 66, 44, 0.36)', 'rgba(255, 166, 84, 0.62)', 1.05);

  if (f.calor && Array.isArray(pass.hotspots)) {
    const rad = field.isStateMacro ? (nr >= 1024 ? 1.55 : 1.05) : (nr >= 512 ? 2.6 : 1.8);
    ctx.fillStyle = 'rgba(255, 168, 56, 0.68)';
    ctx.strokeStyle = 'rgba(196, 44, 24, 0.48)';
    ctx.lineWidth = field.isStateMacro ? 0.55 : 0.8;
    for (let i = 0; i < pass.hotspots.length; i++) {
      const h = pass.hotspots[i];
      const px = toPx(h.x), py = toPx(h.z);
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  out.set(ctx.getImageData(0, 0, nr, nr).data);
  return out;
}

/**
 * Loads an on-demand 4x4 km detailed tactical sector at ANY (lat, lon) in Roraima.
 */
export async function loadRoraimaSectorAt({ lat, lon, name = '', ladoM = 4000 } = {}) {
  const assets = await loadStateAssets();
  const pt = clampToRoraima(lat, lon);
  const lat0 = pt.lat;
  const lon0 = pt.lon;
  const L = ladoM;
  const half = L * 0.5;
  const nr = 201;
  const nc = 400;
  const pr = L / (nr - 1);
  const pc = L / nc;
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * DEG);
  const dLon = half / kx;
  const dLat = half / M_PER_DEG_LAT;
  const wLon = lon0 - dLon;
  const eLon = lon0 + dLon;
  const sLat = lat0 - dLat;
  const nLat = lat0 + dLat;

  const munName = findMunicipalityAt(lat0, lon0, assets.muns);

  // Check if a bundled 2m CBERS-4A patch covers this point (Boa Vista or Tepequém)
  let cbersId = null;
  if (Math.hypot((lat0 - 2.8235) * M_PER_DEG_LAT, (lon0 - -60.6758) * kx) < 1200) cbersId = 'boa_vista';
  else if (Math.hypot((lat0 - 3.7710) * M_PER_DEG_LAT, (lon0 - -61.7160) * kx) < 1200) cbersId = 'tepequem';

  const [terrariumElev, satPack, cbersMeta, cbersImg, passivesData] = await Promise.all([
    fetchTerrariumDemGrid(wLon, sLat, eLon, nLat, nr).catch(() => null),
    fetchSatelliteCanvas(wLon, sLat, eLon, nLat, assets),
    cbersId ? fetch(`../cbers2m/saida/${cbersId}/cbers_2m.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
    cbersId ? loadImageWithTimeout(`../cbers2m/saida/${cbersId}/cbers_2m.png`, 6000) : Promise.resolve(null),
    loadStatePassives().catch(() => null)
  ]);
  const passives = passivesData ? extractPassivesForSector(passivesData, lat0, lon0, L) : null;

  const elevFloat = new Float32Array(nr * nr);
  let minE = Infinity;
  let maxE = -Infinity;
  const demSource = terrariumElev ? 'AWS Terrarium 30m DEM' : 'DEM Estadual Roraima';
  for (let j = 0; j < nr; j++) {
    const wz = j * pr - half;
    const yLat = lat0 - wz / M_PER_DEG_LAT;
    for (let i = 0; i < nr; i++) {
      const wx = i * pr - half;
      const xLon = lon0 + wx / kx;
      let e = terrariumElev ? terrariumElev[j * nr + i] : sampleStateElevationAt(assets, yLat, xLon);
      if (!terrariumElev) {
        // Subtle deterministic micro-undulation so fallback macro DEM doesn't look steppy at 20 m
        const wave = Math.sin(wx * 0.0045 + xLon * 70) * Math.cos(wz * 0.0045 - yLat * 70) * 1.4;
        e = Math.max(0, e + wave);
      }
      elevFloat[j * nr + i] = e;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
  }

  const baseM = Math.floor(minE);
  const unitM = (maxE - baseM) > 2900 ? 0.2 : 0.1;
  const relevo = new Int16Array(nr * nr);
  const chao = new Int16Array(nr * nr);
  for (let i = 0; i < nr * nr; i++) {
    const val = clamp(Math.round((elevFloat[i] - baseM) / unitM), -32000, 32000);
    relevo[i] = val;
    chao[i] = val;
  }

  const vecs = clipRoraimaVectorsToSector(assets.riosJson, assets.estradasJson, lat0, lon0, L, { macroMode: false });

  // Sample satellite canvas pixels + local coverage rasters into 400x400 classification + CHM
  const satCtx = satPack.canvas.getContext('2d', { willReadFrequently: true });
  const satW = satPack.canvas.width;
  const satH = satPack.canvas.height;
  const satPix = satCtx.getImageData(0, 0, satW, satH).data;

  const classes = new Uint8Array(nc * nc);
  const classesV2 = new Uint8Array(nc * nc);
  const dossel10 = new Uint8Array(nc * nc);

  for (let j = 0; j < nc; j++) {
    const wz = j * pc - half;
    const yLat = lat0 - wz / M_PER_DEG_LAT;
    const sy = clamp(Math.floor((j / nc) * satH), 0, satH - 1);
    const ei = clamp(Math.round((j / (nc - 1)) * (nr - 1)), 0, nr - 1);
    for (let i = 0; i < nc; i++) {
      const wx = i * pc - half;
      const xLon = lon0 + wx / kx;
      const sx = clamp(Math.floor((i / nc) * satW), 0, satW - 1);
      const ej = clamp(Math.round((i / (nc - 1)) * (nr - 1)), 0, nr - 1);
      const sk = (sy * satW + sx) * 4;
      const [lcR, lcG, lcB] = sampleRawRgbAt(assets.lcRaw, assets.bbox, yLat, xLon);
      const [vgR, vgG, vgB] = sampleRawRgbAt(assets.vegRaw, assets.bbox, yLat, xLon);
      const lcIdx = nearestPaletteIndex(lcR, lcG, lcB, STATE_LC_RGB);
      const vegIdx = nearestPaletteIndex(vgR, vgG, vgB, VEG_INPE_RGB);
      const elev = elevFloat[ei * nr + ej];
      const res = classifyRoraimaPixel(lcIdx, vegIdx, satPix[sk], satPix[sk + 1], satPix[sk + 2], 500, elev);
      const idx = j * nc + i;
      classes[idx] = res.cls;
      classesV2[idx] = res.clsV2;
      dossel10[idx] = Math.round(clamp(res.chmM / 0.25, 0, 255));
    }
  }

  const dossel = new Int16Array(nr * nr);
  for (let j = 0; j < nr; j++) {
    const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
    for (let i = 0; i < nr; i++) {
      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      dossel[j * nr + i] = Math.round((dossel10[cj * nc + ci] * 0.25) / 0.1);
    }
  }

  const area = {
    v: 2,
    id: `rr_${lat0.toFixed(4)}_${lon0.toFixed(4)}`,
    lat: lat0,
    lon: lon0,
    lado_m: L,
    relevo: { n: nr, passo_m: pr, base_m: baseM, unidade_m: unitM },
    chao: { n: nr, base_m: baseM, unidade_m: unitM },
    dossel: { n: nr, base_m: 0, unidade_m: 0.1 },
    dossel10: { n: nc, unidade_m: 0.25 },
    classes: { n: nc, passo_m: pc },
    rios: vecs.rios
  };

  const field = createBalizaField({
    area,
    relevo,
    chao,
    dossel,
    dossel10,
    classes,
    classesV2,
    infra: { estradas: vecs.estradas },
    corImg: satPack.canvas,
    cbersImg,
    cbersMeta,
    soloMeta: null
  });

  // Ensure streams found dynamically turn close riparian cells into vereda/water in classes
  for (let j = 0; j < nc; j++) {
    const wz = j * pc - half;
    for (let i = 0; i < nc; i++) {
      const wx = i * pc - half;
      const ds = field.streamDistance(wx, wz);
      const idx = j * nc + i;
      if (ds < 6) {
        field.classes[idx] = 3;
        if (field.classesV2) field.classesV2[idx] = 3;
        field.canopy10M[idx] = 0;
      } else if (ds < 28 && field.classes[idx] !== 3) {
        field.classes[idx] = 2;
        if (field.classesV2) field.classesV2[idx] = 2;
      }
    }
  }

  const placeTitle = name && name.trim() ? name.trim() : munName;
  const label = placeTitle.toLowerCase() === munName.toLowerCase()
    ? `${munName} (RR · 4×4 km)`
    : `${placeTitle} · ${munName} (RR · 4×4 km)`;

  field.isStateMacro = false;
  field.macroVertBoost = 1.0;
  field.isSynthetic = false;
  field.sectorId = `rr:${lat0.toFixed(4)},${lon0.toFixed(4)}`;
  field.sectorLabel = label;
  field.municipality = munName;
  field.passives = passives;
  field.relevoInt = relevo;
  field.chaoInt = chao;
  field.dosselInt = dossel;
  field.dataProvenance = `${demSource} + ${satPack.source}${cbersImg ? ' + CBERS-4A 2m' : ''}`;
  return field;
}

/**
 * Builds the exact `dados` dataset contract expected by `mundo_v2/jogo/motor_jogo.js`
 * for ANY coordinate `(lat, lon)` in Roraima — loading real topography, imagery,
 * rivers, vegetation/deforestation, burn scars and hotspots on demand.
 */
export async function loadRoraimaFpsDataset({ lat, lon, name = '', ladoM = 4000 } = {}) {
  const field = await loadRoraimaSectorAt({ lat, lon, name, ladoM });
  const area = {
    ...field.area,
    espelhos: [],
    cor: { n: field.nc },
    queimada: field.passives ? field.passives.queimadaRingsForFps : [],
    queimada_buracos: [],
    focos: field.passives ? field.passives.focosForFps : [],
    evento: field.passives && field.passives.summary ? {
      id: field.area.id,
      tipo: field.passives.summary.inpeCount ? 'Passivo INPE / Queimada' : 'Investigação Regional',
      mun: field.municipality,
      ha: field.passives.summary.totalQueimadaHa,
      d0: field.passives.summary.latestDate || ''
    } : null,
    passivos_resumo: field.passives ? field.passives.summary : null
  };

  // Reflect real DETER / PRODES clearings in ground classes & canopy grid so cleared passives appear open on terrain
  const nc = field.nc;
  const pc = field.pc;
  const half = field.half;
  const classes = new Uint8Array(field.classes);
  const classesV2 = field.classesV2 ? new Uint8Array(field.classesV2) : null;
  const dossel = new Int16Array(field.dosselInt);

  const clearPolys = field.passives ? [...(field.passives.deterRings || []), ...(field.passives.inpeRings || [])] : [];
  if (clearPolys.length && typeof document !== 'undefined') {
    const cvClr = document.createElement('canvas');
    cvClr.width = nc;
    cvClr.height = nc;
    const cx = cvClr.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, nc, nc);
    cx.fillStyle = '#fff';
    cx.beginPath();
    clearPolys.forEach((p) => {
      if (!p.pts || p.pts.length < 3) return;
      p.pts.forEach((pt, k) => {
        const u = ((pt[0] + half) / field.L) * nc;
        const v = ((pt[1] + half) / field.L) * nc;
        if (k === 0) cx.moveTo(u, v); else cx.lineTo(u, v);
      });
      cx.closePath();
    });
    cx.fill('evenodd');
    const clrPix = cx.getImageData(0, 0, nc, nc).data;
    for (let i = 0; i < nc * nc; i++) {
      if (clrPix[i * 4] > 128 && classes[i] === 0) {
        classes[i] = 1;
        if (classesV2) classesV2[i] = 6;
      }
    }
    const nr = field.nr;
    for (let j = 0; j < nr; j++) {
      const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
      for (let i = 0; i < nr; i++) {
        const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
        if (clrPix[(cj * nc + ci) * 4] > 128) {
          dossel[j * nr + i] = Math.min(dossel[j * nr + i], 12); // max 1.2 m low scrub inside burned/cleared zone
        }
      }
    }
  }

  // Build exact `{ n: 400, rgba }` satellite image contract required by `mascara.js:canvasCor`
  const corN = nc;
  const corCv = document.createElement('canvas');
  corCv.width = corN;
  corCv.height = corN;
  const corCtx = corCv.getContext('2d', { willReadFrequently: true });
  if (field.corImg) {
    corCtx.drawImage(field.corImg, 0, 0, corN, corN);
  } else {
    corCtx.fillStyle = '#254229';
    corCtx.fillRect(0, 0, corN, corN);
  }
  if (field.cbersImg) {
    const sz = (1600 / field.L) * corN;
    const off = (corN - sz) * 0.5;
    corCtx.drawImage(field.cbersImg, off, off, sz, sz);
  }
  const corRgba = corCtx.getImageData(0, 0, corN, corN).data;

  const placeTitle = name && name.trim() ? name.trim() : field.municipality;
  return {
    area,
    relevo: field.relevoInt,
    chao: field.chaoInt,
    dossel,
    classes,
    classesV2,
    cor: { n: corN, rgba: corRgba },
    ana: null,
    sintetico: false,
    aviso: '',
    passives: field.passives,
    provenance: field.dataProvenance,
    municipality: field.municipality,
    placeTitle
  };
}
