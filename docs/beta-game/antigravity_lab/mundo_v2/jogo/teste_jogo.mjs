/* jogo/teste_jogo.mjs — Suíte de testes unitários em Node.js para os módulos do jogo */
import assert from 'node:assert/strict';
import { criaClimaDinamico } from './clima_dinamico.js';
import { criaJogadorFPS, criaRoteadorMultiTouch } from './jogador_fps.js';
import { criaCorpoArmas3D } from './corpo_armas_3d.js';
import { defineModoMobilePBR, modoMobilePBR } from './skins_pbr.js';
import { criaCombateIA } from './combate_ia.js';
import { criaFaunaEcossistema, ativoNoCiclo } from './fauna_ecossistema.js';
import { criaMissoesModos } from './missoes_modos.js';
import { criaSalvamento } from './salvamento.js';

// Stub de campo determinístico para testes sem WebGL
function campoTeste() {
  return {
    base: 90,
    chao: function (x, z) { return 10 + Math.sin(x * 0.02) * 1.5; },
    altura: function (x, z) { return 10 + Math.sin(x * 0.02) * 1.5; },
    classe: function (x, z) { return x < 0 ? 0 : 1; }, // x<0 mata, x>=0 lavrado
    agua: function (x, z) { return Math.abs(z - 120) < 12 ? 0.8 : 0.0; },
    umidade: function (x, z) { return Math.abs(z - 120) < 25 ? 0.85 : 0.2; }
  };
}

var passou = 0;
function teste(nome, fn) {
  fn();
  passou++;
  console.log('✓', nome);
}

teste('Clima dinâmico: ciclo 24h, chuva acumula alagamento e reduz no sol', function () {
  var clima = criaClimaDinamico({ modoInicial: 'chuva_tropical', horaInicial: 14.0 });
  var u = { sol: [0, 0, 0], zenite: [0, 0, 0], fogCor: [0, 0, 0] };
  var st1 = clima.atualiza(10, { U: u, classe: 0 });
  var alagChuva = st1.alagamento;
  assert.ok(st1.chuva > 1.0, 'deve estar chovendo');
  assert.ok(st1.horaDia > 14.0, 'relógio deve avançar');

  clima.defineModo('limpo');
  for (var i = 0; i < 40; i++) clima.atualiza(1.0, { U: u, classe: 1 });
  var st2 = clima.atualiza(1.0, { U: u, classe: 1 });
  assert.ok(st2.alagamento < alagChuva, 'água deve evaporar após a chuva');
  assert.ok(st2.tempC > st1.tempC, 'lavrado ensolarado deve ficar mais quente que mata chuvosa');
});

teste('Jogador FPS: física, colisão, natação e roupa molhada/lama', function () {
  var campo = campoTeste();
  var jog = criaJogadorFPS({
    campo: campo,
    perto: { empurra: function (x, z, r) { return Math.hypot(x - 10, z) < 1 ? [11.2, z] : [x, z]; } }
  });
  jog.posicionaNoChao(0, 0);
  assert.ok(jog.estado.noChao, 'deve iniciar no chão');

  // Testa natação em z = 120 (onde agua = 0.8)
  jog.posicionaNoChao(0, 120);
  jog.atualiza(0.03, { chuva: 0, alagamento: 0.5 });
  assert.ok(jog.estado.nadando, 'deve ativar natação na lâmina de água');
  assert.ok(jog.estado.molhado > 0, 'roupa deve molhar ao nadar');

  // Testa Câmera Aérea Livre e Modo Foto
  assert.equal(jog.alternaCameraAerea(true), true);
  assert.ok(jog.poseAtual().y > jog.estado.y + 10, 'câmera aérea sobe acima do jogador');
  jog.alternaCameraAerea(false);
});

