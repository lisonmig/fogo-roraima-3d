/* gl/texturas.js — envio de texturas à GPU (WebGL2 puro).
   Unidades fixas: 0 cor (400x400, mip) · 1 máscara (1000x1000, mip) · 2 ruído (256², repetível, mip)
   3 tempo do fogo (RG16F: R = hora de chegada, G = gradiente x1000 por metro; filtro bilinear em hardware)
   4 silhueta da planta do desenho atual. */
import { canvasRuido, canvasSilhueta } from './ruido.js';
import { alturaAncora, raioCopa, especie } from './ancoras.js';

function base(gl, unidade, tex) { gl.activeTexture(gl.TEXTURE0 + unidade); gl.bindTexture(gl.TEXTURE_2D, tex); }

export function texCanvas(gl, unidade, cv, opc) {
  var t = gl.createTexture(); base(gl, unidade, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !!opc.flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  var w = opc.repete ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
  return t;
}
export function texRuido(gl) { return texCanvas(gl, 2, canvasRuido(), { repete: true }); }
/* silhueta de planta; o caminho (flip) é o do three: uv.y = 0 é a base do cartão */
export function texSilhueta(gl, forma, tronco, semente, folha) { return texCanvas(gl, 4, canvasSilhueta(forma, tronco, semente, folha), { flip: true }); }

/* hora de chegada do fogo: n x n texels (a mesma grade do mapa de classes), 2 canais */
export function criaTexTempo(gl, n, lado) {
  var t = gl.createTexture(); base(gl, 3, t);
  var zeros = new Float32Array(n * n * 2);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, n, n, 0, gl.RG, gl.FLOAT, zeros);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  var buf = zeros, passo = lado / n;
  return {
    tex: t,
    /* fn(x,z) -> hora 0..1 (a mesma função que o three usava para o canvas); calcula também o gradiente */
    atualiza: function (fn) {
      var h = new Float32Array(n * n), i, j;
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) h[j * n + i] = fn(-lado / 2 + (i + 0.5) * passo, -lado / 2 + (j + 0.5) * passo);
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        var i0 = i > 0 ? i - 1 : i, i1 = i < n - 1 ? i + 1 : i, j0 = j > 0 ? j - 1 : j, j1 = j < n - 1 ? j + 1 : j;
        var gx = (h[j * n + i1] - h[j * n + i0]) / ((i1 - i0 || 1) * passo), gz = (h[j1 * n + i] - h[j0 * n + i]) / ((j1 - j0 || 1) * passo);
        buf[(j * n + i) * 2] = h[j * n + i]; buf[(j * n + i) * 2 + 1] = Math.sqrt(gx * gx + gz * gz) * 1000;
      }
      base(gl, 3, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RG, gl.FLOAT, buf);
    }
  };
}

function tex1px(gl) {
  var t = gl.createTexture(); base(gl, 15, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 160, 40, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/* Flipbooks 4x4 (512x512 RGBA) de fogo e fumaça (exportáveis 1:1 do Effekseer). */
export async function carregaFlipbooksFx(gl, imgBase) {
  var baseUrl = imgBase || new URL('../../../mundo/img/', import.meta.url).href;
  function sobeBmp(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.blob(); })
      .then(function (b) { return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); })
      .then(function (bmp) {
        var t = gl.createTexture(); base(gl, 15, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        bmp.close();
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      }).catch(function () { return tex1px(gl); });
  }
  var res = await Promise.all([sobeBmp(baseUrl + 'fogo_flipbook.png'), sobeBmp(baseUrl + 'fumaca_flipbook.png')]);
  gl.activeTexture(gl.TEXTURE0);
  return { fogo: res[0], fumaca: res[1] };
}

