/* gl/terreno.js — blocos de terreno em 4 níveis (LOD), WebGL2 puro. Mesmas vagas de ../terreno.js.
   Cada nível = UM desenho (VAO) com `vagas`; índice fixo; gerar um bloco = preencher a vaga em fatias de linhas
   e subir só o trecho dela com bufferSubData. Sem alocação em estado estável.
   GANCHO (passo 4): opc.chao = true faz a malha seguir campo.chao(x,z). */
import { bufferDinamico, bufferEstatico, atributo } from './nucleo.js';
var G = window.MundoGeo;
var LINHAS_POR_PASSO = 9;

export function criaTerreno(gl, campo, grade, vagasPorNivel, opc) {
  var N = grade.total, niveis = [], i;
  var lodDe = new Int8Array(N).fill(-1), vagaDe = new Int16Array(N).fill(-1);
  var bLod = new Int8Array(N).fill(-1), bVaga = new Int16Array(N).fill(-1), bLinha = new Int16Array(N);
  var T = { niveis: niveis, lodDe: lodDe, trianglesAtivos: 0, blocosAtivos: 0, semVaga: 0, bytesQuadro: 0, bytesTotal: 0, escondido: false };
  /* passo 1: a malha segue a SUPERFÍCIE (campo.altura), igual a mundo/index.html. Passo 4: trocar por campo.chao (já existe no campo, com fallback) */
  var campoAlt = { altura: opc && opc.chao && campo.chao ? campo.chao : campo.altura, normal: campo.normal }; // opc.chao: segue o CHÃO (sem copas), passo 4
  for (i = 0; i < G.SEGS.length; i++) {
    var seg = G.SEGS[i], nv = G.vertsDe(seg), vagas = vagasPorNivel[i], modelo = G.modeloIndices(seg);
    var pos = new Float32Array(vagas * nv * 3), nor = new Float32Array(vagas * nv * 3), uv = new Float32Array(vagas * nv * 2);
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bP = bufferDinamico(gl, gl.ARRAY_BUFFER, pos), bN = bufferDinamico(gl, gl.ARRAY_BUFFER, nor), bU = bufferDinamico(gl, gl.ARRAY_BUFFER, uv);
    atributo(gl, 0, bP, 3, 3, 0); atributo(gl, 1, bN, 3, 3, 0); atributo(gl, 2, bU, 2, 2, 0);
    var ib = bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, G.indiceDoNivel(modelo, nv, vagas));
    gl.bindVertexArray(null);
    niveis.push({ seg: seg, nv: nv, vagas: vagas, pos: pos, nor: nor, uv: uv, bP: bP, bN: bN, bU: bU, vao: vao, ib: ib, ocup: new Uint8Array(vagas), nLivres: vagas, nAtivas: 0, indPorVaga: modelo.length, trisPorVaga: modelo.length / 3, alto: 0, count: 0, visivel: false });
  }
  function sobe(n, vaga) { // só o trecho da vaga
    gl.bindBuffer(gl.ARRAY_BUFFER, n.bP); gl.bufferSubData(gl.ARRAY_BUFFER, vaga * n.nv * 12, n.pos, vaga * n.nv * 3, n.nv * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, n.bN); gl.bufferSubData(gl.ARRAY_BUFFER, vaga * n.nv * 12, n.nor, vaga * n.nv * 3, n.nv * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, n.bU); gl.bufferSubData(gl.ARRAY_BUFFER, vaga * n.nv * 8, n.uv, vaga * n.nv * 2, n.nv * 2);
    T.bytesQuadro += n.nv * 32; T.bytesTotal += n.nv * 32;
  }
  /* uma fatia do trabalho. Devolve 1 = bloco pronto, 0 = falta, -1 = sem vaga agora */
  T.passo = function (id, lod) {
    var n = niveis[lod];
    if (bLod[id] !== lod) {
      T.cancela(id);
      if (!n.nLivres) { T.semVaga++; return -1; }
      var v = 0; while (n.ocup[v]) v++; // a MENOR vaga livre: o desenho cobre só até a maior vaga em uso
      n.ocup[v] = 1; n.nLivres--; bLod[id] = lod; bVaga[id] = v; bLinha[id] = 0;
    }
    bLinha[id] = G.preencheLinhas(campoAlt, grade, id, lod, bVaga[id], n.pos, n.nor, n.uv, bLinha[id], bLinha[id] + LINHAS_POR_PASSO);
    if (bLinha[id] < n.seg + 1) return 0;
    var vaga = bVaga[id]; bLod[id] = -1; bVaga[id] = -1;
    sobe(n, vaga); n.nAtivas++;
    T.libera(id);
    lodDe[id] = lod; vagaDe[id] = vaga;
    return 1;
  };
  T.cancela = function (id) {
    if (bLod[id] < 0) return;
    var n = niveis[bLod[id]], v = bVaga[id];
    G.zeraVaga(bLod[id], v, n.pos, n.nor, n.uv); n.ocup[v] = 0; n.nLivres++; bLod[id] = -1; bVaga[id] = -1;
  };
  T.libera = function (id) {
    var l = lodDe[id];
    if (l < 0) return;
    var n = niveis[l], v = vagaDe[id];
    G.zeraVaga(l, v, n.pos, n.nor, n.uv); sobe(n, v); n.ocup[v] = 0; n.nLivres++; n.nAtivas--;
    lodDe[id] = -1; vagaDe[id] = -1;
  };
  /* no fim do quadro: contagens e quantos índices desenhar (até a maior vaga ocupada) */
  T.fimDeQuadro = function () {
    var tri = 0, blocos = 0;
    for (var l = 0; l < niveis.length; l++) {
      var n = niveis[l], alto = n.vagas; while (alto > 0 && !n.ocup[alto - 1]) alto--;
      if (alto !== n.alto) { n.alto = alto; n.count = alto * n.indPorVaga; }
      tri += alto * n.trisPorVaga; blocos += n.nAtivas;
    }
    T.trianglesAtivos = tri; T.blocosAtivos = blocos;
  };
  return T;
}
