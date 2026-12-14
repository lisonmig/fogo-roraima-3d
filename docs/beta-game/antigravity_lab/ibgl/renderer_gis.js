/* ibgl/renderer_gis.js — WebGL2 3D GIS & Botanical Roraima Renderer for IBGL-OPS & IBGL-SANDBOX
   - 201x201 Bare-Earth DEM with Sentinel-2 10m + CBERS-4A 2m orthorectified fusion
   - Dynamic 201x201 GIS Data Overlay + subtle non-streaking topographic contours + dappled forest sun-flecks
   - Grounded 10m 3D CHM canopy volume aligned 1:1 with uVertExag + smooth IGN dither handoff to 3D trees
   - 5 Botanical Real-Time Shaders (from Antigravity Lab / Fogo em Roraima):
     1. Quadratic-Bézier curved tree trunks, sapopema buttresses, braided Apuí roots & curved Açaí/Inajá/Buriti palm stems
     2. 3D Arched/Pleated Bouquet Tufts with exact mathematical SDF botanical leaflets in FS (pinada, palmada, leque)
     3. Real 3D Multi-Stem Understory Meshes (Amazonian ferns, dwarf palms, broadleaf herbs) w/ player push-bending
     4. 4x4m Savanna / Vereda Curved Bunchgrass Carpet Tiles (`capim_campo`) melting seamlessly into terrain imagery
     5. Volumetric Forest Sunbeams (additive God Rays inside shaded rainforest)
   - Vision 1 (Photoreal) & Vision 2 (Tactical Command) + Optical NVG/FLIR + Exact Terrain/Canopy Raycasting
   - Clean GPU buffer lifecycle (zero VRAM leaks on terrain switch) */

import { createProceduralTextures } from './textures_proc.js';
import {
  buildBezierTubeMesh,
  buildCrownTuftMeshes,
  buildUnderstoryPlantMeshes,
  buildGrassTileMeshes
} from './biome_trees.js';
import { isMobileDevice } from './mobile_touch.js';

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
    throw new Error('Program link failed:\n' + gl.getProgramInfoLog(prog));
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const u = {};
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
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

