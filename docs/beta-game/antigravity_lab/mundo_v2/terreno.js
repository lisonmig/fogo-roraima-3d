/* terreno.js — blocos de terreno em 4 níveis (LOD), sem recriar geometria.
   Cada nível é UMA malha (um desenho) com `vagas`; o índice é fixo e cobre todas as vagas.
   Gerar um bloco = preencher uma vaga em fatias de linhas (cada fatia < 0,5 ms) e só no fim
   subir à GPU o trecho dessa vaga (addUpdateRange: nada de reenviar o buffer inteiro).
   Sem alocação em estado estável. */
var G = window.MundoGeo;
var LINHAS_POR_PASSO = 9;

export function criaTerreno(THREE, campo, grade, material, vagasPorNivel) {
  var N = grade.total, niveis = [], i;
  var lodDe = new Int8Array(N).fill(-1), vagaDe = new Int16Array(N).fill(-1);
  var bLod = new Int8Array(N).fill(-1), bVaga = new Int16Array(N).fill(-1), bLinha = new Int16Array(N);
  var T = { niveis: niveis, malhas: [], lodDe: lodDe, trianglesAtivos: 0, blocosAtivos: 0, semVaga: 0, bytesQuadro: 0, bytesTotal: 0, material: material };
  for (i = 0; i < G.SEGS.length; i++) {
    var seg = G.SEGS[i], nv = G.vertsDe(seg), vagas = vagasPorNivel[i], modelo = G.modeloIndices(seg);
    var pos = new Float32Array(vagas * nv * 3), nor = new Float32Array(vagas * nv * 3), uv = new Float32Array(vagas * nv * 2);
    var geo = new THREE.BufferGeometry();
    var aP = new THREE.BufferAttribute(pos, 3), aN = new THREE.BufferAttribute(nor, 3), aU = new THREE.BufferAttribute(uv, 2), aI = new THREE.BufferAttribute(G.indiceDoNivel(modelo, nv, vagas), 1);
    aP.setUsage(35048); aN.setUsage(35048); aU.setUsage(35048);
    geo.setAttribute('position', aP); geo.setAttribute('normal', aN); geo.setAttribute('uv', aU); geo.setIndex(aI);
    var malha = new THREE.Mesh(geo, material);
    malha.frustumCulled = false; malha.matrixAutoUpdate = false; malha.name = 'terreno_nivel' + i;
    niveis.push({ seg: seg, nv: nv, vagas: vagas, pos: pos, nor: nor, uv: uv, aP: aP, aN: aN, aU: aU, geo: geo, malha: malha, ocup: new Uint8Array(vagas), nLivres: vagas, nAtivas: 0, indPorVaga: modelo.length, trisPorVaga: modelo.length / 3, alto: 0 });
    geo.setDrawRange(0, 0); malha.visible = false;
    T.malhas.push(malha);
  }
  function sobe(nv, vaga) { // só o trecho da vaga
    nv.aP.addUpdateRange(vaga * nv.nv * 3, nv.nv * 3); nv.aN.addUpdateRange(vaga * nv.nv * 3, nv.nv * 3); nv.aU.addUpdateRange(vaga * nv.nv * 2, nv.nv * 2);
    nv.aP.needsUpdate = true; nv.aN.needsUpdate = true; nv.aU.needsUpdate = true;
    T.bytesQuadro += nv.nv * 32; T.bytesTotal += nv.nv * 32;
  }
  /* uma fatia do trabalho. Devolve 1 = bloco pronto, 0 = falta, -1 = sem vaga agora */
  T.passo = function (id, lod) {
    var nv = niveis[lod];
    if (bLod[id] !== lod) {
      T.cancela(id);
      if (!nv.nLivres) { T.semVaga++; return -1; }
      var v = 0; while (nv.ocup[v]) v++; // a MENOR vaga livre: o desenho cobre só até a maior vaga em uso
      nv.ocup[v] = 1; nv.nLivres--; bLod[id] = lod; bVaga[id] = v; bLinha[id] = 0;
    }
    bLinha[id] = G.preencheLinhas(campo, grade, id, lod, bVaga[id], nv.pos, nv.nor, nv.uv, bLinha[id], bLinha[id] + LINHAS_POR_PASSO);
    if (bLinha[id] < nv.seg + 1) return 0;
    var vaga = bVaga[id]; bLod[id] = -1; bVaga[id] = -1;
    sobe(nv, vaga); nv.nAtivas++;
    T.libera(id);
    lodDe[id] = lod; vagaDe[id] = vaga;
    return 1;
  };
  T.cancela = function (id) {
    if (bLod[id] < 0) return;
    var nv = niveis[bLod[id]], v = bVaga[id];
    G.zeraVaga(bLod[id], v, nv.pos, nv.nor, nv.uv); nv.ocup[v] = 0; nv.nLivres++; bLod[id] = -1; bVaga[id] = -1;
  };
  T.libera = function (id) {
    var l = lodDe[id];
    if (l < 0) return;
    var nv = niveis[l], v = vagaDe[id];
    G.zeraVaga(l, v, nv.pos, nv.nor, nv.uv); sobe(nv, v); nv.ocup[v] = 0; nv.nLivres++; nv.nAtivas--;
    lodDe[id] = -1; vagaDe[id] = -1;
  };
  /* no fim do quadro: contagens (a GPU já recebeu só as faixas pedidas) */
  T.fimDeQuadro = function () {
    var tri = 0, blocos = 0;
    for (var l = 0; l < niveis.length; l++) {
      var nv = niveis[l], alto = nv.vagas; while (alto > 0 && !nv.ocup[alto - 1]) alto--;
      if (alto !== nv.alto) { nv.alto = alto; nv.geo.setDrawRange(0, alto * nv.indPorVaga); nv.malha.visible = alto > 0 && !T.escondido; }
      tri += alto * nv.trisPorVaga; blocos += nv.nAtivas;
    }
    T.trianglesAtivos = tri; T.blocosAtivos = blocos;
  };
  T.descarta = function () { niveis.forEach(function (n) { n.geo.dispose(); }); };
  return T;
}
