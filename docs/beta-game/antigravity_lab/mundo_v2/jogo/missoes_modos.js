/* jogo/missoes_modos.js — Modos de Jogo, Campanha Cinematográfica (5 Atos),
   Missões de Resgate, Proteção Ambiental, Fotografia, Combate, Sobrevivência,
   Inventário Interativo, Fabricação (Crafting), Progressão/XP e Parceiro Cooperativo
   (IA tática + sincronização em tempo real entre abas via BroadcastChannel). */

import { criaPrograma } from '../gl/nucleo.js';
import {
  PBR_WORLD_VS, PBR_WORLD_FS, UN_DIF, UN_NOR, UN_ARM,
  geraSkinTaticaPBR, criaCapsulaUV, criaEsferaUV, criaTexturaSolida
} from './skins_pbr.js';

export var MODOS_JOGO = {
  investigacao: { nome: 'Investigação de Passivo (IBGL)', resumo: 'Investigue queimadas, alertas DETER/PRODES e ameaças no ponto escolhido em Roraima.' },
  campanha: { nome: 'Campanha Cinematográfica', resumo: '5 atos narrativos para defender a fronteira Amazônia-Lavrado em Roraima.' },
  sobrevivencia: { nome: 'Sobrevivência Extrema', resumo: 'Gerencie sede, fadiga, clima severo e emboscadas em Roraima.' },
  exploracao: { nome: 'Exploração Livre', resumo: 'Explore livremente os 2 km² (e outros setores) sem pressão de missão.' },
  resgate: { nome: 'Missões de Resgate', resumo: 'Localize e escolte brigadistas e biólogos ilhados na mata.' },
  protecao: { nome: 'Proteção Ambiental', resumo: 'Desative antenas ilegais e contenha focos de degradação no território.' },
  fotografia: { nome: 'Fotografia de Fauna', resumo: 'Catalogar 6 espécies silvestres com a Câmera Arara-Pro.' },
  combate: { nome: 'Combate Tático', resumo: 'Neutralize os acampamentos do grupo fictício Sombra-Roraima.' },
  cooperativo: { nome: 'Cooperativo', resumo: 'Atue com Parceiro Guardião (IA tático ou 2º jogador em outra aba).' }
};

export var PATENTES = [
  { xp: 0, nome: 'Recruta' },
  { xp: 150, nome: 'Mateiro' },
  { xp: 300, nome: 'Guardião de Campo' },
  { xp: 600, nome: 'Especialista Amazônia' },
  { xp: 1000, nome: 'Comandante de Roraima' }
];

export var RECEITAS_CRAFTING = [
  { id: 'curativo', nome: 'Curativo de Ervas (+45 Vida)', custo: { erva: 2 }, resultado: { tipo: 'vida', valor: 45 }, desc: 'Cataplasma cicatrizante com folhas medicinais da floresta.' },
  { id: 'tonico', nome: 'Tônico Amazônico (+50 Estamina / +35 Água)', custo: { erva: 1, agua_pura: 1 }, resultado: { tipo: 'tonico', valor: 50 }, desc: 'Infusão energética hidratante.' },
  { id: 'municao_craft', nome: 'Recarga Improvisada (+24 Munição)', custo: { sucata: 2 }, resultado: { tipo: 'municao', valor: 24 }, desc: 'Reaproveita cartuchos dos acampamentos.' }
];

var PARCEIRO_VS = `
layout(location=0)in vec3 aP;
layout(location=1)in vec3 aN;
layout(location=2)in vec4 iPos;
layout(location=3)in vec4 iCor;
out mediump vec3 vN;
out mediump vec3 vCor;
out mediump float vFog;
void main(){
  vec3 w = (aP * iPos.w + iPos.xyz) - uOrg.xyz;
  vN = aN;
  vCor = iCor.rgb;
  vFog = nevoaD(length(uCam.xyz - w));
  gl_Position = uVP * vec4(w, 1.0);
}`;

var PARCEIRO_FS = `
in mediump vec3 vN;
in mediump vec3 vCor;
in mediump float vFog;
void main(){
  float ndl = max(dot(normalize(vN), normalize(uSol.xyz)), 0.0);
  vec3 c = vCor * (0.4 + 0.8 * ndl) * max(uBrilho, 0.28) * uExposicao;
  o = vec4(mix(sqrt(clamp(c, 0.0, 1.0)), uFogCor.rgb, vFog), 1.0);
}`;

