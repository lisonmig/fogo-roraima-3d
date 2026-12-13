/* jogo/corpo_armas_3d.js — Renderizador WebGL2 PBR do corpo completo visível em 1ª pessoa
   (tronco, pernas, botas de couro real e braços anatômicos com skin tática selecionável)
   + Equipamentos 3D fotogramétricos CC0 do Poly Haven (bolt_action_rifle_7_62, service_pistol,
   Camera_01) com normal mapping, ARM (AO/Roughness/Metallic), tecido molhado e lama. */

import { criaPrograma } from '../gl/nucleo.js';
import {
  PBR_VIEW_VS, PBR_VIEW_FS, UN_DIF, UN_NOR, UN_ARM,
  SKINS_TATICAS, carregaGLTF, carregaMaterialPBR, geraSkinTaticaPBR,
  criaCapsulaUV, criaCaixaUV, criaTexturaSolida
} from './skins_pbr.js';

export var ARMAS_DEF = [
  {
    id: 'curupira',
    nome: 'Carabina Curupira-X7',
    tipo: 'rifle',
    cadencia: 0.13,
    dano: 32,
    carregador: 30,
    reservaMax: 150,
    alcance: 220,
    zoomAds: 4.5,
    zoomMin: 2.5,
    zoomMax: 10.0,
    desbloqueada: true,
    cor: [0.95, 0.95, 0.95]
  },
  {
    id: 'onca12',
    nome: 'Escopeta Onça-12',
    tipo: 'escopeta',
    cadencia: 0.68,
    dano: 22,
    carregador: 8,
    reservaMax: 48,
    alcance: 75,
    zoomAds: 1.65,
    zoomMin: 1.3,
    zoomMax: 2.4,
    desbloqueada: false,
    cor: [0.75, 0.72, 0.70]
  },
  {
    id: 'tupa_bio',
    nome: 'Bio-Scanner Tupã',
    tipo: 'bio',
    cadencia: 0.45,
    dano: 15,
    carregador: 12,
    reservaMax: 60,
    alcance: 140,
    zoomAds: 2.6,
    zoomMin: 1.8,
    zoomMax: 5.0,
    desbloqueada: true,
    cor: [0.72, 0.92, 0.96]
  },
  {
    id: 'arara_pro',
    nome: 'Câmera Arara-Pro',
    tipo: 'camera',
    cadencia: 0.5,
    dano: 0,
    carregador: 99,
    reservaMax: 999,
    alcance: 260,
    zoomAds: 5.5,
    zoomMin: 2.0,
    zoomMax: 12.0,
    desbloqueada: true,
    cor: [0.95, 0.95, 0.95]
  }
];

function mat4Persp(fovy, asp, n, f) {
  var t = 1 / Math.tan(fovy * 0.5);
  var m = new Float32Array(16);
  m[0] = t / asp; m[5] = t;
  m[10] = (f + n) / (n - f); m[11] = -1;
  m[14] = (2 * f * n) / (n - f);
  return m;
}

