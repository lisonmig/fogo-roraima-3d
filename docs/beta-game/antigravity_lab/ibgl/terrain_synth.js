/* ibgl/terrain_synth.js — Multi-Sector Roraima Loader & Seeded Synthetic Unknown Terrain Generator
   Supports:
   - All 4 bundled real 4x4 km Roraima sectors (Baliza 1001120 Jungle, Caracarai 1013596 Mixed, Bonfim 996608 Savanna/Lavrado, Normandia 989572 Highland Savanna)
   - Deterministic seeded Synthetic Unknown Terrains (jungle_valley, savanna_lavrado, mixed_transition) for exploration & blind navigation drills
   Pure ES module (Node + browser compatible). */

import { createBalizaField, loadBalizaDataset } from './geo_baliza.js';

export const RORAIMA_SECTORS = Object.freeze([
  { id: '1001120', name: 'São João da Baliza (Jungle + CBERS 2m)', biome: 'Jungle', lat: 0.68987, lon: -59.877369, baseDir: 'copias_referencia' },
  { id: '1013596', name: 'Caracaraí (Riverine Jungle & Vereda)', biome: 'Mixed', lat: 1.91007, lon: -61.359077, baseDir: 'copias_referencia' },
  { id: '996608', name: 'Bonfim (Savanna / Lavrado + Veredas)', biome: 'Savanna', lat: 2.694524, lon: -60.181692, baseDir: 'copias_referencia' },
  { id: '989572', name: 'Normandia (Highland Savanna Ridge)', biome: 'Highland Savanna', lat: 4.138068, lon: -59.949811, baseDir: 'copias_referencia' },
  { id: '1013587', name: 'Cantá (Copernicus + WorldCover 4km)', biome: 'Dense Jungle / Transition', lat: 1.94673, lon: -60.37636, baseDir: 'areas_4km' },
  { id: '996639', name: 'Amajari (Copernicus + WorldCover 4km)', biome: 'Savanna & Vereda', lat: 3.54062, lon: -61.0748, baseDir: 'areas_4km' }
]);

export const SYNTHETIC_PRESETS = Object.freeze([
  { id: 'jungle_valley', label: 'Synthetic Jungle Valley' },
  { id: 'savanna_lavrado', label: 'Synthetic Savanna (Lavrado)' },
  { id: 'mixed_transition', label: 'Synthetic Mixed Riverine' }
]);

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