teste('Armas 3D e Combate IA: disparo, destruição de barril explosivo e abate', function () {
  var campo = campoTeste();
  var armas = criaCorpoArmas3D(null);
  var combate = criaCombateIA(null, { campo: campo });
  combate.povoarSetor('combate', 'normal');
  assert.ok(combate.inimigos.length >= 10, 'deve povoar inimigos');
  assert.ok(combate.destrutiveis.length >= 10, 'deve povoar caixotes, barris e antenas');

  var alvoIni = combate.inimigos[0];
  var origem = [alvoIni.x, alvoIni.y + 1.0, alvoIni.z + 8];
  var dir = [0, 0, -1];
  var abateu = false;
  for (var s = 0; s < 6; s++) {
    var d = armas.tentaDisparar();
    if (d && d.disparou) {
      combate.processaTiroJogador(origem, dir, d.arma, { aoAbater: function () { abateu = true; } });
    }
    armas.atualiza(0.2, {});
  }
  assert.ok(abateu, 'tiros certeiros devem abater o adversário');
  assert.equal(alvoIni.estado, 'derrotado');
});

teste('Fauna e Ecossistema: 10 grupos, ciclo diurno/noturno e fotografia', function () {
  var campo = campoTeste();
  var fauna = criaFaunaEcossistema(null, { campo: campo });
  fauna.povoar();
  assert.equal(fauna.especies.length, 10, 'devem existir 10 grupos de fauna');
  assert.equal(ativoNoCiclo('diurno', 12), true);
  assert.equal(ativoNoCiclo('diurno', 23), false);
  assert.equal(ativoNoCiclo('noturno_crep', 23), true);

  fauna.atualiza(0.05, { x: 0, z: 0 }, 12);
  var capivara = fauna.animais.find(function (a) { return a.esp.id === 'capivara' && a.ativo; });
  assert.ok(capivara, 'capivara deve estar ativa ao meio-dia');
  var foto = fauna.fotografar([capivara.x, capivara.y + 0.5, capivara.z + 10], [0, 0, -1], null);
  assert.equal(foto.sucesso, true, 'fotografia enquadrada deve ter sucesso');
});

teste('Missões, Fabricação, Desbloqueio e Salvamento', function () {
  var campo = campoTeste();
  var missoes = criaMissoesModos(null, { campo: campo });
  var armas = criaCorpoArmas3D(null);
  var jog = criaJogadorFPS({ campo: campo });
  jog.posicionaNoChao(0, 0);
  jog.aplicaDano(40);

  missoes.iniciaModo('campanha');
  missoes.adicionaItem('erva', 2);
  var fab = missoes.fabricaReceita('curativo', jog, armas);
  assert.equal(fab.ok, true, 'crafting de curativo com 2 ervas deve funcionar');
  assert.equal(jog.estado.vida, 100, 'curativo deve restaurar a vida');

  missoes.adicionaXP(220, 'Teste', {
    aoDesbloquear: function (id) { if (id === 'onca12') armas.desbloqueiaArma('onca12'); }
  });
  assert.equal(missoes.desbloqueios.onca12, true, 'Onça-12 deve desbloquear ao atingir 200 XP');
  assert.equal(armas.selecionaSlot(1), true, 'slot da Onça-12 deve poder ser selecionado');

  assert.equal(armas.defineSkin('noturno'), true, 'deve trocar para skin noturno');
  assert.equal(armas.skinAtual(), 'noturno', 'skinAtual deve refletir a troca');
  assert.equal(armas.defineSkin('inexistente'), false, 'skin inválida deve retornar false');

  // Salvamento e restauração
  var save = criaSalvamento();
  save.salvar('slot1', {
    regiao: '1013596',
    modo: missoes.modo(),
    jogador: jog.serializa(),
    armas: armas.serializa(),
    missoes: missoes.serializa()
  });
  var carregado = save.carregar('slot1');
  assert.ok(carregado && carregado.missoes.xp === 220, 'save deve preservar XP e estado');
  assert.equal(carregado.armas.skinAtual, 'noturno', 'save deve preservar skin tática selecionada');
});

