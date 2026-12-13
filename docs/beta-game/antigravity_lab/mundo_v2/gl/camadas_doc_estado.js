/* gl/camadas_doc_estado.js — Limites documentais e medições reais em 1 único draw call (WebGL2 puro).
   - 33 Terras Indígenas (FUNAI — verde esmeralda) — território indígena oficial, nunca tratado como passivo
   - 15 Municípios de Roraima (IBGE — âmbar suave)
   - 280 Cicatrizes de Queimadas (INPE — terracota)
   + Consulta geográfica ao vivo em contexto_rr.json: município atual, TI/etnia, estação ANA e sensor PM2.5. */
import { criaPrograma, bufferEstatico } from './nucleo.js';

var R_TERRA = 6371000.0;
var CURVA = (1 / (2 * R_TERRA)).toExponential(6);

var VS = `
layout(location=0) in highp vec2 aXZ;
layout(location=1) in mediump vec2 aNorm;
layout(location=2) in highp vec3 aMeta; /* yAlt, tipo (0=TI, 1=Muni, 2=INPE), lado (+1/-1) */
uniform highp float uAglFade;
out mediump vec3 vCor;
out mediump float vAlfa;
out mediump float vFog;
void main() {
  if (uAglFade <= 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float tipo = aMeta.y;
  vec3 c = vec3(aXZ.x - uOrg.x, aMeta.x, aXZ.y - uOrg.z);
  vec2 rc = c.xz - uCam.xz;
  float dist = length(vec3(rc.x, uCam.y - c.y, rc.y));
  float largM = clamp(dist * 0.0062, 12.0, 180.0) * (tipo < 0.5 ? 1.25 : (tipo > 1.5 ? 0.65 : 0.92));
  vec3 w = c + vec3(aNorm.x * largM, (tipo < 0.5 ? 16.0 : (tipo > 1.5 ? 8.0 : 12.0)) + clamp(dist * 0.0012, 0.0, 36.0), aNorm.y * largM);
  vec2 rel = w.xz - uCam.xz;
  w.y -= dot(rel, rel) * ${CURVA};
  if (tipo < 0.5) vCor = vec3(0.18, 0.88, 0.56);
  else if (tipo < 1.5) vCor = vec3(0.92, 0.72, 0.28);
  else vCor = vec3(0.92, 0.34, 0.18);
  float distFade = 1.0 - smoothstep(tipo > 1.5 ? 75000.0 : 180000.0, tipo > 1.5 ? 140000.0 : 320000.0, dist);
  vAlfa = (tipo < 0.5 ? 0.78 : (tipo > 1.5 ? 0.62 : 0.52)) * uAglFade * distFade;
  vFog = nevoaD(dist) * 0.42;
  gl_Position = uVP * vec4(w, 1.0);
}`;

var FS = `
in mediump vec3 vCor;
in mediump float vAlfa;
in mediump float vFog;
void main() {
  if (vAlfa <= 0.01) discard;
  o = vec4(mix(vCor, uFogCor.rgb, vFog), vAlfa);
}`;

