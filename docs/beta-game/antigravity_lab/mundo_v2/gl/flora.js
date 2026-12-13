/* gl/flora.js — plantas do mundo (WebGL2 puro): UM desenho instanciado por tipo, para o mundo todo.
   Cada parcela ocupa "pedaços" de instâncias do seu tipo; gerar/descartar só reescreve esses pedaços (bufferSubData).
   Instância (8 floats): x, y, z, escala | cos rot, sen rot, tinta, estado (0 ou 1 + hora de chegada do fogo).
   `ctx.estado(x, z)` devolve esse estado (cicatriz + hora). As árvores vêm de blocos.js (geraPlantas). */
import { bufferEstatico, bufferDinamico, atributo } from './nucleo.js';
import { ptMata, aberto, luzBorda } from './perto_nucleo.js';
import { naClareira } from './vitrine.js';
import { hashPos } from './ancoras.js';
var B = window.MundoBlocos;
var MAXCH = 40, CAP_SAIDA = 2600, F = 8;

/* leque de 8 lados para as manchas de copa: 18 vértices (aP: x,y,0 | aC: brilho | aU: borda, índice) */
function leque() {
  var v = [], k;
  var raio = [1, .86, .97, .8, .95, .88, 1, .84];
  function rim(i) { var a = i / 8 * 6.2832, r = raio[i % 8] * 0.5; return [Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.9, 0, 0.55, 0, 1, i % 8]; }
  for (k = 0; k < 8; k++) { var a = rim(k), b = rim(k + 1); v.push([0, 0.5, 0, 1, 0, 0, 0], a, b); }
  var out = new Float32Array(v.length * 8);
  v.forEach(function (e, i) { out.set([e[0], e[1], e[2], e[3], e[3], e[3], e[5], e[6]], i * 8); });
  return out; // 8 floats por vértice: P(3) C(3) U(2)
}

