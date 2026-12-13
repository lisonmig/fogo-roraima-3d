/* gl/sub_bosque_estado.js — Sub-bosque 3D escaneado real (Poly Haven CC0, sombreado com o relevo do estado) para pouso em alta fidelidade.
   Lê em modo somente leitura ../../mundo/plantas_reais/<especie>/modelo_l*.bin + texturas.
   Usa UNIDADES 3 (uDif) e 4 (uNor) sem conflitar com relevo/satélite/hidro/atlas.
   Guiado pela pirâmide hidrográfica 10 m (água, mata, areia, vereda) + satélite + máscara urbana:
   ZERO plantas em água, rios, praias/bancos de areia do Rio Branco, lagoas de ETE, prédios ou ruas! */
import { criaPrograma } from './nucleo.js';
import { IGN_FS } from './progs_perto.js';

var CEL = 4, RAIO = 44, LOD_D = [2.6, 8.0], AGL_MAX = 72;
var R_TERRA = 6371000.0;
var BASE = new URL('../../../mundo/plantas_reais/', import.meta.url).href;

var ESPECIES = [
  { id: 'fern_02', esc: [1.6, 3.0], dens: [2.0, 0, 2.2] },
  { id: 'shrub_03', esc: [1.7, 2.8], dens: [1.1, 0.14, 1.2], lodMin: 1 },
  { id: 'calathea_orbifolia_01', esc: [1.8, 3.0], dens: [1.3, 0, 1.5], lodMin: 1 },
  { id: 'weed_plant_02', esc: [1.9, 3.6], dens: [1.4, 0.45, 1.4] },
  { id: 'dry_branches_medium_01', esc: [1.0, 1.7], dens: [0.55, 0.22, 0.28] },
  { id: 'shrub_04', esc: [1.5, 2.4], dens: [0.45, 0.40, 0.35], lodMin: 1 },
  { id: 'shrub_02', esc: [1.3, 2.2], dens: [0.45, 0.05, 0.35], lodMin: 1 },
  { id: 'single_root', esc: [1.1, 1.8], dens: [0.25, 0, 0.06], lodMin: 1 },
  { id: 'tree_stump_02', esc: [0.7, 1.1], dens: [0.07, 0, 0] },
  { id: 'dead_tree_trunk_02', esc: [0.9, 1.5], dens: [0.05, 0, 0], lodMin: 1 },
  { id: 'anthurium_botany_01', esc: [1.6, 2.6], dens: [0.45, 0, 0.40], lodMin: 1 },
  { id: 'pachira_aquatica_01', esc: [1.8, 3.2], dens: [0.40, 0, 0.25], lodMin: 1 }
];

