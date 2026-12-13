/* ibgl/renderer_gl.js — Photorealistic WebGL2 Field Renderer (<= 11 draw calls/frame, 60 FPS)
   - Terrain: Sentinel-2 base + domain-warped procedural leaf-litter humus, dappled canopy flecks, wet/mud sheen
   - Water: Multi-octave FBM noise-perturbed normals (zero sin/cos stripes!), dark Amazonian tannin reflection, rain ripples
   - Trees: GPU-evaluated quadratic Bézier curved trunks/boughs, flared buttress roots, fissured bark + moss
   - Foliage: Analytic fwidth-carved 3D leaf sprays (pinnate, lobed embaúba, buriti fan palms) — sky shines through leaves
   - Understory: Analytic serrated ferns, heliconia, palm saplings & grass with Package A radial capsule push + Package B wind
   - Atmosphere: Sun god rays, sunlit pollen motes, canopy-occluded rain, NOAA sky/stars, headlamp & ACES tonemapping */

import { createProceduralTextures } from './textures_proc.js';

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader compile failed:\n' + log);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    throw new Error('Program link failed:\n' + log);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const u = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    u[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { p: prog, u };
}

function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function buildViewProj(out, proj, eye, yaw, pitch, roll) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sr = Math.sin(roll), cr = Math.cos(roll);

  const fx = -sy * cp, fy = sp, fz = -cy * cp;
  const rx0 = cy, ry0 = 0, rz0 = -sy;
  const ux0 = sy * sp, uy0 = cp, uz0 = cy * sp;

  const rx = rx0 * cr + ux0 * sr, ry = ry0 * cr + uy0 * sr, rz = rz0 * cr + uz0 * sr;
  const ux = ux0 * cr - rx0 * sr, uy = uy0 * cr - ry0 * sr, uz = uz0 * cr - rz0 * sr;

  const tx = -(rx * eye[0] + ry * eye[1] + rz * eye[2]);
  const ty = -(ux * eye[0] + uy * eye[1] + uz * eye[2]);
  const tz = (fx * eye[0] + fy * eye[1] + fz * eye[2]);

  const v = [
    rx, ux, -fx, 0,
    ry, uy, -fy, 0,
    rz, uz, -fz, 0,
    tx, ty, tz, 1
  ];
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        proj[r] * v[c * 4] +
        proj[4 + r] * v[c * 4 + 1] +
        proj[8 + r] * v[c * 4 + 2] +
        proj[12 + r] * v[c * 4 + 3];
    }
  }
  return { forward: [fx, fy, fz], right: [rx, ry, rz], up: [ux, uy, uz] };
}

const COMMON_GLSL = `#version 300 es
precision highp float;
uniform sampler2D uNoiseTex;
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform float uDirectStr;
uniform float uAmbientStr;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFogCol;
uniform float uFogHalf;
uniform float uMistH;
uniform float uHumidity;
uniform float uExposure;
uniform float uHeadlamp;
uniform float uWetSheen;
uniform float uSeason;
uniform float uTime;

// Slowly drifting dappled sunlight spots projected through rainforest canopy
float canopyFleck(vec2 xz) {
  vec2 sp = xz * 0.11 + uLightDir.xz * 0.4 + vec2(sin(uTime * 0.35), cos(uTime * 0.29)) * 0.06;
  float n = texture(uNoiseTex, sp).r * 0.65 + texture(uNoiseTex, sp * 2.13 + vec2(0.37, 0.71)).g * 0.35;
  return smoothstep(0.46, 0.74, n);
}

vec3 applyHeadlamp(vec3 worldPos, vec3 N) {
  if (uHeadlamp < 0.5) return vec3(0.0);
  vec3 toFrag = worldPos - uCamPos;
  float dist = length(toFrag);
  vec3 dir = toFrag / max(dist, 0.001);
  float cone = smoothstep(0.84, 0.968, dot(dir, uCamFwd));
  float atten = 1.0 / (1.0 + 0.0085 * dist * dist);
  float ndl = max(dot(N, -dir), 0.16);
  return vec3(1.0, 0.94, 0.80) * cone * atten * ndl * 4.4;
}

vec3 applyMistAndTone(vec3 col, vec3 worldPos) {
  vec3 diff = worldPos - uCamPos;
  float dist = length(diff);
  vec3 Vdir = diff / max(dist, 0.001);
  // Keep 0-16 m foreground sharp, then apply humid valley mist with sun-ward scatter glow
  float nearClear = smoothstep(8.0, 32.0, dist);
  float heightAtten = exp(-max(worldPos.y - (uCamPos.y - 3.0), 0.0) / max(18.0, uMistH));
  float mistBoost = 1.0 + heightAtten * (0.20 + uHumidity * 0.42) * nearClear;
  float fogF = (1.0 - exp(-max(0.0, dist - 8.0) * 0.693 * mistBoost / max(160.0, uFogHalf))) * smoothstep(3.0, 18.0, dist);
  float sunScatter = pow(max(dot(Vdir, normalize(uLightDir)), 0.0), 4.0) * 0.24 * uDirectStr;
  vec3 fogC = uFogCol + uLightCol * sunScatter;
  vec3 c = mix(col, fogC, clamp(fogF, 0.0, 0.92));
  c *= uExposure;
  // ACES Filmic rational curve
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return pow(c, vec3(0.4545));
}
`;

// 1. Sky Dome
const SKY_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vNdc = p;
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 o;
uniform sampler2D uNoiseTex;
uniform vec3 uCamFwd;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanY;
uniform float uAspect;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uStarVis;
uniform float uCloudCover;
uniform float uTime;
uniform float uExposure;
uniform float uIsNight;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 dir = normalize(uCamFwd + uCamRight * (vNdc.x * uTanY * uAspect) + uCamUp * (vNdc.y * uTanY));
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, pow(up, 0.54));

  float ld = max(dot(dir, normalize(uLightDir)), 0.0);
  float halo = pow(ld, uIsNight > 0.5 ? 32.0 : 10.0) * (1.0 - uCloudCover * 0.72);
  float disc = smoothstep(0.9985, 0.9994, ld) * (1.0 - uCloudCover * 0.85);
  sky += uLightCol * (halo * (uIsNight > 0.5 ? 0.35 : 0.62) + disc * (uIsNight > 0.5 ? 1.1 : 3.4));

  if (dir.y > 0.02) {
    vec2 cuv = dir.xz / (dir.y + 0.18) * 0.32 + vec2(uTime * 0.004, -uTime * 0.002);
    float n1 = texture(uNoiseTex, cuv).g;
    float n2 = texture(uNoiseTex, cuv * 2.4 + vec2(0.21, 0.63)).r;
    float n = n1 * 0.68 + n2 * 0.32;
    float cl = smoothstep(0.82 - uCloudCover * 0.68, 0.96 - uCloudCover * 0.34, n);
    vec3 clCol = mix(uHorizon * 0.94, vec3(0.95, 0.96, 0.98) * max(0.10, 1.0 - uIsNight * 0.88), 0.55);
    clCol += uLightCol * pow(ld, 4.0) * 0.25 * (1.0 - cl * 0.5);
    sky = mix(sky, clCol, cl * smoothstep(0.02, 0.24, dir.y) * (0.35 + 0.60 * uCloudCover));
  }

  if (uStarVis > 0.02 && dir.y > 0.05) {
    vec2 sp = floor(dir.xz / max(0.15, dir.y) * 145.0);
    float st = hash21(sp);
    if (st > 0.994) {
      sky += vec3(0.85, 0.90, 1.0) * uStarVis * (st - 0.994) * 180.0 * smoothstep(0.05, 0.35, dir.y);
    }
  }

  vec3 c = sky * uExposure;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  o = vec4(pow(c, vec3(0.4545)), 1.0);
}`;

// 2. Terrain Shader (Domain-warped leaf-litter humus + Sentinel-2 color + dappled canopy light + wet mud sheen)
const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aAttr; // uv.x, uv.y, wetness, canopyCover
uniform mat4 uVP;
out vec3 vWorld;
out vec3 vNorm;
out vec4 vAttr;
void main() {
  vWorld = aPos;
  vNorm = aNorm;
  vAttr = aAttr;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const TERRAIN_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec4 vAttr;
out vec4 o;
uniform sampler2D uSatTex;
uniform sampler2D uLitterTex;
uniform float uHasSat;
uniform float uRainAcc;

void main() {
  vec3 N = normalize(vNorm);
  float wetBase = vAttr.z;
  float canopy = vAttr.w;

  vec3 sat = uHasSat > 0.5 ? texture(uSatTex, vAttr.xy).rgb : vec3(0.20, 0.26, 0.14);
  sat = pow(max(sat, vec3(0.001)), vec3(2.2));

  // Domain-warped dual-scale leaf litter texture (completely eliminates tile repetition)
  vec2 dw = texture(uNoiseTex, vWorld.xz * 0.018).rg - 0.5;
  vec2 uv1 = vWorld.xz * 0.24 + dw * 0.65;
  vec2 uv2 = vec2(uv1.x - uv1.y, uv1.x + uv1.y) * 0.72 + vec2(0.37, 0.71);
  vec4 litA = texture(uLitterTex, uv1);
  vec4 litB = texture(uLitterTex, uv2);
  float mixW = smoothstep(0.28, 0.72, texture(uNoiseTex, vWorld.xz * 0.055).b);
  vec3 litter = pow(mix(litA.rgb, litB.rgb, mixW), vec3(2.1));

  // Forest floor humus/leaf-litter vs seasonal savanna soil
  vec3 savannaDry = mix(vec3(0.22, 0.16, 0.08), vec3(0.10, 0.16, 0.05), uSeason);
  vec3 savannaBase = mix(savannaDry, litter * 1.45, 0.45);
  vec3 forestBase = litter * 0.92;
  vec3 groundCol = mix(savannaBase, forestBase, smoothstep(0.14, 0.58, canopy));
  vec3 albedo = mix(sat * 0.52, groundCol, 0.72);

  // Package A + C: Saturated mud zones along banks & wetlands
  float soilWet = clamp(wetBase * (0.55 + 0.55 * uSeason) + uRainAcc * 0.42 + uWetSheen * 0.22, 0.0, 1.0);
  float mudMask = smoothstep(0.56, 0.88, soilWet);
  vec3 mudCol = vec3(0.036, 0.026, 0.017) * (0.75 + 0.5 * litA.a);
  albedo = mix(albedo, mudCol, mudMask * 0.88);
  albedo *= (1.0 - soilWet * 0.34);

  // Dappled canopy sunlight spots on forest floor
  float fleck = mix(1.0, mix(0.26, 1.15, canopyFleck(vWorld.xz)), canopy);
  float ndl = max(dot(N, normalize(uLightDir)), 0.0);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 H = normalize(normalize(uLightDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 56.0) * (mudMask * 0.75 + uWetSheen * 0.45) * fleck;

  vec3 lit = albedo * (uAmbientStr * mix(vec3(0.65, 0.78, 0.82), vec3(0.42, 0.55, 0.34), canopy)
    + uLightCol * uDirectStr * ndl * fleck)
    + uLightCol * spec * uDirectStr * 0.7
    + albedo * applyHeadlamp(vWorld, N);

  o = vec4(applyMistAndTone(lit, vWorld), 1.0);
}`;