export function criaFlora(gl, campo, TIPOS, TABELA, nParcelas, semente, ctx) {
  var por = [], saida = B.criaSaidaPlantas(CAP_SAIDA), campoY = campo.chao || campo.altura; // o terreno segue o chão (passo 4)
  var lista = new Int32Array(nParcelas * MAXCH), nCh = new Uint8Array(nParcelas), anelDe = new Int8Array(nParcelas).fill(-1);
  var contagem = new Int32Array(TIPOS.length), cursor = new Int32Array(TIPOS.length), pedacosTmp = new Int32Array(TIPOS.length * 64);
  var S = { bytesQuadro: 0, bytesTotal: 0, modoQueimado: false, cheio: 0, porTipo: por, instancias: 0, triangulos: 0, parcelas: 0 };

  var alturaCel = ctx.atlas ? ctx.atlas.json.mundo.map(function (m) { return m[1]; }) : [];
  TIPOS.forEach(function (t, k) {
    if (t.material === 'atlas') { // cartão do atlas: só atributos de instância (os vértices saem de gl_VertexID e do atlas)
      var capA = t.pedaco * t.pedacos, vaoA = gl.createVertexArray(); gl.bindVertexArray(vaoA);
      var matA = new Float32Array(capA * F), biA = bufferDinamico(gl, gl.ARRAY_BUFFER, matA), nvA = t.atlas.capim || t.atlas.semTopo ? 12 : t.atlas.quad ? 18 : 54; // 2 planos cruzados (+ 1 horizontal na copa, menos no capim): contorno 24 vértices por plano, quadrilátero 6
      atributo(gl, 3, biA, 4, 8, 0, 1); atributo(gl, 4, biA, 4, 8, 4, 1); gl.bindVertexArray(null);
      var lista = new Float32Array(16).fill(-1), queim = new Float32Array(16).fill(-1); // até 16 cartões por tipo (variantes)
      t.atlas.cells.forEach(function (c, q) { lista[q] = c; queim[q] = t.atlas.queim[q]; });
      por.push({ def: t, tipo: 'atlas', dim: [1, 1], vao: vaoA, nv: nvA, bi: biA, mat: matA, aloc: B.criaAlocador(capA, t.pedaco), usado: new Uint8Array(t.pedacos), count: 0, visivel: true,
        trisPorInst: nvA / 3, lista: lista, queim: queim });
      return;
    }
    var tipo = t.material === 'malha' ? 'malha' : t.material === 'capim' ? 'capim' : t.tronco === false ? 'mancha' : 'cartao';
    var dados, nv, dim = [1, 1], g = t.geo(), i;
    if (tipo === 'mancha') {
      var mx = 0, my = 0; for (i = 0; i < g.pos.length; i += 3) { mx = Math.max(mx, Math.abs(g.pos[i])); my = Math.max(my, g.pos[i + 1]); }
      dim = [mx * 2, my]; dados = leque();
    } else { // posição + cor por vértice + uv, intercalados
      nv = g.pos.length / 3; dados = new Float32Array(nv * 8);
      for (i = 0; i < nv; i++) dados.set([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], g.col[i * 3], g.col[i * 3 + 1], g.col[i * 3 + 2], g.uv[i * 2], g.uv[i * 2 + 1]], i * 8);
    }
    nv = dados.length / 8;
    var cap = t.pedaco * t.pedacos, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bg = bufferEstatico(gl, gl.ARRAY_BUFFER, dados), mat = new Float32Array(cap * F), bi = bufferDinamico(gl, gl.ARRAY_BUFFER, mat);
    atributo(gl, 0, bg, 3, 8, 0); atributo(gl, 1, bg, 3, 8, 3); atributo(gl, 2, bg, 2, 8, 6);
    atributo(gl, 3, bi, 4, 8, 0, 1); atributo(gl, 4, bi, 4, 8, 4, 1);
    gl.bindVertexArray(null);
    por.push({ def: t, tipo: tipo, dim: dim, vao: vao, nv: nv, bi: bi, mat: mat, aloc: B.criaAlocador(cap, t.pedaco), usado: new Uint8Array(t.pedacos), count: 0, visivel: true, trisPorInst: nv / 3 });
  });

  function sobe(p, c) {
    var n = p.def.pedaco;
    gl.bindBuffer(gl.ARRAY_BUFFER, p.bi); gl.bufferSubData(gl.ARRAY_BUFFER, c * n * F * 4, p.mat, c * n * F, n * F);
    S.bytesQuadro += n * F * 4; S.bytesTotal += n * F * 4;
  }
  function zera(p, c) { var o = c * p.def.pedaco * F; p.mat.fill(0, o, o + p.def.pedaco * F); sobe(p, c); }
  S.libera = function (id) {
    var n = nCh[id];
    for (var q = 0; q < n; q++) {
      var v = lista[id * MAXCH + q], t = v >> 16, c = v & 0xffff, p = por[t];
      zera(p, c); p.aloc.devolve(c); p.usado[c] = 0;
      var alto = p.aloc.alto(); while (alto > 0 && !p.usado[alto - 1]) alto--;
      p.aloc.redefineAlto(alto); p.count = alto * p.def.pedaco;
    }
    if (nCh[id] || anelDe[id] >= 0) S.parcelas--;
    nCh[id] = 0; anelDe[id] = -1;
  };

  /* gera a parcela [x0,x0+tam) x [z0,z0+tam) no anel dado; escreve instâncias */
  S.constroi = function (id, x0, z0, tam, anel) {
    if (anelDe[id] >= 0) S.libera(id);
    var n = B.geraPlantas(campo, TABELA, x0, z0, tam, anel, semente, saida, S.modoQueimado), d = saida.dados, C = B.CAMPOS, i, t;
    if (S.modoQueimado && anel === 0 && TABELA.queimado) { // "Hoje": dentro da cicatriz, tronco carbonizado em vez de árvore viva
      for (i = 0; i < n; i++) { var vq = TABELA.queimado[d[i * C + 5]]; if (vq !== undefined && d[i * C + 6] > 0.5) d[i * C + 5] = vq; }
    }
    if (ctx.vitrine) { // modo vitrine: o médio também deixa a clareira vazia (compacta a saída no lugar)
      var w = 0;
      for (i = 0; i < n; i++) {
        if (naClareira(ctx.vitrine, d[i * C], d[i * C + 1])) continue;
        if (w !== i) for (t = 0; t < C; t++) d[w * C + t] = d[i * C + t];
        w++;
      }
      n = w;
    }
    contagem.fill(0); cursor.fill(0);
    for (i = 0; i < n; i++) contagem[d[i * C + 5]]++;
    var nc = 0, cheio = false;
    for (t = 0; t < por.length; t++) {
      var p = por[t], precisa = Math.ceil(contagem[t] / p.def.pedaco);
      for (var q = 0; q < precisa; q++) {
        var c = nc < MAXCH ? p.aloc.pega() : -1;
        if (c < 0) { cheio = true; contagem[t] = q * p.def.pedaco; break; }
        p.usado[c] = 1; pedacosTmp[t * 64 + q] = c; lista[id * MAXCH + nc++] = (t << 16) | c;
        if ((c + 1) * p.def.pedaco > p.count) p.count = (c + 1) * p.def.pedaco;
      }
    }
    if (cheio) S.cheio++;
    for (i = 0; i < n; i++) {
      var o = i * C; t = d[o + 5];
      var pp = por[t], k = cursor[t]++;
      if (k >= contagem[t]) continue;
      var slot = pedacosTmp[t * 64 + ((k / pp.def.pedaco) | 0)] * pp.def.pedaco + (k % pp.def.pedaco);
      var x = d[o], z = d[o + 1], r = d[o + 3], m = slot * F, a = pp.mat;
      a[m] = x; a[m + 1] = campoY(x, z) - 0.12; a[m + 2] = z; a[m + 3] = d[o + 2];
      var tinta01 = d[o + 4], emMata = ptMata(campo, x, z), at = pp.def.atlas; // MESMA regra de mata do anel perto (borda com ruído)
      if (at) {
        var nCel = at.cells.length;
        /* VARIANTE (dono): hashPos da âncora (ancoras.js) escolhe a variante; a mesma conta vale para copa3d, esqueleto e caimbé 3D */
        var kc = at.variante ? hashPos(x, z) % nCel : Math.min(nCel - 1, Math.floor(tinta01 * nCel));
        if (at.dossel) { // altura da copa = dossel medido (sem dado: a escala sorteada); a variante vem do hash, a escala leva à altura
          var H = ctx.temDossel ? Math.max(6, campo.dossel(x, z) * (0.88 + 0.3 * tinta01)) : 19.5 * d[o + 2];
          a[m + 3] = H / alturaCel[at.cells[kc]]; tinta01 = (kc + 0.5) / nCel;
        } else {
          a[m + 3] = d[o + 2] * (at.escala || 1);
          if (at.variante) tinta01 = (kc + 0.5) / nCel;
        }
        if (tinta01 > 0.999) tinta01 = 0.999;
      }
      var lvl = emMata ? Math.round(luzBorda(aberto(campo, x, z)) * 3) : 3; // luz de borda, 3 níveis (fora da mata: plena luz)
      a[m + 4] = Math.cos(r); a[m + 5] = Math.sin(r); a[m + 6] = tinta01 + (emMata || pp.def.nome === 'cartaoBuriti' ? 2 : 0) + 4 * lvl; /* ILUSTRAÇÃO: buriti também cede ao perto (touceiras.js) fora da mata: sem palmeira 3D e cartão no mesmo lugar */ a[m + 7] = ctx.estado(x, z); // +2 = mata (o anel perto esconde o médio ali)
    }
    // sobe os pedaços preenchidos (depois de escritos)
    for (t = 0; t < por.length; t++) { var pr = por[t], np = Math.ceil(contagem[t] / pr.def.pedaco); for (var u = 0; u < np; u++) sobe(pr, pedacosTmp[t * 64 + u]); }
    nCh[id] = nc; anelDe[id] = anel; S.parcelas++;
    return n;
  };

  S.fimDeQuadro = function () {
    var inst = 0, tri = 0;
    for (var t = 0; t < por.length; t++) { inst += por[t].count; tri += por[t].count * por[t].trisPorInst; }
    S.instancias = inst; S.triangulos = tri;
  };
  S.anelDe = anelDe;
  return S;
}
