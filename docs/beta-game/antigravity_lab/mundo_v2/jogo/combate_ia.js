/* jogo/combate_ia.js — Sistema de Combate, Objetos Destrutíveis PBR reais (Poly Haven CC0:
   barrel_03, wooden_crate_01, ammo_box, rusty_painted_metal), Partículas/Fragmentos 3D
   e Adversários Fictícios (Mercenários Sombra-Roraima) com geometria humanoide arredondada,
   skin PBR tática escura, botas de couro e máquina de estados (FSM). */

import { criaPrograma } from '../gl/nucleo.js';
import {
  PBR_WORLD_VS, PBR_WORLD_FS, UN_DIF, UN_NOR, UN_ARM,
  carregaGLTF, carregaMaterialPBR, geraSkinTaticaPBR,
  criaCapsulaUV, criaEsferaUV, criaCaixaUV, criaTexturaSolida
} from './skins_pbr.js';

function semeado(seed) {
  var s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function distRaioEsfera(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxD) {
  var lx = cx - ox, ly = cy - oy, lz = cz - oz;
  var t = lx * dx + ly * dy + lz * dz;
  if (t < 0 || t > maxD) return -1;
  var d2 = (lx * lx + ly * ly + lz * lz) - t * t;
  if (d2 > r * r) return -1;
  return t - Math.sqrt(Math.max(0, r * r - d2));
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

export function criaCombateIA(gl, ctx) {
  ctx = ctx || {};
  var campo = ctx.campo;
  var mobile = !!ctx.mobile;
  var ultraLeve = !!ctx.ultraLeve;
  var prog = gl ? criaPrograma(gl, 'combate_pbr', { vs: PBR_WORLD_VS, fs: PBR_WORLD_FS }) : null;

  var capsula = gl ? criaCapsulaUV(gl, 12) : null;
  var esfera = gl ? criaEsferaUV(gl, 12, 10) : null;
  var caixa = gl ? criaCaixaUV(gl) : null;

  var skinInimigo = null;
  var matCouro = null;
  var matMetal = null;
  var matSolido = null;
  var modelos = { barrel: null, crate: null, ammo_box: null, rifle: null };

  if (gl && prog) {
    gl.useProgram(prog.p);
    if (prog.u.uDif) gl.uniform1i(prog.u.uDif, UN_DIF);
    if (prog.u.uNor) gl.uniform1i(prog.u.uNor, UN_NOR);
    if (prog.u.uArm) gl.uniform1i(prog.u.uArm, UN_ARM);

    skinInimigo = geraSkinTaticaPBR(gl, 'sombra_rr');
    var texNorFlat = criaTexturaSolida(gl, 128, 128, 255, 255);
    var texArmFosco = criaTexturaSolida(gl, 240, 210, 10, 255);
    var texBranco = criaTexturaSolida(gl, 235, 235, 235, 255);
    matCouro = { dif: criaTexturaSolida(gl, 70, 48, 30, 255), nor: texNorFlat, arm: texArmFosco };
    matMetal = { dif: criaTexturaSolida(gl, 100, 96, 92, 255), nor: texNorFlat, arm: criaTexturaSolida(gl, 230, 110, 185, 255) };
    matSolido = { dif: texBranco, nor: texNorFlat, arm: texArmFosco };

    if (!ultraLeve) {
      var basePbr = new URL('./assets_pbr/', import.meta.url).href;
      var carregaExtrasCombate = function () {
        carregaMaterialPBR(gl, basePbr + 'texturas/couro/').then(function (m) {
          matCouro = { dif: m.dif, nor: m.nor || texNorFlat, arm: m.arm || texArmFosco };
        }).catch(function () {});
        carregaMaterialPBR(gl, basePbr + 'texturas/metal_ferrugem/').then(function (m) {
          matMetal = { dif: m.dif, nor: m.nor || texNorFlat, arm: m.arm || texArmFosco };
        }).catch(function () {});

        carregaGLTF(gl, basePbr + 'modelos/barrel/barrel_03_1k.gltf', { normalizar: true, baseZero: true })
          .then(function (m) { modelos.barrel = m; }).catch(function () {});
        carregaGLTF(gl, basePbr + 'modelos/crate/wooden_crate_01_1k.gltf', { normalizar: true, baseZero: true })
          .then(function (m) { modelos.crate = m; }).catch(function () {});
        carregaGLTF(gl, basePbr + 'modelos/ammo_box/ammo_box_1k.gltf', { normalizar: true, baseZero: true })
          .then(function (m) { modelos.ammo_box = m; }).catch(function () {});
        carregaGLTF(gl, basePbr + 'modelos/rifle/bolt_action_rifle_7_62_1k.gltf', {
          normalizar: true,
          incluirNos: ['bolt_action_rifle_7_62', 'bolt_action_rifle_7_62_scope', 'bolt_action_rifle_7_62_wrap', 'bolt_action_rifle_7_62_bolt_a', 'bolt_action_rifle_7_62_trigger']
        }).then(function (m) { modelos.rifle = m; }).catch(function () {});
      };

      if (mobile) setTimeout(carregaExtrasCombate, 3500);
      else carregaExtrasCombate();
    }
  }

  var inimigos = [];
  var destrutiveis = [];
  var particulas = [];
  var coletaveis = [];
  var focosTaticos = [];
  var ultPx = 0, ultPz = 0;
  var rnd = semeado(20261213);

  function chao(x, z) {
    return campo ? (campo.chao ? campo.chao(x, z) : campo.altura(x, z)) : 0;
  }

  function povoarSetor(modoJogo, dificuldade, opcoes) {
    inimigos.length = 0;
    destrutiveis.length = 0;
    particulas.length = 0;
    coletaveis.length = 0;
    focosTaticos.length = 0;

    var multHp = dificuldade === 'sobrevivente' ? 1.35 : dificuldade === 'dificil' ? 1.2 : dificuldade === 'facil' ? 0.75 : 1.0;
    var acampamentos = [
      { x: 180, z: -140, n: 4 },
      { x: -260, z: -220, n: 5 },
      { x: 320, z: 240, n: 5 },
      { x: -340, z: 290, n: 4 },
      { x: 40, z: -420, n: 6 }
    ];

    if (opcoes && opcoes.passivos) {
      var sum = opcoes.passivos.summary || {};
      var ptsRaw = Array.isArray(opcoes.passivos.primaryPoints)
        ? opcoes.passivos.primaryPoints
        : (Array.isArray(sum.primaryPoints) ? sum.primaryPoints : []);
      var pts = ptsRaw;
      var sx0 = isFinite(opcoes.spawnX) ? opcoes.spawnX : 0;
      var sz0 = isFinite(opcoes.spawnZ) ? opcoes.spawnZ : 0;
      var nivel = sum.threatLevel || 'MODERADA';
      var afastaDeSpawn = function (ax, az, idx) {
        var cx = Math.max(-620, Math.min(620, ax));
        var cz = Math.max(-620, Math.min(620, az));
        var dx = cx - sx0, dz = cz - sz0, d = Math.hypot(dx, dz);
        if (d < 75) {
          var ang = d > 1 ? Math.atan2(dz, dx) : (idx * 1.9 + 0.5);
          cx = Math.max(-620, Math.min(620, sx0 + Math.cos(ang) * 90));
          cz = Math.max(-620, Math.min(620, sz0 + Math.sin(ang) * 90));
        }
        return { ax: Math.round(cx), az: Math.round(cz) };
      };
      if (pts.length > 0) {
        acampamentos = [];
        for (var pIdx = 0; pIdx < Math.min(4, pts.length); pIdx++) {
          var p = pts[pIdx];
          var pos = afastaDeSpawn(p.x || 0, p.z || 0, pIdx);
          var nSquad = nivel === 'CRÍTICA' ? 3 : nivel === 'ALTA' ? (pIdx === 0 ? 3 : 2) : 2;
          acampamentos.push({
            x: pos.ax, z: pos.az, n: nSquad,
            tipo: p.tipo || 'passivo', label: p.label || 'Passivo Ambiental'
          });
        }
      } else {
        var rPos = afastaDeSpawn(sx0 + 170, sz0 - 135, 0);
        acampamentos = [{ x: rPos.ax, z: rPos.az, n: 2, tipo: 'patrulha', label: 'Patrulha de Borda' }];
      }
    }

    if (modoJogo === 'exploracao' || modoJogo === 'fotografia') {
      acampamentos = [acampamentos[0] ? Object.assign({}, acampamentos[0], { n: Math.min(2, acampamentos[0].n) }) : { x: 390, z: -380, n: 2 }];
    }

    var idSeq = 1;
    acampamentos.forEach(function (ac, idxAc) {
      destrutiveis.push({
        id: idSeq++,
        tipo: 'antena',
        passivoTipo: ac.tipo || '',
        passivoLabel: ac.label || '',
        x: ac.x, z: ac.z, y: chao(ac.x, ac.z),
        r: 0.9, h: 3.4, hp: 140, maxHp: 140, destruido: false, explosivo: false
      });
      for (var c = 0; c < 4; c++) {
        var ang = (c / 4) * Math.PI * 2 + idxAc;
        var px = ac.x + Math.cos(ang) * (4.5 + c * 1.1);
        var pz = ac.z + Math.sin(ang) * (4.5 + c * 1.1);
        var ehBarril = c % 2 === 0;
        destrutiveis.push({
          id: idSeq++,
          tipo: ehBarril ? 'barril' : 'caixa',
          x: px, z: pz, y: chao(px, pz),
          r: ehBarril ? 0.55 : 0.72,
          h: ehBarril ? 1.2 : 1.1,
          hp: ehBarril ? 45 : 65,
          maxHp: ehBarril ? 45 : 65,
          destruido: false,
          explosivo: ehBarril
        });
      }

      coletaveis.push({ id: idSeq++, tipo: 'municao', nome: 'Caixa de Munição (+30)', x: ac.x + 2.5, z: ac.z - 2.5, y: chao(ac.x + 2.5, ac.z - 2.5), pego: false });
      coletaveis.push({ id: idSeq++, tipo: 'kit_medico', nome: 'Kit Médico de Campo', x: ac.x - 2.8, z: ac.z + 2.1, y: chao(ac.x - 2.8, ac.z + 2.1), pego: false });

      for (var s = 0; s < ac.n; s++) {
        var aS = (s / ac.n) * Math.PI * 2 + 0.4;
        var ex = ac.x + Math.cos(aS) * (7 + s * 2.5);
        var ez = ac.z + Math.sin(aS) * (7 + s * 2.5);
        inimigos.push({
          id: idSeq++,
          nome: (ac.label ? 'Sombra-RR (' + ac.label + ') #' : 'Mercenário Sombra-RR #') + idSeq,
          passivoLabel: ac.label || '',
          x: ex, z: ez, y: chao(ex, ez),
          homeX: ex, homeZ: ez,
          yaw: aS + Math.PI,
          hp: Math.round(95 * multHp),
          maxHp: Math.round(95 * multHp),
          estado: 'patrulha',
          alertaTimer: 0,
          tiroTimer: 0.8 + rnd() * 1.2,
          passoFase: rnd() * 6,
          flash: 0,
          queda: 0,
          ultVistoX: ex, ultVistoZ: ez,
          patrulhaAng: aS
        });
      }
    });

    for (var n = 0; n < 22; n++) {
      var sx = (rnd() - 0.5) * 1100;
      var sz = (rnd() - 0.5) * 1100;
      var ehErva = n % 2 === 0;
      coletaveis.push({
        id: idSeq++,
        tipo: ehErva ? 'erva' : 'agua_pura',
        nome: ehErva ? 'Erva Medicinal Amazônica' : 'Cantil de Água Pura',
        x: sx, z: sz, y: chao(sx, sz), pego: false
      });
    }
  }

  function criaParticulas(x, y, z, cor, qtd, velBase, vidaMax) {
    for (var i = 0; i < qtd && particulas.length < 450; i++) {
      var a = rnd() * Math.PI * 2;
      var v = velBase * (0.35 + rnd() * 0.85);
      particulas.push({
        x: x, y: y, z: z,
        vx: Math.cos(a) * v,
        vy: velBase * (0.3 + rnd() * 0.9),
        vz: Math.sin(a) * v,
        tam: 0.08 + rnd() * 0.14,
        cor: cor,
        vida: vidaMax * (0.6 + rnd() * 0.6),
        vidaMax: vidaMax,
        emissivo: cor[0] > 0.8 ? 0.9 : 0.05
      });
    }
  }

  function detonaBarril(d, callbacks) {
    criaParticulas(d.x, d.y + 0.7, d.z, [1.0, 0.55, 0.12], 26, 9.5, 0.9);
    criaParticulas(d.x, d.y + 0.9, d.z, [0.22, 0.20, 0.19], 16, 4.5, 1.4);
    if (callbacks && callbacks.aoExplodir) callbacks.aoExplodir(d.x, d.y, d.z);

    for (var i = 0; i < inimigos.length; i++) {
      var ini = inimigos[i];
      if (ini.estado === 'derrotado') continue;
      var dist = Math.hypot(ini.x - d.x, ini.z - d.z);
      if (dist < 10) {
        var dmg = Math.round(120 * (1 - dist / 10));
        ini.hp -= dmg;
        ini.flash = 0.25;
        if (ini.hp <= 0) {
          ini.hp = 0;
          ini.estado = 'derrotado';
          if (callbacks && callbacks.aoAbater) callbacks.aoAbater(ini);
        } else {
          ini.estado = 'combate';
        }
      }
    }
  }

  function processaTiroJogador(origem, dir, arma, callbacks) {
    if (!arma || arma.tipo === 'camera') return { acertou: false };
    var raios = arma.tipo === 'escopeta' ? 6 : 1;
    var acertouAlgum = false;

    for (var r = 0; r < raios; r++) {
      var esp = arma.tipo === 'escopeta' ? 0.055 : 0.008;
      var dx = dir[0] + (rnd() - 0.5) * esp;
      var dy = dir[1] + (rnd() - 0.5) * esp;
      var dz = dir[2] + (rnd() - 0.5) * esp;
      var ln = Math.hypot(dx, dy, dz) || 1;
      dx /= ln; dy /= ln; dz /= ln;

      var melhorT = arma.alcance;
      var alvoIni = null;
      var alvoDest = null;

      for (var i = 0; i < inimigos.length; i++) {
        var ini = inimigos[i];
        if (ini.estado === 'derrotado') continue;
        var t = distRaioEsfera(origem[0], origem[1], origem[2], dx, dy, dz, ini.x, ini.y + 1.0, ini.z, 0.62, melhorT);
        if (t > 0 && t < melhorT) { melhorT = t; alvoIni = ini; alvoDest = null; }
      }

      for (var j = 0; j < destrutiveis.length; j++) {
        var d = destrutiveis[j];
        if (d.destruido) continue;
        var td = distRaioEsfera(origem[0], origem[1], origem[2], dx, dy, dz, d.x, d.y + d.h * 0.5, d.z, d.r * 1.15, melhorT);
        if (td > 0 && td < melhorT) { melhorT = td; alvoDest = d; alvoIni = null; }
      }

      var px = origem[0] + dx * Math.min(melhorT, 45);
      var py = origem[1] + dy * Math.min(melhorT, 45);
      var pz = origem[2] + dz * Math.min(melhorT, 45);
      particulas.push({
        x: origem[0] + dx * 1.2, y: origem[1] + dy * 1.2 - 0.1, z: origem[2] + dz * 1.2,
        vx: (px - origem[0]) * 10, vy: (py - origem[1]) * 10, vz: (pz - origem[2]) * 10,
        tam: arma.tipo === 'bio' ? 0.08 : 0.05,
        cor: arma.tipo === 'bio' ? [0.2, 0.95, 0.85] : [1.0, 0.85, 0.35],
        vida: 0.09, vidaMax: 0.09, emissivo: 1.2
      });

      if (alvoIni) {
        acertouAlgum = true;
        alvoIni.hp -= arma.dano;
        alvoIni.flash = 0.18;
        alvoIni.estado = 'combate';
        alvoIni.ultVistoX = origem[0];
        alvoIni.ultVistoZ = origem[2];
        criaParticulas(origem[0] + dx * melhorT, origem[1] + dy * melhorT, origem[2] + dz * melhorT, [0.95, 0.3, 0.25], 6, 3.2, 0.35);
        if (alvoIni.hp <= 0) {
          alvoIni.hp = 0;
          alvoIni.estado = 'derrotado';
          if (callbacks && callbacks.aoAbater) callbacks.aoAbater(alvoIni);
        }
      } else if (alvoDest) {
        acertouAlgum = true;
        alvoDest.hp -= arma.dano;
        var corFrag = alvoDest.tipo === 'caixa' ? [0.58, 0.40, 0.22] : [0.85, 0.45, 0.20];
        criaParticulas(origem[0] + dx * melhorT, origem[1] + dy * melhorT, origem[2] + dz * melhorT, corFrag, 8, 4.5, 0.55);
        if (alvoDest.hp <= 0) {
          alvoDest.destruido = true;
          if (alvoDest.explosivo) detonaBarril(alvoDest, callbacks);
          else criaParticulas(alvoDest.x, alvoDest.y + 0.6, alvoDest.z, corFrag, 18, 6.0, 0.9);
          if (callbacks && callbacks.aoDestruir) callbacks.aoDestruir(alvoDest);
        }
      } else {
        for (var s = 4; s <= melhorT; s += 3) {
          var tx = origem[0] + dx * s, ty = origem[1] + dy * s, tz = origem[2] + dz * s;
          var ch = chao(tx, tz);
          if (ty <= ch) {
            criaParticulas(tx, ch + 0.08, tz, [0.46, 0.38, 0.26], 5, 2.8, 0.45);
            break;
          }
        }
      }
    }

    var raioSom = arma.tipo === 'bio' ? 18 : 75;
    for (var k = 0; k < inimigos.length; k++) {
      var e = inimigos[k];
      if (e.estado === 'derrotado') continue;
      if (Math.hypot(e.x - origem[0], e.z - origem[2]) < raioSom && e.estado === 'patrulha') {
        e.estado = 'alerta';
        e.alertaTimer = 10;
        e.ultVistoX = origem[0];
        e.ultVistoZ = origem[2];
      }
    }
    return { acertou: acertouAlgum };
  }

  function atualiza(dt, jogadorSt, ctxAt) {
    ctxAt = ctxAt || {};
    var px = jogadorSt.x, py = jogadorSt.y, pz = jogadorSt.z;
    ultPx = px; ultPz = pz;
    var dificuldade = ctxAt.dificuldade || 'normal';
    var danoMult = dificuldade === 'sobrevivente' ? 1.55 : dificuldade === 'dificil' ? 1.25 : dificuldade === 'facil' ? 0.6 : 1.0;

    for (var i = 0; i < inimigos.length; i++) {
      var e = inimigos[i];
      e.flash = Math.max(0, e.flash - dt);

      if (e.estado === 'derrotado') {
        e.queda = Math.min(1.5, e.queda + dt * 4.5);
        continue;
      }

      var dx = px - e.x, dz = pz - e.z;
      var dist = Math.hypot(dx, dz);
      var visaoAlcance = jogadorSt.agachado ? 36 : 58;
      var veJogador = dist < visaoAlcance && !jogadorSt.cameraAerea && !jogadorSt.modoFoto;

      if (veJogador) {
        e.estado = 'combate';
        e.ultVistoX = px; e.ultVistoZ = pz;
        e.alertaTimer = 12;
      }

      if (e.estado === 'patrulha') {
        e.patrulhaAng += dt * 0.35;
        var tx = e.homeX + Math.cos(e.patrulhaAng) * 8;
        var tz = e.homeZ + Math.sin(e.patrulhaAng) * 8;
        e.yaw = Math.atan2(tx - e.x, tz - e.z);
        e.x += Math.sin(e.yaw) * 1.8 * dt;
        e.z += Math.cos(e.yaw) * 1.8 * dt;
        e.passoFase += dt * 3.5;
      } else if (e.estado === 'alerta' || e.estado === 'busca') {
        e.alertaTimer -= dt;
        var ax = e.ultVistoX - e.x, az = e.ultVistoZ - e.z;
        if (Math.hypot(ax, az) > 2.5) {
          e.yaw = Math.atan2(ax, az);
          e.x += Math.sin(e.yaw) * 2.8 * dt;
          e.z += Math.cos(e.yaw) * 2.8 * dt;
          e.passoFase += dt * 5.0;
        }
        if (e.alertaTimer <= 0) e.estado = 'patrulha';
      } else if (e.estado === 'combate') {
        e.yaw = Math.atan2(dx, dz);
        if (dist > 22) {
          e.x += Math.sin(e.yaw) * 3.4 * dt;
          e.z += Math.cos(e.yaw) * 3.4 * dt;
          e.passoFase += dt * 6.0;
        } else if (dist < 9) {
          e.x += Math.cos(e.yaw) * 2.3 * dt;
          e.z -= Math.sin(e.yaw) * 2.3 * dt;
          e.passoFase += dt * 4.5;
        }

        e.tiroTimer -= dt;
        if (e.tiroTimer <= 0) {
          e.tiroTimer = (dificuldade === 'dificil' || dificuldade === 'sobrevivente' ? 0.95 : 1.45) + rnd() * 0.9;
          var dirX = dx / Math.max(0.1, dist), dirZ = dz / Math.max(0.1, dist);
          particulas.push({
            x: e.x + dirX * 0.8, y: e.y + 1.35, z: e.z + dirZ * 0.8,
            vx: dirX * 48, vy: ((py - 0.2 - (e.y + 1.35)) / Math.max(1, dist)) * 48, vz: dirZ * 48,
            tam: 0.07, cor: [1.0, 0.35, 0.20], vida: 0.25, vidaMax: 0.25, emissivo: 1.3
          });
          if (ctxAt.aoTiroInimigo) ctxAt.aoTiroInimigo(e);
          var chance = Math.max(0.18, 0.68 - dist * 0.01) * (jogadorSt.agachado ? 0.72 : 1) * (jogadorSt.correndo ? 0.75 : 1);
          if (rnd() < chance && ctxAt.aoDanoJogador) {
            ctxAt.aoDanoJogador(Math.round((8 + rnd() * 6) * danoMult));
          }
        }
        if (!veJogador) {
          e.alertaTimer -= dt;
          if (e.alertaTimer <= 0) e.estado = 'busca';
        }
      }
      e.y = chao(e.x, e.z);
    }

    for (var fIdx = focosTaticos.length - 1; fIdx >= 0; fIdx--) {
      var ft = focosTaticos[fIdx];
      ft.vida -= dt;
      if (ft.vida <= 0) { focosTaticos.splice(fIdx, 1); continue; }
      if (rnd() < dt * 8) {
        criaParticulas(ft.x + (rnd() - 0.5) * 1.4, ft.y + 0.4, ft.z + (rnd() - 0.5) * 1.4, [1.0, 0.58, 0.14], 1, 2.8, 0.55);
      }
      for (var fi = 0; fi < inimigos.length; fi++) {
        var iniF = inimigos[fi];
        if (iniF.estado === 'derrotado') continue;
        if (Math.hypot(iniF.x - ft.x, iniF.z - ft.z) <= ft.raio) {
          iniF.hp -= 16 * dt;
          iniF.flash = 0.14;
          iniF.estado = 'combate';
          if (iniF.hp <= 0) {
            iniF.hp = 0;
            iniF.estado = 'derrotado';
            if (ctxAt.aoAbater) ctxAt.aoAbater(iniF);
          }
        }
      }
      for (var fd = 0; fd < destrutiveis.length; fd++) {
        var dF = destrutiveis[fd];
        if (dF.destruido) continue;
        if (Math.hypot(dF.x - ft.x, dF.z - ft.z) <= ft.raio) {
          dF.hp -= 20 * dt;
          if (dF.hp <= 0) {
            dF.destruido = true;
            if (dF.explosivo) detonaBarril(dF, ctxAt);
            else criaParticulas(dF.x, dF.y + 0.6, dF.z, [0.9, 0.45, 0.18], 14, 5.2, 0.8);
            if (ctxAt.aoDestruir) ctxAt.aoDestruir(dF);
          }
        }
      }
    }

    for (var p = particulas.length - 1; p >= 0; p--) {
      var pt = particulas[p];
      pt.vida -= dt;
      if (pt.vida <= 0) { particulas.splice(p, 1); continue; }
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
      if (pt.emissivo < 0.8) pt.vy -= 9.8 * dt;
      var chP = chao(pt.x, pt.z);
      if (pt.y < chP + 0.05) { pt.y = chP + 0.05; pt.vy *= -0.3; pt.vx *= 0.6; pt.vz *= 0.6; }
    }
  }

  function ligaMat(m) {
    gl.activeTexture(gl.TEXTURE0 + UN_DIF); gl.bindTexture(gl.TEXTURE_2D, m.dif);
    gl.activeTexture(gl.TEXTURE0 + UN_NOR); gl.bindTexture(gl.TEXTURE_2D, m.nor);
    gl.activeTexture(gl.TEXTURE0 + UN_ARM); gl.bindTexture(gl.TEXTURE_2D, m.arm);
  }

  function drawPrim(malha, mat, posW, matModel, tint, em) {
    ligaMat(mat);
    gl.uniform3f(prog.u.uPosW, posW[0], posW[1], posW[2]);
    gl.uniformMatrix4fv(prog.u.uModel, false, matModel);
    gl.uniform4f(prog.u.uTint, tint[0], tint[1], tint[2], em || 0);
    gl.uniform4f(prog.u.uAtlasUv, 0, 0, 1, 1);
    gl.bindVertexArray(malha.vao);
    if (malha.tipoIdx) gl.drawElements(gl.TRIANGLES, malha.nDraw, malha.tipoIdx, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, malha.nDraw);
  }

  function drawGLTF(modelo, posW, matModel, tint) {
    gl.uniform3f(prog.u.uPosW, posW[0], posW[1], posW[2]);
    gl.uniformMatrix4fv(prog.u.uModel, false, matModel);
    gl.uniform4f(prog.u.uAtlasUv, 0, 0, 1, 1);
    for (var i = 0; i < modelo.prims.length; i++) {
      var pr = modelo.prims[i];
      ligaMat(pr);
      gl.uniform4f(prog.u.uTint, pr.cor[0] * tint[0], pr.cor[1] * tint[1], pr.cor[2] * tint[2], 0);
      gl.bindVertexArray(pr.vao);
      if (pr.tipoIdx) gl.drawElements(gl.TRIANGLES, pr.nDraw, pr.tipoIdx, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, pr.nDraw);
    }
  }

  function desenha(R, gl2) {
    if (!gl2 || !prog) return;
    R.usa(prog);
    gl2.enable(gl2.DEPTH_TEST);
    gl2.disable(gl2.CULL_FACE);

    // 1. Inimigos humanoides articulados com skin PBR Sombra-RR + couro + rifle CC0
    for (var i = 0; i < inimigos.length; i++) {
      var e = inimigos[i];
      if (Math.hypot(e.x - ultPx, e.z - ultPz) > 260) continue;
      var q = e.queda;
      var tint = e.flash > 0 ? [1.6, 0.5, 0.4] : [1, 1, 1];
      var baseY = e.y + (1 - q * 0.65) * 0.92;
      var cy = Math.cos(e.yaw), sy = Math.sin(e.yaw);
      var sw = Math.sin(e.passoFase) * 0.25 * (1 - q / 1.5);

      // Tronco + colete balístico
      drawPrim(capsula, skinInimigo, [e.x, baseY, e.z], mat4TRS(0, 0, 0, q, e.yaw, 0, 0.44, 0.66, 0.28), tint, 0);
      // Cabeça + capacete tático
      var cabOff = 0.46 * Math.cos(q);
      drawPrim(esfera, matCouro, [e.x, baseY + cabOff, e.z + 0.46 * Math.sin(q)], mat4TRS(0, 0, 0, 0, e.yaw, 0, 0.24, 0.26, 0.24), [1.1, 0.9, 0.78], 0);
      drawPrim(esfera, matMetal, [e.x, baseY + cabOff + 0.05, e.z + 0.46 * Math.sin(q)], mat4TRS(0, 0, 0, 0, e.yaw, 0, 0.27, 0.17, 0.27), [0.35, 0.37, 0.39], 0);
      if (e.estado === 'combate') {
        drawPrim(caixa, matSolido, [e.x + sy * 0.13, baseY + cabOff, e.z + cy * 0.13], mat4TRS(0, 0, 0, 0, e.yaw, 0, 0.12, 0.05, 0.05), [1.0, 0.18, 0.12], 0.9);
      }
      // Pernas e botas de couro
      drawPrim(capsula, skinInimigo, [e.x + cy * 0.12, e.y + 0.40, e.z - sy * 0.12], mat4TRS(0, 0, 0, sw + q, e.yaw, 0, 0.16, 0.56, 0.16), tint, 0);
      drawPrim(capsula, skinInimigo, [e.x - cy * 0.12, e.y + 0.40, e.z + sy * 0.12], mat4TRS(0, 0, 0, -sw + q, e.yaw, 0, 0.16, 0.56, 0.16), tint, 0);
      // Rifle nas mãos do mercenário
      if (modelos.rifle && e.estado !== 'derrotado') {
        drawGLTF(modelos.rifle, [e.x + sy * 0.28, baseY + 0.05, e.z + cy * 0.28], mat4TRS(0, 0, 0, 0, e.yaw - Math.PI * 0.5, 0, 0.85, 0.85, 0.85), [0.85, 0.85, 0.85]);
      }
    }

    // 2. Objetos Destrutíveis CC0 do Poly Haven (barrel_03, wooden_crate_01, antena metal_ferrugem)
    for (var j = 0; j < destrutiveis.length; j++) {
      var d = destrutiveis[j];
      if (d.destruido || Math.hypot(d.x - ultPx, d.z - ultPz) > 260) continue;
      if (d.tipo === 'barril') {
        if (modelos.barrel) drawGLTF(modelos.barrel, [d.x, d.y, d.z], mat4TRS(0, 0, 0, 0, j, 0, 1.15, 1.15, 1.15), [1.25, 0.65, 0.58]);
        else drawPrim(capsula, matMetal, [d.x, d.y + 0.55, d.z], mat4TRS(0, 0, 0, 0, 0, 0, 0.72, 1.1, 0.72), [0.85, 0.2, 0.15], 0);
      } else if (d.tipo === 'caixa') {
        if (modelos.crate) drawGLTF(modelos.crate, [d.x, d.y, d.z], mat4TRS(0, 0, 0, 0, j * 0.6, 0, 1.25, 1.25, 1.25), [1, 1, 1]);
        else drawPrim(caixa, matCouro, [d.x, d.y + 0.5, d.z], mat4TRS(0, 0, 0, 0, 0.3, 0, 1.0, 1.0, 1.0), [0.8, 0.6, 0.4], 0);
      } else {
        // Antena ilegal de metal oxidado
        drawPrim(capsula, matMetal, [d.x, d.y + 1.5, d.z], mat4TRS(0, 0, 0, 0, 0, 0, 0.28, 3.0, 0.28), [1, 1, 1], 0);
        drawPrim(caixa, matMetal, [d.x, d.y + 0.45, d.z], mat4TRS(0, 0, 0, 0, 0.4, 0, 0.75, 0.9, 0.75), [0.9, 0.9, 0.9], 0);
        drawPrim(esfera, matSolido, [d.x, d.y + 3.1, d.z], mat4TRS(0, 0, 0, 0, 0, 0, 0.24, 0.24, 0.24), [1.0, 0.22, 0.15], 1.1);
      }
    }

    // 3. Coletáveis (ammo_box CC0 + suprimentos)
    var tNow = performance.now() * 0.003;
    for (var c = 0; c < coletaveis.length; c++) {
      var col = coletaveis[c];
      if (col.pego || Math.hypot(col.x - ultPx, col.z - ultPz) > 140) continue;
      if (col.tipo === 'municao' && modelos.ammo_box) {
        drawGLTF(modelos.ammo_box, [col.x, col.y, col.z], mat4TRS(0, 0, 0, 0, tNow * 0.4 + c, 0, 0.65, 0.65, 0.65), [1.1, 1.1, 1.1]);
      } else {
        var corCol = col.tipo === 'erva' ? [0.22, 0.85, 0.36] : col.tipo === 'agua_pura' ? [0.25, 0.75, 1.0] : col.tipo === 'kit_medico' ? [0.95, 0.28, 0.28] : [0.92, 0.75, 0.25];
        drawPrim(esfera, matSolido, [col.x, col.y + 0.35 + Math.sin(tNow + c) * 0.08, col.z], mat4TRS(0, 0, 0, 0, tNow + c, 0, 0.36, 0.36, 0.36), corCol, 0.35);
      }
    }

    // 4. Partículas e traçantes + focos de controle do fogo
    for (var ff = 0; ff < focosTaticos.length; ff++) {
      var foc = focosTaticos[ff];
      if (Math.hypot(foc.x - ultPx, foc.z - ultPz) > 180) continue;
      var pul = 0.85 + Math.sin(tNow * 2.8 + ff) * 0.22;
      var escF = foc.raio * 0.42 * pul;
      drawPrim(capsula, matSolido, [foc.x, foc.y + escF * 0.55, foc.z], mat4TRS(0, 0, 0, 0, ff + tNow * 0.7, 0, escF * 0.85, escF * 1.45, escF * 0.85), [1.0, 0.42, 0.08], 1.15);
      drawPrim(esfera, matSolido, [foc.x, foc.y + escF * 0.45, foc.z], mat4TRS(0, 0, 0, 0, 0, 0, escF * 0.55, escF * 0.9, escF * 0.55), [1.0, 0.86, 0.25], 1.35);
    }
    for (var p = 0; p < particulas.length; p++) {
      var prt = particulas[p];
      drawPrim(esfera, matSolido, [prt.x, prt.y, prt.z], mat4TRS(0, 0, 0, 0, 0, 0, prt.tam, prt.tam, prt.tam), prt.cor, prt.emissivo);
    }

    gl2.bindVertexArray(null);
    gl2.activeTexture(gl2.TEXTURE0);
    R.conta(64, inimigos.length + destrutiveis.length + particulas.length);
  }

  function empurra(x, z, folga) {
    for (var i = 0; i < destrutiveis.length; i++) {
      var d = destrutiveis[i];
      if (d.destruido) continue;
      var dx = x - d.x, dz = z - d.z, r = d.r + folga, d2 = dx * dx + dz * dz;
      if (d2 < r * r && d2 > 1e-6) {
        var dist = Math.sqrt(d2);
        x = d.x + (dx / dist) * r;
        z = d.z + (dz / dist) * r;
      }
    }
    return [x, z];
  }

  function coletavelProximo(x, z, raio) {
    for (var i = 0; i < coletaveis.length; i++) {
      var c = coletaveis[i];
      if (!c.pego && Math.hypot(c.x - x, c.z - z) <= (raio || 2.8)) return c;
    }
    return null;
  }

  function contaAtivos() {
    var iniAtivos = 0, antAtivas = 0;
    for (var i = 0; i < inimigos.length; i++) if (inimigos[i].estado !== 'derrotado') iniAtivos++;
    for (var j = 0; j < destrutiveis.length; j++) if (!destrutiveis[j].destruido && destrutiveis[j].tipo === 'antena') antAtivas++;
    return { inimigosAtivos: iniAtivos, inimigosTotal: inimigos.length, antenasAtivas: antAtivas };
  }

  function lancaTecnicaFogo(origem, dir, modo, callbacks) {
    var dx = (dir && dir[0]) || 0;
    var dz = (dir && dir[2]) || -1;
    var ln = Math.hypot(dx, dz) || 1;
    dx /= ln; dz /= ln;

    if (modo === 'conter') {
      var apagados = 0;
      for (var i = focosTaticos.length - 1; i >= 0; i--) {
        var f = focosTaticos[i];
        var d = Math.hypot(f.x - origem[0], f.z - origem[2]);
        if (d < 24) {
          criaParticulas(f.x, f.y + 0.6, f.z, [0.55, 0.88, 1.0], 10, 4.2, 0.7);
          focosTaticos.splice(i, 1);
          apagados++;
        }
      }
      [6, 11, 16, 20].forEach(function (distP) {
        var px = origem[0] + dx * distP, pz = origem[2] + dz * distP;
        criaParticulas(px, chao(px, pz) + 0.9, pz, [0.35, 0.82, 1.0], 8, 5.5, 0.65);
      });
      return { ok: true, modo: 'conter', apagados: apagados };
    }

    var criados = 0;
    [6, 11, 16].forEach(function (distP) {
      if (focosTaticos.length >= 18) focosTaticos.shift();
      var fx = origem[0] + dx * distP;
      var fz = origem[2] + dz * distP;
      var fy = chao(fx, fz);
      focosTaticos.push({ x: fx, y: fy, z: fz, vida: 14, vidaMax: 14, raio: 4.2 });
      criaParticulas(fx, fy + 0.5, fz, [1.0, 0.58, 0.12], 10, 4.8, 0.75);
      criados++;
    });
    return { ok: true, modo: 'chamas', criados: criados };
  }

  return {
    inimigos: inimigos,
    destrutiveis: destrutiveis,
    coletaveis: coletaveis,
    focosTaticos: focosTaticos,
    povoarSetor: povoarSetor,
    processaTiroJogador: processaTiroJogador,
    lancaTecnicaFogo: lancaTecnicaFogo,
    atualiza: atualiza,
    desenha: desenha,
    empurra: empurra,
    coletavelProximo: coletavelProximo,
    contaAtivos: contaAtivos
  };
}
