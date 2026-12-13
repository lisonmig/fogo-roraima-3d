/* gl/atlas_biomas.js — atlas assado do médio e do longe (mundo/img/atlas_biomas*.webp + .json) e o solo do lavrado.
   Unidades de textura fixas: 9 atlas (7 níveis de mip em arquivos separados) · 10 contornos triangulados (RG32F, 24 x 32) · 11 solo do lavrado.
   Cada célula do atlas vira, no sombreador, um cartão com a silhueta justa (contorno simplificado em <= 10 vértices e triangulado,
   8 triângulos) ou, no longe e no capim, um quadrilátero com recorte por alfa. Convenção do atlas: t = sqrt(albedo linear), alfa em A. */

export var MAX_TRI = 8, MAX_VERT = 10, N_CEL_MAX = 64;

/* Visvalingam-Whyatt: tira o vértice que menos área acrescenta até sobrarem n; depois dilata 3% (o recorte por alfa acerta a borda) */
export function simplifica(pts, n) {
  var p = pts.slice();
  function area(a, b, c) { return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; }
  while (p.length > n) {
    var m = 1e9, k = 0, L = p.length;
    for (var i = 0; i < L; i++) { var a = area(p[(i + L - 1) % L], p[i], p[(i + 1) % L]); if (a < m) { m = a; k = i; } }
    p.splice(k, 1);
  }
  var cx = 0, cy = 0; p.forEach(function (q) { cx += q[0]; cy += q[1]; }); cx /= p.length; cy /= p.length;
  return p.map(function (q) { return [Math.min(1, Math.max(0, cx + (q[0] - cx) * 1.03)), Math.min(1, Math.max(0, cy + (q[1] - cy) * 1.03))]; });
}
function orientacao(p) { var s = 0; for (var i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; }
/* ear clipping de um polígono simples; devolve lista de triângulos [a,b,c] */
export function triangula(pts) {
  var p = pts.slice(); if (orientacao(p) < 0) p.reverse();
  var out = [], guarda = 0;
  function cruz(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
  function dentro(a, b, c, q) { return cruz(a, b, q) >= 0 && cruz(b, c, q) >= 0 && cruz(c, a, q) >= 0; }
  while (p.length > 3 && guarda++ < 200) {
    var achou = false;
    for (var i = 0; i < p.length && !achou; i++) {
      var a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      if (cruz(a, b, c) <= 1e-9) continue;
      var ok = true;
      for (var j = 0; j < p.length && ok; j++) { var q = p[j]; if (q !== a && q !== b && q !== c && dentro(a, b, c, q)) ok = false; }
      if (ok) { out.push([a, b, c]); p.splice(i, 1); achou = true; }
    }
    if (!achou) { out.push([p[0], p[1], p[2]]); p.splice(1, 1); } // polígono degenerado: sai com o que der
  }
  if (p.length === 3) out.push([p[0], p[1], p[2]]);
  return out;
}
/* tabela de contornos: N_CEL_MAX linhas x (MAX_TRI*3) texels (x,y); x < 0 = vértice descartado (triângulo degenerado) */
export function tabelaContornos(contornos) {
  var f = new Float32Array(N_CEL_MAX * MAX_TRI * 3 * 2).fill(-1);
  contornos.forEach(function (c, k) {
    var tris = triangula(simplifica(c, MAX_VERT)).slice(0, MAX_TRI);
    tris.forEach(function (t, i) { for (var v = 0; v < 3; v++) { var o = ((k * MAX_TRI + i) * 3 + v) * 2; f[o] = t[v][0]; f[o + 1] = t[v][1]; } });
  });
  return f;
}

function bitmap(u) {
  return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.blob(); })
    .then(function (b) { return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); });
}
function parametros(gl, rep) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE);
}

function uploadSeamless(gl, unidade, bmp) {
  gl.activeTexture(gl.TEXTURE0 + unidade);
  var t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  bmp.close();
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}

/* carrega JSON + 7 níveis + texturas seamless de solo/serapilheira/cinza; cria as texturas 9, 10, 11, 13 e 14. */
export async function carregaAtlasBiomas(gl) {
  /* chão visto rasante (a pé): sem anisotropia a textura vira borrão esticado ("redemoinho"); 4x custa pouco no Mali-G72 */
  var an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  var base = new URL('../../../mundo/plantas_reais/atlas_biomas/', import.meta.url).href; // árvores de mata do médio com folhagem escaneada (ferramentas/realca_mata_longe.py); original em ../img/
  var imgBase = new URL('../../../mundo/img/', import.meta.url).href;
  var res = await Promise.all([fetch(base + 'atlas_biomas.json').then(function (r) { if (!r.ok) throw new Error('atlas_biomas.json ' + r.status); return r.json(); })]
    .concat([0, 1, 2, 3, 4, 5, 6].map(function (n) { return bitmap(base + 'atlas_biomas' + n + '.webp'); }), [
      bitmap(imgBase + 'solo_lavrado_seamless.webp').catch(function () { return bitmap(base + 'solo_lavrado.webp'); }),
      bitmap(imgBase + 'serapilheira_seamless.webp').catch(function () { return bitmap(base + 'solo_lavrado.webp'); }),
      bitmap(imgBase + 'cinza_carvao_seamless.webp').catch(function () { return bitmap(base + 'solo_lavrado.webp'); })
    ]));
  var json = res[0], i;
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.activeTexture(gl.TEXTURE9); var ta = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, ta);
  for (i = 0; i < 7; i++) { gl.texImage2D(gl.TEXTURE_2D, i, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, res[1 + i]); res[1 + i].close(); }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 6); parametros(gl, false);
  gl.activeTexture(gl.TEXTURE10); var tc = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tc);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, MAX_TRI * 3, N_CEL_MAX, 0, gl.RG, gl.FLOAT, tabelaContornos(json.contornos));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  var ts = uploadSeamless(gl, 11, res[8]);
  var tSerap = uploadSeamless(gl, 13, res[9]);
  var tCinza = uploadSeamless(gl, 14, res[10]);
  gl.activeTexture(gl.TEXTURE0);
  var cel = new Float32Array(4 * N_CEL_MAX), dim = new Float32Array(4 * N_CEL_MAX), box = new Float32Array(4 * N_CEL_MAX); // box = retângulo justo do conteúdo opaco (x0, y0, x1, y1 em 0..1)
  json.contornos.forEach(function (c, k) {
    var x0 = 1, y0 = 1, x1 = 0, y1 = 0; c.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    box.set([Math.max(0, x0 - 0.015), Math.max(0, y0 - 0.015), Math.min(1, x1 + 0.015), Math.min(1, y1 + 0.015)], k * 4);
  });
  json.celulas.forEach(function (c, k) {
    cel.set([c[0] / json.larg, c[1] / json.alt, c[2] / json.larg, c[3] / json.alt], k * 4);
    dim.set([json.mundo[k][0], json.mundo[k][1], json.pe[k][0], json.pe[k][1]], k * 4);
  });
  return { json: json, cel: cel, dim: dim, box: box, texSolo: ts, texSerap: tSerap, texCinza: tCinza };
}