// 3. Organic Non-Striped Igarapé Water Shader (multi-octave FBM noise normals + raindrop ripples)
const WATER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; // wetness, streamProx
uniform mat4 uVP;
uniform float uWaterLift;
out vec3 vWorld;
out float vMask;
void main() {
  // Only rise above ground inside drainage channels / flooded wetlands
  float floodWeight = smoothstep(0.32, 0.85, max(aMeta.y, aMeta.x * 0.85));
  vec3 w = vec3(aPos.x, aPos.y + uWaterLift * floodWeight, aPos.z);
  vWorld = w;
  vMask = max(aMeta.y, aMeta.x * 0.88);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const WATER_FS = COMMON_GLSL + `
in vec3 vWorld;
in float vMask;
out vec4 o;
uniform float uRainMmH;
void main() {
  if (vMask < 0.44) discard;
  vec3 V = normalize(uCamPos - vWorld);

  // 3 rotated, non-periodic noise samples for organic water wave normals (zero stripes!)
  vec2 w1 = vWorld.xz * 0.085 + vec2(uTime * 0.038, -uTime * 0.022);
  vec2 w2 = vec2(vWorld.x * 0.7 - vWorld.z * 0.7, vWorld.x * 0.7 + vWorld.z * 0.7) * 0.16 + vec2(-uTime * 0.029, uTime * 0.044);
  vec2 w3 = vWorld.xz * 0.36 + vec2(uTime * 0.055, uTime * 0.031);
  vec2 g1 = texture(uNoiseTex, w1).rg - 0.5;
  vec2 g2 = texture(uNoiseTex, w2).rg - 0.5;
  vec2 g3 = texture(uNoiseTex, w3).rg - 0.5;
  vec2 ripple = (g1 * 0.50 + g2 * 0.35 + g3 * 0.22) * 0.24;

  // Raindrop splash disturbance on water surface during rainfall
  if (uRainMmH > 0.2) {
    float rWave = texture(uNoiseTex, vWorld.xz * 0.85 + vec2(uTime * 0.9, -uTime * 1.1)).r - 0.5;
    ripple += vec2(rWave, -rWave) * min(0.18, uRainMmH * 0.012);
  }

  vec3 N = normalize(vec3(ripple.x, 1.0, ripple.y));
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.2);

  // Deep Amazonian igarapé tannin water + forest-tinted Fresnel reflection
  vec3 deepWater = vec3(0.014, 0.028, 0.020) * (uAmbientStr * 0.85 + uDirectStr * 0.35);
  vec3 reflCol = mix(vec3(0.028, 0.068, 0.032), mix(uHorizon, uZenith, 0.42), 0.42);
  vec3 H = normalize(normalize(uLightDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 140.0) * uDirectStr;
  vec3 col = mix(deepWater, reflCol, clamp(0.16 + fresnel * 0.72, 0.0, 0.84))
    + uLightCol * spec * 1.3
    + applyHeadlamp(vWorld, N) * 0.22;

  float edgeAlpha = smoothstep(0.44, 0.70, vMask);
  o = vec4(applyMistAndTone(col, vWorld), clamp(edgeAlpha * 0.86, 0.0, 0.88));
}`;

// 4. Curved Quadratic Bézier Branch & Buttress Root Shader (adapted from mundo_v2/gl/arvore.js)
const BRANCH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;   // unit tube: (cos, sin, t in [0,1])
layout(location=1) in vec4 i0;   // p0.xyz, r0
layout(location=2) in vec4 i1;   // p1.xyz, r1
layout(location=3) in vec4 i2;   // p2.xyz, tipo + tint
layout(location=4) in vec4 i3;   // groundY, sapopema, isRoot, phase
uniform mat4 uVP;
uniform vec2 uWind;
uniform float uTime;
out vec3 vWorld;
out vec3 vNorm;
out vec2 vUv;
out float vTipo;
out float vTint;
out float vHag;
out float vMoss;

void main() {
  float t = aP.z, s = 1.0 - t;
  vec3 p0 = i0.xyz, p1 = i1.xyz, p2 = i2.xyz;
  vec3 c = s * s * p0 + 2.0 * s * t * p1 + t * t * p2;
  vec3 tg = normalize(2.0 * s * (p1 - p0) + 2.0 * t * (p2 - p1) + vec3(0.0, 1e-5, 0.0));
  vec3 ref = abs(tg.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 bx = normalize(cross(tg, ref));
  vec3 bz = cross(bx, tg);
  vec3 n = normalize(bx * aP.x + bz * aP.y);
  float r = mix(i0.w, i1.w, t);
  float tipo = floor(i2.w);
  float hag = max(0.0, c.y - i3.x);

  // Flared sapopema buttress flutes near trunk base
  if (i3.y > 0.01) {
    float ang = atan(aP.y, aP.x);
    r *= 1.0 + i3.y * exp(-hag / max(0.55, i0.w * 2.8)) * (0.55 + 0.45 * pow(abs(sin(ang * 2.5 + p0.x)), 3.0));
  }

  // Gentle wind sway proportional to height above ground
  float sway = smoothstep(2.0, 22.0, hag);
  float wave = 0.65 + 0.35 * sin(uTime * 1.4 + i3.w + dot(p0.xz, vec2(0.05, 0.04)));
  c.xz += uWind * (0.014 * wave * sway);

  vec3 w = c + n * r;
  vWorld = w;
  vNorm = n;
  float wraps = max(1.0, floor(r * 5.5 + 0.5));
  vUv = vec2(atan(aP.y, aP.x) / 6.28318 * wraps, t * max(0.4, length(p2 - p0)) * 0.42);
  vTipo = tipo;
  vTint = fract(i2.w);
  vHag = hag;
  vMoss = tipo < 0.5 ? (smoothstep(0.18, 0.72, n.y) * 0.65 + 0.55 * (1.0 - smoothstep(0.25, 1.9, hag))) : 0.0;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const BRANCH_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec2 vUv;
in float vTipo;
in float vTint;
in float vHag;
in float vMoss;
out vec4 o;
uniform sampler2D uBarkTex;

void main() {
  vec3 N = normalize(vNorm);
  vec4 tx = texture(uBarkTex, vUv);
  vec3 alb = pow(tx.rgb, vec3(2.1)) * mix(vec3(0.46, 0.45, 0.42), vec3(0.62, 0.52, 0.40), vTint);
  if (vTipo > 0.5 && vTipo < 1.5) alb *= vec3(1.10, 1.06, 0.96); // buriti grey-tan palm trunk
  else if (vTipo > 1.5) alb *= 1.18; // apuí aerial roots

  // Lichen & green damp moss on upper limbs and trunk bases
  vec3 mossCol = vec3(0.032, 0.075, 0.018) * (0.75 + 0.55 * tx.g);
  alb = mix(alb, mossCol, clamp(vMoss * tx.a * (0.55 + 0.45 * uSeason), 0.0, 0.85));
  alb *= (1.0 - uWetSheen * 0.28);

  float ndl = max(dot(N, normalize(uLightDir)), 0.0);
  float crownShade = mix(0.68, 0.42, smoothstep(5.0, 16.0, vHag));
  float fleck = mix(0.38, 1.05, canopyFleck(vWorld.xz));
  vec3 lit = alb * (uAmbientStr * mix(0.62, 0.92, smoothstep(0.0, 14.0, vHag))
    + uLightCol * uDirectStr * ndl * crownShade * fleck)
    + alb * applyHeadlamp(vWorld, N);

  o = vec4(applyMistAndTone(lit, vWorld), 1.0);
}`;

// 5. Analytic Leaf-Carved 3D Canopy Tuft Shader (adapted from mundo_v2/gl/copa3d.js)
const TUFT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aUv;   // u in [-1,1], t in [0,1], 0, seed
layout(location=3) in vec4 i0;    // x, y, z, radius
layout(location=4) in vec4 i1;    // leafStyle, tint, yaw, shelter
uniform mat4 uVP;
uniform vec2 uWind;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uTime;
out vec3 vWorld;
out vec3 vNorm;
out vec4 vUv;
out float vStyle;
out float vTint;
out float vOcc;
out float vBack;

void main() {
  float r = i0.w;
  float yaw = i1.z;
  float cy = cos(yaw), sy = sin(yaw);
  vec3 p = vec3(aPos.x * cy - aPos.z * sy, aPos.y, aPos.x * sy + aPos.z * cy);
  vec3 n0 = normalize(vec3(aNorm.x * cy - aNorm.z * sy, aNorm.y, aNorm.x * sy + aNorm.z * cy));

  float sd = aUv.w;
  float t = aUv.y;
  float ph = sd * 40.0 + i0.x * 0.25 + i0.z * 0.2;
  // Traveling wind gust wave (Option 08) + fine branch-tip flutter
  vec2 wDir = length(uWind) > 0.01 ? normalize(uWind) : vec2(1.0, 0.0);
  float gust = 0.5 + 0.5 * sin(dot(i0.xz, wDir) * 0.06 - uTime * 2.3 + yaw);
  vec2 disp = uWind * (0.045 + 0.065 * gust) * (0.35 + 0.65 * t) * r;
  p += vec3(sin(uTime * 1.6 + ph), sin(uTime * 2.1 + ph * 1.3) * 0.4, cos(uTime * 1.4 + ph)) * 0.035 * t * (1.0 + length(uWind) * 0.12);

  vec3 w = i0.xyz + p * r + vec3(disp.x, 0.0, disp.y);
  vec3 V = normalize(uCamPos - w);
  float back = step(dot(n0, V), 0.0);
  vec3 n = back > 0.5 ? -n0 : n0;

  // Inner crown self-occlusion + sun-facing side
  float shell = smoothstep(0.25, 1.0, length(aPos));
  float sunSide = dot(normalize(p + vec3(0.0, 0.01, 0.0)), normalize(uLightDir)) * 0.5 + 0.5;

  vWorld = w;
  vNorm = n;
  vUv = aUv;
  vStyle = i1.x;
  vTint = i1.y;
  vOcc = mix(0.34, 1.0, shell) * mix(0.55, 1.0, sunSide);
  vBack = back;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const TUFT_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec4 vUv;
in float vStyle;
in float vTint;
in float vOcc;
in float vBack;
out vec4 o;

float hs(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// Analytic compound pinnate leaf SDF (adapted from copa3d.js)
float pinada(float u, float t, float N, float hwK, float sl, float lenA, float lenB, float alt, float pw, float sd, out float lum, out float vein, out float lf) {
  float au = abs(u), raq = 0.03 * (1.0 - t * 0.6);
  float len = max((lenA - lenB * t) * smoothstep(0.02, 0.1, t) * (1.0 - smoothstep(0.93, 0.995, t)), 0.02);
  float a = (au - raq) / len;
  float s = t * N - max(a, 0.0) * sl;
  float cel = floor(s);
  float f = fract(s) - 0.5;
  float hw = hwK * pow(max(sin(3.14159 * clamp(a, 0.0, 1.0)), 1e-3), pw);
  float d = max((abs(f) - hw) / N, (a - 1.0) * len * 0.5);
  if (a < 0.0) d = 1.0;
  if (alt > 0.5 && sign(u) != (mod(cel, 2.0) < 0.5 ? 1.0 : -1.0)) d = 1.0;
  lum = (0.82 + 0.36 * hs(vec2(cel, sign(u)) + sd * 13.0)) * (1.0 + f * 0.25 * sign(u));
  vein = 1.0 - 0.20 * (1.0 - smoothstep(0.0, 0.08, abs(f) / max(hw, 0.01))) * step(0.0, a);
  lf = smoothstep(0.28, 0.72, fwidth(s));
  return d;
}

// Analytic Buriti fan-palm (leque)
float leque(float u, float t, float sd, out float lum, out float vein, out float lf) {
  float au = abs(u);
  if (t < 0.3) { lum = 0.78; vein = 1.0; lf = 0.0; return (au - 0.032) * 0.5; }
  vec2 q = vec2(u * 0.9, t - 0.3);
  float r = length(q), th = atan(q.x, q.y);
  float sg = th * 11.0;
  float cel = floor(sg), f = fract(sg) - 0.5;
  float R = 0.68 * (1.0 - 0.2 * hs(vec2(cel, sd * 7.0)));
  float d = max(r - R, abs(th) - 1.62) * 0.6;
  if (r > R * 0.74 && abs(f) > 0.44) d = 1.0;
  vein = (1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.12, abs(f)))) * (1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.025, abs(q.x))) * step(r, R * 0.7));
  lum = (0.88 + 0.22 * hs(vec2(cel, sd * 9.0))) * (1.0 + f * 0.2);
  lf = smoothstep(0.02, 0.06, fwidth(r));
  return d;
}

// Analytic palmate Cecropia/Embaúba leaf
float palmada(float u, float t, float sd, out float lum, out float vein, out float lf) {
  vec2 q = vec2(u * 0.5, t - 0.48);
  float r = length(q), th = atan(q.x, q.y);
  float lob = pow(abs(cos(th * 4.0)), 0.55);
  float R = 0.5 * mix(0.32, 1.0, lob) * (1.0 - 0.35 * smoothstep(2.6, 3.14, abs(th)));
  float d = (r - R) * 0.6;
  float raio = abs(fract(th * 4.0 / 3.14159 + 0.5) - 0.5);
  vein = 1.0 - 0.24 * (1.0 - smoothstep(0.0, 0.05, raio)) * step(0.05, r);
  lum = 0.85 + 0.30 * hs(vec2(floor(th * 4.0 / 3.14159 + 0.5), sd * 9.0));
  lf = smoothstep(0.02, 0.06, fwidth(r));
  return d;
}

void main() {
  float u = vUv.x, t = vUv.y, au = abs(u), sd = vUv.w;
  int st = int(vStyle + 0.5);
  float lum = 1.0, vein = 1.0, lf = 0.0, d;
  if (st == 0)      d = pinada(u, t, 4.0, 0.44, 0.50, 0.72, -0.25, 0.0, 0.60, sd, lum, vein, lf);
  else if (st == 1) d = pinada(u, t, 3.4, 0.47, 0.52, 0.96, 0.05, 1.0, 0.55, sd, lum, vein, lf);
  else if (st == 2) d = palmada(u, t, sd, lum, vein, lf);
  else if (st == 3) d = leque(u, t, sd, lum, vein, lf);
  else              d = pinada(u, t, 12.0, 0.38, 0.65, 0.92, 0.35, 0.0, 0.65, sd, lum, vein, lf);

  float raqW = st == 2 ? 0.025 * step(t, 0.3) : st == 3 ? 0.0 : 0.028 * (1.0 - t * 0.6);
  float dr = au - raqW;
  float al = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
  float alR = clamp(0.5 - dr / max(fwidth(dr), 1e-4), 0.0, 1.0) * step(t, 0.97) * step(0.0, t);
  float env = st == 2 ? length(vec2(u * 0.5, t - 0.48)) - 0.42
            : st == 3 ? (t < 0.3 ? au - 0.03 : length(vec2(u * 0.9, t - 0.3)) - 0.6)
            : au - (0.82 - 0.35 * t);
  float alL = clamp(0.5 - env / max(fwidth(env), 1e-4), 0.0, 1.0) * 0.68;
  al = mix(al, alL, lf);
  float a2 = max(al, alR * (1.0 - lf));
  if (a2 < 0.48) discard;

  // Tropical foliage palette with seasonal vigor & embaúba silver underside
  vec3 topGreen = mix(vec3(0.042, 0.115, 0.026), vec3(0.088, 0.165, 0.038), vTint);
  vec3 dryShift = mix(vec3(0.115, 0.125, 0.036), topGreen, 0.38 + 0.62 * uSeason);
  vec3 backGreen = dryShift * (st == 2 ? vec3(1.55, 1.55, 1.45) : vec3(1.28, 1.35, 1.05));
  vec3 alb = mix(dryShift, backGreen, vBack);
  if (st == 3) {
    alb = sd < 0.09 ? vec3(0.062, 0.044, 0.024) : mix(vec3(0.048, 0.145, 0.032), vec3(0.092, 0.19, 0.044), vTint);
  } else if (sd < 0.045) {
    alb = mix(alb, vec3(0.13, 0.055, 0.028), 0.72); // occasional reddish new flush leaf
  }
  alb *= lum * vein;
  if (alR > al) alb = vec3(0.068, 0.058, 0.032); // central rachis stem

  vec3 N = normalize(vNorm);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorld);
  float ndl = max((dot(N, L) + 0.35) / 1.35, 0.0);
  float trans = vBack > 0.5 ? pow(max(dot(-V, L), 0.0), 3.0) * 0.72 * ndl : 0.0;
  float waxSpec = vBack < 0.5 ? pow(max(dot(N, normalize(L + V)), 0.0), 32.0) * (0.28 + 0.35 * uWetSheen) : 0.0;

  vec3 lit = alb * vOcc * (uAmbientStr * vec3(0.68, 0.88, 0.78) + uLightCol * uDirectStr * (ndl * 1.15 + trans * vec3(0.75, 1.05, 0.32)))
    + uLightCol * waxSpec * uDirectStr * vOcc
    + alb * applyHeadlamp(vWorld, N);

  o = vec4(applyMistAndTone(lit, vWorld), 1.0);
}`;

// 6. Interactive Botanical Understory Shader (Package A radial capsule push + Package B wind + analytic fern/heliconia/grass SDFs)
const UNDER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aUv;   // u in [-1,1], t in [0,1], 0, seed
layout(location=3) in vec4 i0;    // x, y, z, scale
layout(location=4) in vec4 i1;    // kind, tint, shelter, phase
uniform mat4 uVP;
uniform float uTime;
uniform vec2 uWind;
uniform vec3 uPlayerPos;
uniform vec2 uPlayerVel;
uniform float uPushRadius;
uniform float uPushEnabled;
out vec3 vWorld;
out vec3 vNorm;
out vec4 vUv;
out float vKind;
out float vTint;

void main() {
  float scale = i0.w;
  float kind = i1.x;
  float shelter = i1.z;
  float phase = i1.w;

  float ca = cos(phase), sa = sin(phase);
  vec3 p = vec3(aPos.x * ca - aPos.z * sa, aPos.y, aPos.x * sa + aPos.z * ca);
  vec3 n = vec3(aNorm.x * ca - aNorm.z * sa, aNorm.y, aNorm.x * sa + aNorm.z * ca);

  float hMult = kind > 1.5 && kind < 2.5 ? 1.45 : (kind > 2.5 ? 0.72 : 1.0);
  float wMult = kind > 2.5 ? 0.75 : 1.08;
  vec3 local = vec3(p.x * scale * wMult, p.y * scale * hMult, p.z * scale * wMult);
  float tip = clamp(aUv.y, 0.0, 1.0);
  float bendWeight = tip * tip;

  // Package B (Option 08): Traveling wind gust wave attenuated by canopy shelter
  float exposed = mix(1.0, 0.28, shelter);
  vec2 windDir = length(uWind) > 0.01 ? normalize(uWind) : vec2(1.0, 0.0);
  float gustWave = 0.55 + 0.45 * sin(dot(i0.xz, windDir) * 0.14 - uTime * 3.1 + phase);
  float vib = sin(uTime * 3.6 + phase) * 0.035;
  vec2 windOff = (uWind * 0.052 * gustWave + vec2(vib, vib * 0.7)) * exposed * bendWeight * scale;

  // Package A (Option 04): Radial capsule push-away around observer
  vec3 pushOff = vec3(0.0);
  if (uPushEnabled > 0.5) {
    vec2 diff = i0.xz - uPlayerPos.xz;
    float d = length(diff);
    float rad = uPushRadius + scale * 0.55;
    if (d < rad) {
      float falloff = smoothstep(rad, 0.12, d);
      vec2 away = d > 0.01 ? (diff / d) : vec2(cos(phase), sin(phase));
      vec2 dir = normalize(away + uPlayerVel * 0.05 + vec2(0.0001));
      float strength = falloff * (0.85 + min(0.65, length(uPlayerVel) * 0.18));
      pushOff.xz = dir * strength * scale * 0.92 * bendWeight;
      pushOff.y = -strength * scale * 0.38 * bendWeight;
    }
  }

  vec3 w = i0.xyz + local + vec3(windOff.x, 0.0, windOff.y) + pushOff;
  vWorld = w;
  vNorm = normalize(n);
  vUv = aUv;
  vKind = kind;
  vTint = i1.y;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const UNDER_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec4 vUv;
in float vKind;
in float vTint;
out vec4 o;

float hs(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  // Smooth organic clearance within 0.85m of eye so fronds never poke awkwardly across the lens
  if (length(vWorld - uCamPos) < 0.85) discard;

  float u = vUv.x, t = vUv.y, au = abs(u), sd = vUv.w;
  int k = int(vKind + 0.5);
  float alpha = 1.0, vein = 1.0, lum = 1.0;

  if (k == 0 || k == 2) {
    // Rainforest fern / feather-palm sapling: serrated pinnae along central stem
    float N = k == 0 ? 11.0 : 14.0;
    float len = max((0.92 - 0.45 * t) * smoothstep(0.06, 0.18, t) * (1.0 - smoothstep(0.92, 1.0, t)), 0.02);
    float a = (au - 0.025) / len;
    float s = t * N - max(a, 0.0) * 0.65;
    float f = fract(s) - 0.5;
    float hw = 0.38 * pow(max(sin(3.14159 * clamp(a, 0.0, 1.0)), 1e-3), 0.72);
    float d = max((abs(f) - hw) / N, (a - 1.0) * len * 0.5);
    if (a < 0.0) d = 1.0;
    float stem = au - 0.028 * (1.0 - t * 0.65);
    d = min(d, stem);
    alpha = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
    lum = 0.85 + 0.3 * hs(vec2(floor(s), sign(u)) + sd * 7.0);
    vein = 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.08, abs(f)));
  } else if (k == 1) {
    // Broad tropical heliconia / arum leaf with tapered tip & herringbone veins
    float wProf = 0.68 * sin(3.14159 * pow(clamp(t, 0.02, 0.99), 0.65)) * (1.0 - 0.25 * t);
    float d = au - max(0.03, wProf);
    alpha = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
    float midrib = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.04, au));
    float sideVein = 1.0 - 0.10 * (1.0 - smoothstep(0.0, 0.12, abs(fract((t - au * 0.45) * 10.0) - 0.5)));
    vein = midrib * sideVein;
  } else {
    // Slender multi-blade savanna grass spray
    float blades = abs(fract(u * 2.5 + 0.5) - 0.5);
    float wBlade = 0.34 * (1.0 - t * 0.72);
    float d = blades - wBlade;
    alpha = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
  }

  if (alpha < 0.46) discard;

  vec3 N = normalize(vNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorld);

  vec3 col;
  if (k == 3) {
    vec3 dryG = mix(vec3(0.24, 0.18, 0.058), vec3(0.18, 0.15, 0.050), vTint);
    vec3 wetG = mix(vec3(0.065, 0.175, 0.038), vec3(0.105, 0.22, 0.052), vTint);
    col = mix(dryG, wetG, uSeason);
  } else if (k == 0) {
    col = mix(vec3(0.036, 0.135, 0.028), vec3(0.082, 0.20, 0.045), vTint);
  } else {
    col = mix(vec3(0.032, 0.11, 0.026), vec3(0.070, 0.165, 0.038), vTint);
  }
  col *= mix(0.45, 1.15, t) * lum * vein;
  col *= (1.0 - uWetSheen * 0.16);

  float fleck = mix(0.45, 1.1, canopyFleck(vWorld.xz));
  float ndl = max(dot(N, L), 0.0);
  float trans = pow(max(dot(-V, L), 0.0), 3.0) * 0.55 * t;
  float wetSpec = pow(max(dot(N, normalize(L + V)), 0.0), 32.0) * uWetSheen * 0.34;
  vec3 lit = col * (uAmbientStr * 0.78 + uLightCol * uDirectStr * fleck * (ndl * 0.75 + trans))
    + uLightCol * wetSpec * uDirectStr
    + col * applyHeadlamp(vWorld, N);

  o = vec4(applyMistAndTone(lit, vWorld), 1.0);
}`;

// 7. Volumetric Diagonal Sun God Rays (ported from mundo_v2/gl/feixes_sol.js)
const RAY_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 iPos; // x, yBase, z, width
layout(location=2) in vec2 iPar; // phase, opacity
uniform mat4 uVP;
uniform vec3 uCamPos;
uniform vec3 uLightDir;
uniform float uTime;
out vec2 vUv;
out float vOp;

void main() {
  vec3 toCam = uCamPos - iPos.xyz;
  float dist = length(toCam);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 sunDir = normalize(vec3(uLightDir.x, max(uLightDir.y, 0.18), uLightDir.z));
  float height = 24.0;
  vec3 w = iPos.xyz + right * (aQ.x * iPos.w) + sunDir * (aQ.y * height);
  float fadeD = (1.0 - smoothstep(26.0, 54.0, dist)) * smoothstep(3.0, 8.5, dist);
  vUv = vec2(aQ.x + 0.5, aQ.y);
  vOp = iPar.y * fadeD * (0.78 + 0.22 * sin(uTime * 0.6 + iPar.x));
  gl_Position = uVP * vec4(w, 1.0);
}`;