function criaCuboSimples(gl, maxInst) {
  var faces = [
    [[0, 0, 1], [-.5,-.5,.5], [.5,-.5,.5], [.5,.5,.5], [-.5,.5,.5]],
    [[0, 0,-1], [.5,-.5,-.5], [-.5,-.5,-.5], [-.5,.5,-.5], [.5,.5,-.5]],
    [[1, 0, 0], [.5,-.5,.5], [.5,-.5,-.5], [.5,.5,-.5], [.5,.5,.5]],
    [[-1,0, 0], [-.5,-.5,-.5], [-.5,-.5,.5], [-.5,.5,.5], [-.5,.5,-.5]],
    [[0, 1, 0], [-.5,.5,.5], [.5,.5,.5], [.5,.5,-.5], [-.5,.5,-.5]],
    [[0,-1, 0], [-.5,-.5,-.5], [.5,-.5,-.5], [.5,-.5,.5], [-.5,-.5,.5]]
  ];
  var v = [];
  faces.forEach(function (f) {
    var n = f[0], idx = [1, 2, 3, 1, 3, 4];
    idx.forEach(function (k) { v.push(f[k][0], f[k][1], f[k][2], n[0], n[1], n[2]); });
  });
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var b0 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b0);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

  var dados = new Float32Array(maxInst * 8);
  var b1 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b1);
  gl.bufferData(gl.ARRAY_BUFFER, dados.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  return { vao: vao, b1: b1, dados: dados, nv: 36, max: maxInst };
}

/**
 * Cria o gerenciador de missões, modos, inventário, progressão e cooperativo.
 */