function fbm(x, y, octaves, seed) {
  let val = 0, amp = 0.5, norm = 0, freq = 1;
  for (let o = 0; o < octaves; o++) {
    val += valueNoise(x * freq, y * freq, seed + o * 131) * amp;
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return val / norm;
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

/**
 * Loads any of the 4 bundled real 4x4 km Roraima sectors.
 */
export async function loadRealSector(sectorId = '1001120') {
  if (sectorId === '1001120') {
    const f = await loadBalizaDataset();
    f.isSynthetic = false;
    f.sectorId = '1001120';
    f.sectorLabel = RORAIMA_SECTORS[0].name;
    return f;
  }

  const meta = RORAIMA_SECTORS.find((s) => s.id === sectorId) || RORAIMA_SECTORS[0];
  const baseDados = meta.baseDir === 'areas_4km'
    ? `../areas_4km/${meta.id}/`
    : `../copias_referencia/dados/${meta.id}/`;
  const baseCbers = `../cbers2m/saida/${meta.id}/`;
  const baseSolo = `../solo_ia/saida/${meta.id}/`;
  const area = await fetch(baseDados + 'area.json', { cache: 'no-cache' }).then((r) => r.json());
  const nr = area.relevo.n;
  const nc = area.classes.n;

  const loadCbers = meta.baseDir !== 'areas_4km' && meta.id !== '996608';
  const [relevo, chao, dossel, dossel10, classes, corImg, cbersMeta, cbersImg, soloMeta, classesV2] = await Promise.all([
    fetchBin(baseDados + area.relevo.arquivo, Int16Array, nr * nr),
    fetchBin(baseDados + area.chao.arquivo, Int16Array, nr * nr).catch(() => null),
    fetchBin(baseDados + area.dossel.arquivo, Int16Array, nr * nr).catch(() => null),
    area.dossel10 ? fetchBin(baseDados + area.dossel10.arquivo, Uint8Array, nc * nc).catch(() => null) : Promise.resolve(null),
    fetchBin(baseDados + area.classes.arquivo, Uint8Array, nc * nc),
    loadImage(baseDados + area.cor.arquivo),
    loadCbers ? fetch(baseCbers + 'cbers_2m.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
    loadCbers ? loadImage(baseCbers + 'cbers_2m.png') : Promise.resolve(null),
    fetch(baseSolo + 'solo_v2.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetchBin(baseSolo + 'classes_v2.bin', Uint8Array, nc * nc).catch(() => null)
  ]);

  const field = createBalizaField({
    area,
    relevo,
    chao,
    dossel,
    dossel10,
    classes,
    classesV2,
    corImg,
    cbersImg,
    cbersMeta,
    soloMeta
  });
  field.isSynthetic = false;
  field.sectorId = meta.id;
  field.sectorLabel = meta.name;
  return field;
}

function buildSyntheticSatelliteCanvas(nc, classes, chao, dossel10, nr, baseM) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = nc;
  cv.height = nc;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(nc, nc);
  const d = img.data;

  for (let j = 0; j < nc; j++) {
    for (let i = 0; i < nc; i++) {
      const idx = j * nc + i;
      const cls = classes[idx];
      const chm = dossel10[idx] * 0.25;
      const n = valueNoise(i * 0.14, j * 0.14, 991) * 0.14;
      let r = 68, g = 82, b = 46;
      if (cls === 3) {
        r = 28; g = 58; b = 76;
      } else if (cls === 2) {
        const shade = clamp(chm / 20, 0, 1);
        r = 46 + shade * 14 + n * 35;
        g = 78 + shade * 24 + n * 48;
        b = 34 + shade * 10 + n * 24;
      } else if (cls === 0) {
        const shade = clamp(chm / 30, 0, 1);
        r = 28 + shade * 16 + n * 44;
        g = 58 + shade * 24 + n * 56;
        b = 22 + shade * 12 + n * 24;
      } else {
        // Savanna / Lavrado muted olive-ochre grass & lateritic soil
        const grass = clamp(0.4 + n * 2.5, 0, 1);
        r = 108 + grass * 26;
        g = 98 + grass * 22;
        b = 52 + grass * 16;
      }
      const o = idx * 4;
      d[o] = clamp(Math.round(r), 0, 255);
      d[o + 1] = clamp(Math.round(g), 0, 255);
      d[o + 2] = clamp(Math.round(b), 0, 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/**
 * Generates a deterministic seeded 4x4 km Synthetic Unknown Terrain sector compatible with IBGL-OPS.
 * @param {{preset?: 'jungle_valley'|'savanna_lavrado'|'mixed_transition', seed?: number}} opts
 */
export function generateSyntheticTerrain({ preset = 'jungle_valley', seed = 4219 } = {}) {
  const L = 4000;
  const half = 2000;
  const nr = 201;
  const nc = 400;
  const pr = L / (nr - 1);
  const pc = L / nc;
  const baseM = preset === 'savanna_lavrado' ? 115.0 : 88.0;
  const s = (Math.floor(seed) || 1) & 0x7fffffff;

  const ground = new Float32Array(nr * nr);
  const relevo = new Int16Array(nr * nr);
  const chao = new Int16Array(nr * nr);
  const dossel = new Int16Array(nr * nr);
  const classes = new Uint8Array(nc * nc);
  const dossel10 = new Uint8Array(nc * nc);

  // Build meandering synthetic river path running S->N with gentle bends
  const riverPts = [];
  const riverXAtZ = (wz) => Math.sin(wz * 0.0014 + (s % 19) * 0.3) * 460 + Math.cos(wz * 0.0029 + (s % 7)) * 180;
  for (let wz = -1960; wz <= 1960; wz += 140) {
    riverPts.push([Math.round(riverXAtZ(wz)), wz]);
  }

  // Unpaved patrol track running diagonally across corridor
  const trackPts = [];
  for (let t = -1900; t <= 1900; t += 240) {
    const tx = t * 0.72 + Math.sin(t * 0.002 + s * 0.1) * 260;
    trackPts.push([Math.round(tx), Math.round(-t * 0.68)]);
  }

  const relAmp = preset === 'savanna_lavrado' ? 38.0 : preset === 'mixed_transition' ? 46.0 : 58.0;
  for (let j = 0; j < nr; j++) {
    const wz = j * pr - half;
    const rx = riverXAtZ(wz);
    const riverBedY = 18.0 - (wz + half) * 0.0025; // Monotonic S->N valley slope so rivers flow downhill
    for (let i = 0; i < nr; i++) {
      const wx = i * pr - half;
      const nMain = fbm((wx + half) * 0.00058 + (s % 31) * 0.7, (wz + half) * 0.00058 + (s % 17) * 0.9, 4, s);
      const nRidge = 1.0 - Math.abs(fbm(wx * 0.0011, wz * 0.0011, 3, s + 97) * 2 - 1);
      const dRiv = Math.abs(wx - rx);
      const valley = smoothValley(dRiv, 280);
      const hill = nMain * relAmp * 0.65 + nRidge * relAmp * 0.38;
      const h = Math.max(1.5, riverBedY + valley * (hill + 6.0));
      ground[j * nr + i] = h;
      chao[j * nr + i] = Math.round(h * 10);
    }
  }

  // 400x400 classes & 10m CHM
  for (let j = 0; j < nc; j++) {
    const wz = j * pc - half;
    const rx = riverXAtZ(wz);
    for (let i = 0; i < nc; i++) {
      const wx = i * pc - half;
      const idx = j * nc + i;
      const dRiv = Math.abs(wx - rx);
      const bioNoise = fbm(wx * 0.00095 + (s % 23) * 0.4, wz * 0.00095 + (s % 13) * 0.6, 3, s + 409);

      let cls = 0;
      let chmM = 0;

      if (dRiv < 14) {
        cls = 3; // water
        chmM = 0;
      } else if (dRiv < 72) {
        cls = 2; // vereda / gallery palm swamp
        chmM = clamp(6.5 + bioNoise * 10.5, 4.0, 18.0);
      } else if (preset === 'jungle_valley') {
        const isClearing = bioNoise < 0.24;
        cls = isClearing ? 1 : 0;
        chmM = isClearing ? clamp(bioNoise * 8, 0, 2.5) : clamp(12.0 + bioNoise * 19.0, 8.0, 31.0);
      } else if (preset === 'savanna_lavrado') {
        const hasIsland = bioNoise > 0.72 || dRiv < 140;
        cls = hasIsland ? 0 : 1;
        chmM = hasIsland ? clamp(6.0 + (bioNoise - 0.5) * 26.0, 4.5, 19.0) : clamp(Math.max(0, bioNoise - 0.48) * 16.0, 0, 4.8);
      } else {
        // mixed_transition
        const jungleZone = (wx < rx + (bioNoise - 0.5) * 900);
        cls = jungleZone ? 0 : 1;
        chmM = jungleZone ? clamp(10.0 + bioNoise * 17.5, 7.0, 28.0) : clamp(Math.max(0, bioNoise - 0.45) * 15.0, 0, 5.2);
      }

      classes[idx] = cls;
      dossel10[idx] = clamp(Math.round(chmM / 0.25), 0, 255);
    }
  }

  for (let j = 0; j < nr; j++) {
    const cj = clamp(Math.floor((j / (nr - 1)) * (nc - 1)), 0, nc - 1);
    for (let i = 0; i < nr; i++) {
      const ci = clamp(Math.floor((i / (nr - 1)) * (nc - 1)), 0, nc - 1);
      const chmM = dossel10[cj * nc + ci] * 0.25;
      dossel[j * nr + i] = Math.round(chmM * 10);
      relevo[j * nr + i] = Math.round((ground[j * nr + i] + chmM * 0.22) * 10);
    }
  }

  const area = {
    v: 1,
    id: `SYN-${preset.toUpperCase()}-${s}`,
    lat: 2.15 + ((s % 100) - 50) * 0.008,
    lon: -60.55 + (((s >> 4) % 100) - 50) * 0.008,
    lado_m: L,
    relevo: { arquivo: 'synth_relevo.bin', n: nr, passo_m: pr, base_m: baseM, unidade_m: 0.1 },
    chao: { arquivo: 'synth_chao.bin', n: nr, passo_m: pr, base_m: baseM, unidade_m: 0.1 },
    dossel: { arquivo: 'synth_dossel.bin', n: nr, base_m: 0, unidade_m: 0.1 },
    dossel10: { arquivo: 'synth_dossel10.bin', n: nc, passo_m: pc, unidade_m: 0.25 },
    classes: { arquivo: 'synth_classes.bin', n: nc, passo_m: pc },
    cor: { arquivo: 'synth_cor.png', n: nc },
    rios: [{ pts: riverPts, largura_m: 12.0, nome: 'Synthetic River', fonte: 'synthetic', medido: false }]
  };

  const infra = {
    estradas: [{ tipo: 'track', largura_m: 5.5, pts: trackPts }]
  };

  const corImg = buildSyntheticSatelliteCanvas(nc, classes, chao, dossel10, nr, baseM);
  const field = createBalizaField({ area, relevo, chao, dossel, dossel10, classes, infra, corImg });
  field.isSynthetic = true;
  field.syntheticPreset = preset;
  field.syntheticSeed = s;
  field.sectorId = area.id;
  field.sectorLabel = `Synthetic (${preset} #${s})`;
  return field;
}

function smoothValley(d, w) {
  const x = clamp(d / w, 0, 1);
  return x * x * (3 - 2 * x);
}
