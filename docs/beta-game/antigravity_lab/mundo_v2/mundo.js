/* mundo.js — PROVA TÉCNICA (etapa C): mundo 3D em blocos carregados em volta da câmera.
   Orquestra: dados -> campo (relevo/classes/água) -> blocos de terreno em 4 níveis, flora
   instanciada por parcelas, fogo "Rever", navegação, medidor e qualidade automática.
   Trabalho de geração fatiado em <= 4 ms por quadro (fila por prioridade, com cancelamento). */
import { carregaDados } from './dados.js';
import { criaMascara, canvasCor, canvasTempo } from './mascara.js';
import { criaMateriais } from './materiais.js';
import { criaTerreno } from './terreno.js';
import { criaFlora } from './flora.js';
import { criaFogo } from './fogo.js';
import { criaNavegacao } from './navega.js';
import { criaMedidor } from './medidor.js';
import { criaUI } from './ui.js';
import { TIPOS, TABELA } from './plantas.js';
import { criaTexturasRuido, criaSilhueta } from './ruido.js';
import { criaBancada } from './bancada.js';

var B = window.MundoBlocos, $ = function (id) { return document.getElementById(id); };
var ENT = window.MundoEntrada.lerEntrada(location.search);
var ORCAMENTO_MS = 3, ORCAMENTO_CARGA_MS = 14, ORCAMENTO_BYTES = 65536, INTERVALO_SEL_MS = 200, INTERVALO_SEL_PARADO_MS = 600, PLAY_S = 45, TAM_TERRENO = 250, TAM_FINA = 80, TAM_GROSSA = 160;
var NIVEIS = {
  3: { terr: [380, 900, 1900, 7000], max: [12, 40, 130, 256], fina: [60, 380], grossa: 2300, escala: 0.85 },
  2: { terr: [260, 700, 1600, 7000], max: [8, 28, 100, 256], fina: [45, 300], grossa: 1800, escala: 0.8 },
  1: { terr: [180, 500, 1300, 7000], max: [5, 20, 70, 256], fina: [32, 200], grossa: 1200, escala: 0.75 }
};
var VAGAS = [14, 46, 136, 256];