export function criaMissoesModos(gl, ctx) {
  ctx = ctx || {};
  var campo = ctx.campo;
  var prog = gl ? criaPrograma(gl, 'coop_pbr', { vs: PBR_WORLD_VS, fs: PBR_WORLD_FS }) : null;
  var capsula = gl ? criaCapsulaUV(gl, 12) : null;
  var esfera = gl ? criaEsferaUV(gl, 12, 10) : null;
  var skinAliado = null, matPele = null;
  if (gl && prog) {
    gl.useProgram(prog.p);
    if (prog.u.uDif) gl.uniform1i(prog.u.uDif, UN_DIF);
    if (prog.u.uNor) gl.uniform1i(prog.u.uNor, UN_NOR);
    if (prog.u.uArm) gl.uniform1i(prog.u.uArm, UN_ARM);
    skinAliado = geraSkinTaticaPBR(gl, 'selva');
    matPele = {
      dif: criaTexturaSolida(gl, 210, 175, 145, 255),
      nor: criaTexturaSolida(gl, 128, 128, 255, 255),
      arm: criaTexturaSolida(gl, 240, 200, 10, 255)
    };
  }
  var listaEnt = [];

  var modoAtual = 'campanha';
  var xp = 0;
  var abates = 0;
  var antenasDestruidas = 0;
  var fotosRegistradas = 0;
  var resgatados = 0;
  var atoCampanha = 1;
  var desbloqueios = { onca12: false, colete: false, lentePro: false };

  var inventario = {
    kit_medico: 1,
    agua_pura: 2,
    erva: 1,
    sucata: 0
  };

  // Pontos de resgate / objetivos no setor 2 km²
  var alvosResgate = [
    { id: 'r1', nome: 'Bióloga Marina (Beira do Igarapé)', x: -165, z: 185, resgatado: false },
    { id: 'r2', nome: 'Brigadista Cauã (Borda do Lavrado)', x: 240, z: -195, resgatado: false },
    { id: 'r3', nome: 'Piloto Yanomami-Apoio (Clareira Sul)', x: -60, z: -310, resgatado: false }
  ];

  // Estado Cooperativo (Parceiro IA + BroadcastChannel)
  var coop = {
    ativo: false,
    tipo: 'ia', // 'ia' | 'rede'
    nomeJogador: 'Guardião-01',
    sala: 'roraima-alfa',
    parceiro: { x: 4, y: 12, z: 4, yaw: 0, nome: 'Parceiro-IA', conectado: false },
    canal: null,
    ultimoEnvio: 0
  };

  var dialogoAtual = null;
  var dialogoTimer = 0;
  var passivoRegiao = null;

  function definePassivosRegiao(summary, meta) {
    passivoRegiao = {
      nome: (meta && (meta.nome || meta.municipio)) || 'Roraima',
      municipio: (meta && meta.municipio) || '',
      lat: meta && meta.lat,
      lon: meta && meta.lon,
      summary: summary || { totalQueimadaHa: 0, deterCount: 0, prodesCount: 0, hotspotCount: 0, tiNames: [], threatLevel: 'BAIXA' }
    };
  }

  function chao(x, z) {
    return campo ? (campo.chao ? campo.chao(x, z) : campo.altura(x, z)) : 0;
  }

  function mostraDialogo(emissor, texto, dur) {
    dialogoAtual = { emissor: emissor, texto: texto };
    dialogoTimer = dur || 6.5;
  }

  function iniciaModo(modo) {
    modoAtual = MODOS_JOGO[modo] ? modo : 'campanha';
    atoCampanha = 1;
    resgatados = 0;
    antenasDestruidas = 0;
    abates = 0;
    alvosResgate.forEach(function (r) { r.resgatado = false; });

    if (modoAtual === 'investigacao' && passivoRegiao) {
      var sr = passivoRegiao.summary || {};
      var tiInfo = (sr.tiNames && sr.tiNames.length) ? (' · TI ' + sr.tiNames[0]) : '';
      mostraDialogo(
        'Central IBGL · ' + (passivoRegiao.municipio || passivoRegiao.nome),
        'Ponto inserido! Passivo local: ' + (sr.totalQueimadaHa || 0) + ' ha queimados, ' +
          (sr.deterCount || 0) + ' alertas DETER, ' + (sr.hotspotCount || 0) + ' focos' + tiInfo +
          '. Neutralize as bases ilegais na área.',
        8
      );
    } else if (modoAtual === 'cooperativo') {
      ativaParceiroIA(true);
      mostraDialogo('Base Boa Vista', 'Modo Cooperativo ativo! Parceiro tático acompanhando na retaguarda.', 6);
    } else if (modoAtual === 'campanha') {
      mostraDialogo('Comandante Araripe', 'Ato 1: Reconheça o território de Roraima, colete suprimentos e neutralize a primeira antena ilegal.', 7);
    } else if (modoAtual === 'fotografia') {
      mostraDialogo('Instituto Biodiversidade', 'Equipe a Câmera Arara-Pro [4] e fotografe 6 espécies da fauna de Roraima.', 7);
    } else if (modoAtual === 'resgate') {
      mostraDialogo('Central de Resgate', 'Siga os marcadores dourados na bússola e aproxime-se [E] para resgatar a equipe.', 7);
    }
  }

  function adicionaXP(valor, motivo, callbacks) {
    xp += valor;
    if (xp >= 200 && !desbloqueios.onca12) {
      desbloqueios.onca12 = true;
      if (callbacks && callbacks.aoDesbloquear) callbacks.aoDesbloquear('onca12', 'Escopeta Onça-12 desbloqueada [Tecla 2]!');
    }
    if (xp >= 400 && !desbloqueios.colete) {
      desbloqueios.colete = true;
      if (callbacks && callbacks.aoDesbloquear) callbacks.aoDesbloquear('colete', 'Colete Reforçado de Roraima (+30 Vida Máxima)!');
    }
    if (xp >= 650 && !desbloqueios.lentePro) {
      desbloqueios.lentePro = true;
      if (callbacks && callbacks.aoDesbloquear) callbacks.aoDesbloquear('lentePro', 'Teleobjetiva Avançada desbloqueada!');
    }
    if (motivo && callbacks && callbacks.aoGanharXP) callbacks.aoGanharXP(valor, motivo);
  }

  function patenteAtual() {
    var p = PATENTES[0].nome;
    for (var i = 0; i < PATENTES.length; i++) if (xp >= PATENTES[i].xp) p = PATENTES[i].nome;
    return p;
  }

  function adicionaItem(tipo, qtd) {
    inventario[tipo] = (inventario[tipo] || 0) + (qtd || 1);
  }

  function usaItem(tipo, jogador, corpoArmas) {
    if (!inventario[tipo] || inventario[tipo] <= 0) return { ok: false, msg: 'Item esgotado' };
    if (tipo === 'kit_medico') {
      inventario[tipo]--;
      jogador.cura(60, 0, 0);
      return { ok: true, msg: 'Kit Médico aplicado (+60 Vida)' };
    }
    if (tipo === 'agua_pura') {
      inventario[tipo]--;
      jogador.cura(0, 55, 10);
      return { ok: true, msg: 'Água Pura consumida (+55 Hidratação)' };
    }
    if (tipo === 'erva') {
      inventario[tipo]--;
      jogador.cura(22, 0, 15);
      return { ok: true, msg: 'Erva Medicinal usada (+22 Vida, +15 Energia)' };
    }
    if (tipo === 'municao') {
      inventario[tipo]--;
      if (corpoArmas) corpoArmas.adicionaMunicao(30);
      return { ok: true, msg: 'Munição reabastecida (+30)' };
    }
    return { ok: false, msg: 'Este item é usado na fabricação.' };
  }

  function fabricaReceita(idReceita, jogador, corpoArmas) {
    var rec = RECEITAS_CRAFTING.find(function (r) { return r.id === idReceita; });
    if (!rec) return { ok: false, msg: 'Receita inválida' };
    for (var k in rec.custo) {
      if ((inventario[k] || 0) < rec.custo[k]) return { ok: false, msg: 'Faltam recursos: ' + k };
    }
    for (var k2 in rec.custo) inventario[k2] -= rec.custo[k2];
    if (rec.resultado.tipo === 'vida') jogador.cura(rec.resultado.valor, 0, 0);
    else if (rec.resultado.tipo === 'tonico') jogador.cura(10, 35, rec.resultado.valor);
    else if (rec.resultado.tipo === 'municao' && corpoArmas) corpoArmas.adicionaMunicao(rec.resultado.valor);
    return { ok: true, msg: rec.nome + ' fabricado e aplicado!' };
  }

  function registraAbate(callbacks) {
    abates++;
    adicionaItem('sucata', 1);
    adicionaXP(65, 'Ameaça neutralizada', callbacks);
  }

  function registraDestruicao(obj, callbacks) {
    adicionaItem('sucata', 1);
    if (obj && obj.tipo === 'antena') {
      antenasDestruidas++;
      adicionaXP(120, 'Antena ilegal destruída', callbacks);
    } else {
      adicionaXP(25, 'Suprimento hostil destruído', callbacks);
    }
  }

  function registraFoto(resFoto, callbacks) {
    if (!resFoto || !resFoto.sucesso) return;
    fotosRegistradas = resFoto.totalDescobertas;
    var bonus = resFoto.nota === 'Ouro' ? 90 : resFoto.nota === 'Prata' ? 60 : 35;
    adicionaXP(bonus, 'Foto ' + resFoto.nota + ': ' + resFoto.especie.nome, callbacks);
  }

  function tentaInteragir(jogador, combate, callbacks, env) {
    var px = jogador.estado.x, pz = jogador.estado.z;
    // 1. Coletáveis próximos
    var col = combate ? combate.coletavelProximo(px, pz, 4.2) : null;
    if (col) {
      col.pego = true;
      if (col.tipo === 'municao') {
        if (callbacks && callbacks.aoPegarMunicao) callbacks.aoPegarMunicao(30);
      } else {
        adicionaItem(col.tipo, 1);
      }
      adicionaXP(15, 'Coletado: ' + col.nome, callbacks);
      return { interagiu: true, tipo: col.tipo, texto: 'Coletado: ' + col.nome };
    }

    // 2. Resgate próximo
    for (var i = 0; i < alvosResgate.length; i++) {
      var r = alvosResgate[i];
      if (!r.resgatado && Math.hypot(r.x - px, r.z - pz) < 5.0) {
        r.resgatado = true;
        resgatados++;
        adicionaXP(140, 'Resgate concluído: ' + r.nome, callbacks);
        mostraDialogo(r.nome, 'Obrigado, Guardião! Área segura. Seguindo para extração.', 6);
        return { interagiu: true, tipo: 'resgate', texto: 'Resgatado: ' + r.nome };
      }
    }

    // 3. Reabastecer cantil em igarapé/rio ou chuva forte
    if (env && (env.naAgua || (env.chuva || 0) > 5.0) && (inventario.agua_pura || 0) < 5) {
      inventario.agua_pura = (inventario.agua_pura || 0) + 1;
      return { interagiu: true, tipo: 'cantil_cheio', texto: '💧 Cantil reabastecido! (' + inventario.agua_pura + '/5)' };
    }
    return { interagiu: false };
  }

  function autoColetaProxima(jogador, combate, callbacks) {
    if (!jogador || !combate) return null;
    var col = combate.coletavelProximo(jogador.estado.x, jogador.estado.z, 1.9);
    if (!col) return null;
    col.pego = true;
    if (col.tipo === 'municao') {
      if (callbacks && callbacks.aoPegarMunicao) callbacks.aoPegarMunicao(30);
    } else {
      adicionaItem(col.tipo, 1);
    }
    adicionaXP(15, 'Coletado: ' + col.nome, callbacks);
    return { interagiu: true, tipo: col.tipo, texto: 'Coletado: ' + col.nome };
  }

  function objetivoAtual(combate) {
    var c = combate ? combate.contaAtivos() : { inimigosAtivos: 0, inimigosTotal: 0, antenasAtivas: 0 };
    if (modoAtual === 'investigacao') {
      var pr = passivoRegiao || {};
      var s = pr.summary || {};
      var locNome = pr.nome || 'Roraima';
      var temPassivos = (s.totalQueimadaHa || 0) > 0 || (s.deterCount || 0) > 0 || (s.hotspotCount || 0) > 0;
      var desc = temPassivos
        ? ('Passivo real: ' + (s.totalQueimadaHa || 0) + ' ha queimados · ' + (s.deterCount || 0) + ' DETER · ' + (s.hotspotCount || 0) + ' focos. Neutralize a operação ilegal.')
        : 'Área sem cicatrizes recentes — Verifique relevo, fauna e patrulha local.';
      var prog = (c.antenasAtivas > 0 || c.inimigosAtivos > 0)
        ? (c.inimigosAtivos + ' hostis · ' + c.antenasAtivas + ' bases no passivo')
        : '✓ Setor investigado e seguro! Volte ao IBGL para novo ponto.';
      return {
        titulo: '🔍 Passivo · ' + locNome,
        desc: desc,
        prog: prog,
        alvo: posAntenaAtiva(combate) || posInimigoAtivo(combate)
      };
    }
    if (modoAtual === 'campanha') {
      if (atoCampanha === 1 && antenasDestruidas < 1) {
        return { titulo: 'Ato 1 · Sinal Clandestino', desc: 'Destrua pelo menos 1 antena ilegal da Sombra-RR.', prog: antenasDestruidas + ' / 1 antena', alvo: posAntenaAtiva(combate) };
      }
      if (atoCampanha === 1 && antenasDestruidas >= 1) {
        atoCampanha = 2;
        mostraDialogo('Comandante Araripe', 'Ato 2: Ótimo! Agora resgate os pesquisadores isolados na mata e documente a fauna.', 7);
      }
      if (atoCampanha === 2 && resgatados < 2) {
        return { titulo: 'Ato 2 · Resgate na Selva', desc: 'Localize e resgate 2 integrantes da equipe científica [E].', prog: resgatados + ' / 2 resgates', alvo: proxResgate() };
      }
      if (atoCampanha === 2 && resgatados >= 2) {
        atoCampanha = 3;
        mostraDialogo('Comandante Araripe', 'Ato 3: Desmantele as antenas restantes e reduza as forças da Sombra-RR!', 7);
      }
      if (c.antenasAtivas > 0) {
        return { titulo: 'Ato 3 · Proteção Territorial', desc: 'Desative todas as antenas ilegais no setor de 2 km².', prog: antenasDestruidas + ' destruídas (' + c.antenasAtivas + ' restantes)', alvo: posAntenaAtiva(combate) };
      }
      return { titulo: 'Campanha Concluída!', desc: 'Setor estabilizado. Continue explorando ou expanda para outra região de Roraima.', prog: 'XP Total: ' + xp, alvo: null };
    }
    if (modoAtual === 'resgate') {
      return { titulo: 'Missão de Resgate', desc: 'Encontre e resgate todos os sobreviventes [E].', prog: resgatados + ' / ' + alvosResgate.length + ' resgatados', alvo: proxResgate() };
    }
    if (modoAtual === 'protecao') {
      return { titulo: 'Proteção Ambiental', desc: 'Destrua as antenas e instalações clandestinas no setor.', prog: c.antenasAtivas + ' antenas restantes', alvo: posAntenaAtiva(combate) };
    }
    if (modoAtual === 'fotografia') {
      return { titulo: 'Expedição Fotográfica', desc: 'Use a Câmera Arara-Pro [4] e fotografe 6 espécies distintas.', prog: fotosRegistradas + ' / 6 espécies', alvo: null };
    }
    if (modoAtual === 'combate') {
      return { titulo: 'Combate Tático', desc: 'Neutralize os mercenários da Sombra-Roraima.', prog: c.inimigosAtivos + ' hostis ativos', alvo: posInimigoAtivo(combate) };
    }
    if (modoAtual === 'sobrevivencia') {
      return { titulo: 'Sobrevivência Extrema', desc: 'Mantenha hidratação, saúde e defenda-se das tempestades e ameaças.', prog: 'Abates: ' + abates + ' · XP: ' + xp, alvo: null };
    }
    return { titulo: 'Exploração Livre', desc: 'Explore a Amazônia e o Lavrado em Roraima. Use [M] para o Mapa 3D.', prog: 'Espécies fotografadas: ' + fotosRegistradas, alvo: null };
  }

  function posAntenaAtiva(combate) {
    if (!combate) return null;
    for (var i = 0; i < combate.destrutiveis.length; i++) {
      var d = combate.destrutiveis[i];
      if (!d.destruido && d.tipo === 'antena') return { x: d.x, z: d.z };
    }
    return null;
  }

  function posInimigoAtivo(combate) {
    if (!combate) return null;
    for (var i = 0; i < combate.inimigos.length; i++) {
      if (combate.inimigos[i].estado !== 'derrotado') return { x: combate.inimigos[i].x, z: combate.inimigos[i].z };
    }
    return null;
  }

  function proxResgate() {
    for (var i = 0; i < alvosResgate.length; i++) {
      if (!alvosResgate[i].resgatado) return { x: alvosResgate[i].x, z: alvosResgate[i].z };
    }
    return null;
  }

  function ativaParceiroIA(ligar) {
    coop.ativo = ligar !== undefined ? !!ligar : !coop.ativo;
    coop.tipo = 'ia';
    coop.parceiro.conectado = coop.ativo;
    coop.parceiro.nome = 'Guardião-IA';
    return coop.ativo;
  }

  function conectaCanalCoop(nome, sala) {
    coop.nomeJogador = nome || 'Guardião-01';
    coop.sala = sala || 'roraima-alfa';
    coop.ativo = true;
    coop.tipo = 'rede';
    if (coop.canal) try { coop.canal.close(); } catch (e) {}
    if (typeof BroadcastChannel !== 'undefined') {
      coop.canal = new BroadcastChannel('roraima_coop_' + coop.sala);
      coop.canal.onmessage = function (ev) {
        var m = ev.data;
        if (!m || m.nome === coop.nomeJogador) return;
        coop.parceiro.x = m.x;
        coop.parceiro.y = m.y;
        coop.parceiro.z = m.z;
        coop.parceiro.yaw = m.yaw;
        coop.parceiro.nome = m.nome;
        coop.parceiro.conectado = true;
      };
    }
  }

  function atualiza(dt, jogadorSt) {
    if (dialogoTimer > 0) {
      dialogoTimer -= dt;
      if (dialogoTimer <= 0) dialogoAtual = null;
    }

    // Atualiza parceiro cooperativo
    if (coop.ativo) {
      if (coop.tipo === 'ia') {
        var alvoX = jogadorSt.x - Math.cos(jogadorSt.yaw) * 3.2 - Math.sin(jogadorSt.yaw) * 2.5;
        var alvoZ = jogadorSt.z + Math.sin(jogadorSt.yaw) * 3.2 - Math.cos(jogadorSt.yaw) * 2.5;
        coop.parceiro.x += (alvoX - coop.parceiro.x) * Math.min(1, dt * 2.4);
        coop.parceiro.z += (alvoZ - coop.parceiro.z) * Math.min(1, dt * 2.4);
        coop.parceiro.y = chao(coop.parceiro.x, coop.parceiro.z);
        coop.parceiro.yaw = jogadorSt.yaw;
      } else if (coop.canal && performance.now() - coop.ultimoEnvio > 60) {
        coop.ultimoEnvio = performance.now();
        coop.canal.postMessage({
          nome: coop.nomeJogador,
          x: jogadorSt.x, y: chao(jogadorSt.x, jogadorSt.z), z: jogadorSt.z, yaw: jogadorSt.yaw
        });
      }
    }

    // Lista de entidades aliadas (parceiro cooperativo + sobreviventes de resgate)
    listaEnt.length = 0;
    if (coop.ativo && coop.parceiro.conectado) {
      var py = chao(coop.parceiro.x, coop.parceiro.z);
      listaEnt.push({ x: coop.parceiro.x, y: py, z: coop.parceiro.z, yaw: coop.parceiro.yaw || 0, cor: [0.65, 0.95, 1.0], sinal: false });
    }
    for (var i = 0; i < alvosResgate.length; i++) {
      var r = alvosResgate[i];
      if (r.resgatado) continue;
      listaEnt.push({ x: r.x, y: chao(r.x, r.z), z: r.z, yaw: 0, cor: [1.0, 0.85, 0.35], sinal: true });
    }
  }

  function desenha(R, gl2) {
    if (!gl2 || !prog || !capsula || !listaEnt.length) return;
    R.usa(prog);
    gl2.enable(gl2.DEPTH_TEST);
    gl2.enable(gl2.CULL_FACE);
    var pulso = 0.5 + 0.5 * Math.sin(performance.now() * 0.004);
    for (var i = 0; i < listaEnt.length; i++) {
      var ent = listaEnt[i];
      var cy = Math.cos(ent.yaw), sy = Math.sin(ent.yaw);
      var mId = function (sx, sy2, sz) {
        return new Float32Array([cy * sx, 0, -sy * sx, 0, 0, sy2, 0, 0, sy * sz, 0, cy * sz, 0, 0, 0, 0, 1]);
      };
      // Corpo + pernas com skin PBR
      gl2.activeTexture(gl2.TEXTURE0 + UN_DIF); gl2.bindTexture(gl2.TEXTURE_2D, skinAliado.dif);
      gl2.activeTexture(gl2.TEXTURE0 + UN_NOR); gl2.bindTexture(gl2.TEXTURE_2D, skinAliado.nor);
      gl2.activeTexture(gl2.TEXTURE0 + UN_ARM); gl2.bindTexture(gl2.TEXTURE_2D, skinAliado.arm);
      gl2.uniform4f(prog.u.uAtlasUv, 0, 0, 1, 1);

      gl2.uniform3f(prog.u.uPosW, ent.x, ent.y + 0.95, ent.z);
      gl2.uniformMatrix4fv(prog.u.uModel, false, mId(0.42, 0.65, 0.26));
      gl2.uniform4f(prog.u.uTint, ent.cor[0], ent.cor[1], ent.cor[2], 0);
      gl2.bindVertexArray(capsula.vao); gl2.drawElements(gl2.TRIANGLES, capsula.nDraw, capsula.tipoIdx, 0);

      gl2.uniform3f(prog.u.uPosW, ent.x + cy * 0.11, ent.y + 0.38, ent.z - sy * 0.11);
      gl2.uniformMatrix4fv(prog.u.uModel, false, mId(0.15, 0.54, 0.15));
      gl2.drawElements(gl2.TRIANGLES, capsula.nDraw, capsula.tipoIdx, 0);

      gl2.uniform3f(prog.u.uPosW, ent.x - cy * 0.11, ent.y + 0.38, ent.z + sy * 0.11);
      gl2.drawElements(gl2.TRIANGLES, capsula.nDraw, capsula.tipoIdx, 0);

      // Cabeça + sinalizador
      gl2.activeTexture(gl2.TEXTURE0 + UN_DIF); gl2.bindTexture(gl2.TEXTURE_2D, matPele.dif);
      gl2.activeTexture(gl2.TEXTURE0 + UN_NOR); gl2.bindTexture(gl2.TEXTURE_2D, matPele.nor);
      gl2.activeTexture(gl2.TEXTURE0 + UN_ARM); gl2.bindTexture(gl2.TEXTURE_2D, matPele.arm);
      gl2.uniform3f(prog.u.uPosW, ent.x, ent.y + 1.42, ent.z);
      gl2.uniformMatrix4fv(prog.u.uModel, false, mId(0.24, 0.26, 0.24));
      gl2.uniform4f(prog.u.uTint, 1, 1, 1, 0);
      gl2.bindVertexArray(esfera.vao); gl2.drawElements(gl2.TRIANGLES, esfera.nDraw, esfera.tipoIdx, 0);

      if (ent.sinal) {
        gl2.uniform3f(prog.u.uPosW, ent.x, ent.y + 3.1 + pulso * 0.5, ent.z);
        gl2.uniformMatrix4fv(prog.u.uModel, false, mId(0.25, 0.25, 0.25));
        gl2.uniform4f(prog.u.uTint, 1.0, 0.85, 0.25, 1.1);
        gl2.drawElements(gl2.TRIANGLES, esfera.nDraw, esfera.tipoIdx, 0);
      }
    }
    gl2.bindVertexArray(null);
    gl2.disable(gl2.CULL_FACE);
    gl2.activeTexture(gl2.TEXTURE0);
    R.conta(120, listaEnt.length);
  }

  function promptProximo(jogadorSt, combate, env) {
    var col = combate ? combate.coletavelProximo(jogadorSt.x, jogadorSt.z, 4.2) : null;
    if (col) return '🖐 Coletar: ' + col.nome + ' [E / Toque]';
    for (var i = 0; i < alvosResgate.length; i++) {
      var r = alvosResgate[i];
      if (!r.resgatado && Math.hypot(r.x - jogadorSt.x, r.z - jogadorSt.z) < 5.0) {
        return '🖐 Resgatar: ' + r.nome + ' [E / Toque]';
      }
    }
    if (env && (env.naAgua || (env.chuva || 0) > 5.0) && (inventario.agua_pura || 0) < 5) {
      return '💧 Encher Cantil na Água/Chuva [E / Toque]';
    }
    return '';
  }

  function serializa() {
    return {
      modoAtual: modoAtual,
      xp: xp,
      abates: abates,
      antenasDestruidas: antenasDestruidas,
      fotosRegistradas: fotosRegistradas,
      resgatados: resgatados,
      atoCampanha: atoCampanha,
      desbloqueios: desbloqueios,
      inventario: inventario,
      resgatesFeitos: alvosResgate.map(function (r) { return r.resgatado; })
    };
  }

  function restaura(d) {
    if (!d) return;
    if (d.modoAtual) modoAtual = d.modoAtual;
    if (isFinite(d.xp)) xp = d.xp;
    if (isFinite(d.abates)) abates = d.abates;
    if (isFinite(d.antenasDestruidas)) antenasDestruidas = d.antenasDestruidas;
    if (isFinite(d.fotosRegistradas)) fotosRegistradas = d.fotosRegistradas;
    if (isFinite(d.resgatados)) resgatados = d.resgatados;
    if (isFinite(d.atoCampanha)) atoCampanha = d.atoCampanha;
    if (d.desbloqueios) Object.assign(desbloqueios, d.desbloqueios);
    if (d.inventario) Object.assign(inventario, d.inventario);
    if (Array.isArray(d.resgatesFeitos)) {
      alvosResgate.forEach(function (r, idx) { r.resgatado = !!d.resgatesFeitos[idx]; });
    }
  }

  return {
    modo: function () { return modoAtual; },
    xp: function () { return xp; },
    patente: patenteAtual,
    desbloqueios: desbloqueios,
    inventario: inventario,
    alvosResgate: alvosResgate,
    coop: coop,
    dialogoAtual: function () { return dialogoAtual; },
    iniciaModo: iniciaModo,
    adicionaXP: adicionaXP,
    adicionaItem: adicionaItem,
    usaItem: usaItem,
    fabricaReceita: fabricaReceita,
    registraAbate: registraAbate,
    registraDestruicao: registraDestruicao,
    registraFoto: registraFoto,
    tentaInteragir: tentaInteragir,
    autoColetaProxima: autoColetaProxima,
    promptProximo: promptProximo,
    definePassivosRegiao: definePassivosRegiao,
    objetivoAtual: objetivoAtual,
    ativaParceiroIA: ativaParceiroIA,
    conectaCanalCoop: conectaCanalCoop,
    mostraDialogo: mostraDialogo,
    atualiza: atualiza,
    desenha: desenha,
    serializa: serializa,
    restaura: restaura
  };
}
