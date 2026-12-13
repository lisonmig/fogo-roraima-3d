/* ibgl/biome_trees.js — Multi-Species Roraima Botanical Forest & Savanna Engine
   Adapts botanical architecture from Antigravity Lab / Fogo em Roraima (arvore.js, copa3d.js, touceiras.js,
   capim_campo.js, plantas_mata.js) with zero external asset downloads:
   - 7 curved quadratic-Bézier branching tree species (Ingá, Castanheira w/ sapopema, Embaúba, Faveira, Louro, Apuí w/ braided aerial roots, Caimbé savanna tree)
   - 3 curved 3D palm species (Açaí cluster, Inajá, Buriti wetland fan-palm w/ dry skirt)
   - 4 3D botanical crown tuft geometry archetypes for FS SDF foliage (pinada, palmada, pinnate palm, buriti fan dome)
   - 3 real 3D understory plant meshes (Amazonian fern, dwarf forest palm, broad-leaved tropical herb)
   - 4x4m instanced Savanna / Vereda curved bunchgrass & Trachypogon seed-stalk tiles
   Pure ES module (Node + WebGL2 compatible). */

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function hash2D(ix, iz, salt = 0) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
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

function addScaled3(a, b, k) {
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

function rotateAxis(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  const x = cross3(axis, v);
  return [
    v[0] * c + x[0] * s + axis[0] * d * (1 - c),
    v[1] * c + x[1] * s + axis[1] * d * (1 - c),
    v[2] * c + x[2] * s + axis[2] * d * (1 - c)
  ];
}

function perpDir(d, rng) {
  const r = norm3(cross3(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return rotateAxis(r, d, rng() * Math.PI * 2);
}

/* Tree bark/element codes */
export const BARK_SMOOTH = 0;
export const BARK_ROUGH = 1;
export const BARK_POD = 2;
export const BARK_ROOT = 3;
export const BARK_PALM_ACAI = 10;
export const BARK_PALM_BURITI = 11;
export const BARK_PALM_INAJA = 12;

/* Species table matching copa3d SDF indices */
export const TREE_SPECIES = Object.freeze({
  0: { name: 'Ingá', forq: 0.24, torto: 0.42, nP: [3, 4], ang: 56, sobe: 0.22, sinu: 0.48, niveis: 2, filhos: [2, 3], encurta: 0.65, afina: 0.62, lenP: 0.27, tufo: [1.35, 1.85], pontas: 3, achata: 0.35, casca: BARK_SMOOTH, arch: 0 },
  1: { name: 'Castanheira', forq: 0.60, torto: 0.04, nP: [4, 6], ang: 58, sobe: 0.14, sinu: 0.28, niveis: 2, filhos: [2, 3], encurta: 0.68, afina: 0.62, lenP: 0.22, tufo: [2.1, 2.9], pontas: 3, achata: 0.85, sapopema: 0.72, casca: BARK_ROUGH, encher: 1, arch: 0 },
  2: { name: 'Embaúba', forq: 0.56, torto: 0.07, nP: [3, 4], ang: 46, sobe: 0.92, sinu: 0.10, niveis: 1, filhos: [2, 3], encurta: 0.56, afina: 0.65, lenP: 0.20, tufo: [1.5, 1.95], pontas: 1, achata: 0.0, casca: BARK_SMOOTH, soPonta: true, arch: 1 },
  3: { name: 'Faveira', forq: 0.58, torto: 0.06, nP: [4, 5], ang: 66, sobe: 0.12, sinu: 0.22, niveis: 2, filhos: [2, 3], encurta: 0.62, afina: 0.60, lenP: 0.23, tufo: [1.55, 2.1], pontas: 3, achata: 0.80, sapopema: 0.50, casca: BARK_SMOOTH, arch: 0 },
  6: { name: 'Louro', forq: 0.46, torto: 0.08, nP: [4, 5], ang: 42, sobe: 0.30, sinu: 0.22, niveis: 2, filhos: [2, 3], encurta: 0.64, afina: 0.60, lenP: 0.22, tufo: [1.4, 1.9], pontas: 3, achata: 0.22, sapopema: 0.35, casca: BARK_ROUGH, arch: 0 },
  7: { name: 'Apuí', forq: 0.40, torto: 0.06, nP: [4, 5], ang: 62, sobe: 0.20, sinu: 0.30, niveis: 2, filhos: [2, 3], encurta: 0.64, afina: 0.60, lenP: 0.25, tufo: [1.55, 2.1], pontas: 3, achata: 0.45, casca: BARK_SMOOTH, raizes: 10, aereas: 6, hospede: 0.65, sapopema: 0.30, arch: 0 },
  10: { name: 'Caimbé', forq: 0.24, torto: 0.58, nP: [3, 4], ang: 64, sobe: 0.14, sinu: 0.62, niveis: 2, filhos: [2, 3], encurta: 0.68, afina: 0.64, lenP: 0.32, tufo: [1.2, 1.7], pontas: 3, achata: 0.78, casca: BARK_ROUGH, arch: 0 }
});

/**
 * Generates curved quadratic-Bézier skeleton segments + branch-tip foliage tufts for a tree species.
 */
export function generateTreeSkeleton(speciesId, heightM, dapM, x, y0, z, seed, tint = 0.5, lightweight = false) {
  const f = TREE_SPECIES[speciesId] || TREE_SPECIES[6];
  const rng = createRng(seed);
  const segs = [];
  const tufts = [];

  function pushSeg(p0, p1, p2, r0, r1, casca, extraD = 0) {
    segs.push([
      p0[0], p0[1], p0[2], r0,
      p1[0], p1[1], p1[2], r1,
      p2[0], p2[1], p2[2], casca + Math.min(0.95, tint),
      y0, extraD, heightM, 0
    ]);
  }

  const hF = heightM * f.forq;
  const rT = dapM * 0.5 * (f.hospede || 1.0);
  const az = rng() * Math.PI * 2;
  const lado = [Math.cos(az), 0, Math.sin(az)];

  const base = [x, y0 - 0.15, z];
  const topo = [x + lado[0] * f.torto * hF * 0.55, y0 + hF, z + lado[2] * f.torto * hF * 0.55];
  const meio = addScaled3(
    [x, y0 + hF * 0.5, z],
    [Math.cos(az + 2.0), 0, Math.sin(az + 2.0)],
    f.torto * hF * 0.42
  );

  if (lightweight) {
    const crownTop = [x + lado[0] * f.torto * hF * 0.6, y0 + heightM * 0.72, z + lado[2] * f.torto * hF * 0.6];
    pushSeg(base, meio, crownTop, rT, rT * 0.45, f.casca, 0);
    const crownCount = speciesId === 2 ? 2 : 3;
    const rad = clamp(heightM * 0.24, 2.2, 5.8);
    for (let k = 0; k < crownCount; k++) {
      const a = (k / crownCount) * Math.PI * 2 + rng() * 0.6;
      const off = k === 0 ? 0 : rad * 0.55;
      tufts.push({
        x: crownTop[0] + Math.cos(a) * off,
        y: y0 + heightM * (0.82 + rng() * 0.12),
        z: crownTop[2] + Math.sin(a) * off,
        r: rad * (0.85 + rng() * 0.25),
        yaw: rng() * Math.PI * 2,
        light: 0.90 + rng() * 0.18,
        yGround: y0,
        species: speciesId,
        arch: f.arch || 0
      });
    }
    return { segs, tufts };
  }

  pushSeg(base, meio, topo, rT, rT * 0.74, f.casca, f.sapopema || 0);
  const dirT = norm3([topo[0] - meio[0], topo[1] - meio[1], topo[2] - meio[2]]);

  // Apuí strangler fig braided host-wrapping roots
  if (f.raizes) {
    const rr0 = dapM * 0.5 + 0.04;
    for (let k = 0; k < f.raizes; k++) {
      const a0 = (k / f.raizes) * Math.PI * 2 + rng() * 0.35;
      const giro = (k % 2 ? -1 : 1) * (0.9 + rng() * 1.1);
      const p0 = [x + Math.cos(a0) * rr0 * 1.45, y0 - 0.12, z + Math.sin(a0) * rr0 * 1.45];
      const pm = [
        x + Math.cos(a0 + giro * 0.5) * rr0 * 1.05 + lado[0] * f.torto * hF * 0.28,
        y0 + hF * 0.5,
        z + Math.sin(a0 + giro * 0.5) * rr0 * 1.05 + lado[2] * f.torto * hF * 0.28
      ];
      const p2 = [topo[0] + Math.cos(a0 + giro) * rr0 * 0.78, topo[1] + 0.25, topo[2] + Math.sin(a0 + giro) * rr0 * 0.78];
      pushSeg(p0, pm, p2, 0.09 + rng() * 0.06, 0.055, BARK_ROOT, 0);
    }
  }

  function addAerialRoots(p0, p1, p2) {
    const nA = Math.max(1, Math.round((f.aereas || 0) / 4));
    for (let i = 0; i < nA; i++) {
      const q = bez3(p0, p1, p2, 0.35 + rng() * 0.5);
      const j = (rng() - 0.5) * 0.55, k = (rng() - 0.5) * 0.55;
      const chaoPt = [q[0] + j, y0 - 0.12, q[2] + k];
      pushSeg(q, [q[0] + j * 0.3, (q[1] + chaoPt[1]) * 0.5, q[2] + k * 0.3], chaoPt, 0.022, 0.04, BARK_ROOT, 0);
    }
  }

  function addLeafTufts(p0, p1, p2, isMid = false) {
    const ts = f.soPonta ? [1.0] : isMid ? [0.55] : [0.62, 1.0].slice(f.pontas <= 1 ? 1 : 0);
    const fora = norm3([p2[0] - x, 0, p2[2] - z]);
    for (const t of ts) {
      const q = bez3(p0, p1, p2, t);
      const rr = (f.tufo[0] + (f.tufo[1] - f.tufo[0]) * rng()) * (isMid ? 0.88 : 1.0) * clamp(heightM / 18, 0.62, 1.28);
      tufts.push({
        x: q[0] + fora[0] * rr * 0.28,
        y: q[1] + rr * (f.soPonta ? 0.30 : 0.16),
        z: q[2] + fora[2] * rr * 0.28,
        r: rr,
        yaw: rng() * Math.PI * 2,
        light: 0.72 + rng() * 0.38,
        yGround: y0,
        species: speciesId,
        arch: f.arch
      });
    }
  }

  function branch(p0, dir, len, rad, level) {
    const lat = perpDir(dir, rng);
    const p2 = addScaled3(p0, dir, len);
    const p1 = addScaled3(
      addScaled3(addScaled3(p0, dir, len * 0.5), lat, len * f.sinu * (rng() - 0.32)),
      [0, 1, 0],
      len * f.sobe * 0.28
    );
    const r1 = rad * (level >= f.niveis ? 0.35 : 0.72);
    pushSeg(p0, p1, p2, rad, r1, f.casca, 0);

    if (level >= f.niveis) {
      addLeafTufts(p0, p1, p2, false);
      return;
    }
    if (f.aereas && level === 0) addAerialRoots(p0, p1, p2);
    if (!f.soPonta && level >= (f.encher ?? f.niveis - 1)) addLeafTufts(p0, p1, p2, true);

    const n = f.filhos[0] + Math.floor(rng() * (f.filhos[1] - f.filhos[0] + 1));
    for (let i = 0; i < n; i++) {
      const t = 0.55 + 0.45 * (n === 1 ? 1 : i / (n - 1)) * (0.82 + 0.18 * rng());
      const q = bez3(p0, p1, p2, t);
      let d = rotateAxis(dir, perpDir(dir, rng), ((24 + rng() * 24) * Math.PI) / 180);
      d = norm3([d[0], d[1] * (1 - f.achata * 0.6) + f.sobe * 0.25, d[2]]);
      branch(q, d, len * f.encurta * (0.82 + 0.36 * rng()), Math.min(r1 * 1.05, rad * f.afina), level + 1);
    }
  }

  const nP = f.nP[0] + Math.floor(rng() * (f.nP[1] - f.nP[0] + 1));
  const lenP = heightM * f.lenP;
  for (let i = 0; i < nP; i++) {
    const aa = (i / nP) * Math.PI * 2 + rng() * 0.55;
    const ab = ((f.ang + (rng() - 0.5) * 16) * Math.PI) / 180;
    const d0 = norm3([
      Math.sin(ab) * Math.cos(aa) + dirT[0] * 0.28,
      Math.cos(ab),
      Math.sin(ab) * Math.sin(aa) + dirT[2] * 0.28
    ]);
    const desce = rng() * hF * 0.12;
    branch(addScaled3(topo, dirT, -desce), d0, lenP * (0.85 + 0.3 * rng()), rT * 0.60, 0);
  }

  return { segs, tufts };
}

/**
 * Generates curved 3D palm stems & canopy bouquets (Açaí, Buriti, Inajá).
 */
export function generatePalm(speciesId, x, y0, z, heightM, stemR, leanDir, leanK, seed, clusterCount = 1) {
  const segs = [];
  const tufts = [];
  const rng = createRng(seed);
  const barkType = speciesId === 9 ? BARK_PALM_BURITI : speciesId === 8 ? BARK_PALM_INAJA : BARK_PALM_ACAI;
  const arch = speciesId === 9 ? 3 : 2;
  const skirtLen = speciesId === 9 && heightM > 11 && rng() < 0.55 ? 1.5 + rng() * 1.4 : 0.0;

  for (let c = 0; c < clusterCount; c++) {
    const ang = c === 0 ? leanDir : rng() * Math.PI * 2;
    const ox = c === 0 ? x : x + Math.cos(ang) * (0.45 + rng() * 0.7);
    const oz = c === 0 ? z : z + Math.sin(ang) * (0.45 + rng() * 0.7);
    const h = c === 0 ? heightM : heightM * (0.72 + rng() * 0.35);
    const k = c === 0 ? leanK : leanK + 0.03 + rng() * 0.06;
    const r0 = stemR * (c === 0 ? 1.0 : 0.85);

    const p0 = [ox, y0 - 0.12, oz];
    const p1 = [ox, y0 - 0.12 + h * 0.5, oz];
    const p2 = [ox + Math.cos(ang) * k * h, y0 - 0.12 + h, oz + Math.sin(ang) * k * h];

    segs.push([
      p0[0], p0[1], p0[2], r0,
      p1[0], p1[1], p1[2], r0 * 0.85,
      p2[0], p2[1], p2[2], barkType + 0.5,
      y0, skirtLen, h, ang
    ]);

    tufts.push({
      x: p2[0],
      y: p2[1] - 0.15,
      z: p2[2],
      r: speciesId === 9 ? 2.5 : speciesId === 8 ? 2.4 : 2.1,
      yaw: rng() * Math.PI * 2,
      light: 0.92 + rng() * 0.20,
      yGround: y0,
      species: speciesId,
      arch
    });
  }

  return { segs, tufts };
}

/**
 * Unit parametric Bezier tube: aP = (cos(a), sin(a), t).
 */
export function buildBezierTubeMesh(rings = 9, sides = 8) {
  const pos = [];
  const idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(Math.cos(a), Math.sin(a), t);
    }
  }
  const stride = sides + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      const q = j * stride + i;
      idx.push(q, q + stride, q + 1, q + 1, q + stride, q + stride + 1);
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

/**
 * Builds 4 distinct 3D bough-bouquet meshes (`copa3d` geraTufo algorithm) for SDF leaf cutout in FS:
 *   0 = broadleaf (Ingá, Castanheira, Faveira, Louro, Apuí, Caimbé)
 *   1 = palmate (Embaúba candelabra crown)
 *   2 = palmPinnate (Açaí / Inajá arching pinnate fronds)
 *   3 = buritiFan (Buriti costapalmada round fan dome + drooping dry fronds)
 */
export function buildCrownTuftMeshes() {
  const configs = [
    { id: 'broadleaf', K: 8, L: [0.62, 0.90], W: 0.55, cai: 0.22, sobe: 0.36, linhas: 3, leque: false },
    { id: 'palmate', K: 6, L: [0.80, 1.08], W: 0.52, cai: 0.08, sobe: 0.12, linhas: 3, leque: false },
    { id: 'palmPinnate', K: 11, L: [1.45, 1.88], W: 0.36, cai: 0.92, sobe: 1.35, dobra: 0.85, linhas: 5, leque: true },
    { id: 'buritiFan', K: 20, L: [1.18, 1.48], W: 0.90, cai: 0.28, sobe: 1.05, sobeVar: [-0.55, 2.3], dobra: 0.62, secas: 0.12, linhas: 5, leque: true, palmaLeque: true }
  ];

  const UP = [0, 1, 0];
  return configs.map((cfg, mIdx) => {
    const rng = createRng(20261204 + mIdx * 977);
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];

    for (let s = 0; s < cfg.K; s++) {
      const ang = (cfg.leque ? s / cfg.K : 0) * Math.PI * 2 + rng() * (cfg.leque ? 0.5 : Math.PI * 2);
      const el = Math.asin(Math.min(1, rng() * 1.45 - 0.48));
      const r = cfg.leque ? 0.08 * rng() : 0.42 + 0.55 * Math.sqrt(rng());
      const c = [Math.cos(ang) * Math.cos(el) * r, Math.sin(el) * 0.52 * r, Math.sin(ang) * Math.cos(el) * r];

      let sv = cfg.sobeVar ? cfg.sobeVar[0] + (cfg.sobeVar[1] - cfg.sobeVar[0]) * rng() : 0.5 + rng();
      const sdF = cfg.secas ? rng() : -1;
      if (cfg.secas && sdF < cfg.secas) sv = -3.1;

      const a = norm3([Math.cos(ang) + (rng() - 0.5) * 0.48, cfg.sobe * sv, Math.sin(ang) + (rng() - 0.5) * 0.48]);
      const sd = sdF >= 0 ? sdF : rng();
      const L = cfg.L[0] + (cfg.L[1] - cfg.L[0]) * rng();
      const W = L * cfg.W;

      const b = norm3(cross3(a, UP));
      let n = norm3(cross3(b, a));
      if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
      const base = cfg.leque ? c : [c[0] - a[0] * L * 0.38, c[1] - a[1] * L * 0.38, c[2] - a[2] * L * 0.38];
      const v0 = pos.length / 3;
      const NL = cfg.linhas;

      for (let ti = 0; ti < NL; ti++) {
        for (let ui = 0; ui < 3; ui++) {
          const t = ti / (NL - 1);
          const uu = ui - 1;
          const au = Math.abs(uu);
          const cai = L * cfg.cai * t * t;
          const dobra = W * (cfg.dobra || 0.26) * au;
          const larg = cfg.palmaLeque ? (t < 0.2 ? 0.05 : t < 0.3 ? 0.12 : t < 0.55 ? 0.75 : 1.0) : 1.0;
          const bordaCai = cfg.palmaLeque ? L * 0.2 * au * Math.max(0, t - 0.45) : 0;

          pos.push(
            base[0] + a[0] * L * t + b[0] * W * uu * larg - n[0] * dobra,
            base[1] + a[1] * L * t + b[1] * W * uu * larg - n[1] * dobra - (cai + bordaCai),
            base[2] + a[2] * L * t + b[2] * W * uu * larg - n[2] * dobra
          );
          const nn = norm3([n[0] + b[0] * uu * 0.35, n[1] + b[1] * uu * 0.35, n[2] + b[2] * uu * 0.35]);
          nor.push(nn[0], nn[1], nn[2]);
          uv.push(uu, t, 0, sd);
        }
      }
      for (let ti = 0; ti < NL - 1; ti++) {
        for (let ui = 0; ui < 2; ui++) {
          const q = v0 + ti * 3 + ui;
          idx.push(q, q + 1, q + 4, q, q + 4, q + 3);
        }
      }
    }

    return {
      id: cfg.id,
      pos: new Float32Array(pos),
      nor: new Float32Array(nor),
      uv: new Float32Array(uv),
      idx: new Uint16Array(idx)
    };
  });
}

/**
 * Builds 3 real 3D multi-stem + curved-leaf understory meshes (from `plantas_mata.js`: samambaia, dwarf palm, broadleaf herb).
 */
export function buildUnderstoryPlantMeshes() {
  function compilePlant(genFn) {
    const pl = genFn();
    const pos = [];
    const nor = [];
    const meta = []; // tone, swayW, isStem
    const idx = [];

    // Bake leaf ribbons (3x2 arched leaf polygons)
    for (const f of pl.folhas) {
      const start = pos.length / 3;
      const lado = norm3(cross3(f.d, f.n));
      const d = f.d;
      const pts = [
        [0, 0, 0, 0],
        [0.45, -1, 0.38, f.q * 0.25],
        [0.45, 0, 0.42, 0],
        [0.45, 1, 0.38, f.q * 0.25],
        [1.0, 0, 0.85, f.q]
      ];
      for (const [lenF, widF, sw, drop] of pts) {
        const vx = f.p[0] + d[0] * (f.c * lenF) + lado[0] * (f.l * 0.5 * widF);
        const vy = f.p[1] + d[1] * (f.c * lenF) + lado[1] * (f.l * 0.5 * widF) - drop * f.c;
        const vz = f.p[2] + d[2] * (f.c * lenF) + lado[2] * (f.l * 0.5 * widF);
        pos.push(vx, vy, vz);
        nor.push(f.n[0], f.n[1], f.n[2]);
        meta.push(f.t, sw, 0.0);
      }
      idx.push(start + 0, start + 1, start + 2, start + 0, start + 2, start + 3, start + 1, start + 4, start + 2, start + 2, start + 4, start + 3);
    }

    // Bake 3-sided thin stems
    for (const cPts of pl.caules) {
      for (let i = 0; i < cPts.length - 1; i++) {
        const a = cPts[i], b = cPts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const l = Math.hypot(dx, dy, dz) || 1;
        const side = norm3(cross3([dx / l, dy / l, dz / l], [0, 1, 0.01]));
        const start = pos.length / 3;
        const r0 = a[3] || 0.012, r1 = b[3] || 0.008;
        pos.push(
          a[0] - side[0] * r0, a[1], a[2] - side[2] * r0,
          a[0] + side[0] * r0, a[1], a[2] + side[2] * r0,
          b[0] - side[0] * r1, b[1], b[2] - side[2] * r1,
          b[0] + side[0] * r1, b[1], b[2] + side[2] * r1
        );
        for (let k = 0; k < 4; k++) {
          nor.push(0, 1, 0);
          meta.push(0.1, clamp((k >= 2 ? b[1] : a[1]) * 0.6, 0, 1), 1.0);
        }
        idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
      }
    }

    return { pos: new Float32Array(pos), nor: new Float32Array(nor), meta: new Float32Array(meta), idx: new Uint16Array(idx) };
  }

  function makeFern(seed) {
    const rng = createRng(seed);
    const folhas = [], caules = [];
    for (let i = 0; i < 10; i++) {
      const a = i * 2.39996 + rng() * 0.28, L = 0.75 + rng() * 0.62;
      let v = norm3([Math.cos(a) * 0.78, 0.85 - (i / 10) * 0.38, Math.sin(a) * 0.78]);
      let p = [0, 0.03, 0];
      const pts = [p.concat(0.012)];
      for (let k = 1; k <= 6; k++) {
        v = norm3([v[0], v[1] - 0.17, v[2]]);
        p = addScaled3(p, v, L / 6);
        pts.push(p.concat(0.010 * (1 - k / 8)));
      }
      caules.push(pts);
      for (let j = 0; j < 8; j++) {
        const f = 0.20 + 0.78 * (j / 8);
        const fi = f * (pts.length - 1), ii = Math.min(pts.length - 2, Math.floor(fi)), kt = fi - ii;
        const ep = [pts[ii][0] + (pts[ii + 1][0] - pts[ii][0]) * kt, pts[ii][1] + (pts[ii + 1][1] - pts[ii][1]) * kt, pts[ii][2] + (pts[ii + 1][2] - pts[ii][2]) * kt];
        const ed = norm3([pts[ii + 1][0] - pts[ii][0], pts[ii + 1][1] - pts[ii][1], pts[ii + 1][2] - pts[ii][2]]);
        const side = norm3(cross3(ed, [0, 1, 0]));
        const cl = L * 0.25 * Math.sin(0.45 + f * 2.45);
        for (const s2 of [-1, 1]) {
          const ld = norm3([side[0] * s2 + ed[0] * 0.32, ed[1] * 0.26 + 0.08, side[2] * s2 + ed[2] * 0.32]);
          folhas.push({ p: ep, d: ld, n: norm3(cross3(side, ld)), c: cl, l: Math.min(0.06, cl * 0.36), q: 0.22, t: rng() * 0.65 });
        }
      }
    }
    return { folhas, caules };
  }

  function makeDwarfPalm(seed) {
    const rng = createRng(seed);
    const folhas = [], caules = [];
    const st = [[0, 0, 0, 0.025], [0.02, 0.55, 0.01, 0.020]];
    caules.push(st);
    const top = [0.02, 0.55, 0.01];
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + rng() * 0.45, sube = 1.45 - 1.2 * (i / 8), L = 1.25 + rng() * 0.45;
      let v = norm3([Math.cos(a), sube, Math.sin(a)]), p = top;
      const pts = [top.concat(0.012)];
      for (let k = 1; k <= 7; k++) {
        v = norm3([v[0], v[1] - 0.16, v[2]]);
        p = addScaled3(p, v, L / 7);
        pts.push(p.concat(0.011 * (1 - k / 8)));
      }
      caules.push(pts);
      for (let j = 0; j < 10; j++) {
        const f = 0.24 + 0.75 * (j / 10);
        const fi = f * (pts.length - 1), ii = Math.min(pts.length - 2, Math.floor(fi)), kt = fi - ii;
        const ep = [pts[ii][0] + (pts[ii + 1][0] - pts[ii][0]) * kt, pts[ii][1] + (pts[ii + 1][1] - pts[ii][1]) * kt, pts[ii][2] + (pts[ii + 1][2] - pts[ii][2]) * kt];
        const ed = norm3([pts[ii + 1][0] - pts[ii][0], pts[ii + 1][1] - pts[ii][1], pts[ii + 1][2] - pts[ii][2]]);
        const side = norm3(cross3(ed, [0, 1, 0]));
        const cl = L * 0.30 * Math.sin(0.5 + f * 2.3);
        for (const s2 of [-1, 1]) {
          const ld = norm3([side[0] * s2 + ed[0] * 0.52, ed[1] * 0.35 + 0.1, side[2] * s2 + ed[2] * 0.52]);
          folhas.push({ p: ep, d: ld, n: [0, 1, 0], c: cl, l: 0.048, q: 0.25, t: rng() * 0.5 });
        }
      }
    }
    return { folhas, caules };
  }

  function makeBroadleafHerb(seed) {
    const rng = createRng(seed);
    const folhas = [], caules = [];
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, L = 0.42 + rng() * 0.72;
      const base = [Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08];
      const top = [base[0] + Math.cos(a) * 0.26 * L, L * 0.88, base[2] + Math.sin(a) * 0.26 * L];
      caules.push([base.concat(0.011), top.concat(0.007)]);
      const ld = norm3([Math.cos(a) * 0.9, 0.65 - rng() * 0.45, Math.sin(a) * 0.9]);
      folhas.push({ p: top, d: ld, n: [0, 1, 0], c: 0.42 + rng() * 0.26, l: 0.16 + rng() * 0.08, q: 0.28, t: rng() * 0.75 });
    }
    return { folhas, caules };
  }

  return [
    compilePlant(() => makeFern(401)),
    compilePlant(() => makeDwarfPalm(409)),
    compilePlant(() => makeBroadleafHerb(419))
  ];
}