function pontoEmAneis(x, z, item) {
  var b = item.bbox;
  if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
  var aneis = item.aneis || [];
  for (var ai = 0; ai < aneis.length; ai++) {
    var a = aneis[ai], inside = false, n = a.length;
    for (var i = 0, j = n - 2; i < n; j = i, i += 2) {
      var xi = a[i], zi = a[i + 1], xj = a[j], zj = a[j + 1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi)) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

export async function criaCamadasDocEstado(gl, opc) {
  var P = criaPrograma(gl, 'camadas_doc_estado', { vs: VS, fs: FS });
  var altFn = opc.alturaFn;
  var visivel = opc.visivel !== false;
  var baseUrl = (opc.baseUrl || '../camadas_doc/saida/').replace(/\/?$/, '/');

  var vao = null, vboMeta = null, nIdx = 0;
  var rawVerts = null, nVerts = 0, xzArr = null, normArr = null, metaArr = null;
  var ctx = null;
  var aglFade = 1.0;

  try {
    var [rBin, rCtx] = await Promise.all([
      fetch(baseUrl + 'camadas_doc.bin', { cache: 'no-cache' }),
      fetch(baseUrl + 'contexto_rr.json', { cache: 'no-cache' })
    ]);
    if (rCtx.ok) ctx = await rCtx.json();
    if (rBin.ok) {
      var buf = await rBin.arrayBuffer();
      var dv = new DataView(buf);
      if (buf.byteLength >= 32 && String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) === 'CDOC') {
        nVerts = dv.getUint32(8, true);
        nIdx = dv.getUint32(12, true);
        var vOff = dv.getUint32(16, true);
        var iOff = dv.getUint32(20, true);
        rawVerts = new Float32Array(buf, vOff, nVerts * 6);
        var idx = new Uint32Array(buf, iOff, nIdx);
        xzArr = new Float32Array(nVerts * 2);
        normArr = new Float32Array(nVerts * 2);
        metaArr = new Float32Array(nVerts * 3);
        for (var i = 0; i < nVerts; i++) {
          var s = i * 6;
          var x = rawVerts[s], z = rawVerts[s + 1];
          xzArr[i * 2] = x; xzArr[i * 2 + 1] = z;
          normArr[i * 2] = rawVerts[s + 2]; normArr[i * 2 + 1] = rawVerts[s + 3];
          metaArr[i * 3] = altFn(x, z);
          metaArr[i * 3 + 1] = rawVerts[s + 4];
          metaArr[i * 3 + 2] = rawVerts[s + 5];
        }
        vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        bufferEstatico(gl, gl.ARRAY_BUFFER, xzArr);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        bufferEstatico(gl, gl.ARRAY_BUFFER, normArr);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
        vboMeta = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vboMeta);
        gl.bufferData(gl.ARRAY_BUFFER, metaArr, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
        bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, idx);
        gl.bindVertexArray(null);
      }
    }
  } catch (e) {
    console.warn('camadas_doc_estado:', e);
  }

  return {
    estado: {
      pronto: !!vao,
      tris: nIdx / 3,
      tis: ctx ? ctx.tis.length : 0,
      munis: ctx ? ctx.munis.length : 0
    },
    defineVisivel: function (v) { visivel = !!v; },
    visivel: function () { return visivel; },
    reancora: function () {
      if (!vao || !vboMeta || !metaArr || !xzArr) return;
      for (var i = 0; i < nVerts; i++) {
        metaArr[i * 3] = altFn(xzArr[i * 2], xzArr[i * 2 + 1]);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, vboMeta);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, metaArr);
    },
    atualiza: function (agl) {
      var t = Math.max(0, Math.min(1, (agl - 75) / 145));
      aglFade = t * t * (3 - 2 * t);
    },
    desenhaTransp: function (R, gl2) {
      if (!visivel || !vao || aglFade <= 0.01) return;
      gl2.enable(gl2.POLYGON_OFFSET_FILL);
      gl2.polygonOffset(-2.0, -3.0);
      R.usa(P);
      gl2.uniform1f(P.u.uAglFade, aglFade);
      gl2.bindVertexArray(vao);
      gl2.drawElements(gl2.TRIANGLES, nIdx, gl2.UNSIGNED_INT, 0);
      R.conta(nIdx, 1);
      gl2.bindVertexArray(null);
      gl2.disable(gl2.POLYGON_OFFSET_FILL);
    },
    descrevePonto: function (x, z) {
      if (!ctx) return null;
      var muni = '';
      for (var i = 0; i < ctx.munis.length; i++) {
        if (pontoEmAneis(x, z, ctx.munis[i])) { muni = ctx.munis[i].nome; break; }
      }
      var ti = null;
      for (var j = 0; j < ctx.tis.length; j++) {
        if (pontoEmAneis(x, z, ctx.tis[j])) { ti = ctx.tis[j]; break; }
      }
      var anaPerto = null, dAna = 1e9;
      for (var a = 0; a < ctx.ana.length; a++) {
        var da = Math.hypot(x - ctx.ana[a].x, z - ctx.ana[a].z);
        if (da < dAna) { dAna = da; anaPerto = ctx.ana[a]; }
      }
      var arPerto = null, dAr = 1e9;
      for (var k = 0; k < ctx.ar.length; k++) {
        var dr = Math.hypot(x - ctx.ar[k].x, z - ctx.ar[k].z);
        if (dr < dAr) { dAr = dr; arPerto = ctx.ar[k]; }
      }
      return {
        municipio: muni,
        ti: ti,
        ana: anaPerto ? { nome: anaPerto.nome, rio: anaPerto.rio, semChuva: anaPerto.semChuva, c24: anaPerto.c24, km: dAna / 1000 } : null,
        ar: arPerto ? { nome: arPerto.nome, pm25: arPerto.pm25, km: dAr / 1000 } : null
      };
    }
  };
}
