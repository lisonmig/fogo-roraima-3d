/* gl/mundo.js — mundo em blocos em WebGL2 PURO (sem three.js). Mesma lógica de ../mundo.js:
   dados -> campo -> blocos de terreno em 4 níveis, flora por parcelas, fogo "Rever", navegação, medidor e qualidade automática.
   Trabalho de geração fatiado em <= 3 ms por quadro (fila por prioridade, com cancelamento).
   GANCHOS do passo 4: window.__mundo.ganchos.extras (objetos { atualiza(dt, pose, agl), desenha(R, gl) } desenhados
   entre o relevo e o céu: é onde entra o anel perto com a mata de floresta-amazonia/mata.js, janela de 11 x 11 células
   de 10 m) e campo.chao / campo.dossel (já existem em campo.js; dados.chao/dossel são carregados por gl/dados.js). */
import { carregaDados } from './dados.js';
import { criaMascara, canvasCor, irregularizaCicatriz } from '../mascara.js';
import { calculaUmidade, tracadoIgarape } from '../hidro.js';
import { calculaLeito, leGrade } from '../leito.js';
import { resumoAna, textoAna, efeitoNoIgarape } from '../nivel_ana.js';
import { criaTerreno } from './terreno.js';
import { avancaFase } from '../linha_fogo.js';
import { criaFlora } from './flora.js';
import { criaFogo } from './fogo.js';
import { criaNavegacao } from '../navega.js';
import { criaMedidor } from '../medidor.js';
import { criaUI, criaPainelCamadas } from '../ui.js';
import { ativaCamadas } from './camadas_gl.js';
import { criaCardOrigem } from '../ui_origem.js';
import { criaSecaoPassivos } from '../ui_passivos.js';
import { TIPOS, TABELA } from '../plantas.js';
import { criaBancada } from './bancada.js';
import { abreGL } from './nucleo.js';
import { texCanvas, texRuido, criaTexTempo, carregaFlipbooksFx, criaTexDossel } from './texturas.js';
import { criaCena } from './cena.js';
import { criaPerto } from './perto.js';
import { carregaAtlasBiomas } from './atlas_biomas.js';
import { criaCeuReal } from './ceu_real.js';
import { criaChuva } from './chuva.js';
import { criaNuvens } from './nuvens_cena.js'; // 4 km (gl.html): nuvens por gênero (generos_nuvem.js); a versão do estado é nuvens.js
import { criaCopa3d } from './copa3d.js';
import { criaTouceiras } from './touceiras.js';
import { criaSubBosque } from './sub_bosque.js';
import { leVitrine } from './vitrine.js';
import { criaArvores } from './arvore.js';
import { criaEsqueletos } from './regiao.js';
import { criaInfra3d } from './infra3d.js';
import { criaAudioAmbiente } from './audio_ambiente.js';
import { criaFeixesSol } from './feixes_sol.js';
import { criaArVivo } from './ar_vivo.js';
import { criaEspectrograma } from './espectrograma.js';
import { criaBiopsia } from './biopsia.js';
import { criaCopasAlto } from './copas_alto.js';
import { criaArvoresScan } from './arvores_scan.js';
import { criaCapimCampo } from './capim_campo.js';
import { criaPupila } from './pupila.js';
import { criaFauna } from './fauna.js';
import { criaAncoras } from './ancoras.js';
import { criaPainelMarcadores, criaRepositorio } from '../marcadores.js';
import '../painel_legendas.js'; // painel único de legendas (as seções são registradas pelas camadas)
import { criaBotaoReporta } from '../reporta.js';
import { criaFumacaReal } from './fumaca_real.js';
import { criaPos } from './pos.js';
import { paramsDe, nevoaCombinada } from './pos_logica.js';

var B = window.MundoBlocos, $ = function (id) { return document.getElementById(id); };
var ENT = window.MundoEntrada.lerEntrada(location.search);
var ORCAMENTO_MS = 3, ORCAMENTO_CARGA_MS = 14, ORCAMENTO_BYTES = 65536, INTERVALO_SEL_MS = 200, INTERVALO_SEL_PARADO_MS = 600, PLAY_S = 45, TAM_TERRENO = 250, TAM_FINA = 80, TAM_GROSSA = 160;
var NIVEIS = {
  3: { terr: [380, 900, 1900, 7000], max: [12, 40, 130, 256], fina: [60, 380], grossa: 2300, escala: 0.85 },
  2: { terr: [260, 700, 1600, 7000], max: [8, 28, 100, 256], fina: [45, 300], grossa: 1800, escala: 0.8 },
  1: { terr: [180, 500, 1300, 7000], max: [5, 20, 70, 256], fina: [32, 200], grossa: 1200, escala: 0.75 }
};
var VAGAS = [14, 46, 136, 256];

/* etapa da abertura: aparece na tela de carga e vai ao registro do servidor de teste (gl.html), para saber onde o tablet para */
function etapa(nome) { window.__etapa = nome; if (window.__relata) window.__relata('etapa', nome); }

/* linha da fumaça no painel (fumaca_real.js chama com o dado, ou com null se a primeira busca falhar) */
function escreveFumaca(f) {
  var el = document.getElementById('fumacaAgora'); if (!el) return;
  var aod = f ? f.aod.toFixed(2).replace('.', ',') : '';
  el.textContent = !f ? 'Fumaça agora: sem dado (ESTIMADO: ar limpo)' : f.teste ? 'Fumaça agora: AOD ' + aod + ' (TESTE ?aod=)' : 'Fumaça agora: AOD ' + aod + ' (ESTIMADO, CAMS)';
}

