/* jogo/motor_jogo.js — Orquestrador principal do jogo FPS 3D "Guardião de Roraima".
   Reutiliza integralmente o mapa real de Roraima e o motor WebGL2 (terreno, estratos
   florestais, sub-bosque escaneado, copa 3D, capim do lavrado, buritis/touceiras,
   nuvens 3D, chuva, god-rays, ar vivo, aves GBIF e pupila dinâmica) e acopla todos
   os sistemas de jogo (Clima Dinâmico, Jogador FPS, Corpo/Armas 3D, Combate/IA,
   Fauna 10 Espécies, Áudio 3D, Missões/Coop, Mapa 3D, Salvamento e UI em PT-BR). */

import { carregaDados } from '../gl/dados.js';
import { loadRoraimaFpsDataset } from '../../ibgl/roraima_state.js';
import { criaMascara, canvasCor, irregularizaCicatriz } from '../mascara.js';
import { calculaUmidade, tracadoIgarape } from '../hidro.js';
import { calculaLeito, leGrade } from '../leito.js';
import { resumoAna, efeitoNoIgarape } from '../nivel_ana.js';
import { criaTerreno } from '../gl/terreno.js';
import { criaFlora } from '../gl/flora.js';
import { criaFogo } from '../gl/fogo.js';
import { TIPOS, TABELA } from '../plantas.js';
import { abreGL, UNIDADES } from '../gl/nucleo.js';
import { defineModoMobilePBR } from './skins_pbr.js';
import { texCanvas, texRuido, criaTexTempo, carregaFlipbooksFx, criaTexDossel } from '../gl/texturas.js';
import { criaCena } from '../gl/cena.js';
import { criaPerto } from '../gl/perto.js';
import { carregaAtlasBiomas } from '../gl/atlas_biomas.js';
import { criaNuvens } from '../gl/nuvens_cena.js';
import { criaChuva } from '../gl/chuva.js';
import { criaCopa3d } from '../gl/copa3d.js';
import { criaTouceiras } from '../gl/touceiras.js';
import { criaSubBosque } from '../gl/sub_bosque.js';
import { criaArvores } from '../gl/arvore.js';
import { criaEsqueletos } from '../gl/regiao.js';
import { criaInfra3d } from '../gl/infra3d.js';
import { criaFeixesSol } from '../gl/feixes_sol.js';
import { criaArVivo } from '../gl/ar_vivo.js';
import { criaCopasAlto } from '../gl/copas_alto.js';
import { criaArvoresScan } from '../gl/arvores_scan.js';
import { criaCapimCampo } from '../gl/capim_campo.js';
import { criaPupila } from '../gl/pupila.js';
import { criaFauna } from '../gl/fauna.js';
import { criaAncoras } from '../gl/ancoras.js';
import { criaPos } from '../gl/pos.js';

import { criaClimaDinamico, ESTADOS_CLIMA } from './clima_dinamico.js';
import { criaJogadorFPS, criaRoteadorMultiTouch, RAIO_SETOR_2KM2 } from './jogador_fps.js';
import { criaCorpoArmas3D } from './corpo_armas_3d.js';
import { criaCombateIA } from './combate_ia.js';
import { criaFaunaEcossistema } from './fauna_ecossistema.js';
import { criaAudioJogo } from './audio_jogo.js';
import { criaMissoesModos, MODOS_JOGO } from './missoes_modos.js';
import { criaMapa3D } from './mapa_3d.js';
import { criaSalvamento } from './salvamento.js';
import { criaUIJogo } from './ui_jogo.js';

var B = window.MundoBlocos;
var $ = function (id) { return document.getElementById(id); };

var ORCAMENTO_MS = 3, ORCAMENTO_CARGA_MS = 14, ORCAMENTO_BYTES = 65536;
var TAM_TERRENO = 250, TAM_FINA = 80, TAM_GROSSA = 160;
var NIVEIS = {
  3: { terr: [380, 900, 1900, 7000], max: [12, 40, 130, 256], fina: [60, 380], grossa: 2300, escala: 1.0 },
  2: { terr: [260, 700, 1600, 7000], max: [8, 28, 100, 256], fina: [45, 300], grossa: 1800, escala: 0.85 },
  1: { terr: [180, 500, 1300, 7000], max: [5, 20, 70, 256], fina: [32, 200], grossa: 1200, escala: 0.72 }
};
var VAGAS = [14, 46, 136, 256];

function cedeTela() {
  return new Promise(function (r) { setTimeout(r, 0); });
}

function setProgressoCarga(pct, etapaTxt) {
  if ($('cargaBarra')) $('cargaBarra').style.width = Math.min(100, pct) + '%';
  if ($('cargaProgresso')) $('cargaProgresso').textContent = Math.round(pct) + '%';
  if ($('cargaEtapa') && etapaTxt) $('cargaEtapa').textContent = etapaTxt;
  if (etapaTxt && window.__jogoCarga && window.__jogoCarga.setEtapa) window.__jogoCarga.setEtapa(etapaTxt);
}