function buildViewProj(out, proj, eye, yaw, pitch, roll = 0) {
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

  const v = [rx, ux, -fx, 0, ry, uy, -fy, 0, rz, uz, -fz, 0, tx, ty, tz, 1];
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
uniform float uExposure;
uniform float uHeadlamp;
uniform float uOpticalMode; // 0=standard, 1=NVG green, 2=FLIR thermal
uniform float uVisualGrade; // 0=Photoreal, 1=Tactical Command
uniform float uTime;
uniform float uMistHeight;
uniform float uMistDensity;

float ign(vec2 fc) {
  return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
}

float canopyFlecks(vec2 xz) {
  vec4 f = fract(vec4(xz * 0.36, xz.x * 0.36 - 2.0 * xz.y * 0.36, 2.0 * xz.x * 0.36 + xz.y * 0.36)) - 0.5;
  vec4 g = 1.0 - 4.0 * f * f;
  return smoothstep(0.28, 0.76, g.x * g.y * 0.62 + g.z * g.w * 0.52);
}

vec3 applyHeadlamp(vec3 worldPos, vec3 N) {
  if (uHeadlamp < 0.5) return vec3(0.0);
  vec3 toFrag = worldPos - uCamPos;
  float dist = length(toFrag);
  vec3 dir = toFrag / max(dist, 0.001);
  float cone = smoothstep(0.84, 0.968, dot(dir, uCamFwd));
  float atten = 1.0 / (1.0 + 0.008 * dist * dist);
  float ndl = max(dot(N, -dir), 0.15);
  return vec3(1.0, 0.94, 0.80) * cone * atten * ndl * 4.2;
}

vec3 postProcess(vec3 col, vec3 worldPos, float thermalHeat) {
  vec3 toFrag = worldPos - uCamPos;
  float dist = length(toFrag);
  float fogF = (1.0 - exp(-max(0.0, dist - 20.0) * 0.693 / max(240.0, uFogHalf))) * smoothstep(10.0, 45.0, dist);
  vec3 c = mix(col, uFogCol, clamp(fogF, 0.0, uVisualGrade > 0.5 ? 0.52 : 0.88));

  if (uVisualGrade < 0.5 && uOpticalMode < 0.5) {
    vec3 ray = toFrag / max(dist, 0.001);
    float sunAlign = pow(max(dot(ray, normalize(uLightDir)), 0.0), 6.0);
    c += uLightCol * (sunAlign * 0.08 * fogF * uDirectStr);

    if (uMistDensity > 0.01) {
      float hBelow = clamp((uMistHeight - worldPos.y) / max(8.0, uMistHeight * 0.65), 0.0, 1.0);
      float vapor = 0.62 + 0.38 * texture(uNoiseTex, worldPos.xz * 0.0045 + vec2(uTime * 0.004, -uTime * 0.0025)).g;
      float dRamp = smoothstep(14.0, 145.0, dist) * (1.0 - exp(-dist * 0.0065));
      float mistF = clamp(hBelow * hBelow * vapor * dRamp * uMistDensity * 0.72, 0.0, 0.78);
      vec3 mistCol = mix(uFogCol, uLightCol * 0.92, 0.22 * uDirectStr);
      c = mix(c, mistCol, mistF);
    }
  }

  c *= uExposure;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  c = pow(c, vec3(0.4545));

  if (uOpticalMode > 0.5 && uOpticalMode < 1.5) {
    float lum = clamp(dot(c, vec3(0.28, 0.62, 0.10)) * 2.1 + 0.06, 0.0, 1.0);
    float grain = fract(sin(dot(gl_FragCoord.xy + uTime * 37.0, vec2(12.9898, 78.233))) * 43758.5453) * 0.06;
    c = vec3(0.06, 0.95, 0.24) * clamp(lum + grain - fogF * 0.35, 0.0, 1.0);
  } else if (uOpticalMode >= 1.5) {
    float l = clamp(dot(c, vec3(0.3, 0.55, 0.15)) * 0.45 + thermalHeat * 0.65 - fogF * 0.25, 0.04, 1.0);
    c = vec3(l * 0.96, l * 0.98, l * 1.02);
  }
  return c;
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
uniform float uOpticalMode;

void main() {
  vec3 dir = normalize(uCamFwd + uCamRight * (vNdc.x * uTanY * uAspect) + uCamUp * (vNdc.y * uTanY));
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, pow(up, 0.55));
  float ld = max(dot(dir, normalize(uLightDir)), 0.0);
  sky += uLightCol * (pow(ld, 14.0) * 0.45 * (1.0 - uCloudCover * 0.7));

  if (dir.y > 0.02) {
    vec2 cuv = dir.xz / (dir.y + 0.18) * 0.30 + vec2(uTime * 0.003, -uTime * 0.002);
    float n = texture(uNoiseTex, cuv).g * 0.7 + texture(uNoiseTex, cuv * 2.3).r * 0.3;
    float cl = smoothstep(0.82 - uCloudCover * 0.65, 0.96 - uCloudCover * 0.3, n);
    vec3 clCol = mix(uHorizon * 0.92, vec3(0.92, 0.94, 0.96) * max(0.10, 1.0 - uIsNight * 0.88), 0.5);
    sky = mix(sky, clCol, cl * smoothstep(0.02, 0.25, dir.y) * (0.3 + 0.6 * uCloudCover));
  }

  vec3 c = clamp((sky * uExposure * (2.51 * sky * uExposure + 0.03)) / (sky * uExposure * (2.43 * sky * uExposure + 0.59) + 0.14), 0.0, 1.0);
  c = pow(c, vec3(0.4545));
  if (uOpticalMode > 0.5 && uOpticalMode < 1.5) c = vec3(0.02, 0.28, 0.07) * (0.4 + dot(c, vec3(0.4)));
  else if (uOpticalMode >= 1.5) c = vec3(0.08, 0.09, 0.11);
  o = vec4(c, 1.0);
}`;

// 2. GIS Terrain Shader (Dappled Rainforest Floor Shade + Savanna Soil + Clean Anti-Aliased Contours + Tactical Grade)
const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;  // x, yRel, z
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aAttr; // u, v, wetness, canopy
uniform mat4 uVP;
uniform float uVertExag;
out vec3 vWorld;
out vec3 vNorm;
out vec4 vAttr;
out float vElevASL;
uniform float uBaseM;

void main() {
  vec3 w = vec3(aPos.x, aPos.y * uVertExag, aPos.z);
  vWorld = w;
  vNorm = normalize(vec3(aNorm.x * uVertExag, aNorm.y, aNorm.z * uVertExag));
  vAttr = aAttr;
  vElevASL = uBaseM + aPos.y;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const TERRAIN_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec4 vAttr;
in float vElevASL;
out vec4 o;
uniform sampler2D uSatTex;
uniform sampler2D uCbersTex;
uniform sampler2D uOverlayTex;
uniform sampler2D uLitterTex;
uniform float uHasSat;
uniform float uHasCbers;
uniform float uOverlayAlpha;
uniform float uShowContours;
uniform float uShowGrid;
uniform float uShowCbersFootprint;
uniform float uRainAcc;
uniform float uRainMmH;
uniform float uWetSheen;
uniform float uSeason;
uniform float uGridStep;
uniform float uContourStep;

void main() {
  vec3 N = normalize(vNorm);
  vec2 uv = vAttr.xy;
  vec3 sat = uHasSat > 0.5 ? texture(uSatTex, uv).rgb : vec3(0.22, 0.26, 0.16);

  if (uHasCbers > 0.5) {
    vec2 cuv = (vWorld.xz + 800.0) / 1600.0;
    if (cuv.x > 0.002 && cuv.x < 0.998 && cuv.y > 0.002 && cuv.y < 0.998) {
      vec3 cb = texture(uCbersTex, cuv).rgb;
      float edge = smoothstep(0.0, 0.02, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)));
      sat = mix(sat, cb, edge);
    }
  }
  vec3 albedo = pow(max(sat, vec3(0.002)), vec3(2.1));

  // Close-range tropical leaf litter under canopy & sandy lateritic savanna soil in clearings
  float camDist = length(vWorld - uCamPos);
  float microFade = (1.0 - smoothstep(24.0, 140.0, camDist)) * (1.0 - uVisualGrade * 0.55);
  float underForest = smoothstep(0.18, 0.65, vAttr.w);
  if (microFade > 0.01) {
    vec3 litTex = pow(max(texture(uLitterTex, vWorld.xz * 0.28).rgb, vec3(0.01)), vec3(2.1));
    float fNoise = texture(uNoiseTex, vWorld.xz * 0.09).r;
    vec3 soilOpen = mix(vec3(0.14, 0.11, 0.065), albedo * 1.15, 0.55);
    vec3 floorCol = mix(soilOpen, litTex * 1.12, 0.45 + 0.45 * underForest);
    albedo = mix(albedo, floorCol * (0.85 + 0.30 * fNoise), microFade * (0.62 + 0.26 * underForest));
  }

  // Vision 2 (Tactical Command): clean muted slate terrain (never pitch-black) so overlays & contours read sharply
  if (uVisualGrade > 0.5) {
    float lum = dot(albedo, vec3(0.299, 0.587, 0.114));
    albedo = mix(albedo * 0.62, vec3(lum * 0.52 + 0.045, lum * 0.58 + 0.055, lum * 0.54 + 0.05), 0.65);
  }

  float soilWet = clamp(vAttr.z * (0.55 + 0.55 * uSeason) + uRainAcc * 0.35 + uWetSheen * 0.2, 0.0, 1.0);
  albedo *= (1.0 - soilWet * (uVisualGrade > 0.5 ? 0.16 : 0.28));

  vec4 ov = texture(uOverlayTex, uv);
  if (uOverlayAlpha > 0.01 && ov.a > 0.01) {
    vec3 ovLin = pow(max(ov.rgb, vec3(0.001)), vec3(2.1));
    float ovW = uVisualGrade > 0.5 ? clamp(ov.a * max(uOverlayAlpha, 0.72), 0.0, 0.86) : (ov.a * uOverlayAlpha);
    albedo = mix(albedo, ovLin, ovW);
  }

  // Directional NOAA hillshade + dappled rainforest canopy light flecks when near/under trees
  vec3 L = normalize(uLightDir);
  float ndl = max(dot(N, L), 0.0);
  float hill = 0.42 + 0.58 * ndl;
  float shadeMask = underForest * (1.0 - smoothstep(45.0, 220.0, camDist)) * (1.0 - uVisualGrade);
  if (shadeMask > 0.01) {
    vec2 sunProj = vWorld.xz + L.xz * 12.0 + vec2(sin(uTime * 0.16), cos(uTime * 0.13)) * 0.6;
    float dapple = mix(0.28, 1.0, canopyFlecks(sunProj) * (0.45 + 0.55 * texture(uNoiseTex, sunProj * 0.045).r));
    hill *= mix(1.0, dapple, shadeMask * 0.72);
  }

  vec3 V = normalize(uCamPos - vWorld);
  float puddleMask = 0.0;
  if (uVisualGrade < 0.5 && camDist < 165.0) {
    float pn = texture(uNoiseTex, vWorld.xz * 0.065).g * 0.65 + texture(uNoiseTex, vWorld.xz * 0.19).r * 0.35;
    float wetDrive = clamp(soilWet + uWetSheen * 0.55 + min(0.35, uRainMmH * 0.025), 0.0, 1.35);
    puddleMask = smoothstep(0.62 - wetDrive * 0.24, 0.76 - wetDrive * 0.16, pn)
      * smoothstep(0.91, 0.985, N.y)
      * smoothstep(0.32, 0.72, wetDrive)
      * (1.0 - smoothstep(95.0, 165.0, camDist));
  }
  albedo *= mix(1.0, 0.44, puddleMask);

  vec3 pN = N;
  if (puddleMask > 0.02) {
    vec2 rip = (texture(uNoiseTex, vWorld.xz * 0.45 + vec2(uTime * 0.22, -uTime * 0.18)).rg - 0.5) * (0.04 + min(0.14, uRainMmH * 0.012));
    pN = normalize(mix(N, normalize(vec3(rip.x, 1.0, rip.y)), puddleMask));
  }

  vec3 H = normalize(L + V);
  float spec = pow(max(dot(pN, H), 0.0), 48.0) * (soilWet * 0.45 + uWetSheen * 0.35) * (1.0 - uVisualGrade * 0.7);

  vec3 lit = albedo * (uAmbientStr * 0.74 + uLightCol * uDirectStr * hill * 1.15)
    + uLightCol * spec * uDirectStr * 0.45
    + albedo * applyHeadlamp(vWorld, pN);

  if (puddleMask > 0.01) {
    vec3 reflCol = mix(uHorizon, uZenith, 0.35) * (0.22 + 0.52 * uDirectStr + 0.38 * uAmbientStr);
    float pFres = pow(1.0 - max(dot(pN, V), 0.0), 4.0);
    float pSpec = pow(max(dot(pN, H), 0.0), 96.0) * puddleMask * uDirectStr * 0.85;
    lit = mix(lit, reflCol, puddleMask * clamp(0.18 + pFres * 0.66, 0.0, 0.78)) + uLightCol * pSpec;
  }

  // Subtle topographic contours attenuated cleanly at grazing angles so flat savanna never streaks
  float grazeFade = clamp(1.0 - smoothstep(0.5, 4.5, length(fwidth(vWorld.xz))), 0.0, 1.0);
  float cInv = 1.0 / max(1.0, uContourStep);
  if (uShowContours > 0.5 && grazeFade > 0.05) {
    float f10 = abs(fract(vElevASL * cInv - 0.5) - 0.5) / max(fwidth(vElevASL * cInv), 0.018);
    float line10 = (1.0 - smoothstep(0.0, 1.45, f10)) * grazeFade;
    lit = mix(lit, uVisualGrade > 0.5 ? vec3(0.88, 0.65, 0.25) : vec3(0.025, 0.022, 0.015), line10 * (uVisualGrade > 0.5 ? 0.34 : 0.28));
  }

  // Subtle tactical grid faded cleanly at distance
  float gStep = max(10.0, uGridStep);
  if (uShowGrid > 0.5 && grazeFade > 0.05) {
    vec2 g = abs(fract(vWorld.xz / gStep - 0.5) - 0.5) / max(fwidth(vWorld.xz / gStep), 0.002);
    float gLine = (1.0 - smoothstep(0.0, 1.35, min(g.x, g.y))) * grazeFade;
    lit = mix(lit, uVisualGrade > 0.5 ? vec3(0.26, 0.78, 0.74) : vec3(0.28, 0.62, 0.78), gLine * (uVisualGrade > 0.5 ? 0.32 : 0.24));
  }

  if (uShowCbersFootprint > 0.5) {
    float bx = abs(abs(vWorld.x) - 800.0), bz = abs(abs(vWorld.z) - 800.0);
    float onBox = (abs(vWorld.x) <= 804.0 && abs(vWorld.z) <= 804.0) ? min(bx, bz) : 99.0;
    float fw = max(length(fwidth(vWorld.xz)), 1.0);
    float bLine = 1.0 - smoothstep(0.0, fw * 1.4, onBox);
    lit = mix(lit, vec3(0.35, 0.85, 1.0), bLine * 0.45);
  }

  float thermal = clamp((1.0 - vAttr.w) * 0.55 + (1.0 - soilWet) * 0.45, 0.05, 1.0);
  o = vec4(postProcess(lit, vWorld, thermal), 1.0);
}`;

// 3. Solid Grounded 3D CHM Canopy Volume (exact ground*exag + trueCHM alignment + smooth IGN handoff to 3D trees)
const CANOPY_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;  // x, yGroundRel, z
layout(location=1) in vec3 aNorm; // DSM/CHM surface normal
layout(location=2) in vec3 aMeta; // u, v, chmMeters (or -0.55 on open ground edge)
uniform mat4 uVP;
uniform float uVertExag;
out vec3 vWorld;
out vec3 vNorm;
out vec3 vMeta;
void main() {
  vec3 w = vec3(aPos.x, aPos.y * uVertExag + aMeta.z, aPos.z);
  vWorld = w;
  vNorm = normalize(vec3(aNorm.x * uVertExag, aNorm.y, aNorm.z * uVertExag));
  vMeta = aMeta;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const CANOPY_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec3 vMeta;
out vec4 o;
uniform sampler2D uSatTex;
uniform sampler2D uCbersTex;
uniform sampler2D uOverlayTex;
uniform float uHasSat;
uniform float uHasCbers;
uniform float uOverlayAlpha;
uniform float uShowGrid;
uniform float uShowCbersFootprint;
uniform float uCamModeId; // 0=orbital, 1=drone, 2=ground
uniform float uShowTrees;
uniform float uGridStep;

void main() {
  // Smoothly dissolve CHM mesh near camera when real 3D biome trees are active in Drone (84..116m) or Ground (72..102m)
  if (uShowTrees > 0.5 && uCamModeId > 0.5) {
    float rH = length(vWorld.xz - uCamPos.xz);
    float rMin = uCamModeId > 1.5 ? 72.0 : 84.0;
    float rMax = uCamModeId > 1.5 ? 102.0 : 116.0;
    if (rH < rMin) discard;
    if (rH < rMax && ign(gl_FragCoord.xy) < 1.0 - smoothstep(rMin, rMax, rH)) discard;
  }

  float chm = vMeta.z;
  vec2 uv = vMeta.xy;
  vec3 baseN = normalize(vNorm);

  vec3 rawGeoN = cross(dFdx(vWorld), dFdy(vWorld));
  float geoLen = length(rawGeoN);
  vec3 geoN = geoLen > 1e-5 ? (rawGeoN / geoLen) : baseN;
  if (dot(geoN, baseN) < 0.0) geoN = -geoN;
  vec3 N = normalize(mix(baseN, geoN, 0.35));

  float cCoarse = texture(uNoiseTex, vWorld.xz * 0.042).r;
  float cFine = texture(uNoiseTex, vWorld.xz * 0.135).g;
  float crownH = cCoarse * 0.58 + cFine * 0.42;
  float cDx = (texture(uNoiseTex, vWorld.xz * 0.135 + vec2(0.03, 0.0)).g - cFine) * 1.4
            + (texture(uNoiseTex, vWorld.xz * 0.042 + vec2(0.015, 0.0)).r - cCoarse) * 1.1;
  float cDz = (texture(uNoiseTex, vWorld.xz * 0.135 + vec2(0.0, 0.03)).g - cFine) * 1.4
            + (texture(uNoiseTex, vWorld.xz * 0.042 + vec2(0.0, 0.015)).r - cCoarse) * 1.1;
  float topMask = smoothstep(0.35, 0.85, N.y) * smoothstep(1.0, 6.0, chm);
  N = normalize(N + vec3(-cDx, 0.0, -cDz) * topMask * 0.72);

  vec3 sat = uHasSat > 0.5 ? texture(uSatTex, uv).rgb : vec3(0.08, 0.16, 0.05);
  if (uHasCbers > 0.5) {
    vec2 cuv = (vWorld.xz + 800.0) / 1600.0;
    if (cuv.x > 0.002 && cuv.x < 0.998 && cuv.y > 0.002 && cuv.y < 0.998) {
      vec3 cb = texture(uCbersTex, cuv).rgb;
      float edge = smoothstep(0.0, 0.02, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)));
      sat = mix(sat, cb, edge);
    }
  }
  vec3 satLin = pow(max(sat, vec3(0.002)), vec3(2.1));

  float hNorm = clamp(chm / 26.0, 0.0, 1.0);
  vec3 lowCol = vec3(0.14, 0.21, 0.065);
  vec3 midCol = vec3(0.075, 0.20, 0.052);
  vec3 highCol = vec3(0.12, 0.28, 0.065);
  vec3 chmCol = hNorm < 0.45
    ? mix(lowCol, midCol, hNorm / 0.45)
    : mix(midCol, highCol, (hNorm - 0.45) / 0.55);

  vec3 albedo = mix(chmCol, satLin * 1.15 + chmCol * 0.28, 0.45);
  float wallFactor = (1.0 - smoothstep(0.32, 0.78, N.y)) * (1.0 - smoothstep(2.0, 14.0, chm) * 0.35);
  albedo = mix(albedo, vec3(0.055, 0.068, 0.036), clamp(wallFactor * 0.78, 0.0, 0.85));

  if (uVisualGrade > 0.5) {
    float lumC = dot(albedo, vec3(0.299, 0.587, 0.114));
    albedo = mix(albedo * 0.58, vec3(0.05, 0.18, 0.14) + vec3(lumC * 0.26), 0.55);
  }
  vec4 ov = texture(uOverlayTex, uv);
  if (uOverlayAlpha > 0.01 && ov.a > 0.01) {
    vec3 ovLin = pow(max(ov.rgb, vec3(0.001)), vec3(2.1));
    albedo = mix(albedo, ovLin, ov.a * uOverlayAlpha * (uVisualGrade > 0.5 ? 0.68 : 0.48));
  }

  vec3 L = normalize(uLightDir);
  float ndl = max(dot(N, L), 0.0);
  float hemi = 0.45 + 0.55 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  float baseAO = mix(0.28, 1.0, smoothstep(0.0, 5.5, chm));
  float crownAO = mix(0.68, 1.24, crownH);
  float sideShade = gl_FrontFacing ? 1.0 : 0.62;

  vec3 lit = albedo * (uAmbientStr * 0.68 * hemi + uLightCol * uDirectStr * (0.28 + 0.92 * ndl))
    * baseAO * mix(1.0, crownAO, topMask) * sideShade
    + albedo * applyHeadlamp(vWorld, N);

  if (uShowGrid > 0.5) {
    float gStep = max(10.0, uGridStep);
    float graze = clamp(1.0 - smoothstep(0.5, 4.5, length(fwidth(vWorld.xz))), 0.0, 1.0);
    vec2 g = abs(fract(vWorld.xz / gStep - 0.5) - 0.5) / max(fwidth(vWorld.xz / gStep), 0.002);
    float gLine = (1.0 - smoothstep(0.0, 1.35, min(g.x, g.y))) * graze;
    lit = mix(lit, vec3(0.28, 0.62, 0.78), gLine * 0.26);
  }
  if (uShowCbersFootprint > 0.5) {
    float bx = abs(abs(vWorld.x) - 800.0), bz = abs(abs(vWorld.z) - 800.0);
    float onBox = (abs(vWorld.x) <= 804.0 && abs(vWorld.z) <= 804.0) ? min(bx, bz) : 99.0;
    float fw = max(length(fwidth(vWorld.xz)), 1.0);
    float bLine = 1.0 - smoothstep(0.0, fw * 1.4, onBox);
    lit = mix(lit, vec3(0.35, 0.85, 1.0), bLine * 0.45);
  }

  float thermal = clamp(0.18 + (1.0 - hNorm) * 0.14, 0.08, 0.42);
  o = vec4(postProcess(lit, vWorld, thermal), 1.0);
}`;

// 4. Flooded Igarapé Water Channels
const WATER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aMeta; // wetness, streamProx
uniform mat4 uVP;
uniform float uVertExag;
uniform float uWaterLift;
out vec3 vWorld;
out float vMask;
void main() {
  float floodW = smoothstep(0.32, 0.85, max(aMeta.y, aMeta.x * 0.85));
  vec3 w = vec3(aPos.x, (aPos.y + uWaterLift * floodW) * uVertExag, aPos.z);
  vWorld = w;
  vMask = aMeta.y;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const WATER_FS = COMMON_GLSL + `
