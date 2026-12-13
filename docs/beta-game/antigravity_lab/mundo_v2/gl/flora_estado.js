/* gl/flora_estado.js — Árvores, caimbés, muricis, buritis, capim e cupinzeiros 3D ao descer no voo do estado.
   Reutiliza atlas_biomas.js (somente leitura de ../../mundo/plantas_reais/atlas_biomas/).
   Geometria 100% fixa no mundo (nada gira para a câmera e nada balança):
   - Camada 1 (árvores): 2 planos verticais cruzados + 1 tampa horizontal (18 verts), até 3.200 instâncias quando agl < 1100 m.
   - Camada 2 (capim + cupinzeiros): 2 planos verticais cruzados (12 verts), até 1.800 instâncias quando agl < 220 m. */
import { criaPrograma, bufferDinamico, atributo } from './nucleo.js';
import { carregaAtlasBiomas } from './atlas_biomas.js';
import { IGN_FS } from './progs_perto.js';

var R_TERRA = 6371000.0;
var F_INST = 8; // iA = (x, y, z, escala), iB = (cos, sen, cellIdx, tinta)

var VS = `
layout(location=3) in vec4 iA; /* x, yBase, z, escala */
layout(location=4) in vec4 iB; /* cos, sen, cellIdx, tinta01 */
uniform vec4 uCel[32];
uniform vec4 uDim[32];
uniform vec4 uBox[32];
uniform float uMaxDist;
uniform float uAltFade;
out highp vec2 vUv;
out mediump vec3 vLuz;
out mediump float vFog;
out mediump float vFade;
const vec4 ESCONDE = vec4(2.0, 2.0, 2.0, 1.0);
void main() {
  if (iA.w <= 0.0 || uAltFade <= 0.01) { gl_Position = ESCONDE; return; }
  vec3 base = iA.xyz - uOrg.xyz;
  vec2 relC = base.xz - uCam.xz;
  base.y -= dot(relC, relC) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  float d = length(uCam.xyz - base);
  float distFade = 1.0 - smoothstep(uMaxDist * 0.78, uMaxDist, d);
  float fade = distFade * uAltFade;
  if (fade <= 0.01) { gl_Position = ESCONDE; return; }

  int c = clamp(int(iB.z + 0.5), 0, 31);
  int vid = gl_VertexID;
  int pl = vid / 6;
  int lv = vid - pl * 6;
  bool cap = (pl >= 2);
  if (cap && ((c >= 9 && c <= 13) || (uPertoAgl < 35.0 && d < 110.0))) { gl_Position = ESCONDE; return; }
  vec2 p = (lv == 0 || lv == 3) ? vec2(0.0, 0.0) : (lv == 1 ? vec2(1.0, 0.0) : ((lv == 2 || lv == 4) ? vec2(1.0, 1.0) : vec2(0.0, 1.0)));

  vec4 dm = uDim[c];
  vec4 cel = uCel[c];
  vec4 bx = uBox[c];
  float sc = iA.w * mix(0.32, 1.0, fade);
  vec3 dA = vec3(iB.x, 0.0, iB.y);
  vec3 dB = vec3(-iB.y, 0.0, iB.x);
  vec3 w;
  if (!cap) {
    vec2 pp = mix(bx.xy, bx.zw, p);
    vec2 l = (pp - dm.zw) * dm.xy * sc;
    w = base + (pl == 0 ? dA : dB) * l.x + vec3(0.0, l.y, 0.0);
    vUv = vec2(cel.x + pp.x * cel.z, cel.y + (1.0 - pp.y) * cel.w);
  } else {
    vec2 a = (p - 0.5) * (bx.z - bx.x) * dm.x * sc * 0.9;
    w = base + dA * a.x + dB * a.y + vec3(0.0, (bx.y + (bx.w - bx.y) * 0.72 - dm.w) * dm.y * sc, 0.0);
    vec2 pp = vec2(mix(bx.x, bx.z, p.x), mix(bx.y + (bx.w - bx.y) * 0.5, bx.w, p.y));
    vUv = vec2(cel.x + pp.x * cel.z, cel.y + (1.0 - pp.y) * cel.w);
  }

  float u = fract(iB.w);
  float ehCapim = step(1.5, iB.w);
  float compEsp = (c <= 8) ? 2.25 : ((c <= 13) ? 1.55 : ((c <= 25) ? 1.15 : 1.0));
  vec3 matiz = mix(vec3(0.84, 0.96, 0.90), vec3(0.98, 0.96, 0.84), u) * compEsp;
  matiz *= mix(1.0, 0.65, ehCapim);
  float esf = cap ? 0.98 : ((0.72 + 0.32 * p.y) * mix(0.55, 1.0, smoothstep(0.0, 0.14, p.y)));
  float sn = sombraN(base);
  float solVis = clamp(uSol.y * 1.12 + 0.08, 0.0, 1.0) * (1.0 - uNuvens * uNuvens * 0.55) * sn;
  vec3 solTint = mix(vec3(1.10, 0.56, 0.30), vec3(1.02, 1.0, 0.94), smoothstep(0.02, 0.32, uSol.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  vec3 luz = matiz * esf * (solVis * solTint * 0.78 + ambTint * 0.44) * uBrilho;

  vLuz = luz;
  vFog = nevoaD(length(uCam.xyz - w));
  vFade = fade;
  gl_Position = uVP * vec4(w, 1.0);
}`;