var VS = `
#define SOL uSol.xyz
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec2 aU;
layout(location=3) in vec4 iA; /* x, y, z, esc */
layout(location=4) in vec4 iB; /* ang, kLuz, matiz, emMata */
out highp vec2 vuv;
out mediump vec3 vcor;
out mediump vec3 vad;
out mediump float vFog;
out mediump float vD;
out highp vec3 vW;
out mediump vec3 vN;
vec2 gira(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
void main() {
  vec3 p = aP * iA.w;
  p.xz = gira(p.xz, iB.x);
  vec3 n = normalize(aN);
  n.xz = gira(n.xz, iB.x);
  vec3 wa = iA.xyz + p;
  float hag = max(0.0, wa.y - iA.y);
  float ph = mod(wa.x * 2.0 + wa.z * 3.0, 6.28318);
  float b = sin(uTempo * 1.3 + ph) * 0.5 + sin(uTempo * 2.7 + ph * 2.1) * 0.25;
  wa += vec3(b, b * 0.4, b * 0.7) * 0.012 * hag * hag;
  {
    vec2 dc = wa.xz - (uCam.xz + uOrg.xz);
    float dd = length(dc);
    float pc = (1.0 - smoothstep(0.3, 1.3, dd)) * smoothstep(-0.5, 0.6, uCam.y + uOrg.y - wa.y) * min(hag * 0.9, 1.2);
    wa.xz += dc / max(dd, 0.05) * pc * 0.6;
    wa.y -= pc * 0.25 * hag;
  }
  vec3 w = wa - uOrg.xyz;
  vec2 relC = w.xz - uCam.xz;
  w.y -= dot(relC, relC) * ${(1 / (2 * R_TERRA)).toExponential(6)};
  vec3 V = uCam.xyz - w;
  float dist = length(V);
  V /= max(dist, 0.001);
  if (dot(n, V) < 0.0) n = -n;

  float emMata = iB.w;
  float dossel = mix(1.0, 0.52, emMata);
  float ndl = max(dot(n, SOL), 0.0) * (1.0 - uNuvens * uNuvens * 0.65) * sombraN(w) * dossel;
  float topo = n.y * 0.5 + 0.5;
  float tr = max(-n.y, 0.0) * 0.42 + pow(max(dot(-V, SOL), 1e-4), 3.0) * 0.75;
  vec3 solTint = mix(vec3(1.14, 0.60, 0.34), vec3(1.03, 1.0, 0.94), smoothstep(0.02, 0.32, SOL.y));
  vec3 ambTint = mix(uZen.rgb, uFogCor.rgb, 0.52);
  vec3 amb = ambTint * (0.42 + 0.58 * topo * topo) * mix(1.0, 0.85, emMata);
  vec3 dirL = solTint * ndl + vec3(0.34, 0.66, 0.16) * tr * 0.42 * (1.0 - uNuvens * 0.65);
  float aoPe = mix(0.55, 1.0, smoothstep(0.0, 0.35, hag));
  vcor = mix(vec3(0.84, 0.97, 0.94), vec3(1.08, 0.99, 0.84), iB.z) * (amb + dirL) * iB.y * aoPe * uBrilho;

  vec3 H = normalize(SOL + V);
  float espSol = pow(max(dot(n, H), 1e-4), 36.0) * 0.32 * dossel;
  vad = solTint * espSol * uBrilho;
  vFog = nevoaD(dist);
  vD = length(w.xz - uCam.xz);
  vW = w;
  vN = n;
  vuv = aU;
  gl_Position = uVP * vec4(w, 1.0);
}`;

var FS = IGN_FS + `
in highp vec2 vuv;
in mediump vec3 vcor;
in mediump vec3 vad;
in mediump float vFog;
in mediump float vD;
in highp vec3 vW;
in mediump vec3 vN;
uniform sampler2D uDif;
uniform sampler2D uNor;
uniform mediump float uCorte;
void main() {
  vec4 d = texture(uDif, vuv);
  if (d.a < uCorte) discard;
  if (ign() < smoothstep(36.0, 44.0, vD)) discard;
  vec3 N = normalize(vN);
  vec3 dp1 = dFdx(vW), dp2 = dFdy(vW);
  vec2 du1 = dFdx(vuv), du2 = dFdy(vuv);
  vec3 T = dp1 * du2.y - dp2 * du1.y;
  float tl = length(T);
  float relevo = 1.0;
  if (tl > 1e-6) {
    T /= tl;
    vec3 B = normalize(cross(N, T));
    vec3 tn = texture(uNor, vuv).xyz * 2.0 - 1.0;
    vec3 Nn = normalize(T * tn.x + B * tn.y + N * tn.z);
    relevo = 0.68 + 0.32 * clamp(dot(Nn, N) + (Nn.y - N.y) * 0.75, 0.0, 1.4);
  }
  vec3 c = (d.rgb * d.rgb) * vcor * relevo + vad;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  c = sqrt(c) * mix(0.75, 1.0, smoothstep(0.02, 0.25, uSol.y));
  o = vec4(mix(c, uFogCor.rgb, vFog), 1.0);
}`;

function hash(x, z, k) {
  var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

async function textura(gl, url) {
  var r = await fetch(url);
  if (!r.ok) throw new Error('textura sub_bosque ' + url + ': HTTP ' + r.status);
  var img = await createImageBitmap(await r.blob());
  gl.activeTexture(gl.TEXTURE3);
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  img.close();
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.activeTexture(gl.TEXTURE0);
  return t;
}

async function carregaEspecie(gl, esp) {
  var base = BASE + esp.id + '/';
  var info = await (await fetch(base + 'modelo.json')).json();
  var mats = {};
  for (var nm in info.materiais) {
    var m = info.materiais[nm];
    mats[nm] = { d: await textura(gl, base + m.diff), n: m.nor ? await textura(gl, base + m.nor) : null, corte: m.alfa === 'MASK' ? m.corte : m.alfa === 'BLEND' ? 0.4 : 0.02 };
  }
  var lods = [];
  for (var l = 0; l < info.lods.length; l++) {
    var L = info.lods[l], buf = await (await fetch(base + 'modelo_l' + l + '.bin')).arrayBuffer(), nv = L.nVert, o = 0;
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bv); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, 0, nv * 24), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); o = nv * 12;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 4, o); o += nv * 4;
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, o); o += nv * 8;
    var bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(buf, o, L.nIdx * 4), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    var tris = L.variantes.map(function (v) { return v.faixas.reduce(function (s, f) { return s + f.n / 3; }, 0); });
    lods.push({ vao: vao, bi: bi, variantes: L.variantes, tris: tris, inst: L.variantes.map(function () { return []; }), ini: [], n: [] });
  }
  return { esp: esp, mats: mats, lods: lods, nVar: info.lods[0].variantes.length };
}