in vec3 vWorld;
in float vMask;
out vec4 o;
uniform float uRainMmH;
void main() {
  if (vMask < 0.36) discard;
  vec3 V = normalize(uCamPos - vWorld);
  vec2 g1 = texture(uNoiseTex, vWorld.xz * 0.08 + vec2(uTime * 0.03, -uTime * 0.02)).rg - 0.5;
  vec2 g2 = texture(uNoiseTex, vWorld.xz * 0.24 + vec2(-uTime * 0.04, uTime * 0.03)).rg - 0.5;
  vec2 rip = (g1 * 0.6 + g2 * 0.4) * (0.20 + min(0.18, uRainMmH * 0.01));
  vec3 N = normalize(vec3(rip.x, 1.0, rip.y));
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 deep = vec3(0.012, 0.032, 0.044) * (uAmbientStr + uDirectStr * 0.42);
  vec3 refl = mix(uHorizon, uZenith, 0.45);
  vec3 col = mix(deep, refl, clamp(0.10 + fres * 0.48, 0.0, 0.62));
  o = vec4(postProcess(col, vWorld, 0.10), clamp(smoothstep(0.36, 0.68, vMask) * 0.84, 0.0, 0.86));
}`;

// 5. Flat-Color 3D Vector Lines & Beacons
const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aCol;
uniform mat4 uVP;
uniform float uVertExag;
out vec4 vCol;
void main() {
  vCol = aCol;
  gl_Position = uVP * vec4(aPos.x, aPos.y * uVertExag, aPos.z, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in vec4 vCol;
out vec4 o;
void main() {
  o = vCol;
}`;