teste('Controles Touch Android: joystick, rotação, mira e zoom', function () {
  var campo = campoTeste();
  var jog = criaJogadorFPS({ campo: campo });
  jog.posicionaNoChao(0, 0);
  var zInicial = jog.estado.z;

  jog.defineMovimentoTouch(0, 1, true);
  for (var i = 0; i < 20; i++) jog.atualiza(0.05, { chuva: 0, alagamento: 0, dificuldade: 'normal' });
  assert.ok(jog.estado.z < zInicial - 2.0, 'joystick touch para frente deve mover jogador');
  assert.equal(jog.estado.correndo, true, 'joystick na borda deve ativar corrida');

  jog.defineMovimentoTouch(0, 0, false);
  jog.defineAcaoTouch('agachar', true);
  jog.atualiza(0.05, { chuva: 0, alagamento: 0, dificuldade: 'normal' });
  assert.equal(jog.estado.agachado, true, 'ação touch agachar deve ativar postura agachada');

  var yawAntes = jog.estado.yaw;
  jog.giraCameraDelta(100, -40);
  assert.ok(jog.estado.yaw < yawAntes, 'arraste touch horizontal deve girar câmera');

  jog.defineAcaoTouch('mirar', true);
  assert.equal(jog.estado.mirando, true, 'ação touch mirar deve ativar mira');
  var zExtra = jog.ajustaZoom(0.5);
  assert.equal(zExtra, 1.5, 'ajustaZoom deve incrementar fator de zoom');
  assert.equal(jog.ajustaZoom(5.0), 2.5, 'ajustaZoom deve respeitar limite máximo 2.5');
});

teste('Energia rebalanceada: corrida sustentada e regeneração ao caminhar', function () {
  var campo = campoTeste();
  var jog = criaJogadorFPS({ campo: campo });
  jog.posicionaNoChao(0, 0);
  jog.defineMovimentoTouch(0, 1, true);
  for (var i = 0; i < 100; i++) jog.atualiza(0.05, { chuva: 0, alagamento: 0, dificuldade: 'normal' }); // 5 s correndo
  assert.ok(jog.estado.estamina > 60, 'após 5s correndo estamina deve continuar > 60 (atual: ' + jog.estado.estamina.toFixed(1) + ')');
  var estAntesCaminhada = jog.estado.estamina;
  jog.defineMovimentoTouch(0, 0.5, false);
  for (var j = 0; j < 20; j++) jog.atualiza(0.05, { chuva: 0, alagamento: 0, dificuldade: 'normal' });
  assert.ok(jog.estado.estamina > estAntesCaminhada, 'estamina deve regenerar mesmo caminhando');
});

teste('Auto-coleta, reabastecimento do cantil na água e animação de item', function () {
  var campo = campoTeste();
  var jog = criaJogadorFPS({ campo: campo });
  var armas = criaCorpoArmas3D(null);
  var combate = criaCombateIA(null, { campo: campo });
  var missoes = criaMissoesModos(null, { campo: campo });

  combate.povoarSetor('campanha', 'normal');
  var col = combate.coletaveis[0];
  jog.posicionaNoChao(col.x + 0.5, col.z + 0.5);
  var rAuto = missoes.autoColetaProxima(jog, combate, {});
  assert.ok(rAuto && rAuto.interagiu && col.pego, 'autoColetaProxima deve coletar item a menos de 1.9 m');

  var antesCantil = missoes.inventario.agua_pura;
  var rAgua = missoes.tentaInteragir(jog, combate, {}, { naAgua: true, chuva: 0 });
  assert.equal(rAgua.interagiu, true, 'tentaInteragir na água deve encher o cantil');
  assert.equal(missoes.inventario.agua_pura, antesCantil + 1, 'quantidade de cantil deve aumentar');

  armas.iniciaAnimacaoItem('agua_pura');
  armas.atualiza(0.3, jog.estado);
  var stAnim = armas.estadoAnimacaoItem();
  assert.equal(stAnim.ativo, true, 'animação do cantil deve estar ativa após 0.3s');
  assert.equal(stAnim.tipo, 'agua_pura');
  armas.atualiza(1.5, jog.estado);
  assert.equal(armas.estadoAnimacaoItem().ativo, false, 'animação deve encerrar ao completar duração');
});