export function criaSubBosqueEstado(gl, opc) {
  var relevo = opc.relevo;
  var ocupacaoFn = opc.ocupacaoCidadeFn || null;
  var toque = !!opc.toque;
  var visivel = opc.visivel !== false;
  var orcTris = toque ? 95000 : 165000;
  var P = null, especies = [], pronto = false, celAnt = null, lastVer = -1;
  var estado = { plantas: 0, tris: 0, ativo: false, carregado: false };

  try {
    P = criaPrograma(gl, 'sub_bosque_estado', { vs: VS, fs: FS });
    gl.useProgram(P.p);
    gl.uniform1i(P.u.uDif, 3);
    gl.uniform1i(P.u.uNor, 4);
  } catch (e) { console.error('sub_bosque_estado:', e); }

  if (P) {
    (async function carregaProgressivo() {
      var fila = ESPECIES.slice();
      var con = 4;
      async function worker() {
        while (fila.length) {
          var esp = fila.shift();
          try {
            var sp = await carregaEspecie(gl, esp);
            especies.push(sp);
            pronto = true;
            estado.carregado = true;
            celAnt = null;
          } catch (e) {
            console.warn('sub_bosque_estado modelo:', esp.id, e && e.message);
          }
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()]);
    })();
  }

  function classeIdx(x, z) {
    var b = relevo.bioma(x, z);
    if (b.agua > 0.22) return -1;
    var oc = ocupacaoFn ? ocupacaoFn(x, z) : -1;
    if (oc === 1) return -1;
    var h = relevo.hidro ? relevo.hidro(x, z) : { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
    if (h.temHidro && (h.agua > 0.14 || h.areia > 0.18)) return -1;
    var sat = relevo.dosselSat ? relevo.dosselSat(x, z) : { temSat: false, canopy: 0, alga: false, agua: false, areiaSat: false, luma: 0.3 };
    var algaReal = sat.alga && !(h.temHidro && h.mata > 0.50);
    if (sat.temSat && (sat.agua || algaReal || sat.areiaSat)) return -1;

    var mataEff = h.temHidro ? Math.max(h.mata, sat.temSat ? sat.canopy * 0.85 : 0) : (sat.temSat ? sat.canopy : b.mata);
    if (oc === 0 && mataEff < 0.25) return -1;
    if (mataEff >= 0.30) return 0; // Mata densa / verdão
    if (h.temHidro && h.vereda >= 0.25) return 2; // Vereda
    if (oc === 2) return 0; // Parque arborizado
    if (oc < 0 && !(sat.temSat && sat.luma > 0.50)) return 1; // Lavrado aberto
    return -1;
  }

  function monta(cx, cz, pose) {
    especies.forEach(function (s) { s.lods.forEach(function (l) { l.inst.forEach(function (a) { a.length = 0; }); }); });
    var lista = [], r = Math.ceil(RAIO / CEL), i, j, k, q;
    for (j = -r; j <= r; j++) for (i = -r; i <= r; i++) {
      var gx = cx + i, gz = cz + j, x0 = gx * CEL, z0 = gz * CEL, mx = x0 + CEL / 2, mz = z0 + CEL / 2;
      var dc = Math.hypot(mx - pose.x, mz - pose.z); if (dc > RAIO + CEL) continue;
      var cl = classeIdx(mx, mz); if (cl < 0) continue;
      for (k = 0; k < especies.length; k++) {
        var s = especies[k], dens = s.esp.dens[cl]; if (!dens) continue;
        var n = Math.floor(dens) + (hash(gx, gz, k * 7 + 1) < dens % 1 ? 1 : 0);
        for (q = 0; q < n; q++) {
          var x = x0 + hash(gx, gz, k * 131 + q * 17 + 3) * CEL, z = z0 + hash(gx, gz, k * 131 + q * 17 + 5) * CEL;
          var d = Math.hypot(x - pose.x, z - pose.z); if (d > RAIO) continue;
          var clPt = classeIdx(x, z);
          if (clPt < 0) continue;
          lista.push({ d: d, s: s, x: x, z: z, emMata: clPt === 0 ? 1.0 : 0.0, h: hash(gx, gz, k * 131 + q * 17 + 9), v: Math.floor(hash(gx, gz, k * 131 + q * 17 + 11) * s.nVar) });
        }
      }
    }
    lista.sort(function (a, b) { return a.d - b.d; });
    var tris = 0, cont = 0;
    for (i = 0; i < lista.length; i++) {
      var it = lista[i], lv = Math.max(it.s.esp.lodMin || 0, it.d < LOD_D[0] ? 0 : it.d < LOD_D[1] ? 1 : 2), L = it.s.lods[lv], t = L.tris[it.v];
      if (tris + t > orcTris) continue;
      tris += t; cont++;
      var e = it.s.esp.esc, esc = e[0] + (e[1] - e[0]) * it.h, y = relevo.altura(it.x, it.z) - 0.05;
      L.inst[it.v].push(it.x, y, it.z, esc, it.h * 6.283, 0.85 + 0.3 * hash(it.x * 10, it.z * 10, 3), hash(it.x * 7, it.z * 7, 5), it.emMata);
    }
    especies.forEach(function (s) {
      s.lods.forEach(function (L) {
        var tot = 0; L.inst.forEach(function (a) { tot += a.length; });
        var arr = new Float32Array(tot), o = 0;
        L.inst.forEach(function (a, v) { L.ini[v] = o / 8; L.n[v] = a.length / 8; arr.set(a, o); o += a.length; });
        gl.bindBuffer(gl.ARRAY_BUFFER, L.bi); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      });
    });
    estado.plantas = cont; estado.tris = Math.round(tris);
  }

  return {
    estado: estado,
    defineVisivel: function (v) { visivel = !!v; },
    reancora: function () { celAnt = null; },
    atualiza: function (dt, pose, agl) {
      if (!pronto || !visivel || agl > AGL_MAX) {
        celAnt = null; estado.plantas = 0; estado.ativo = false; return;
      }
      var ver = (relevo.hidroVersao ? relevo.hidroVersao() : 0) + (relevo.satVegVersao ? relevo.satVegVersao() : 0) * 1000 + relevo.prontos() * 100000;
      var cx = Math.floor(pose.x / CEL), cz = Math.floor(pose.z / CEL), ch = cx + ',' + cz;
      if (ch !== celAnt || ver !== lastVer) {
        celAnt = ch; lastVer = ver;
        monta(cx, cz, pose);
      }
      estado.ativo = estado.plantas > 0;
    },
    desenha: function (R, gl2) {
      if (!pronto || !visivel || !estado.plantas) return;
      R.usa(P);
      gl2.disable(gl2.CULL_FACE);
      for (var k = 0; k < especies.length; k++) {
        var s = especies[k];
        for (var l = 0; l < s.lods.length; l++) {
          var L = s.lods[l];
          gl2.bindVertexArray(L.vao);
          for (var v = 0; v < L.variantes.length; v++) {
            var n = L.n[v]; if (!n) continue;
            var off = L.ini[v] * 32;
            gl2.bindBuffer(gl2.ARRAY_BUFFER, L.bi);
            gl2.vertexAttribPointer(3, 4, gl2.FLOAT, false, 32, off);
            gl2.vertexAttribPointer(4, 4, gl2.FLOAT, false, 32, off + 16);
            var fx = L.variantes[v].faixas;
            for (var f = 0; f < fx.length; f++) {
              var mt = s.mats[fx[f].material];
              gl2.activeTexture(gl2.TEXTURE3); gl2.bindTexture(gl2.TEXTURE_2D, mt.d);
              gl2.activeTexture(gl2.TEXTURE4); gl2.bindTexture(gl2.TEXTURE_2D, mt.n || mt.d);
              gl2.uniform1f(P.u.uCorte, mt.corte);
              gl2.drawElementsInstanced(gl2.TRIANGLES, fx[f].n, gl2.UNSIGNED_INT, fx[f].ini * 4, n);
              R.conta(fx[f].n, n);
            }
          }
        }
      }
      gl2.bindVertexArray(null);
      gl2.activeTexture(gl2.TEXTURE0);
    }
  };
}