// 6. Canopy-Occluded Rain Streaks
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
  vec3 fall = vec3(uWind.x * 0.45, -11.0, uWind.y * 0.45);
  vec3 p = iSeed * uBox + fall * uTime * (0.85 + fract(iSeed.x * 9.7) * 0.32);
  p = mod(p - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 d = normalize(fall);
  vec3 view = normalize(p + vec3(0.0001));
  vec3 side = normalize(cross(d, view));
  float len = 0.65 + fract(iSeed.z * 11.3) * 0.55;
  vec3 w = uCamPos + p + side * (aQ.x * 0.025) + d * (aQ.y * len);
  float dist = length(p);
  vAlpha = (1.0 - smoothstep(uBox * 0.32, uBox * 0.5, dist)) * smoothstep(1.2, 3.0, dist);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const RAIN_FS = `#version 300 es
precision highp float;
in float vAlpha;
out vec4 o;
uniform float uRainInt;
uniform vec3 uFogCol;
void main() {
  float a = vAlpha * 0.32 * uRainInt;
  if (a < 0.01) discard;
  o = vec4(mix(vec3(0.78, 0.85, 0.92), uFogCol * 1.15, 0.45), a);
}`;

// 7. Quadratic-Bézier Tree Trunks, Sapopema Buttresses, Braided Roots & Palm Stems (arvore.js + touceiras.js)
const BEZIER_BRANCH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; // cos(a), sin(a), t
layout(location=3) in vec4 iA; // p0.xyz, r0
layout(location=4) in vec4 iB; // p1.xyz, r1
layout(location=5) in vec4 iC; // p2.xyz, kind + tint
layout(location=6) in vec4 iD; // yGround, sapopemaOrSkirt, heightM, dirAngle
uniform mat4 uVP;
uniform float uVertExag;
uniform float uTime;
uniform vec2 uWind;
out vec3 vWorld;
out vec3 vNorm;
out vec3 vUv;     // u, v, barkLayer
out float vMoss;
out float vSaia;
out float vShade;
flat out float vTipo;
flat out float vTint;
flat out float vExtra;
void main() {
  float t = aP.z, s = 1.0 - t;
  float yShift = iD.x * (uVertExag - 1.0);
  vec3 p0 = iA.xyz + vec3(0.0, yShift, 0.0);
  vec3 p1 = iB.xyz + vec3(0.0, yShift, 0.0);
  vec3 p2 = iC.xyz + vec3(0.0, yShift, 0.0);
  vec3 c = s * s * p0 + 2.0 * s * t * p1 + t * t * p2;
  vec3 tg = normalize(2.0 * s * (p1 - p0) + 2.0 * t * (p2 - p1) + vec3(0.0, 1e-5, 0.0));
  vec3 ref = abs(tg.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 bx = normalize(cross(tg, ref));
  vec3 bz = cross(bx, tg);
  vec3 n = normalize(bx * aP.x + bz * aP.y);

  float r = mix(iA.w, iB.w, t);
  float tipo = floor(iC.w);
  float hag = c.y - iD.x * uVertExag;

  // Buttress sapopema fins at tree base (Castanheira, Faveira, Louro, Apuí)
  if (tipo < 4.5 && iD.y > 0.01) {
    float ang = atan(aP.y, aP.x);
    r *= 1.0 + iD.y * exp(-max(0.0, hag) / max(0.5, iA.w * 2.4)) * (0.55 + 0.45 * pow(abs(sin(ang * 2.5 + p0.x)), 3.0));
  }

  // Buriti ragged dry-frond skirt ("saia") hanging directly below crown
  float saia = 0.0;
  if (tipo >= 10.5 && tipo < 11.5 && iD.y > 0.05) {
    float h = max(8.0, iD.z);
    float Ls = iD.y;
    float y = t * h;
    float k = clamp((y - (h - Ls)) / max(Ls - 0.2, 0.1), 0.0, 1.0);
    float sk = smoothstep(h - Ls - 0.3, h - Ls + 0.1, y) * (1.0 - smoothstep(h - 0.3, h - 0.05, y));
    float an = atan(aP.y, aP.x);
    float rs = mix(0.36, 0.82, pow(k, 0.7)) * (1.0 + 0.22 * sin(an * 5.0 + p0.x) + 0.14 * sin(an * 11.0 + p0.z));
    if (sk > 0.01 && rs > r) { r = mix(r, rs, sk); saia = sk; }
  }

  // Wind tip sway
  float ph = p0.x * 0.37 + p0.z * 0.21;
  float swayAmt = clamp(hag / 18.0, 0.0, 1.0);
  c.xz += uWind * (0.014 * swayAmt * swayAmt * (0.7 + 0.3 * sin(uTime * 1.4 + ph)));

  vec3 w = c + n * r;
  vWorld = w;
  vNorm = n;
  float wraps = max(1.0, floor(r * 5.5 + 0.5));
  vUv = vec3((atan(aP.y, aP.x) / 6.2832) * wraps, t * length(p2 - p0) * 0.42, (tipo >= 10.0) ? 0.5 : min(tipo, 1.0));
  vMoss = tipo < 3.5 ? smoothstep(0.15, 0.75, n.y) * 0.65 + 0.55 * (1.0 - smoothstep(0.3, 1.8, hag)) : 0.0;
  vSaia = saia;
  vShade = tipo < 4.5 ? mix(1.0, 0.52, smoothstep(6.0, 15.0, hag)) : 1.0;
  vTipo = tipo;
  vTint = fract(iC.w);
  vExtra = iD.z;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const BEZIER_BRANCH_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec3 vUv;
in float vMoss;
in float vSaia;
in float vShade;
flat in float vTipo;
flat in float vTint;
flat in float vExtra;
out vec4 o;
uniform sampler2D uBarkTex;

float hs1(float x) { return fract(sin(x * 91.7) * 43758.5453); }

void main() {
  float rH = length(vWorld.xz - uCamPos.xz);
  if (rH > 90.0 && ign(gl_FragCoord.xy) < smoothstep(90.0, 108.0, rH)) discard;
  vec4 tx = texture(uBarkTex, vUv.xy);
  vec3 N = normalize(vNorm);
  vec3 albedo = pow(max(tx.rgb, vec3(0.01)), vec3(2.1));

  if (vTipo < 9.5) {
    // Rainforest & savanna tree bark + pale lichen + moss near base/upper limbs
    vec3 greyed = vec3(dot(albedo, vec3(0.3, 0.5, 0.2)));
    albedo = mix(albedo, greyed, vUv.z < 0.5 ? 0.58 : 0.35) * mix(vec3(0.56, 0.54, 0.50), vec3(0.72, 0.58, 0.44), vTint);
    float liq = smoothstep(0.54, 0.76, texture(uBarkTex, vUv.xy * 0.33 + 0.37).g) * 0.50;
    albedo = mix(albedo, vec3(0.32, 0.34, 0.28) * (0.7 + 0.6 * tx.g), liq * (1.0 - clamp(vMoss, 0.0, 1.0)));
    albedo = mix(albedo, vec3(0.04, 0.095, 0.024) * (0.7 + 0.6 * tx.g), min(1.0, vMoss) * tx.a * 0.85);
    if (vTipo > 2.5) albedo *= 1.18; // Apuí aerial root is warmer/lighter than host trunk
  } else if (vTipo < 10.5) {
    // Açaí cluster palm: ringed grey stem + smooth green crownshaft at top
    float ring = smoothstep(0.0, 0.25, abs(fract(vUv.y / 0.16) - 0.5));
    albedo = vec3(0.16, 0.15, 0.12) * (0.8 + 0.2 * ring);
    albedo = mix(albedo, vec3(0.08, 0.16, 0.05), smoothstep(0.84, 0.90, vUv.y * 0.15));
  } else if (vTipo < 11.5) {
    // Buriti palm: pale ringed trunk + ragged brown hanging straw skirt
    float ring = smoothstep(0.0, 0.3, abs(fract(vUv.y / 0.5) - 0.5));
    albedo = vec3(0.20, 0.19, 0.17) * (0.84 + 0.16 * ring);
    if (vSaia > 0.05) {
      float col = floor(vUv.x * 14.0);
      float pa = hs1(col);
      if (fract(vUv.y * 0.4) < pa * 0.35) discard;
      albedo = mix(vec3(0.12, 0.085, 0.048), vec3(0.075, 0.058, 0.036), pa);
    }
  } else {
    // Inajá palm: persistent rough dark leaf-boots
    albedo = mix(vec3(0.13, 0.10, 0.065), vec3(0.06, 0.045, 0.032), smoothstep(0.45, 0.92, fract(vUv.y * 1.4)));
  }

  if (uVisualGrade > 0.5) albedo *= 0.65;
  vec3 L = normalize(uLightDir);
  float ndl = max(dot(N, L), 0.0);
  vec3 lit = albedo * vShade * (uAmbientStr * 0.65 + uLightCol * uDirectStr * (0.28 + 0.85 * ndl)) + albedo * applyHeadlamp(vWorld, N);
  o = vec4(postProcess(lit, vWorld, 0.24), 1.0);
}`;

// 8. 3D Botanical Bouquets with Mathematical SDF Leaves in Fragment Shader (copa3d.js + paleta.js)
const SDF_CROWN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec4 aU; // u, t, 0, leafSeed
layout(location=3) in vec4 iA; // wx, wy, wz, radius
layout(location=4) in vec4 iB; // yaw, lightK, hueShift, edgeSoft
layout(location=5) in vec4 iC; // yGround, speciesId, seedPos, palVar
uniform mat4 uVP;
uniform float uVertExag;
uniform float uTime;
uniform vec2 uWind;
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform float uDirectStr;
uniform float uAmbientStr;
uniform vec3 uZenith;
uniform float uHeadlamp;
out highp vec2 vuv;
out mediump vec4 vInfo; // avesso, 0, leafSeed, lightK
out mediump vec3 vcor;
out mediump vec3 vad;
out mediump float vHue;
flat out int vEsp;
flat out int vPalVar;
out vec3 vWorld;

vec3 applyHeadlamp(vec3 worldPos, vec3 N) {
  if (uHeadlamp < 0.5) return vec3(0.0);
  vec3 toFrag = worldPos - uCamPos;
  float dist = length(toFrag);
  vec3 dir = toFrag / max(dist, 0.001);
  float cone = smoothstep(0.84, 0.968, dot(dir, uCamFwd));
  float atten = 1.0 / (1.0 + 0.008 * dist * dist);
  float ndl = max(dot(N, -dir), 0.15);
  return vec3(1.0, 0.94, 0.80) * cone * atten * ndl * 4.2;
}

vec2 gira(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

void main() {
  vec3 p = aP;
  p.xz = gira(p.xz, iB.x);
  vec3 n0 = normalize(aN);
  n0.xz = gira(n0.xz, iB.x);

  float t = aU.y, sd = aU.w;
  float ph = sd * 40.0 + iA.x * 0.3 + iA.z * 0.2;
  p += vec3(sin(uTime * 1.15 + ph), sin(uTime * 1.7 + ph * 1.3) * 0.5, cos(uTime * 0.95 + ph)) * (0.032 * t);
  p.xz += uWind * (0.025 * t * (0.6 + 0.4 * sin(uTime * 2.1 + ph)));

  vec3 basePos = vec3(iA.x, iC.x * uVertExag + (iA.y - iC.x), iA.z);
  vec3 w = basePos + p * iA.w;
  vWorld = w;

  vec3 V = normalize(uCamPos - w);
  vec3 L = normalize(uLightDir);
  float sideSun = dot(normalize(p + vec3(0.0, 0.01, 0.0)), L) * 0.5 + 0.5;
  float miolo = smoothstep(0.30, 1.0, length(aP));
  float occ = mix(0.34, 1.0, miolo) * mix(0.55, 1.0, sideSun);

  float avesso = step(dot(n0, V), 0.0);
  vec3 n = avesso > 0.5 ? -n0 : n0;
  float ndl = max((dot(n0, L) + 0.4) / 1.4, 0.0);
  float vis = uDirectStr * occ;

  vec3 amb = mix(uZenith, vec3(0.45, 0.62, 0.54), 0.55) * uAmbientStr * (0.45 + 0.55 * (n.y * 0.5 + 0.5)) * mix(0.65, 1.0, occ);
  vec3 dirL = avesso > 0.5
    ? uLightCol * vec3(0.60, 0.88, 0.28) * ndl * vis * 1.05 + uLightCol * vec3(0.65, 0.85, 0.35) * pow(max(dot(-V, L), 1e-4), 4.0) * vis * 0.72
    : uLightCol * ndl * vis * 1.38;

  vcor = (amb + dirL) * iB.y + applyHeadlamp(w, n);
  int espId = int(iC.y + 0.5);
  float ehPalm = (espId == 5 || espId == 8 || espId == 9) ? 1.0 : 0.0;
  float specK = mix(1.0, 2.0, ehPalm * smoothstep(0.25, 0.65, L.y));
  vad = avesso > 0.5 ? vec3(0.0) : uLightCol * pow(max(dot(n, normalize(L + V)), 1e-4), 28.0) * 0.28 * vis * iB.y * specK;

  vInfo = vec4(avesso, 0.0, sd, iB.y);
  vHue = iB.z;
  vEsp = espId;
  vPalVar = int(iC.w + 0.5) % 3;
  vuv = vec2(aU.x, t);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const SDF_CROWN_FS = COMMON_GLSL + `
in highp vec2 vuv;
in mediump vec4 vInfo;
in mediump vec3 vcor;
in mediump vec3 vad;
in mediump float vHue;
flat in int vEsp;
flat in int vPalVar;
in vec3 vWorld;
out vec4 o;
uniform float uSeason;

float hs(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec3 getSpeciesAlbedo(int e, int pv, float avesso, float sd, float hue, float seas) {
  vec3 c;
  if (e == 10) {
    // Caimbé (Curatella americana) Savanna / Lavrado: dry olive-gold in Seca, lime-green in Cheia
    c = mix(vec3(0.20, 0.24, 0.065), vec3(0.11, 0.22, 0.045), seas);
  } else if (e == 2) {
    // Embaúba: bright pioneer green top, silvery underside
    c = avesso > 0.5 ? vec3(0.26, 0.34, 0.24) : vec3(0.13, 0.27, 0.06);
  } else if (e == 9) {
    // Buriti wetland fan palm
    c = vec3(0.14, 0.31, 0.055);
  } else if (e == 5 || e == 8) {
    // Açaí / Inajá palm
    c = vec3(0.10, 0.26, 0.048);
  } else if (e == 1) {
    // Castanheira emergent
    c = pv == 0 ? vec3(0.12, 0.27, 0.05) : pv == 1 ? vec3(0.15, 0.32, 0.06) : vec3(0.13, 0.29, 0.06);
  } else {
    // Ingá / Faveira / Louro / Apuí rainforest broadleaf
    c = pv == 0 ? vec3(0.095, 0.22, 0.044) : pv == 1 ? vec3(0.125, 0.27, 0.052) : vec3(0.105, 0.25, 0.056);
  }
  if (avesso > 0.5 && e != 2) c *= 1.32;
  c *= vec3(1.0 + 0.10 * hue, 1.0 + 0.06 * hue, 1.0 - 0.12 * hue);
  if (e == 9) {
    c = sd < 0.11 ? vec3(0.08, 0.055, 0.03) : c; // Buriti dry straw frond mixed in
  } else {
    c = sd < 0.035 ? mix(c, vec3(0.16, 0.065, 0.035), 0.72) : sd < 0.09 ? mix(c, vec3(0.14, 0.13, 0.045), 0.55) : c;
  }
  return c;
}

float pinada(float u, float t, float N, float hwK, float sl, float lenA, float lenB, float alt, float pw, float sd, out float lum, out float veia, out float lf) {
  float au = abs(u), raq = 0.03 * (1.0 - t * 0.6);
  float len = max((lenA - lenB * t) * smoothstep(0.02, 0.1, t) * (1.0 - smoothstep(0.93, 0.995, t)), 0.02);
  float a = (au - raq) / len;
  highp float s = t * N - max(a, 0.0) * sl;
  float cel = floor(s), f = fract(s) - 0.5;
  float hw = hwK * pow(max(sin(3.14159 * clamp(a, 0.0, 1.0)), 1e-3), pw);
  float d = max((abs(f) - hw) / N, (a - 1.0) * len * 0.5);
  if (a < 0.0) d = 1.0;
  if (alt > 0.5 && sign(u) != (mod(cel, 2.0) < 0.5 ? 1.0 : -1.0)) d = 1.0;
  lum = (0.82 + 0.36 * hs(vec2(cel, sign(u)) + sd * 13.0)) * (1.0 + f * 0.28 * sign(u));
  veia = 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.07, abs(f) / max(hw, 0.01))) * step(0.0, a);
  lf = smoothstep(0.3, 0.75, fwidth(s));
  return d;
}

float leque(float u, float t, float sd, out float lum, out float veia, out float lf) {
  float au = abs(u);
  if (t < 0.3) { lum = 0.75; veia = 1.0; lf = 0.0; return (au - 0.03) * 0.5; }
  vec2 q = vec2(u * 0.9, t - 0.3);
  float r = length(q), th = atan(q.x, q.y);
  highp float sg = th * 11.0;
  float cel = floor(sg), f = fract(sg) - 0.5;
  float R = 0.68 * (1.0 - 0.2 * hs(vec2(cel, sd * 7.0)));
  float d = max(r - R, abs(th) - 1.62) * 0.6;
  if (r > R * 0.74 && abs(f) > 0.44) d = 1.0;
  veia = (1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.12, abs(f)))) * (1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.025, abs(q.x))) * step(r, R * 0.7));
  lum = (0.88 + 0.22 * hs(vec2(cel, sd * 9.0))) * (1.0 + f * 0.2);
  lf = smoothstep(0.02, 0.06, fwidth(r));
  return d;
}

float palmada(float u, float t, float sd, out float lum, out float veia, out float lf) {
  vec2 q = vec2(u * 0.5, t - 0.48);
  float r = length(q), th = atan(q.x, q.y);
  float lob = pow(abs(cos(th * 4.0)), 0.55);
  float R = 0.5 * mix(0.32, 1.0, lob) * (1.0 - 0.35 * smoothstep(2.6, 3.14, abs(th)));
  float d = (r - R) * 0.6;
  float raio = abs(fract(th * 4.0 / 3.14159 + 0.5) - 0.5);
  veia = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.05, raio)) * step(0.05, r);
  lum = 0.85 + 0.3 * hs(vec2(floor(th * 4.0 / 3.14159 + 0.5), sd * 9.0));
  lf = smoothstep(0.02, 0.06, fwidth(r));
  return d;
}

