/* ==========================================================================
   blocos.js — contas puras do mundo em blocos (sem DOM, sem three.js).
   Roda no navegador (window.MundoBlocos) e no Node (require).

     criaGrade(lado, tam)        grade quadrada centrada na origem
     criaSeletor(grade, cfg)     quais blocos querer, com que nível (LOD), histerese e orçamento
     criaGestor(grade, sel, h)   compara "querido" x "pronto" e pede/cancela/libera
     criaFila(cap, agora)        fila de trabalho por prioridade, com cancelamento e fatias de tempo
     sorteio                     hash determinístico por coordenada (sem costura entre blocos)
     geraPlantas(...)            plantas de uma parcela, iguais em qualquer ordem de carga
     criaAlocador(...)           pedaços de instâncias para um InstancedMesh por tipo
   ========================================================================== */
(function (raiz) {
  'use strict';

  var CLASSE = { MATA: 0, LAVRADO: 1, VEREDA: 2, AGUA: 3, SEM_DADO: 4 };

  // ---------------------------------------------------------------- sorteio
  function hash3(i, j, s) {
    var h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
  }
  function u01(h) { return h / 4294967296; }
  function semente(txt) {
    var h = 2166136261, s = String(txt);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  var sorteio = { hash3: hash3, u01: u01, semente: semente, ptMata: ptMataB };

  // ---------------------------------------------------------------- grade
  function criaGrade(lado, tam) {
    var n = Math.round(lado / tam);
    return {
      lado: lado, tam: tam, n: n, x0: -lado / 2, z0: -lado / 2, total: n * n,
      idDe: function (x, z) {
        var i = Math.floor((x - this.x0) / tam), j = Math.floor((z - this.z0) / tam);
        return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
      },
      minX: function (id) { return this.x0 + (id % n) * tam; },
      minZ: function (id) { return this.z0 + ((id - (id % n)) / n) * tam; }
    };
  }

  // ---------------------------------------------------------------- seletor
  /* cfg: { raios:[r0,r1,...] distância 3D máxima de cada nível, max:[m0,...] orçamento de blocos por nível,
     histerese:0.12, vies:0.45 (blocos atrás da câmera contam como "mais longe", só perto do chão) }
     saída: lod[id] (-1 = não querer), ordem[0..nOrdem) ids por prioridade (mais urgente primeiro) */
  function criaSeletor(grade, cfg) {
    var N = grade.total, raios = cfg.raios, nl = raios.length, h = cfg.histerese == null ? 0.12 : cfg.histerese;
    var vies = cfg.vies == null ? 0.45 : cfg.vies, max = cfg.max || [];
    var lod = new Int8Array(N).fill(-1), chave = new Float64Array(N), ordem = new Int32Array(N);
    var cont = new Int32Array(nl + 1), cmp = function (a, b) { return chave[a] - chave[b] || a - b; };
    var S = { lod: lod, chave: chave, ordem: ordem, nOrdem: 0, raios: raios, max: max };

    S.atualiza = function (cx, cz, agl, dx, dz) {
      var tam = grade.tam, n = grade.n, k = 0, a = agl > 0 ? agl : 0;
      var dl = Math.sqrt(dx * dx + dz * dz) || 1; dx /= dl; dz /= dl;
      var w = vies * Math.max(0, 1 - a / 1200); // do alto o sentido do olhar não importa
      cont.fill(0);
      for (var id = 0; id < N; id++) {
        var i = id % n, j = (id - i) / n, x0 = grade.x0 + i * tam, z0 = grade.z0 + j * tam;
        var ex = cx < x0 ? x0 - cx : cx > x0 + tam ? cx - x0 - tam : 0;
        var ez = cz < z0 ? z0 - cz : cz > z0 + tam ? cz - z0 - tam : 0;
        var d = Math.sqrt(ex * ex + ez * ez + a * a);
        var mx = x0 + tam / 2 - cx, mz = z0 + tam / 2 - cz, ml = Math.sqrt(mx * mx + mz * mz);
        var cos = ml < tam ? 1 : (mx * dx + mz * dz) / ml;
        d *= 1 + w * (1 - cos) / 2;
        if (cfg.dentro && d < cfg.dentro) { lod[id] = -1; continue; } // perto demais: outro nível cuida
        var prev = lod[id], r = nl, q;
        for (q = 0; q < nl; q++) if (d <= raios[q]) { r = q; break; }
        if (prev >= 0 && prev < nl) { // histerese: só troca de nível depois de passar da margem
          if (r > prev && d <= raios[prev] * (1 + h)) r = prev;
          else if (r < prev && d > raios[prev - 1] * (1 - h)) r = prev;
        } else if (prev < 0 && r >= nl && d <= raios[nl - 1] * (1 + h) && lod[id] === -2) r = nl - 1;
        if (r >= nl) { lod[id] = -1; continue; }
        lod[id] = r; chave[id] = d; ordem[k++] = id;
      }
      ordem.subarray(0, k).sort(cmp);
      var kk = 0;
      for (var o = 0; o < k; o++) { // orçamento: o excesso desce para o nível mais grosso
        var b = ordem[o], l = lod[b];
        while (l < nl && max[l] !== undefined && cont[l] >= max[l]) l++;
        if (l >= nl) { lod[b] = -1; continue; }
        lod[b] = l; cont[l]++; ordem[kk++] = b;
      }
      S.nOrdem = kk;
      return kk;
    };
    return S;
  }

  // ---------------------------------------------------------------- gestor
  /* hooks: pedir(id, lod, chave), cancelar(id), liberar(id). pronto(id,lod) é chamado quando o trabalho termina */
  function criaGestor(grade, sel, hooks) {
    var N = grade.total, atual = new Int8Array(N).fill(-1), pedido = new Int8Array(N).fill(-2);
    var G = { atual: atual, pedido: pedido, prontos: 0, pendentes: 0 };
    G.sincroniza = function () {
      var lod = sel.lod, ordem = sel.ordem, k = sel.nOrdem, id, q;
      for (q = 0; q < k; q++) {
        id = ordem[q];
        var want = lod[id];
        if (want === atual[id]) { if (pedido[id] !== -2) { hooks.cancelar(id); pedido[id] = -2; } continue; }
        if (pedido[id] === want) continue;
        if (pedido[id] !== -2) hooks.cancelar(id);
        pedido[id] = want; hooks.pedir(id, want, sel.chave[id]);
      }
      var pend = 0;
      for (id = 0; id < N; id++) {
        if (lod[id] < 0) {
          if (pedido[id] !== -2) { hooks.cancelar(id); pedido[id] = -2; }
          if (atual[id] >= 0) { hooks.liberar(id); atual[id] = -1; G.prontos--; }
        }
        if (pedido[id] !== -2) pend++;
      }
      G.pendentes = pend;
    };
    G.pronto = function (id, lod) {
      if (atual[id] < 0) G.prontos++;
      atual[id] = lod; if (pedido[id] === lod) pedido[id] = -2;
    };
    G.reset = function (id) { // invalida (ex.: troca de modo): o bloco será refeito
      if (atual[id] >= 0) { atual[id] = -1; G.prontos--; hooks.liberar(id); }
      if (pedido[id] !== -2) { hooks.cancelar(id); pedido[id] = -2; }
    };
    return G;
  }

  // ---------------------------------------------------------------- fila
  /* tarefa: { passo(restoMs) -> true quando terminou }. Heap por chave (menor primeiro), cancelamento por geração. */
  function criaFila(cap, agora) {
    var chaves = new Float64Array(cap), ids = new Int32Array(cap), gers = new Int32Array(cap), tam = 0;
    var gerDe = new Int32Array(cap), tarefas = new Array(cap), vivas = 0;
    agora = agora || function () { return Date.now(); };
    function troca(a, b) {
      var c = chaves[a]; chaves[a] = chaves[b]; chaves[b] = c;
      c = ids[a]; ids[a] = ids[b]; ids[b] = c; c = gers[a]; gers[a] = gers[b]; gers[b] = c;
    }
    function sobe(i) { while (i > 0) { var p = (i - 1) >> 1; if (chaves[p] <= chaves[i]) break; troca(i, p); i = p; } }
    function desce(i) {
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < tam && chaves[l] < chaves[m]) m = l;
        if (r < tam && chaves[r] < chaves[m]) m = r;
        if (m === i) return; troca(i, m); i = m;
      }
    }
    function tira() {
      tam--; if (tam > 0) { chaves[0] = chaves[tam]; ids[0] = ids[tam]; gers[0] = gers[tam]; desce(0); }
    }
    var F = { executadas: 0, descartadas: 0 };
    F.cancela = function (id) { if (tarefas[id]) { tarefas[id] = null; gerDe[id]++; vivas--; } };
    F.adiciona = function (id, chave, tarefa) {
      if (id < 0 || id >= cap || tam >= cap) return false;
      F.cancela(id);
      gerDe[id]++; tarefas[id] = tarefa; vivas++;
      chaves[tam] = chave; ids[tam] = id; gers[tam] = gerDe[id]; sobe(tam++);
      return true;
    };
    F.pendentes = function () { return vivas; };
    /* roda tarefas até gastar `orcMs` (ou até parar() dizer que chega: ex. bytes enviados à GPU).
       Sempre roda 1 passo; os seguintes só começam se o tempo que sobra cobre o passo médio medido. */
    F.mediaMs = 0; F.maxPassoMs = 0; F.ultimoMs = 0;
    F.executa = function (orcMs, parar) {
      var t0 = agora(), passos = 0;
      while (tam > 0) {
        var id = ids[0];
        if (!tarefas[id] || gers[0] !== gerDe[id]) { tira(); F.descartadas++; continue; }
        if (passos > 0) {
          var resto = orcMs - (agora() - t0);
          if (resto <= 0 || resto < F.mediaMs || (parar && parar())) break;
        }
        var t = tarefas[id], ts = agora(), fim = t.passo(orcMs - (ts - t0)), dur = agora() - ts;
        F.mediaMs = F.mediaMs * 0.85 + dur * 0.15; if (dur > F.maxPassoMs) F.maxPassoMs = dur;
        passos++; F.executadas++;
        if (fim && tarefas[id] === t) { tarefas[id] = null; gerDe[id]++; vivas--; }
      }
      F.ultimoMs = agora() - t0;
      return passos;
    };
    return F;
  }

  // ---------------------------------------------------------------- plantas
  var P_CEL = 10;   // m: lado da célula do sorteio principal (árvores)
  var P_CAPIM = 2.5;  // m: lado da célula do capim
  var CAMPOS = 8;   // x, z, escala, rotação, tinta, tipo, queimada, reserva

  /* tabela = {
       classes: [ por classe: [{tipo, prob, esc:[min,max]}] ],      exclusivos por célula de 10 m
       capim: { tipo, classes:[prob por classe], ate: anel máximo },
       fina: {tipo:true}  tipos que somem na cicatriz no modo "hoje" (poda)
       aneis: [{ mantem, escala, tipoMap:{tipoBase: tipoDoAnel} }]  mantem = fração (subconjunto aninhado)
     }
     campo: { classe(x,z), agua(x,z)->0..1, queimada(x,z)->0..1 }
     x0, z0, tam: parcela (múltiplo de 10 m, alinhada à grade global) */
  /* ILUSTRAÇÃO: ruído de valor em grade de 60 m (0..1), sorteio próprio (hash3) */
  function manchaRuido(x, z, sem) {
    var gx = x / 60, gz = z / 60, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    var s = sem + 4001, a = u01(hash3(ix, iz, s)), b = u01(hash3(ix + 1, iz, s)), c = u01(hash3(ix, iz + 1, s)), d = u01(hash3(ix + 1, iz + 1, s));
    return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
  }
  /* ILUSTRAÇÃO: a árvore do lavrado existe neste ponto? (h0 = tinta, h1 = giro, 0..1) */
  function manchaVale(x, z, sem, h0, h1) {
    var lim = Math.min(1, Math.max(0.12, manchaRuido(x, z, sem) * 1.7 - 0.25));
    return fraque(h0 * 7.7 + h1 * 3.3) <= lim;
  }
  function fraque(v) { return v - Math.floor(v); }
  /* ILUSTRAÇÃO: a regra de borda da mata (= ptMata de gl/perto_nucleo.js, ruído AMP 7 m, período 14 m). Cópia exata: teste_ancoras.mjs confere igualdade */
  function ruidoBorda(x, z, s) {
    var fx = Math.floor(x), fz = Math.floor(z), tx = x - fx, tz = z - fz;
    tx = tx * tx * (3 - 2 * tx); tz = tz * tz * (3 - 2 * tz);
    var a = u01(hash3(fx, fz, s)), b = u01(hash3(fx + 1, fz, s)), c = u01(hash3(fx, fz + 1, s)), d = u01(hash3(fx + 1, fz + 1, s));
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
  var AMP_BORDA_B = 7;
  function ptMataB(campo, x, z) {
    var u = x / 14, w = z / 14;
    return campo.classe(x + (ruidoBorda(u, w, 101) - 0.5) * 2 * AMP_BORDA_B, z + (ruidoBorda(u + 7.3, w + 3.1, 202) - 0.5) * 2 * AMP_BORDA_B) === 0;
  }
  function geraPlantas(campo, tabela, x0, z0, tam, anel, sem, saida, modoQueimado) {
    var cfg = tabela.aneis[anel], n = 0, cap = saida.cap, d = saida.dados, i, j;
    if (!cfg) { saida.n = 0; return 0; }
    var i0 = Math.round(x0 / P_CEL), j0 = Math.round(z0 / P_CEL), nc = Math.round(tam / P_CEL);
    for (j = j0; j < j0 + nc; j++) for (i = i0; i < i0 + nc; i++) {
      var cx = (i + 0.5) * P_CEL, cz = (j + 0.5) * P_CEL;
      var cls = campo.classe(cx, cz), lista = tabela.classes[cls];
      var U = tabela.umido; /* baixada úmida (campo.umidade, HAND): lista própria (buriti só com água); classe seca: lista de outra classe */
      if (U && campo.umidade) { if (campo.umidade(cx, cz) >= U.limiar) lista = U.classes[cls]; else if (U.seca && U.seca[cls] !== undefined) lista = tabela.classes[U.seca[cls]]; }
      if (!lista || !lista.length) continue;
      var r = u01(hash3(i, j, sem)), acum = 0, e = null;
      for (var q = 0; q < lista.length; q++) { acum += lista[q].prob; if (r < acum) { e = lista[q]; break; } }
      if (!e) continue;
      var mant = cfg.mantemTipo && cfg.mantemTipo[e.tipo] !== undefined ? cfg.mantemTipo[e.tipo] : cfg.mantem; // ILUSTRAÇÃO: um tipo pode ter outra fração (lavrado no anel longe)
      if (u01(hash3(i, j, sem + 11)) >= mant) continue; // subconjunto aninhado: quem fica longe também fica perto
      var px = cx + (u01(hash3(i, j, sem + 21)) - 0.5) * P_CEL * 0.7, pz = cz + (u01(hash3(i, j, sem + 31)) - 0.5) * P_CEL * 0.7;
      if (campo.agua(px, pz) > 0.2) continue;
      /* ILUSTRAÇÃO: lavrado em moitas (manchas de ~60 m): UMA regra para cartão, caimbé 3D e copa de cima (antes cada um tinha a sua) */
      if (e.tipo === 0 && tabela.borda && !ptMataB(campo, px, pz)) continue; // ILUSTRAÇÃO: a árvore de mata só nasce dentro da mata (mesma borda do perto)
      if (e.tipo === 1 && tabela.manchas && !manchaVale(px, pz, sem, u01(hash3(i, j, sem + 61)), u01(hash3(i, j, sem + 51)))) continue;
      var tipo = cfg.tipoMap[e.tipo];
      if (tipo === undefined || tipo < 0) continue;
      var queim = campo.queimada(px, pz);
      if (modoQueimado && queim > 0.5 && tabela.fina && tabela.fina[tipo]) continue;
      if (n >= cap) break;
      var s = (e.esc[0] + (e.esc[1] - e.esc[0]) * u01(hash3(i, j, sem + 41))) * cfg.escala, o = n * CAMPOS;
      d[o] = px; d[o + 1] = pz; d[o + 2] = s; d[o + 3] = u01(hash3(i, j, sem + 51)) * 6.2831853;
      d[o + 4] = u01(hash3(i, j, sem + 61)); d[o + 5] = tipo; d[o + 6] = queim; d[o + 7] = 0; n++;
    }
    /* ILUSTRAÇÃO (item B): anel com "grupo": um cartão por grupo de grupo x grupo células de mata; o cartão cresce (fundir). Grupo alinhado à grade global. */
    if (cfg.grupo && n > 0) {
      var passoG = P_CEL * cfg.grupo, vistos = {}, w = 0, tipoM = cfg.tipoMap[0], k2, o2, t2;
      for (k2 = 0; k2 < n; k2++) {
        o2 = k2 * CAMPOS;
        if (d[o2 + 5] === tipoM) {
          var chave = Math.floor(d[o2] / passoG) + ',' + Math.floor(d[o2 + 1] / passoG);
          if (vistos[chave]) continue;
          vistos[chave] = 1; d[o2 + 2] *= cfg.fundir;
        }
        if (w !== k2) for (t2 = 0; t2 < CAMPOS; t2++) d[w * CAMPOS + t2] = d[o2 + t2];
        w++;
      }
      n = w;
    }
    var cp = tabela.capim;
    if (cp && anel <= cp.ate) {
      var ic0 = Math.round(x0 / P_CAPIM), jc0 = Math.round(z0 / P_CAPIM), ncc = Math.round(tam / P_CAPIM);
      for (j = jc0; j < jc0 + ncc; j++) for (i = ic0; i < ic0 + ncc; i++) {
        var qx = (i + 0.5) * P_CAPIM, qz = (j + 0.5) * P_CAPIM, pr = cp.classes[campo.classe(qx, qz)] || 0;
        if (!pr || u01(hash3(i, j, sem + 77)) >= pr) continue;
        var gx = qx + (u01(hash3(i, j, sem + 81)) - 0.5) * P_CAPIM, gz = qz + (u01(hash3(i, j, sem + 91)) - 0.5) * P_CAPIM;
        if (campo.agua(gx, gz) > 0.2) continue;
        var qm = campo.queimada(gx, gz);
        if (modoQueimado && qm > 0.5) continue;
        if (n >= cap) break;
        var oo = n * CAMPOS;
        d[oo] = gx; d[oo + 1] = gz; d[oo + 2] = 0.45 + 0.5 * u01(hash3(i, j, sem + 101)); d[oo + 3] = u01(hash3(i, j, sem + 111)) * 6.2831853;
        d[oo + 4] = u01(hash3(i, j, sem + 121)); d[oo + 5] = cp.tipo; d[oo + 6] = qm; d[oo + 7] = 0; n++;
      }
    }
    saida.n = n;
    return n;
  }
  function criaSaidaPlantas(cap) { return { cap: cap, n: 0, dados: new Float32Array(cap * CAMPOS) }; }

  /* pedaços de `tam` instâncias para um InstancedMesh por tipo; o menor pedaço livre sai primeiro */
  function criaAlocador(totalSlots, tam) {
    var nch = Math.floor(totalSlots / tam), livres = new Int32Array(nch), nl = nch, usado = 0, alto = 0;
    for (var i = 0; i < nch; i++) livres[i] = nch - 1 - i;
    return {
      tam: tam, chunks: nch,
      pega: function () { if (!nl) return -1; var c = livres[--nl]; usado++; if (c + 1 > alto) alto = c + 1; return c; },
      devolve: function (c) { livres[nl++] = c; usado--; },
      usados: function () { return usado; },
      alto: function () { return alto; },        // maior pedaço já usado + 1 (limite para mesh.count)
      redefineAlto: function (v) { alto = v; }
    };
  }

  var API = {
    CLASSE: CLASSE, sorteio: sorteio, criaGrade: criaGrade, criaSeletor: criaSeletor, criaGestor: criaGestor,
    criaFila: criaFila, geraPlantas: geraPlantas, criaSaidaPlantas: criaSaidaPlantas, criaAlocador: criaAlocador,
    P_CEL: P_CEL, P_CAPIM: P_CAPIM, CAMPOS: CAMPOS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.MundoBlocos = API;
})(typeof window !== 'undefined' ? window : null);