async function inicia() {
  var mod = await import('../vendor/three-webgl.js'), THREE = mod.THREE, TSL = mod.TSL;
  THREE.ColorManagement.enabled = false;
  var dados = await carregaDados(ENT.id, { sintetico: ENT.sintetico });
  var area = dados.area, L = area.lado_m;

  // ---- campo, máscara e texturas
  var masc = criaMascara(area); dados.avisosExtra = masc.avisos;
  var campo = window.MundoCampo.criaCampo(dados, masc);
  function textura(cv, mip) {
    var t = new THREE.CanvasTexture(cv); t.flipY = false; t.generateMipmaps = !!mip;
    t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; return t;
  }
  var texCor = textura(canvasCor(dados.cor), true), texMask = textura(masc.canvas, true);
  var cvTempo = canvasTempo(area, dados.classes, null), texTempo = textura(cvTempo, false); texTempo.magFilter = 1003; texTempo.minFilter = 1003; // sem filtro: 16 bits em R e B

  // ---- renderer
  var renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: !ENT.webgpu, powerPreference: 'high-performance' });
  var base = Math.min(window.devicePixelRatio || 1, 1.25);
  var toque = (navigator.maxTouchPoints || 0) > 0 && Math.min(window.innerWidth, window.innerHeight) < 1000;
  var nivel = ENT.nivel || (toque ? 2 : 3), escala = NIVEIS[nivel].escala; // celular/tablet começa no médio e só sobe com folga
  function aplicaResolucao() { renderer.setPixelRatio(base * escala); renderer.setSize(window.innerWidth, window.innerHeight); }
  await renderer.init(); aplicaResolucao();
  renderer.info.autoReset = false;
  renderer.domElement.id = 'tela'; document.body.insertBefore(renderer.domElement, document.body.firstChild);
  renderer.domElement.addEventListener('webglcontextlost', function (e) { e.preventDefault(); contextoPerdido(); });
  renderer.domElement.addEventListener('webglcontextrestored', function () { location.reload(); });

  var scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 9000);
  scene.matrixWorldAutoUpdate = false; // objetos estáticos: a matriz do mundo é calculada uma vez; só o céu e a câmera mexem
  var texRuido = criaTexturasRuido(THREE), texCopa = criaSilhueta(THREE, [0.5, 0.5, 0.5, 0.5], false, 1, true);
  var silhuetas = {};
  function silhueta(def) { return silhuetas[def.nome] || (silhuetas[def.nome] = criaSilhueta(THREE, def.forma, def.tronco, B.sorteio.semente(def.nome) & 0xffff, false)); }
  var mats = criaMateriais(THREE, TSL, { texCor: texCor, texMask: texMask, texTempo: texTempo, texRuido: texRuido, texCopa: texCopa, silhueta: silhueta, lado: L, nTempo: area.classes.n }), U = mats.U;
  // céu: desenhado POR ÚLTIMO e só onde sobrou profundidade (o terreno na frente barra os fragmentos antes do sombreador)
  var ceu = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), mats.ceu); ceu.frustumCulled = false; ceu.renderOrder = 100; scene.add(ceu);

  // ---- terreno, flora, fogo
  var gT = B.criaGrade(L, TAM_TERRENO), gF = B.criaGrade(L, TAM_FINA), gG = B.criaGrade(L, TAM_GROSSA);
  var terreno = criaTerreno(THREE, campo, gT, mats.terreno, VAGAS); terreno.malhas.forEach(function (m) { scene.add(m); });
  var OFF_F = gT.total, OFF_G = OFF_F + gF.total, semente = B.sorteio.semente(area.id || ENT.id);
  var flora = criaFlora(THREE, campo, TIPOS, TABELA, mats, gF.total + gG.total, semente); flora.meshes.forEach(function (m) { scene.add(m); });
  var fogo = criaFogo(THREE, { campo: campo, dados: dados, mascara: masc, materiais: mats, aoCalcular: function (fn) { canvasTempo(area, dados.classes, fn, cvTempo); texTempo.needsUpdate = true; } });
  fogo.meshes.forEach(function (m) { scene.add(m); });
  scene.add(fogo.criaContorno());
  scene.traverse(function (o) { if (o !== ceu) o.matrixAutoUpdate = false; });
  scene.updateMatrixWorld(true);

  // ---- seletores (o que querer), gestores (pedir/cancelar/liberar) e fila de trabalho
  var N0 = NIVEIS[nivel];
  var selT = B.criaSeletor(gT, { raios: N0.terr.slice(), max: N0.max.slice(), histerese: 0.12, vies: 0.35 });
  var cfgF = { raios: N0.fina.slice(), max: [Infinity, Infinity], histerese: 0.15, vies: 0.35 };
  var selF = B.criaSeletor(gF, cfgF);
  var cfgG = { raios: [N0.grossa], max: [Infinity], histerese: 0.08, vies: 0, dentro: N0.fina[1] - 20 };
  var selG = B.criaSeletor(gG, cfgG);
  var fila = B.criaFila(OFF_G + gG.total + 8, function () { return performance.now(); });
  var tarefas = [];
  function tarefa(fn) { return { passo: fn }; }
  var gestT, gestF, gestG;
  gestT = B.criaGestor(gT, selT, {
    pedir: function (id, lod, k) { fila.adiciona(id, k * 0.4, tarefas[id]); }, cancelar: function (id) { fila.cancela(id); terreno.cancela(id); }, liberar: function (id) { terreno.libera(id); }
  });
  gestF = B.criaGestor(gF, selF, {
    pedir: function (id, lod, k) { fila.adiciona(OFF_F + id, k + 5, tarefas[OFF_F + id]); }, cancelar: function (id) { fila.cancela(OFF_F + id); }, liberar: function (id) { flora.libera(id); }
  });
  gestG = B.criaGestor(gG, selG, {
    pedir: function (id, lod, k) { fila.adiciona(OFF_G + id, k + 10, tarefas[OFF_G + id]); }, cancelar: function (id) { fila.cancela(OFF_G + id); }, liberar: function (id) { flora.libera(gF.total + id); }
  });
  var id0;
  for (id0 = 0; id0 < gT.total; id0++) tarefas[id0] = tarefa((function (id) { return function () {
    var lod = gestT.pedido[id]; if (lod < 0) return true;
    var r = terreno.passo(id, lod);                 // fatias de 9 linhas; só sobe à GPU a faixa da vaga ao terminar
    if (r === 1) { gestT.pronto(id, lod); return true; }
    if (r < 0) { gestT.pedido[id] = -2; return true; } // sem vaga agora: pede de novo na próxima sincronização
    return false;
  }; })(id0));
  for (id0 = 0; id0 < gF.total; id0++) tarefas[OFF_F + id0] = tarefa((function (id) { return function () {
    var lod = gestF.pedido[id]; if (lod < 0) return true;
    flora.constroi(id, gF.minX(id), gF.minZ(id), TAM_FINA, lod); gestF.pronto(id, lod); return true;
  }; })(id0));
  for (id0 = 0; id0 < gG.total; id0++) tarefas[OFF_G + id0] = tarefa((function (id) { return function () {
    var lod = gestG.pedido[id]; if (lod < 0) return true;
    flora.constroi(gF.total + id, gG.minX(id), gG.minZ(id), TAM_GROSSA, 2); gestG.pronto(id, lod); return true;
  }; })(id0));

  function aplicaNivel(n, esc) {
    nivel = n; escala = esc; var N = NIVEIS[n], i;
    for (i = 0; i < 4; i++) { selT.raios[i] = N.terr[i]; selT.max[i] = N.max[i]; }
    cfgF.raios[0] = N.fina[0]; cfgF.raios[1] = N.fina[1]; cfgG.raios[0] = N.grossa; cfgG.dentro = N.fina[1] - 20;
    aplicaResolucao(); forca = true;
  }

  // ---- navegação
  var nav = criaNavegacao(camera, campo, { tela: renderer.domElement, joy: $('joy'), miolo: $('joyMiolo'), subir: $('bSubir'), descer: $('bDescer'), correr: $('bCorrer') });
  var alvo = centroDaCicatriz(masc.aneis);
  if (ENT.pose) nav.poe(ENT.pose.x, ENT.pose.z, ENT.pose.alt, ENT.pose.yaw, ENT.pose.pitch);
  else nav.poe(0, 2000, 3000, 0, -1.0); // do alto a área inteira (4 km) cabe na tela

  // ---- medidor, UI
  var medindo = false, percursoFim = null;
  var medidor = criaMedidor({ texto: $('mtxt') }, {
    nivel: nivel, escala: escala, auto: ENT.auto && !ENT.nivel && !ENT.bancada, medindo: function () { return medindo; },
    aoMudar: function (n, e) { aplicaNivel(n, e); renderer.render(scene, camera); } // redesenha já: mudar a resolução apaga o quadro (no laboratório isso piscava branco)
  });
  var info = null;
  function gpuInfo() {
    var gli = '', ctx = renderer.backend && renderer.backend.gl;
    try { var ext = ctx && ctx.getExtension('WEBGL_debug_renderer_info'); gli = ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) { gli = ''; }
    return gli;
  }
  function extra() {
    var gli = gpuInfo();
    return 'área ' + area.id + (dados.sintetico ? ' (SINTÉTICA)' : '') + ' · tela ' + window.innerWidth + 'x' + window.innerHeight + ' css, dpr ' + (window.devicePixelRatio || 1) + ' · GPU: ' + (gli || 'n/d') + ' · ' + (navigator.userAgent || '').slice(0, 90) +
      '\nmodo Rever: ' + ui.modo + ' · altura ' + nav.agl.toFixed(0) + ' m';
  }
  var ui = criaUI({
    modo: function (m) { setModo(m); }, fase: function (f) { fogo.defineModo('queimando', f); }, copiavel: function () { return medidor.copiavel(extra()); }
  });
  ui.texto(dados, null); ui.defineFase(0.5);
  if (ENT.voltar) { var av = $('voltar'); av.href = ENT.voltar; av.hidden = false; }

  var modoAtual = 'hoje';
  function materialTerreno() { return modoAtual === 'queimando' ? mats.terrenoFogo : mats.terreno; }
  function setModo(modo) {
    if (modo !== 'hoje' && !fogo.calculado) {
      ui.ocupado('calculando a reconstituição…'); ui.defineModo(modo);
      setTimeout(function () { info = fogo.calcula(); ui.texto(dados, info); ui.ocupado(); aplicaModo(modo); }, 40);
      return;
    }
    aplicaModo(modo);
  }
  function aplicaModo(modo) {
    var queimadoAntes = flora.modoQueimado;
    ui.defineModo(modo); fogo.defineModo(modo, ui.fase()); modoAtual = modo;
    U.queimaTotal.value = modo === 'hoje' ? 1 : 0; // estático: Antes = nada queimado, Hoje = cicatriz inteira
    terreno.malhas.forEach(function (m) { m.material = materialTerreno(); }); // Queimando usa o material com a hora de chegada
    flora.modoQueimado = modo === 'hoje';
    if (flora.modoQueimado !== queimadoAntes) { for (var i = 0; i < gF.total; i++) gestF.reset(i); for (i = 0; i < gG.total; i++) gestG.reset(i); forca = true; }
  }
  if (ENT.rever && ENT.rever !== 'hoje') { ui.defineFase(ENT.fase); setModo(ENT.rever); fogo.defineModo(ENT.rever, ENT.fase); }

  // ---- laço principal
  var forca = true, ultimo = performance.now(), tSel = 0, selX = 1e9, selZ = 1e9, selY = 1e9, selYaw = 9, tPos = 0, tempo = 0, carregado = false, inicioMs = ultimo;
  var P = { sel: 0, fila: 0, up: 0, fogo: 0, render: 0, total: 0, n: 0, bytes: 0, gpu: 0, gpuN: 0 };
  var est = { semRender: false, coleta: null }, fogMeiaAnt = 0, largAnt = 0;
  /* seletores: no máximo a cada 200 ms, e só se andou > 8 m / virou > 0,15 rad / mudou a altura; parado, a cada 600 ms */
  function atualizaSeletores(agora) {
    var p = nav.pose, dx = p.x - selX, dz = p.z - selZ, ag = nav.agl, dt = agora - tSel;
    if (!forca) {
      if (dt < INTERVALO_SEL_MS) return;
      var mexeu = dx * dx + dz * dz > 64 || Math.abs(p.yaw - selYaw) > 0.15 || Math.abs(ag - selY) > 0.2 * Math.max(10, ag);
      if (!mexeu && dt < INTERVALO_SEL_PARADO_MS) return;
    }
    forca = false; tSel = agora; selX = p.x; selZ = p.z; selY = ag; selYaw = p.yaw;
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    selT.atualiza(p.x, p.z, ag, fx, fz); gestT.sincroniza();
    selF.atualiza(p.x, p.z, ag, fx, fz); gestF.sincroniza();
    selG.atualiza(p.x, p.z, ag, fx, fz); gestG.sincroniza();
  }
  /* tempo de GPU (só na bancada): EXT_disjoint_timer_query_webgl2, resultados lidos nos quadros seguintes */
  var gl = ENT.bancada && renderer.backend && renderer.backend.gl, extT = gl && gl.getExtension('EXT_disjoint_timer_query_webgl2'), filaQ = [];
  function recolheGpu() {
    while (filaQ.length && gl.getQueryParameter(filaQ[0], gl.QUERY_RESULT_AVAILABLE)) {
      var q = filaQ.shift(), disj = gl.getParameter(extT.GPU_DISJOINT_EXT);
      if (!disj) { P.gpu += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; P.gpuN++; }
      gl.deleteQuery(q);
    }
  }
  var parar = function () { return terreno.bytesQuadro + flora.bytesQuadro > ORCAMENTO_BYTES; };

  function quadro(agora) {
    requestAnimationFrame(quadro);
    var t0 = performance.now(), dtMs = agora - ultimo, dt = Math.min(0.5, dtMs / 1000); ultimo = agora; tempo += dt;
    if (est.coleta && est.coleta.n < est.coleta.v.length) est.coleta.v[est.coleta.n++] = dtMs;
    var pend = fila.pendentes();
    nav.atualiza(dt, carregado ? pend : 0);
    var p = nav.pose, ag = nav.agl;
    if (ui.tocando) { var f = Math.min(1, ui.fase() + dt / PLAY_S); ui.defineFase(f); fogo.defineModo('queimando', f); if (f >= 1) ui.defineTocando(false); }
    var t1 = performance.now(); atualizaSeletores(agora);
    var t2 = performance.now(); fila.executa(carregado ? ORCAMENTO_MS : ORCAMENTO_CARGA_MS, parar);
    var t3 = performance.now(); terreno.fimDeQuadro(); flora.fimDeQuadro();
    var t4 = performance.now(); fogo.atualiza(dt, p.x, p.z, ag);
    var t5 = performance.now();
    ceu.position.copy(camera.position); ceu.updateMatrix(); ceu.updateMatrixWorld();
    U.tempo.value = tempo;
    var fm = 1500 + Math.max(0, ag) * 2.4; if (Math.abs(fm - fogMeiaAnt) > 4) { U.fogMeia.value = fm; fogMeiaAnt = fm; }
    var lf = 14 + ag * 0.05; if (Math.abs(lf - largAnt) > 0.5) { U.largFrente.value = lf; largAnt = lf; }
    if (!carregado && (pend < 6 || agora - inicioMs > 25000) && agora - inicioMs > 600) { carregado = true; $('carga').classList.add('fim'); if (ENT.medir) iniciaMedicao(); if (bancada) bancada.inicia(); }
    var tJs = performance.now() - t0, tr0 = performance.now();
    if (!est.semRender) {
      renderer.info.reset();
      if (extT) { var q = gl.createQuery(); gl.beginQuery(extT.TIME_ELAPSED_EXT, q); renderer.render(scene, camera); gl.endQuery(extT.TIME_ELAPSED_EXT); filaQ.push(q); recolheGpu(); }
      else renderer.render(scene, camera);
      var ri = renderer.info.render;
      medidor.draws = ri.drawCalls != null ? ri.drawCalls : ri.calls; medidor.tris = ri.triangles;
    }
    var tr = performance.now() - tr0;
    medidor.blocos = terreno.blocosAtivos; medidor.pendentes = pend; medidor.instancias = flora.instancias;
    var bq = terreno.bytesQuadro + flora.bytesQuadro + fogo.bytesQuadro; terreno.bytesQuadro = 0; flora.bytesQuadro = 0; fogo.bytesQuadro = 0;
    var tf = performance.now() - t0;
    P.sel += t2 - t1; P.fila += t3 - t2; P.up += t4 - t3; P.fogo += t5 - t4; P.render += tr; P.total += tf; P.bytes += bq; P.n++;
    medidor.quadro(dtMs, tf, tJs); medidor.atualiza(agora);
    if (agora - tPos > 250) {
      tPos = agora; var cl = ['mata', 'lavrado', 'vereda', 'água', 'sem dado'][campo.classe(p.x, p.z)];
      ui.posicao((ag < 10 ? ag.toFixed(1) : Math.round(ag)) + ' m do chão · altitude ' + Math.round(campo.base + p.y) + ' m · ' + cl + (pend > 0 ? ' · carregando ' + pend : ''));
    }
  }

  // ---- bancada de diagnóstico (?medir=2)
  var bancada = null;
  if (ENT.bancada) {
    medidor.auto = false;
    bancada = criaBancada({
      THREE: THREE, renderer: renderer, scene: scene, camera: camera, nav: nav, mats: mats, ceu: ceu, terreno: terreno, flora: flora, fogo: fogo, medidor: medidor, ui: ui, fila: fila, alvo: alvo, P: P, est: est,
      escala0: escala, setEscala: function (e) { escala = e; aplicaResolucao(); }, materialTerreno: materialTerreno, forcaSeletores: function () { forca = true; },
      setRotulo: function (t) { $('aviso').textContent = t; }, gpu: gpuInfo, rotuloQualidade: function () { return 'N' + nivel + ' ' + Math.round(escala * 100) + '%'; }
    });
  }

  // ---- percurso automático de medição (?medir=1)
  function iniciaMedicao() {
    medindo = true; medidor.zeraFases(); var voltas = [];
    var pl = nav.iniciaPercurso(alvo, ENT.duracao, ENT.voltas);
    pl.aoMudar = function (fase, volta) { medidor.fase = fase; if (fase === 'alto') voltas.push(snapshot()); };
    pl.aoFim = function () {
      medindo = false; voltas.push(snapshot());
      var rel = medidor.relatorio(gpuInfo()), extraTxt = medidor.copiavel(extra());
      window.__resultado = { texto: rel.veredito + '\n' + rel.texto + '\n' + extraTxt, voltas: voltas, relatorio: rel };
      ui.mostra(rel.texto, rel.veredito, extraTxt, rel.ok);
    };
    percursoFim = pl;
  }
  function snapshot() {
    var m = performance.memory, i = renderer.info.memory || {};
    return { heapMB: m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null, geometrias: i.geometries, texturas: i.textures, instancias: flora.instancias, blocos: terreno.blocosAtivos, fila: fila.pendentes() };
  }

  function contextoPerdido() {
    $('carga').textContent = 'o contexto gráfico foi perdido; tentando restaurar…'; $('carga').classList.remove('fim');
    var q = new URLSearchParams(location.search), p = nav.pose;
    q.set('x', p.x.toFixed(0)); q.set('z', p.z.toFixed(0)); q.set('alt', Math.max(2, nav.agl).toFixed(0)); q.set('yaw', p.yaw.toFixed(2)); q.set('pitch', p.pitch.toFixed(2));
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  }
  window.addEventListener('resize', function () { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); aplicaResolucao(); });

  window.__mundo = {
    nav: nav, campo: campo, fila: fila, terreno: terreno, flora: flora, fogo: fogo, medidor: medidor, renderer: renderer, THREE: THREE, scene: scene,
    snapshot: snapshot, stats: function () { return { draws: medidor.draws, tris: medidor.tris, blocos: terreno.blocosAtivos, instancias: flora.instancias, pend: fila.pendentes(), nivel: nivel, escala: escala, fps: medidor.fps, cpu: medidor.cpuMs, semVaga: terreno.semVaga, cheio: flora.cheio, parcelas: flora.parcelas }; },
    setNivel: aplicaNivel, setModo: setModo, perde: function () { var e = renderer.backend.gl.getExtension('WEBGL_lose_context'); e.loseContext(); },
    iniciaMedicao: iniciaMedicao, P: P, bancada: function () { return bancada; }, aviso: dados.aviso, carregado: function () { return carregado; }, ENT: ENT, modoFase: function () { return fogo.fase; }
  };
  requestAnimationFrame(quadro);
}

function centroDaCicatriz(aneis) {
  var melhor = null, area = 0;
  aneis.forEach(function (a) {
    var s = 0, cx = 0, cz = 0; a.forEach(function (p) { cx += p[0]; cz += p[1]; });
    var xs = a.map(function (p) { return p[0]; }), zs = a.map(function (p) { return p[1]; });
    s = (Math.max.apply(null, xs) - Math.min.apply(null, xs)) * (Math.max.apply(null, zs) - Math.min.apply(null, zs));
    if (s > area) { area = s; melhor = { cx: cx / a.length, cz: cz / a.length }; }
  });
  return melhor || { cx: 0, cz: 0 };
}

inicia().catch(function (e) {
  var c = document.getElementById('carga'); c.classList.remove('fim');
  c.textContent = 'Erro ao iniciar o mundo: ' + (e && e.message || e); console.error(e);
});
