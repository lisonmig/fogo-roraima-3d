/* flora.js — plantas do mundo: UM InstancedMesh por tipo, para o mundo todo.
   Cada parcela (80 m perto, 160 m longe) ocupa "pedaços" de instâncias do seu tipo;
   gerar/descartar parcela só reescreve esses pedaços (sem criar malha nem geometria).
   As árvores vêm de blocos.js (geraPlantas): o mesmo sorteio por coordenada em qualquer ordem. */
var B = window.MundoBlocos;
var MAXCH = 40;     // pedaços por parcela
var CAP_SAIDA = 2600;

export function criaFlora(THREE, campo, TIPOS, TABELA, materiais, nParcelas, semente) {
  var cenaMeshes = [], por = [], tmpCor = new THREE.Color(1, 1, 1), saida = B.criaSaidaPlantas(CAP_SAIDA);
  var lista = new Int32Array(nParcelas * MAXCH), nCh = new Uint8Array(nParcelas), anelDe = new Int8Array(nParcelas).fill(-1);
  var contagem = new Int32Array(TIPOS.length), cursor = new Int32Array(TIPOS.length), pedacosTmp = new Int32Array(TIPOS.length * 64);
  var S = { bytesQuadro: 0, bytesTotal: 0, modoQueimado: false, cheio: 0, meshes: cenaMeshes, porTipo: por, instancias: 0, triangulos: 0, parcelas: 0 };

  TIPOS.forEach(function (t, k) {
    var g = t.geo(), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(g.col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
    var mat = t.material === 'malha' ? materiais.malha : t.material === 'capim' ? materiais.capim : materiais.cartao(t);
    var cap = t.pedaco * t.pedacos, mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.count = 0; mesh.frustumCulled = false; mesh.name = 'flora_' + t.nome;
    mesh.setColorAt(0, tmpCor);
    mesh.instanceMatrix.setUsage(35048); mesh.instanceColor.setUsage(35048);
    por.push({
      def: t, mesh: mesh, mat: mesh.instanceMatrix.array, cor: mesh.instanceColor.array, aloc: B.criaAlocador(cap, t.pedaco),
      usado: new Uint8Array(t.pedacos), sujo: false, trisPorInst: g.pos.length / 9
    });
    cenaMeshes.push(mesh);
  });

  /* só o pedaço mexido sobe à GPU (addUpdateRange); bytes contados para o orçamento por quadro */
  function sobe(p, c) {
    var n = p.def.pedaco;
    p.mesh.instanceMatrix.addUpdateRange(c * n * 16, n * 16); p.mesh.instanceColor.addUpdateRange(c * n * 3, n * 3);
    S.bytesQuadro += n * 76; S.bytesTotal += n * 76;
  }
  function zera(p, c) {
    var o = c * p.def.pedaco * 16, fim = o + p.def.pedaco * 16;
    p.mat.fill(0, o, fim); sobe(p, c);
  }
  S.libera = function (id) {
    var n = nCh[id];
    for (var q = 0; q < n; q++) {
      var v = lista[id * MAXCH + q], t = v >> 16, c = v & 0xffff, p = por[t];
      zera(p, c); p.aloc.devolve(c); p.usado[c] = 0; p.sujo = true;
      var alto = p.aloc.alto();
      while (alto > 0 && !p.usado[alto - 1]) alto--;
      p.aloc.redefineAlto(alto);
    }
    if (nCh[id] || anelDe[id] >= 0) S.parcelas--;
    nCh[id] = 0; anelDe[id] = -1;
  };

  /* gera a parcela [x0,x0+tam) x [z0,z0+tam) no anel dado; escreve instâncias */
  S.constroi = function (id, x0, z0, tam, anel) {
    var antes = anelDe[id] >= 0;
    if (antes) S.libera(id);
    var n = B.geraPlantas(campo, TABELA, x0, z0, tam, anel, semente, saida, S.modoQueimado), d = saida.dados, C = B.CAMPOS, i, t;
    if (S.modoQueimado && anel === 0 && TABELA.queimado) { // "Hoje": dentro da cicatriz, tronco carbonizado em vez de árvore viva
      for (i = 0; i < n; i++) { var vq = TABELA.queimado[d[i * C + 5]]; if (vq !== undefined && d[i * C + 6] > 0.5) d[i * C + 5] = vq; }
    }
    contagem.fill(0); cursor.fill(0);
    for (i = 0; i < n; i++) contagem[d[i * C + 5]]++;
    var nc = 0, cheio = false;
    for (t = 0; t < por.length; t++) {
      var p = por[t], precisa = Math.ceil(contagem[t] / p.def.pedaco);
      for (var q = 0; q < precisa; q++) {
        var c = nc < MAXCH ? p.aloc.pega() : -1;
        if (c < 0) { cheio = true; contagem[t] = q * p.def.pedaco; break; }
        p.usado[c] = 1; p.sujo = true; sobe(p, c); pedacosTmp[t * 64 + q] = c; lista[id * MAXCH + nc++] = (t << 16) | c;
      }
    }
    if (cheio) S.cheio++;
    for (i = 0; i < n; i++) {
      var o = i * C; t = d[o + 5];
      var pp = por[t], k = cursor[t]++;
      if (k >= contagem[t]) continue;
      var slot = pedacosTmp[t * 64 + ((k / pp.def.pedaco) | 0)] * pp.def.pedaco + (k % pp.def.pedaco);
      var x = d[o], z = d[o + 1], s = d[o + 2], r = d[o + 3], u = d[o + 4], cs = Math.cos(r) * s, sn = Math.sin(r) * s, m = slot * 16, a = pp.mat;
      a[m] = cs; a[m + 1] = 0; a[m + 2] = -sn; a[m + 3] = 0; a[m + 4] = 0; a[m + 5] = s; a[m + 6] = 0; a[m + 7] = 0;
      a[m + 8] = sn; a[m + 9] = 0; a[m + 10] = cs; a[m + 11] = 0; a[m + 12] = x; a[m + 13] = campo.altura(x, z) - 0.12; a[m + 14] = z; a[m + 15] = 1;
      var cc = slot * 3; pp.cor[cc] = 0.86 + 0.28 * u; pp.cor[cc + 1] = 0.9 + 0.2 * u; pp.cor[cc + 2] = 1.08 - 0.24 * u;
    }
    nCh[id] = nc; anelDe[id] = anel; S.parcelas++;
    return n;
  };

  S.fimDeQuadro = function () {
    var inst = 0, tri = 0;
    for (var t = 0; t < por.length; t++) {
      var p = por[t];
      if (p.sujo) {
        p.mesh.count = p.aloc.alto() * p.def.pedaco;
        p.mesh.instanceMatrix.needsUpdate = true; p.mesh.instanceColor.needsUpdate = true; p.sujo = false;
      }
      inst += p.mesh.count; tri += p.mesh.count * p.trisPorInst;
    }
    S.instancias = inst; S.triangulos = tri;
  };
  S.anelDe = anelDe;
  return S;
}