function mat4Mul(a, b) {
  var o = new Float32Array(16);
  for (var c = 0; c < 4; c++) {
    for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

function mat4TRS(tx, ty, tz, rx, ry, rz, sx, sy, sz) {
  var cx = Math.cos(rx), srx = Math.sin(rx);
  var cy = Math.cos(ry), sry = Math.sin(ry);
  var cz = Math.cos(rz), srz = Math.sin(rz);
  return new Float32Array([
    (cy * cz + sry * srx * srz) * sx, (cx * srz) * sx, (-sry * cz + cy * srx * srz) * sx, 0,
    (-cy * srz + sry * srx * cz) * sy, (cx * cz) * sy, (sry * srz + cy * srx * cz) * sy, 0,
    (sry * cx) * sz, (-srx) * sz, (cy * cx) * sz, 0,
    tx, ty, tz, 1
  ]);
}

export function criaCorpoArmas3D(gl, opc) {
  opc = opc || {};
  var mobile = !!opc.mobile;
  var ultraLeve = !!opc.ultraLeve;
  var prog = gl ? criaPrograma(gl, 'corpo_armas_pbr', { vs: PBR_VIEW_VS, fs: PBR_VIEW_FS }) : null;
  var capsula = gl ? criaCapsulaUV(gl, 14) : null;
  var caixa = gl ? criaCaixaUV(gl) : null;

  var skins = {};
  var matCouro = null;
  var matMetal = null;
  var modelos = { rifle: null, escopeta: null, pistol: null, camera: null };
  var skinAtualId = 'selva';

  function garanteSkin(id) {
    if (!gl || !prog) return null;
    var chave = SKINS_TATICAS.some(function (s) { return s.id === id; }) ? id : 'selva';
    if (!skins[chave]) skins[chave] = geraSkinTaticaPBR(gl, chave);
    return skins[chave];
  }

  if (gl && prog) {
    gl.useProgram(prog.p);
    if (prog.u.uDif) gl.uniform1i(prog.u.uDif, UN_DIF);
    if (prog.u.uNor) gl.uniform1i(prog.u.uNor, UN_NOR);
    if (prog.u.uArm) gl.uniform1i(prog.u.uArm, UN_ARM);

    garanteSkin('selva');
    var texMetalDif = criaTexturaSolida(gl, 76, 80, 84, 255);
    var texNorFlat = criaTexturaSolida(gl, 128, 128, 255, 255);
    var texMetalArm = criaTexturaSolida(gl, 240, 85, 210, 255);
    matMetal = { dif: texMetalDif, nor: texNorFlat, arm: texMetalArm };
    matCouro = { dif: criaTexturaSolida(gl, 82, 54, 34, 255), nor: texNorFlat, arm: criaTexturaSolida(gl, 240, 180, 10, 255) };

    if (!ultraLeve) {
      var basePbr = new URL('./assets_pbr/', import.meta.url).href;
      carregaMaterialPBR(gl, basePbr + 'texturas/couro/').then(function (m) {
        matCouro = { dif: m.dif, nor: m.nor || texNorFlat, arm: m.arm || texMetalArm };
      }).catch(function () {});

      carregaGLTF(gl, basePbr + 'modelos/rifle/bolt_action_rifle_7_62_1k.gltf', {
        normalizar: true,
        incluirNos: ['bolt_action_rifle_7_62', 'bolt_action_rifle_7_62_scope', 'bolt_action_rifle_7_62_wrap', 'bolt_action_rifle_7_62_bolt_a', 'bolt_action_rifle_7_62_trigger']
      }).then(function (m) { modelos.rifle = m; }).catch(function () {});

      var carregaSecundarios = function () {
        carregaMaterialPBR(gl, basePbr + 'texturas/metal_ferrugem/').then(function (m) {
          matMetal = { dif: m.dif, nor: m.nor || texNorFlat, arm: m.arm || texMetalArm };
        }).catch(function () {});

        carregaGLTF(gl, basePbr + 'modelos/rifle/bolt_action_rifle_7_62_1k.gltf', {
          normalizar: true,
          incluirNos: ['bolt_action_rifle_7_62', 'bolt_action_rifle_7_62_bolt_a', 'bolt_action_rifle_7_62_trigger']
        }).then(function (m) { modelos.escopeta = m; }).catch(function () {});

        carregaGLTF(gl, basePbr + 'modelos/pistol/service_pistol_1k.gltf', {
          normalizar: true,
          incluirNos: ['service_pistol_pistol_a', 'service_pistol_slide_a', 'service_pistol_hammer_a', 'service_pistol_trigger_a']
        }).then(function (m) { modelos.pistol = m; }).catch(function () {});

        carregaGLTF(gl, basePbr + 'modelos/camera/Camera_01_1k.gltf', {
          normalizar: true,
          excluirNos: ['Camera_01_strap']
        }).then(function (m) { modelos.camera = m; }).catch(function () {});
      };

      if (mobile) setTimeout(carregaSecundarios, 2500);
      else carregaSecundarios();
    }
  }

  var inventarioArmas = ARMAS_DEF.map(function (a) {
    return Object.assign({}, a, { noCarregador: a.carregador, reserva: Math.round(a.reservaMax * 0.6) });
  });

  var slotAtual = 0;
  var recuo = 0;
  var recargaTempo = 0;
  var adsSuave = 0;
  var flashTiro = 0;
  var cadenciaTimer = 0;
  var animItem = { ativo: false, tipo: null, tempo: 0, duracao: 1.35 };

  function iniciaAnimacaoItem(tipo) {
    animItem = { ativo: true, tipo: tipo || 'agua_pura', tempo: 0, duracao: 1.35 };
  }

  function estadoAnimacaoItem() {
    return {
      ativo: animItem.ativo,
      tipo: animItem.tipo,
      progresso: animItem.ativo ? Math.min(1, animItem.tempo / animItem.duracao) : 0
    };
  }

  function armaAtual() { return inventarioArmas[slotAtual]; }

  function defineSkin(id) {
    if (SKINS_TATICAS.some(function (s) { return s.id === id; })) {
      skinAtualId = id;
      garanteSkin(id);
      return true;
    }
    return false;
  }

  function selecionaSlot(idx) {
    if (idx < 0 || idx >= inventarioArmas.length) return false;
    if (!inventarioArmas[idx].desbloqueada) return false;
    if (idx === slotAtual) return true;
    slotAtual = idx;
    recargaTempo = 0;
    return true;
  }

  function desbloqueiaArma(id) {
    for (var i = 0; i < inventarioArmas.length; i++) {
      if (inventarioArmas[i].id === id) { inventarioArmas[i].desbloqueada = true; return true; }
    }
    return false;
  }

  function recarrega() {
    var a = armaAtual();
    if (recargaTempo > 0 || a.tipo === 'camera') return false;
    if (a.noCarregador >= a.carregador || a.reserva <= 0) return false;
    recargaTempo = a.tipo === 'escopeta' ? 1.55 : 1.15;
    return true;
  }

  function tentaDisparar() {
    var a = armaAtual();
    if (cadenciaTimer > 0 || recargaTempo > 0) return null;
    if (a.tipo !== 'camera' && a.noCarregador <= 0) {
      recarrega();
      return { semMunicao: true, arma: a };
    }
    if (a.tipo !== 'camera') a.noCarregador--;
    cadenciaTimer = a.cadencia;
    recuo = a.tipo === 'escopeta' ? 1.0 : a.tipo === 'camera' ? 0.18 : 0.48;
    flashTiro = a.tipo === 'camera' || a.tipo === 'bio' ? 0.03 : 0.08;
    return { disparou: true, arma: a };
  }

  function atualiza(dt, jogadorSt) {
    cadenciaTimer = Math.max(0, cadenciaTimer - dt);
    recuo = Math.max(0, recuo - dt * 6.5);
    flashTiro = Math.max(0, flashTiro - dt);

    if (recargaTempo > 0) {
      recargaTempo -= dt;
      if (recargaTempo <= 0) {
        recargaTempo = 0;
        var a = armaAtual();
        var precisa = a.carregador - a.noCarregador;
        var transf = Math.min(precisa, a.reserva);
        a.noCarregador += transf;
        a.reserva -= transf;
      }
    }

    var alvoAds = jogadorSt && jogadorSt.mirando && recargaTempo <= 0 && !animItem.ativo ? 1 : 0;
    adsSuave += (alvoAds - adsSuave) * Math.min(1, dt * 12);

    if (animItem.ativo) {
      animItem.tempo += dt;
      if (animItem.tempo >= animItem.duracao) animItem.ativo = false;
    }
  }

  function ligaMat(m) {
    gl.activeTexture(gl.TEXTURE0 + UN_DIF); gl.bindTexture(gl.TEXTURE_2D, m.dif);
    gl.activeTexture(gl.TEXTURE0 + UN_NOR); gl.bindTexture(gl.TEXTURE_2D, m.nor);
    gl.activeTexture(gl.TEXTURE0 + UN_ARM); gl.bindTexture(gl.TEXTURE_2D, m.arm);
  }

  function desenhaMalha(malha, mat, cor, molhado, lama, emissivo, lanterna, uvEsc) {
    gl.uniformMatrix4fv(prog.u.uMat, false, mat);
    gl.uniform3f(prog.u.uCor, cor[0], cor[1], cor[2]);
    gl.uniform1f(prog.u.uMolhado, molhado);
    gl.uniform1f(prog.u.uLama, lama);
    gl.uniform1f(prog.u.uEmissivo, emissivo || 0);
    gl.uniform1f(prog.u.uLanterna, lanterna ? 1 : 0);
    if (prog.u.uUvEsc) gl.uniform2f(prog.u.uUvEsc, uvEsc ? uvEsc[0] : 1, uvEsc ? uvEsc[1] : 1);
    gl.bindVertexArray(malha.vao);
    if (malha.tipoIdx) gl.drawElements(gl.TRIANGLES, malha.nDraw, malha.tipoIdx, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, malha.nDraw);
  }

  function desenhaGLTF(modelo, matRoot, tint, molhado, lama, lant) {
    gl.uniformMatrix4fv(prog.u.uMat, false, matRoot);
    gl.uniform1f(prog.u.uMolhado, molhado * 0.6);
    gl.uniform1f(prog.u.uLama, lama * 0.25);
    gl.uniform1f(prog.u.uEmissivo, 0);
    gl.uniform1f(prog.u.uLanterna, lant ? 1 : 0);
    if (prog.u.uUvEsc) gl.uniform2f(prog.u.uUvEsc, 1, 1);
    for (var i = 0; i < modelo.prims.length; i++) {
      var pr = modelo.prims[i];
      ligaMat(pr);
      gl.uniform3f(prog.u.uCor, pr.cor[0] * tint[0], pr.cor[1] * tint[1], pr.cor[2] * tint[2]);
      gl.bindVertexArray(pr.vao);
      if (pr.tipoIdx) gl.drawElements(gl.TRIANGLES, pr.nDraw, pr.tipoIdx, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, pr.nDraw);
    }
  }

  function desenhaViewModel(R, jogadorSt) {
    if (!gl || !prog || !capsula || !jogadorSt) return;
    if (jogadorSt.cameraAerea || jogadorSt.modoFoto) return;

    var asp = R.w / Math.max(1, R.h);
    var projV = mat4Persp((58 * Math.PI) / 180, asp, 0.04, 15.0);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);

    R.usa(prog);
    gl.uniformMatrix4fv(prog.u.uProjV, false, projV);

    var molhado = jogadorSt.molhado || 0;
    var lama = jogadorSt.lama || 0;
    var lant = !!jogadorSt.lanterna;
    var vel = Math.hypot(jogadorSt.vx || 0, jogadorSt.vz || 0);
    var passo = jogadorSt.passoFase || 0;
    var resp = Math.sin(jogadorSt.respiracaoFase || 0) * 0.008;
    var skinM = garanteSkin(skinAtualId);

    // 1. Corpo completo visível (tronco, pernas e botas de couro ao olhar para baixo)
    var olhaBaixo = Math.max(0, -jogadorSt.pitch - 0.12);
    if (olhaBaixo > 0.02 && !jogadorSt.nadando) {
      var balP = Math.sin(passo) * (vel > 0.3 ? 0.35 : 0);
      var inclin = -jogadorSt.pitch;
      var rootCorpo = mat4TRS(0, -0.36, -0.14, inclin * 0.45, 0, 0, 1, 1, 1);
      ligaMat(skinM);
      desenhaMalha(capsula, mat4Mul(rootCorpo, mat4TRS(0, -0.05, -0.02, 0, 0, 0, 0.34, 0.44, 0.22)), [1, 1, 1], molhado, lama * 0.7, 0, lant, [2, 2]);
      desenhaMalha(capsula, mat4Mul(rootCorpo, mat4TRS(-0.11, -0.52, -0.06 + balP * 0.16, balP, 0, 0, 0.13, 0.56, 0.14)), [1, 1, 1], molhado, lama, 0, lant, [1.5, 2.5]);
      desenhaMalha(capsula, mat4Mul(rootCorpo, mat4TRS(0.11, -0.52, -0.06 - balP * 0.16, -balP, 0, 0, 0.13, 0.56, 0.14)), [1, 1, 1], molhado, lama, 0, lant, [1.5, 2.5]);
      ligaMat(matCouro);
      desenhaMalha(caixa, mat4Mul(rootCorpo, mat4TRS(-0.11, -0.84, -0.10 + balP * 0.22, balP * 0.6, 0, 0, 0.13, 0.11, 0.24)), [1, 1, 1], molhado, Math.min(1, lama * 1.4), 0, lant, [1, 1]);
      desenhaMalha(caixa, mat4Mul(rootCorpo, mat4TRS(0.11, -0.84, -0.10 - balP * 0.22, -balP * 0.6, 0, 0, 0.13, 0.11, 0.24)), [1, 1, 1], molhado, Math.min(1, lama * 1.4), 0, lant, [1, 1]);
    }

    // 2. Braços anatômicos esguios (manga tática + punho + mão enluvada sob o cabo) e Equipamento 3D PBR
    var a = armaAtual();
    var swX = Math.cos(passo * 0.5) * (vel > 0.4 ? 0.012 : 0.002) * (1 - adsSuave * 0.85);
    var swY = Math.abs(Math.sin(passo * 0.5)) * (vel > 0.4 ? 0.011 : 0.002) * (1 - adsSuave * 0.85);
    var recDrop = recargaTempo > 0 ? Math.sin((recargaTempo / 1.3) * Math.PI) * 0.16 : 0;
    var itemP = animItem.ativo ? Math.min(1, animItem.tempo / animItem.duracao) : 0;
    var itemArco = animItem.ativo ? Math.sin(itemP * Math.PI) : 0;
    var nadoOsc = jogadorSt.nadando ? Math.sin(performance.now() * 0.007) * 0.12 : 0;

    var adsY = a.tipo === 'bio' ? -0.075 : a.tipo === 'camera' ? -0.09 : -0.082;
    var baseX = (0.19 * (1 - adsSuave)) + swX;
    var baseY = (-0.15 * (1 - adsSuave)) + (adsY * adsSuave) + resp - swY - recDrop - itemArco * 0.34 + (jogadorSt.nadando ? -0.10 + nadoOsc : 0);
    var baseZ = -0.43 + recuo * 0.06 + adsSuave * (a.tipo === 'rifle' ? 0.10 : 0.08);

    var rootArma = mat4TRS(baseX, baseY, baseZ, recuo * 0.12 - recDrop * 1.6, 0, nadoOsc * 0.6, 1, 1, 1);

    function desenhaMaoTatica(posPunho, rotY, ladoEsq) {
      var corLuva = [0.14, 0.14, 0.16];
      var sgn = ladoEsq ? -1 : 1;
      // Antebraço esguio saindo da borda inferior até o punho
      ligaMat(skinM);
      desenhaMalha(capsula, mat4Mul(rootArma, mat4TRS(posPunho[0] + sgn * 0.042, posPunho[1] - 0.14, posPunho[2] + 0.17, 0.98, rotY, 0, 0.046, 0.36, 0.046)), [1, 1, 1], molhado, lama * 0.7, 0, lant, [1.5, 2.2]);
      // Mão/luva tática arredondada envolvendo o cabo
      ligaMat(matCouro);
      desenhaMalha(capsula, mat4Mul(rootArma, mat4TRS(posPunho[0], posPunho[1], posPunho[2], 0.35, rotY, 0, 0.040, 0.072, 0.044)), corLuva, molhado, lama * 0.4, 0, lant, [1, 1]);
    }

    // Quando estiver mirando na luneta do rifle (ADS cheio), oculta o viewmodel para a retícula óptica
    var escondePorLuneta = a.tipo === 'rifle' && adsSuave > 0.72;

    // Equipamento 3D fotogramétrico (Poly Haven CC0) apontando para frente (-Z) + mãos encaixadas
    gl.disable(gl.CULL_FACE);
    if (!escondePorLuneta) {
      if (a.tipo === 'camera') {
        desenhaMaoTatica([0.062, -0.015, -0.08], -0.15, false);
        desenhaMaoTatica([-0.062 * (1 - adsSuave * 0.3), -0.015, -0.08], 0.20, true);
        if (modelos.camera) {
          desenhaGLTF(modelos.camera, mat4Mul(rootArma, mat4TRS(0, 0.015, -0.09, 0, Math.PI, 0, 0.22, 0.22, 0.22)), a.cor, molhado, lama, lant);
        }
      } else if (a.tipo === 'bio') {
        desenhaMaoTatica([0.002, -0.052, -0.095], -0.04, false);
        if (modelos.pistol) {
          desenhaGLTF(modelos.pistol, mat4Mul(rootArma, mat4TRS(0, 0.015, -0.14, 0, Math.PI * 0.5, 0, 0.25, 0.25, 0.25)), a.cor, molhado, lama, lant);
        }
      } else {
        // Carabina Curupira-X7 ou Escopeta Onça-12
        desenhaMaoTatica([0.006, -0.036, -0.045], -0.06, false);
        if (adsSuave < 0.65) desenhaMaoTatica([-0.006, -0.022, -0.21], 0.16, true);
        var modArma = a.tipo === 'escopeta' ? (modelos.escopeta || modelos.rifle) : modelos.rifle;
        if (modArma) {
          var escR = a.tipo === 'escopeta' ? 0.66 : 0.72;
          desenhaGLTF(modArma, mat4Mul(rootArma, mat4TRS(-0.005, 0.025, -0.18, 0, Math.PI * 0.5 - 0.05, 0, escR, escR, escR)), a.cor, molhado, lama, lant);
        } else {
          ligaMat(matMetal);
          desenhaMalha(capsula, mat4Mul(rootArma, mat4TRS(0, 0.02, -0.16, Math.PI * 0.5, 0, 0, 0.055, 0.44, 0.065)), a.cor, molhado, lama * 0.3, 0, lant, [2, 1]);
        }
      }
    }

    // Animação 3D de uso de item (Cantil, Kit Médico, Erva / Tônico)
    if (animItem.ativo) {
      var gole = animItem.tipo === 'agua_pura' ? Math.sin(itemP * Math.PI * 3) * 0.08 : 0;
      var rootItem = mat4TRS(
        -0.08 * (1 - itemArco) + 0.04 * itemArco,
        -0.26 + itemArco * 0.22 + gole * 0.2,
        -0.44 + itemArco * 0.14,
        itemArco * 0.95 + gole,
        -0.25 * itemArco,
        0.35 * itemArco,
        1, 1, 1
      );
      // Braço e mão enluvada trazendo o item até a visão
      ligaMat(skinM);
      desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0.05, -0.14, 0.14, 0.95, -0.08, 0, 0.045, 0.34, 0.045)), [1, 1, 1], molhado, lama * 0.7, 0, lant, [1.5, 2.2]);
      ligaMat(matCouro);
      desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0.0, -0.01, 0.01, 0.3, 0, 0, 0.042, 0.075, 0.046)), [0.14, 0.14, 0.16], molhado, lama * 0.4, 0, lant, [1, 1]);

      if (animItem.tipo === 'agua_pura') {
        // Cantil tático verde-oliva com faixa de couro e tampa prateada
        ligaMat(matMetal);
        desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0, 0.03, 0, 0, 0, 0, 0.095, 0.14, 0.068)), [0.18, 0.44, 0.24], molhado, 0, 0.05, lant, [1, 1]);
        desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0, 0.115, 0, 0, 0, 0, 0.036, 0.045, 0.036)), [0.75, 0.78, 0.80], molhado, 0, 0.08, lant, [1, 1]);
        ligaMat(matCouro);
        desenhaMalha(caixa, mat4Mul(rootItem, mat4TRS(0, 0.025, 0, 0, 0, 0, 0.104, 0.028, 0.076)), [0.36, 0.24, 0.14], molhado, 0, 0, lant, [1, 1]);
      } else if (animItem.tipo === 'kit_medico') {
        // Kit Médico branco com cruz verde-esmeralda
        ligaMat(matMetal);
        desenhaMalha(caixa, mat4Mul(rootItem, mat4TRS(0, 0.03, 0, 0, 0, 0, 0.14, 0.10, 0.055)), [0.92, 0.94, 0.92], molhado, 0, 0.06, lant, [1, 1]);
        desenhaMalha(caixa, mat4Mul(rootItem, mat4TRS(0, 0.03, -0.029, 0, 0, 0, 0.065, 0.022, 0.01)), [0.15, 0.82, 0.38], 0, 0, 0.25, lant, [1, 1]);
        desenhaMalha(caixa, mat4Mul(rootItem, mat4TRS(0, 0.03, -0.029, 0, 0, 0, 0.022, 0.065, 0.01)), [0.15, 0.82, 0.38], 0, 0, 0.25, lant, [1, 1]);
      } else {
        // Erva medicinal / Tônico amazônico em frasco verde-dourado
        ligaMat(skinM);
        desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0, 0.035, 0, 0.2, 0, 0, 0.055, 0.12, 0.055)), [0.25, 0.85, 0.36], 0, 0, 0.3, lant, [1, 1]);
        ligaMat(matMetal);
        desenhaMalha(capsula, mat4Mul(rootItem, mat4TRS(0, 0.105, 0, 0, 0, 0, 0.032, 0.035, 0.032)), [0.92, 0.78, 0.28], 0, 0, 0.15, lant, [1, 1]);
      }
    }

    // Flash do disparo na ponta do cano
    if (flashTiro > 0) {
      ligaMat(matMetal);
      desenhaMalha(caixa, mat4Mul(rootArma, mat4TRS(0, 0.04, -0.48, 0, 0, flashTiro * 40, 0.08, 0.08, 0.08)), [1.0, 0.78, 0.25], 0, 0, 1.5, true);
    }

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
  }

  function adicionaMunicao(qtd) {
    for (var i = 0; i < inventarioArmas.length; i++) {
      if (inventarioArmas[i].tipo !== 'camera') {
        inventarioArmas[i].reserva = Math.min(inventarioArmas[i].reservaMax, inventarioArmas[i].reserva + qtd);
      }
    }
  }

  function serializa() {
    return {
      slotAtual: slotAtual,
      skinAtual: skinAtualId,
      armas: inventarioArmas.map(function (a) {
        return { id: a.id, desbloqueada: a.desbloqueada, noCarregador: a.noCarregador, reserva: a.reserva };
      })
    };
  }

  function restaura(d) {
    if (!d) return;
    if (d.skinAtual) defineSkin(d.skinAtual);
    if (Array.isArray(d.armas)) {
      d.armas.forEach(function (s) {
        for (var i = 0; i < inventarioArmas.length; i++) {
          if (inventarioArmas[i].id === s.id) {
            inventarioArmas[i].desbloqueada = !!s.desbloqueada;
            if (isFinite(s.noCarregador)) inventarioArmas[i].noCarregador = s.noCarregador;
            if (isFinite(s.reserva)) inventarioArmas[i].reserva = s.reserva;
          }
        }
      });
    }
    if (isFinite(d.slotAtual) && inventarioArmas[d.slotAtual] && inventarioArmas[d.slotAtual].desbloqueada) {
      slotAtual = d.slotAtual;
    }
  }

  return {
    armas: inventarioArmas,
    armaAtual: armaAtual,
    slotAtual: function () { return slotAtual; },
    skinAtual: function () { return skinAtualId; },
    defineSkin: defineSkin,
    recarregando: function () { return recargaTempo > 0; },
    selecionaSlot: selecionaSlot,
    desbloqueiaArma: desbloqueiaArma,
    recarrega: recarrega,
    tentaDisparar: tentaDisparar,
    adicionaMunicao: adicionaMunicao,
    iniciaAnimacaoItem: iniciaAnimacaoItem,
    estadoAnimacaoItem: estadoAnimacaoItem,
    atualiza: atualiza,
    desenhaTransp: function (R) { desenhaViewModel(R, R._jogadorEstado); },
    serializa: serializa,
    restaura: restaura
  };
}
