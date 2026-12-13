/* gl/estado.js (antigravity_lab/mundo_v2/) — Voo grande sobre Roraima inteiro com:
   - Relevo Copernicus GLO-90 + imagem real Sentinel-2 Cloudless 2025/2024 (estado_relevo.js)
   - Mata 3D, caimbés, muricis e buritis ao descer perto do chão (flora_estado.js)
   - Cidades e estradas 3D reais em Boa Vista e Serra do Tepequém (infra3d.js)
   - Colunas de fumaça inclinadas pelo vento + cicatriz com brasas (focos_estado.js, sem cones)
   - Céu tropical real + nuvens em escala estadual (nuvens.js) */
import { abreGL, criaPrograma, criaUBO, perspectiva, vistaProj, PASSO_ORIGEM } from './nucleo.js';
import { texRuido } from './texturas.js';
import { CEU_VS, CEU_FS } from './progs_fx.js';
import { criaCeuReal } from './ceu_real.js';
import { criaNuvens } from './nuvens.js';
import { criaChuva } from './chuva.js';
import { criaNavegacao } from '../navega.js';
import { criaBotaoReporta } from '../reporta.js';
import { criaRelevoEstado } from './estado_relevo.js';
import { criaCidadeHD, criaRodoviasEstado } from './cidade_hd.js';
import { criaFocosEstado } from './focos_estado.js';
import { criaFloraEstado } from './flora_estado.js';
import { criaArvoresPertoEstado } from './arvores_perto_estado.js';
import { criaSubBosqueEstado } from './sub_bosque_estado.js';
import { criaFaunaEstado } from './fauna_estado.js';
import { criaAudioAmbiente } from './audio_ambiente.js';
import { criaCamadasDocEstado } from './camadas_doc_estado.js';
import { criaLicencaEstado } from './licenca_estado.js';
import { criaPonteRealidade } from './ponte_realidade.js';

var $ = function (id) { return document.getElementById(id); };
var FOV = 60 * Math.PI / 180;
var ALT_MAX = 12000, VEL_MAX = 3000;

export var LUGARES = [
  ['Boa Vista (3D)', 2.805, -60.682, 720, 12, -0.34],
  ['Parque Anauá', 2.838, -60.673, 180, -15, -0.26],
  ['Serra do Tepequém', 3.742, -61.732, 560, 22, -0.24],
  ['Monte Roraima', 4.98, -60.80, 1600, 10, -0.06],
  ['Pacaraima', 4.476, -61.148, 360, 20, -0.24],
  ['Caracaraí e Rio Branco', 1.812, -61.132, 420, 35, -0.25],
  ['Rorainópolis', 0.946, -60.418, 420, 15, -0.26],
  ['Bonfim', 3.360, -59.832, 380, -10, -0.26],
  ['Mucajaí', 2.435, -60.912, 320, 20, -0.26],
  ['Cantá', 2.609, -60.597, 320, -15, -0.26],
  ['Alto Alegre', 2.988, -61.307, 340, 15, -0.26],
  ['Amajari', 3.652, -61.416, 360, 25, -0.26],
  ['Iracema', 2.182, -61.042, 320, 10, -0.26],
  ['São João da Baliza', 0.951, -59.911, 320, -20, -0.26],
  ['São Luiz', 1.013, -60.042, 320, 15, -0.26],
  ['Caroebe', 0.884, -59.696, 320, 10, -0.26],
  ['Normandia', 3.881, -59.629, 340, -15, -0.26],
  ['Uiramutã', 4.596, -60.168, 420, 25, -0.24]
];

var INCENDIOS_4KM = [
  { id: '1001120', nome: 'Baliza (1001120)', lat: 0.68987, lon: -59.877369, ha: 256 },
  { id: '1013596', nome: 'Caracaraí (1013596)', lat: 1.91007, lon: -61.359077, ha: 1269 },
  { id: '989572', nome: 'Normandia (989572)', lat: 4.138068, lon: -59.949811, ha: 6659 },
  { id: '996608', nome: 'Bonfim (996608)', lat: 2.694524, lon: -60.181692, ha: 7307 },
  { id: '1013587', nome: 'Cantá (1013587)', lat: 1.94673, lon: -60.37636, ha: 1226 },
  { id: '996639', nome: 'Amajari (996639)', lat: 3.54062, lon: -61.0748, ha: 1179 }
];

var ROTA_VOO1 = [
  { lat: 2.805, lon: -60.682, agl: 820, yawDeg: -50, pitch: -0.28, rotulo: '1º Voo: Decolando sobre Boa Vista (3D)' },
  { lat: 2.94, lon: -60.88, agl: 1500, yawDeg: -52, pitch: -0.22, rotulo: '1º Voo: Cruzando o lavrado de Roraima' },
  { lat: 3.22, lon: -61.22, agl: 1950, yawDeg: -48, pitch: -0.20, rotulo: '1º Voo: Lavrado e veredas rumo a noroeste' },
  { lat: 3.55, lon: -61.56, agl: 1400, yawDeg: -38, pitch: -0.18, rotulo: '1º Voo: Chegando à Serra do Tepequém' },
  { lat: 3.748, lon: -61.722, agl: 520, yawDeg: 18, pitch: -0.22, rotulo: '1º Voo: Serra do Tepequém (platô e mata)' }
];

