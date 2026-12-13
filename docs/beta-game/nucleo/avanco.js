/* ==========================================================================
   avanco.js — "Rever o incêndio": em que hora RELATIVA (0 a 1) cada pedaço da
   cicatriz do INPE pode ter queimado.
   --------------------------------------------------------------------------
   O INPE registra o contorno do que queimou, não a ordem. Este arquivo faz uma
   RECONSTITUIÇÃO ESTIMADA dessa ordem, só com contas (sem THREE, sem DOM, roda
   no navegador como window.AvancoFogo e no Node com module.exports):

     horaChegada(cena, opcoes)  grade de ~5 m com a hora relativa 0..1 em que
                                cada célula DENTRO da cicatriz queima (Infinity
                                fora, e onde está marcado água/vereda)
     amostra(res, x, z)         hora em qualquer ponto (bilinear, sempre finita)

   Como estima (e por que isto NÃO é a ordem real):
     - o fogo anda como num caminho mais curto (Dijkstra) sobre a grade, só por
       dentro da cicatriz, com velocidade que depende da direção em relação ao
       vento (cabeça, flanco, cauda: nucleo/modelo.js) e da classe do mapa 2D;
     - sem focos de satélite, começa num trecho da borda determinado pela
       semente da cena (o lado de onde o vento sopra é o preferido). O ponto de
       início NÃO indica causa nem responsável;
     - com focos (cena.focos = [{x, z, t}], t em horas), cada foco vira uma
       partida com a sua hora e o modelo completa o resto;
     - pedaços separados da cicatriz recebem hora de início pelo tempo de o fogo
       atravessar a lacuna (devagar, como fagulha ou foco secundário).
   Nada aqui altera as entradas.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./modelo.js'));
  else root.AvancoFogo = factory(root.ModeloFogo);
}(typeof self !== 'undefined' ? self : this, function (Modelo) {
  'use strict';

  var PADRAO = {
    passo: 5,          // metros por célula (grade 120x120 em +-300 m)
    limite: 300,       // a cena vai de -300 a +300 m
    horaDia: 14.5,     // hora do clima usada na regra do modelo (tarde seca: fogo em plena marcha)
    trechoM: 15,       // metros do trecho de partida (o fogo já "começou" nele)
    veredaQueima: false,
    focoMaxLonge: 50,  // foco a mais disto da cicatriz é descartado (não é desta cicatriz)
    focosMax: 600
  };

  /* Velocidade relativa por classe do mapa 2D (M mata, L lavrado, V vereda, ? sem dado).
     L = 1: é o único combustível que o modelo calcula (capim de lavrado, campo sujo).
     M = 0.3 é SUPOSIÇÃO declarada, não medida: sob a mata há pouco capim contínuo e o ar é
     mais úmido, então a frente anda bem mais devagar; o modelo não cobre sub-bosque.
     V = 0.5 só vale com veredaQueima (por padrão vereda e água não queimam se marcadas). */
  var FATOR_CLASSE = { L: 1, M: 0.3, V: 0.5, '?': 1 };
  /* Atravessar o que não queimou (lacuna entre pedaços, água): fagulha/foco secundário,
     tomado como 1/4 da velocidade do lavrado. Só decide a hora de início do pedaço isolado. */
  var FATOR_LACUNA = 0.25;
  var FRACAO_TRECHO_MAX = 0.03; // o trecho inicial cobre no máximo 3% das células (as mais cedo)
  var HORAS_DO_FOCO_MAX = 24 * 60; // minutos: teto de segurança para t de foco (24 h)

  function ehNum(v) { return typeof v === 'number' && isFinite(v); }
  function ehPar(p) { return Array.isArray(p) && p.length >= 2 && ehNum(p[0]) && ehNum(p[1]); }

  function mescla(op) {
    var o = {};
    for (var k in PADRAO) o[k] = PADRAO[k];
    if (op && typeof op === 'object') for (var j in op) if (op[j] !== undefined) o[j] = op[j];
    return o;
  }

  function sementeNum(s) {
    if (ehNum(s)) return (Math.floor(Math.abs(s)) >>> 0) || 1;
    if (typeof s === 'string' && s.length) {
      var h = 2166136261;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (h >>> 0) || 1;
    }
    return 1;
  }
  function criaRng(semente) {
    var s = sementeNum(semente);
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* aceita um anel [[x,z],...] ou vários [[[x,z],...], ...]; descarta o que não vale */
  function aneisDe(q) {
    var out = [];
    if (!Array.isArray(q) || !q.length) return out;
    var lista = ehPar(q[0]) ? [q] : q;
    for (var i = 0; i < lista.length; i++) {
      var a = lista[i];
      if (Array.isArray(a) && a.length >= 3 && a.every(ehPar)) out.push(a);
    }
    return out;
  }

  /* dentro da cicatriz, par/ímpar sobre todos os anéis (anel interno = buraco), linha a linha */
  function rasteriza(aneis, n, passo, x0, z0) {
    var dentro = new Uint8Array(n * n), linhas = [], j, i;
    for (j = 0; j < n; j++) linhas.push([]);
    aneis.forEach(function (a) {
      for (var u = 0, w = a.length - 1; u < a.length; w = u++) {
        var xi = a[u][0], zi = a[u][1], xj = a[w][0], zj = a[w][1];
        if (zi === zj) continue;
        var jIni = Math.max(0, Math.floor((Math.min(zi, zj) - z0) / passo - 0.5) - 1);
        var jFim = Math.min(n - 1, Math.ceil((Math.max(zi, zj) - z0) / passo - 0.5) + 1);
        for (var jj = jIni; jj <= jFim; jj++) {
          var zc = z0 + (jj + 0.5) * passo;
          if ((zi > zc) !== (zj > zc)) linhas[jj].push((xj - xi) * (zc - zi) / (zj - zi) + xi);
        }
      }
    });
    for (j = 0; j < n; j++) {
      var xs = linhas[j];
      if (xs.length < 2) continue;
      xs.sort(function (p, q) { return p - q; });
      var restantes = xs.length, ptr = 0; // restantes = quantas interseções ficam à direita do centro
      for (i = 0; i < n; i++) {
        var cx = x0 + (i + 0.5) * passo;
        while (ptr < xs.length && !(cx < xs[ptr])) { ptr++; restantes--; }
        if (restantes & 1) dentro[j * n + i] = 1;
      }
    }
    return dentro;
  }

  function classeDaCelula(classes, x, z) {
    if (!classes || typeof classes.grade !== 'string' || !ehNum(classes.n) || classes.n <= 0 || classes.grade.length !== classes.n * classes.n) return null;
    var lado = ehNum(classes.lado_m) ? classes.lado_m : 600, px = lado / classes.n;
    var i = Math.min(classes.n - 1, Math.max(0, Math.floor((x + lado / 2) / px)));
    var j = Math.min(classes.n - 1, Math.max(0, Math.floor((z + lado / 2) / px)));
    return classes.grade.charAt(j * classes.n + i);
  }

  /* ---- fila de prioridade (heap binário, com remoção preguiçosa) ---- */
  function criaHeap(cap) {
    var ks = new Float64Array(cap), vs = new Int32Array(cap), n = 0;
    return {
      get tam() { return n; },
      push: function (k, v) {
        var i = n++;
        while (i > 0) {
          var p = (i - 1) >> 1;
          if (ks[p] <= k) break;
          ks[i] = ks[p]; vs[i] = vs[p]; i = p;
        }
        ks[i] = k; vs[i] = v;
      },
      pop: function (saida) {
        saida.k = ks[0]; saida.v = vs[0];
        n--;
        if (n > 0) {
          var k = ks[n], v = vs[n], i = 0;
          for (;;) {
            var c = 2 * i + 1;
            if (c >= n) break;
            if (c + 1 < n && ks[c + 1] < ks[c]) c++;
            if (ks[c] >= k) break;
            ks[i] = ks[c]; vs[i] = vs[c]; i = c;
          }
          ks[i] = k; vs[i] = v;
        }
      }
    };
  }

  var DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

  /* Dijkstra anisotrópico em 8 vizinhos. fat[c] = fator de velocidade da célula (0 = não passa).
     custoDir[d] = minutos para andar um passo na direção d com fator 1. */
  function dijkstra(n, fat, custoDir, dist, iniciais, fixo, aoSair) {
    var N = n * n, heap = criaHeap(N * 9 + iniciais.length + 8), topo = { k: 0, v: 0 }, i;
    for (i = 0; i < iniciais.length; i++) {
      var ini = iniciais[i];
      if (ini.t < dist[ini.c]) { dist[ini.c] = ini.t; heap.push(ini.t, ini.c); }
    }
    while (heap.tam) {
      heap.pop(topo);
      var v = topo.v, k = topo.k;
      if (k > dist[v]) continue;
      if (aoSair && aoSair(v, k)) break;
      var ci = v % n, cj = (v - ci) / n, inv = 0.5 / fat[v];
      for (var d = 0; d < 8; d++) {
        var a = ci + DIRS[d][0], b = cj + DIRS[d][1];
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        var w = b * n + a;
        if (fat[w] <= 0 || (fixo && fixo[w])) continue;
        var nd = k + custoDir[d] * (inv + 0.5 / fat[w]);
        if (nd < dist[w]) { dist[w] = nd; heap.push(nd, w); }
      }
    }
  }

  function rotulaComponentes(n, queima) {
    var N = n * n, comp = new Int32Array(N).fill(-1), tam = [], pilha = [], c = 0;
    for (var s = 0; s < N; s++) {
      if (!queima[s] || comp[s] >= 0) continue;
      var cont = 0;
      comp[s] = c; pilha.push(s);
      while (pilha.length) {
        var v = pilha.pop(); cont++;
        var vi = v % n, vj = (v - vi) / n;
        for (var d = 0; d < 8; d++) {
          var a = vi + DIRS[d][0], b = vj + DIRS[d][1];
          if (a < 0 || b < 0 || a >= n || b >= n) continue;
          var w = b * n + a;
          if (queima[w] && comp[w] < 0) { comp[w] = c; pilha.push(w); }
        }
      }
      tam.push(cont); c++;
    }
    return { comp: comp, tam: tam };
  }

  /* regra do modelo para a hora pedida; se o modelo considera o fogo extinto (ar parado, capim úmido),
     usa a tarde seca com vento mínimo de 2 m/s: a reconstituição só precisa de uma ordem plausível */
  function regraParaEstimar(vento, horaDia) {
    var clima = Modelo.climaNaHora(horaDia);
    var u10 = vento && ehNum(vento.velMs) ? vento.velMs : clima.u10;
    var regra = Modelo.regraDoFogo({ u10: u10, fmcPct: clima.fmc, campoLimpo: false });
    var aviso = '';
    if (regra.extinto) {
      regra = Modelo.regraDoFogo({ u10: Math.max(2, u10), fmcPct: Modelo.climaNaHora(15).fmc, campoLimpo: false });
      aviso = 'o modelo daria fogo extinto nas condições dadas; usada a tarde seca (vento mínimo 2 m/s)';
    }
    return { regra: regra, aviso: aviso };
  }

  function custosPorDirecao(regra, vento, passo) {
    var custo = [], wx = 0, wz = 0, temVento = !!(vento && ehNum(vento.dirGraus));
    if (temVento) { var rad = vento.dirGraus * Math.PI / 180; wx = -Math.sin(rad); wz = Math.cos(rad); }
    var isotropica = (regra.rosCabeca + regra.rosCauda) / 2;
    for (var d = 0; d < 8; d++) {
      var dx = DIRS[d][0], dz = DIRS[d][1], len = Math.hypot(dx, dz), v;
      if (temVento) {
        var c = (dx * wx + dz * wz) / len;
        v = Modelo.velocidadeNaDirecao(regra, Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI);
      } else v = isotropica;
      custo.push(len * passo / Math.max(v, 1e-6));
    }
    return { custo: custo, wx: wx, wz: wz, temVento: temVento, vMin: Math.min(regra.rosFlanco, regra.rosCauda, isotropica) };
  }

  function fatoresPorCelula(n, passo, x0, z0, dentro, classes, veredaQueima) {
    var N = n * n, fat = new Float64Array(N), queima = new Uint8Array(N);
    for (var k = 0; k < N; k++) {
      if (!dentro[k]) continue;
      var i = k % n, j = (k - i) / n;
      var ch = classeDaCelula(classes, x0 + (i + 0.5) * passo, z0 + (j + 0.5) * passo);
      if (ch === 'A' || (ch === 'V' && !veredaQueima)) continue;
      var f = ch !== null && FATOR_CLASSE[ch] !== undefined ? FATOR_CLASSE[ch] : 1;
      fat[k] = f; queima[k] = 1;
    }
    return { fat: fat, queima: queima };
  }

  function focosValidos(focos, max) {
    if (!Array.isArray(focos)) return [];
    var v = focos.filter(function (f) { return f && typeof f === 'object' && ehNum(f.x) && ehNum(f.z) && ehNum(f.t); });
    if (v.length > max) { var passo = v.length / max, r = []; for (var i = 0; i < max; i++) r.push(v[Math.floor(i * passo)]); v = r; }
    return v;
  }

  /* cada foco válido vira partida na célula queimável mais próxima (se não ficar longe demais da cicatriz) */
  function iniciaisDosFocos(focos, g, o) {
    var lista = focosValidos(focos, o.focosMax), cel = [], i, k;
    if (!lista.length) return null;
    var tmin = Infinity;
    lista.forEach(function (f) { if (f.t < tmin) tmin = f.t; });
    for (i = 0; i < g.queimaveis.length; i++) cel.push(g.queimaveis[i]);
    var porCelula = {}, usados = 0, primeiro = null;
    lista.forEach(function (f) {
      var melhor = -1, md = Infinity;
      for (var q = 0; q < cel.length; q++) {
        k = cel[q];
        var d = Math.hypot(g.x0 + ((k % g.n) + 0.5) * g.passo - f.x, g.z0 + (Math.floor(k / g.n) + 0.5) * g.passo - f.z);
        if (d < md) { md = d; melhor = k; }
      }
      if (melhor < 0 || md > o.focoMaxLonge) return;
      var t = Math.min(HORAS_DO_FOCO_MAX, Math.max(0, (f.t - tmin) * 60));
      if (porCelula[melhor] === undefined || t < porCelula[melhor]) porCelula[melhor] = t;
      usados++;
    });
    if (!usados) return null;
    var ini = [];
    for (var c in porCelula) {
      ini.push({ c: +c, t: porCelula[c] });
      if (!primeiro || porCelula[c] < primeiro.t || (porCelula[c] === primeiro.t && +c < primeiro.c)) primeiro = { c: +c, t: porCelula[c] };
    }
    ini.sort(function (a, b) { return a.c - b.c; });
    return { ini: ini, primeiro: primeiro };
  }

  /* sem focos: uma célula de borda (ou, sem borda, qualquer) do maior pedaço, de preferência a favor do vento */
  function iniciaDoModelo(g, comp, cus, rng) {
    var maior = 0;
    for (var c = 1; c < comp.tam.length; c++) if (comp.tam[c] > comp.tam[maior]) maior = c;
    var borda = [], todas = [];
    for (var k = 0; k < g.queima.length; k++) {
      if (!g.queima[k] || comp.comp[k] !== maior) continue;
      todas.push(k);
      var i = k % g.n, j = (k - i) / g.n, naBorda = false;
      for (var d = 0; d < 8 && !naBorda; d++) {
        var a = i + DIRS[d][0], b = j + DIRS[d][1];
        if (a < 0 || b < 0 || a >= g.n || b >= g.n || !g.dentro[b * g.n + a]) naBorda = true;
      }
      if (naBorda) borda.push(k);
    }
    var cand = borda.length ? borda : todas;
    if (cus.temVento) {
      var sc = function (k2) { return ((k2 % g.n) + 0.5) * cus.wx + (Math.floor(k2 / g.n) + 0.5) * cus.wz; };
      cand = cand.slice().sort(function (p, q) { return sc(p) - sc(q) || p - q; });
      cand = cand.slice(0, Math.max(1, Math.ceil(cand.length * 0.2)));
    }
    return cand[Math.min(cand.length - 1, Math.floor(rng() * cand.length))];
  }

  /* células sem valor (fora, água) ganham o da célula mais próxima: serve de atributo de vértice */
  function preenche(n, hora) {
    var N = n * n, suave = new Float32Array(N), pronto = new Uint8Array(N), fila = new Int32Array(N), ini = 0, fim = 0, k;
    for (k = 0; k < N; k++) if (isFinite(hora[k])) { suave[k] = hora[k]; pronto[k] = 1; fila[fim++] = k; }
    while (ini < fim) {
      var v = fila[ini++], vi = v % n, vj = (v - vi) / n;
      for (var d = 0; d < 8; d++) {
        var a = vi + DIRS[d][0], b = vj + DIRS[d][1];
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        var w = b * n + a;
        if (!pronto[w]) { pronto[w] = 1; suave[w] = suave[v]; fila[fim++] = w; }
      }
    }
    return suave;
  }

  function resultadoVazio(n, passo, x0, z0, dentro) {
    var hora = new Float32Array(n * n).fill(Infinity);
    return { n: n, passo: passo, x0: x0, z0: z0, hora: hora, suave: new Float32Array(n * n), dentro: dentro || new Uint8Array(n * n), fator: new Float32Array(n * n),
      origem: null, comFocos: false, componentes: 0, duracaoModeloH: 0, vazio: true, aviso: '' };
  }

  function horaChegada(cena, opcoes) {
    var o = mescla(opcoes), c = cena && typeof cena === 'object' ? cena : {};
    var passo = ehNum(o.passo) && o.passo > 0 ? o.passo : PADRAO.passo, lim = ehNum(o.limite) && o.limite > 0 ? o.limite : PADRAO.limite;
    var n = Math.max(2, Math.round(2 * lim / passo)), x0 = -lim, z0 = -lim;
    var aneis = aneisDe(c.queimada);
    if (!aneis.length) return resultadoVazio(n, passo, x0, z0, null);
    var dentro = rasteriza(aneis, n, passo, x0, z0);
    var cel = fatoresPorCelula(n, passo, x0, z0, dentro, c.classes, !!o.veredaQueima), N = n * n, k;
    var queimaveis = [];
    for (k = 0; k < N; k++) if (cel.queima[k]) queimaveis.push(k);
    if (!queimaveis.length) return resultadoVazio(n, passo, x0, z0, dentro);

    var est = regraParaEstimar(c.vento, ehNum(o.horaDia) ? o.horaDia : PADRAO.horaDia);
    var cus = custosPorDirecao(est.regra, c.vento, passo);
    var comp = rotulaComponentes(n, cel.queima);
    var g = { n: n, passo: passo, x0: x0, z0: z0, dentro: dentro, queima: cel.queima, queimaveis: queimaveis };
    var rng = criaRng(c.semente), dist = new Float64Array(N).fill(Infinity);

    var porFoco = iniciaisDosFocos(c.focos, g, o), ini, origemC, tipo, deslocamento = 0;
    if (porFoco) { ini = porFoco.ini; origemC = porFoco.primeiro.c; tipo = 'foco'; }
    else {
      origemC = iniciaDoModelo(g, comp, cus, rng);
      ini = [{ c: origemC, t: 0 }]; tipo = 'modelo';
      deslocamento = o.trechoM / cus.vMin / Math.max(cel.fat[origemC], 1e-6);
    }
    dijkstra(n, cel.fat, cus.custo, dist, ini, null, null);

    // pedaços que o fogo ainda não alcançou: entram pela lacuna, um ponto de entrada por pedaço
    var faltam = 0, alcancado = {}, ci;
    for (ci = 0; ci < comp.tam.length; ci++) alcancado[ci] = false;
    for (k = 0; k < N; k++) if (cel.queima[k] && isFinite(dist[k])) alcancado[comp.comp[k]] = true;
    for (ci = 0; ci < comp.tam.length; ci++) if (!alcancado[ci]) faltam++;
    var componentesAlcancadas = comp.tam.length - faltam;
    if (faltam) {
      var fat2 = new Float64Array(N), fixo = new Uint8Array(N), dist2 = new Float64Array(N).fill(Infinity), ini2 = [], entradas = [], achou = 0;
      for (k = 0; k < N; k++) {
        fat2[k] = cel.fat[k] > 0 ? cel.fat[k] : FATOR_LACUNA;
        if (isFinite(dist[k])) { fixo[k] = 1; ini2.push({ c: k, t: dist[k] }); }
      }
      dijkstra(n, fat2, cus.custo, dist2, ini2, fixo, function (v, t) {
        var cc = cel.queima[v] ? comp.comp[v] : -1;
        if (cc >= 0 && !alcancado[cc]) { alcancado[cc] = true; entradas.push({ c: v, t: t }); achou++; }
        return achou >= faltam;
      });
      dijkstra(n, cel.fat, cus.custo, dist, entradas, null, null);
    }

    if (deslocamento) {
      // o trecho de partida nunca pode engolir a cicatriz (vento forte deixa a cauda lentíssima): no máximo os 3% mais cedo
      var ds = [];
      for (k = 0; k < N; k++) if (cel.queima[k] && isFinite(dist[k])) ds.push(dist[k]);
      ds.sort(function (a, b) { return a - b; });
      deslocamento = Math.min(deslocamento, ds.length ? ds[Math.floor(ds.length * FRACAO_TRECHO_MAX)] : 0);
    }
    var tmax = 0;
    for (k = 0; k < N; k++) {
      if (!cel.queima[k]) { dist[k] = Infinity; continue; }
      if (deslocamento) dist[k] = Math.max(0, dist[k] - deslocamento);
      if (dist[k] > tmax) tmax = dist[k];
    }
    var hora = new Float32Array(N).fill(Infinity);
    for (k = 0; k < N; k++) if (cel.queima[k]) hora[k] = tmax > 0 ? dist[k] / tmax : 0;
    return {
      n: n, passo: passo, x0: x0, z0: z0, hora: hora, suave: preenche(n, hora), dentro: dentro, fator: Float32Array.from(cel.fat),
      origem: { tipo: tipo, x: x0 + ((origemC % n) + 0.5) * passo, z: z0 + (Math.floor(origemC / n) + 0.5) * passo },
      comFocos: tipo === 'foco', componentes: comp.tam.length, componentesComOrigem: componentesAlcancadas,
      duracaoModeloH: tmax / 60, vazio: false, aviso: est.aviso
    };
  }

  /* hora em (x, z) por interpolação bilinear da grade preenchida; sempre finita */
  function amostra(res, x, z) {
    if (!res || !res.suave || !res.n || !ehNum(x) || !ehNum(z)) return 0;
    var n = res.n, fx = (x - res.x0) / res.passo - 0.5, fz = (z - res.z0) / res.passo - 0.5;
    fx = Math.max(0, Math.min(n - 1, fx)); fz = Math.max(0, Math.min(n - 1, fz));
    var i0 = Math.min(n - 2, Math.floor(fx)), j0 = Math.min(n - 2, Math.floor(fz)), tx = fx - i0, tz = fz - j0, s = res.suave;
    var a = s[j0 * n + i0], b = s[j0 * n + i0 + 1], c = s[(j0 + 1) * n + i0], d = s[(j0 + 1) * n + i0 + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  return {
    horaChegada: horaChegada,
    amostra: amostra,
    CONST: { FATOR_CLASSE: FATOR_CLASSE, FATOR_LACUNA: FATOR_LACUNA, PADRAO: PADRAO }
  };
}));