const RAY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in float vOp;
out vec4 o;
uniform sampler2D uNoiseTex;
uniform float uTime;
uniform float uExposure;
uniform vec3 uLightCol;
uniform float uStrength;

void main() {
  float edge = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
  float vert = smoothstep(0.0, 0.20, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
  float streak = texture(uNoiseTex, vec2(vUv.x * 1.4 + uTime * 0.012, vUv.y * 0.35 - uTime * 0.016)).g;
  float a = edge * edge * vert * (0.55 + 0.65 * streak) * vOp * uStrength;
  if (a < 0.004) discard;
  vec3 col = mix(vec3(1.0, 0.88, 0.58), vec3(1.0, 0.97, 0.86), vUv.y) * uLightCol * uExposure;
  o = vec4(col, a);
}`;

// 8. Floating Forest Pollen / Humid Mist Motes
const AIR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aSeed;
uniform mat4 uVP;
uniform vec3 uCamPos;
uniform vec2 uWind;
uniform float uTime;
out float vAlpha;

void main() {
  float box = 18.0;
  vec3 drift = vec3(uWind.x * 0.22 + sin(uTime * 0.7 + aSeed.y * 12.0) * 0.35,
                    0.18 * sin(uTime * 0.9 + aSeed.x * 14.0),
                    uWind.y * 0.22 + cos(uTime * 0.6 + aSeed.z * 11.0) * 0.35);
  vec3 p = mod(aSeed * box + drift * uTime - uCamPos + box * 0.5, box) - box * 0.5;
  vec3 w = uCamPos + p;
  float d = length(p);
  vAlpha = (1.0 - smoothstep(box * 0.32, box * 0.5, d)) * smoothstep(1.2, 3.0, d);
  gl_PointSize = clamp(24.0 / max(d, 1.0), 1.5, 4.5);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const AIR_FS = `#version 300 es
precision highp float;
in float vAlpha;
out vec4 o;
uniform vec3 uLightCol;
uniform float uDirectStr;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c);
  if (r2 > 0.25) discard;
  float soft = (1.0 - r2 * 4.0);
  o = vec4(uLightCol * 1.15, soft * vAlpha * 0.28 * clamp(uDirectStr, 0.2, 1.0));
}`;

// 9. Articulated 3D Wildlife
const WILDLIFE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 i0;    // x, y, z, yaw
layout(location=2) in vec4 i1;    // wingAngle, scale, colorId, visible
uniform mat4 uVP;
out vec3 vWorld;
out float vColorId;
out float vWing;
void main() {
  if (i1.w < 0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float span = abs(aPos.x);
  float flap = i1.x * (span * 0.65 + span * span * 0.45);
  vec3 p = vec3(aPos.x, aPos.y + flap, aPos.z) * i1.y;
  float cy = cos(i0.w), sy = sin(i0.w);
  vec3 rot = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 w = i0.xyz + rot;
  vWorld = w;
  vColorId = i1.z;
  vWing = span;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const WILDLIFE_FS = COMMON_GLSL + `