void main() {
  float rH = length(vWorld.xz - uCamPos.xz);
  if (rH > 90.0 && ign(gl_FragCoord.xy) < smoothstep(90.0, 108.0, rH)) discard;
  highp float u = vuv.x, t = vuv.y;
  float au = abs(u), sd = vInfo.z;
  int e = vEsp;
  float lum = 1.0, veia = 1.0, lf = 0.0, d;

  if (e == 0) { d = pinada(u, t, 4.0, 0.44, 0.5, 0.72, -0.25, 0.0, 0.6, sd, lum, veia, lf); }
  else if (e == 1) { d = pinada(u, t, 3.2, 0.48, 0.55, 0.98, 0.0, 1.0, 0.55, sd, lum, veia, lf); }
  else if (e == 2) { d = palmada(u, t, sd, lum, veia, lf); }
  else if (e == 5) { d = pinada(u, t, 20.0, 0.24, 0.9, 0.98, 0.3, 0.0, 0.9, sd, lum, veia, lf); }
  else if (e == 6) { d = pinada(u, t, 7.0, 0.32, 0.45, 0.82, 0.25, 1.0, 0.75, sd, lum, veia, lf); }
  else if (e == 8) { d = pinada(u, t, 17.0, 0.28, 0.55, 0.97, 0.2, 0.0, 0.85, sd, lum, veia, lf); }
  else if (e == 9) { d = leque(u, t, sd, lum, veia, lf); }
  else if (e == 10) { d = pinada(u, t, 4.5, 0.44, 0.4, 0.86, 0.15, 1.0, 0.52, sd, lum, veia, lf); }
  else { d = pinada(u, t, 3.6, 0.46, 0.45, 0.86, 0.15, 1.0, 0.5, sd, lum, veia, lf); }

  float raqW = e == 2 ? 0.025 * step(t, 0.3) : e == 9 ? 0.0 : (e == 5 || e == 8) ? 0.05 * (1.0 - t * 0.7) : 0.03 * (1.0 - t * 0.6);
  float dr = au - raqW;
  float al = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
  float alR = clamp(0.5 - dr / max(fwidth(dr), 1e-4), 0.0, 1.0) * step(t, 0.97) * step(0.0, t);
  float env = e == 2 ? length(vec2(u * 0.5, t - 0.48)) - 0.42 : e == 9 ? (t < 0.3 ? au - 0.03 : length(vec2(u * 0.9, t - 0.3)) - 0.6) : au - (0.85 - 0.35 * t);
  float alL = clamp(0.5 - env / max(fwidth(env), 1e-4), 0.0, 1.0) * 0.65;
  al = mix(al, alL, lf);
  float a2 = max(al, alR * (1.0 - lf));
  if (a2 < 0.46) discard;

  vec3 alb = getSpeciesAlbedo(e, vPalVar, vInfo.x, sd, vHue, uSeason) * lum * veia;
  if (alR > al) alb = (e == 5 || e == 8) ? vec3(0.09, 0.09, 0.045) : vec3(0.075, 0.062, 0.036);
  if (uVisualGrade > 0.5) alb = mix(alb * 0.72, vec3(0.08, 0.24, 0.18), 0.36);

  vec3 lit = alb * vcor + vad * lum;
  o = vec4(postProcess(lit, vWorld, 0.18), 1.0);
}`;

// 9. Real 3D Multi-Stem Understory Plants (Ferns, Dwarf Palms, Broadleaf Herbs)
const UNDERSTORY_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec3 aMeta; // tone, swayW, isStem
layout(location=3) in vec4 iA;    // wx, yGround, wz, scale
layout(location=4) in vec4 iB;    // yaw, lightK, hueSeed, isWet
uniform mat4 uVP;
uniform float uVertExag;
uniform float uTime;
uniform vec2 uWind;
uniform vec3 uPlayerPos;
out vec3 vWorld;
out vec3 vNorm;
out vec3 vMeta;
out vec4 vInst;
void main() {
  float c = cos(iB.x), s = sin(iB.x);
  vec3 lp = aP * iA.w;
  lp = vec3(lp.x * c - lp.z * s, lp.y, lp.x * s + lp.z * c);
  float ph = iA.x * 2.1 + iA.z * 3.1;
  lp.xz += uWind * (0.015 * aMeta.y * (0.7 + 0.3 * sin(uTime * 2.1 + ph)));

  vec3 w = vec3(iA.x + lp.x, iA.y * uVertExag + lp.y, iA.z + lp.z);

  // Physical bush bending when Ground Patrol walks close
  vec2 dc = w.xz - uPlayerPos.xz;
  float dd = length(dc);
  if (dd < 1.65 && dd > 0.02) {
    float push = (1.0 - smoothstep(0.25, 1.65, dd)) * aMeta.y;
    w.xz += (dc / dd) * (push * 0.65);
    w.y -= push * 0.24 * iA.w;
  }

  vec3 ln = vec3(aN.x * c - aN.z * s, aN.y, aN.x * s + aN.z * c);
  vWorld = w;
  vNorm = normalize(ln);
  vMeta = aMeta;
  vInst = iB;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const UNDERSTORY_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vNorm;
in vec3 vMeta;
in vec4 vInst;
out vec4 o;
void main() {
  vec3 N = normalize(gl_FrontFacing ? vNorm : -vNorm);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorld);

  vec3 baseGreen = mix(vec3(0.06, 0.18, 0.038), vec3(0.14, 0.28, 0.065), clamp(vMeta.x, 0.0, 1.0));
  if (vInst.w > 0.5) baseGreen *= vec3(0.95, 1.12, 0.90);
  vec3 albedo = vMeta.z > 0.5 ? vec3(0.075, 0.095, 0.042) : baseGreen * (0.88 + 0.24 * vInst.z);
  if (uVisualGrade > 0.5) albedo = mix(albedo * 0.68, vec3(0.06, 0.22, 0.16), 0.35);

  vec2 sunProj = vWorld.xz + L.xz * 8.0;
  float dapple = mix(0.42, 1.0, canopyFlecks(sunProj));
  float ndl = max(dot(N, L), 0.0);
  float sss = pow(max(dot(-V, L), 0.0), 3.0) * 0.55;
  vec3 lit = albedo * (uAmbientStr * 0.68 + uLightCol * uDirectStr * dapple * (0.35 + 0.85 * ndl + sss)) * vInst.y
    + albedo * applyHeadlamp(vWorld, N);
  o = vec4(postProcess(lit, vWorld, 0.18), 1.0);
}`;

// 10. Savanna & Vereda Curved Bunchgrass Carpet (`capim_campo.js` algorithm)
const GRASS_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA; // x, z, s1, s2
layout(location=1) in vec4 aB; // t, side, s3, ang
layout(location=2) in vec4 iA; // x0, z0, rotMirror, 0
layout(location=3) in vec4 iH; // y00, y10, y01, y11
layout(location=4) in vec4 iD; // d00, d10, d01, d11
uniform sampler2D uSatTex;
uniform float uWorldHalf;
uniform float uBladeWidth;
uniform float uMaxDist;
uniform float uVertExag;
uniform vec2 uWind;
uniform vec3 uCamPos;
uniform vec3 uPlayerPos;
uniform float uSeason;
uniform float uTime;
uniform mat4 uVP;
out vec3 vWorld;
out vec3 vAlb;
out vec3 vNorm;
out float vAo;

float bil(vec4 c, vec2 f) { return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y); }

void main() {
  vec2 l = aA.xy - 2.0;
  float rt = iA.z;
  if (rt >= 4.0) { l.x = -l.x; rt -= 4.0; }
  l = rt < 1.0 ? l : rt < 2.0 ? vec2(-l.y, l.x) : rt < 3.0 ? -l : vec2(l.y, -l.x);
  vec2 f = clamp((l + 2.0) / 4.0, 0.0, 1.0);
  vec2 pe = iA.xy + l + 2.0;

  float dens = bil(iD, f);
  float s1 = aA.z, s2 = aA.w, t = aB.x, side = aB.y, s3 = aB.z, ang = aB.w;
  float y0 = bil(iH, f) * uVertExag - 0.04;
  vec3 p0 = vec3(pe.x, y0, pe.y);

  float d = length(vec3(pe.x, y0, pe.y) - vec3(uCamPos.x, y0, uCamPos.z));
  float haste = step(0.94, s2) * step(0.5, s3); // Trachypogon seed stalks
  float H = (0.42 + 0.62 * s2) * (0.82 + 0.25 * uSeason);
  H *= 1.0 - smoothstep(uMaxDist * 0.68, uMaxDist, length(pe - uCamPos.xz));
  float vis = step(s1, dens) * step(0.02, H);
  if (vis < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vWorld = p0; vAlb = vec3(0.0); vNorm = vec3(0, 1, 0); vAo = 1.0;
    return;
  }

  H *= mix(1.0, 1.5, haste);
  vec2 dir = vec2(cos(ang), sin(ang));
  float inc = (0.14 + 0.72 * s3 * s3) * H * mix(1.0, 0.14, haste);
  float gust = sin(uTime * (2.1 + s3) + pe.x * 0.8 + pe.y * 0.5) * 0.5 + 0.5;
  vec2 vento = uWind * (0.04 * H * (0.4 + 0.6 * gust));

  // Physical radial parting around Ground Patrol boots
  vec2 dc = pe - uPlayerPos.xz;
  float dd = length(dc);
  vec2 pushV = (dd < 1.3 && dd > 0.01) ? (dc / dd) * (1.0 - dd / 1.3) * 0.55 : vec2(0.0);

  float t2 = t * t;
  vec2 hz = (dir * inc + vento + pushV) * t2;
  vec3 p = p0 + vec3(hz.x, H * t * (1.0 - 0.22 * t2 * s3), hz.y);
  vec2 perp = vec2(-dir.y, dir.x);
  float lg = uBladeWidth * (0.75 + 0.5 * s1) * (1.0 - t * 0.92) * (1.0 + 1.4 * smoothstep(2.0, uMaxDist, d)) * mix(1.0, 0.35, haste);
  p.xz += perp * (side * lg);

  // Sample terrain satellite albedo at foot so grass seamlessly matches landscape
  vec2 satUv = clamp((pe + uWorldHalf) / (2.0 * uWorldHalf), 0.0, 1.0);
  vec3 sat = pow(max(textureLod(uSatTex, satUv, 0.0).rgb, vec3(0.01)), vec3(2.1));
  float dry = clamp(1.0 - uSeason * 0.78, 0.12, 0.88);
  vec3 gWet = mix(vec3(0.11, 0.20, 0.045), vec3(0.20, 0.27, 0.075), s1);
  vec3 gDry = mix(vec3(0.28, 0.24, 0.10), vec3(0.45, 0.36, 0.16), s2);
  vec3 alb = mix(gWet, gDry, clamp(dry + (s3 - 0.5) * 0.55, 0.0, 1.0));
  alb = mix(alb, mix(vec3(0.46, 0.40, 0.28), vec3(0.38, 0.24, 0.15), smoothstep(0.7, 1.0, t)), haste * 0.82);
  float lb = dot(sat, vec3(0.3, 0.55, 0.15)), lc = dot(alb, vec3(0.3, 0.55, 0.15));
  alb *= clamp(sqrt(lb / max(lc, 0.04)), 0.72, 1.35);

  vWorld = p;
  vAlb = alb;
  vNorm = normalize(vec3(dir.x * 0.5, 1.0, dir.y * 0.5));
  vAo = mix(0.22, 1.0, smoothstep(0.0, 0.85, t));
  gl_Position = uVP * vec4(p, 1.0);
}`;

const GRASS_FS = COMMON_GLSL + `
in vec3 vWorld;
in vec3 vAlb;
in vec3 vNorm;
in float vAo;
out vec4 o;
void main() {
  vec3 alb = vAlb;
  if (uVisualGrade > 0.5) alb = mix(alb * 0.58, vec3(0.14, 0.24, 0.14), 0.35);
  vec3 N = normalize(vNorm);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorld);
  float ndl = max(dot(N, L), 0.0);
  float contra = pow(max(dot(-V, L), 0.0), 3.0) * 0.65;
  vec3 lit = alb * (uAmbientStr * 0.65 * vAo + uLightCol * uDirectStr * (0.40 + 0.85 * ndl + contra) * vAo)
    + alb * applyHeadlamp(vWorld, N);
  o = vec4(postProcess(lit, vWorld, 0.32), 1.0);
}`;

// 11. Volumetric Rainforest Sunbeams (`feixes_sol.js`)
const SUNBEAM_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 iPos; // x, yBase, z, width
layout(location=2) in vec2 iPar; // phase, opacity
uniform mat4 uVP;
uniform vec3 uCamPos;
uniform vec3 uLightDir;
uniform float uVertExag;
uniform float uTime;
out vec2 vUv;
out float vOp;
void main() {
  vec3 base = vec3(iPos.x, iPos.y * uVertExag, iPos.z);
  vec3 para = uCamPos - base;
  float dist = length(para);
  vec3 dir = normalize(vec3(para.z, 0.0, -para.x) + vec3(1e-4, 0.0, 0.0));
  vec3 solDir = normalize(vec3(uLightDir.x, max(uLightDir.y, 0.18), uLightDir.z));
  float alt = 28.0;
  vec3 w = base + dir * (aQ.x * iPos.w) + solDir * (aQ.y * alt);
  float fadeD = (1.0 - smoothstep(22.0, 52.0, dist)) * smoothstep(2.5, 7.5, dist);
  vUv = vec2(aQ.x + 0.5, aQ.y);
  vOp = iPar.y * fadeD * (0.75 + 0.25 * sin(uTime * 0.6 + iPar.x));
  gl_Position = uVP * vec4(w, 1.0);
}`;

