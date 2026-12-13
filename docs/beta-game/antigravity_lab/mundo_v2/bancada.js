/* bancada.js — ?medir=2: bancada de DIAGNÓSTICO (só o tablet mede de verdade).
   Roda sozinha ~90 s com a câmera parada em 2 pontos (ALTO e CHÃO), qualidade automática desligada.
   A cada ~3 s troca UMA coisa (descarta 0,8 s) e mede: fps, p50/p95/p99 do tempo de quadro,
   ms de JavaScript por etapa (seletores / fila / uploads / fogo / render), KB enviados por quadro
   e tempo de GPU (EXT_disjoint_timer_query_webgl2, quando existir).
   No fim mostra: aparelho limitado?, bateria, as 3 maiores causas com o ganho de cada, e a tabela. */

var DESCARTE_S = 0.8, MEDE_S = 2.2, MAX_Q = 2400;

function pct(v, n, p, tmp) { tmp.set(v.subarray(0, n)); var s = tmp.subarray(0, n); s.sort(); return s[Math.min(n - 1, Math.floor(n * p))]; }

export function criaBancada(c) {
  var cfgs = [
    { n: 'base' },
    { n: 'sem céu', ap: function () { c.ceu.visible = false; }, rs: function () { c.ceu.visible = true; } },
    { n: 'sem terreno', ap: function () { c.terreno.malhas.forEach(function (m) { m.visible = false; }); }, rs: function () { c.terreno.malhas.forEach(function (m) { m.visible = true; }); } },
    { n: 'terreno liso', ap: function () { c.terreno.malhas.forEach(function (m) { m.material = c.mats.terrenoLiso; }); }, rs: function () { c.terreno.malhas.forEach(function (m) { m.material = c.materialTerreno(); }); } },
    { n: 'sem plantas', ap: function () { c.flora.meshes.forEach(function (m) { m.visible = false; }); }, rs: function () { c.flora.meshes.forEach(function (m) { m.visible = true; }); } },
    { n: 'sem capim', ap: function () { c.flora.porTipo[3].mesh.visible = false; }, rs: function () { c.flora.porTipo[3].mesh.visible = true; } },
    { n: 'sem fogo/linha', ap: function () { c.fogo.meshes.forEach(function (m) { m.visible = false; }); c.fogo.contorno.visible = false; }, rs: function () { c.fogo.meshes.forEach(function (m) { m.visible = true; }); c.fogo.contorno.visible = true; } },
    { n: 'res 100%', ap: function () { c.setEscala(1.0); }, rs: function () { c.setEscala(c.escala0); } },
    { n: 'res 75%', ap: function () { c.setEscala(0.75); }, rs: function () { c.setEscala(c.escala0); } },
    { n: 'res 50%', ap: function () { c.setEscala(0.5); }, rs: function () { c.setEscala(c.escala0); } },
    { n: 'sem HUD/DOM', ap: function () { document.body.classList.add('semdom'); }, rs: function () { document.body.classList.remove('semdom'); } },
    { n: 'cena vazia', ap: function () { c.scene.visible = false; }, rs: function () { c.scene.visible = true; } },
    { n: 'só rAF (sem render)', ap: function () { c.est.semRender = true; }, rs: function () { c.est.semRender = false; } },
    { n: 'andando (uploads)', ap: function () { c.nav.empurra = 1; }, rs: function () { c.nav.empurra = 0; } },
    { n: 'base (de novo)' }
  ];
  var pontos = [{ n: 'ALTO', pose: function () { c.nav.poe(0, 2000, 3000, 0, -1.0); } }, { n: 'CHÃO', pose: function () { c.nav.poe(c.alvo.cx, c.alvo.cz, 1.7, 0.6, -0.02); } }];
  var tmp = new Float32Array(MAX_Q), dtv = new Float32Array(MAX_Q), res = [], bat = null, ini = performance.now();
  if (navigator.getBattery) navigator.getBattery().then(function (b) { bat = { nivel: Math.round(b.level * 100), carregando: b.charging }; }, function () {});
  var B = { fim: false, res: res, texto: '' };
  c.medidor.auto = false;

  function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function coleta(seg) { // coleta tempos de quadro por `seg` s
    return new Promise(function (resolve) {
      var P = c.P; P.sel = P.fila = P.up = P.fogo = P.render = P.total = P.bytes = P.gpu = 0; P.n = 0; P.gpuN = 0;
      c.est.coleta = { v: dtv, n: 0 };
      setTimeout(function () { var n = c.est.coleta.n; c.est.coleta = null; resolve(n); }, seg * 1000);
    });
  }
  async function carregaPonto() {
    var t = performance.now();
    while (performance.now() - t < 20000) { await espera(400); if (c.fila.pendentes() < 3) break; }
    await espera(1200);
  }

  async function roda() {
    c.ui.ocupado('bancada: não mexa na tela (~100 s)');
    for (var pi = 0; pi < pontos.length; pi++) {
      pontos[pi].pose(); c.forcaSeletores(); await carregaPonto();
      for (var ci = 0; ci < cfgs.length; ci++) {
        var cf = cfgs[ci]; if (cf.ap) cf.ap();
        c.setRotulo(pontos[pi].n + ' · ' + cf.n);
        await espera(DESCARTE_S * 1000);
        var n = await coleta(MEDE_S); if (cf.rs) cf.rs();
        var P = c.P, s = 0, i; for (i = 0; i < n; i++) s += dtv[i];
        var q = Math.max(1, P.n);
        res.push({ ponto: pontos[pi].n, cfg: cf.n, n: n, fps: n ? 1000 * n / s : 0, p50: n ? pct(dtv, n, 0.5, tmp) : 0, p95: n ? pct(dtv, n, 0.95, tmp) : 0, p99: n ? pct(dtv, n, 0.99, tmp) : 0,
          sel: P.sel / q, fila: P.fila / q, up: P.up / q, fogo: P.fogo / q, render: P.render / q, total: P.total / q, kb: P.bytes / q / 1024, gpu: P.gpuN ? P.gpu / P.gpuN : -1, tris: c.medidor.tris, draws: c.medidor.draws });
      }
    }
    B.texto = relatorio(); B.fim = true; window.__bancada = B;
    c.ui.ocupado(); c.setRotulo('');
    c.ui.mostra(B.cabecalho + '\n' + B.causas, B.veredito, B.tabela, !B.limitado);
  }

  function rowOf(p, nome) { return res.filter(function (r) { return r.ponto === p && r.cfg === nome; })[0]; }
  function relatorio() {
    var vazio = res.filter(function (r) { return r.cfg.indexOf('rAF') >= 0; }), fpsRaf = vazio.length ? Math.min.apply(null, vazio.map(function (r) { return r.fps; })) : 0;
    var baixaBat = bat && !bat.carregando && bat.nivel <= 20;
    B.limitado = fpsRaf < 55 || baixaBat;
    B.veredito = B.limitado ? 'APARELHO LIMITADO' + (fpsRaf < 55 ? ' (rAF vazio = ' + fpsRaf.toFixed(0) + ' fps)' : '') + (baixaBat ? ' · bateria ' + bat.nivel + '%: o clock cai' : '') : 'Aparelho sem limite aparente (rAF vazio ' + fpsRaf.toFixed(0) + ' fps)';
    B.cabecalho = 'BANCADA ?medir=2 · ' + c.rotuloQualidade() + ' · ' + Math.round((performance.now() - ini) / 1000) + ' s' + '\nGPU: ' + c.gpu() + '\nbateria: ' + (bat ? bat.nivel + '% ' + (bat.carregando ? '(carregando)' : '(na bateria)') : 'n/d') + ' · tela ' + innerWidth + 'x' + innerHeight + ' dpr ' + (devicePixelRatio || 1) + (res.some(function (r) { return r.gpu >= 0; }) ? '' : ' · sem timer de GPU');
    var causas = [], cat = /^(sem céu|sem terreno|terreno liso|sem plantas|sem capim|sem fogo|res 75|res 50|sem HUD)/;
    pontos.forEach(function (p) {
      var b1 = rowOf(p.n, 'base'), b2 = rowOf(p.n, 'base (de novo)'), bf = (b1.fps + b2.fps) / 2;
      res.filter(function (r) { return r.ponto === p.n && cat.test(r.cfg); }).forEach(function (r) { causas.push({ t: p.n + ': ' + r.cfg, g: r.fps - bf, pc: bf ? (r.fps - bf) / bf * 100 : 0 }); });
      B[p.n] = { base: bf, deriva: Math.abs(b1.fps - b2.fps) };
    });
    causas.sort(function (a, b) { return b.g - a.g; });
    B.causas = 'TOP 3 CAUSAS (ganho de fps ao retirar):\n' + causas.slice(0, 3).map(function (x, i) { return (i + 1) + '. ' + x.t + '  +' + x.g.toFixed(1) + ' fps (+' + x.pc.toFixed(0) + '%)'; }).join('\n') +
      '\nbase: ALTO ' + B.ALTO.base.toFixed(0) + ' fps, CHÃO ' + B.CHÃO.base.toFixed(0) + ' fps (deriva entre as 2 bases: ' + B.ALTO.deriva.toFixed(1) + '/' + B.CHÃO.deriva.toFixed(1) + ' fps: se grande, o clock está oscilando)';
    B.causasLista = causas;
    B.tabela = 'ponto cfg | fps p50/p95/p99 ms | JS sel/fila/up/fogo/rend | KB/q | GPU ms\n' + res.map(function (r) {
      return (r.ponto + ' ' + r.cfg).padEnd(26) + '| ' + r.fps.toFixed(0).padStart(3) + ' ' + r.p50.toFixed(0) + '/' + r.p95.toFixed(0) + '/' + r.p99.toFixed(0) + ' | ' + r.sel.toFixed(1) + '/' + r.fila.toFixed(1) + '/' + r.up.toFixed(1) + '/' + r.fogo.toFixed(1) + '/' + r.render.toFixed(1) + ' | ' + r.kb.toFixed(0) + ' | ' + (r.gpu >= 0 ? r.gpu.toFixed(1) : '-');
    }).join('\n');
    return B.veredito + '\n' + B.cabecalho + '\n' + B.causas + '\n' + B.tabela;
  }
  B.inicia = roda;
  return B;
}