in vec3 vWorld;
in float vColorId;
in float vWing;
out vec4 o;
void main() {
  vec3 col;
  if (vColorId < 0.5) col = mix(vec3(0.85, 0.14, 0.08), vec3(0.12, 0.36, 0.86), smoothstep(0.25, 0.85, vWing));
  else if (vColorId < 1.5) col = mix(vec3(0.95, 0.68, 0.08), vec3(0.06, 0.06, 0.08), smoothstep(0.18, 0.6, vWing));
  else if (vColorId < 2.5) col = vec3(0.26, 0.22, 0.15);
  else col = mix(vec3(0.04, 0.45, 0.98), vec3(0.02, 0.05, 0.16), smoothstep(0.72, 1.0, vWing));

  vec3 lit = col * (uAmbientStr * 0.9 + uDirectStr * 0.88) + col * applyHeadlamp(vWorld, vec3(0.0, 1.0, 0.0));
  o = vec4(applyMistAndTone(lit, vWorld), 1.0);
}`;

// 10. Canopy-Occluded Rain Streaks
const RAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
layout(location=1) in vec3 iSeed;
uniform mat4 uVP;
uniform vec3 uCamPos;
uniform vec2 uWind;
uniform float uTime;
uniform float uBox;
out float vAlpha;
void main() {
  vec3 fall = vec3(uWind.x * 0.45, -10.5, uWind.y * 0.45);
  vec3 p = iSeed * uBox + fall * uTime * (0.85 + fract(iSeed.x * 9.7) * 0.32);
  p = mod(p - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 d = normalize(fall);
  vec3 view = normalize(p + vec3(0.0001));
  vec3 side = normalize(cross(d, view));
  float len = 0.55 + fract(iSeed.z * 11.3) * 0.45;
  vec3 w = uCamPos + p + side * (aQ.x * 0.013) + d * (aQ.y * len);
  float dist = length(p);
  vAlpha = (1.0 - smoothstep(uBox * 0.32, uBox * 0.5, dist)) * smoothstep(0.9, 2.5, dist) * (1.0 - abs(aQ.y - 0.5) * 1.5);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const RAIN_FS = `#version 300 es