var FS = IGN_FS + `
in highp vec2 vUv;
in mediump vec3 vLuz;
in mediump float vFog;
in mediump float vFade;
uniform sampler2D uAtlasB;
void main() {
  vec4 t = texture(uAtlasB, vUv);
  if (t.a < 0.45) discard;
  vec3 c = t.rgb * t.rgb;
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(vec3(l), c, 1.12) * vLuz * 0.52 * mix(0.45, 1.0, vFade);
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  c = sqrt(c) * mix(0.75, 1.0, smoothstep(0.02, 0.25, uSol.y));
  o = vec4(mix(c, uFogCor.rgb, vFog), 1.0);
}`;

function hash01(ix, iz, s) {
  var h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{ relevo: object, bvMetros?: number[], toque?: boolean, visivel?: boolean }} opc
 */
export async function criaFloraEstado(gl, opc) {
  var atlas = await carregaAtlasBiomas(gl);
  var P = criaPrograma(gl, 'flora_estado', { vs: VS, fs: FS });
  gl.useProgram(P.p);
  gl.uniform4fv(P.u.uCel, atlas.cel);
  gl.uniform4fv(P.u.uDim, atlas.dim);
  gl.uniform4fv(P.u.uBox, atlas.box);

  var toque = !!opc.toque;
  var PASSO_1A = toque ? 6.4 : 5.0;
  var RAIO_1A = toque ? 150 : 210;
  var PASSO_1B = toque ? 12.0 : 9.6;
  var RAIO_1B = toque ? 380 : 520;
  var PASSO_2 = toque ? 25 : 21;
  var RAIO_2 = toque ? 900 : 1320;
  var MAX_INST = toque ? 3200 : 7600;
  var PASSO_C = toque ? 4.2 : 3.2;
  var RAIO_C = toque ? 90 : 120;
  var MAX_CAPIM = toque ? 1600 : 3800;

  var visivel = opc.visivel !== false;
  var bv = opc.bvMetros || [0, 0];
  var relevo = opc.relevo;
  var ocupacaoFn = opc.ocupacaoCidadeFn || null;
  var ocupadoFn = opc.ocupadoFn || null;
  var raio3dFn = opc.raio3dFn || null;

  function aguaPonto(ax, az) {
    var ah = relevo.hidro ? relevo.hidro(ax, az) : null;
    if (ah && ah.temHidro && ah.agua > 0.30) return true;
    var as = relevo.dosselSat ? relevo.dosselSat(ax, az) : null;
    return Boolean(as && as.temSat && (as.agua || as.alga));
  }

  function ehDiqueEstreito(wx, wz, hd, sat) {
    if ((aguaPonto(wx + 26, wz) && aguaPonto(wx - 26, wz)) ||
        (aguaPonto(wx, wz + 26) && aguaPonto(wx, wz - 26)) ||
        (aguaPonto(wx + 17, wz + 17) && aguaPonto(wx - 17, wz - 17)) ||
        (aguaPonto(wx + 17, wz - 17) && aguaPonto(wx - 17, wz + 17))) return true;
    var ehMataFechada = (hd && hd.temHidro && hd.mata >= 0.45) || (sat && sat.temSat && sat.canopy >= 0.36);
    if (!ehMataFechada) {
      return (aguaPonto(wx + 58, wz) && aguaPonto(wx - 58, wz)) ||
             (aguaPonto(wx, wz + 58) && aguaPonto(wx, wz - 58)) ||
             (aguaPonto(wx + 41, wz + 41) && aguaPonto(wx - 41, wz - 41)) ||
             (aguaPonto(wx + 41, wz - 41) && aguaPonto(wx - 41, wz + 41));
    }
    return false;
  }

  var bufArv = bufferDinamico(gl, gl.ARRAY_BUFFER, MAX_INST * F_INST * 4);
  var vaoArv = gl.createVertexArray();
  gl.bindVertexArray(vaoArv);
  atributo(gl, 3, bufArv, 4, F_INST, 0, 1);
  atributo(gl, 4, bufArv, 4, F_INST, 4, 1);
  gl.bindVertexArray(null);

  var bufCap = bufferDinamico(gl, gl.ARRAY_BUFFER, MAX_CAPIM * F_INST * 4);
  var vaoCap = gl.createVertexArray();
  gl.bindVertexArray(vaoCap);
  atributo(gl, 3, bufCap, 4, F_INST, 0, 1);
  atributo(gl, 4, bufCap, 4, F_INST, 4, 1);
  gl.bindVertexArray(null);

  var dadosArv = new Float32Array(MAX_INST * F_INST);
  var dadosCap = new Float32Array(MAX_CAPIM * F_INST);
  var countArv = 0, countCap = 0;
  var lastCx = 1e12, lastCz = 1e12, lastBlocos = -1;
  var lastCxC = 1e12, lastCzC = 1e12, lastBlocosC = -1;
  var lastSatVer = -1, lastHidroVer = -1, lastSatRebuildMs = 0, lastR3dOn = false;
  var altFadeArv = 0, altFadeCap = 0;
  var estado = { instancias: 0, capim: 0, ativo: false };

  var CEL_MATA_PERTO = [26, 27, 28];
  var CEL_MATA_LONGE = [29, 30, 31];
  var CEL_CAIMBE = [0, 1, 2];
  var CEL_MURICI = [6, 7];
  var CEL_BURITI = [9, 10, 11];
  var CEL_CAPIM_SECO = [14, 15, 16];
  var CEL_CAPIM_VERDE = [17, 18, 19];
  var CEL_CAPIM_REBROTA = [22, 23];
  var CEL_CUPIM = [24, 25];

  function escolheMataEstratificada(rEsp, h5, anel2) {
    if (anel2) {
      return {
        cel: CEL_MATA_LONGE[Math.floor(rEsp * CEL_MATA_LONGE.length) % CEL_MATA_LONGE.length],
        esc: 0.95 + h5 * 0.35
      };
    }
    if (rEsp < 0.34) return { cel: CEL_MATA_PERTO[0], esc: 0.78 + h5 * 0.38 };
    if (rEsp < 0.78) return { cel: CEL_MATA_PERTO[1], esc: 0.76 + h5 * 0.34 };
    if (rEsp < 0.95) return { cel: CEL_MATA_PERTO[2], esc: 0.72 + h5 * 0.28 };
    return { cel: 9, esc: 0.65 + h5 * 0.22 };
  }

  function preencheArvores(cx, cz) {
    lastCx = cx; lastCz = cz; lastBlocos = relevo.prontos();
    if (relevo.satVegVersao) lastSatVer = relevo.satVegVersao();
    if (relevo.hidroVersao) lastHidroVer = relevo.hidroVersao();
    var r3d = raio3dFn ? raio3dFn() : 0;
    lastR3dOn = r3d > 0;
    var n = 0;
    function adicionaCelula(gx, gz, passo, faixa) {
      if (n >= MAX_INST) return;
      var anel2 = (faixa === 2);
      var seedOff = faixa === 2 ? 200 : (faixa === 1 ? 100 : 0);
      var r0 = hash01(gx, gz, seedOff + 1);
      var jx = (hash01(gx, gz, seedOff + 2) - 0.5) * passo * 0.88;
      var jz = (hash01(gx, gz, seedOff + 3) - 0.5) * passo * 0.88;
      var wx = (gx + 0.5) * passo + jx;
      var wz = (gz + 0.5) * passo + jz;
      var dist = Math.hypot(wx - cx, wz - cz);
      if (faixa === 0 && (dist > RAIO_1A || (r3d > 0 && dist < r3d - 2.0))) return;
      if (faixa === 1 && (dist <= RAIO_1A || dist > RAIO_1B)) return;
      if (faixa === 2 && (dist <= RAIO_1B || dist > RAIO_2)) return;

      var b = relevo.bioma(wx, wz);
      if (b.agua > 0.22) return;
      var oc = ocupacaoFn ? ocupacaoFn(wx, wz) : -1;
      if (oc === 1 || (ocupadoFn && ocupadoFn(wx, wz))) return;

      var hd = relevo.hidro ? relevo.hidro(wx, wz) : { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
      if (hd.temHidro && (hd.agua > 0.16 || hd.areia > 0.20)) return;
      var sat = relevo.dosselSat ? relevo.dosselSat(wx, wz) : { temSat: false, canopy: 0, alga: false, agua: false, areiaSat: false, luma: 0.3 };
      var algaReal = sat.alga && !(hd.temHidro && hd.mata > 0.50);
      if (sat.temSat && (sat.agua || algaReal || sat.areiaSat)) return;

      var emCidade = (oc === 0 || oc === 2);
      var emParque = (oc === 2);
      if (!emParque && ehDiqueEstreito(wx, wz, hd, sat)) return;
      var mataEff = hd.temHidro ? Math.max(hd.mata, sat.temSat ? sat.canopy * 0.85 : 0) : (sat.temSat ? sat.canopy : 0);
      var prob = 0, cel = 26, esc = 1.0;
      var rEsp = hash01(gx, gz, seedOff + 4);
      var h5 = hash01(gx, gz, seedOff + 5);

      if (hd.temHidro || sat.temSat) {
        if (mataEff >= 0.32 || (!hd.temHidro && sat.canopy >= 0.22)) {
          var densM = Math.max(mataEff, sat.canopy);
          prob = Math.min(0.99, 0.84 + densM * 0.15);
          if (r0 > prob) return;
          var estM = escolheMataEstratificada(rEsp, h5, anel2);
          cel = estM.cel; esc = estM.esc;
        } else if (hd.temHidro && hd.vereda >= 0.25 && !anel2) {
          prob = 0.65;
          if (r0 > prob) return;
          cel = CEL_BURITI[Math.floor(hash01(gx, gz, 6) * CEL_BURITI.length) % CEL_BURITI.length];
          esc = 0.72 + h5 * 0.28;
        } else {
          if (anel2) {
            if (!(oc < 0 && b.mata > 0.54 && (!sat.temSat || sat.luma < 0.34) && (!hd.temHidro || hd.areia < 0.12))) return;
            prob = 0.86;
            if (r0 > prob) return;
            var estM2 = escolheMataEstratificada(rEsp, h5, true);
            cel = estM2.cel; esc = estM2.esc;
          } else if (faixa === 0 && (mataEff < 0.18 && (!emParque || mataEff < 0.12))) {
            if (emCidade) {
              if (mataEff < 0.14 || (sat.temSat && sat.luma > 0.46)) return;
              prob = 0.28;
              if (r0 > prob) return;
              cel = rEsp < 0.5 ? 26 : 27;
              esc = 0.48 + h5 * 0.26;
            } else {
              if (sat.temSat && sat.luma > 0.52) return;
              prob = 0.16 + b.mata * 0.25;
              if (r0 > prob) return;
              var veredaP0 = hash01(Math.floor(gx / 6), Math.floor(gz / 6), 19);
              if (veredaP0 > 0.68 && rEsp < 0.44) {
                cel = CEL_BURITI[Math.floor(hash01(gx, gz, 6) * CEL_BURITI.length) % CEL_BURITI.length];
                esc = 0.72 + h5 * 0.25;
              } else if (rEsp < 0.60) {
                cel = CEL_CAIMBE[Math.floor(hash01(gx, gz, 6) * CEL_CAIMBE.length) % CEL_CAIMBE.length];
                esc = 0.82 + h5 * 0.38;
              } else {
                cel = CEL_MURICI[Math.floor(hash01(gx, gz, 6) * CEL_MURICI.length) % CEL_MURICI.length];
                esc = 0.82 + h5 * 0.38;
              }
            }
          } else if (emParque) {
            if (mataEff < 0.12 || (sat.temSat && sat.luma > 0.46)) return;
            prob = 0.36;
            if (r0 > prob) return;
            cel = rEsp < 0.20 ? 9 : (rEsp < 0.60 ? 26 : 27);
            esc = rEsp < 0.20 ? (0.65 + h5 * 0.22) : (0.65 + h5 * 0.32);
          } else if (emCidade) {
            if (mataEff < 0.14 || (sat.temSat && sat.luma > 0.46)) return;
            prob = 0.32;
            if (r0 > prob) return;
            cel = rEsp < 0.5 ? 26 : 27;
            esc = 0.48 + h5 * 0.28;
          } else {
            if (sat.temSat && sat.luma > 0.52) return;
            if (b.mata > 0.55 && (!sat.temSat || sat.luma < 0.34)) {
              prob = 0.84;
              if (r0 > prob) return;
              var estMr = escolheMataEstratificada(rEsp, h5, false);
              cel = estMr.cel; esc = estMr.esc;
            } else {
              prob = 0.20 + b.mata * 0.35;
              if (r0 > prob) return;
              var veredaPatch = hash01(Math.floor(gx / 6), Math.floor(gz / 6), 19);
              if (veredaPatch > 0.68 && rEsp < 0.44) {
                cel = CEL_BURITI[Math.floor(hash01(gx, gz, 6) * CEL_BURITI.length) % CEL_BURITI.length];
                esc = 0.72 + h5 * 0.25;
              } else if (rEsp < 0.60) {
                cel = CEL_CAIMBE[Math.floor(hash01(gx, gz, 6) * CEL_CAIMBE.length) % CEL_CAIMBE.length];
                esc = 0.85 + h5 * 0.40;
              } else {
                cel = CEL_MURICI[Math.floor(hash01(gx, gz, 6) * CEL_MURICI.length) % CEL_MURICI.length];
                esc = 0.85 + h5 * 0.40;
              }
            }
          }
        }
      } else {
        if (anel2) return;
        var h5f = hash01(gx, gz, 5);
        prob = emParque ? 0.72 : (emCidade ? 0.16 : (b.mata > 0.45 ? 0.88 : (b.mata > 0.20 ? 0.58 : 0.40)));
        if (r0 > prob) return;
        if (emParque) {
          cel = rEsp < 0.15 ? 9 : (rEsp < 0.55 ? 26 : 27);
          esc = rEsp < 0.15 ? 0.72 : (0.68 + h5f * 0.35);
        } else if (emCidade) {
          cel = rEsp < 0.5 ? 26 : 27;
          esc = 0.48 + h5f * 0.26;
        } else if (b.mata > 0.38) {
          var estMf = escolheMataEstratificada(rEsp, h5f, false);
          cel = estMf.cel; esc = estMf.esc;
        } else {
          var veredaFallback = hash01(Math.floor(gx / 6), Math.floor(gz / 6), 19);
          if (veredaFallback > 0.68 && rEsp < 0.44) {
            cel = CEL_BURITI[Math.floor(hash01(gx, gz, 6) * CEL_BURITI.length) % CEL_BURITI.length];
            esc = 0.72 + h5f * 0.25;
          } else if (rEsp < 0.60) {
            cel = CEL_CAIMBE[Math.floor(hash01(gx, gz, 6) * CEL_CAIMBE.length) % CEL_CAIMBE.length];
            esc = 0.85 + h5f * 0.40;
          } else {
            cel = CEL_MURICI[Math.floor(hash01(gx, gz, 6) * CEL_MURICI.length) % CEL_MURICI.length];
            esc = 0.85 + h5f * 0.40;
          }
        }
      }

      var wy = relevo.altura(wx, wz) - 0.9;
      var ang = hash01(gx, gz, 7) * Math.PI * 2;
      var o = n * F_INST;
      dadosArv[o] = wx;
      dadosArv[o + 1] = wy;
      dadosArv[o + 2] = wz;
      dadosArv[o + 3] = esc;
      dadosArv[o + 4] = Math.cos(ang);
      dadosArv[o + 5] = Math.sin(ang);
      dadosArv[o + 6] = cel;
      dadosArv[o + 7] = hash01(gx, gz, 8);
      n++;
    }

    var gx0a = Math.floor((cx - RAIO_1A) / PASSO_1A), gx1a = Math.floor((cx + RAIO_1A) / PASSO_1A);
    var gz0a = Math.floor((cz - RAIO_1A) / PASSO_1A), gz1a = Math.floor((cz + RAIO_1A) / PASSO_1A);
    for (var gza = gz0a; gza <= gz1a && n < MAX_INST; gza++) {
      for (var gxa = gx0a; gxa <= gx1a && n < MAX_INST; gxa++) {
        adicionaCelula(gxa, gza, PASSO_1A, 0);
      }
    }
    var gx0 = Math.floor((cx - RAIO_1B) / PASSO_1B), gx1 = Math.floor((cx + RAIO_1B) / PASSO_1B);
    var gz0 = Math.floor((cz - RAIO_1B) / PASSO_1B), gz1 = Math.floor((cz + RAIO_1B) / PASSO_1B);
    for (var gz = gz0; gz <= gz1 && n < MAX_INST; gz++) {
      for (var gx = gx0; gx <= gx1 && n < MAX_INST; gx++) {
        adicionaCelula(gx, gz, PASSO_1B, 1);
      }
    }
    var gx20 = Math.floor((cx - RAIO_2) / PASSO_2), gx21 = Math.floor((cx + RAIO_2) / PASSO_2);
    var gz20 = Math.floor((cz - RAIO_2) / PASSO_2), gz21 = Math.floor((cz + RAIO_2) / PASSO_2);
    for (var gz2 = gz20; gz2 <= gz21 && n < MAX_INST; gz2++) {
      for (var gx2 = gx20; gx2 <= gx21 && n < MAX_INST; gx2++) {
        adicionaCelula(gx2, gz2, PASSO_2, 2);
      }
    }

    countArv = n;
    estado.instancias = countArv;
    if (countArv > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufArv);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dadosArv.subarray(0, countArv * F_INST));
    }
  }

  function preencheCapim(cx, cz) {
    lastCxC = cx; lastCzC = cz; lastBlocosC = relevo.prontos();
    var gx0 = Math.floor((cx - RAIO_C) / PASSO_C), gx1 = Math.floor((cx + RAIO_C) / PASSO_C);
    var gz0 = Math.floor((cz - RAIO_C) / PASSO_C), gz1 = Math.floor((cz + RAIO_C) / PASSO_C);
    var n = 0;
    for (var gz = gz0; gz <= gz1 && n < MAX_CAPIM; gz++) {
      for (var gx = gx0; gx <= gx1 && n < MAX_CAPIM; gx++) {
        var r0 = hash01(gx, gz, 31);
        var jx = (hash01(gx, gz, 32) - 0.5) * PASSO_C * 0.90;
        var jz = (hash01(gx, gz, 33) - 0.5) * PASSO_C * 0.90;
        var wx = (gx + 0.5) * PASSO_C + jx;
        var wz = (gz + 0.5) * PASSO_C + jz;
        if (Math.hypot(wx - cx, wz - cz) > RAIO_C) continue;

        var b = relevo.bioma(wx, wz);
        if (b.agua > 0.20) continue;
        var ocC = ocupacaoFn ? ocupacaoFn(wx, wz) : -1;
        if (ocC === 1 || (ocupadoFn && ocupadoFn(wx, wz))) continue;
        if (ocC !== 2 && ehDiqueEstreito(wx, wz)) continue;
        var hdC = relevo.hidro ? relevo.hidro(wx, wz) : { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
        if (hdC.temHidro && (hdC.agua > 0.14 || hdC.areia > 0.18)) continue;
        var satC = relevo.dosselSat ? relevo.dosselSat(wx, wz) : null;
        var algaRealC = satC && satC.alga && !(hdC.temHidro && hdC.mata > 0.50);
        if (satC && satC.temSat && (satC.agua || algaRealC || satC.areiaSat || satC.luma > 0.48)) continue;
        var mataC = hdC.temHidro ? Math.max(hdC.mata, satC && satC.temSat ? satC.canopy * 0.85 : 0) : (satC && satC.temSat ? satC.canopy : 0);
        var emMataSat = mataC >= 0.22;
        if (ocC === 0 && !emMataSat) continue;
        var ehFloresta = emMataSat || b.mata > 0.40;

        var prob = ehFloresta ? 0.94 : 0.72;
        if (r0 > prob) continue;

        var rEsp = hash01(gx, gz, 34);
        var h36 = hash01(gx, gz, 36);
        var cel, esc;
        if (ehFloresta) {
          if (rEsp < 0.28) {
            cel = CEL_MATA_PERTO[0];
            esc = 0.38 + h36 * 0.34;
          } else if (rEsp < 0.44) {
            cel = 5;
            esc = 0.55 + h36 * 0.40;
          } else if (rEsp < 0.76) {
            cel = CEL_CAPIM_VERDE[Math.floor(hash01(gx, gz, 35) * CEL_CAPIM_VERDE.length) % CEL_CAPIM_VERDE.length];
            esc = 1.35 + h36 * 0.95;
          } else {
            cel = CEL_CAPIM_REBROTA[Math.floor(hash01(gx, gz, 35) * CEL_CAPIM_REBROTA.length) % CEL_CAPIM_REBROTA.length];
            esc = 1.45 + h36 * 0.90;
          }
        } else if (b.mata < 0.28 && rEsp > 0.93) {
          cel = CEL_CUPIM[Math.floor(hash01(gx, gz, 35) * CEL_CUPIM.length) % CEL_CUPIM.length];
          esc = 0.95 + h36 * 0.55;
        } else if (b.mata > 0.35 || rEsp < 0.42) {
          cel = CEL_CAPIM_VERDE[Math.floor(hash01(gx, gz, 35) * CEL_CAPIM_VERDE.length) % CEL_CAPIM_VERDE.length];
          esc = 1.25 + h36 * 0.85;
        } else {
          cel = CEL_CAPIM_SECO[Math.floor(hash01(gx, gz, 35) * CEL_CAPIM_SECO.length) % CEL_CAPIM_SECO.length];
          esc = 1.30 + h36 * 0.90;
        }

        var wy = relevo.altura(wx, wz) - 0.15;
        var ang = hash01(gx, gz, 37) * Math.PI * 2;
        var o = n * F_INST;
        dadosCap[o] = wx;
        dadosCap[o + 1] = wy;
        dadosCap[o + 2] = wz;
        dadosCap[o + 3] = esc;
        dadosCap[o + 4] = Math.cos(ang);
        dadosCap[o + 5] = Math.sin(ang);
        dadosCap[o + 6] = cel;
        dadosCap[o + 7] = 2.0 + hash01(gx, gz, 38) * 0.95;
        n++;
      }
    }
    countCap = n;
    estado.capim = countCap;
    if (countCap > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufCap);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dadosCap.subarray(0, countCap * F_INST));
    }
  }

  return {
    estado: estado,
    defineVisivel: function (v) { visivel = !!v; },
    reancora: function () { lastBlocos = -1; lastBlocosC = -1; },
    atualiza: function (dt, pose, agl) {
      if (!visivel || agl >= 1550) {
        altFadeArv = 0; altFadeCap = 0;
        estado.ativo = false;
        return;
      }
      var t = Math.max(0, Math.min(1, (1550 - agl) / 500));
      altFadeArv = t * t * (3 - 2 * t);
      estado.ativo = altFadeArv > 0.01;
      var agoraMs = performance.now();
      var satVerAtual = relevo.satVegVersao ? relevo.satVegVersao() : -1;
      var hidroVerAtual = relevo.hidroVersao ? relevo.hidroVersao() : -1;
      var mudouMapa = (satVerAtual !== lastSatVer || hidroVerAtual !== lastHidroVer) && (agoraMs - lastSatRebuildMs > 350);
      var r3dAgora = (raio3dFn ? raio3dFn() : 0) > 0;
      var mudouR3d = r3dAgora !== lastR3dOn;
      if (mudouR3d || mudouMapa || Math.hypot(pose.x - lastCx, pose.z - lastCz) > 55 || relevo.prontos() !== lastBlocos) {
        if (mudouMapa) lastSatRebuildMs = agoraMs;
        preencheArvores(pose.x, pose.z);
      }

      if (agl < 220) {
        var tc = Math.max(0, Math.min(1, (220 - agl) / 80));
        altFadeCap = tc * tc * (3 - 2 * tc);
        if (mudouMapa || Math.hypot(pose.x - lastCxC, pose.z - lastCzC) > 24 || relevo.prontos() !== lastBlocosC) {
          preencheCapim(pose.x, pose.z);
        }
      } else {
        altFadeCap = 0;
      }
    },
    desenha: function (R, gl2) {
      if (!visivel) return;
      if (altFadeArv > 0.01 && countArv) {
        R.usa(P);
        gl2.uniform1f(P.u.uMaxDist, RAIO_2);
        gl2.uniform1f(P.u.uAltFade, altFadeArv);
        gl2.bindVertexArray(vaoArv);
        gl2.drawArraysInstanced(gl2.TRIANGLES, 0, 18, countArv);
        R.conta(18, countArv);
      }
      if (altFadeCap > 0.01 && countCap) {
        R.usa(P);
        gl2.uniform1f(P.u.uMaxDist, RAIO_C);
        gl2.uniform1f(P.u.uAltFade, altFadeCap);
        gl2.bindVertexArray(vaoCap);
        gl2.drawArraysInstanced(gl2.TRIANGLES, 0, 12, countCap);
        R.conta(12, countCap);
      }
      gl2.bindVertexArray(null);
    }
  };
}
