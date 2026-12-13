/* ibgl/textures_proc.js — Procedural tileable WebGL2 textures (zero external asset downloads)
   Generates seamless mipmapped 256x256 REPEAT textures on Canvas2D at boot:
   1. noiseTex: Periodic multi-octave FBM noise (R=fine 16, G=medium 8, B=coarse 4) for domain warping,
      non-repeating water normals, dappled canopy light flecks, and traveling wind gusts
   2. barkTex: Anisotropic vertical fissured tropical tree bark with dark crevices, lichen patches & crevice mask (A)
   3. litterTex: Dark tropical humus/soil base with ~420 seamlessly tile-wrapped fallen leaves */

function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(x, y, period, seed) {
  const gx = x * period;
  const gy = y * period;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

function periodicFbm(u, v, basePeriod, octaves, seed) {
  let val = 0, amp = 0.5, norm = 0, p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    val += periodicValueNoise(u, v, p, seed + o * 97) * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return val / norm;
}

function uploadCanvasTex(gl, canvas, repeat = true) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return tex;
}

function makeNoiseCanvas(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fine = periodicFbm(u, v, 16, 3, 101);
      const med = periodicFbm(u, v, 8, 3, 211);
      const coarse = periodicFbm(u, v, 4, 2, 307);
      const k = (y * size + x) * 4;
      d[k]     = Math.round(fine * 255);
      d[k + 1] = Math.round(med * 255);
      d[k + 2] = Math.round(coarse * 255);
      d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function makeBarkCanvas(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = (periodicFbm(u, v, 4, 2, 401) - 0.5) * 0.08;
      const ridge = periodicFbm(u + warp, v * 0.25, 16, 4, 419);
      const crack = Math.pow(Math.max(0, 1 - Math.abs(ridge - 0.48) * 5.2), 2.0);
      const grain = periodicFbm(u, v, 32, 2, 433);
      const lichen = Math.max(0, periodicFbm(u, v, 8, 3, 449) - 0.62) * 2.6;

      let r = 0.34 + ridge * 0.24 - crack * 0.22 + (grain - 0.5) * 0.08;
      let g = 0.27 + ridge * 0.20 - crack * 0.19 + (grain - 0.5) * 0.07;
      let b = 0.20 + ridge * 0.15 - crack * 0.15 + (grain - 0.5) * 0.05;

      // Pale green tropical bark lichen patches
      r = r * (1 - lichen * 0.45) + 0.44 * lichen * 0.45;
      g = g * (1 - lichen * 0.45) + 0.49 * lichen * 0.45;
      b = b * (1 - lichen * 0.45) + 0.36 * lichen * 0.45;

      const k = (y * size + x) * 4;
      d[k]     = Math.max(0, Math.min(255, Math.round(r * 255)));
      d[k + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      d[k + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      d[k + 3] = Math.max(0, Math.min(255, Math.round((0.35 + 0.65 * (1 - crack)) * 255)));
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function makeLitterCanvas(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = periodicFbm(u, v, 8, 3, 503);
      const n2 = periodicFbm(u, v, 24, 2, 521);
      const k = (y * size + x) * 4;
      d[k]     = Math.round((0.20 + n1 * 0.15 + (n2 - 0.5) * 0.08) * 255);
      d[k + 1] = Math.round((0.15 + n1 * 0.12 + (n2 - 0.5) * 0.06) * 255);
      d[k + 2] = Math.round((0.09 + n1 * 0.07 + (n2 - 0.5) * 0.04) * 255);
      d[k + 3] = Math.round((0.35 + n2 * 0.65) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  let s = 90210;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 420; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const ang = rand() * Math.PI * 2;
    const rx = 4 + rand() * 8;
    const ry = 1.8 + rand() * 3.4;
    const tone = rand();
    const fill = tone < 0.35 ? 'rgba(104, 68, 34, 0.72)'
      : tone < 0.70 ? 'rgba(78, 52, 28, 0.75)'
      : tone < 0.88 ? 'rgba(128, 92, 42, 0.68)'
      : 'rgba(66, 86, 36, 0.62)';
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size, py = cy + oy * size;
        if (px < -16 || px > size + 16 || py < -16 || py > size + 16) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  return cv;
}

function makeLeafClusterCanvas(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  let s = 74219;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };

  // Central woody twig ribs (structural silhouette so botanical crowns never read as round blobs)
  ctx.lineCap = 'round';
  for (let b = 0; b < 9; b++) {
    const ang = -Math.PI * 0.5 + (b - 4) * 0.34 + (rand() - 0.5) * 0.14;
    const len = size * (0.28 + rand() * 0.18);
    const sx = size * 0.5;
    const sy = size * 0.72;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    ctx.strokeStyle = 'rgba(64, 52, 32, 0.92)';
    ctx.lineWidth = 3.2 - Math.abs(b - 4) * 0.25;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo((sx + ex) * 0.5 + (rand() - 0.5) * 14, (sy + ey) * 0.5, ex, ey);
    ctx.stroke();
  }

  // ~175 elongated serrated tropical leaflets radiating cleanly with organic gaps
  for (let i = 0; i < 175; i++) {
    const r = Math.pow(rand(), 0.62) * (size * 0.43);
    const theta = rand() * Math.PI * 2;
    const lx = size * 0.5 + Math.cos(theta) * r;
    const ly = size * 0.48 + Math.sin(theta) * r * 0.88;
    // Skip edges so alpha silhouette remains crisp and unclipped
    if (lx < 16 || lx > size - 16 || ly < 14 || ly > size - 14) continue;

    const leafAng = theta + (rand() - 0.5) * 0.85;
    const leafLen = 9 + rand() * 14;
    const leafWid = 3.1 + rand() * 3.8;
    const depthShade = 0.55 + (1 - ly / size) * 0.45 + (rand() - 0.5) * 0.18;
    const rCol = Math.round(clamp255((38 + rand() * 32) * depthShade));
    const gCol = Math.round(clamp255((88 + rand() * 58) * depthShade));
    const bCol = Math.round(clamp255((24 + rand() * 20) * depthShade));

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(leafAng);
    ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, 0.96)`;
    ctx.beginPath();
    ctx.moveTo(-leafLen * 0.5, 0);
    ctx.quadraticCurveTo(0, -leafWid, leafLen * 0.55, 0);
    ctx.quadraticCurveTo(0, leafWid, -leafLen * 0.5, 0);
    ctx.fill();
    // Midrib highlight on larger leaflets
    if (leafLen > 14) {
      ctx.strokeStyle = `rgba(${Math.min(255, rCol + 26)}, ${Math.min(255, gCol + 28)}, ${bCol + 12}, 0.5)`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-leafLen * 0.42, 0);
      ctx.lineTo(leafLen * 0.48, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
  return cv;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function createProceduralTextures(gl) {
  return {
    noiseTex: uploadCanvasTex(gl, makeNoiseCanvas(256), true),
    barkTex: uploadCanvasTex(gl, makeBarkCanvas(256), true),
    litterTex: uploadCanvasTex(gl, makeLitterCanvas(256), true),
    leafClusterTex: uploadCanvasTex(gl, makeLeafClusterCanvas(256), false)
  };
}