const SUNBEAM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in float vOp;
out vec4 o;
uniform sampler2D uNoiseTex;
uniform float uTime;
uniform float uExposure;
void main() {
  float edge = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
  float vert = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
  float streak = texture(uNoiseTex, vec2(vUv.x * 1.6 + uTime * 0.012, vUv.y * 0.35 - uTime * 0.018)).g;
  float a = edge * edge * vert * (0.55 + 0.65 * streak) * vOp;
  if (a < 0.005) discard;
  vec3 col = mix(vec3(1.0, 0.86, 0.56), vec3(1.0, 0.96, 0.84), vUv.y) * min(1.3, uExposure * 0.9);
  o = vec4(col, a);
}`;

export function createGisRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance', alpha: false });
  if (!gl) throw new Error('WebGL2 unavailable');

  const procTex = createProceduralTextures(gl);
  const pSky = createProgram(gl, SKY_VS, SKY_FS);
  const pTerrain = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
  const pCanopy = createProgram(gl, CANOPY_VS, CANOPY_FS);
  const pWater = createProgram(gl, WATER_VS, WATER_FS);
  const pLine = createProgram(gl, LINE_VS, LINE_FS);
  const pRain = createProgram(gl, RAIN_VS, RAIN_FS);
  const pBranch = createProgram(gl, BEZIER_BRANCH_VS, BEZIER_BRANCH_FS);
  const pCrown = createProgram(gl, SDF_CROWN_VS, SDF_CROWN_FS);
  const pUnder = createProgram(gl, UNDERSTORY_VS, UNDERSTORY_FS);
  const pGrass = createProgram(gl, GRASS_VS, GRASS_FS);
  const pSunbeam = createProgram(gl, SUNBEAM_VS, SUNBEAM_FS);

  const skyVao = gl.createVertexArray();
  const satTex = gl.createTexture();
  const cbersTex = gl.createTexture();
  const overlayTex = gl.createTexture();
  let hasSat = 0, hasCbers = 0;

  let terrainVao = null, canopyVao = null, waterVao = null, terrainIdxCount = 0, canopyIdxCount = 0;
  let fieldBuffers = [];

  // 1. Bezier Branch VAO
  const branchTube = buildBezierTubeMesh(9, 8);
  const branchRes = (() => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, branchTube.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 64, gl.DYNAMIC_DRAW);
    for (let l = 0; l < 4; l++) {
      gl.enableVertexAttribArray(3 + l);
      gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, 64, l * 16);
      gl.vertexAttribDivisor(3 + l, 1);
    }
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, branchTube.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, instBuf, idxCount: branchTube.idx.length, instCount: 0 };
  })();

  // 2. 4 SDF Botanical Bouquet VAOs
  const crownArchMeshes = buildCrownTuftMeshes();
  const crownResList = crownArchMeshes.map((m) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, m.nor, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    const ub = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ub); gl.bufferData(gl.ARRAY_BUFFER, m.uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    const instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 48, gl.DYNAMIC_DRAW);
    for (let l = 0; l < 3; l++) {
      gl.enableVertexAttribArray(3 + l);
      gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, 48, l * 16);
      gl.vertexAttribDivisor(3 + l, 1);
    }
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, instBuf, idxCount: m.idx.length, instCount: 0 };
  });

  // 3. 3 Real 3D Understory Plant VAOs
  const underPlantMeshes = buildUnderstoryPlantMeshes();
  const underResList = underPlantMeshes.map((m) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, m.nor, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    const mb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mb); gl.bufferData(gl.ARRAY_BUFFER, m.meta, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

    const instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 32, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, instBuf, idxCount: m.idx.length, instCount: 0 };
  });

  // 4. Dense & Sparse Savanna Grass Tile VAOs
  const grassMeshes = buildGrassTileMeshes();
  function buildGrassVao(tile) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const ab = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ab); gl.bufferData(gl.ARRAY_BUFFER, tile.a, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    const bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, tile.b, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    const instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 48, gl.DYNAMIC_DRAW);
    for (let l = 0; l < 3; l++) {
      gl.enableVertexAttribArray(2 + l);
      gl.vertexAttribPointer(2 + l, 4, gl.FLOAT, false, 48, l * 16);
      gl.vertexAttribDivisor(2 + l, 1);
    }
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tile.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, instBuf, idxCount: tile.idx.length, instCount: 0 };
  }
  const grassDenseRes = buildGrassVao(grassMeshes.dense);
  const grassSparseRes = buildGrassVao(grassMeshes.sparse);

  // 5. Volumetric Sunbeam VAO
  const MAX_SUNBEAMS = 14;
  const sunbeamInstData = new Float32Array(MAX_SUNBEAMS * 6);
  const sunbeamRes = (() => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const quad = new Float32Array([-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 0, 0.5, 1, -0.5, 1]);
    const bq = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bq); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferData(gl.ARRAY_BUFFER, sunbeamInstData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
    return { vao, instBuf: bi };
  })();

  function uploadTreeData(batch) {
    if (!batch) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, branchRes.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.branchData, gl.DYNAMIC_DRAW);
    branchRes.instCount = batch.branchCount || 0;

    for (let a = 0; a < crownResList.length; a++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, crownResList[a].instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, batch.tuftsByMesh[a], gl.DYNAMIC_DRAW);
      crownResList[a].instCount = batch.tuftCounts[a] || 0;
    }

    for (let u = 0; u < underResList.length; u++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, underResList[u].instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, batch.understoryByMesh[u], gl.DYNAMIC_DRAW);
      underResList[u].instCount = batch.understoryCounts[u] || 0;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, grassDenseRes.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.grassDenseData, gl.DYNAMIC_DRAW);
    grassDenseRes.instCount = batch.grassDenseCount || 0;

    gl.bindBuffer(gl.ARRAY_BUFFER, grassSparseRes.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.grassSparseData, gl.DYNAMIC_DRAW);
    grassSparseRes.instCount = batch.grassSparseCount || 0;
  }

  const lineVao = gl.createVertexArray();
  const linePosBuf = gl.createBuffer();
  const lineColBuf = gl.createBuffer();
  let lineVertCount = 0;

  {
    gl.bindVertexArray(lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineColBuf);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  const MAX_RAIN = 4000;
  const rainVao = gl.createVertexArray();
  {
    gl.bindVertexArray(rainVao);
    const quad = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);
    const bq = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bq); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const seeds = new Float32Array(MAX_RAIN * 3);
    let s = 202612;
    for (let i = 0; i < seeds.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; seeds[i] = s / 0x7fffffff; }
    const bs = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bs); gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  function uploadImageTex(tex, img) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function uploadField(field) {
    // Release prior sector GPU buffers cleanly (zero VRAM leak across terrain switches)
    for (const b of fieldBuffers) gl.deleteBuffer(b);
    fieldBuffers = [];
    branchRes.instCount = 0;
    crownResList.forEach((m) => { m.instCount = 0; });
    underResList.forEach((m) => { m.instCount = 0; });
    grassDenseRes.instCount = 0;
    grassSparseRes.instCount = 0;
    lineVertCount = 0;

    if (field.corImg) { uploadImageTex(satTex, field.corImg); hasSat = 1; } else hasSat = 0;
    if (field.cbersImg) { uploadImageTex(cbersTex, field.cbersImg); hasCbers = 1; } else hasCbers = 0;

    const nr = field.nr;
    const blank = new Uint8Array(nr * nr * 4);
    gl.bindTexture(gl.TEXTURE_2D, overlayTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nr, nr, 0, gl.RGBA, gl.UNSIGNED_BYTE, blank);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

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
        const wet = field.wetness[idx];
        const chm = field.canopyHeight(wx, wz);
        const can = Math.min(1, chm / 22.0);
        const streamProx = field.distToStream[idx] < 22 ? (1 - field.distToStream[idx] / 22) : 0;

        const o = idx * 10;
        verts[o] = wx; verts[o + 1] = wy; verts[o + 2] = wz;
        verts[o + 3] = norm.nx; verts[o + 4] = norm.ny; verts[o + 5] = norm.nz;
        verts[o + 6] = u; verts[o + 7] = v; verts[o + 8] = wet; verts[o + 9] = can;

        const wo = idx * 5;
        waterVerts[wo] = wx;
        waterVerts[wo + 1] = wy + (streamProx > 0.35 ? 0.18 : -0.65);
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
    terrainIdxCount = indices.length;

    gl.bindVertexArray(null);
    const tib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    fieldBuffers.push(tib);

    if (terrainVao) gl.deleteVertexArray(terrainVao);
    terrainVao = gl.createVertexArray();
    gl.bindVertexArray(terrainVao);
    const tb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    fieldBuffers.push(tb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tib);
    gl.bindVertexArray(null);

    // Native 10m (400x400) Grounded 3D CHM Canopy Volume Mesh (aPos.y = groundY, aMeta.z = chmEff)
    const cn = field.nc || 400;
    const cp = (field.L || field.half * 2) / (cn - 1);
    const topY = new Float32Array(cn * cn);
    const groundAtCanopy = new Float32Array(cn * cn);
    const chmEff = new Float32Array(cn * cn);
    for (let j = 0; j < cn; j++) {
      const wz = j * cp - field.half;
      for (let i = 0; i < cn; i++) {
        const wx = i * cp - field.half;
        const idx = j * cn + i;
        const wy = field.groundHeight(wx, wz);
        const chm = field.canopyHeight(wx, wz);
        groundAtCanopy[idx] = wy;
        chmEff[idx] = chm >= 1.2 ? chm : -0.55;
        topY[idx] = wy + chmEff[idx];
      }
    }

    const canopyVerts = new Float32Array(cn * cn * 9);
    for (let j = 0; j < cn; j++) {
      const wz = j * cp - field.half;
      const v = j / (cn - 1);
      const j0 = Math.max(0, j - 1), j1 = Math.min(cn - 1, j + 1);
      for (let i = 0; i < cn; i++) {
        const wx = i * cp - field.half;
        const u = i / (cn - 1);
        const i0 = Math.max(0, i - 1), i1 = Math.min(cn - 1, i + 1);
        const idx = j * cn + i;

        const gx = (topY[j * cn + i1] - topY[j * cn + i0]) / Math.max(1, (i1 - i0) * cp);
        const gz = (topY[j1 * cn + i] - topY[j0 * cn + i]) / Math.max(1, (j1 - j0) * cp);
        const invL = 1 / Math.hypot(-gx, 1, -gz);

        const co = idx * 9;
        canopyVerts[co] = wx;
        canopyVerts[co + 1] = groundAtCanopy[idx];
        canopyVerts[co + 2] = wz;
        canopyVerts[co + 3] = -gx * invL;
        canopyVerts[co + 4] = invL;
        canopyVerts[co + 5] = -gz * invL;
        canopyVerts[co + 6] = u;
        canopyVerts[co + 7] = v;
        canopyVerts[co + 8] = chmEff[idx];
      }
    }

    const tmpIdx = new Uint32Array((cn - 1) * (cn - 1) * 6);
    let ck = 0;
    for (let j = 0; j < cn - 1; j++) {
      for (let i = 0; i < cn - 1; i++) {
        const a = j * cn + i, b = a + 1, c = a + cn, d = c + 1;
        if (chmEff[a] < 1.2 && chmEff[b] < 1.2 && chmEff[c] < 1.2 && chmEff[d] < 1.2) continue;
        tmpIdx[ck++] = a; tmpIdx[ck++] = c; tmpIdx[ck++] = b;
        tmpIdx[ck++] = b; tmpIdx[ck++] = c; tmpIdx[ck++] = d;
      }
    }
    canopyIdxCount = ck;
    const canopyIndices = tmpIdx.subarray(0, ck);

    const cib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, canopyIndices, gl.STATIC_DRAW);
    fieldBuffers.push(cib);

    if (canopyVao) gl.deleteVertexArray(canopyVao);
    canopyVao = gl.createVertexArray();
    gl.bindVertexArray(canopyVao);
    const cb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, canopyVerts, gl.STATIC_DRAW);
    fieldBuffers.push(cb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cib);
    gl.bindVertexArray(null);

    if (waterVao) gl.deleteVertexArray(waterVao);
    waterVao = gl.createVertexArray();
    gl.bindVertexArray(waterVao);
    const wb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, wb); gl.bufferData(gl.ARRAY_BUFFER, waterVerts, gl.STATIC_DRAW);
    fieldBuffers.push(wb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tib);

    gl.bindVertexArray(null);
  }

  function uploadOverlayRGBA(rgbaUint8, size = 201) {
    gl.bindTexture(gl.TEXTURE_2D, overlayTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaUint8);
  }

  function uploadTacticalLines(posFloat32, colFloat32) {
    lineVertCount = posFloat32.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, posFloat32, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, colFloat32, gl.DYNAMIC_DRAW);
  }

  const proj = new Float32Array(16);
  const vp = new Float32Array(16);
  let lastCamAxes = { forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], eye: [0, 500, 500], fov: 56 * Math.PI / 180, aspect: 1.5 };
  let stats = { draws: 0, tris: 0, width: 1, height: 1 };

  function resize(isMacro = false) {
    const rect = canvas.getBoundingClientRect();
    const mobileCap = isMacro ? 1.5 : 1.15;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobileDevice() ? mobileCap : 1.75);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    stats.width = w;
    stats.height = h;
  }

  function projectToScreen(wx, wy, wz) {
    const cx = vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12];
    const cy = vp[1] * wx + vp[5] * wy + vp[9] * wz + vp[13];
    const cw = vp[3] * wx + vp[7] * wy + vp[11] * wz + vp[15];
    if (cw <= 0.001) return { u: -1, v: -1, visible: false };
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      u: ndcX * 0.5 + 0.5,
      v: 0.5 - ndcY * 0.5,
      visible: ndcX >= -1.04 && ndcX <= 1.04 && ndcY >= -1.04 && ndcY <= 1.04
    };
  }

  function pickTerrainPoint(clientX, clientY, field, vertExag = 1.0, includeCanopy = false) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const tanY = Math.tan(lastCamAxes.fov * 0.5);
    const dir = [
      lastCamAxes.forward[0] + lastCamAxes.right[0] * (ndcX * tanY * lastCamAxes.aspect) + lastCamAxes.up[0] * (ndcY * tanY),
      lastCamAxes.forward[1] + lastCamAxes.right[1] * (ndcX * tanY * lastCamAxes.aspect) + lastCamAxes.up[1] * (ndcY * tanY),
      lastCamAxes.forward[2] + lastCamAxes.right[2] * (ndcX * tanY * lastCamAxes.aspect) + lastCamAxes.up[2] * (ndcY * tanY)
    ];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    dir[0] /= len; dir[1] /= len; dir[2] /= len;

    const effExag = vertExag * (field.macroVertBoost || 1.0);
    const surfHeight = (x, z) => {
      const gh = field.groundHeight(x, z) * effExag;
      if (!includeCanopy || field.isStateMacro) return gh;
      const chm = field.canopyHeight(x, z);
      return gh + (chm >= 1.2 ? chm : 0);
    };

    const eye = lastCamAxes.eye;
    const worldL = field.L || 4000;
    const maxT = Math.max(7500, worldL * 2.8);
    const minStep = worldL > 20000 ? worldL / 260 : 8;
    const pad = worldL > 20000 ? worldL * 0.04 : 50;
    let prevT = minStep * 0.25;
    for (let t = minStep * 0.5; t <= maxT; t += Math.max(minStep, t * 0.02)) {
      const px = eye[0] + dir[0] * t;
      const py = eye[1] + dir[1] * t;
      const pz = eye[2] + dir[2] * t;
      if (Math.abs(px) > field.half + pad || Math.abs(pz) > field.half + pad) {
        if (t > maxT * 0.65) break;
        continue;
      }
      if (py - surfHeight(px, pz) <= 0) {
        let lo = prevT, hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = 0.5 * (lo + hi);
          const mx = eye[0] + dir[0] * mid, my = eye[1] + dir[1] * mid, mz = eye[2] + dir[2] * mid;
          if (my - surfHeight(mx, mz) > 0) lo = mid; else hi = mid;
        }
        const ft = 0.5 * (lo + hi);
        const hx = eye[0] + dir[0] * ft, hz = eye[2] + dir[2] * ft;
        if (Math.abs(hx) <= field.half && Math.abs(hz) <= field.half) {
          return { x: hx, z: hz };
        }
        return null;
      }
      prevT = t;
    }
    return null;
  }

  function raycastCenter(field, vertExag = 1.0, includeCanopy = false, skipCanopyRadius = 0) {
    if (!field) return null;
    const eye = lastCamAxes.eye;
    const dir = lastCamAxes.forward;
    const effExag = vertExag * (field.macroVertBoost || 1.0);
    const worldL = field.L || 4000;
    const maxT = Math.max(2800, worldL * 2.2);
    const minStep = worldL > 20000 ? worldL / 260 : 5;
    const surfHeight = (x, z) => {
      const gh = field.groundHeight(x, z) * effExag;
      if (!includeCanopy || field.isStateMacro) return gh;
      if (skipCanopyRadius > 0 && Math.hypot(x - eye[0], z - eye[2]) < skipCanopyRadius) return gh;
      const chm = field.canopyHeight(x, z);
      return gh + (chm >= 1.2 ? chm : 0);
    };
    let prevT = minStep * 0.4;
    for (let t = minStep; t <= maxT; t += Math.max(minStep, t * 0.02)) {
      const px = eye[0] + dir[0] * t;
      const py = eye[1] + dir[1] * t;
      const pz = eye[2] + dir[2] * t;
      if (Math.abs(px) > field.half + Math.max(20, worldL * 0.02) || Math.abs(pz) > field.half + Math.max(20, worldL * 0.02)) continue;
      if (py - surfHeight(px, pz) <= 0) {
        let lo = prevT, hi = t;
        for (let k = 0; k < 9; k++) {
          const mid = 0.5 * (lo + hi);
          if ((eye[1] + dir[1] * mid) - surfHeight(eye[0] + dir[0] * mid, eye[2] + dir[2] * mid) > 0) lo = mid; else hi = mid;
        }
        const ft = 0.5 * (lo + hi);
        const hx = eye[0] + dir[0] * ft, hy = eye[1] + dir[1] * ft, hz = eye[2] + dir[2] * ft;
        if (Math.abs(hx) <= field.half && Math.abs(hz) <= field.half) {
          const g = field.toGeo(hx, hz);
          return {
            distM: Math.hypot(hx - eye[0], hy - eye[1], hz - eye[2]),
            x: hx,
            z: hz,
            elevASL: field.elevationASL(hx, hz),
            chm: field.canopyHeight(hx, hz),
            mgrs: g.mgrs
          };
        }
        return null;
      }
      prevT = t;
    }
    return null;
  }

  function bindCommonUniforms(prog, eye, camAxes, envState, atmo, opticalModeId, camMode, visualGradeId, mistHeight = 20, mistDensity = 0, worldL = 4000) {
    const u = prog.u;
    const isMacro = worldL > 20000;
    const fogHalf = isMacro
      ? 1e9
      : camMode === 'ground'
        ? Math.max(180, atmo.fogHalfDist)
        : camMode === 'drone'
          ? Math.max(1150, atmo.fogHalfDist * 2.4)
          : Math.max(7200, atmo.fogHalfDist * 8.5);
    const directStr = isMacro ? Math.max(atmo.directStrength, 0.92) : atmo.directStrength;
    const ambientStr = isMacro ? Math.max(atmo.ambientStrength, 0.58) : atmo.ambientStrength;
    const expVal = isMacro ? Math.max(atmo.exposure, 1.06) : atmo.exposure;
    if (u.uNoiseTex) gl.uniform1i(u.uNoiseTex, 1);
    if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, vp);
    if (u.uCamPos) gl.uniform3f(u.uCamPos, eye[0], eye[1], eye[2]);
    if (u.uCamFwd) gl.uniform3f(u.uCamFwd, camAxes.forward[0], camAxes.forward[1], camAxes.forward[2]);
    if (u.uLightDir) gl.uniform3f(u.uLightDir, atmo.lightDir[0], atmo.lightDir[1], atmo.lightDir[2]);
    if (u.uLightCol) gl.uniform3f(u.uLightCol, atmo.lightColor[0], atmo.lightColor[1], atmo.lightColor[2]);
    if (u.uDirectStr) gl.uniform1f(u.uDirectStr, directStr);
    if (u.uAmbientStr) gl.uniform1f(u.uAmbientStr, ambientStr);
    if (u.uZenith) gl.uniform3f(u.uZenith, atmo.zenith[0], atmo.zenith[1], atmo.zenith[2]);
    if (u.uHorizon) gl.uniform3f(u.uHorizon, atmo.horizon[0], atmo.horizon[1], atmo.horizon[2]);
    if (u.uFogCol) gl.uniform3f(u.uFogCol, atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2]);
    if (u.uFogHalf) gl.uniform1f(u.uFogHalf, fogHalf);
    if (u.uExposure) gl.uniform1f(u.uExposure, expVal);
    if (u.uHeadlamp) gl.uniform1f(u.uHeadlamp, envState.headlampOn ? 1.0 : 0.0);
    if (u.uOpticalMode) gl.uniform1f(u.uOpticalMode, opticalModeId);
    if (u.uVisualGrade) gl.uniform1f(u.uVisualGrade, visualGradeId);
    if (u.uTime) gl.uniform1f(u.uTime, envState.simTimeS);
    if (u.uMistHeight) gl.uniform1f(u.uMistHeight, mistHeight);
    if (u.uMistDensity) gl.uniform1f(u.uMistDensity, mistDensity);
  }

  function hashSunbeam(ix, iz) {
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function render({ field, cam, envState, atmo, opts }) {
    const worldL = field.L || 4000;
    const isMacro = worldL > 20000 || Boolean(field.isStateMacro);
    resize(isMacro);
    const w = canvas.width, h = canvas.height;
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const effVertExag = (opts.vertExag || 1.0) * (field.macroVertBoost || 1.0);
    const fov = ((opts.fovDeg || 56) * Math.PI) / 180;
    const aspect = w / Math.max(1, h);
    perspective(proj, fov, aspect, isMacro ? Math.max(150, worldL * 0.0003) : 0.5, Math.max(9500, worldL * 3.8));

    const eye = [cam.eyeX, cam.eyeY, cam.eyeZ];
    const camAxes = buildViewProj(vp, proj, eye, cam.yaw, cam.pitch, cam.roll || 0);
    lastCamAxes = { ...camAxes, eye, fov, aspect };

    const optId = opts.opticalMode === 'nvg_sim' ? 1.0 : opts.opticalMode === 'thermal_sim' ? 2.0 : 0.0;
    const gradeId = opts.visualGrade === 'tactical' ? 1.0 : 0.0;
    const camModeId = opts.camMode === 'ground' ? 2.0 : opts.camMode === 'drone' ? 1.0 : 0.0;
    const windX = atmo.windVec ? atmo.windVec[0] : (envState.effectiveWind || 2);
    const windZ = atmo.windVec ? atmo.windVec[1] : 0.5;
    const pPos = opts.playerPos || eye;
    const agl = Math.max(0, eye[1] / Math.max(0.5, effVertExag) - field.groundHeight(eye[0], eye[2]));
    const mistHeight = ((field.minY ?? 0) + (atmo.mistLayerHeight || 22) * 0.55) * effVertExag;
    const mistDensity = (isMacro || opts.camMode === 'orbital')
      ? 0
      : Math.min(
          1,
          (envState.fogDensity || 0) * 0.95 +
            (atmo.humidityHaze || 0) * 0.45 +
            (envState.rainAccumulation || 0) * 0.45 +
            Math.max(0, 1 - Math.max(0, atmo.sunElevDeg || 45) / 28) * (atmo.daylight || 0) * 0.40
        );
    const bindProg = (prog) => bindCommonUniforms(prog, eye, camAxes, envState, atmo, optId, opts.camMode, gradeId, mistHeight, mistDensity, worldL);
    const gridStep = worldL > 100000 ? 100000 : worldL > 20000 ? 10000 : 500;
    const contourStep = isMacro ? 200 : 10;

    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, procTex.noiseTex);

    if (isMacro) {
      gl.clearColor(0.047, 0.075, 0.063, 1.0);
    } else {
      gl.clearColor(atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2], 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let draws = 0, tris = 0;

    // 0. Savanna & Vereda Curved Bunchgrass Carpet (early-Z before terrain!)
    if (!isMacro && opts.showTrees && agl < 110) {
      const renderGrass = (res, bladeW, maxD) => {
        if (res.instCount <= 0) return;
        gl.useProgram(pGrass.p);
        bindProg(pGrass);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, satTex);
        gl.uniform1i(pGrass.u.uSatTex, 0);
        gl.uniform1f(pGrass.u.uWorldHalf, field.half || 2000);
        gl.uniform1f(pGrass.u.uBladeWidth, bladeW);
        gl.uniform1f(pGrass.u.uMaxDist, maxD);
        gl.uniform1f(pGrass.u.uVertExag, effVertExag);
        gl.uniform2f(pGrass.u.uWind, windX, windZ);
        gl.uniform3f(pGrass.u.uPlayerPos, pPos[0], pPos[1], pPos[2]);
        gl.uniform1f(pGrass.u.uSeason, envState.seasonIndex ?? 0.5);
        gl.bindVertexArray(res.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, res.idxCount, gl.UNSIGNED_SHORT, 0, res.instCount);
        draws++; tris += (res.idxCount / 3) * res.instCount;
      };
      renderGrass(grassDenseRes, 0.022, 16.0);
      renderGrass(grassSparseRes, 0.055, 42.0);
    }

    // 1. Terrain
    if (terrainVao) {
      gl.useProgram(pTerrain.p);
      bindProg(pTerrain);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, satTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cbersTex);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, overlayTex);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, procTex.litterTex);
      gl.uniform1i(pTerrain.u.uSatTex, 0);
      gl.uniform1i(pTerrain.u.uCbersTex, 2);
      gl.uniform1i(pTerrain.u.uOverlayTex, 3);
      gl.uniform1i(pTerrain.u.uLitterTex, 4);
      gl.uniform1f(pTerrain.u.uHasSat, hasSat);
      gl.uniform1f(pTerrain.u.uHasCbers, isMacro ? 0.0 : hasCbers);
      gl.uniform1f(pTerrain.u.uOverlayAlpha, opts.overlayAlpha ?? 0.65);
      gl.uniform1f(pTerrain.u.uShowContours, opts.showContours ? 1.0 : 0.0);
      gl.uniform1f(pTerrain.u.uShowGrid, opts.showGrid ? 1.0 : 0.0);
      gl.uniform1f(pTerrain.u.uShowCbersFootprint, !isMacro && hasCbers && opts.showCbersBox ? 1.0 : 0.0);
      gl.uniform1f(pTerrain.u.uVertExag, effVertExag);
      gl.uniform1f(pTerrain.u.uBaseM, field.baseM || 0);
      gl.uniform1f(pTerrain.u.uRainAcc, envState.rainAccumulation || 0);
      gl.uniform1f(pTerrain.u.uRainMmH, envState.rainMmH || 0);
      gl.uniform1f(pTerrain.u.uWetSheen, atmo.wetSheen || 0);
      gl.uniform1f(pTerrain.u.uSeason, envState.seasonIndex ?? 0.5);
      gl.uniform1f(pTerrain.u.uGridStep, gridStep);
      gl.uniform1f(pTerrain.u.uContourStep, contourStep);
      gl.bindVertexArray(terrainVao);
      gl.drawElements(gl.TRIANGLES, terrainIdxCount, gl.UNSIGNED_INT, 0);
      draws++; tris += terrainIdxCount / 3;
    }

    // 1B. Solid Grounded 3D CHM Canopy Volume (with IGN handoff to real 3D trees in Drone & Ground)
    if (!isMacro && canopyVao && canopyIdxCount > 0 && opts.showCanopy3D) {
      gl.useProgram(pCanopy.p);
      bindProg(pCanopy);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, satTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cbersTex);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, overlayTex);
      gl.uniform1i(pCanopy.u.uSatTex, 0);
      gl.uniform1i(pCanopy.u.uCbersTex, 2);
      gl.uniform1i(pCanopy.u.uOverlayTex, 3);
      gl.uniform1f(pCanopy.u.uHasSat, hasSat);
      gl.uniform1f(pCanopy.u.uHasCbers, hasCbers);
      gl.uniform1f(pCanopy.u.uOverlayAlpha, opts.overlayAlpha ?? 0.65);
      gl.uniform1f(pCanopy.u.uShowGrid, opts.showGrid ? 1.0 : 0.0);
      gl.uniform1f(pCanopy.u.uShowCbersFootprint, hasCbers && opts.showCbersBox ? 1.0 : 0.0);
      gl.uniform1f(pCanopy.u.uCamModeId, camModeId);
      gl.uniform1f(pCanopy.u.uShowTrees, opts.showTrees ? 1.0 : 0.0);
      gl.uniform1f(pCanopy.u.uVertExag, effVertExag);
      gl.uniform1f(pCanopy.u.uGridStep, gridStep);
      gl.bindVertexArray(canopyVao);
      gl.drawElements(gl.TRIANGLES, canopyIdxCount, gl.UNSIGNED_INT, 0);
      draws++; tris += canopyIdxCount / 3;
    }

    // 1C. Multi-Species Curved Botanical Forest, Palms & 3D Understory
    if (!isMacro && opts.showTrees && agl < 380) {
      if (branchRes.instCount > 0) {
        gl.useProgram(pBranch.p);
        bindProg(pBranch);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, procTex.barkTex);
        gl.uniform1i(pBranch.u.uBarkTex, 4);
        gl.uniform1f(pBranch.u.uVertExag, effVertExag);
        gl.uniform2f(pBranch.u.uWind, windX, windZ);
        gl.bindVertexArray(branchRes.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, branchRes.idxCount, gl.UNSIGNED_SHORT, 0, branchRes.instCount);
        draws++; tris += (branchRes.idxCount / 3) * branchRes.instCount;
      }

      gl.useProgram(pCrown.p);
      bindProg(pCrown);
      gl.uniform1f(pCrown.u.uVertExag, effVertExag);
      gl.uniform2f(pCrown.u.uWind, windX, windZ);
      gl.uniform1f(pCrown.u.uSeason, envState.seasonIndex ?? 0.5);
      for (const cr of crownResList) {
        if (cr.instCount <= 0) continue;
        gl.bindVertexArray(cr.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, cr.idxCount, gl.UNSIGNED_SHORT, 0, cr.instCount);
        draws++; tris += (cr.idxCount / 3) * cr.instCount;
      }

      if (agl < 130) {
        gl.useProgram(pUnder.p);
        bindProg(pUnder);
        gl.uniform1f(pUnder.u.uVertExag, effVertExag);
        gl.uniform2f(pUnder.u.uWind, windX, windZ);
        gl.uniform3f(pUnder.u.uPlayerPos, pPos[0], pPos[1], pPos[2]);
        for (const ur of underResList) {
          if (ur.instCount <= 0) continue;
          gl.bindVertexArray(ur.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, ur.idxCount, gl.UNSIGNED_SHORT, 0, ur.instCount);
          draws++; tris += (ur.idxCount / 3) * ur.instCount;
        }
      }
    }

    // 2. Sky Dome (skipped in Macro 3D view so Roraima stands sharply against dark studio slate)
    if (!isMacro) {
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
      gl.uniform1f(pSky.u.uOpticalMode, optId);
      gl.bindVertexArray(skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++; tris += 1;
    }

    // 3. Transparent Flooded Igarapé Channels
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (waterVao) {
      gl.useProgram(pWater.p);
      bindProg(pWater);
      gl.uniform1f(pWater.u.uVertExag, effVertExag);
      gl.uniform1f(pWater.u.uWaterLift, isMacro ? 0.0 : (envState.waterTableOffsetM || 0) * 0.65 + (envState.rainAccumulation || 0) * 0.22);
      gl.uniform1f(pWater.u.uRainMmH, envState.rainMmH || 0);
      gl.bindVertexArray(waterVao);
      gl.drawElements(gl.TRIANGLES, terrainIdxCount, gl.UNSIGNED_INT, 0);
      draws++; tris += terrainIdxCount / 3;
    }

    // 4. Volumetric Rainforest Sunbeams (Ground Patrol inside forest during day)
    const sunY = atmo.lightDir[1];
    if (!isMacro && opts.camMode === 'ground' && opts.showTrees && optId < 0.5 && gradeId < 0.5 && sunY > 0.12 && sunY < 0.88 && (envState.cloudCover || 0) < 0.85) {
      const step = 10;
      const gx0 = Math.floor(eye[0] / step);
      const gz0 = Math.floor(eye[2] / step);
      const visF = (1 - (envState.cloudCover || 0) * 0.78) * Math.min(1, sunY / 0.28) * 0.10;
      let sbCount = 0;
      for (let dz = -2; dz <= 2 && sbCount < MAX_SUNBEAMS; dz++) {
        for (let dx = -2; dx <= 2 && sbCount < MAX_SUNBEAMS; dx++) {
          const cx = gx0 + dx, cz = gz0 + dz;
          const h0 = hashSunbeam(cx, cz);
          if (h0 < 0.45) continue;
          const wx = (cx + 0.15 + 0.7 * hashSunbeam(cx + 17, cz - 9)) * step;
          const wz = (cz + 0.15 + 0.7 * hashSunbeam(cx - 23, cz + 31)) * step;
          if (field.baseLandClass(wx, wz) === 1 && field.canopyHeight(wx, wz) < 6) continue;
          const o = sbCount * 6;
          sunbeamInstData[o] = wx;
          sunbeamInstData[o + 1] = field.groundHeight(wx, wz) - 0.5;
          sunbeamInstData[o + 2] = wz;
          sunbeamInstData[o + 3] = 2.0 + 2.2 * h0;
          sunbeamInstData[o + 4] = h0 * 6.283;
          sunbeamInstData[o + 5] = visF * (0.7 + 0.6 * h0);
          sbCount++;
        }
      }
      if (sbCount > 0) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(pSunbeam.p);
        gl.uniformMatrix4fv(pSunbeam.u.uVP, false, vp);
        gl.uniform3f(pSunbeam.u.uCamPos, eye[0], eye[1], eye[2]);
        gl.uniform3f(pSunbeam.u.uLightDir, atmo.lightDir[0], atmo.lightDir[1], atmo.lightDir[2]);
        gl.uniform1f(pSunbeam.u.uVertExag, opts.vertExag || 1.0);
        gl.uniform1f(pSunbeam.u.uTime, envState.simTimeS);
        gl.uniform1f(pSunbeam.u.uExposure, atmo.exposure);
        gl.uniform1i(pSunbeam.u.uNoiseTex, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, sunbeamRes.instBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sunbeamInstData.subarray(0, sbCount * 6));
        gl.bindVertexArray(sunbeamRes.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, sbCount);
        draws++; tris += sbCount * 2;
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    // 5. 3D Tactical Vector Lines & Objective Beacons
    if (lineVertCount > 0) {
      gl.depthMask(true);
      gl.useProgram(pLine.p);
      gl.uniformMatrix4fv(pLine.u.uVP, false, vp);
      gl.uniform1f(pLine.u.uVertExag, effVertExag);
      gl.bindVertexArray(lineVao);
      gl.drawArrays(gl.LINES, 0, lineVertCount);
      draws++;
      gl.depthMask(false);
    }

    // 6. Rain Streaks
    if (!isMacro && atmo.localRainVisible > 0.12 && opts.camMode === 'ground') {
      const rainInt = Math.min(1, atmo.localRainVisible / 12);
      const nDrops = Math.round(MAX_RAIN * (0.22 + 0.78 * rainInt));
      gl.useProgram(pRain.p);
      gl.uniformMatrix4fv(pRain.u.uVP, false, vp);
      gl.uniform3f(pRain.u.uCamPos, eye[0], eye[1], eye[2]);
      gl.uniform2f(pRain.u.uWind, windX, windZ);
      gl.uniform1f(pRain.u.uTime, envState.simTimeS);
      gl.uniform1f(pRain.u.uBox, 38.0);
      gl.uniform1f(pRain.u.uRainInt, 0.55 + 0.45 * rainInt);
      gl.uniform3f(pRain.u.uFogCol, atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2]);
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
    uploadOverlayRGBA,
    uploadTacticalLines,
    uploadTreeData,
    pickTerrainPoint,
    raycastCenter,
    projectToScreen,
    render,
    getStats: () => stats
  };
}