precision highp float;
in float vAlpha;
out vec4 o;
uniform float uRainInt;
uniform vec3 uFogCol;
uniform float uExposure;
void main() {
  float a = vAlpha * 0.34 * uRainInt;
  if (a < 0.01) discard;
  vec3 c = mix(vec3(0.78, 0.85, 0.92), uFogCol * 1.15, 0.45) * clamp(uExposure, 0.35, 1.35);
  o = vec4(c, a);
}`;

// ---- Procedural Geometry Builders ----
function createTubeMesh(segs = 8, rings = 6) {
  const pos = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(Math.cos(a), Math.sin(a), t);
    }
  }
  const stride = segs + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const q = j * stride + i;
      idx.push(q, q + 1, q + stride + 1, q, q + stride + 1, q + stride);
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

function createBouquetMesh(numSprays = 10, isFanPalm = false) {
  let seed = isFanPalm ? 7711 : 4409;
  const rng = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  const pos = [], norm = [], uv = [], idx = [];
  const UP = [0, 1, 0];
  const NL = isFanPalm ? 5 : 3;

  for (let s = 0; s < numSprays; s++) {
    const ang = (isFanPalm ? (s / numSprays) : rng()) * Math.PI * 2 + rng() * (isFanPalm ? 0.35 : 0);
    const el = isFanPalm ? (rng() * 0.95 - 0.25) : Math.asin(Math.min(1, rng() * 1.4 - 0.45));
    const r = isFanPalm ? 0.08 * rng() : 0.40 + 0.55 * Math.sqrt(rng());
    const c = [Math.cos(ang) * Math.cos(el) * r, Math.sin(el) * 0.52 * r, Math.sin(ang) * Math.cos(el) * r];

    const sv = isFanPalm ? (-0.3 + rng() * 2.1) : (0.4 + rng() * 0.8);
    const a = norm3([Math.cos(ang) + (rng() - 0.5) * 0.4, (isFanPalm ? 0.85 : 0.28) * sv, Math.sin(ang) + (rng() - 0.5) * 0.4]);
    const sd = rng();
    const L = isFanPalm ? (1.15 + rng() * 0.35) : (0.68 + rng() * 0.32);
    const W = L * (isFanPalm ? 0.85 : 0.56);
    const b = norm3(cross3(a, UP));
    let n = norm3(cross3(b, a));
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];

    const base = isFanPalm ? c : [c[0] - a[0] * L * 0.4, c[1] - a[1] * L * 0.4, c[2] - a[2] * L * 0.4];
    const v0 = pos.length / 3;

    for (let ti = 0; ti < NL; ti++) {
      const t = ti / (NL - 1);
      for (let ui = 0; ui < 3; ui++) {
        const uu = ui - 1;
        const au = Math.abs(uu);
        const drop = L * (isFanPalm ? 0.35 : 0.22) * t * t;
        const fold = W * (isFanPalm ? 0.55 : 0.26) * au;
        const widthScale = isFanPalm ? (t < 0.2 ? 0.06 : t < 0.35 ? 0.25 : 1.0) : 1.0;
        for (let k = 0; k < 3; k++) {
          pos.push(base[k] + a[k] * L * t + b[k] * W * uu * widthScale - n[k] * fold - UP[k] * drop);
        }
        const nn = norm3([n[0] + b[0] * uu * 0.35, n[1] + b[1] * uu * 0.35, n[2] + b[2] * uu * 0.35]);
        norm.push(nn[0], nn[1], nn[2]);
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
  return { pos: new Float32Array(pos), norm: new Float32Array(norm), uv: new Float32Array(uv), idx: new Uint16Array(idx) };
}

function createUnderstorySprayMesh(numFronds = 7) {
  let seed = 8831;
  const rng = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  const pos = [], norm = [], uv = [], idx = [];
  const UP = [0, 1, 0];
  const NL = 4;

  for (let f = 0; f < numFronds; f++) {
    const ang = (f / numFronds) * Math.PI * 2 + (rng() - 0.5) * 0.4;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const L = 0.72 + rng() * 0.38;
    const W = 0.24 + rng() * 0.10;
    const rise = 0.55 + rng() * 0.55;
    const arch = 0.45 + rng() * 0.25;
    const a = norm3([ca, rise, sa]);
    const b = norm3(cross3(a, UP));
    const n = norm3(cross3(b, a));
    const sd = rng();
    const v0 = pos.length / 3;

    for (let ti = 0; ti < NL; ti++) {
      const t = ti / (NL - 1);
      for (let ui = 0; ui < 3; ui++) {
        const uu = ui - 1;
        const au = Math.abs(uu);
        const drop = L * arch * t * t;
        const fold = W * 0.28 * au;
        for (let k = 0; k < 3; k++) {
          pos.push(a[k] * L * t + b[k] * W * uu - n[k] * fold - UP[k] * drop);
        }
        const nn = norm3([n[0] + b[0] * uu * 0.3, n[1] + b[1] * uu * 0.3, n[2] + b[2] * uu * 0.3]);
        norm.push(nn[0], nn[1], nn[2]);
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
  return { pos: new Float32Array(pos), norm: new Float32Array(norm), uv: new Float32Array(uv), idx: new Uint16Array(idx) };
}

function createWildlifeMesh() {
  // Multi-segment articulated wing silhouette (inner wing + swept outer primary + fuselage)
  return new Float32Array([
    // Left inner wing
    0.0, 0.0, 0.32,  -0.48, 0.04, 0.06,  0.0, 0.0, -0.22,
    // Left outer wing
   -0.48, 0.04, 0.06, -1.0, 0.07, -0.22,  0.0, 0.0, -0.22,
    // Right inner wing
    0.0, 0.0, 0.32,   0.0, 0.0, -0.22,   0.48, 0.04, 0.06,
    // Right outer wing
    0.48, 0.04, 0.06, 0.0, 0.0, -0.22,   1.0, 0.07, -0.22,
    // Body + fanned tail
    0.0, 0.0, 0.48,  -0.14, 0.02, -0.52,  0.14, 0.02, -0.52
  ]);
}

export function createFieldRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance', alpha: false });
  if (!gl) throw new Error('WebGL2 is not available on this device');

  const procTex = createProceduralTextures(gl);

  const pSky = createProgram(gl, SKY_VS, SKY_FS);
  const pTerrain = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
  const pWater = createProgram(gl, WATER_VS, WATER_FS);
  const pBranch = createProgram(gl, BRANCH_VS, BRANCH_FS);
  const pTuft = createProgram(gl, TUFT_VS, TUFT_FS);
  const pUnder = createProgram(gl, UNDER_VS, UNDER_FS);
  const pRay = createProgram(gl, RAY_VS, RAY_FS);
  const pAir = createProgram(gl, AIR_VS, AIR_FS);
  const pWild = createProgram(gl, WILDLIFE_VS, WILDLIFE_FS);
  const pRain = createProgram(gl, RAIN_VS, RAIN_FS);

  const skyVao = gl.createVertexArray();
  const satTex = gl.createTexture();
  let hasSat = 0;

  let terrainVao = null, terrainIdxCount = 0;
  let waterVao = null, waterIdxCount = 0;

  // 1. Curved Branch VAO
  const tubeGeo = createTubeMesh(6, 4);
  const branchVao = gl.createVertexArray();
  const branchInstBuf = gl.createBuffer();
  let branchCount = 0;
  {
    gl.bindVertexArray(branchVao);
    const bp = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bp);
    gl.bufferData(gl.ARRAY_BUFFER, tubeGeo.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const bi = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tubeGeo.idx, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, branchInstBuf);
    for (let l = 0; l < 4; l++) {
      gl.enableVertexAttribArray(1 + l);
      gl.vertexAttribPointer(1 + l, 4, gl.FLOAT, false, 64, l * 16);
      gl.vertexAttribDivisor(1 + l, 1);
    }
    gl.bindVertexArray(null);
  }

  // 2. Analytic Leaf Bouquet VAOs (Hardwood Canopy Tufts + Buriti Fan-Palm Crowns)
  function makeUvInstancedVao(geo, instBuf) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bPos);
    gl.bufferData(gl.ARRAY_BUFFER, geo.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const bNorm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bNorm);
    gl.bufferData(gl.ARRAY_BUFFER, geo.norm, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const bUv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bUv);
    gl.bufferData(gl.ARRAY_BUFFER, geo.uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    const bIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    return { vao, idxCount: geo.idx.length };
  }

  const canopyInstBuf = gl.createBuffer();
  let canopyTuftCount = 0;
  const canopyMesh = makeUvInstancedVao(createBouquetMesh(10, false), canopyInstBuf);

  const palmInstBuf = gl.createBuffer();
  let palmTuftCount = 0;
  const palmMesh = makeUvInstancedVao(createBouquetMesh(16, true), palmInstBuf);

  const underInstBuf = gl.createBuffer();
  let underCount = 0;
  const underMesh = makeUvInstancedVao(createUnderstorySprayMesh(7), underInstBuf);

  // 3. God Rays VAO
  const rayVao = gl.createVertexArray();
  const rayInstBuf = gl.createBuffer();
  let godRayCount = 0;
  {
    gl.bindVertexArray(rayVao);
    const quad = new Float32Array([-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 0, 0.5, 1, -0.5, 1]);
    const bq = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bq);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, rayInstBuf);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  // 4. Air Motes VAO
  const AIR_COUNT = 160;
  const airVao = gl.createVertexArray();
  {
    gl.bindVertexArray(airVao);
    const seeds = new Float32Array(AIR_COUNT * 3);
    let s = 314159;
    for (let i = 0; i < seeds.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; seeds[i] = s / 0x7fffffff; }
    const ba = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ba);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  // 5. Wildlife VAO
  const wildVao = gl.createVertexArray();
  const wildInstBuf = gl.createBuffer();
  const wildVerts = createWildlifeMesh();
  {
    gl.bindVertexArray(wildVao);
    const bp = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bp);
    gl.bufferData(gl.ARRAY_BUFFER, wildVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, wildInstBuf);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  // 6. Rain VAO
  const MAX_RAIN = 4500;
  const rainVao = gl.createVertexArray();
  {
    gl.bindVertexArray(rainVao);
    const quad = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);
    const bq = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bq);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const seeds = new Float32Array(MAX_RAIN * 3);
    let s = 202612;
    for (let i = 0; i < seeds.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; seeds[i] = s / 0x7fffffff; }
    const bs = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bs);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  function uploadField(field) {
    gl.bindTexture(gl.TEXTURE_2D, satTex);
    if (field.corImg) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, field.corImg);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      hasSat = 1;
    } else {
      hasSat = 0;
    }

    const nr = field.nr;
    const verts = new Float32Array(nr * nr * 10);
    const waterVerts = new Float32Array(nr * nr * 5);

    for (let j = 0; j < nr; j++) {
      const wz = j * field.pr - field.half;
      const v = j / (nr - 1);
      for (let i = 0; i < nr; i++) {
        const wx = i * field.pr - field.half;
        const u = i / (nr - 1);
        const idx = j * nr + i;
        const wy = field.groundM[idx];
        const norm = field.slopeAndNormal(wx, wz);
        const wet = field.hydro.wetness[idx];
        const can = Math.min(1, field.canopyM[idx] / 18.0);
        const streamProx = field.hydro.distToStream[idx] < 22 ? (1 - field.hydro.distToStream[idx] / 22) : 0;

        const o = idx * 10;
        verts[o] = wx; verts[o + 1] = wy; verts[o + 2] = wz;
        verts[o + 3] = norm.nx; verts[o + 4] = norm.ny; verts[o + 5] = norm.nz;
        verts[o + 6] = u; verts[o + 7] = v; verts[o + 8] = wet; verts[o + 9] = can;

        const wo = idx * 5;
        waterVerts[wo] = wx;
        waterVerts[wo + 1] = wy + (streamProx > 0.35 ? 0.25 : -0.55);
        waterVerts[wo + 2] = wz;
        waterVerts[wo + 3] = wet;
        waterVerts[wo + 4] = streamProx;
      }
    }

    const indices = new Uint32Array((nr - 1) * (nr - 1) * 6);
    let k = 0;
    for (let j = 0; j < nr - 1; j++) {
      for (let i = 0; i < nr - 1; i++) {
        const a = j * nr + i, b = a + 1, c = a + nr, d = c + 1;
        indices[k++] = a; indices[k++] = c; indices[k++] = b;
        indices[k++] = b; indices[k++] = c; indices[k++] = d;
      }
    }

    if (terrainVao) gl.deleteVertexArray(terrainVao);
    terrainVao = gl.createVertexArray();
    gl.bindVertexArray(terrainVao);
    const tb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    const tib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    terrainIdxCount = indices.length;

    if (waterVao) gl.deleteVertexArray(waterVao);
    waterVao = gl.createVertexArray();
    gl.bindVertexArray(waterVao);
    const wb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wb);
    gl.bufferData(gl.ARRAY_BUFFER, waterVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tib);
    waterIdxCount = indices.length;
    gl.bindVertexArray(null);
  }

  function uploadStrata(strata) {
    branchCount = strata.branchCount;
    gl.bindBuffer(gl.ARRAY_BUFFER, branchInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strata.branches, gl.STATIC_DRAW);

    canopyTuftCount = strata.canopyTuftCount;
    gl.bindBuffer(gl.ARRAY_BUFFER, canopyInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strata.canopyTufts, gl.STATIC_DRAW);

    palmTuftCount = strata.palmTuftCount;
    gl.bindBuffer(gl.ARRAY_BUFFER, palmInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strata.palmTufts, gl.STATIC_DRAW);

    underCount = strata.underCount;
    gl.bindBuffer(gl.ARRAY_BUFFER, underInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strata.understory, gl.STATIC_DRAW);

    godRayCount = strata.godRayCount;
    if (godRayCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, rayInstBuf);
      gl.bufferData(gl.ARRAY_BUFFER, strata.godRays, gl.STATIC_DRAW);
    }
  }

  const proj = new Float32Array(16);
  const vp = new Float32Array(16);
  let stats = { draws: 0, tris: 0, width: 1, height: 1 };

  function resize(dprMax = 1.5) {
    const dpr = Math.min(window.devicePixelRatio || 1, dprMax);
    const w = Math.max(2, Math.round(window.innerWidth * dpr));
    const h = Math.max(2, Math.round(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    stats.width = w;
    stats.height = h;
  }

  function bindCommonUniforms(prog, eye, camAxes, envState, atmo) {
    const u = prog.u;
    if (u.uNoiseTex) gl.uniform1i(u.uNoiseTex, 1);
    if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, vp);
    if (u.uCamPos) gl.uniform3f(u.uCamPos, eye[0], eye[1], eye[2]);
    if (u.uCamFwd) gl.uniform3f(u.uCamFwd, camAxes.forward[0], camAxes.forward[1], camAxes.forward[2]);
    if (u.uLightDir) gl.uniform3f(u.uLightDir, atmo.lightDir[0], atmo.lightDir[1], atmo.lightDir[2]);
    if (u.uLightCol) gl.uniform3f(u.uLightCol, atmo.lightColor[0], atmo.lightColor[1], atmo.lightColor[2]);
    if (u.uDirectStr) gl.uniform1f(u.uDirectStr, atmo.directStrength);
    if (u.uAmbientStr) gl.uniform1f(u.uAmbientStr, atmo.ambientStrength);
    if (u.uZenith) gl.uniform3f(u.uZenith, atmo.zenith[0], atmo.zenith[1], atmo.zenith[2]);
    if (u.uHorizon) gl.uniform3f(u.uHorizon, atmo.horizon[0], atmo.horizon[1], atmo.horizon[2]);
    if (u.uFogCol) gl.uniform3f(u.uFogCol, atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2]);
    if (u.uFogHalf) gl.uniform1f(u.uFogHalf, atmo.fogHalfDist);
    if (u.uMistH) gl.uniform1f(u.uMistH, atmo.mistLayerHeight);
    if (u.uHumidity) gl.uniform1f(u.uHumidity, envState.humidity);
    if (u.uExposure) gl.uniform1f(u.uExposure, atmo.exposure);
    if (u.uHeadlamp) gl.uniform1f(u.uHeadlamp, envState.headlampOn ? 1.0 : 0.0);
    if (u.uWetSheen) gl.uniform1f(u.uWetSheen, atmo.wetSheen);
    if (u.uSeason) gl.uniform1f(u.uSeason, envState.seasonIndex);
    if (u.uTime) gl.uniform1f(u.uTime, envState.simTimeS);
  }

  function render({ envState, atmo, loco, wildlife }) {
    const w = canvas.width, h = canvas.height;
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    const fov = 62 * Math.PI / 180;
    const aspect = w / Math.max(1, h);
    perspective(proj, fov, aspect, 0.25, 2800);

    const sy = Math.sin(loco.yaw), cy = Math.cos(loco.yaw);
    const eye = [loco.x + cy * loco.bobX, loco.y + loco.bobY, loco.z - sy * loco.bobX];
    const camAxes = buildViewProj(vp, proj, eye, loco.yaw, loco.pitch, loco.roll);

    // Bind global procedural textures once per frame
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, procTex.noiseTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, procTex.barkTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, procTex.litterTex);

    gl.clearColor(atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let draws = 0, tris = 0;

    // 1. Terrain
    if (terrainVao) {
      gl.useProgram(pTerrain.p);
      bindCommonUniforms(pTerrain, eye, camAxes, envState, atmo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, satTex);
      gl.uniform1i(pTerrain.u.uSatTex, 0);
      gl.uniform1i(pTerrain.u.uLitterTex, 3);
      gl.uniform1f(pTerrain.u.uHasSat, hasSat);
      gl.uniform1f(pTerrain.u.uRainAcc, envState.rainAccumulation);
      gl.bindVertexArray(terrainVao);
      gl.drawElements(gl.TRIANGLES, terrainIdxCount, gl.UNSIGNED_INT, 0);
      draws++; tris += terrainIdxCount / 3;
    }

    // 2. Curved Bézier Tree Trunks, Boughs & Flared Buttress Roots
    if (branchCount > 0) {
      gl.useProgram(pBranch.p);
      bindCommonUniforms(pBranch, eye, camAxes, envState, atmo);
      gl.uniform1i(pBranch.u.uBarkTex, 2);
      gl.uniform2f(pBranch.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.bindVertexArray(branchVao);
      gl.drawElementsInstanced(gl.TRIANGLES, tubeGeo.idx.length, gl.UNSIGNED_SHORT, 0, branchCount);
      draws++; tris += (tubeGeo.idx.length / 3) * branchCount;
    }

    // 3. Analytic Leaf-Carved 3D Hardwood Canopy Tufts
    if (canopyTuftCount > 0) {
      gl.useProgram(pTuft.p);
      bindCommonUniforms(pTuft, eye, camAxes, envState, atmo);
      gl.uniform2f(pTuft.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.bindVertexArray(canopyMesh.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, canopyMesh.idxCount, gl.UNSIGNED_SHORT, 0, canopyTuftCount);
      draws++; tris += (canopyMesh.idxCount / 3) * canopyTuftCount;
    }

    // 4. Analytic Buriti Fan-Palm Crowns
    if (palmTuftCount > 0) {
      gl.useProgram(pTuft.p);
      bindCommonUniforms(pTuft, eye, camAxes, envState, atmo);
      gl.uniform2f(pTuft.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.bindVertexArray(palmMesh.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, palmMesh.idxCount, gl.UNSIGNED_SHORT, 0, palmTuftCount);
      draws++; tris += (palmMesh.idxCount / 3) * palmTuftCount;
    }

    // 5. Interactive Botanical Understory (Package A push + Package B wind)
    if (underCount > 0) {
      gl.useProgram(pUnder.p);
      bindCommonUniforms(pUnder, eye, camAxes, envState, atmo);
      gl.uniform2f(pUnder.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.uniform3f(pUnder.u.uPlayerPos, loco.x, loco.groundY, loco.z);
      gl.uniform2f(pUnder.u.uPlayerVel, loco.vx, loco.vz);
      gl.uniform1f(pUnder.u.uPushRadius, loco.pushRadius + 0.25);
      gl.uniform1f(pUnder.u.uPushEnabled, envState.foliagePushEnabled ? 1.0 : 0.0);
      gl.bindVertexArray(underMesh.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, underMesh.idxCount, gl.UNSIGNED_SHORT, 0, underCount);
      draws++; tris += (underMesh.idxCount / 3) * underCount;
    }

    // 6. Articulated 3D Wildlife
    if (wildlife && wildlife.count > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, wildInstBuf);
      gl.bufferData(gl.ARRAY_BUFFER, wildlife.gpuBuffer, gl.DYNAMIC_DRAW);
      gl.useProgram(pWild.p);
      bindCommonUniforms(pWild, eye, camAxes, envState, atmo);
      gl.bindVertexArray(wildVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, wildVerts.length / 3, wildlife.count);
      draws++; tris += (wildVerts.length / 9) * wildlife.count;
    }

    // 7. Sky Dome
    gl.depthMask(false);
    gl.useProgram(pSky.p);
    gl.uniform1i(pSky.u.uNoiseTex, 1);
    gl.uniform3f(pSky.u.uCamFwd, camAxes.forward[0], camAxes.forward[1], camAxes.forward[2]);
    gl.uniform3f(pSky.u.uCamRight, camAxes.right[0], camAxes.right[1], camAxes.right[2]);
    gl.uniform3f(pSky.u.uCamUp, camAxes.up[0], camAxes.up[1], camAxes.up[2]);
    gl.uniform1f(pSky.u.uTanY, Math.tan(fov * 0.5));
    gl.uniform1f(pSky.u.uAspect, aspect);
    gl.uniform3f(pSky.u.uLightDir, atmo.lightDir[0], atmo.lightDir[1], atmo.lightDir[2]);
    gl.uniform3f(pSky.u.uLightCol, atmo.lightColor[0], atmo.lightColor[1], atmo.lightColor[2]);
    gl.uniform3f(pSky.u.uZenith, atmo.zenith[0], atmo.zenith[1], atmo.zenith[2]);
    gl.uniform3f(pSky.u.uHorizon, atmo.horizon[0], atmo.horizon[1], atmo.horizon[2]);
    gl.uniform1f(pSky.u.uStarVis, atmo.starVisibility);
    gl.uniform1f(pSky.u.uCloudCover, envState.cloudCover);
    gl.uniform1f(pSky.u.uTime, envState.simTimeS);
    gl.uniform1f(pSky.u.uExposure, atmo.exposure);
    gl.uniform1f(pSky.u.uIsNight, atmo.isNight ? 1.0 : 0.0);
    gl.bindVertexArray(skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    draws++; tris += 1;

    // 8. Transparent Flooded Igarapé Water
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (waterVao) {
      gl.useProgram(pWater.p);
      bindCommonUniforms(pWater, eye, camAxes, envState, atmo);
      const lift = (envState.waterTableOffsetM || 0) * 0.62 + envState.rainAccumulation * 0.22;
      gl.uniform1f(pWater.u.uWaterLift, lift);
      gl.uniform1f(pWater.u.uRainMmH, envState.rainMmH);
      gl.bindVertexArray(waterVao);
      gl.drawElements(gl.TRIANGLES, waterIdxCount, gl.UNSIGNED_INT, 0);
      draws++; tris += waterIdxCount / 3;
    }

    // 9. Volumetric Sun God Rays (additive, active in sunlit forest/edge)
    if (godRayCount > 0 && !atmo.isNight && envState.cloudCover < 0.85 && atmo.sunElevDeg > 6 && loco.agl < 35) {
      const rayStr = (1 - envState.cloudCover * 0.8) * Math.min(1, atmo.sunElevDeg / 18) * (0.45 + 0.55 * atmo.humidityHaze);
      if (rayStr > 0.05) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(pRay.p);
        gl.uniform1i(pRay.u.uNoiseTex, 1);
        gl.uniformMatrix4fv(pRay.u.uVP, false, vp);
        gl.uniform3f(pRay.u.uCamPos, eye[0], eye[1], eye[2]);
        gl.uniform3f(pRay.u.uLightDir, atmo.lightDir[0], atmo.lightDir[1], atmo.lightDir[2]);
        gl.uniform1f(pRay.u.uTime, envState.simTimeS);
        gl.uniform1f(pRay.u.uExposure, atmo.exposure);
        gl.uniform3f(pRay.u.uLightCol, atmo.lightColor[0], atmo.lightColor[1], atmo.lightColor[2]);
        gl.uniform1f(pRay.u.uStrength, rayStr);
        gl.bindVertexArray(rayVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, godRayCount);
        draws++; tris += godRayCount * 2;
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    // 10. Floating Sunlit Pollen / Forest Air Motes
    if (atmo.directStrength > 0.12 && loco.agl < 25) {
      gl.useProgram(pAir.p);
      gl.uniformMatrix4fv(pAir.u.uVP, false, vp);
      gl.uniform3f(pAir.u.uCamPos, eye[0], eye[1], eye[2]);
      gl.uniform2f(pAir.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.uniform1f(pAir.u.uTime, envState.simTimeS);
      gl.uniform3f(pAir.u.uLightCol, atmo.lightColor[0], atmo.lightColor[1], atmo.lightColor[2]);
      gl.uniform1f(pAir.u.uDirectStr, atmo.directStrength);
      gl.bindVertexArray(airVao);
      gl.drawArrays(gl.POINTS, 0, AIR_COUNT);
      draws++;
    }

    // 11. Canopy-Occluded Tropical Rain Streaks
    if (atmo.localRainVisible > 0.12) {
      const rainInt = Math.min(1, atmo.localRainVisible / 12);
      const nDrops = Math.round(MAX_RAIN * (0.22 + 0.78 * rainInt));
      gl.useProgram(pRain.p);
      gl.uniformMatrix4fv(pRain.u.uVP, false, vp);
      gl.uniform3f(pRain.u.uCamPos, eye[0], eye[1], eye[2]);
      gl.uniform2f(pRain.u.uWind, atmo.windVec[0], atmo.windVec[1]);
      gl.uniform1f(pRain.u.uTime, envState.simTimeS);
      gl.uniform1f(pRain.u.uBox, 36.0);
      gl.uniform1f(pRain.u.uRainInt, 0.55 + 0.45 * rainInt);
      gl.uniform3f(pRain.u.uFogCol, atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2]);
      gl.uniform1f(pRain.u.uExposure, atmo.exposure);
      gl.bindVertexArray(rainVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nDrops);
      draws++; tris += nDrops * 2;
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);

    stats.draws = draws;
    stats.tris = Math.round(tris);
    return stats;
  }

  return {
    resize,
    uploadField,
    uploadStrata,
    render,
    getStats: () => stats
  };
}
