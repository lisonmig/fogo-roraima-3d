/* ==========================================================================
   geo.js — geometria do terreno por blocos, em vetores tipados (puro, UMD).
   Cada bloco (250 m) vira uma grade (seg x seg) + uma SAIA nas 4 bordas (a saia
   esconde a fresta entre blocos de níveis diferentes; tem o sentido voltado para fora
   (o terreno usa FrontSide)). Níveis (LOD): seg = 25 (10 m), 10 (25 m), 5 (50 m), 2 (125 m).
   Cada nível é um vetor grande de "vagas"; o ÍNDICE é fixo (cobre todas as vagas) e vaga
   inativa fica com vértices zerados (triângulos degenerados): nada de reescrever índice.
   uv = coordenada LOCAL em metros dentro do bloco (0..250): os ruídos por textura repetem
   um número inteiro de vezes por bloco, sem costura e sem coordenada grande.
   ========================================================================== */
(function (raiz) {
  'use strict';
  var SEGS = [25, 10, 5, 2];

  function vertsDe(seg) { return (seg + 1) * (seg + 1) + 4 * (seg + 1); }
  function indicesDe(seg) { return seg * seg * 6 + 4 * seg * 6; }

  /* índice de uma vaga, relativo a ela (somar vaga * vertsDe) */
  function modeloIndices(seg) {
    var idx = new Uint16Array(indicesDe(seg)), k = 0, s1 = seg + 1, i, j, a, b, c, d;
    for (j = 0; j < seg; j++) for (i = 0; i < seg; i++) {
      a = j * s1 + i; b = a + 1; c = a + s1; d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    var g = s1 * s1, bordas = [
      function (t) { return t; }, function (t) { return seg * s1 + t; }, function (t) { return t * s1; }, function (t) { return t * s1 + seg; }
    ];
    for (var e = 0; e < 4; e++) for (i = 0; i < seg; i++) {
      a = bordas[e](i); b = bordas[e](i + 1); c = g + e * s1 + i; d = c + 1;
      if (e === 0 || e === 3) { idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c; } // norte e leste: de frente para fora
      else { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }                  // sul e oeste
    }
    return idx;
  }

  /* índice completo do nível: todas as vagas, uma vez */
  function indiceDoNivel(modelo, nv, vagas) {
    var out = new Uint16Array(modelo.length * vagas), k = 0;
    for (var v = 0; v < vagas; v++) { var off = v * nv; for (var q = 0; q < modelo.length; q++) out[k++] = modelo[q] + off; }
    return out;
  }

  var tmpN = [0, 1, 0];
  /* preenche as linhas j0..j1-1 (da grade de (seg+1) linhas) do bloco `id` na vaga `vaga` do nível `lod` */
  function preencheLinhas(campo, grade, id, lod, vaga, pos, nor, uv, j0, j1) {
    var seg = SEGS[lod], s1 = seg + 1, tam = grade.tam, passo = tam / seg, x0 = grade.minX(id), z0 = grade.minZ(id);
    var nv = vertsDe(seg), o0 = vaga * nv, drop = passo * 0.5 + 2, i, j, o, u, x, z, y;
    if (j1 > s1) j1 = s1;
    for (j = j0; j < j1; j++) for (i = 0; i < s1; i++) {
      x = x0 + i * passo; z = z0 + j * passo; y = campo.altura(x, z);
      campo.normal(x, z, tmpN);
      o = (o0 + j * s1 + i) * 3; u = (o0 + j * s1 + i) * 2;
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; nor[o] = tmpN[0]; nor[o + 1] = tmpN[1]; nor[o + 2] = tmpN[2];
      uv[u] = i * passo; uv[u + 1] = j * passo;
      var b1 = j === 0 ? 0 : j === seg ? 1 : -1, b2 = i === 0 ? 2 : i === seg ? 3 : -1;
      if (b1 >= 0) saia(pos, nor, uv, o0, s1, b1, i, o, u, drop);
      if (b2 >= 0) saia(pos, nor, uv, o0, s1, b2, j, o, u, drop);
    }
    return j1;
  }
  function saia(pos, nor, uv, o0, s1, e, t, o, u, drop) {
    var q = o0 + s1 * s1 + e * s1 + t, s = q * 3, w = q * 2;
    pos[s] = pos[o]; pos[s + 1] = pos[o + 1] - drop; pos[s + 2] = pos[o + 2];
    nor[s] = nor[o]; nor[s + 1] = nor[o + 1]; nor[s + 2] = nor[o + 2]; uv[w] = uv[u]; uv[w + 1] = uv[u + 1];
  }
  /* vaga inativa: zera os vértices (triângulos degenerados) */
  function zeraVaga(lod, vaga, pos, nor, uv) {
    var nv = vertsDe(SEGS[lod]);
    pos.fill(0, vaga * nv * 3, (vaga + 1) * nv * 3); nor.fill(0, vaga * nv * 3, (vaga + 1) * nv * 3); uv.fill(0, vaga * nv * 2, (vaga + 1) * nv * 2);
  }

  /* ---- superfície que o DESENHO mostra (a câmera colide com ela, não com o chão pontual) ----
     Cada bloco é triangulado sobre a grade do nível: entre dois vértices a altura é uma reta, que fica ACIMA do
     terreno num vale (até ~10 m no nível 3). altFn(x, z) = altura do vértice. Mesma diagonal de modeloIndices. */
  function alturaNaMalha(altFn, x0, z0, tam, seg, x, z) {
    var passo = tam / seg, fx = (x - x0) / passo, fz = (z - z0) / passo;
    var i = Math.min(seg - 1, Math.max(0, Math.floor(fx))), j = Math.min(seg - 1, Math.max(0, Math.floor(fz)));
    var u = fx - i, v = fz - j;
    var xa = x0 + i * passo, za = z0 + j * passo, xb = xa + passo, zb = za + passo;
    var ha = altFn(xa, za), hb = altFn(xb, za), hc = altFn(xa, zb), hd = altFn(xb, zb);
    return u + v <= 1 ? ha + u * (hb - ha) + v * (hc - ha) : hd + (1 - u) * (hc - hd) + (1 - v) * (hb - hd);
  }

  var TETO_DOSSEL = 0.92; // progs_terreno.js: mix(.92, .5, vFundo); 0,92 é o maior teto (fora do vão das copas do alto)
  function smoothstep01(a, b, x) { var t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  /* criaVistaTerreno(chao, grade, lodDe, opc) -> vista(x, z, agl): altura da superfície desenhada no ponto.
     chao(x, z): altura do vértice (campo.chao, como preencheLinhas); lodDe[id]: nível desenhado de cada bloco (-1 = sem desenho);
     opc.dossel(x, z): metros de copa; opc.fator(agl): 0..1 da rampa do teto (progs_terreno.js; default 45..90 m).
     O teto do dossel é uma COTA SUPERIOR por vértice (máximo do dossel em volta): nunca fica abaixo do que se desenha. */
  function criaVistaTerreno(chao, grade, lodDe, opc) {
    opc = opc || {};
    var dossel = opc.dossel || null, fator = opc.fator || function (agl) { return smoothstep01(45, 90, agl); }, fA = 0;
    function alturaVertice(x, z) {
      if (!dossel || fA <= 0) return chao(x, z);
      var m = 0, dx, dz, d;
      for (dx = -5; dx <= 5; dx += 5) for (dz = -5; dz <= 5; dz += 5) { d = dossel(x + dx, z + dz); if (d > m) m = d; }
      return chao(x, z) + TETO_DOSSEL * fA * (m + 0.25); // +0,25: a textura guarda o dossel em 1/4 m
    }
    return function vista(x, z, agl) {
      fA = fator(agl);
      var id = grade.idDe(x, z);
      if (id < 0) return chao(x, z);
      var lod = lodDe[id];
      if (lod >= 0) return alturaNaMalha(alturaVertice, grade.minX(id), grade.minZ(id), grade.tam, SEGS[lod], x, z);
      var pior = -Infinity; // bloco sem desenho agora: o pior nível possível (a câmera não entra num chão que pode aparecer)
      for (var l = 0; l < SEGS.length; l++) { var h = alturaNaMalha(alturaVertice, grade.minX(id), grade.minZ(id), grade.tam, SEGS[l], x, z); if (h > pior) pior = h; }
      return pior;
    };
  }

  /* vistaQuadtree (estado_relevo.js: relevo do estado em árvore de quadrados): altura que se desenha em (x, z).
     buscaBloco(n, tx, tz) -> { alt: Float32Array 257x257 (texel = altura, A[j*257+i]) } ou null (sem pronto).
     Bloco mais fino pronto; nele, a malha de gM células com vértices na altura bilinear (sombreador altB);
     se for o nível mais fino, a subdivisão virtual de kkMax níveis (visita: maxV - maxN). */
  function vistaQuadtree(lado, maxN, kkMax, gM, buscaBloco, x, z) {
    for (var n = maxN; n >= 0; n--) {
      var t = lado / (1 << n), tx = Math.floor((x + lado / 2) / t), tz = Math.floor((z + lado / 2) / t), bl = buscaBloco(n, tx, tz);
      if (!bl) continue;
      var kk = n === maxN ? kkMax : 0, tn = t / (1 << kk), x0 = -lado / 2 + tx * t, z0 = -lado / 2 + tz * t, A = bl.alt;
      var xo = x0 + Math.floor((x - x0) / tn) * tn, zo = z0 + Math.floor((z - z0) / tn) * tn;
      return alturaNaMalha(function (vx, vz) { // vértice: bilinear no texel fracionário (igual ao sombreador e a relevo.altura)
        var fx = Math.min(256, Math.max(0, (vx - x0) / t * 256)), fz = Math.min(256, Math.max(0, (vz - z0) / t * 256));
        var i = Math.min(255, Math.floor(fx)), j = Math.min(255, Math.floor(fz)), u = fx - i, v = fz - j;
        return (A[j * 257 + i] * (1 - u) + A[j * 257 + i + 1] * u) * (1 - v) + (A[(j + 1) * 257 + i] * (1 - u) + A[(j + 1) * 257 + i + 1] * u) * v;
      }, xo, zo, tn, gM, x, z);
    }
    return 0;
  }

  var API = { SEGS: SEGS, vertsDe: vertsDe, indicesDe: indicesDe, modeloIndices: modeloIndices, indiceDoNivel: indiceDoNivel, preencheLinhas: preencheLinhas, zeraVaga: zeraVaga, alturaNaMalha: alturaNaMalha, criaVistaTerreno: criaVistaTerreno, vistaQuadtree: vistaQuadtree };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.MundoGeo = API;
})(typeof window !== 'undefined' ? window : null);