teste('Técnica especial de controle do fogo (contra-fogo e contenção)', function () {
  var campo = campoTeste();
  var combate = criaCombateIA(null, { campo: campo });
  combate.povoarSetor('campanha', 'normal');

  var rFogo = combate.lancaTecnicaFogo([0, 12, 0], [0, 0, -1], 'chamas');
  assert.equal(rFogo.ok, true);
  assert.equal(rFogo.criados, 3, 'contra-fogo deve criar 3 focos à frente');
  assert.equal(combate.focosTaticos.length, 3);

  var rConter = combate.lancaTecnicaFogo([0, 12, 0], [0, 0, -1], 'conter');
  assert.equal(rConter.ok, true);
  assert.equal(rConter.apagados, 3, 'contenção hídrica deve apagar os 3 focos no raio');
  assert.equal(combate.focosTaticos.length, 0);
});

teste('Modo mobile/ultra-leve: PBR cacheável, armas preguiçosas e combate sem glTF', function () {
  var campo = campoTeste();
  defineModoMobilePBR(true);
  assert.equal(modoMobilePBR(), true);
  var armasMob = criaCorpoArmas3D(null, { mobile: true });
  assert.equal(armasMob.defineSkin('noturno'), true, 'troca sob demanda de skin deve funcionar no modo mobile');
  assert.equal(armasMob.defineSkin('inexistente'), false, 'skin inválida deve retornar false');
  var combUltra = criaCombateIA(null, { campo: campo, mobile: true, ultraLeve: true });
  combUltra.povoarSetor('campanha', 'normal');
  assert.ok(combUltra.inimigos.length >= 10, 'combate ultra-leve deve funcionar normalmente sem baixar glTF');
  defineModoMobilePBR(false);
  assert.equal(modoMobilePBR(), false);
});

teste('Roteador multi-toque: mirar com 1 dedo + atirar com outro + mover joystick', function () {
  var rot = { dx: 0, dy: 0 }, atirando = false, joy = null, pulando = false;
  var rt = criaRoteadorMultiTouch({
    aoMoverJoy: function (x, y) { joy = [x, y]; },
    aoSoltarJoy: function () { joy = null; },
    aoGirarCamera: function (dx, dy) { rot.dx += dx; rot.dy += dy; },
    aoIniciarFogo: function () { atirando = true; },
    aoPararFogo: function () { atirando = false; },
    aoPular: function (v) { pulando = v; }
  });

  // Dedo 1 mira na tela, Dedo 2 segura ATIRAR e Dedo 3 segura joystick ao mesmo tempo
  assert.equal(rt.iniciaLook(1, 200, 150), true);
  assert.equal(rt.iniciaFogo(2, 700, 300), true);
  assert.equal(rt.iniciaJoy(3, 50, 300), true);
  assert.equal(atirando, true);
  assert.deepEqual(joy, [50, 300]);

  // Mover Dedo 1 gira câmera; mover Dedo 2 NÃO duplica giro enquanto Dedo 1 está ativo
  rt.move(1, 230, 135);
  rt.move(2, 710, 310);
  assert.equal(rot.dx, 30);
  assert.equal(rot.dy, -15);
  assert.equal(atirando, true);

  // Soltar Dedo 1 NÃO interrompe o tiro do Dedo 2; arrastar o Dedo 2 agora gira a mira
  rt.termina(1);
  assert.equal(atirando, true);
  assert.equal(rt.estado().lookId, null);
  rt.move(2, 725, 305);
  assert.equal(rot.dx, 45);
  assert.equal(rot.dy, -20);

  // Pular com Dedo 4 enquanto Dedo 2 atira e Dedo 3 anda
  assert.equal(rt.iniciaPulo(4), true);
  assert.equal(pulando, true);
  rt.termina(4);
  assert.equal(pulando, false);
  assert.equal(atirando, true);

  rt.termina(2);
  assert.equal(atirando, false);
  assert.deepEqual(joy, [50, 300]);

  rt.termina(3);
  assert.equal(joy, null);
});