/**
 * Builds dense & sparse 4x4m Savanna / Lavrado grass clump tiles (`capim_campo.js` algorithm).
 */
export function buildGrassTileMeshes() {
  const LAD = 4.0;
  function buildTile(nBlades, segs, seed) {
    const rng = createRng(seed);
    const A = [], B = [], I = [];
    const nClumps = Math.max(4, Math.round(nBlades / 14));
    const clumps = [];
    for (let k = 0; k < nClumps; k++) clumps.push([rng() * LAD, rng() * LAD, 0.08 + rng() * 0.22]);

    for (let k = 0; k < nBlades; k++) {
      let x, z, ang;
      const scattered = k >= nBlades * 0.82;
      if (!scattered) {
        const tc = clumps[k % nClumps];
        const a = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * tc[2];
        x = tc[0] + Math.cos(a) * rr;
        z = tc[1] + Math.sin(a) * rr;
        ang = a + (rng() - 0.5) * 0.9;
      } else {
        x = rng() * LAD;
        z = rng() * LAD;
        ang = rng() * Math.PI * 2;
      }
      x = ((x % LAD) + LAD) % LAD;
      z = ((z % LAD) + LAD) % LAD;
      let s1 = rng();
      const s2 = rng(), s3 = rng();
      if (scattered) s1 = 0.5 + 0.5 * s1;
      const b0 = A.length / 4;
      const ts = segs === 2
        ? [[0, -1], [0, 1], [0.5, -1], [0.5, 1], [1, 0]]
        : [[0, -1], [0, 1], [1, 0]];
      for (const pt of ts) {
        A.push(x, z, s1, s2);
        B.push(pt[0], pt[1], s3, ang);
      }
      if (segs === 2) {
        I.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2, b0 + 2, b0 + 3, b0 + 4);
      } else {
        I.push(b0, b0 + 1, b0 + 2);
      }
    }
    return { a: new Float32Array(A), b: new Float32Array(B), idx: new Uint16Array(I) };
  }

  return {
    dense: buildTile(560, 2, 20261208),
    sparse: buildTile(180, 1, 20261209)
  };
}