async function inicia() {
  etapa('baixando os dados da área');
  var dados = await carregaDados(ENT.id, { sintetico: ENT.sintetico });
  var area = dados.area, L = area.lado_m;
  etapa('desenhando a cicatriz');
  await new Promise(function (r) { setTimeout(r, 0); }); // deixa a tela de carga atualizar
  /* NÍVEL DA ÁGUA pela régua da ANA mais próxima, na data do incêndio (MEDIDO); o efeito nos igarapés é ESTIMADO */
  var ev = area.evento || {}, hojeISO = new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
  var anaFogo = resumoAna(dados.ana, ev.d0 || hojeISO), anaHoje = resumoAna(dados.ana, hojeISO);
  var efAgua = anaFogo && new URLSearchParams(location.search).get('ana') !== '0' ? anaFogo.efeito : null; // ?ana=0: água como no mapa, para comparar
  var masc = criaMascara(area, efAgua); dados.avisosExtra = masc.avisos;
  dados.anaTexto = [textoAna(anaFogo)].concat(anaHoje && anaFogo && anaHoje.data !== anaFogo.data ? ['Hoje (' + anaHoje.data.split('-').reverse().join('/') + '): ' + String(anaHoje.cm).replace('.', ',') + ' cm, ' + anaHoje.classe + ' (o mundo mostra a água da data do incêndio).'] : []);
  dados.anaResumo = { fogo: anaFogo, hoje: anaHoje };
  irregularizaCicatriz(masc, parseInt(area.id, 10) || 7); // borda irregular (ilustração); o contorno medido do INPE continua desenhado
  etapa('montando o relevo');
  var campo = window.MundoCampo.criaCampo(dados, masc);
  /* leito dos igarapés que sempre desce rio abaixo (leito.js, ESTIMADO): medido no chão, no mesmo traçado da máscara */
  var tracados = (area.rios || []).map(function (r, ir) { return r.fonte === 'drenagem' ? tracadoIgarape(r.pts, r.largura_m, ir + 1) : r.pts; });
  var leito = calculaLeito(area.rios || [], tracados, campo.chao, L);
  campo.defineLeito(function (x, z, out) { return leGrade(leito.grade, x, z, out); });
  if (new URLSearchParams(location.search).get('leito') === '0') campo.defineLeito(null); // ?leito=0: relevo como antes, para comparar
  etapa('molhando as baixadas');
  var hid = calculaUmidade(masc.rgba, masc.n, L, campo.chao, campo.classe); // HAND: brejo e baixada alagável perto da água (ESTIMADO), no nível de sempre
  masc.canvas.getContext('2d').putImageData(new ImageData(masc.rgba, masc.n, masc.n), 0, 0); dados.hidro = hid;

  // ---- contexto e texturas
  var canvas = document.createElement('canvas'); canvas.id = 'tela';
  var gl = abreGL(canvas);
  if (!gl) throw new Error('este aparelho não abriu o WebGL2');
  var base = Math.min(window.devicePixelRatio || 1, 1.25);
  var toque = (navigator.maxTouchPoints || 0) > 0 && Math.min(window.innerWidth, window.innerHeight) < 1000;
  var nivel = ENT.nivel || (toque ? 2 : 3), escala = NIVEIS[nivel].escala;
  document.body.insertBefore(canvas, document.body.firstChild);
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); contextoPerdido(); });
  canvas.addEventListener('webglcontextrestored', function () { location.reload(); });
  texCanvas(gl, 0, canvasCor(dados.cor), {}); texCanvas(gl, 1, masc.canvas, {}); texRuido(gl);
  var tempoTex = criaTexTempo(gl, area.classes.n, L);

  // ---- uniformes da cena (valores; o UBO é montado em cena.js)
  var U = {
    fogCor: [0.70, 0.79, 0.86], fogMeia: 1800, fase: 2, banda: 0.02, largFrente: 14, larguraLinha: 1.6, vento: 0.6, brilho: 1,
    exposicao: 1, lente: 0, ventoAng: 0.7,
    sol: (function () { var v = [0.42, 0.78, 0.46], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })(), zenite: [0.26, 0.5, 0.84]
  };
  var ceu = criaCeuReal(U, area, location.search); // sol da hora real + nuvens e chuva de agora
  var fumacaReal = criaFumacaReal(U, area, location.search, escreveFumaca); // fumaça de agora (AOD do CAMS) ou ?aod=
  function aplicaResolucao() {
    var pr = base * escala, w = Math.max(2, Math.round(window.innerWidth * pr)), h = Math.max(2, Math.round(window.innerHeight * pr));
    canvas.width = w; canvas.height = h; canvas.style.width = window.innerWidth + 'px'; canvas.style.height = window.innerHeight + 'px';
    if (R) R.redimensiona(w, h);
  }
  var R = null;

  // ---- terreno, flora, fogo, cena (todos os programas compilam aqui)
  var gT = B.criaGrade(L, TAM_TERRENO), gF = B.criaGrade(L, TAM_FINA), gG = B.criaGrade(L, TAM_GROSSA);
  var terreno = criaTerreno(gl, campo, gT, VAGAS, { chao: true }); // passo 4: o relevo segue o CHÃO (sem copas)
  var OFF_F = gT.total, OFF_G = OFF_F + gF.total, semente = B.sorteio.semente(area.id || ENT.id);
  var fogo = criaFogo(gl, { campo: campo, dados: dados, mascara: masc, U: U, aoCalcular: function (fn) { tempoTex.atualiza(fn); } });
  var atlas = await carregaAtlasBiomas(gl); // médio e longe: células assadas do atlas_biomas (texturas 9, 10 e 11)
  var fx = await carregaFlipbooksFx(gl); // flipbooks 4x4 de fogo e fumaça
  var vitrine = leVitrine(location.search, ENT.pose); // ?vitrine=N: um indivíduo sozinho numa clareira, para ver e fotografar
  var flora = criaFlora(gl, campo, TIPOS, TABELA, gF.total + gG.total, semente, {
    atlas: atlas, temDossel: !!dados.dossel, vitrine: vitrine,
    estado: function (x, z) { return campo.queimada(x, z) > 0.5 ? 1 + fogo.hora(x, z) : 0; } // cicatriz + hora de chegada, assados na instância
  });
  fogo.criaContorno();
  R = criaCena(gl, { U: U, terreno: terreno, flora: flora, fogo: fogo, lado: L, atlas: atlas, fx: fx });
  var pos = criaPos(gl, R, U, { desligado: new URLSearchParams(location.search).get('pos') === '0' }); // pós-efeito da fumaça (?pos=0 desliga)
  aplicaResolucao(); R.defQT(1); R.defNivel(efAgua || efeitoNoIgarape(null)); // régua da ANA: lâmina dentro do leito e cor do chão das baixadas
  var subBosque = null, copa3d = null;
  var ancoras = criaAncoras(B, campo, TABELA, semente); // ILUSTRAÇÃO: uma lista de árvores para perto, cartão e copa de cima
  criaTexDossel(gl, campo, L, ancoras); // teto do dossel + âncoras de copa por célula: o mosaico de cima usa as MESMAS árvores (progs_terreno.js)
  var perto = criaPerto(gl, { R: R, campo: campo, semente: semente, ancoras: ancoras, temDossel: !!dados.dossel, vitrine: vitrine, esqueleto: vitrine || new URLSearchParams(location.search).get('esqueletos') === '0' ? null : criaEsqueletos(area.lat), /* ?esqueletos=0: árvores grandes da mata voltam a tronco + cartões */ aoEsqueletos: function (v, l) { if (arvores) arvores.porVaga(v, l); }, semSub: function () { return subBosque && subBosque.estado.plantas > 0; }, raioCopa3d: function () { return copa3d ? copa3d.raio() : 0; } });
  R.extras.push(perto);
  subBosque = criaSubBosque(gl, { campo: campo, nivel: nivel, vitrine: vitrine });
  R.extras.push(subBosque); // plantas escaneadas (Poly Haven, CC0) no chão, em volta da câmera
  var touceiras = criaTouceiras(gl, { campo: campo, vitrine: vitrine, ancoras: ancoras, raio: function () { return copa3d ? copa3d.raio() : 0; } }); // tabocais e palmeiras por código
  R.extras.push(touceiras);
  var arvores = criaArvores(gl, { campo: campo, raio: function () { return copa3d ? Math.min(48, copa3d.raio()) : 48; } }); // árvores com esqueleto (galhos curvos, folhas nas pontas): hoje, o espécime da vitrine
  if (vitrine && vitrine.e.galhos) {
    var esqV = arvores.adiciona(vitrine.esp, vitrine.e, vitrine.x, vitrine.z, 20261205 + vitrine.esp);
    if (esqV) vitrine.meioCopa = esqV.meioCopa; // a câmera "copa" mira a folhagem de verdade, não a estimativa pela altura
  }
  R.extras.push(arvores);
  var arvoresScan = vitrine || new URLSearchParams(location.search).get('arvoresScan') === '0' ? null : criaArvoresScan(gl, { flora: flora, nivel: nivel }); // ?arvoresScan=0 volta aos cartões do lavrado
  if (arvoresScan) R.extras.push(arvoresScan);
  var capimCampo = vitrine || new URLSearchParams(location.search).get('capim') === 'tufos' ? null : criaCapimCampo(gl, { campo: campo, nivel: nivel, lado: L }); // ?capim=tufos volta aos tufos-cartão
  if (capimCampo) { R.extrasPrimeiro.push(capimCampo); R.extras.push({ atualiza: capimCampo.atualiza, desenha: function () {} }); flora.porTipo[3].visivel = false; }
  function tufosDeFora(px, pz, raio, out, n, max) { return arvores.tufos(px, pz, raio, out, touceiras.tufos(px, pz, raio, out, n, max), max); }
  if (new URLSearchParams(location.search).get('copa3d') !== '0') copa3d = criaCopa3d(gl, { perto: perto, nivel: nivel, extras: tufosDeFora, vitrine: vitrine }); // ?copa3d=0 volta aos cartões
  if (copa3d) R.extras.push(copa3d); // copa inventada: folhagem 3D por código no lugar dos cartões de copa perto da câmera
  var copasAlto = new URLSearchParams(location.search).get('copasAlto') === '0' ? null : criaCopasAlto(gl, { campo: campo, R: R, U: U, B: B, tabela: TABELA, ancoras: ancoras, semente: semente, nivel: function () { return nivel; } }); // ?copasAlto=0 volta ao mosaico chapado
  if (copasAlto) R.extras.push(copasAlto); // de cima (> 40 m), cada copa da mata é um volume 3D
  var nuvens = new URLSearchParams(location.search).get('nuvens3d') === '0' ? null : criaNuvens(gl, U, { campo: campo, lado: L, nivel: nivel }); // ?nuvens3d=0 volta ao céu só pintado
  if (nuvens) { R.extras.push(nuvens); R.extrasTransp.push(nuvens); U.nuvens2D = 0.45; }
  var qLab = new URLSearchParams(location.search);
  var infra3d = criaInfra3d(gl, {
    alturaFn: function (x, z) { return campo.chao(x, z); },
    baseUrl: '../infra/saida/' + encodeURIComponent(area.id || ENT.id) + '/',
    lado: L,
    curvatura: false,
    visivel: qLab.get('infra') !== '0'
  });
  R.extras.push(infra3d);
  var bInfra = $('bInfra');
  if (bInfra) {
    bInfra.classList.toggle('ligado', infra3d.visivel());
    bInfra.addEventListener('click', function () {
      var novo = !infra3d.visivel();
      infra3d.defineVisivel(novo);
      bInfra.classList.toggle('ligado', novo);
    });
  }
  var bSolo2 = $('bSolo2');
  if (bSolo2) {
    var solo2Ativo = !!campo.usaSoloV2;
    bSolo2.classList.toggle('ligado', solo2Ativo);
    bSolo2.textContent = solo2Ativo ? 'Solo v2 (8 cl.) ✓' : 'Solo v1 (5 cl.)';
    bSolo2.addEventListener('click', function () {
      var u = new URL(location.href);
      u.searchParams.set('solo2', solo2Ativo ? '0' : '1');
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
  var espectrograma = criaEspectrograma({
    audioAmb: audioAmb,
    boxEl: $('espectroBox'),
    canvasEl: $('espectroCanvas'),
    statusEl: $('espectroStatus')
  });
  var bEspectro = $('bEspectro');
  if (bEspectro) {
    bEspectro.addEventListener('click', function () {
      var novo = !espectrograma.visivel();
      if (novo && !audioAmb.ativo() && bSom) bSom.click();
      espectrograma.defineVisivel(novo);
      bEspectro.classList.toggle('ligado', novo);
    });
  }
  var biopsia = criaBiopsia({
    campo: campo,
    modalEl: $('biopsiaModal'),
    canvasEl: $('biopsiaCanvas'),
    infoEl: $('biopsiaInfo'),
    btnEl: $('bBiopsia')
  });
  var bBiopsia = $('bBiopsia');
  if (bBiopsia) {
    bBiopsia.addEventListener('click', function () {
      var sel = biopsia.alternaSelecao();
      $('aviso').textContent = sel ? 'Toque em qualquer ponto do terreno para abrir a Biópsia 25×25 m (ou clique novamente)' : '';
    });
  }
  if ($('biopsiaFecha')) $('biopsiaFecha').addEventListener('click', function () { biopsia.fecha(); });
  if ($('biopsiaAqui')) $('biopsiaAqui').addEventListener('click', function () { biopsia.abreEm(nav.pose.x, nav.pose.z, ui.modo); });

  function pontoNoChaoPorClique(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    var nx = ((clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
    var ny = 1 - ((clientY - r.top) / Math.max(1, r.height)) * 2;
    var fov = R.fov || (Math.PI / 3);
    var t = Math.tan(fov * 0.5), tx = t * (r.width / Math.max(1, r.height));
    var p = nav.pose;
    var sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), sp = Math.sin(p.pitch), cp = Math.cos(p.pitch);
    var Rax = [cy, 0, -sy], Uax = [sy * sp, cp, cy * sp], Fax = [-sy * cp, sp, -cy * cp];
    var dx = Fax[0] + Rax[0] * nx * tx + Uax[0] * ny * t;
    var dy = Fax[1] + Rax[1] * nx * tx + Uax[1] * ny * t;
    var dz = Fax[2] + Rax[2] * nx * tx + Uax[2] * ny * t;
    var ln = Math.hypot(dx, dy, dz) || 1;
    dx /= ln; dy /= ln; dz /= ln;
    var hFn = campo.chao || campo.altura;
    for (var s = 4; s <= 1200; s += 6) {
      var wx = p.x + dx * s, wy = p.y + dy * s, wz = p.z + dz * s;
      if (wy <= hFn(wx, wz)) return [wx, wz];
    }
    return [p.x, p.z];
  }
  canvas.addEventListener('click', function (e) {
    if (!biopsia.modoSelecao()) return;
    $('aviso').textContent = '';
    var pt = pontoNoChaoPorClique(e.clientX, e.clientY);
    biopsia.abreEm(pt[0], pt[1], ui.modo);
  });

  var selLente = $('selLente'), lenteLeg = $('lenteLegenda');
  var LENTES_DESC = {
    1: '🛰️ Falsa-Cor NIR / dNBR — Vegetação sadia em carmesim · Cicatriz INPE em cinza/âmbar · SINTÉTICO (derivado de classes/máscara)',
    2: '💧 Rede d\'Água — Drenagem, rios e áreas úmidas destacados em ciano (MEDIDO OSM/relevo)',
    3: '🐟 Espinha de Peixe — Cicatriz INPE (vermelho) + solo exposto/roça (ocre) + estradas/casas 3D'
  };
  if (selLente) {
    selLente.addEventListener('change', function () {
      var v = parseInt(selLente.value, 10) || 0;
      U.lente = v;
      if (v === 3 && !infra3d.visivel()) {
        infra3d.defineVisivel(true);
        if (bInfra) bInfra.classList.toggle('ligado', true);
      }
      if (lenteLeg) {
        lenteLeg.textContent = LENTES_DESC[v] || '';
        lenteLeg.classList.toggle('on', v > 0);
      }
    });
  }
  var bPainel = $('bPainel'), painelEl = $('painel');
  if (bPainel && painelEl) {
    var aberto = qLab.get('painel') === '1' ? true : (qLab.get('painel') === '0' ? false : !toque);
    function aplicaPainel() {
      painelEl.classList.toggle('fechado', !aberto);
      bPainel.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      bPainel.textContent = aberto ? '✕ Painel' : '☰ Painel';
    }
    aplicaPainel();
    bPainel.addEventListener('click', function () { aberto = !aberto; aplicaPainel(); });
  }
  R.extrasTransp.push(criaChuva(gl, U)); // gotas de chuva quando o tempo ao vivo diz que chove // anel perto: mata de floresta-amazonia em janela 11 x 11 de 10 m
  var feixesSol = criaFeixesSol(gl, { campo: campo, U: U });
  var arVivo = criaArVivo(gl, { campo: campo, fogo: fogo, U: U });
  R.extrasTransp.push(feixesSol);
  R.extrasTransp.push(arVivo);

  // ---- fauna aérea: aves ILUSTRAÇÃO com espécies do GBIF (MEDIDO: registros); ?fauna=0 desliga
  var fauna = new URLSearchParams(location.search).get('fauna') === '0' ? null : criaFauna(gl, { campo: campo, fogo: fogo, lado: L, id: area.id });
  if (fauna) { R.extras.push(fauna); window.__mundo_fauna = fauna; }

  // ---- pegada do satélite: cada foco vira o quadrado do pixel do sensor na hora da passagem (?pegada=0 desliga)
  var pegada = new URLSearchParams(location.search).get('pegada') === '0' ? null : (await import('./pegada.js')).criaPegada(gl, { campo: campo, U: U, focos: area.focos || [], lado: L, fogo: fogo });
  if (pegada) { R.extras.push(pegada); window.__mundo_pegada = pegada; }

  // ---- fronteira atravessada: setas no chão onde a frente modelada entra em imóvel CAR, UC ou TI (?fronteira=0 desliga)
  var fronteira = new URLSearchParams(location.search).get('fronteira') === '0' ? null : await (await import('./fronteira.js')).criaFronteira(gl, { campo: campo, U: U, fogo: fogo, area: area });
  if (fronteira) { R.extras.push(fronteira); window.__mundo_fronteira = fronteira; }

  // ---- fita de embargo (IBAMA): zebra em volta de cada polígono; quebra se fogo ou DETER cai dentro depois da data (?embargo=0 desliga)
  var embargo = new URLSearchParams(location.search).get('embargo') === '0' ? null : await (await import('./embargo.js')).criaEmbargo(gl, { campo: campo, area: area });
  if (embargo) { R.extras.push(embargo); window.__mundo_embargo = embargo; }


  // ---- seletores, gestores e fila de trabalho
  var N0 = NIVEIS[nivel];
  var selT = B.criaSeletor(gT, { raios: N0.terr.slice(), max: N0.max.slice(), histerese: 0.12, vies: 0.35 });
  var cfgF = { raios: N0.fina.slice(), max: [Infinity, Infinity], histerese: 0.15, vies: 0.35 };
  var selF = B.criaSeletor(gF, cfgF);
  var cfgG = { raios: [N0.grossa], max: [Infinity], histerese: 0.08, vies: 0, dentro: N0.fina[1] - 20 };
  var selG = B.criaSeletor(gG, cfgG);
  var fila = B.criaFila(OFF_G + gG.total + 8, function () { return performance.now(); });
  var tarefas = [], gestT, gestF, gestG;
  function tarefa(fn) { return { passo: fn }; }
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
    var r = terreno.passo(id, lod);
    if (r === 1) { gestT.pronto(id, lod); return true; }
    if (r < 0) { gestT.pedido[id] = -2; return true; }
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

  // ---- navegação (a câmera é só a pose; a matriz sai de cena.js)
  var camStub = { position: { set: function () {} }, rotation: { set: function () {} } };
  // a câmera anda no chão (altura) e colide com o que se DESENHA (vista: nível de LOD do bloco + teto do dossel, geo.js)
  var fatorTeto = function (agl) { var c = copa3d && copa3d.raio() > 0, a = c ? 38 : 45, b = c ? 50 : 90, t = Math.min(1, Math.max(0, (agl - a) / (b - a))); return t * t * (3 - 2 * t); }; // progs_terreno.js
  var campoNav = { altura: campo.chao || campo.altura, vista: window.MundoGeo.criaVistaTerreno(campo.chao || campo.altura, gT, terreno.lodDe, { dossel: campo.dossel, fator: fatorTeto }) };
  var nav = criaNavegacao(camStub, campoNav, { tela: canvas, joy: $('joy'), miolo: $('joyMiolo'), subir: $('bSubir'), descer: $('bDescer'), correr: $('bCorrer') });
  try { // marcadores do usuário (CRUD, só no aparelho): botão no painel
    var pm = criaPainelMarcadores(criaRepositorio(String(area.id || ENT.id), window.localStorage), { pos: function () { return nav.pose; }, vaPara: function (x, z) { nav.poe(x, z, 120, nav.pose.yaw, -0.5); } });
    var ancora = $('fontesBt'); if (ancora && ancora.parentNode) ancora.parentNode.insertBefore(pm.botao, ancora); window.__mundo_marcadores = pm.crud;
  } catch (e) { console.error('marcadores:', e); }
  try { criaBotaoReporta(function () { return { tela: 'gl.html (incêndio ' + (area.id || ENT.id) + ')', pose: nav.pose, chao: nav.chao, fps: medidor.fps }; }, $('bCopiar')); } catch (e) { console.error('reporta:', e); }
  var alvo = centroDaCicatriz(masc.aneis);
  if (vitrine) { var cv = vitrine.camera(0, 'inteira', campoNav.altura); nav.poe(cv.x, cv.z, cv.alt, cv.yaw, cv.pitch); nav.zoom = vitrine.zoom; }
  else if (ENT.pose) nav.poe(ENT.pose.x, ENT.pose.z, ENT.pose.alt, ENT.pose.yaw, ENT.pose.pitch);
  else nav.poe(0, 2000, 3000, 0, -1.0);
  R.aquece(nav.pose);

  // ---- medidor, UI
  var medindo = false;
  var medidor = criaMedidor({ texto: $('mtxt') }, {
    nivel: nivel, escala: escala, auto: ENT.auto && !ENT.nivel && !ENT.bancada, medindo: function () { return medindo; },
    aoMudar: function (n, e) { aplicaNivel(n, e); R.desenha(nav.pose, tempo); }
  });
  var info = null;
  function gpuInfo() {
    try { var ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) { return ''; }
  }
  function extra() {
    var gli = gpuInfo();
    return 'motor WebGL2 puro · área ' + area.id + (dados.sintetico ? ' (SINTÉTICA)' : '') + ' · tela ' + window.innerWidth + 'x' + window.innerHeight + ' css, dpr ' + (window.devicePixelRatio || 1) + ' · GPU: ' + (gli || 'n/d') + ' · ' + (navigator.userAgent || '').slice(0, 90) +
      '\nmodo Rever: ' + ui.modo + ' · altura ' + nav.agl.toFixed(0) + ' m';
  }
  var ui = criaUI({
    modo: function (m) { setModo(m); }, fase: function (f) { fogo.defineModo('queimando', f); }, copiavel: function () { return medidor.copiavel(extra()); }
  });
  ui.texto(dados, null); ui.defineFase(0.5);
  if (ENT.voltar) { var av = $('voltar'); av.href = ENT.voltar; av.hidden = false; }

  function setModo(modo) {
    if (modo !== 'hoje' && !fogo.calculado) {
      ui.ocupado('calculando a reconstituição…'); ui.defineModo(modo);
      setTimeout(function () { info = fogo.calculado ? fogo.info : fogo.calcula(); ui.texto(dados, info); ui.ocupado(); aplicaModo(modo); }, 40);
      return;
    }
    aplicaModo(modo);
  }
  function aplicaModo(modo) {
    var queimadoAntes = flora.modoQueimado;
    ui.defineModo(modo); fogo.defineModo(modo, ui.fase());
    R.defQT(modo === 'hoje' ? 1 : 0); R.modoQueimando = modo === 'queimando';
    flora.modoQueimado = modo === 'hoje';
    /* só o capim (blocos.js: pula tufo queimado em "Hoje") depende do modo na construção; árvores mudam por uniform (uFase).
       Refazer tudo a cada troca fazia a mata sumir e "brotar" (fila ~460). Sem capim visível, nada a refazer. */
    if (flora.modoQueimado !== queimadoAntes && flora.porTipo[3] && flora.porTipo[3].visivel) { for (var i = 0; i < gF.total; i++) gestF.reset(i); for (i = 0; i < gG.total; i++) gestG.reset(i); forca = true; }
  }
  if (ENT.rever && ENT.rever !== 'hoje') { ui.defineFase(ENT.fase); setModo(ENT.rever); fogo.defineModo(ENT.rever, ENT.fase); }
  // "Hoje" sem clique: o mesmo estado que o botão Hoje dá depois do Rever (plantas queimadas na cicatriz)
  if (!(ENT.rever && ENT.rever !== 'hoje')) flora.modoQueimado = true;
  /* o "Rever" é calculado em segundo plano, depois do carregamento (?rever=0 pula, p.ex. no tablet). Não muda o que
     Antes, Queimando e a régua mostram: só preenche o que eles usariam. Mede o tempo em window.__reverMs. */
  function agendaRever() {
    if (new URLSearchParams(location.search).get('rever') === '0' || fogo.calculado) return;
    var ocioso = window.requestIdleCallback || function (f) { setTimeout(f, 0); };
    ocioso(function () {
      if (fogo.calculado) return;
      var t0 = performance.now(); info = fogo.calcula(); window.__reverMs = Math.round(performance.now() - t0);
      ui.texto(dados, info);
      for (var i = 0; i < gF.total; i++) gestF.reset(i); for (i = 0; i < gG.total; i++) gestG.reset(i); forca = true; // a flora leva a hora de chegada
    });
  }

  // ---- camadas (camadas.js + camadas_gl.js): CAR, APP, RL, embargo, desmate, UC e TI; ?camadas=0 desliga
  var camadas = null, painelCam = null;
  if (new URLSearchParams(location.search).get('camadas') !== '0' && !vitrine) {
    try {
      camadas = await ativaCamadas({ gl: gl, R: R, U: U, campo: campo, area: area, id: area.id, mascara: masc, pose: function () { return nav.pose; }, poe: nav.poe });
    } catch (e) { // as camadas são opcionais: se falharem, o mundo segue sem elas e o erro vai ao console e ao aviso
      console.error('camadas:', e); camadas = null; dados.avisosExtra = (dados.avisosExtra || []).concat(['camadas não carregaram: ' + (e && e.message || e)]);
    }
    if (camadas) {
      painelCam = criaPainelCamadas({ mudar: function (b) { camadas.defineFiltros(b); if (fronteira) fronteira.visivel = !!(b & 65536); }, estadoHectares: function () { return camadas.estadoHectares(); } });
      painelCam.atualiza(camadas.saida.totais, camadas.avisos);
      criaSecaoPassivos(camadas); // seção no painel de legendas (se o painel existir)
      /* cartão: ao fechar (×, Esc, toque no ar) o passivo destacado apaga junto */
      var card = criaCardOrigem({ aoFechar: function () { camadas.destacar(null); camadas.destacarCars([]); } }), tapIni = null;
      camadas.aoIrAte(function () { card.fecha(); }); // "ir até" com o cartão aberto: fecha o cartão antes do voo // toque curto (sem arrastar) no chão: cartão "De onde veio isto?"
      canvas.addEventListener('pointerdown', function (e) { tapIni = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
      canvas.addEventListener('pointerup', function (e) {
        if (tapIni && Math.hypot(e.clientX - tapIni.x, e.clientY - tapIni.y) < 8 && performance.now() - tapIni.t < 450) {
          var r = camadas.toque(e.clientX * R.w / window.innerWidth, e.clientY * R.h / window.innerHeight);
          /* todos os imóveis CAR do ponto: perímetro declarado no chão, no tamanho real (car_ponto.js) */
          if (r.ok) { card.mostra(e.clientX, e.clientY, r.origem); camadas.destacar(r.passivoIds[0] || null); camadas.destacarCars(r.cars); } else { card.fecha(); camadas.destacar(null); camadas.destacarCars([]); } // toque no ar fecha o cartão e tira o destaque
        }
        tapIni = null;
      });
      canvas.addEventListener('pointercancel', function () { tapIni = null; });
    }
  }

  // ---- laço principal
  var forca = true, ultimo = performance.now(), tSel = 0, selX = 1e9, selZ = 1e9, selY = 1e9, selYaw = 9, tPos = 0, tempo = 0, carregado = false, inicioMs = ultimo, dosselSuave = 0, pupila = criaPupila(campo);
  var P = { sel: 0, fila: 0, up: 0, fogo: 0, render: 0, total: 0, n: 0, bytes: 0, gpu: 0, gpuN: 0 };
  var est = { semRender: false, coleta: null }, fogMeiaAnt = 0, largAnt = 0;
  /* fumaça na névoa que o motor já tem (pos_logica.js nevoaCombinada): ar limpo não mexe em nada; com fumaça, a meia-distância
     encolhe e a cor da névoa vira a da fumaça. fogBase = cor de base (a do ceu_real); o motor pode trocá-la a cada atualização */
  var fogBase = null, fogEscrita = null, fumacaNaNevoa = false;
  function aplicaFumacaNevoa(fmBase) {
    var p = paramsDe(U.fumaca);
    if (!p.ativo && !fumacaNaNevoa) return;
    if (U.fogCor !== fogEscrita) fogBase = U.fogCor.slice();
    var nv = nevoaCombinada(fmBase, fogBase, p);
    U.fogMeia = nv.fogMeia; fogEscrita = nv.fogCor; U.fogCor = nv.fogCor;
    fumacaNaNevoa = p.ativo;
  }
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
  /* tempo de GPU (só na bancada): EXT_disjoint_timer_query_webgl2 */
  var extT = ENT.bancada && gl.getExtension('EXT_disjoint_timer_query_webgl2'), filaQ = [];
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
    R.zoom(nav.zoom);
    var p = nav.pose, ag = nav.agl;
    if (ag < 6 && perto.empurra) { var ec = perto.empurra(p.x, p.z, 0.35); ec = touceiras.empurra(ec[0], ec[1], 0.35); ec = arvores.empurra(ec[0], ec[1], 0.35); p.x = ec[0]; p.z = ec[1]; } /* a pé: não atravessa tronco, desliza em volta */
    if (ui.tocando) { var f = avancaFase(ui.fase(), dt, ui.velocidade()); ui.defineFase(f); fogo.defineModo('queimando', f); if (f >= 1) ui.defineTocando(false); }
    var t1 = performance.now(); atualizaSeletores(agora);
    var t2 = performance.now(); fila.executa(carregado ? ORCAMENTO_MS : ORCAMENTO_CARGA_MS, parar);
    var t3 = performance.now(); terreno.fimDeQuadro(); flora.fimDeQuadro();
    var t4 = performance.now(); fogo.atualiza(dt, p.x, p.z, ag);
    for (var e = 0; e < R.extras.length; e++) if (R.extras[e].atualiza) R.extras[e].atualiza(dt, p, ag);
    feixesSol.atualiza(dt, p, ag);
    arVivo.atualiza(dt, p, ag);
    espectrograma.atualiza(dt);
    if (audioAmb.ativo()) {
      var clSom = campo.classe(p.x, p.z);
      var fogoAtv = fogo.flamas > 0 ? Math.min(1, fogo.flamas / 280) : 0;
      var qSom = campo.queimada(p.x, p.z) > 0.5 && ui.modo !== 'antes';
      var dCeu = ceu.estado && ceu.estado.data ? ceu.estado.data : new Date();
      var rrData = new Date(dCeu.getTime() - 4 * 3600000);
      var horaRR = rrData.getUTCHours() + rrData.getUTCMinutes() / 60;
      audioAmb.atualiza(dt, {
        agl: ag,
        vel: nav.velocidade,
        yaw: p.yaw,
        chuva: ceu.estado && ceu.estado.tempo ? ceu.estado.tempo.chuva : 0,
        agua: clSom === 3 ? 0.9 : clSom === 2 ? 0.45 : 0,
        mata: clSom === 0 ? 0.9 : clSom === 2 ? 0.5 : 0.1,
        fogo: fogoAtv,
        queimado: qSom,
        horaLocal: horaRR,
        infraPerto: infra3d.visivel() && ag < 10 && clSom !== 0,
        solY: U.sol[1]
      });
    }
    var t5 = performance.now();
    ceu.atualiza(agora);
    fumacaReal.atualiza(agora);
    if (U.ventoNuvem && (U.ventoNuvem[0] || U.ventoNuvem[1])) U.ventoAng = Math.atan2(U.ventoNuvem[1], U.ventoNuvem[0]);
    /* exposição: pupila.js (adaptação do olho: escurece ao entrar na mata, estoura ao sair) é o padrão.
       ?pupila=0 volta ao ajuste por dossel de THEIRS (dosselSuave), mantido intacto. */
    if (new URLSearchParams(location.search).get('pupila') === '0') {
      var dCam = (ag < 24 && U.sol[1] > 0.08) ? (campo.dossel ? Math.min(1, Math.max(0, (campo.dossel(p.x, p.z) - 4) / 16)) : (campo.classe(p.x, p.z) === 0 ? 0.85 : 0)) : 0;
      dosselSuave += (dCam - dosselSuave) * Math.min(1, dt * 0.55);
      var choque = (dosselSuave - dCam) * 0.32;
      U.exposicao = Math.max(0.76, Math.min(1.36, 1.0 + dosselSuave * 0.24 + choque));
    } else U.exposicao = pupila.atualiza(dt, p, ag, U.sol[1] > 0.08);
    var fm = (1500 + Math.max(0, ag) * 2.4) * (U.fogFator || 1); if (Math.abs(fm - fogMeiaAnt) > 4) { U.fogMeia = fm; fogMeiaAnt = fm; }
    aplicaFumacaNevoa(fogMeiaAnt);
    var lf = 14 + ag * 0.05; if (Math.abs(lf - largAnt) > 0.5) { U.largFrente = lf; largAnt = lf; }
    if (!carregado && (pend < 6 || agora - inicioMs > 25000) && agora - inicioMs > 600) { carregado = true; agendaRever(); $('carga').classList.add('fim'); if (ENT.medir) iniciaMedicao(); if (bancada) bancada.inicia(); }
    var tJs = performance.now() - t0, tr0 = performance.now();
    if (!est.semRender) {
      if (extT) { var q = gl.createQuery(); gl.beginQuery(extT.TIME_ELAPSED_EXT, q); R.desenha(p, tempo); gl.endQuery(extT.TIME_ELAPSED_EXT); filaQ.push(q); recolheGpu(); }
      else R.desenha(p, tempo);
      medidor.draws = R.draws; medidor.tris = R.tris;
    }
    var tr = performance.now() - tr0;
    medidor.blocos = terreno.blocosAtivos; medidor.pendentes = pend; medidor.instancias = flora.instancias;
    var bq = terreno.bytesQuadro + flora.bytesQuadro + fogo.bytesQuadro; terreno.bytesQuadro = 0; flora.bytesQuadro = 0; fogo.bytesQuadro = 0;
    var tf = performance.now() - t0;
    P.sel += t2 - t1; P.fila += t3 - t2; P.up += t4 - t3; P.fogo += t5 - t4; P.render += tr; P.total += tf; P.bytes += bq; P.n++;
    medidor.quadro(dtMs, tf, tJs); medidor.atualiza(agora);
    if (agora - tPos > 250) {
      tPos = agora; var cl = campo.usaSoloV2
        ? ['mata', 'lavrado', 'vereda', 'água', 'sem dado', 'roça/pasto', 'solo exposto', 'capoeira/borda'][campo.classeV2(p.x, p.z)]
        : ['mata', 'lavrado', 'vereda', 'água', 'sem dado'][campo.classe(p.x, p.z)];
      ui.posicao((ag < 10 ? ag.toFixed(1) : Math.round(ag)) + ' m do chão · altitude ' + Math.round(campo.base + p.y) + ' m · ' + cl + (pend > 0 ? ' · carregando ' + pend : ''));
    }
  }

  // ---- bancada de diagnóstico (?medir=2)
  var bancada = null;
  if (ENT.bancada) {
    medidor.auto = false;
    bancada = criaBancada({
      R: R, nav: nav, flora: flora, medidor: medidor, ui: ui, fila: fila, alvo: alvo, P: P, est: est, terreno: terreno, fogo: fogo,
      escala0: escala, setEscala: function (e) { escala = e; aplicaResolucao(); }, forcaSeletores: function () { forca = true; },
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
  }
  function snapshot() {
    var m = performance.memory;
    return { heapMB: m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null, bytesTerreno: terreno.bytesTotal, bytesFlora: flora.bytesTotal, instancias: flora.instancias, blocos: terreno.blocosAtivos, fila: fila.pendentes(), draws: R.draws };
  }

  function contextoPerdido() {
    $('carga').textContent = 'o contexto gráfico foi perdido; tentando restaurar…'; $('carga').classList.remove('fim');
    var q = new URLSearchParams(location.search), p = nav.pose;
    q.set('x', p.x.toFixed(0)); q.set('z', p.z.toFixed(0)); q.set('alt', Math.max(2, nav.agl).toFixed(0)); q.set('yaw', p.yaw.toFixed(2)); q.set('pitch', p.pitch.toFixed(2));
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  }
  window.addEventListener('resize', aplicaResolucao);

  window.__mundo = {
    nav: nav, pos: pos, vitrine: vitrine, arvores: arvores, arvoresScan: arvoresScan, capim: capimCampo, ceu: ceu, subBosque: subBosque, copa3d: copa3d, copasAlto: copasAlto, touceiras: touceiras, nuvens: nuvens, feixesSol: feixesSol, arVivo: arVivo, audioAmb: audioAmb, espectrograma: espectrograma, biopsia: biopsia, infra3d: infra3d, fauna: fauna, pegada: pegada, pupila: pupila, camadas: camadas, campo: campo, perto: perto, fila: fila, terreno: terreno, flora: flora, fogo: fogo, medidor: medidor, gl: gl, R: R, U: U,
    snapshot: snapshot, stats: function () { return { draws: medidor.draws, tris: medidor.tris, blocos: terreno.blocosAtivos, instancias: flora.instancias, pend: fila.pendentes(), nivel: nivel, escala: escala, fps: medidor.fps, cpu: medidor.cpuMs, js: medidor.jsMs, semVaga: terreno.semVaga, cheio: flora.cheio, parcelas: flora.parcelas }; },
    setNivel: aplicaNivel, setModo: setModo, perde: function () { var e = gl.getExtension('WEBGL_lose_context'); e.loseContext(); },
    iniciaMedicao: iniciaMedicao, P: P, bancada: function () { return bancada; }, aviso: dados.aviso, carregado: function () { return carregado; }, ENT: ENT, modoFase: function () { return fogo.fase; },
    ganchos: { extras: R.extras, temChao: typeof campo.chao === 'function', temDossel: typeof campo.dossel === 'function', dadosChao: !!dados.chao, dadosDossel: !!dados.dossel }
  };
  requestAnimationFrame(quadro);
}

function centroDaCicatriz(aneis) {
  var melhor = null, area = 0;
  aneis.forEach(function (a) {
    var cx = 0, cz = 0; a.forEach(function (p) { cx += p[0]; cz += p[1]; });
    var xs = a.map(function (p) { return p[0]; }), zs = a.map(function (p) { return p[1]; });
    var s = (Math.max.apply(null, xs) - Math.min.apply(null, xs)) * (Math.max.apply(null, zs) - Math.min.apply(null, zs));
    if (s > area) { area = s; melhor = { cx: cx / a.length, cz: cz / a.length }; }
  });
  return melhor || { cx: 0, cz: 0 };
}

inicia().catch(function (e) {
  var c = document.getElementById('carga'); c.classList.remove('fim');
  c.textContent = 'Erro ao iniciar o mundo: ' + (e && e.message || e); console.error(e);
});