teste('Investigação de passivo IBGL: inimigos ancorados no passivo real e objetivo dinâmico', function () {
  var campo = campoTeste();
  var comb = criaCombateIA(null, { campo: campo });
  comb.povoarSetor('investigacao', 'normal', {
    spawnX: 0,
    spawnZ: 0,
    passivos: {
      primaryPoints: [
        { x: 180, z: -160, tipo: 'inpe', label: 'Incêndio 635 ha', ha: 635 },
        { x: 20, z: 10, tipo: 'deter', label: 'Alerta DETER', ha: 15 }
      ],
      summary: { totalQueimadaHa: 635, deterCount: 1, hotspotCount: 2, threatLevel: 'ALTA', tiNames: ['Yanomami'] }
    }
  });
  var st = comb.contaAtivos();
  assert.equal(st.antenasAtivas, 2, 'deve criar 1 base ilegal por ponto de passivo');
  assert.ok(st.inimigosAtivos >= 4, 'deve escalar inimigos conforme o passivo da região');
  // Todos os acampamentos e inimigos devem manter distância segura do spawn (0, 0)
  comb.destrutiveis.forEach(function (d) {
    if (d.tipo === 'antena') {
      assert.ok(Math.hypot(d.x, d.z) >= 74, 'antena muito perto do spawn');
      assert.ok(Math.abs(d.x) <= 620 && Math.abs(d.z) <= 620, 'antena fora do raio jogável');
    }
  });

  // Também aceita `primaryPoints` aninhados sob `summary` (como devolvido por extractPassivesForSector)
  comb.povoarSetor('investigacao', 'normal', {
    spawnX: 0,
    spawnZ: 0,
    passivos: {
      summary: {
        threatLevel: 'CRÍTICA',
        totalQueimadaHa: 72,
        deterCount: 3,
        hotspotCount: 4,
        primaryPoints: [
          { x: -820, z: -163, tipo: 'foco', label: 'Foco de Calor Ativo', ha: 0 },
          { x: 820, z: 820, tipo: 'deter', label: 'Alerta DETER', ha: 666 },
          { x: -259, z: 820, tipo: 'queim', label: 'Cicatriz', ha: 72 }
        ]
      }
    }
  });
  var stCrit = comb.contaAtivos();
  assert.equal(stCrit.antenasAtivas, 3, 'deve criar 1 base por ponto em summary.primaryPoints');
  assert.ok(stCrit.inimigosAtivos >= 6, 'ameaça CRÍTICA deve gerar >= 6 hostis nos pontos');

  var missoes = criaMissoesModos(null, { campo: campo });
  missoes.definePassivosRegiao(
    { totalQueimadaHa: 635, deterCount: 1, hotspotCount: 2, threatLevel: 'ALTA', tiNames: ['Yanomami'] },
    { nome: 'Caroebe Passivo Sul', municipio: 'Caroebe', lat: 1.1094, lon: -59.4730 }
  );
  missoes.iniciaModo('investigacao');
  var obj = missoes.objetivoAtual(comb);
  assert.ok(obj.titulo.includes('Caroebe'), 'título do objetivo deve mostrar região investigada');
  assert.ok(obj.desc.includes('635 ha'), 'descrição deve refletir os hectares queimados reais');
  assert.ok(obj.alvo && isFinite(obj.alvo.x), 'bússola deve apontar para o passivo ativo');
});

console.log('\nTodos os ' + passou + ' testes do jogo passaram!');