async function inicia() {
  var q = new URLSearchParams(location.search);
  var canvas = document.createElement('canvas'); canvas.id = 'tela';
  var gl = abreGL(canvas);
  if (!gl) throw new Error('este aparelho não abriu o WebGL2');
  document.body.insertBefore(canvas, document.body.firstChild);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); $('carga').textContent = 'A placa de vídeo reiniciou. Recarregue a página.'; $('carga').classList.remove('fim'); });
  texRuido(gl);
  var toque = q.get('toque') === '1' || ((navigator.maxTouchPoints || 0) > 0 && Math.min(window.innerWidth, window.innerHeight) < 1000);
  var escala = toque ? Math.min(0.85, Math.min(window.devicePixelRatio || 1, 1.25) * 0.72) : Math.min(window.devicePixelRatio || 1, 1.25) * 0.9;

  var mostrarSat = q.get('sat') !== '0';
  var altaRes = q.get('esri') !== '0';
  var qualidade = toque ? 'toque' : 'estudio';
  var relevo = await criaRelevoEstado(gl, '../../mundo/estado/', { k: +q.get('k') || (toque ? 1.55 : 1.85), sat: mostrarSat, altaRes: altaRes, toque: toque });
  var calibracaoReg = null, marcosParam = null, perfilUrbanoAll = null, origemPacote = 'local';
  try {
    var apiBase3D = q.get('pacote3d') || '';
    if (apiBase3D) {
      var rpSrv = await fetch(apiBase3D.replace(/\/?$/, '') + '/api/pacote_3d/atual');
      if (rpSrv.ok) {
        var pkSrv = await rpSrv.json();
        calibracaoReg = pkSrv.calibracao_regional || null;
        marcosParam = pkSrv.marcos_param || null;
        perfilUrbanoAll = pkSrv.perfil_urbano || null;
        origemPacote = 'servidor';
      }
    }
  } catch (e) {}
  if (!calibracaoReg) {
    try {
      var resDest = await Promise.all([
        fetch('dados_destilados/calibracao_regional_rr.json').then(function (x) { return x.ok ? x.json() : null; }),
        fetch('dados_destilados/marcos_param_rr.json').then(function (x) { return x.ok ? x.json() : null; }),
        fetch('dados_destilados/perfil_urbano_flora_rr.json').then(function (x) { return x.ok ? x.json() : null; })
      ]);
      calibracaoReg = resDest[0];
      marcosParam = resDest[1];
      perfilUrbanoAll = resDest[2];
    } catch (e) {}
  }
  var MAPA_BACIA = { rio_branco: 0, igarape_tanino: 1, lago_urbano: 2, serra: 3 };
  var zonasRegionais = [];
  if (calibracaoReg && Array.isArray(calibracaoReg.zonas)) {
    calibracaoReg.zonas.forEach(function (z) {
      var xy = relevo.paraMetros(z.lon, z.lat);
      zonasRegionais.push({
        x: xy[0], z: xy[1],
        raio: z.raio_m || 1800,
        forca: z.forca || 0.42,
        solo: z.solo, agua: z.agua, veg: z.veg, pesos: z.pesos,
        baciaId: MAPA_BACIA[z.bacia] != null ? MAPA_BACIA[z.bacia] : 0
      });
    });
    if (relevo.definePatchesRegionais) relevo.definePatchesRegionais(zonasRegionais);
  }
  var perfisMun = (perfilUrbanoAll && perfilUrbanoAll.municipios) ? perfilUrbanoAll.municipios : {};
  if (!altaRes) {
    $('ilustracao').textContent = 'ILUSTRAÇÃO — dados abertos: Copernicus DEM · Sentinel-2 · INPE · Microsoft · OSM';
    $('creditos').textContent = 'Relevo: Copernicus DEM GLO-90 · Satélite (licença aberta): Sentinel-2 Cloudless 2025 (EOX/ESA, CC-BY) · Prédios/Vias/Parques: Microsoft Global ML Building Footprints (ODbL) + © OpenStreetMap (ODbL, alturas estimadas) · Vegetação: PRODES · Focos: INPE (não é fogo ao vivo) · Céu: Open-Meteo.';
  }
  var U = {
    fogCor: [0.70, 0.79, 0.86], fogMeia: 15000, fase: 2, banda: 0.02, largFrente: 14, larguraLinha: 1.6, vento: 0.6, brilho: 1,
    sol: [0.42, 0.78, 0.46], zenite: [0.26, 0.5, 0.84],
    nuvensMinEstado: 0
  };
  var area = { lat: 2.82, lon: -60.67 };
  var ceuSearch = location.search;
  var nuvens = null;
  var ceu = criaCeuReal(U, area, ceuSearch, function () { if (nuvens) nuvens.forcaRegera(); });
  var modoCeu = 'real'; // real | nuvens | porsol
  var pCeu = criaPrograma(gl, 'ceu', { vs: CEU_VS, fs: CEU_FS }), vao0 = gl.createVertexArray();
  var ubo = criaUBO(gl), f = ubo.f, proj = new Float32Array(16), vp = new Float64Array(16), eixos = {};
  var atual = null;
  var R = {
    vis: { nuvens: true, chuva: true }, draws: 0, tris: 0,
    usa: function (p) { if (atual !== p) { gl.useProgram(p.p); atual = p; } },
    conta: function (nv, n) { R.draws++; R.tris += (nv / 3) * n; }
  };
  nuvens = q.get('nuvens3d') === '0' ? null : criaNuvens(gl, U, { campo: { altura: function () { return 0; } }, lado: 28000, nivel: toque ? 2 : 3, estado: true });
  if (nuvens) U.nuvens2D = 0.55;
  var chuva = criaChuva(gl, U);

  var W = 1, H = 1;
  function redimensiona() {
    W = Math.max(2, Math.round(window.innerWidth * escala)); H = Math.max(2, Math.round(window.innerHeight * escala));
    canvas.width = W; canvas.height = H; canvas.style.width = window.innerWidth + 'px'; canvas.style.height = window.innerHeight + 'px';
  }
  redimensiona(); window.addEventListener('resize', redimensiona);

  var camStub = { position: { set: function () {} }, rotation: { set: function () {} } };
  var L = relevo.meta.lado;
  var nav = criaNavegacao(camStub, { altura: relevo.altura, vista: relevo.vista }, { tela: canvas, joy: $('joy'), miolo: $('joyMiolo'), subir: $('bSubir'), descer: $('bDescer'), correr: $('bCorrer') },
    { limite: L / 2 - 2000, altMax: ALT_MAX, velMax: VEL_MAX });

  // ---- espera o bloco raiz carregar
  var tCarga = performance.now();
  while (!relevo.raizPronta()) {
    relevo.seleciona({ x: 0, y: 1e5, z: 0 }, new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), 0, 0, 1e9);
    await new Promise(function (r) { setTimeout(r, 50); });
    if (performance.now() - tCarga > 20000) throw new Error('o relevo não carregou em 20 s (confira mundo/estado/)');
  }

  // ---- Todas as 15 sedes municipais + Serra do Tepequém em 3D HD (Microsoft 2026 + OSM + Parques/Aeroporto) + Rodovias BR/RR
  var mostrarInfra = q.get('infra') !== '0';
  var CIDADES_CFG = [
    ['boa_vista', -60.6758, 2.8235, 45000],
    ['pacaraima', -61.1470, 4.4790, 32000],
    ['caracarai', -61.1280, 1.8160, 32000],
    ['rorainopolis', -60.4180, 0.9460, 32000],
    ['tepequem', -61.7160, 3.7710, 32000],
    ['bonfim', -59.8320, 3.3600, 32000],
    ['mucajai', -60.9095, 2.4398, 30000],
    ['canta', -60.5968, 2.6095, 28000],
    ['alto_alegre', -61.3072, 2.9885, 30000],
    ['amajari', -61.4165, 3.6520, 28000],
    ['iracema', -61.0418, 2.1822, 28000],
    ['sao_joao_baliza', -59.9112, 0.9515, 28000],
    ['sao_luiz', -60.0418, 1.0128, 28000],
    ['caroebe', -59.6958, 0.8842, 28000],
    ['normandia', -59.6295, 3.8812, 28000],
    ['uiramuta', -60.1680, 4.5960, 28000]
  ];
  function ehAguaInfra(x, z) {
    var h = relevo.hidro ? relevo.hidro(x, z) : null;
    if (h && h.temHidro && h.agua > 0.35) return true;
    return relevo.bioma(x, z).agua > 0.48;
  }
  var mBV = relevo.paraMetros(-60.6758, 2.8235);
  var MARCOS_CIDADES = new Set(['boa_vista', 'tepequem', 'pacaraima', 'bonfim']);
  var cidadesHD = CIDADES_CFG.map(function (c) {
    var mC = relevo.paraMetros(c[1], c[2]);
    return criaCidadeHD(gl, {
      alturaFn: function (x, z) { return relevo.altura(x, z); },
      aguaFn: ehAguaInfra,
      usaSatFn: function () { return relevo.usaSat(); },
      paraMetrosFn: relevo.paraMetros,
      marcos: MARCOS_CIDADES.has(c[0]) ? c[0] : null,
      marcosParam: marcosParam,
      perfilUrbano: perfisMun[c[0]] || null,
      qualidade: qualidade,
      baseUrl: '../cidade_hd/saida/' + c[0] + '/',
      offsetX: mC[0], offsetZ: mC[1],
      toque: toque, visivel: mostrarInfra, maxDist: c[3] || 32000, passoMax: 24
    });
  });
  function ocupacaoCidade(x, z) {
    for (var i = 0; i < cidadesHD.length; i++) {
      var oc = cidadesHD[i].ocupacao(x, z);
      if (oc >= 0) return oc;
    }
    return -1;
  }
  var rodoviasRR = await criaRodoviasEstado(gl, {
    url: '../cidade_hd/saida/rodovias_rr.bin',
    alturaFn: function (x, z) { return relevo.altura(x, z); },
    aguaFn: ehAguaInfra,
    ignoraViaFn: function (x, z) { return ocupacaoCidade(x, z) >= 0; },
    visivel: mostrarInfra,
    passoMax: 60
  });

  // ---- Mata 3D, árvores procedurais perto do solo, parques, capim, cupinzeiros e fauna aérea
  var mostrarFlora = q.get('flora') !== '0';
  var arvoresPerto = criaArvoresPertoEstado(gl, { relevo: relevo, ocupacaoCidadeFn: ocupacaoCidade, toque: toque, visivel: mostrarFlora });
  var flora3d = await criaFloraEstado(gl, {
    relevo: relevo, bvMetros: mBV, toque: toque, visivel: mostrarFlora,
    ocupacaoCidadeFn: ocupacaoCidade, raio3dFn: function () { return arvoresPerto.raioAtivo(); }
  });
  var subBosque = criaSubBosqueEstado(gl, { relevo: relevo, ocupacaoCidadeFn: ocupacaoCidade, toque: toque, visivel: mostrarFlora });
  var fauna3d = criaFaunaEstado(gl, { relevo: relevo, visivel: mostrarFlora });
  var ultMaskProntas = 0;

  // ---- Camadas documentais (33 Terras Indígenas FUNAI + 15 Municípios IBGE + 280 Cicatrizes INPE + ANA/PM2.5)
  var mostrarDoc = q.get('doc') !== '0';
  var camadasDoc = await criaCamadasDocEstado(gl, {
    alturaFn: function (x, z) { return relevo.altura(x, z); },
    visivel: mostrarDoc
  });

  // ---- Licencas de fogo FEMARH: uma redoma por autorizacao (?licenca=0 desliga)
  var mostrarLicenca = q.get('licenca') !== '0';
  var licencaFogo = null;
  if (mostrarLicenca) {
    try {
      licencaFogo = await criaLicencaEstado(gl, {
        relevo: relevo,
        alturaFn: function (x, z) { return relevo.altura(x, z); },
        visivel: true
      });
    } catch (e) {
      console.warn('licenca_estado:', e);
    }
  }

  // ---- Fumaca volumetrica inclinada pelo vento + cicatriz dos incendios reais
  var mostrarFocos = q.get('focos') !== '0';
  var itensFoco = [];
  var focos4km = [];
  INCENDIOS_4KM.forEach(function (ev) {
    var pt = relevo.paraMetros(ev.lon, ev.lat);
    focos4km.push({ id: ev.id, nome: ev.nome, x: pt[0], z: pt[1] });
    itensFoco.push({ x: pt[0], y: relevo.altura(pt[0], pt[1]), z: pt[1], raio: 520, raioFumaca: 280, altura: 1550, destaque: true });
  });
  try {
    var rEv = await fetch('../../site-atual/eventos_inpe.json');
    if (rEv.ok) {
      var evJson = await rEv.json();
      var listaEv = Array.isArray(evJson) ? evJson : (evJson.eventos || evJson.features || []);
      listaEv.slice(0, 42).forEach(function (ev) {
        var la = ev.lat != null ? ev.lat : (ev.properties && ev.properties.lat);
        var lo = ev.lon != null ? ev.lon : (ev.properties && ev.properties.lon);
        if (typeof la !== 'number' || typeof lo !== 'number') return;
        var pt = relevo.paraMetros(lo, la);
        itensFoco.push({ x: pt[0], y: relevo.altura(pt[0], pt[1]), z: pt[1], raio: 260, raioFumaca: 165, altura: 820, destaque: false });
      });
    }
  } catch (e) {}
  var focos3d = criaFocosEstado(gl, itensFoco, relevo.altura);
  var ponte = null;

  // ---- Painel recolhivel
  var painelAberto = q.get('painel') !== '0';
  function atualizaPainelVis() {
    $('painel').classList.toggle('fechado', !painelAberto);
    $('bPainel').setAttribute('aria-expanded', String(painelAberto));
    $('bPainel').textContent = painelAberto ? '✕ Painel' : '☰ Painel';
  }
  atualizaPainelVis();
  $('bPainel').addEventListener('click', function () { painelAberto = !painelAberto; atualizaPainelVis(); });

  // ---- Autopilot do 1o Voo
  var vooAtivo = false, vooT = 0, DUR_VOO = 48;
  function paraVoo() {
    if (!vooAtivo) return;
    vooAtivo = false;
    $('bVoo1').classList.remove('ligado');
    $('bVoo1').textContent = '▶ 1º Voo: Boa Vista → Tepequém';
  }
  function iniciaVoo() {
    vooAtivo = !vooAtivo;
    if (vooAtivo) {
      vooT = 0;
      $('bVoo1').classList.add('ligado');
      $('bVoo1').textContent = '⏹ Parar 1º Voo';
    } else {
      $('bVoo1').classList.remove('ligado');
      $('bVoo1').textContent = '▶ 1º Voo: Boa Vista → Tepequém';
    }
  }
  $('bVoo1').addEventListener('click', iniciaVoo);
  canvas.addEventListener('pointerdown', paraVoo);
  $('joy').addEventListener('pointerdown', paraVoo);

  $('bSat').classList.toggle('ligado', mostrarSat);
  $('bSat').addEventListener('click', function () {
    mostrarSat = !mostrarSat;
    relevo.defineSat(mostrarSat);
    $('bSat').classList.toggle('ligado', mostrarSat);
  });
  var bLic = $('bLicenca');
  if (bLic) {
    bLic.classList.toggle('ligado', !altaRes);
    bLic.textContent = !altaRes ? 'Licença aberta ✓' : 'Licença aberta';
    bLic.title = 'Alterna para mosaico 100% aberto Sentinel-2 CC-BY (sem Esri) mantendo câmera atual';
    bLic.addEventListener('click', function () {
      var u = new URL(location.href);
      var gCam = relevo.paraGraus(nav.pose.x, nav.pose.z);
      u.searchParams.set('lat', gCam[1].toFixed(5));
      u.searchParams.set('lon', gCam[0].toFixed(5));
      u.searchParams.set('agl', Math.max(2, Math.round(nav.agl)));
      u.searchParams.set('yaw', (-nav.pose.yaw * 180 / Math.PI).toFixed(1));
      u.searchParams.set('pitch', nav.pose.pitch.toFixed(3));
      u.searchParams.set('esri', altaRes ? '0' : '1');
      location.href = u.toString();
    });
  }
  var audioAmb = criaAudioAmbiente();
  var bSom = $('bSom');
  if (bSom) {
    bSom.addEventListener('click', function () {
      var on = audioAmb.alterna();
      bSom.classList.toggle('ligado', on);
      bSom.textContent = on ? '🔊 Som' : '🔇 Som';
    });
  }
  $('bFlora').classList.toggle('ligado', mostrarFlora);
  $('bFlora').addEventListener('click', function () {
    mostrarFlora = !mostrarFlora;
    arvoresPerto.defineVisivel(mostrarFlora);
    flora3d.defineVisivel(mostrarFlora);
    subBosque.defineVisivel(mostrarFlora);
    fauna3d.defineVisivel(mostrarFlora);
    $('bFlora').classList.toggle('ligado', mostrarFlora);
  });
  $('bInfra').classList.toggle('ligado', mostrarInfra);
  $('bInfra').addEventListener('click', function () {
    mostrarInfra = !mostrarInfra;
    cidadesHD.forEach(function (cid) { cid.defineVisivel(mostrarInfra); });
    rodoviasRR.defineVisivel(mostrarInfra);
    $('bInfra').classList.toggle('ligado', mostrarInfra);
  });
  $('bFocos').classList.toggle('ligado', mostrarFocos);
  $('bFocos').addEventListener('click', function () {
    mostrarFocos = !mostrarFocos;
    $('bFocos').classList.toggle('ligado', mostrarFocos);
  });
  var bDoc = $('bDoc');
  if (bDoc) {
    bDoc.classList.toggle('ligado', mostrarDoc);
    bDoc.addEventListener('click', function () {
      mostrarDoc = !mostrarDoc;
      camadasDoc.defineVisivel(mostrarDoc);
      bDoc.classList.toggle('ligado', mostrarDoc);
    });
  }

  function aplicaModoCeu(m) {
    modoCeu = m;
    $('bCeuReal').classList.toggle('ligado', m === 'real');
    $('bMaisNuvens').classList.toggle('ligado', m === 'nuvens');
    $('bPorSol').classList.toggle('ligado', m === 'porsol');
    if (m === 'real') {
      U.nuvensMinEstado = 0;
      ceu = criaCeuReal(U, area, location.search, function () { if (nuvens) nuvens.forcaRegera(); });
    } else if (m === 'nuvens') {
      U.nuvensMinEstado = 0.78;
      ceu = criaCeuReal(U, area, '?tempo=nublado' + (q.get('hora') ? '&hora=' + encodeURIComponent(q.get('hora')) : ''), function () { if (nuvens) nuvens.forcaRegera(); });
    } else if (m === 'porsol') {
      U.nuvensMinEstado = 0.38;
      ceu = criaCeuReal(U, area, '?hora=18:05&tempo=poucas', function () { if (nuvens) nuvens.forcaRegera(); });
    }
    ceu.atualiza(performance.now() + 30000);
    if (nuvens) nuvens.forcaRegera();
  }
  $('bCeuReal').addEventListener('click', function () { aplicaModoCeu('real'); });
  $('bMaisNuvens').addEventListener('click', function () { aplicaModoCeu('nuvens'); });
  $('bPorSol').addEventListener('click', function () { aplicaModoCeu('porsol'); });

  function vaiPara(i) {
    paraVoo();
    var l = LUGARES[i], m = relevo.paraMetros(l[2], l[1]);
    nav.poe(m[0], m[1], l[3], -l[4] * Math.PI / 180, l[5]);
    $('lugar').textContent = l[0];
  }
  var lista = $('lugares');
  var selLugar = $('selLugar');
  if (selLugar) {
    var opt0 = document.createElement('option');
    opt0.value = '';
    opt0.textContent = 'Todos os 15 municípios + serras (' + LUGARES.length + ' destinos)…';
    selLugar.appendChild(opt0);
  }
  LUGARES.forEach(function (l, i) {
    if (i < 8) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = l[0];
      b.addEventListener('click', function () { vaiPara(i); });
      lista.appendChild(b);
    }
    if (selLugar) {
      var op = document.createElement('option');
      op.value = String(i);
      op.textContent = l[0];
      selLugar.appendChild(op);
    }
  });
  if (selLugar) {
    selLugar.addEventListener('change', function () {
      if (selLugar.value === '') return;
      vaiPara(Number(selLugar.value));
    });
  }
  var pousos = $('pousos');
  INCENDIOS_4KM.forEach(function (ev) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = '🔥 ' + ev.nome;
    b.title = 'Pousar na cena 3D de 4 km (' + ev.ha + ' ha)';
    b.addEventListener('click', function () { location.href = 'gl.html?id=' + encodeURIComponent(ev.id); });
    pousos.appendChild(b);
  });

  var idProximo = '';
  $('bPousoProximo').addEventListener('click', function () {
    if (idProximo) location.href = 'gl.html?id=' + encodeURIComponent(idProximo);
  });

  // Posicao inicial: parametros explicitos ?lat=...&lon=...&agl=...&yaw=...&pitch=... ou ?lugar=0..5
  if (q.has('lat') && q.has('lon')) {
    var mp0 = relevo.paraMetros(+q.get('lon'), +q.get('lat'));
    var agl0 = q.has('agl') ? +q.get('agl') : 250;
    var yaw0 = q.has('yaw') ? -(+q.get('yaw')) * Math.PI / 180 : 0;
    var pitch0 = q.has('pitch') ? +q.get('pitch') : -0.18;
    nav.poe(mp0[0], mp0[1], agl0, yaw0, pitch0);
    $('lugar').textContent = 'Câmera livre';
  } else {
    var lugar0 = Math.max(0, Math.min(LUGARES.length - 1, +q.get('lugar') || 0));
    vaiPara(lugar0);
    if (q.get('voo1') === '1') iniciaVoo();
  }
  $('carga').classList.add('fim');
  ponte = criaPonteRealidade(gl, { relevo: relevo, nav: nav, ceu: ceu, U: U, canvas: canvas, paraVoo: paraVoo });

  function encheUBO(pose, tempo, perto, longe) {
    var ox = Math.floor(pose.x / PASSO_ORIGEM) * PASSO_ORIGEM, oz = Math.floor(pose.z / PASSO_ORIGEM) * PASSO_ORIGEM, i, k;
    var fovBase = U.fovDeg ? (U.fovDeg * Math.PI / 180) : FOV;
    var fov = fovBase / Math.max(1, nav.zoom || 1);
    perspectiva(proj, fov, W / H, perto, longe);
    vistaProj(vp, proj, pose.x - ox, pose.y, pose.z - oz, pose.yaw, pose.pitch, eixos);
    for (i = 0; i < 16; i++) f[i] = vp[i];
    f[16] = pose.x - ox; f[17] = pose.y; f[18] = pose.z - oz; f[19] = tempo;
    f[20] = ox; f[21] = 0; f[22] = oz; f[23] = U.fogMeia;
    f[24] = U.fogCor[0]; f[25] = U.fogCor[1]; f[26] = U.fogCor[2]; f[27] = U.brilho;
    f[28] = U.sol[0]; f[29] = U.sol[1]; f[30] = U.sol[2]; f[31] = U.fase;
    f[32] = U.zenite[0]; f[33] = U.zenite[1]; f[34] = U.zenite[2]; f[35] = U.banda;
    f[36] = U.largFrente; f[37] = U.larguraLinha; f[38] = U.vento; f[39] = L;
    var t = Math.tan(fov / 2), tx = t * W / H;
    for (k = 0; k < 3; k++) { f[40 + k] = eixos.R[k] * tx; f[44 + k] = eixos.U[k] * t; f[48 + k] = eixos.F[k]; }
    f[43] = 0; f[47] = nav.agl; f[51] = U.nuvens == null ? 0.3 : U.nuvens;
    var sn = U.sombraN;
    if (sn && sn.forca > 0) { f[52] = (ox - sn.cx) / sn.lado + 0.5; f[53] = (oz - sn.cz) / sn.lado + 0.5; f[54] = 1 / sn.lado; f[55] = sn.forca; } else f[55] = 0;
    f[56] = U.luzCam == null ? 1 : U.luzCam;
    f[57] = U.exposicao == null ? 1 : U.exposicao; // o céu usa a exposição (pupila): sem isto fica 0 e o céu sai preto
    f[59] = U.ventoAng == null ? 0.7 : U.ventoAng;
    ubo.sobe();
    return { ox: ox, oz: oz };
  }

  var ultimo = performance.now(), t0 = ultimo, fpsN = 0, fpsT = ultimo, fps = 0, hudT = 0, ultBlocosInfra = 0, ultHidroInfra = 0, ultHidroReancoraMs = 0;
  var dts = new Float32Array(180), dtIdx = 0, dtLen = 0, jsMs = 0;
  var est = { fps: 0, pior1: 0, jsMs: 0, draws: 0, tris: 0, nos: 0, blocos: 0, sat: 0, arvores: 0 };
  function calculaPior1() {
    if (dtLen < 10) return fps;
    var arr = Array.from(dts.subarray(0, dtLen)).sort(function (a, b) { return b - a; });
    var n1 = Math.max(1, Math.ceil(arr.length * 0.01));
    var soma = 0;
    for (var i = 0; i < n1; i++) soma += arr[i];
    var mediaMs = soma / n1;
    return mediaMs > 0.1 ? 1000 / mediaMs : 0;
  }
  function resumoMedicao() {
    return {
      fps: +est.fps.toFixed(1),
      pior1: +est.pior1.toFixed(1),
      jsMs: +est.jsMs.toFixed(2),
      draws: est.draws,
      tris: Math.round(est.tris),
      blocos: est.blocos,
      sat: est.sat,
      arvores: est.arvores,
      arv3d: arvoresPerto.estado.arvores,
      subBosque: subBosque.estado.plantas,
      agl: Math.round(nav.agl),
      escala: +escala.toFixed(2),
      tela: W + 'x' + H,
      lugar: $('lugar').textContent
    };
  }
  var bCopiar = $('bCopiar');
  if (bCopiar) {
    bCopiar.addEventListener('click', function () {
      var m = resumoMedicao();
      var txt = 'Voo RR (' + m.lugar + ', ' + m.agl + 'm AGL, ' + m.tela + '): ' +
        m.fps + ' fps (pior 1%: ' + m.pior1 + ') | JS ' + m.jsMs + ' ms | ' +
        m.draws + ' draws | ' + Math.round(m.tris / 1000) + 'k tri | mata ' + m.arvores + ' (3D ' + m.arv3d + ', sub ' + m.subBosque + ')';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () {
          bCopiar.textContent = 'copiado ✓';
          setTimeout(function () { bCopiar.textContent = 'copiar medição'; }, 1800);
        }).catch(function () { window.prompt('Copie a medição:', txt); });
      } else {
        window.prompt('Copie a medição:', txt);
      }
    });
  }
  var filaReancora = [], filaKeys = new Set();
  function agendaReancora(chave, fn) {
    if (filaKeys.has(chave)) return;
    filaKeys.add(chave);
    filaReancora.push([chave, fn]);
  }
  function quadro(agora) {
    requestAnimationFrame(quadro);
    var tFrameIni = performance.now();
    var dtMs = agora - ultimo;
    // Descarta os primeiros 1.5 s de aquecimento (carga inicial) para medir pior 1% em regime estavel
    if (agora - t0 > 1500 && dtMs > 0.5 && dtMs < 500) {
      dts[dtIdx] = dtMs;
      dtIdx = (dtIdx + 1) % dts.length;
      if (dtLen < dts.length) dtLen++;
    }
    var dt = Math.min(0.1, dtMs / 1000); ultimo = agora;
    var prAtual = relevo.prontos();
    var hVerAtual = relevo.hidroVersao ? relevo.hidroVersao() : 0;
    var hPendAtual = relevo.hidroPendentes ? relevo.hidroPendentes() : 0;
    if (hVerAtual > ultHidroInfra && hPendAtual === 0 && agora - ultHidroReancoraMs > 1500) {
      ultHidroInfra = hVerAtual;
      ultHidroReancoraMs = agora;
      cidadesHD.forEach(function (cid, idxCid) {
        agendaReancora('cid_' + idxCid, function () { cid.reancora(); });
      });
      agendaReancora('rodovias', function () { rodoviasRR.reancora(); });
    }
    if (prAtual !== ultBlocosInfra && relevo.pendentes() === 0 && prAtual > ultBlocosInfra) {
      ultBlocosInfra = prAtual;
      cidadesHD.forEach(function (cid, idxCid) {
        agendaReancora('cid_' + idxCid, function () { cid.reancora(); });
      });
      agendaReancora('rodovias', function () { rodoviasRR.reancora(); });
      agendaReancora('focos', function () { focos3d.reancora(relevo.altura); });
      agendaReancora('arv3d', function () { arvoresPerto.reancora(); });
      agendaReancora('flora', function () { flora3d.reancora(); });
      agendaReancora('sub', function () { subBosque.reancora(); });
      agendaReancora('doc', function () { camadasDoc.reancora(); });
      if (licencaFogo) agendaReancora('licenca', function () { licencaFogo.reancora(); });
      if (ponte) agendaReancora('ponte', function () { ponte.reancora(); });
    }
    var nProntasCid = 0;
    for (var ci = 0; ci < cidadesHD.length; ci++) if (cidadesHD[ci].estado.pronto) nProntasCid++;
    if (nProntasCid !== ultMaskProntas) {
      ultMaskProntas = nProntasCid;
      agendaReancora('rodovias', function () { rodoviasRR.reancora(); });
      agendaReancora('arv3d', function () { arvoresPerto.reancora(); });
      agendaReancora('flora', function () { flora3d.reancora(); });
      agendaReancora('sub', function () { subBosque.reancora(); });
      agendaReancora('doc', function () { camadasDoc.reancora(); });
      if (licencaFogo) agendaReancora('licenca', function () { licencaFogo.reancora(); });
      if (ponte) agendaReancora('ponte', function () { ponte.reancora(); });
    }
    if (filaReancora.length) {
      var tR = filaReancora.shift();
      filaKeys.delete(tR[0]);
      tR[1]();
    }
    if (vooAtivo) {
      vooT += Math.max(0, dt); // dt pode ser negativo no 1º quadro (rAF antes do performance.now() do início): u < 0 dava A indefinido
      var u = Math.max(0, Math.min(1, vooT / DUR_VOO));
      var segs = ROTA_VOO1.length - 1, posF = u * segs, i0 = Math.min(segs - 1, Math.floor(posF)), tf = posF - i0;
      tf = tf * tf * (3 - 2 * tf);
      var A = ROTA_VOO1[i0], B = ROTA_VOO1[i0 + 1];
      var lat = A.lat + (B.lat - A.lat) * tf, lon = A.lon + (B.lon - A.lon) * tf;
      var aglV = A.agl + (B.agl - A.agl) * tf, yawV = -(A.yawDeg + (B.yawDeg - A.yawDeg) * tf) * Math.PI / 180;
      var pitchV = A.pitch + (B.pitch - A.pitch) * tf;
      var mp = relevo.paraMetros(lon, lat);
      nav.poe(mp[0], mp[1], aglV, yawV, pitchV);
      $('lugar').textContent = A.rotulo;
      if (u >= 1) paraVoo();
    } else {
      nav.atualiza(dt, Math.min(40, relevo.pendentes()));
      if (nav.agl < 12) {
        var pe = arvoresPerto.empurra(nav.pose.x, nav.pose.z, 0.45);
        nav.pose.x = pe[0]; nav.pose.z = pe[1];
      }
    }
    var pose = nav.pose, agl = nav.agl, g = relevo.paraGraus(pose.x, pose.z);
    area.lat = g[1]; area.lon = g[0];
    ceu.atualiza(agora);
    U.fogMeia = (14000 + agl * 4) * (U.fogFator || 1);
    var horizonte = 3570 * Math.sqrt(Math.max(pose.y, 50));
    var longe = Math.min(500000, horizonte * 1.6 + 30000), perto = Math.max(0.3, Math.min(250, agl * 0.05));
    if (nuvens) nuvens.atualiza(dt, pose, agl);
    arvoresPerto.atualiza(dt, pose, agl);
    flora3d.atualiza(dt, pose, agl);
    subBosque.atualiza(dt, pose, agl);
    fauna3d.atualiza(dt, pose, agl);
    focos3d.atualiza(dt, pose, U.ventoNuvem);
    camadasDoc.atualiza(agl);
    if (audioAmb.ativo()) {
      var hdAudio = relevo.hidro ? relevo.hidro(pose.x, pose.z) : null;
      var bioAudio = relevo.bioma(pose.x, pose.z);
      var fPerto = 0;
      if (mostrarFocos && agl < 900) {
        for (var fi2 = 0; fi2 < itensFoco.length; fi2++) {
          var fd2 = Math.hypot(pose.x - itensFoco[fi2].x, pose.z - itensFoco[fi2].z);
          if (fd2 < 700) fPerto = Math.max(fPerto, 1 - fd2 / 700);
        }
      }
      audioAmb.atualiza(dt, {
        agl: agl,
        vel: nav.velocidade,
        chuva: ceu.estado && ceu.estado.tempo ? ceu.estado.tempo.chuva : 0,
        agua: hdAudio && hdAudio.temHidro ? Math.max(hdAudio.agua, bioAudio.agua) : bioAudio.agua,
        mata: hdAudio && hdAudio.temHidro ? Math.max(hdAudio.mata, bioAudio.mata) : bioAudio.mata,
        fogo: fPerto,
        solY: U.sol[1]
      });
    }
    for (var ii = 0; ii < cidadesHD.length; ii++) cidadesHD[ii].atualiza(dt, pose, agl);
    var o = encheUBO(pose, (agora - t0) / 1000, perto, longe);
    relevo.seleciona(pose, vp, o.ox, o.oz, longe);
    if (ponte) ponte.atualiza(pose, vp, o.ox, o.oz, W, H);

    R.draws = 0; R.tris = 0; atual = null;
    gl.viewport(0, 0, W, H); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(U.fogCor[0], U.fogCor[1], U.fogCor[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    relevo.desenha(R, gl);
    rodoviasRR.desenha(R, gl);
    for (var jj = 0; jj < cidadesHD.length; jj++) cidadesHD[jj].desenha(R, gl);
    flora3d.desenha(R, gl);
    arvoresPerto.desenha(R, gl);
    subBosque.desenha(R, gl);
    fauna3d.desenha(R, gl);
    if (ponte) ponte.desenha(R, gl);
    R.usa(pCeu); gl.uniform1f(pCeu.u.uNuvem2D, U.nuvens2D == null ? 1 : U.nuvens2D); gl.depthMask(false);
    gl.bindVertexArray(vao0); gl.drawArrays(gl.TRIANGLES, 0, 3); R.conta(3, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    camadasDoc.desenhaTransp(R, gl);
    if (mostrarFocos) focos3d.desenhaTransp(R, gl);
    if (licencaFogo) licencaFogo.desenhaTransp(R, gl);
    if (nuvens) nuvens.desenhaTransp(R, gl);
    chuva.desenhaTransp(R, gl);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
    jsMs = jsMs * 0.9 + (performance.now() - tFrameIni) * 0.1;

    fpsN++;
    if (agora - fpsT > 1000) { fps = fpsN * 1000 / (agora - fpsT); fpsN = 0; fpsT = agora; }
    if (agora - hudT > 250) {
      hudT = agora;
      est.fps = fps; est.pior1 = calculaPior1(); est.jsMs = jsMs; est.draws = R.draws; est.tris = R.tris; est.nos = relevo.nos(); est.blocos = relevo.prontos();
      est.sat = relevo.satProntos(); est.arvores = flora3d.estado.instancias;
      $('pos').textContent = Math.abs(g[1]).toFixed(3) + '° ' + (g[1] >= 0 ? 'N' : 'S') + '  ' + Math.abs(g[0]).toFixed(3) + '° O · ' +
        Math.round(pose.y) + ' m alt · ' + Math.round(agl) + ' m sobre chão · ' + Math.round(nav.velocidade * 3.6) + ' km/h';
      var tp = ceu.estado.tempo || {};
      var totPct = Math.round((tp.nuvens != null ? tp.nuvens : 0) * 100);
      var bxPct = Math.round((tp.baixas != null ? tp.baixas : (tp.nuvens || 0)) * 100);
      var mdPct = Math.round((tp.medias != null ? tp.medias : (tp.nuvens || 0) * 0.5) * 100);
      var alPct = Math.round((tp.altas != null ? tp.altas : 0) * 100);
      var descClima = tp.descricao || (tp.chuva > 0 ? 'Chuva' : (totPct >= 75 ? 'Nublado / encoberto' : totPct >= 30 ? 'Parcialmente nublado' : 'Céu limpo'));
      var txtClima = (totPct >= 70 ? '☁️ ' : totPct >= 25 ? '⛅ ' : '☀️ ') + descClima + ' · ' + totPct + '% nuvens (B ' + bxPct + '% · M ' + mdPct + '% · A ' + alPct + '%)';
      if (isFinite(tp.tempC)) txtClima += ' · ' + Math.round(tp.tempC) + '°C';
      if (isFinite(tp.vento)) txtClima += ' · vento ' + Math.round(tp.vento) + ' km/h';
      if (tp.chuva > 0) txtClima += ' · chuva ' + tp.chuva.toFixed(1) + ' mm/h';
      txtClima += ' · ' + (tp.fonte === 'Open-Meteo' ? 'Open-Meteo' : tp.fonte === 'teste' ? 'Modo teste' : 'Padrão');
      $('clima').textContent = txtClima;
      var elGeo = $('contextoGeo');
      if (elGeo) {
        var cg = camadasDoc.descrevePonto(pose.x, pose.z);
        if (cg) {
          var pGeo = [];
          pGeo.push(cg.municipio ? ('Município: ' + cg.municipio) : 'Fora dos limites de RR');
          if (cg.ti) pGeo.push('TI ' + cg.ti.nome + (cg.ti.etnia ? ' (' + cg.ti.etnia + ')' : ''));
          if (cg.ana) pGeo.push(cg.ana.nome + ' (' + cg.ana.semChuva + 'd sem chuva)');
          if (cg.ar) pGeo.push('PM2.5 ' + cg.ar.pm25.toFixed(1) + ' µg/m³');
          elGeo.textContent = pGeo.join(' · ') + ' [medido]';
        }
      }
      $('mtxt').textContent = fps.toFixed(0) + ' qps (p1% ' + est.pior1.toFixed(0) + ') · JS ' + jsMs.toFixed(1) + ' ms · ' + R.draws + ' desenhos · ' + (R.tris / 1000).toFixed(0) + ' mil tri · sat ' +
        est.sat + (relevo.satPendentes() ? '+' + relevo.satPendentes() : '') + (flora3d.estado.ativo ? ' · mata ' + est.arvores : '');

      // Banner de pouso automatico quando voando baixo perto de um incendio de 4 km
      var melhor = null, bestD = 10000;
      if (agl < 2500) {
        for (var fi = 0; fi < focos4km.length; fi++) {
          var fd = Math.hypot(pose.x - focos4km[fi].x, pose.z - focos4km[fi].z);
          if (fd < bestD) { bestD = fd; melhor = focos4km[fi]; }
        }
      }
      if (melhor) {
        idProximo = melhor.id;
        $('avisoPouso').style.display = 'block';
        $('bPousoProximo').textContent = '🔥 ' + melhor.nome + ' (' + (bestD / 1000).toFixed(1) + ' km) — Pousar na floresta 3D →';
      } else {
        idProximo = '';
        $('avisoPouso').style.display = 'none';
      }
    }
  }
  requestAnimationFrame(quadro);
  var pacote3dInfo = {
    qualidade: qualidade,
    origem: origemPacote,
    zonas: zonasRegionais.length,
    marcos: (marcosParam && Array.isArray(marcosParam.marcos)) ? marcosParam.marcos.length : 0,
    municipios: Object.keys(perfisMun).length
  };
  try { criaBotaoReporta(function () { return { tela: 'estado.html (voo do estado)', pose: nav.pose, chao: nav.chao, fps: null }; }, $('bCopiar')); } catch (e) { console.error('reporta:', e); }
  window.__estado = { nav: nav, relevo: relevo, U: U, R: R, est: est, medicao: resumoMedicao, ceu: ceu, nuvens: nuvens, cidadesHD: cidadesHD, rodoviasRR: rodoviasRR, arvoresPerto: arvoresPerto, flora3d: flora3d, subBosque: subBosque, fauna3d: fauna3d, focos3d: focos3d, camadasDoc: camadasDoc, licencaFogo: licencaFogo, ponte: ponte, pacote3d: pacote3dInfo, vaiPara: vaiPara, iniciaVoo: iniciaVoo, aplicaModoCeu: aplicaModoCeu };
}

inicia().catch(function (e) {
  console.error(e);
  var c = $('carga'); c.classList.remove('fim'); c.textContent = 'Não consegui abrir o voo: ' + (e && e.message ? e.message : e);
});