/* TETO DO DOSSEL (unidade 16) em nós de 10 m (= células da classe, alinhadas à grade do mundo), RGBA8:
   R (bilinear) = altura das copas da MATA em metros x 4 (até 63,75 m). Fora da mata = 0 (árvore solta do lavrado não vira morro).
   G,B (texelFetch, sem filtro) = ÂNCORA da célula (ancoras.js: a mesma árvore das copas de cima e do perto), em relação ao
   centro da célula: -3,5..+3,5 m -> 0..255.
   A = raio da copa da âncora / 8 m x 255; 0 = a célula não tem copa de cima (sem dossel medido ou sem âncora).
   Quem lê G..A é o mosaico (progs_terreno.js): Worley de 3x3 células sobre as âncoras, sem sorteio por pixel. */
export var ANC_MEIA = 3.5, ANC_RAIO_MAX = 8, ANC_CELULA = 10, ANC_TILE = 80, ANC_TIPO_MATA = 4, ANC_DOSSEL_MIN = 2, ANC_COPA_MAX = 7.5;
function travaByte(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
/* codifica (dx, dz) em metros do centro da célula e o raio (m) em 3 bytes; a leitura do shader é a mesma conta de decodificaAncora */
export function codificaAncora(dx, dz, raio) {
  return [travaByte(Math.round((dx + ANC_MEIA) / (2 * ANC_MEIA) * 255)), travaByte(Math.round((dz + ANC_MEIA) / (2 * ANC_MEIA) * 255)), travaByte(Math.round(raio / ANC_RAIO_MAX * 255))];
}
export function decodificaAncora(g, b, a) {
  return { dx: g / 255 * 2 * ANC_MEIA - ANC_MEIA, dz: b / 255 * 2 * ANC_MEIA - ANC_MEIA, raio: a / 255 * ANC_RAIO_MAX };
}
/* raio (m) da copa de cima da âncora: a MESMA conta de copasDoLadrilho (copas_alto.js:59-62) */
export function raioDaCopaMata(a, dos) {
  var H = alturaAncora(true, dos, a.tinta, a.esc), tipo = especie(a, dos);
  var r = raioCopa(H, a.esc) * (tipo === 1 ? 1.3 : tipo === 2 ? 0.7 : tipo === 3 ? 0.85 : 1);
  return r > ANC_COPA_MAX ? ANC_COPA_MAX : r;
}
/* grava G,B,A de cada célula com âncora de mata e dossel >= 2 m (uma âncora por célula; a primeira vale) */
export function preencheAncoras(px, campo, lista, lado, n) {
  var meia = lado / 2, passo = lado / n, x0, z0, k, a, ci, cj, o, dos, enc;
  for (z0 = -meia; z0 < meia; z0 += ANC_TILE) for (x0 = -meia; x0 < meia; x0 += ANC_TILE) {
    var A = lista(x0, z0, ANC_TILE);
    for (k = 0; k < A.length; k++) {
      a = A[k];
      if (a.tipo !== ANC_TIPO_MATA) continue;
      dos = campo.dossel(a.x, a.z);
      if (!(dos >= ANC_DOSSEL_MIN)) continue;
      ci = Math.floor((a.x + meia) / passo); cj = Math.floor((a.z + meia) / passo);
      if (ci < 0 || cj < 0 || ci >= n || cj >= n) continue;
      o = (cj * n + ci) * 4;
      if (px[o + 3] > 0) continue;
      enc = codificaAncora(a.x + meia - (ci + 0.5) * passo, a.z + meia - (cj + 0.5) * passo, raioDaCopaMata(a, dos));
      px[o + 1] = enc[0]; px[o + 2] = enc[1]; px[o + 3] = enc[2];
    }
  }
  return px;
}
export function criaTexDossel(gl, campo, lado, lista) {
  var n = Math.max(2, Math.round(lado / ANC_CELULA)), px = new Uint8Array(n * n * 4), passo = lado / n, i, j;
  var tem = !!campo.dossel;
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
    var x = -lado / 2 + (i + 0.5) * passo, z = -lado / 2 + (j + 0.5) * passo;
    var h = tem && campo.classe(x, z) === 0 ? campo.dossel(x, z) : 0;
    px[(j * n + i) * 4] = travaByte(Math.round(h * 4));
  }
  if (tem && lista) preencheAncoras(px, campo, lista, lado, n);
  var t = gl.createTexture(); base(gl, 16, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  return t;
}