async function iniciaJogo() {
  var qParams = new URLSearchParams(location.search);
  var regiaoId = qParams.get('id') || '1013596';
  var planoIBGL = null;
  try {
    var rawPlanoInit = localStorage.getItem('guardiao_rr_plano_ibgl');
    if (rawPlanoInit) planoIBGL = JSON.parse(rawPlanoInit);
  } catch (e) { planoIBGL = null; }

  var latParam = parseFloat(qParams.get('lat'));
  var lonParam = parseFloat(qParams.get('lon'));
  var nomeParam = qParams.get('nome') || '';
  var modoInvestigacaoRR = (Number.isFinite(latParam) && Number.isFinite(lonParam)) ||
    (qParams.get('plano') === 'ibgl' && planoIBGL && Number.isFinite(planoIBGL.lat) && Number.isFinite(planoIBGL.lon));
  var targetLat = Number.isFinite(latParam) ? latParam : (planoIBGL && Number.isFinite(planoIBGL.lat) ? planoIBGL.lat : null);
  var targetLon = Number.isFinite(lonParam) ? lonParam : (planoIBGL && Number.isFinite(planoIBGL.lon) ? planoIBGL.lon : null);
  var targetName = nomeParam || (planoIBGL && (planoIBGL.nome || planoIBGL.municipio)) || '';

  if ($('selRegiaoInicio') && !modoInvestigacaoRR) $('selRegiaoInicio').value = regiaoId;

  var ehTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var telaPequena = Math.min(window.innerWidth || 999, window.innerHeight || 999) < 820;
  var modoUltraLeve = qParams.get('leve') === '1';
  var modoLeve = modoUltraLeve || ((ehTouch || telaPequena) && qParams.get('pc') !== '1');

  setProgressoCarga(
    8,
    modoInvestigacaoRR
      ? ('Carregando relevo real, cicatrizes e passivos de ' + (targetName || 'Roraima') + '…')
      : ('Carregando dados topográficos reais de Roraima (' + regiaoId + ')…')
  );
  await cedeTela();
  var dados = modoInvestigacaoRR
    ? await loadRoraimaFpsDataset({ lat: targetLat, lon: targetLon, name: targetName })
    : await carregaDados(regiaoId, { sintetico: qParams.get('sintetico') === '1' });
  var area = dados.area, L = area.lado_m;
  if (modoInvestigacaoRR) {
    regiaoId = area.id;
    if ($('selRegiaoInicio')) {
      var optRR = document.createElement('option');
      optRR.value = regiaoId;
      optRR.textContent = '🔍 IBGL · ' + (dados.placeTitle || dados.municipality || 'Roraima') + ' (' + targetLat.toFixed(4) + ', ' + targetLon.toFixed(4) + ')';
      $('selRegiaoInicio').prepend(optRR);
      $('selRegiaoInicio').value = regiaoId;
    }
    if ($('selModoInicio')) $('selModoInicio').value = 'investigacao';
    if ($('fichaSetor') && dados.passives && dados.passives.summary) {
      var sm = dados.passives.summary;
      $('fichaSetor').textContent = 'Ponto IBGL: ' + (dados.placeTitle || dados.municipality) + ' · Queimada ' + sm.totalQueimadaHa + ' ha · DETER ' + sm.deterCount + ' · Focos ' + sm.hotspotCount + ' (' + sm.threatLevel + ')';
    }
  }

  setProgressoCarga(22, 'Processando hidrografia, igarapés e solo amazônico…');
  await cedeTela();
  var ev = area.evento || {}, hojeISO = new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
  var anaFogo = resumoAna(dados.ana, ev.d0 || hojeISO);
  var efAgua = anaFogo ? anaFogo.efeito : null;
  var masc = criaMascara(area, efAgua);
  irregularizaCicatriz(masc, parseInt(area.id, 10) || 7);

  var campo = window.MundoCampo.criaCampo(dados, masc);
  var tracados = (area.rios || []).map(function (r, ir) { return r.fonte === 'drenagem' ? tracadoIgarape(r.pts, r.largura_m, ir + 1) : r.pts; });
  var leito = calculaLeito(area.rios || [], tracados, campo.chao, L);
  campo.defineLeito(function (x, z, out) { return leGrade(leito.grade, x, z, out); });
  await cedeTela();
  var hid = calculaUmidade(masc.rgba, masc.n, L, campo.chao, campo.classe);
  masc.canvas.getContext('2d').putImageData(new ImageData(masc.rgba, masc.n, masc.n), 0, 0);
  dados.hidro = hid;

  setProgressoCarga(38, 'Inicializando motor WebGL2 e compilando shaders AAA…');
  await cedeTela();
  var canvas = document.createElement('canvas');
  canvas.id = 'tela';
  document.body.insertBefore(canvas, document.body.firstChild);
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    if ($('telaCarga')) $('telaCarga').classList.remove('oculto');
    if (window.__jogoCarga && window.__jogoCarga.mostraErro) {
      window.__jogoCarga.mostraErro('A GPU do celular reiniciou o contexto WebGL2. Toque em "Modo Ultra-Leve" para abrir usando menos memória.');
    }
  });
  canvas.addEventListener('webglcontextrestored', function () {
    location.reload();
  });
  var gl = abreGL(canvas);
  if (!gl) throw new Error('WebGL2 indisponível neste navegador.');
  defineModoMobilePBR(modoLeve);

  var maxCombTex = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) || 16;
  var maxFragTex = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) || 16;
  if (maxCombTex > UNIDADES.uCamadas) {
    var texCamVazia = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNIDADES.uCamadas);
    gl.bindTexture(gl.TEXTURE_2D, texCamVazia);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, 1, 1, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
  }

  var nivel = modoLeve ? 1 : 3;
  if (modoLeve && $('cfgQualidade')) $('cfgQualidade').value = '1';
  if (modoLeve && $('cfgEscala')) $('cfgEscala').value = modoUltraLeve ? '0.65' : '0.75';
  var escala = modoUltraLeve ? 0.65 : NIVEIS[nivel].escala;
  var baseDpr = Math.min(window.devicePixelRatio || 1, modoUltraLeve ? 0.8 : (modoLeve ? 0.95 : 1.25));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('../../sw.js').catch(function () {});
  }
  var eventoInstallPWA = null;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    eventoInstallPWA = ev;
    if ($('statusPWA')) $('statusPWA').textContent = 'Pronto para instalar com 1 toque neste Android!';
  });
  window.addEventListener('touchstart', function () {
    if (audioJogo && audioJogo.garante) audioJogo.garante();
  }, { once: true, passive: true });

  texCanvas(gl, 0, canvasCor(dados.cor), {});
  texCanvas(gl, 1, masc.canvas, {});
  texRuido(gl);
  var tempoTex = criaTexTempo(gl, area.classes.n, L);

  var U = {
    fogCor: [0.70, 0.79, 0.86], fogMeia: 1800, fase: 0, banda: 0.02, largFrente: 14, larguraLinha: 1.6,
    vento: 0.6, brilho: 1, exposicao: 1, lente: 0, ventoAng: 0.7, chuvaMmH: 0, raioFlash: 0,
    sol: [0.42, 0.78, 0.46], zenite: [0.26, 0.5, 0.84]
  };

  var R = null;
  function aplicaResolucao() {
    var pr = baseDpr * escala;
    var w = Math.max(2, Math.round(window.innerWidth * pr));
    var h = Math.max(2, Math.round(window.innerHeight * pr));
    canvas.width = w; canvas.height = h;
    if (R) R.redimensiona(w, h);
  }
  window.addEventListener('resize', aplicaResolucao);

  var gT = B.criaGrade(L, TAM_TERRENO), gF = B.criaGrade(L, TAM_FINA), gG = B.criaGrade(L, TAM_GROSSA);
  var terreno = criaTerreno(gl, campo, gT, VAGAS, { chao: true });
  var OFF_F = gT.total, OFF_G = OFF_F + gF.total, semente = B.sorteio.semente(area.id || regiaoId);
  var fogo = criaFogo(gl, { campo: campo, dados: dados, mascara: masc, U: U, aoCalcular: function (fn) { tempoTex.atualiza(fn); } });

  setProgressoCarga(54, 'Carregando atlas de biomas, copas e vegetação…');
  await cedeTela();
  var atlas = await carregaAtlasBiomas(gl);
  var fx = await carregaFlipbooksFx(gl);
  var flora = criaFlora(gl, campo, TIPOS, TABELA, gF.total + gG.total, semente, {
    atlas: atlas, temDossel: !!dados.dossel,
    estado: function (x, z) { return campo.queimada(x, z) > 0.5 ? 1 + fogo.hora(x, z) : 0; }
  });
  fogo.criaContorno();
  R = criaCena(gl, { U: U, terreno: terreno, flora: flora, fogo: fogo, lado: L, atlas: atlas, fx: fx });
  criaPos(gl, R, U, {});
  aplicaResolucao();
  R.defQT(0); // território vivo por padrão
  R.defNivel(efAgua || efeitoNoIgarape(null));

  var controleFogo = { modo: 'antes', fase: 0.35, tocando: false };
  function garanteFogoCalculado() {
    if (!fogo.calculado) {
      try { fogo.calcula(); } catch (eF) { console.warn('fogo.calcula:', eF); }
    }
  }
  function defineEstadoFogo(modo, fase) {
    controleFogo.modo = modo || 'antes';
    if (controleFogo.modo === 'queimando') garanteFogoCalculado();
    if (isFinite(fase)) controleFogo.fase = Math.max(0, Math.min(1, fase));
    if (controleFogo.modo !== 'queimando') controleFogo.tocando = false;
    fogo.defineModo(controleFogo.modo, controleFogo.fase);
    R.defQT(controleFogo.modo === 'hoje' ? 1 : 0);
    R.modoQueimando = controleFogo.modo === 'queimando';
    if ($('btnFogoAntes')) $('btnFogoAntes').classList.toggle('ativo', controleFogo.modo === 'antes');
    if ($('btnFogoQueimando')) $('btnFogoQueimando').classList.toggle('ativo', controleFogo.modo === 'queimando');
    if ($('btnFogoHoje')) $('btnFogoHoje').classList.toggle('ativo', controleFogo.modo === 'hoje');
    if ($('rngFaseFogo')) $('rngFaseFogo').value = String(Math.round(controleFogo.fase * 1000));
    if ($('txtFaseFogo')) $('txtFaseFogo').textContent = Math.round(controleFogo.fase * 100) + '%';
    if ($('btnFogoPlay')) $('btnFogoPlay').textContent = controleFogo.tocando ? '⏸' : '▶';
    forcaSel = true;
  }
  var modoInicialFogo = 'antes', faseInicialFogo = 0.35;
  if (modoInvestigacaoRR && dados.passives && dados.passives.summary) {
    if (dados.passives.summary.hotspotCount > 0 && area.queimada && area.queimada.length > 0) {
      modoInicialFogo = 'queimando';
      faseInicialFogo = 0.45;
    } else if (area.queimada && area.queimada.length > 0) {
      modoInicialFogo = 'hoje';
      faseInicialFogo = 1.0;
    }
  }
  defineEstadoFogo(modoInicialFogo, faseInicialFogo);

  var ancoras = criaAncoras(B, campo, TABELA, semente);
  criaTexDossel(gl, campo, L, ancoras);

  var subBosque = null, copa3d = null;
  var perto = criaPerto(gl, {
    R: R, campo: campo, semente: semente, ancoras: ancoras, temDossel: !!dados.dossel,
    esqueleto: criaEsqueletos(area.lat),
    aoEsqueletos: function (v, l) { if (arvores) arvores.porVaga(v, l); },
    semSub: function () { return subBosque && subBosque.estado.plantas > 0; },
    raioCopa3d: function () { return copa3d ? copa3d.raio() : 0; }
  });
  R.extras.push(perto);

  subBosque = null;
  if (!modoUltraLeve) {
    try { subBosque = criaSubBosque(gl, { campo: campo, nivel: nivel }); R.extras.push(subBosque); } catch (eEx) { console.warn('subBosque:', eEx); }
  }

  var touceiras = null;
  try { touceiras = criaTouceiras(gl, { campo: campo, ancoras: ancoras, raio: function () { return copa3d ? copa3d.raio() : 0; } }); R.extras.push(touceiras); } catch (eEx) { console.warn('touceiras:', eEx); }

  var arvores = null;
  try { arvores = criaArvores(gl, { campo: campo, raio: function () { return copa3d ? Math.min(48, copa3d.raio()) : 48; } }); R.extras.push(arvores); } catch (eEx) { console.warn('arvores:', eEx); }

  var arvoresScan = null;
  if (!modoUltraLeve) {
    try { arvoresScan = criaArvoresScan(gl, { flora: flora, nivel: nivel }); if (arvoresScan) R.extras.push(arvoresScan); } catch (eEx) { console.warn('arvoresScan:', eEx); }
  }

  var capimCampo = null;
  try {
    capimCampo = criaCapimCampo(gl, { campo: campo, nivel: nivel, lado: L });
    if (capimCampo) {
      R.extrasPrimeiro.push(capimCampo);
      R.extras.push({ atualiza: capimCampo.atualiza, desenha: function () {} });
      flora.porTipo[3].visivel = false;
    }
  } catch (eEx) { console.warn('capimCampo:', eEx); }

  function tufosDeFora(px, pz, raio, out, n, max) {
    var k = touceiras ? touceiras.tufos(px, pz, raio, out, n, max) : n;
    return arvores ? arvores.tufos(px, pz, raio, out, k, max) : k;
  }
  try { copa3d = criaCopa3d(gl, { perto: perto, nivel: nivel, extras: tufosDeFora }); if (copa3d) R.extras.push(copa3d); } catch (eEx) { console.warn('copa3d:', eEx); }

  var copasAlto = null;
  if (!modoLeve) {
    try { copasAlto = criaCopasAlto(gl, { campo: campo, R: R, U: U, B: B, tabela: TABELA, ancoras: ancoras, semente: semente, nivel: function () { return nivel; } }); if (copasAlto) R.extras.push(copasAlto); } catch (eEx) { console.warn('copasAlto:', eEx); }
  }

  var nuvens = null;
  if (!modoUltraLeve) {
    try { nuvens = criaNuvens(gl, U, { campo: campo, lado: L, nivel: nivel }); if (nuvens) { R.extras.push(nuvens); R.extrasTransp.push(nuvens); U.nuvens2D = 0.45; } } catch (eEx) { console.warn('nuvens:', eEx); }
  } else {
    U.nuvens2D = 1.0;
  }

  var infra3d = null;
  if (!modoInvestigacaoRR) {
    try { infra3d = criaInfra3d(gl, { alturaFn: function (x, z) { return campo.chao(x, z); }, baseUrl: '../infra/saida/' + encodeURIComponent(area.id || regiaoId) + '/', lado: L, curvatura: false, visivel: true }); R.extras.push(infra3d); } catch (eEx) { console.warn('infra3d:', eEx); }
  }

  try { R.extrasTransp.push(criaChuva(gl, U)); } catch (eEx) { console.warn('chuva:', eEx); }
  var feixesSol = null;
  if (!modoLeve) {
    try { feixesSol = criaFeixesSol(gl, { campo: campo, U: U }); R.extrasTransp.push(feixesSol); } catch (eEx) { console.warn('feixesSol:', eEx); }
  }
  var arVivo = null;
  try { arVivo = criaArVivo(gl, { campo: campo, fogo: fogo, U: U }); R.extrasTransp.push(arVivo); } catch (eEx) { console.warn('arVivo:', eEx); }

  var faunaAerea = null;
  if (!modoUltraLeve) {
    try { faunaAerea = criaFauna(gl, { campo: campo, fogo: fogo, lado: L, id: area.id }); if (faunaAerea) R.extras.push(faunaAerea); } catch (eEx) { console.warn('faunaAerea:', eEx); }
  }

  setProgressoCarga(76, 'Inicializando clima, jogador FPS, armas 3D, IA, fauna e áudio…');
  await cedeTela();

  // ---- Módulos do Jogo
  var clima = criaClimaDinamico({ lat: area.lat, lon: area.lon, modoInicial: 'dinamico', horaInicial: 9.5 });
  var jogador = criaJogadorFPS({ campo: campo, perto: perto, touceiras: touceiras, arvores: arvores, raioSetor: RAIO_SETOR_2KM2 });
  var corpoArmas = criaCorpoArmas3D(gl, { mobile: modoLeve, ultraLeve: modoUltraLeve });
  var combateIA = criaCombateIA(gl, { campo: campo, mobile: modoLeve, ultraLeve: modoUltraLeve });
  var faunaEco = criaFaunaEcossistema(gl, { campo: campo });
  var audioJogo = criaAudioJogo();
  var missoes = criaMissoesModos(gl, { campo: campo });
  var mapa3d = criaMapa3D({ campo: campo });
  var salvamento = criaSalvamento();
  var ui = criaUIJogo();
  var pupila = criaPupila(campo);

  // Registra renderizadores 3D no pipeline do motor
  R.extras.push(combateIA);
  R.extras.push(faunaEco);
  R.extras.push(missoes);
  R.extrasTransp.push(corpoArmas);

  // Seletores e fila de geração em blocos
  var N0 = NIVEIS[nivel];
  var selT = B.criaSeletor(gT, { raios: N0.terr.slice(), max: N0.max.slice(), histerese: 0.12, vies: 0.35 });
  var cfgF = { raios: N0.fina.slice(), max: [Infinity, Infinity], histerese: 0.15, vies: 0.35 };
  var selF = B.criaSeletor(gF, cfgF);
  var cfgG = { raios: [N0.grossa], max: [Infinity], histerese: 0.08, vies: 0, dentro: N0.fina[1] - 20 };
  var selG = B.criaSeletor(gG, cfgG);
  var fila = B.criaFila(OFF_G + gG.total + 8, function () { return performance.now(); });
  var tarefas = [], gestT, gestF, gestG;
  gestT = B.criaGestor(gT, selT, { pedir: function (id, lod, k) { fila.adiciona(id, k * 0.4, tarefas[id]); }, cancelar: function (id) { fila.cancela(id); terreno.cancela(id); }, liberar: function (id) { terreno.libera(id); } });
  gestF = B.criaGestor(gF, selF, { pedir: function (id, lod, k) { fila.adiciona(OFF_F + id, k + 5, tarefas[OFF_F + id]); }, cancelar: function (id) { fila.cancela(OFF_F + id); }, liberar: function (id) { flora.libera(id); } });
  gestG = B.criaGestor(gG, selG, { pedir: function (id, lod, k) { fila.adiciona(OFF_G + id, k + 10, tarefas[OFF_G + id]); }, cancelar: function (id) { fila.cancela(OFF_G + id); }, liberar: function (id) { flora.libera(gF.total + id); } });

  for (var id0 = 0; id0 < gT.total; id0++) tarefas[id0] = { passo: (function (id) { return function () { var lod = gestT.pedido[id]; if (lod < 0) return true; var r = terreno.passo(id, lod); if (r === 1) { gestT.pronto(id, lod); return true; } if (r < 0) { gestT.pedido[id] = -2; return true; } return false; }; })(id0) };
  for (id0 = 0; id0 < gF.total; id0++) tarefas[OFF_F + id0] = { passo: (function (id) { return function () { var lod = gestF.pedido[id]; if (lod < 0) return true; flora.constroi(id, gF.minX(id), gF.minZ(id), TAM_FINA, lod); gestF.pronto(id, lod); return true; }; })(id0) };
  for (id0 = 0; id0 < gG.total; id0++) tarefas[OFF_G + id0] = { passo: (function (id) { return function () { var lod = gestG.pedido[id]; if (lod < 0) return true; flora.constroi(gF.total + id, gG.minX(id), gG.minZ(id), TAM_GROSSA, 2); gestG.pronto(id, lod); return true; }; })(id0) };

  function encontraPontoSeco(x0, z0) {
    var x = isFinite(x0) ? x0 : 0, z = isFinite(z0) ? z0 : 0;
    if (campo.agua(x, z) <= 0.35) return { x: x, z: z };
    for (var rad = 30; rad <= 360; rad += 30) {
      for (var a = 0; a < 8; a++) {
        var ang = (a / 8) * Math.PI * 2;
        var cx = Math.max(-620, Math.min(620, x + Math.cos(ang) * rad));
        var cz = Math.max(-620, Math.min(620, z + Math.sin(ang) * rad));
        if (campo.agua(cx, cz) <= 0.35 && campo.classe(cx, cz) !== 3) return { x: cx, z: cz };
      }
    }
    return { x: x, z: z };
  }

  // Posição inicial e pré-aquecimento
  var spInicial = encontraPontoSeco(0, 0);
  jogador.posicionaNoChao(spInicial.x, spInicial.z);
  try { R.aquece(jogador.poseAtual()); } catch (eAq) { console.warn('aquece:', eAq); }
  faunaEco.povoar();
  if (modoInvestigacaoRR && dados.passives) {
    missoes.definePassivosRegiao(dados.passives.summary, {
      nome: dados.placeTitle || targetName,
      municipio: dados.municipality,
      lat: area.lat,
      lon: area.lon
    });
    combateIA.povoarSetor('investigacao', 'normal', { passivos: dados.passives, spawnX: spInicial.x, spawnZ: spInicial.z });
  } else {
    combateIA.povoarSetor('campanha', 'normal');
  }

  var estadoApp = 'menu'; // 'menu' | 'jogando' | 'pausa'
  var dificuldade = 'normal';
  var cfgVisual = { godRays: !modoLeve, pos: true, dofFoto: 0.35, filtroFoto: 'nenhum' };

  function aplicaNivelGrafico(n, esc) {
    nivel = n;
    escala = esc;
    var N = NIVEIS[n] || NIVEIS[3];
    for (var i = 0; i < 4; i++) { selT.raios[i] = N.terr[i]; selT.max[i] = N.max[i]; }
    cfgF.raios[0] = N.fina[0]; cfgF.raios[1] = N.fina[1];
    cfgG.raios[0] = N.grossa; cfgG.dentro = N.fina[1] - 20;
    aplicaResolucao();
    forcaSel = true;
  }

  function serializaJogo() {
    return {
      regiao: regiaoId,
      modo: missoes.modo(),
      dificuldade: dificuldade,
      clima: clima.serializa(),
      jogador: jogador.serializa(),
      armas: corpoArmas.serializa(),
      missoes: missoes.serializa(),
      fauna: faunaEco.serializa()
    };
  }

  function restauraJogo(d) {
    if (!d) return;
    dificuldade = d.dificuldade || 'normal';
    clima.restaura(d.clima);
    jogador.restaura(d.jogador);
    corpoArmas.restaura(d.armas);
    missoes.restaura(d.missoes);
    faunaEco.restaura(d.fauna);
    if (missoes.desbloqueios.onca12) corpoArmas.desbloqueiaArma('onca12');
    if (missoes.desbloqueios.colete) jogador.estado.vidaMax = 130;
    combateIA.povoarSetor(missoes.modo(), dificuldade, modoInvestigacaoRR && dados.passives ? { passivos: dados.passives, spawnX: jogador.estado.x, spawnZ: jogador.estado.z } : null);
    iniciaSessaoJogavel();
    ui.mostraAviso('Jogo carregado com sucesso!', 3);
  }

  function tentaPointerLock() {
    if (ehTouch || !canvas || !canvas.requestPointerLock) return;
    try {
      var res = canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') res.catch(function () {});
    } catch (e) {}
  }

  var planoIBGL = null;
  try {
    var rawPlano = localStorage.getItem('guardiao_rr_plano_ibgl');
    if (rawPlano) planoIBGL = JSON.parse(rawPlano);
  } catch (e) { planoIBGL = null; }

  function atualizaBoxPlanoIBGL() {
    if (!$('resumoPlanoIBGL')) return;
    if (planoIBGL && (planoIBGL.regiaoId || isFinite(planoIBGL.lat))) {
      $('resumoPlanoIBGL').classList.remove('oculto');
      var txt = (planoIBGL.resumo || ('Setor ' + (planoIBGL.regiaoId || regiaoId))) +
        ' · Spawn (' + (planoIBGL.spawnX || 0) + ', ' + (planoIBGL.spawnZ || 0) + ') m';
      if (isFinite(planoIBGL.alvoX) && isFinite(planoIBGL.alvoZ)) {
        txt += ' · Objetivo (' + planoIBGL.alvoX + ', ' + planoIBGL.alvoZ + ') m';
      }
      if ($('txtPlanoIBGL')) $('txtPlanoIBGL').textContent = txt;
      if ($('selRegiaoInicio') && !modoInvestigacaoRR && planoIBGL.regiaoId && (!qParams.get('id') || qParams.get('id') === planoIBGL.regiaoId)) {
        $('selRegiaoInicio').value = planoIBGL.regiaoId;
      }
      if ($('selClimaInicio') && planoIBGL.clima) {
        var optC = $('selClimaInicio').querySelector('option[value="' + planoIBGL.clima + '"]');
        if (optC) $('selClimaInicio').value = planoIBGL.clima;
      }
    } else {
      $('resumoPlanoIBGL').classList.add('oculto');
    }
  }
  atualizaBoxPlanoIBGL();

  function atualizaHudPassivoBadge() {
    var el = $('hudPassivoInfo');
    if (!el) return;
    if (modoInvestigacaoRR && dados.passives && dados.passives.summary) {
      var s = dados.passives.summary;
      var tiTxt = (s.tiNames && s.tiNames.length) ? (' · TI: ' + s.tiNames.join(', ')) : '';
      el.textContent = '📍 ' + (dados.municipality || dados.placeTitle) + ' (' + area.lat.toFixed(3) + ', ' + area.lon.toFixed(3) + ') · Queimada ' + s.totalQueimadaHa + ' ha · DETER ' + s.deterCount + ' · PRODES ' + s.prodesCount + ' · Focos ' + s.hotspotCount + tiTxt;
      el.classList.remove('oculto');
    } else {
      el.classList.add('oculto');
    }
  }
  atualizaHudPassivoBadge();

  function aplicaPlanoIBGL(plano) {
    if (!plano) return;
    if (plano.clima) {
      clima.defineModo(plano.clima);
      if (plano.clima !== 'dinamico') clima.defineEstado(plano.clima, true);
    }
    if (isFinite(plano.hora)) clima.defineHora(plano.hora);
    var sp = encontraPontoSeco(isFinite(plano.spawnX) ? plano.spawnX : 0, isFinite(plano.spawnZ) ? plano.spawnZ : 0);
    jogador.posicionaNoChao(sp.x, sp.z);
    if (isFinite(plano.alvoX) && isFinite(plano.alvoZ)) {
      mapa3d.defineMarcador({ x: plano.alvoX, z: plano.alvoZ });
    }
    forcaSel = true;
  }

  function iniciaSessaoJogavel() {
    estadoApp = 'jogando';
    $('menuInicial').classList.add('oculto');
    $('hud').classList.remove('oculto');
    ui.fechaTodosModais();
    audioJogo.garante();
    tentaPointerLock();
  }

  function iniciaNovaMissao() {
    var regSel = $('selRegiaoInicio') ? $('selRegiaoInicio').value : regiaoId;
    if (regSel !== regiaoId) {
      location.search = '?id=' + encodeURIComponent(regSel);
      return;
    }
    var modoSel = $('selModoInicio') ? $('selModoInicio').value : (modoInvestigacaoRR ? 'investigacao' : 'campanha');
    dificuldade = $('selDifInicio') ? $('selDifInicio').value : 'normal';
    var climaSel = $('selClimaInicio') ? $('selClimaInicio').value : 'dinamico';

    clima.defineModo(climaSel);
    var sp = encontraPontoSeco(0, 0);
    jogador.posicionaNoChao(sp.x, sp.z);
    jogador.estado.vida = 100;
    jogador.estado.estamina = 100;
    jogador.estado.hidratacao = 100;
    if (modoInvestigacaoRR && dados.passives) {
      missoes.definePassivosRegiao(dados.passives.summary, {
        nome: dados.placeTitle || targetName,
        municipio: dados.municipality,
        lat: area.lat,
        lon: area.lon
      });
    }
    var sxP = (planoIBGL && isFinite(planoIBGL.spawnX)) ? planoIBGL.spawnX : sp.x;
    var szP = (planoIBGL && isFinite(planoIBGL.spawnZ)) ? planoIBGL.spawnZ : sp.z;
    combateIA.povoarSetor(modoSel, dificuldade, modoInvestigacaoRR && dados.passives ? { passivos: dados.passives, spawnX: sxP, spawnZ: szP } : null);
    missoes.iniciaModo(modoSel);
    var planoCompativel = planoIBGL && (
      String(planoIBGL.regiaoId || '') === String(regiaoId) ||
      (modoInvestigacaoRR && isFinite(planoIBGL.lat) && Math.abs(planoIBGL.lat - area.lat) < 0.05 && Math.abs(planoIBGL.lon - area.lon) < 0.05)
    );
    if (planoCompativel) {
      aplicaPlanoIBGL(planoIBGL);
    }
    atualizaHudPassivoBadge();
    iniciaSessaoJogavel();
    if (planoCompativel) {
      ui.mostraAviso('IBGL aplicado: ' + (planoIBGL.resumo || dados.placeTitle || regiaoId), 4.0);
    } else if (modoInvestigacaoRR) {
      ui.mostraAviso('🔍 Investigando ' + (dados.placeTitle || dados.municipality) + ' (' + area.lat.toFixed(3) + ', ' + area.lon.toFixed(3) + ')', 4.0);
    }
  }

  function disparaOuFotografa() {
    if (estadoApp !== 'jogando' || ui.algumModalAberto()) return;
    if (jogador.estado.cameraAerea || jogador.estado.modoFoto) return;

    var res = corpoArmas.tentaDisparar();
    if (!res) return;
    if (res.semMunicao) {
      audioJogo.tocaRecarga();
      ui.mostraAviso('Sem munição no carregador! Recarregando…', 2);
      return;
    }
    if (!res.disparou) return;

    var pose = jogador.poseAtual();
    var dir = jogador.direcaoOlhar();
    audioJogo.tocaTiro(res.arma.tipo);

    if (res.arma.tipo === 'camera') {
      var rf = faunaEco.fotografar([pose.x, pose.y, pose.z], dir, canvas);
      if (rf.sucesso) {
        missoes.registraFoto(rf, {
          aoGanharXP: function (v, m) { ui.mostraAviso('📷 ' + m + ' (+' + v + ' XP)', 3.2); },
          aoDesbloquear: function (id, msg) {
            if (id === 'onca12') corpoArmas.desbloqueiaArma('onca12');
            if (id === 'colete') jogador.estado.vidaMax = 130;
            ui.mostraAviso('🏆 ' + msg, 4.5);
          }
        });
      } else {
        ui.mostraAviso('Nenhum animal enquadrado no centro da lente.', 2.2);
      }
      return;
    }

    if (res.arma.tipo === 'bio') {
      var rb = faunaEco.aplicaBioScanner([pose.x, pose.y, pose.z], dir);
      if (rb.marcado) {
        missoes.adicionaXP(30, 'Espécie escaneada: ' + rb.especie.nome, {
          aoGanharXP: function (v, m) { ui.mostraAviso('🔬 ' + m + ' (+' + v + ' XP)', 2.8); }
        });
      }
    }

    var acertou = combateIA.processaTiroJogador([pose.x, pose.y, pose.z], dir, res.arma, {
      aoAbater: function () {
        missoes.registraAbate({
          aoGanharXP: function (v, m) { ui.mostraAviso('🎯 ' + m + ' (+' + v + ' XP)', 2.8); },
          aoDesbloquear: function (id, msg) {
            if (id === 'onca12') corpoArmas.desbloqueiaArma('onca12');
            if (id === 'colete') jogador.estado.vidaMax = 130;
            ui.mostraAviso('🏆 ' + msg, 4.5);
          }
        });
      },
      aoDestruir: function (obj) {
        missoes.registraDestruicao(obj, {
          aoGanharXP: function (v, m) { ui.mostraAviso('💥 ' + m + ' (+' + v + ' XP)', 3); }
        });
      },
      aoExplodir: function (ex, ey, ez) {
        audioJogo.tocaExplosao(ex - pose.x, ey - pose.y, ez - pose.z);
      }
    });

    if (acertou.acertou && $('mira')) {
      $('mira').classList.add('acerto');
      setTimeout(function () { if ($('mira')) $('mira').classList.remove('acerto'); }, 110);
    }
  }

  var rtTouch = null;
  var ultTouchBtnMs = 0;

  function ligaBotaoMultiTouch(el, fn) {
    if (!el || typeof fn !== 'function') return;
    el.addEventListener('touchstart', function (e) {
      if (editandoLayout) return;
      ultTouchBtnMs = performance.now();
      e.preventDefault();
      e.stopPropagation();
      fn(e);
    }, { passive: false });
    el.addEventListener('click', function (e) {
      if (editandoLayout) return;
      if (performance.now() - ultTouchBtnMs < 500) return;
      fn(e);
    });
  }

  function alternaPausa() {
    if (estadoApp === 'menu') return;
    var aberto = ui.algumModalAberto();
    if (aberto) {
      ui.fechaTodosModais();
      estadoApp = 'jogando';
      tentaPointerLock();
    } else {
      if (rtTouch) rtTouch.limpaTudo();
      estadoApp = 'pausa';
      ui.abreModal('menuPausa');
    }
  }

  var especialFogo = 100;
  var tecnicaFogo = 'chamas'; // 'chamas' (Contra-Fogo) | 'conter' (Contenção Hídrica)
  var flashEspecial = { t: 0, modo: 'chamas' };

  function naAguaOuChuvaAtual() {
    var cl = clima.estado();
    var p = jogador.estado;
    var aq = campo.agua ? campo.agua(p.x, p.z) : 0;
    return !!(p.nadando || p.naLama || aq > 0.22 || (cl.chuva || 0) > 5.0);
  }

  function executaInteracao() {
    if (estadoApp !== 'jogando' || ui.algumModalAberto()) return;
    var ri = missoes.tentaInteragir(jogador, combateIA, {
      aoPegarMunicao: function (qtd) { corpoArmas.adicionaMunicao(qtd); },
      aoGanharXP: function (v, m) { ui.mostraAviso('✓ ' + m + ' (+' + v + ' XP)', 2.5); }
    }, { naAgua: naAguaOuChuvaAtual(), chuva: clima.estado().chuva });
    if (ri.interagiu) {
      if (ri.tipo === 'cantil_cheio') audioJogo.tocaUsoItem('agua_pura');
      ui.mostraAviso(ri.texto, 2.6);
    } else {
      ui.mostraAviso('Nada próximo para coletar ou encher o cantil.', 1.8);
    }
  }

  function usaItemComAnimacao(tipo) {
    if (estadoApp !== 'jogando') return;
    if (tipo === 'agua_pura' && (missoes.inventario.agua_pura || 0) <= 0 && naAguaOuChuvaAtual()) {
      missoes.inventario.agua_pura = 1;
      audioJogo.tocaUsoItem('agua_pura');
      corpoArmas.iniciaAnimacaoItem('agua_pura');
      ui.mostraAviso('💧 Cantil enchido na água e pronto! (1/5)', 2.4);
      return;
    }
    var r = missoes.usaItem(tipo, jogador, corpoArmas);
    ui.mostraAviso(r.msg, 2.5);
    if (r.ok) {
      corpoArmas.iniciaAnimacaoItem(tipo);
      audioJogo.tocaUsoItem(tipo);
    }
  }

  function alternaTecnicaFogo() {
    tecnicaFogo = tecnicaFogo === 'chamas' ? 'conter' : 'chamas';
    ui.mostraAviso(tecnicaFogo === 'chamas' ? '🔥 Técnica: Contra-Fogo Tático' : '🧯 Técnica: Contenção Hídrica', 2.2);
  }

  function disparaEspecialFogo() {
    if (estadoApp !== 'jogando' || ui.algumModalAberto()) return;
    if (especialFogo < 35) {
      ui.mostraAviso('Especial recarregando (' + Math.round(especialFogo) + '%)…', 1.8);
      return;
    }
    especialFogo = Math.max(0, especialFogo - 35);
    var pose = jogador.poseAtual();
    var dir = jogador.direcaoOlhar();
    var res = combateIA.lancaTecnicaFogo([pose.x, pose.y, pose.z], dir, tecnicaFogo);
    audioJogo.tocaEspecialFogo(tecnicaFogo);
    flashEspecial = { t: 0.45, modo: tecnicaFogo };

    if (tecnicaFogo === 'chamas') {
      if (controleFogo.modo === 'queimando') {
        defineEstadoFogo('queimando', Math.min(1, controleFogo.fase + 0.08));
      }
      ui.mostraAviso('🔥 Contra-Fogo lançado! (' + res.criados + ' focos ativos)', 2.5);
    } else {
      if (controleFogo.modo === 'queimando') {
        var nf = Math.max(0, controleFogo.fase - 0.12);
        defineEstadoFogo(nf <= 0.02 ? 'antes' : 'queimando', nf);
      }
      if (res.apagados > 0) {
        missoes.adicionaXP(res.apagados * 25, 'Fogo contido', {
          aoGanharXP: function (v, m) { ui.mostraAviso('🧯 ' + m + ' (+' + v + ' XP)', 2.6); }
        });
      } else {
        ui.mostraAviso('🧯 Jato de contenção hídrica aplicado!', 2.2);
      }
    }
  }

  // ---- Liga eventos de teclado, mouse e botões da interface
  jogador.ligaEventos(canvas, {
    aoCliqueEsquerdo: function () {
      if (estadoApp === 'jogando' && !ui.algumModalAberto() && !editandoLayout) {
        if (document.pointerLockElement !== canvas) tentaPointerLock();
        disparaOuFotografa();
      }
    },
    aoTecla: function (k, e) {
      if (k === 'escape') {
        if (editandoLayout) { ativaModoEdicaoHud(false); return; }
        if (jogador.estado.modoFoto || jogador.estado.cameraAerea) {
          jogador.alternaModoFoto(false);
          jogador.alternaCameraAerea(false);
          $('hudFoto').classList.add('oculto');
          $('gradeFoto').classList.add('oculto');
          return;
        }
        alternaPausa();
        return;
      }
      if (estadoApp !== 'jogando') return;
      if (k === '1' || k === '2' || k === '3' || k === '4') {
        corpoArmas.selecionaSlot(parseInt(k, 10) - 1);
      } else if (k === 'r') {
        if (corpoArmas.recarrega()) audioJogo.tocaRecarga();
      } else if (k === 'f') {
        jogador.estado.lanterna = !jogador.estado.lanterna;
      } else if (k === 'e') {
        executaInteracao();
      } else if (k === 'h') {
        usaItemComAnimacao('agua_pura');
      } else if (k === 'q') {
        usaItemComAnimacao('kit_medico');
      } else if (k === 'g') {
        disparaEspecialFogo();
      } else if (k === 'b') {
        alternaTecnicaFogo();
      } else if (k === 't') {
        if ($('painelTempoFogo')) $('painelTempoFogo').classList.toggle('oculto');
      } else if (k === 'i' || k === 'tab') {
        e.preventDefault();
        if (ui.algumModalAberto() === 'modalInventario') ui.fechaTodosModais();
        else {
          ui.atualizaInventarioModal(missoes, jogador, corpoArmas, {
            aoUsarItem: function (tp) {
              ui.fechaTodosModais();
              corpoArmas.iniciaAnimacaoItem(tp);
              audioJogo.tocaUsoItem(tp);
            }
          });
          ui.abreModal('modalInventario');
        }
      } else if (k === 'm') {
        if (ui.algumModalAberto() === 'modalMapa3D') ui.fechaTodosModais();
        else {
          ui.abreModal('modalMapa3D');
          mapa3d.desenhaMapa3D($('canvasMapa3D'), { jogador: jogador.estado, inimigos: combateIA.inimigos, resgates: missoes.alvosResgate, animais: faunaEco.animais, coop: missoes.coop });
        }
      } else if (k === 'p') {
        var onF = jogador.alternaModoFoto();
        if (onF) jogador.alternaCameraAerea(false);
        $('hudFoto').classList.toggle('oculto', !onF);
        $('gradeFoto').classList.toggle('oculto', !(onF && $('chkGradeFoto').checked));
        $('hudFotoTitulo').textContent = '📷 MODO FOTO CINEMATOGRÁFICO';
      } else if (k === 'v') {
        var onA = jogador.alternaCameraAerea();
        if (onA) jogador.alternaModoFoto(false);
        $('hudFoto').classList.toggle('oculto', !onA);
        $('gradeFoto').classList.add('oculto');
        $('hudFotoTitulo').textContent = '🦅 CÂMERA AÉREA LIVRE (WASD + Shift)';
      }
    }
  });

  // Botões do Menu Inicial
  var ultimoSave = salvamento.ultimoSaveDisponivel();
  if ($('btnContinuar')) {
    $('btnContinuar').disabled = !ultimoSave;
    $('btnContinuar').onclick = function () { if (ultimoSave) restauraJogo(ultimoSave.dados); };
  }
  if ($('btnNovoJogo')) $('btnNovoJogo').onclick = iniciaNovaMissao;
  if ($('btnCarregarMenu')) $('btnCarregarMenu').onclick = function () {
    ui.atualizaSaveModal(salvamento, null, restauraJogo);
    ui.abreModal('modalSave');
  };
  if ($('btnConfigMenu')) $('btnConfigMenu').onclick = function () { ui.abreModal('modalConfig'); };
  if ($('btnGuiaMenu')) $('btnGuiaMenu').onclick = function () { ui.atualizaFaunaModal(faunaEco); ui.abreModal('modalFauna'); };
  if ($('btnCoopMenu')) $('btnCoopMenu').onclick = function () { ui.abreModal('modalCoop'); };
  function abreMapaIBGLRoraima() {
    try { salvamento.salvar('auto', serializaJogo()); } catch (e) {}
    var u = '../ibgl/index.html?origem=jogo&lat=' + area.lat.toFixed(5) + '&lon=' + area.lon.toFixed(5) +
      '&nome=' + encodeURIComponent(dados.placeTitle || dados.municipality || 'Roraima');
    location.href = u;
  }
  if ($('btnPlanejarIBGL')) $('btnPlanejarIBGL').onclick = abreMapaIBGLRoraima;
  if ($('btnReconIBGL')) $('btnReconIBGL').onclick = function () {
    location.href = '../ibgl/playground.html?origem=jogo&lat=' + area.lat.toFixed(5) + '&lon=' + area.lon.toFixed(5) +
      '&nome=' + encodeURIComponent(dados.placeTitle || dados.municipality || 'Roraima');
  };
  if ($('btnLimparPlanoIBGL')) $('btnLimparPlanoIBGL').onclick = function () {
    planoIBGL = null;
    try { localStorage.removeItem('guardiao_rr_plano_ibgl'); } catch (e) {}
    atualizaBoxPlanoIBGL();
    ui.mostraAviso('Plano IBGL limpo.', 2.0);
  };
  if ($('btnBaixarAndroid')) $('btnBaixarAndroid').onclick = function () { ui.abreModal('modalAndroid'); };
  if ($('btnInstalarPWA')) $('btnInstalarPWA').onclick = function () {
    if (eventoInstallPWA) {
      eventoInstallPWA.prompt();
      eventoInstallPWA.userChoice.then(function (r) {
        if ($('statusPWA')) $('statusPWA').textContent = r && r.outcome === 'accepted' ? 'Aplicativo instalado com sucesso!' : 'Instalação cancelada pelo usuário.';
        eventoInstallPWA = null;
      }).catch(function () {});
    } else if ($('statusPWA')) {
      $('statusPWA').textContent = isIOS
        ? 'No iPhone/iPad (Safari): toque no botão Compartilhar (⬆) na barra inferior e escolha "Adicionar à Tela de Início".'
        : 'No Chrome do Android: toque no menu (⋮) no canto superior direito → "Instalar aplicativo" / "Adicionar à tela inicial".';
    }
  };
  if ($('btnTelaCheiaAndroid')) $('btnTelaCheiaAndroid').onclick = function () {
    var docEl = document.documentElement;
    if (docEl.requestFullscreen) docEl.requestFullscreen().catch(function () {});
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
  };

  // Botões da HUD, Ações Rápidas, Tempo do Fogo e Pausa (suporte multi-toque)
  ligaBotaoMultiTouch($('promptInteracao'), executaInteracao);
  ligaBotaoMultiTouch($('btnRapidoCantil'), function () { usaItemComAnimacao('agua_pura'); });
  ligaBotaoMultiTouch($('btnRapidoKit'), function () { usaItemComAnimacao('kit_medico'); });
  ligaBotaoMultiTouch($('btnEspecialFogo'), disparaEspecialFogo);
  ligaBotaoMultiTouch($('btnTrocaTecnicaFogo'), alternaTecnicaFogo);
  ligaBotaoMultiTouch($('btnPainelTempoFogo'), function () {
    if ($('painelTempoFogo')) $('painelTempoFogo').classList.toggle('oculto');
  });
  if ($('btnFechaTempoFogo')) $('btnFechaTempoFogo').onclick = function () {
    if ($('painelTempoFogo')) $('painelTempoFogo').classList.add('oculto');
  };
  if ($('btnFogoAntes')) $('btnFogoAntes').onclick = function () { defineEstadoFogo('antes', controleFogo.fase); };
  if ($('btnFogoQueimando')) $('btnFogoQueimando').onclick = function () { defineEstadoFogo('queimando', controleFogo.fase); };
  if ($('btnFogoHoje')) $('btnFogoHoje').onclick = function () { defineEstadoFogo('hoje', 1); };
  if ($('btnFogoPlay')) $('btnFogoPlay').onclick = function () {
    if (controleFogo.modo !== 'queimando') defineEstadoFogo('queimando', controleFogo.fase);
    controleFogo.tocando = !controleFogo.tocando;
    $('btnFogoPlay').textContent = controleFogo.tocando ? '⏸' : '▶';
  };
  if ($('rngFaseFogo')) $('rngFaseFogo').oninput = function () {
    defineEstadoFogo('queimando', (parseFloat($('rngFaseFogo').value) || 0) / 1000);
  };
  if ($('btnIrAoFogo')) $('btnIrAoFogo').onclick = function () {
    garanteFogoCalculado();
    var orig = fogo.info && fogo.info.origem ? fogo.info.origem : { x: 0, z: 0 };
    jogador.posicionaNoChao((orig.x || 0) - 24, (orig.z || 0) + 24);
    defineEstadoFogo('queimando', 0.35);
    ui.mostraAviso('🔥 Posicionado na frente onde o fogo aconteceu! (X ' + Math.round(orig.x || 0) + ', Z ' + Math.round(orig.z || 0) + ')', 3.2);
  };

  if ($('btnHudInv')) $('btnHudInv').onclick = function () {
    ui.atualizaInventarioModal(missoes, jogador, corpoArmas, {
      aoUsarItem: function (tp) {
        ui.fechaTodosModais();
        corpoArmas.iniciaAnimacaoItem(tp);
        audioJogo.tocaUsoItem(tp);
      }
    });
    ui.abreModal('modalInventario');
  };
  if ($('btnHudMapa')) $('btnHudMapa').onclick = function () { ui.abreModal('modalMapa3D'); mapa3d.desenhaMapa3D($('canvasMapa3D'), { jogador: jogador.estado, inimigos: combateIA.inimigos, resgates: missoes.alvosResgate, animais: faunaEco.animais, coop: missoes.coop }); };
  if ($('btnAbrirIBGLHud')) ligaBotaoMultiTouch($('btnAbrirIBGLHud'), abreMapaIBGLRoraima);
  if ($('btnHudFoto')) $('btnHudFoto').onclick = function () { var on = jogador.alternaModoFoto(); $('hudFoto').classList.toggle('oculto', !on); $('gradeFoto').classList.toggle('oculto', !(on && $('chkGradeFoto').checked)); };
  if ($('btnHudAereo')) $('btnHudAereo').onclick = function () { var on = jogador.alternaCameraAerea(); $('hudFoto').classList.toggle('oculto', !on); };
  if ($('btnHudPausa')) $('btnHudPausa').onclick = alternaPausa;
  document.querySelectorAll('#slotsBarra .slot').forEach(function (btn) {
    ligaBotaoMultiTouch(btn, function () { corpoArmas.selecionaSlot(parseInt(btn.dataset.slot, 10)); });
  });

  if ($('btnRetomar')) $('btnRetomar').onclick = alternaPausa;
  if ($('btnVoltarIBGLPausa')) $('btnVoltarIBGLPausa').onclick = abreMapaIBGLRoraima;
  if ($('btnPausaIBGL')) $('btnPausaIBGL').onclick = abreMapaIBGLRoraima;
  if ($('btnPausaSalvar')) $('btnPausaSalvar').onclick = function () {
    ui.atualizaSaveModal(salvamento, function (slotId) { salvamento.salvar(slotId, serializaJogo()); ui.mostraAviso('Jogo salvo em ' + slotId, 2.5); }, restauraJogo);
    ui.abreModal('modalSave');
  };
  if ($('btnPausaConfig')) $('btnPausaConfig').onclick = function () { ui.abreModal('modalConfig'); };
  if ($('btnPausaGuia')) $('btnPausaGuia').onclick = function () { ui.atualizaFaunaModal(faunaEco); ui.abreModal('modalFauna'); };
  if ($('btnPausaCoop')) $('btnPausaCoop').onclick = function () { ui.abreModal('modalCoop'); };
  if ($('btnPausaClima')) $('btnPausaClima').onclick = function () {
    var idx = (ESTADOS_CLIMA.indexOf(clima.estado().estado) + 1) % ESTADOS_CLIMA.length;
    clima.defineEstado(ESTADOS_CLIMA[idx], true);
    ui.mostraAviso('Clima alterado para: ' + clima.infoEstado().nome, 2.6);
  };
  if ($('btnVoltarMenu')) $('btnVoltarMenu').onclick = function () {
    salvamento.salvar('auto', serializaJogo());
    ui.fechaTodosModais();
    $('hud').classList.add('oculto');
    $('menuInicial').classList.remove('oculto');
    estadoApp = 'menu';
  };

  document.querySelectorAll('[data-fecha]').forEach(function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-fecha');
      if ($(id)) $(id).classList.add('oculto');
      if (estadoApp === 'pausa') $('menuPausa').classList.remove('oculto');
    };
  });

  // Customização de HUD, Opacidade, Escala, Lado e Arraste de Botões
  var HUD_CFG_KEY = 'guardiao_rr_hud_cfg';
  var hudCfgPadrao = {
    visClima: true, visBussola: true, visMapa: true, visVitais: true, visArmas: true, visFogo: true,
    escala: 100, opacidade: 90, lado: 'destro', autoColeta: true, posicoes: {}
  };
  var hudCfg = Object.assign({}, hudCfgPadrao);
  try {
    var rawHud = localStorage.getItem(HUD_CFG_KEY);
    if (rawHud) Object.assign(hudCfg, JSON.parse(rawHud));
  } catch (eH) {}

  function salvaHudCfg() {
    try { localStorage.setItem(HUD_CFG_KEY, JSON.stringify(hudCfg)); } catch (eH) {}
  }

  function aplicaConfigHud() {
    var mapaVis = [
      ['hudTopoEsq', hudCfg.visClima],
      ['hudTopoCentro', hudCfg.visBussola],
      ['hudTopoDir', hudCfg.visMapa],
      ['hudBaseEsq', hudCfg.visVitais],
      ['hudBaseDir', hudCfg.visArmas],
      ['hudAcoesRapidas', hudCfg.visFogo]
    ];
    mapaVis.forEach(function (par) {
      if ($(par[0])) $(par[0]).classList.toggle('oculto', !par[1]);
    });
    var ct = $('controlesTouch');
    if (ct) {
      ct.style.setProperty('--touch-scale', ((hudCfg.escala || 100) / 100).toFixed(2));
      ct.style.setProperty('--touch-opacidade', ((hudCfg.opacidade || 90) / 100).toFixed(2));
      ct.classList.toggle('touch-canhoto', hudCfg.lado === 'canhoto');
    }
    var arrastaveis = { joyBase: $('joyBase'), touchPad: document.querySelector('.touch-pad-dir'), acoes: $('hudAcoesRapidas') };
    Object.keys(arrastaveis).forEach(function (k) {
      var el = arrastaveis[k];
      if (!el) return;
      var pos = hudCfg.posicoes && hudCfg.posicoes[k];
      if (pos && isFinite(pos.left) && isFinite(pos.top)) {
        el.style.left = pos.left + 'px';
        el.style.top = pos.top + 'px';
        el.style.right = 'auto';
        el.style.bottom = 'auto';
      } else {
        el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = '';
      }
    });
    if ($('cfgVisClima')) $('cfgVisClima').checked = !!hudCfg.visClima;
    if ($('cfgVisBussola')) $('cfgVisBussola').checked = !!hudCfg.visBussola;
    if ($('cfgVisMapa')) $('cfgVisMapa').checked = !!hudCfg.visMapa;
    if ($('cfgVisVitais')) $('cfgVisVitais').checked = !!hudCfg.visVitais;
    if ($('cfgVisArmas')) $('cfgVisArmas').checked = !!hudCfg.visArmas;
    if ($('cfgVisFogo')) $('cfgVisFogo').checked = !!hudCfg.visFogo;
    if ($('cfgTouchEscala')) { $('cfgTouchEscala').value = String(hudCfg.escala || 100); if ($('lblTouchEscala')) $('lblTouchEscala').textContent = hudCfg.escala || 100; }
    if ($('cfgTouchOpacidade')) { $('cfgTouchOpacidade').value = String(hudCfg.opacidade || 90); if ($('lblTouchOpacidade')) $('lblTouchOpacidade').textContent = hudCfg.opacidade || 90; }
    if ($('cfgTouchLado')) $('cfgTouchLado').value = hudCfg.lado || 'destro';
    if ($('cfgAutoColeta')) $('cfgAutoColeta').value = hudCfg.autoColeta ? '1' : '0';
  }
  aplicaConfigHud();

  var editandoLayout = false;
  function ativaModoEdicaoHud(on) {
    editandoLayout = !!on;
    if ($('hud')) $('hud').classList.toggle('editando-layout', editandoLayout);
    if ($('barraEdicaoHud')) $('barraEdicaoHud').classList.toggle('oculto', !editandoLayout);
    if (editandoLayout) {
      if ($('controlesTouch')) $('controlesTouch').classList.remove('oculto');
      ui.fechaTodosModais();
      estadoApp = 'jogando';
    } else {
      atualizaVisibilidadeTouch();
    }
  }

  function ligaArrasteElemento(el, chave) {
    if (!el) return;
    var drag = null;
    el.addEventListener('pointerdown', function (e) {
      if (!editandoLayout) return;
      var r = el.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
      if (el.setPointerCapture) try { el.setPointerCapture(e.pointerId); } catch (er) {}
      e.preventDefault();
      e.stopPropagation();
    }, true);
    el.addEventListener('pointermove', function (e) {
      if (!editandoLayout || !drag || e.pointerId !== drag.id) return;
      var lx = Math.max(8, Math.min(window.innerWidth - 60, Math.round(e.clientX - drag.dx)));
      var ly = Math.max(8, Math.min(window.innerHeight - 60, Math.round(e.clientY - drag.dy)));
      el.style.left = lx + 'px';
      el.style.top = ly + 'px';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      if (!hudCfg.posicoes) hudCfg.posicoes = {};
      hudCfg.posicoes[chave] = { left: lx, top: ly };
      e.preventDefault();
    });
    el.addEventListener('pointerup', function () { drag = null; });
    el.addEventListener('pointercancel', function () { drag = null; });
  }
  ligaArrasteElemento($('joyBase'), 'joyBase');
  ligaArrasteElemento(document.querySelector('.touch-pad-dir'), 'touchPad');
  ligaArrasteElemento($('hudAcoesRapidas'), 'acoes');

  if ($('btnEditarLayoutTouch')) $('btnEditarLayoutTouch').onclick = function () { ativaModoEdicaoHud(true); };
  if ($('btnSalvarLayoutHud')) $('btnSalvarLayoutHud').onclick = function () {
    salvaHudCfg();
    ativaModoEdicaoHud(false);
    ui.mostraAviso('Layout do HUD e botões salvo!', 2.4);
  };
  function resetLayoutHud() {
    hudCfg = Object.assign({}, hudCfgPadrao, { posicoes: {} });
    salvaHudCfg();
    aplicaConfigHud();
    ui.mostraAviso('Layout padrão do HUD restaurado!', 2.2);
  }
  if ($('btnResetLayoutHud')) $('btnResetLayoutHud').onclick = resetLayoutHud;
  if ($('btnResetLayoutTouch')) $('btnResetLayoutTouch').onclick = resetLayoutHud;

  // Configurações Gráficas e Áudio
  if ($('cfgSens')) $('cfgSens').oninput = function () { $('lblSens').textContent = $('cfgSens').value; };
  if ($('cfgVol')) $('cfgVol').oninput = function () { $('lblVol').textContent = $('cfgVol').value; };
  if ($('cfgTouchEscala')) $('cfgTouchEscala').oninput = function () { $('lblTouchEscala').textContent = $('cfgTouchEscala').value; };
  if ($('cfgTouchOpacidade')) $('cfgTouchOpacidade').oninput = function () { $('lblTouchOpacidade').textContent = $('cfgTouchOpacidade').value; };
  if ($('btnAplicarCfg')) $('btnAplicarCfg').onclick = function () {
    var q = parseInt($('cfgQualidade').value, 10) || 3;
    var esc = parseFloat($('cfgEscala').value) || 1.0;
    aplicaNivelGrafico(q, esc);
    cfgVisual.godRays = $('cfgGi').value === 'alto';
    cfgVisual.pos = $('cfgPos').value === '1';
    jogador.estado.sensibilidade = parseFloat($('cfgSens').value) || 1.0;
    audioJogo.defineVolume((parseFloat($('cfgVol').value) || 80) / 100);
    clima.defineVelocidadeTempo(parseFloat($('cfgTempoVel').value) || 0);
    var hudMode = $('cfgHud').value;
    $('hud').classList.remove('hud-minimalista', 'hud-oculto');
    if (hudMode === 'minimalista') $('hud').classList.add('hud-minimalista');
    if (hudMode === 'oculto') $('hud').classList.add('hud-oculto');
    if ($('cfgSkin') && corpoArmas.defineSkin) corpoArmas.defineSkin($('cfgSkin').value);
    if ($('cfgVisClima')) hudCfg.visClima = $('cfgVisClima').checked;
    if ($('cfgVisBussola')) hudCfg.visBussola = $('cfgVisBussola').checked;
    if ($('cfgVisMapa')) hudCfg.visMapa = $('cfgVisMapa').checked;
    if ($('cfgVisVitais')) hudCfg.visVitais = $('cfgVisVitais').checked;
    if ($('cfgVisArmas')) hudCfg.visArmas = $('cfgVisArmas').checked;
    if ($('cfgVisFogo')) hudCfg.visFogo = $('cfgVisFogo').checked;
    if ($('cfgTouchEscala')) hudCfg.escala = parseInt($('cfgTouchEscala').value, 10) || 100;
    if ($('cfgTouchOpacidade')) hudCfg.opacidade = parseInt($('cfgTouchOpacidade').value, 10) || 90;
    if ($('cfgTouchLado')) hudCfg.lado = $('cfgTouchLado').value || 'destro';
    if ($('cfgAutoColeta')) hudCfg.autoColeta = $('cfgAutoColeta').value !== '0';
    salvaHudCfg();
    aplicaConfigHud();
    atualizaVisibilidadeTouch();
    $('modalConfig').classList.add('oculto');
    if (estadoApp === 'pausa') $('menuPausa').classList.remove('oculto');
    ui.mostraAviso('Configurações aplicadas!', 2.2);
  };

  // Exportar / Importar Save
  if ($('btnExportarSave')) $('btnExportarSave').onclick = function () { salvamento.exportarJSON(serializaJogo()); };
  if ($('inpImportarSave')) $('inpImportarSave').onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try { restauraJogo(salvamento.importarJSON(rd.result)); }
      catch (err) { ui.mostraAviso('Erro ao importar save: ' + err.message, 3.5); }
    };
    rd.readAsText(f);
  };

  // Mapa 3D
  mapa3d.ligaInteracao($('canvasMapa3D'), function (m) {
    if ($('mapa3dInfo')) $('mapa3dInfo').innerHTML = '<strong>Marcador definido:</strong><br>X: ' + Math.round(m.x) + ' m · Z: ' + Math.round(m.z) + ' m';
    mapa3d.desenhaMapa3D($('canvasMapa3D'), { jogador: jogador.estado, inimigos: combateIA.inimigos, resgates: missoes.alvosResgate, animais: faunaEco.animais, coop: missoes.coop });
  });
  if ($('btnTeleporteMarcador')) $('btnTeleporteMarcador').onclick = function () {
    var m = mapa3d.marcador();
    if (!m) { ui.mostraAviso('Clique no mapa 3D primeiro para definir um marcador.', 2.5); return; }
    jogador.posicionaNoChao(m.x, m.z);
    forcaSel = true;
    ui.fechaTodosModais();
    estadoApp = 'jogando';
    ui.mostraAviso('Viagem rápida concluída!', 2.5);
  };
  if ($('btnExpandirSetor')) $('btnExpandirSetor').onclick = function () {
    if (modoInvestigacaoRR) {
      abreMapaIBGLRoraima();
      return;
    }
    var regioes = ['1013596', '1001120', '996608', '989572'];
    var prox = regioes[(regioes.indexOf(regiaoId) + 1) % regioes.length];
    location.search = '?id=' + prox;
  };

  // Controles Touch (Android / Tablet)
  function atualizaVisibilidadeTouch() {
    var modoT = $('cfgTouch') ? $('cfgTouch').value : 'auto';
    var mostrar = modoT === 'on' || (modoT === 'auto' && ehTouch);
    if ($('controlesTouch')) $('controlesTouch').classList.toggle('oculto', !mostrar);
    if ($('hud')) $('hud').classList.toggle('touch-ativo', mostrar);
  }
  atualizaVisibilidadeTouch();

  (function ligaControlesTouch() {
    var joyBase = $('joyBase'), joyKnob = $('joyKnob');
    var btnAtirar = $('btnTouchAtirar');
    var btnPular = $('btnTouchPular');
    var tiroInt = null;

    function atualizaJoyPorCoord(clientX, clientY) {
      if (!joyBase || !joyKnob) return;
      var r = joyBase.getBoundingClientRect();
      var cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
      var dx = clientX - cx, dy = clientY - cy;
      var maxR = Math.max(32, r.width * 0.40);
      var dist = Math.hypot(dx, dy);
      if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; dist = maxR; }
      joyKnob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      jogador.defineMovimentoTouch(dx / maxR, -dy / maxR, (dist / maxR) > 0.78);
    }

    function soltaJoyVisual() {
      if (joyKnob) joyKnob.style.transform = 'translate(0px,0px)';
      jogador.defineMovimentoTouch(0, 0, false);
    }

    function comecaAutoTiro() {
      disparaOuFotografa();
      if (!tiroInt) tiroInt = setInterval(disparaOuFotografa, 150);
      if (btnAtirar) btnAtirar.classList.add('ativo');
    }

    function paraAutoTiro() {
      if (tiroInt) { clearInterval(tiroInt); tiroInt = null; }
      if (btnAtirar) btnAtirar.classList.remove('ativo');
    }

    rtTouch = criaRoteadorMultiTouch({
      aoMoverJoy: atualizaJoyPorCoord,
      aoSoltarJoy: soltaJoyVisual,
      aoGirarCamera: function (dx, dy) {
        if (estadoApp === 'jogando' && !ui.algumModalAberto() && !editandoLayout) {
          jogador.giraCameraDelta(dx, dy);
        }
      },
      aoIniciarFogo: comecaAutoTiro,
      aoPararFogo: paraAutoTiro,
      aoPular: function (ativo) {
        jogador.defineAcaoTouch('pular', ativo);
        if (btnPular) btnPular.classList.toggle('ativo', !!ativo);
      }
    });

    if (joyBase) {
      joyBase.addEventListener('touchstart', function (e) {
        if (editandoLayout) return;
        ultTouchBtnMs = performance.now();
        for (var i = 0; i < e.changedTouches.length; i++) {
          var t = e.changedTouches[i];
          if (rtTouch.iniciaJoy(t.identifier, t.clientX, t.clientY)) {
            e.preventDefault();
            e.stopPropagation();
            break;
          }
        }
      }, { passive: false });
    }

    canvas.addEventListener('touchstart', function (e) {
      if (estadoApp !== 'jogando' || ui.algumModalAberto() || editandoLayout) return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        if (rtTouch.iniciaLook(t.identifier, t.clientX, t.clientY)) {
          e.preventDefault();
        }
      }
    }, { passive: false });

    if (btnAtirar) {
      btnAtirar.addEventListener('touchstart', function (e) {
        if (editandoLayout) return;
        ultTouchBtnMs = performance.now();
        e.preventDefault();
        e.stopPropagation();
        for (var i = 0; i < e.changedTouches.length; i++) {
          var t = e.changedTouches[i];
          if (rtTouch.iniciaFogo(t.identifier, t.clientX, t.clientY)) break;
        }
      }, { passive: false });
      btnAtirar.addEventListener('mousedown', function (e) {
        if (editandoLayout || (performance.now() - ultTouchBtnMs < 600)) return;
        e.preventDefault();
        comecaAutoTiro();
      });
      window.addEventListener('mouseup', function () {
        if (rtTouch.estado().fireId === null) paraAutoTiro();
      });
    }

    if (btnPular) {
      btnPular.addEventListener('touchstart', function (e) {
        if (editandoLayout) return;
        ultTouchBtnMs = performance.now();
        e.preventDefault();
        e.stopPropagation();
        for (var i = 0; i < e.changedTouches.length; i++) {
          if (rtTouch.iniciaPulo(e.changedTouches[i].identifier)) break;
        }
      }, { passive: false });
      btnPular.addEventListener('mousedown', function () {
        if (editandoLayout || (performance.now() - ultTouchBtnMs < 600)) return;
        jogador.defineAcaoTouch('pular', true);
      });
      btnPular.addEventListener('mouseup', function () {
        if (rtTouch.estado().jumpId === null) jogador.defineAcaoTouch('pular', false);
      });
    }

    window.addEventListener('touchmove', function (e) {
      if (editandoLayout) return;
      var moveu = false;
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        if (rtTouch.move(t.identifier, t.clientX, t.clientY)) moveu = true;
      }
      if (moveu && estadoApp === 'jogando' && !ui.algumModalAberto()) {
        e.preventDefault();
      }
    }, { passive: false });

    function encerraToques(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        rtTouch.termina(e.changedTouches[i].identifier);
      }
    }
    window.addEventListener('touchend', encerraToques, { passive: true });
    window.addEventListener('touchcancel', encerraToques, { passive: true });
    window.addEventListener('blur', function () { rtTouch.limpaTudo(); });

    var btnMirar = $('btnTouchMirar');
    ligaBotaoMultiTouch(btnMirar, function () {
      var novo = !jogador.estado.mirando;
      jogador.defineAcaoTouch('mirar', novo);
      if (btnMirar) btnMirar.classList.toggle('ativo', novo);
    });
    ligaBotaoMultiTouch($('btnTouchZoomMais'), function () {
      if (!jogador.estado.mirando) {
        jogador.defineAcaoTouch('mirar', true);
        if (btnMirar) btnMirar.classList.add('ativo');
      }
      jogador.ajustaZoom(0.28);
    });
    ligaBotaoMultiTouch($('btnTouchZoomMenos'), function () {
      if (!jogador.estado.mirando) {
        jogador.defineAcaoTouch('mirar', true);
        if (btnMirar) btnMirar.classList.add('ativo');
      }
      jogador.ajustaZoom(-0.28);
    });
    var btnAgachar = $('btnTouchAgachar');
    var agAtivo = false;
    ligaBotaoMultiTouch(btnAgachar, function () {
      agAtivo = !agAtivo;
      jogador.defineAcaoTouch('agachar', agAtivo);
      if (btnAgachar) btnAgachar.classList.toggle('ativo', agAtivo);
    });
    ligaBotaoMultiTouch($('btnTouchRecarregar'), function () {
      if (corpoArmas.recarrega()) audioJogo.tocaRecarga();
    });
    ligaBotaoMultiTouch($('btnTouchLanterna'), function () {
      jogador.estado.lanterna = !jogador.estado.lanterna;
      if ($('btnTouchLanterna')) $('btnTouchLanterna').classList.toggle('ativo', jogador.estado.lanterna);
    });
    ligaBotaoMultiTouch($('btnTouchInteragir'), executaInteracao);
    ligaBotaoMultiTouch($('btnTouchEspecial'), disparaEspecialFogo);
  })();

  // Modo Foto
  if ($('btnFechaModoFoto')) $('btnFechaModoFoto').onclick = function () {
    jogador.alternaModoFoto(false);
    jogador.alternaCameraAerea(false);
    $('hudFoto').classList.add('oculto');
    $('gradeFoto').classList.add('oculto');
  };
  if ($('chkGradeFoto')) $('chkGradeFoto').onchange = function () {
    if (jogador.estado.modoFoto) $('gradeFoto').classList.toggle('oculto', !$('chkGradeFoto').checked);
  };
  if ($('btnCapturarPNG')) $('btnCapturarPNG').onclick = function () {
    R.desenha(jogador.poseAtual(), tempo);
    var a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'guardiao_roraima_foto.png';
    a.click();
    ui.mostraAviso('Foto salva em PNG!', 2.5);
  };

  // Cooperativo
  if ($('btnAtivarParceiroIA')) $('btnAtivarParceiroIA').onclick = function () {
    var on = missoes.ativaParceiroIA();
    $('statusCoop').textContent = on ? 'Status: Parceiro IA Ativo' : 'Status: Solo (Parceiro desligado)';
  };
  if ($('btnAbrirAbaCoop')) $('btnAbrirAbaCoop').onclick = function () {
    var nome = $('inpNomeCoop').value || 'Guardião-01';
    var sala = $('inpSalaCoop').value || 'roraima-alfa';
    missoes.conectaCanalCoop(nome, sala);
    $('statusCoop').textContent = 'Status: Conectado à sala "' + sala + '"';
    window.open(location.pathname + '?id=' + regiaoId + '&coop=' + encodeURIComponent(sala), '_blank');
  };

  // Loop Principal
  var forcaSel = true, ultimo = performance.now(), tSel = 0, selX = 1e9, selZ = 1e9, tempo = 0, fpsSuave = 60, carregado = false;
  var tAutoSave = 0;

  function atualizaSeletores(agora, p, ag) {
    if (!forcaSel && agora - tSel < 220 && Math.hypot(p.x - selX, p.z - selZ) < 8) return;
    forcaSel = false; tSel = agora; selX = p.x; selZ = p.z;
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    selT.atualiza(p.x, p.z, ag, fx, fz); gestT.sincroniza();
    selF.atualiza(p.x, p.z, ag, fx, fz); gestF.sincroniza();
    selG.atualiza(p.x, p.z, ag, fx, fz); gestG.sincroniza();
  }

  function quadro(agora) {
    requestAnimationFrame(quadro);
    try {
    var dtMs = agora - ultimo, dt = Math.min(0.05, Math.max(0.001, dtMs / 1000));
    ultimo = agora;
    tempo += dt;
    fpsSuave += ((1000 / Math.max(8, dtMs)) - fpsSuave) * 0.08;

    var modalAberto = !!ui.algumModalAberto();
    var pausado = estadoApp !== 'jogando' || modalAberto;

    // Pose orbital cinematográfica enquanto no Menu Inicial
    var pose;
    if (estadoApp === 'menu') {
      var angM = tempo * 0.08;
      var mx = Math.cos(angM) * 240, mz = Math.sin(angM) * 240;
      pose = { x: mx, y: jogador.chaoEm(mx, mz) + 52, z: mz, yaw: angM + Math.PI * 0.5, pitch: -0.22 };
    } else {
      pose = jogador.atualiza(dt, {
        pausado: pausado,
        chuva: clima.estado().chuva,
        umidadeSolo: clima.estado().umidadeSolo,
        alagamento: clima.estado().alagamento,
        dificuldade: dificuldade,
        colisaoExtras: combateIA.empurra
      });
    }

    var chaoCam = jogador.chaoEm(pose.x, pose.z);
    var ag = Math.max(0, pose.y - chaoCam);

    // Zoom ADS ou Câmera Fotográfica (ajustável no scroll enquanto mira)
    var armaAt = corpoArmas.armaAtual();
    var zoomAlvo = 1.0;
    if (jogador.estado.mirando && !jogador.estado.cameraAerea) {
      var zMin = armaAt.zoomMin || 1.2;
      var zMax = armaAt.zoomMax || 8.0;
      if (armaAt.tipo === 'camera' && missoes.desbloqueios.lentePro) zMax = 16.0;
      zoomAlvo = Math.max(zMin, Math.min(zMax, armaAt.zoomAds * (jogador.estado.zoomExtra || 1.0)));
    }
    var zAt = jogador.estado.zoomAtual || 1.0;
    zAt += (zoomAlvo - zAt) * Math.min(1, dt * 14);
    jogador.estado.zoomAtual = zAt;
    R.zoom(zAt);

    atualizaSeletores(agora, pose, ag);
    var pend = fila.pendentes();
    fila.executa(carregado ? ORCAMENTO_MS : ORCAMENTO_CARGA_MS, function () { return terreno.bytesQuadro + flora.bytesQuadro > ORCAMENTO_BYTES; });
    terreno.fimDeQuadro(); flora.fimDeQuadro();
    if (!pausado && controleFogo.tocando && controleFogo.modo === 'queimando') {
      var nfFogo = controleFogo.fase + dt * 0.045;
      if (nfFogo >= 1) {
        nfFogo = 1;
        controleFogo.tocando = false;
      }
      defineEstadoFogo('queimando', nfFogo);
    }
    fogo.atualiza(dt, pose.x, pose.z, ag);

    especialFogo = Math.min(100, especialFogo + dt * 14);
    flashEspecial.t = Math.max(0, flashEspecial.t - dt);

    var clAtual = campo.classe ? campo.classe(pose.x, pose.z) : 1;
    var climaSt = clima.atualiza(pausado ? 0 : dt, {
      U: U, R: R, classe: clAtual,
      aoTrovao: function (forca, ang) { audioJogo.tocaTrovao(forca, ang); }
    });

    for (var e = 0; e < R.extras.length; e++) {
      if (R.extras[e].atualiza && R.extras[e] !== combateIA && R.extras[e] !== faunaEco && R.extras[e] !== missoes) {
        R.extras[e].atualiza(dt, pose, ag);
      }
    }
    if (feixesSol && cfgVisual.godRays) {
      feixesSol.atualiza(dt, pose, ag);
    }
    if (arVivo) arVivo.atualiza(dt, pose, ag);

    if (!pausado) {
      corpoArmas.atualiza(dt, jogador.estado);
      combateIA.atualiza(dt, jogador.estado, {
        dificuldade: dificuldade,
        aoTiroInimigo: function (ini) { audioJogo.tocaTiro('rifle', ini.x - pose.x, ini.y - pose.y, ini.z - pose.z); },
        aoAbater: function () {
          missoes.registraAbate({
            aoGanharXP: function (v, m) { ui.mostraAviso('🎯 ' + m + ' (+' + v + ' XP)', 2.5); }
          });
        },
        aoDestruir: function (obj) {
          missoes.registraDestruicao(obj, {
            aoGanharXP: function (v, m) { ui.mostraAviso('💥 ' + m + ' (+' + v + ' XP)', 2.5); }
          });
        },
        aoExplodir: function (ex, ey, ez) { audioJogo.tocaExplosao(ex - pose.x, ey - pose.y, ez - pose.z); },
        aoDanoJogador: function (dmg) {
          jogador.aplicaDano(dmg);
          if (jogador.estado.vida <= 0) {
            ui.mostraAviso('Você foi neutralizado! Retornando à base avançada do setor…', 4.5);
            jogador.posicionaNoChao(0, 0);
            jogador.estado.vida = jogador.estado.vidaMax;
            jogador.estado.estamina = 100;
            jogador.estado.hidratacao = 100;
          }
        }
      });
      if (hudCfg.autoColeta) {
        var rAuto = missoes.autoColetaProxima(jogador, combateIA, {
          aoPegarMunicao: function (qtd) { corpoArmas.adicionaMunicao(qtd); },
          aoGanharXP: function (v, m) { ui.mostraAviso('🖐 ' + m + ' (+' + v + ' XP)', 2.2); }
        });
        if (rAuto && rAuto.interagiu) ui.mostraAviso('🖐 ' + rAuto.texto, 2.2);
      }
      faunaEco.atualiza(dt, pose, climaSt.horaDia);
      missoes.atualiza(dt, jogador.estado);

      // Auto-save a cada 45 s
      tAutoSave += dt;
      if (tAutoSave > 45) {
        tAutoSave = 0;
        salvamento.salvar('auto', serializaJogo());
      }
    }

    U.exposicao = pupila.atualiza(dt, pose, ag, U.sol[1] > 0.08) + (jogador.estado.lanterna ? 0.12 : 0);

    if (audioJogo.ativo()) {
      audioJogo.atualiza(dt, {
        agl: ag,
        vel: Math.hypot(jogador.estado.vx, jogador.estado.vz),
        yaw: pose.yaw,
        chuva: climaSt.chuva,
        agua: jogador.estado.nadando ? 0.95 : (campo.agua ? campo.agua(pose.x, pose.z) : 0),
        mata: clAtual === 0 ? 0.95 : clAtual === 2 ? 0.55 : 0.1,
        horaDia: climaSt.horaDia,
        solY: U.sol[1],
        fadiga: jogador.estado.fadiga,
        mergulhando: jogador.estado.mergulhando,
        naVegetacao: jogador.estado.naVegetacao,
        fogo: controleFogo.modo === 'queimando' ? 0.65 : (combateIA.focosTaticos.length ? 0.5 : 0),
        queimado: controleFogo.modo === 'hoje'
      });
    }

    // Finaliza tela de carga quando blocos iniciais estiverem prontos
    if (!carregado && ((pend < 8 && agora > 1400) || agora > 12000)) {
      carregado = true;
      setProgressoCarga(100, 'Território pronto!');
      setTimeout(function () {
        if ($('telaCarga')) $('telaCarga').classList.add('oculto');
        if (qParams.get('plano') === 'ibgl' && qParams.get('auto') === '1' && (modoInvestigacaoRR || planoIBGL)) {
          iniciaNovaMissao();
        } else if ($('menuInicial')) {
          $('menuInicial').classList.remove('oculto');
        }
      }, 280);
    }

    R._jogadorEstado = jogador.estado;
    R.desenha(pose, tempo);

    // Pós-efeitos 2D na lente
    clima.desenhaEfeitosLente($('camOverlay'), dt, {
      posAtivo: cfgVisual.pos,
      embaixoAgua: jogador.estado.mergulhando,
      molhado: jogador.estado.molhado,
      vida: jogador.estado.vida,
      fadiga: jogador.estado.fadiga,
      mirando: jogador.estado.mirando,
      elevSol: climaSt.elevSol,
      azimSol: climaSt.azimSol,
      yaw: pose.yaw,
      pitch: pose.pitch,
      dofExtra: jogador.estado.modoFoto ? (parseFloat($('rngDofFoto').value) || 0) / 100 : 0,
      miraLuneta: armaAt.tipo === 'rifle' && jogador.estado.mirando,
      modoCameraFoto: armaAt.tipo === 'camera' && jogador.estado.mirando,
      zoom: jogador.estado.zoomAtual || zoomAlvo,
      animItem: corpoArmas.estadoAnimacaoItem(),
      flashEspecial: flashEspecial
    });

    if (estadoApp === 'jogando') {
      var biomas = ['Floresta Amazônica', 'Lavrado (Savana)', 'Vereda de Buriti', 'Igarapé / Rio', 'Transição'];
      ui.atualizaHUD(dt, {
        jogadorSt: jogador.estado,
        climaSt: climaSt,
        climaInfo: clima.infoEstado(),
        horaTxt: clima.textoHora(),
        biomaNome: biomas[clAtual] || 'Roraima',
        altitudeM: campo.base + chaoCam,
        fps: fpsSuave,
        armaAtual: armaAt,
        armas: corpoArmas.armas,
        slotAtual: corpoArmas.slotAtual(),
        recarregando: corpoArmas.recarregando(),
        objetivo: missoes.objetivoAtual(combateIA),
        patente: missoes.patente(),
        xp: missoes.xp(),
        modo: missoes.modo(),
        inventario: missoes.inventario,
        naAguaOuChuva: naAguaOuChuvaAtual(),
        especialFogo: especialFogo,
        tecnicaFogo: tecnicaFogo,
        prompt: missoes.promptProximo(jogador.estado, combateIA, { naAgua: naAguaOuChuvaAtual(), chuva: climaSt.chuva }),
        dialogo: missoes.dialogoAtual()
      });
      mapa3d.desenhaMiniMapa($('miniMapa'), { jogador: jogador.estado, inimigos: combateIA.inimigos, resgates: missoes.alvosResgate });
    }
    } catch (eQ) {
      console.error('Erro no quadro:', eQ);
      if (!carregado && window.__jogoCarga && window.__jogoCarga.mostraErro) {
        window.__jogoCarga.mostraErro('Erro ao renderizar 3D: ' + (eQ && eQ.message || eQ));
      }
    }
  }

  window.__jogoDiag = {
    modoLeve: modoLeve, modoUltraLeve: modoUltraLeve, ehTouch: ehTouch,
    nivel: nivel, baseDpr: baseDpr, maxFragTex: maxFragTex, maxCombTex: maxCombTex,
    modoInvestigacaoRR: modoInvestigacaoRR, regiaoId: regiaoId,
    lat: area.lat, lon: area.lon,
    passivosResumo: dados.passives ? dados.passives.summary : null
  };
  window.__jogo = {
    clima: clima, jogador: jogador, corpoArmas: corpoArmas, combateIA: combateIA,
    faunaEco: faunaEco, audioJogo: audioJogo, missoes: missoes, mapa3d: mapa3d,
    salvamento: salvamento, R: R, campo: campo, iniciaNovaMissao: iniciaNovaMissao
  };

  requestAnimationFrame(quadro);
}

iniciaJogo().catch(function (e) {
  console.error(e);
  var msg = 'Erro ao iniciar o jogo: ' + (e && e.message || e);
  if ($('cargaEtapa')) $('cargaEtapa').textContent = msg;
  if (window.__jogoCarga && window.__jogoCarga.mostraErro) window.__jogoCarga.mostraErro(msg);
});