/**
 * Multi-species botanical streamer driven strictly by measured `field` land-cover classes & 10m CHM.
 */
export function createBiomeTreeStreamer(field) {
  const TREE_CELL = 14;
  const TREE_RADIUS = 104;
  const MAX_BRANCH_SEGS = 4400;
  const MAX_TUFTS_PER_ARCH = 3400;

  const UNDER_CELL = 5;
  const UNDER_RADIUS = 44;
  const MAX_UNDER_PER_TYPE = 260;

  const GRASS_LAD = 4;
  const GRASS_DENSE_R = 14;
  const GRASS_SPARSE_R = 42;
  const MAX_GRASS_TILES = 360;

  const branchData = new Float32Array(MAX_BRANCH_SEGS * 16);
  const tuftBuffers = [0, 1, 2, 3].map(() => new Float32Array(MAX_TUFTS_PER_ARCH * 12));
  const underBuffers = [0, 1, 2].map(() => new Float32Array(MAX_UNDER_PER_TYPE * 8));
  const grassDenseData = new Float32Array(MAX_GRASS_TILES * 12);
  const grassSparseData = new Float32Array(MAX_GRASS_TILES * 12);

  let lastAnchorX = Infinity;
  let lastAnchorZ = Infinity;
  let treeCenters = [];
  let cached = {
    branchData: branchData.subarray(0, 0),
    branchCount: 0,
    tuftsByMesh: tuftBuffers.map((b) => b.subarray(0, 0)),
    tuftCounts: [0, 0, 0, 0],
    understoryByMesh: underBuffers.map((b) => b.subarray(0, 0)),
    understoryCounts: [0, 0, 0],
    grassDenseData: grassDenseData.subarray(0, 0),
    grassDenseCount: 0,
    grassSparseData: grassSparseData.subarray(0, 0),
    grassSparseCount: 0,
    trunkCount: 0,
    countsByBiome: { jungle: 0, savanna: 0, palm: 0, understory: 0 },
    dirty: false
  };

  function chooseForestSpecies(gx, gz, isEdge, chm) {
    if (isEdge && hash2D(gx, gz, 211) < 0.28) return 2; // Embaúba pioneer at clearing edge
    if (chm >= 22 && hash2D(gx, gz, 223) < 0.34) return 1; // Emergent Castanheira w/ buttress roots
    const pick = hash2D(gx, gz, 229);
    if (pick < 0.24) return 0; // Ingá
    if (pick < 0.46) return 3; // Faveira
    if (pick < 0.78) return 6; // Louro
    return 7; // Apuí strangler fig
  }

  function grassCornerDensity(x, z) {
    if (Math.abs(x) > (field.half || 2000) - 10 || Math.abs(z) > (field.half || 2000) - 10) return 0;
    const c = field.baseLandClass(x, z);
    if (c === 3 || field.roadDistance(x, z) < 5.0) return 0;
    if (c === 1) return 1.0;
    if (c === 2) return 0.78;
    const chm = field.canopyHeight(x, z);
    return chm < 4.5 ? 0.55 : 0.0;
  }

  function streamAround(camX, camZ, envState = {}, force = false) {
    if (!force && Math.hypot(camX - lastAnchorX, camZ - lastAnchorZ) < 12) {
      cached.dirty = false;
      return cached;
    }
    lastAnchorX = camX;
    lastAnchorZ = camZ;

    const halfSafe = (field.half || 2000) - 20;
    const vigor = envState.foliageVigor ?? 0.85;

    let branchCount = 0;
    const tuftCounts = [0, 0, 0, 0];
    let trunkCount = 0, jungle = 0, savanna = 0, palm = 0;
    const centers = [];

    // 1. Stream multi-species branching trees & curved palms (radius 78m)
    const gx0 = Math.floor((camX - TREE_RADIUS) / TREE_CELL);
    const gx1 = Math.ceil((camX + TREE_RADIUS) / TREE_CELL);
    const gz0 = Math.floor((camZ - TREE_RADIUS) / TREE_CELL);
    const gz1 = Math.ceil((camZ + TREE_RADIUS) / TREE_CELL);

    const candidates = [];
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const jx = (hash2D(gx, gz, 11) - 0.5) * TREE_CELL * 0.76;
        const jz = (hash2D(gx, gz, 23) - 0.5) * TREE_CELL * 0.76;
        const wx = gx * TREE_CELL + TREE_CELL * 0.5 + jx;
        const wz = gz * TREE_CELL + TREE_CELL * 0.5 + jz;
        if (Math.abs(wx) > halfSafe || Math.abs(wz) > halfSafe) continue;
        const dist = Math.hypot(wx - camX, wz - camZ);
        if (dist > TREE_RADIUS) continue;
        candidates.push({ gx, gz, wx, wz, dist });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);

    for (const c of candidates) {
      if (branchCount >= MAX_BRANCH_SEGS - 48) break;
      const { gx, gz, wx, wz, dist } = c;
      const isOuter = dist > 74;
      const cls = field.baseLandClass(wx, wz);
      if (cls === 3 || field.roadDistance(wx, wz) < 7.5) continue;

      const slopeDeg = field.slopeAndNormal(wx, wz).slopeDeg;
      if (slopeDeg > 34) continue;

      const chm = field.canopyHeight(wx, wz);
      const p = hash2D(gx, gz, 37);
      const seedVal = ((gx * 73856093) ^ (gz * 19349663) ^ 918273) >>> 0;
      const sRand = hash2D(gx, gz, 53);
      const yg = field.groundHeight(wx, wz);

      // Check wetland Buriti palm or Açaí cluster first
      const wet = field.baseWetness(wx, wz);
      const streamD = field.streamDistance(wx, wz);
      if ((cls === 2 || (wet > 0.65 && streamD < 48)) && p < 0.62) {
        const isBuriti = cls === 2 || wet > 0.72;
        const h = isBuriti ? clamp(chm > 6 ? chm * 0.9 : 13 + sRand * 10, 8, 24) : (9 + sRand * 8);
        const res = generatePalm(
          isBuriti ? 9 : 5,
          wx, yg, wz, h,
          isBuriti ? 0.19 + sRand * 0.06 : 0.08 + sRand * 0.03,
          hash2D(gx, gz, 71) * Math.PI * 2,
          isBuriti ? 0.03 + sRand * 0.03 : 0.07 + sRand * 0.09,
          seedVal,
          isOuter || isBuriti ? 1 : 3 + Math.floor(sRand * 3)
        );
        for (const s of res.segs) {
          if (branchCount >= MAX_BRANCH_SEGS) break;
          branchData.set(s, branchCount * 16);
          branchCount++;
        }
        for (const tf of res.tufts) {
          const buf = tuftBuffers[tf.arch];
          if (tuftCounts[tf.arch] >= MAX_TUFTS_PER_ARCH) continue;
          const o = tuftCounts[tf.arch] * 12;
          buf[o] = tf.x; buf[o + 1] = tf.y; buf[o + 2] = tf.z; buf[o + 3] = tf.r;
          buf[o + 4] = tf.yaw; buf[o + 5] = tf.light; buf[o + 6] = (sRand - 0.5) * 2.0; buf[o + 7] = 0.0;
          buf[o + 8] = tf.yGround; buf[o + 9] = tf.species; buf[o + 10] = seedVal & 255; buf[o + 11] = Math.floor(sRand * 3);
          tuftCounts[tf.arch]++;
        }
        palm++; trunkCount++;
        centers.push({ x: wx, z: wz, r: 1.0 });
        continue;
      }

      // Forest broadleaf or Savanna Caimbé / Inajá
      let specId = -1;
      let treeH = 0;
      let dap = 0.35;
      if (chm >= 7.0 || (cls === 0 && chm >= 4.0)) {
        if (p > 0.78) continue;
        // Opportunistic Inajá palm inside mata edges
        if (p > 0.68 && hash2D(gx, gz, 89) < 0.45) {
          const res = generatePalm(8, wx, yg, wz, clamp(chm * 0.85, 8, 17), 0.21, hash2D(gx, gz, 71) * Math.PI * 2, 0.03, seedVal, 1);
          for (const s of res.segs) {
            if (branchCount >= MAX_BRANCH_SEGS) break;
            branchData.set(s, branchCount * 16);
            branchCount++;
          }
          for (const tf of res.tufts) {
            const buf = tuftBuffers[tf.arch];
            if (tuftCounts[tf.arch] >= MAX_TUFTS_PER_ARCH) continue;
            const o = tuftCounts[tf.arch] * 12;
            buf[o] = tf.x; buf[o + 1] = tf.y; buf[o + 2] = tf.z; buf[o + 3] = tf.r;
            buf[o + 4] = tf.yaw; buf[o + 5] = tf.light; buf[o + 6] = (sRand - 0.5) * 2.0; buf[o + 7] = 0.0;
            buf[o + 8] = tf.yGround; buf[o + 9] = tf.species; buf[o + 10] = seedVal & 255; buf[o + 11] = Math.floor(sRand * 3);
            tuftCounts[tf.arch]++;
          }
          palm++; trunkCount++;
          centers.push({ x: wx, z: wz, r: 0.9 });
          continue;
        }
        const chmNbr = field.canopyHeight(wx + 12, wz);
        const isEdge = Math.abs(chm - chmNbr) > 6.5;
        specId = chooseForestSpecies(gx, gz, isEdge, chm);
        treeH = clamp(chm * (0.86 + sRand * 0.16), 8.5, 29.0);
        dap = clamp(treeH * 0.034 + sRand * 0.22, 0.28, 1.05);
        jungle++;
      } else if (cls === 1 && p < 0.19) {
        // Authentic crooked Roraima Savanna / Lavrado Caimbé tree (Curatella americana)
        specId = 10;
        treeH = 4.2 + sRand * 3.8;
        dap = 0.22 + sRand * 0.18;
        savanna++;
      } else {
        continue;
      }

      const skel = generateTreeSkeleton(specId, treeH, dap, wx, yg, wz, seedVal, hash2D(gx, gz, 97), isOuter);
      for (const s of skel.segs) {
        if (branchCount >= MAX_BRANCH_SEGS) break;
        branchData.set(s, branchCount * 16);
        branchCount++;
      }
      for (const tf of skel.tufts) {
        const buf = tuftBuffers[tf.arch];
        if (tuftCounts[tf.arch] >= MAX_TUFTS_PER_ARCH) continue;
        const o = tuftCounts[tf.arch] * 12;
        buf[o] = tf.x; buf[o + 1] = tf.y; buf[o + 2] = tf.z; buf[o + 3] = tf.r;
        buf[o + 4] = tf.yaw; buf[o + 5] = tf.light; buf[o + 6] = (sRand - 0.5) * 2.0; buf[o + 7] = 0.0;
        buf[o + 8] = tf.yGround; buf[o + 9] = tf.species; buf[o + 10] = seedVal & 255; buf[o + 11] = Math.floor(sRand * 3);
        tuftCounts[tf.arch]++;
      }
      trunkCount++;
      centers.push({ x: wx, z: wz, r: dap * 0.75 });
    }
    treeCenters = centers;

    // 2. Stream 3D Understory Plants inside forest / veredas (44m radius)
    const underCounts = [0, 0, 0];
    let underTotal = 0;
    const ux0 = Math.floor((camX - UNDER_RADIUS) / UNDER_CELL);
    const ux1 = Math.ceil((camX + UNDER_RADIUS) / UNDER_CELL);
    const uz0 = Math.floor((camZ - UNDER_RADIUS) / UNDER_CELL);
    const uz1 = Math.ceil((camZ + UNDER_RADIUS) / UNDER_CELL);

    for (let uz = uz0; uz <= uz1; uz++) {
      for (let ux = ux0; ux <= ux1; ux++) {
        const jx = (hash2D(ux, uz, 101) - 0.5) * UNDER_CELL * 0.85;
        const jz = (hash2D(ux, uz, 113) - 0.5) * UNDER_CELL * 0.85;
        const wx = ux * UNDER_CELL + UNDER_CELL * 0.5 + jx;
        const wz = uz * UNDER_CELL + UNDER_CELL * 0.5 + jz;
        if (Math.abs(wx) > halfSafe || Math.abs(wz) > halfSafe) continue;
        if (Math.hypot(wx - camX, wz - camZ) > UNDER_RADIUS) continue;

        const cls = field.baseLandClass(wx, wz);
        if (cls === 3 || cls === 1 || field.roadDistance(wx, wz) < 5.0) continue;
        const p = hash2D(ux, uz, 131);
        if (p > 0.62) continue;

        const seed = hash2D(ux, uz, 149);
        const typeIdx = seed < 0.48 ? 0 : seed < 0.76 ? 1 : 2;
        if (underCounts[typeIdx] >= MAX_UNDER_PER_TYPE) continue;

        const buf = underBuffers[typeIdx];
        const o = underCounts[typeIdx] * 8;
        buf[o] = wx;
        buf[o + 1] = field.groundHeight(wx, wz);
        buf[o + 2] = wz;
        buf[o + 3] = (typeIdx === 1 ? 1.15 + seed * 0.95 : 1.05 + seed * 0.85) * (0.8 + vigor * 0.25);
        buf[o + 4] = hash2D(ux, uz, 163) * Math.PI * 2;
        buf[o + 5] = 0.75 + hash2D(ux, uz, 179) * 0.45;
        buf[o + 6] = hash2D(ux, uz, 191);
        buf[o + 7] = cls === 2 ? 1.0 : 0.0;
        underCounts[typeIdx]++;
        underTotal++;
      }
    }

    // 3. Stream 4x4m Savanna / Vereda Grass Carpet Tiles (dense <14m, sparse 14..42m)
    let grassDenseCount = 0;
    let grassSparseCount = 0;
    const gxMin = Math.floor((camX - GRASS_SPARSE_R) / GRASS_LAD);
    const gxMax = Math.ceil((camX + GRASS_SPARSE_R) / GRASS_LAD);
    const gzMin = Math.floor((camZ - GRASS_SPARSE_R) / GRASS_LAD);
    const gzMax = Math.ceil((camZ + GRASS_SPARSE_R) / GRASS_LAD);

    for (let tj = gzMin; tj <= gzMax; tj++) {
      for (let ti = gxMin; ti <= gxMax; ti++) {
        const x0 = ti * GRASS_LAD;
        const z0 = tj * GRASS_LAD;
        const d = Math.hypot(x0 + 2 - camX, z0 + 2 - camZ);
        if (d > GRASS_SPARSE_R) continue;

        const d00 = grassCornerDensity(x0, z0);
        const d10 = grassCornerDensity(x0 + GRASS_LAD, z0);
        const d01 = grassCornerDensity(x0, z0 + GRASS_LAD);
        const d11 = grassCornerDensity(x0 + GRASS_LAD, z0 + GRASS_LAD);
        if (d00 + d10 + d01 + d11 <= 0.01) continue;

        const y00 = field.groundHeight(x0, z0);
        const y10 = field.groundHeight(x0 + GRASS_LAD, z0);
        const y01 = field.groundHeight(x0, z0 + GRASS_LAD);
        const y11 = field.groundHeight(x0 + GRASS_LAD, z0 + GRASS_LAD);
        const rotIdx = ((Math.imul(ti, 73856093) ^ Math.imul(tj, 19349663)) >>> 0) % 8;

        const isDense = d < GRASS_DENSE_R;
        const arr = isDense ? grassDenseData : grassSparseData;
        let idxCount = isDense ? grassDenseCount : grassSparseCount;
        if (idxCount >= MAX_GRASS_TILES) continue;

        const o = idxCount * 12;
        arr[o] = x0; arr[o + 1] = z0; arr[o + 2] = rotIdx; arr[o + 3] = 0;
        arr[o + 4] = y00; arr[o + 5] = y10; arr[o + 6] = y01; arr[o + 7] = y11;
        arr[o + 8] = d00; arr[o + 9] = d10; arr[o + 10] = d01; arr[o + 11] = d11;
        if (isDense) grassDenseCount++; else grassSparseCount++;
      }
    }

    cached = {
      branchData: branchData.subarray(0, branchCount * 16),
      branchCount,
      tuftsByMesh: tuftBuffers.map((b, i) => b.subarray(0, tuftCounts[i] * 12)),
      tuftCounts,
      understoryByMesh: underBuffers.map((b, i) => b.subarray(0, underCounts[i] * 8)),
      understoryCounts: underCounts,
      grassDenseData: grassDenseData.subarray(0, grassDenseCount * 12),
      grassDenseCount,
      grassSparseData: grassSparseData.subarray(0, grassSparseCount * 12),
      grassSparseCount,
      trunkCount,
      countsByBiome: { jungle, savanna, palm, understory: underTotal },
      dirty: true
    };
    return cached;
  }

  function findClearSpawn(x, z) {
    const halfSafe = (field.half || 2000) - 40;
    let bx = clamp(x, -halfSafe, halfSafe);
    let bz = clamp(z, -halfSafe, halfSafe);
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = attempt * 1.17;
      const rad = attempt === 0 ? 0 : 2.5 + attempt * 1.1;
      const tx = clamp(x + Math.cos(ang) * rad, -halfSafe, halfSafe);
      const tz = clamp(z + Math.sin(ang) * rad, -halfSafe, halfSafe);
      if (field.baseLandClass(tx, tz) === 3) continue;
      let blocked = false;
      for (const tc of treeCenters) {
        if (Math.hypot(tx - tc.x, tz - tc.z) < tc.r + 2.4) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        bx = tx;
        bz = tz;
        break;
      }
    }
    return { x: bx, z: bz };
  }

  function invalidate() {
    lastAnchorX = Infinity;
    lastAnchorZ = Infinity;
  }

  return {
    streamAround,
    findClearSpawn,
    invalidate,
    getLastBatch: () => cached
  };
}
