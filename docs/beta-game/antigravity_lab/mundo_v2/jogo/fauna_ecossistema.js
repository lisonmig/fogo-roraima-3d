/* jogo/fauna_ecossistema.js — Ecossistema Vivo de Roraima (10 grupos de fauna 3D orgânica
   com Atlas de Skins PBR: rosetas de onça-pintada, pelagem de capivara, faixa do tamanduá,
   escamas de jacaré-açu, ocelos de sucuri, plumagem de arara/tucano, borboletas/vaga-lumes e peixes).
   Cada espécie possui ciclo próprio de atividade (diurno, crepuscular, noturno),
   comportamento autônomo e integração com a câmera fotográfica Arara-Pro. */

import { criaPrograma } from '../gl/nucleo.js';
import {
  PBR_WORLD_VS, PBR_WORLD_FS, UN_DIF, UN_NOR, UN_ARM,
  geraAtlasFaunaPBR, criaEsferaUV, criaCapsulaUV
} from './skins_pbr.js';

export var ESPECIES_ECO = [
  { id: 'onca', nome: 'Onça-pintada', sci: 'Panthera onca', ciclo: 'noturno_crep', bioma: 'mata', vel: 4.6, cor: [1.0, 0.95, 0.88], tam: 1.0, desc: 'Maior felino das Américas; ativa no crepúsculo e à noite na mata densa.' },
  { id: 'capivara', nome: 'Capivara', sci: 'Hydrochoerus hydrochaeris', ciclo: 'diurno', bioma: 'agua', vel: 2.2, cor: [1.0, 0.95, 0.90], tam: 0.78, desc: 'Maior roedor do mundo; vive em bandos próximos a igarapés e veredas.' },
  { id: 'tamandua', nome: 'Tamanduá-bandeira', sci: 'Myrmecophaga tridactyla', ciclo: 'diurno', bioma: 'lavrado', vel: 2.0, cor: [1.0, 1.0, 1.0], tam: 0.92, desc: 'Habitante emblemático do lavrado roraimense; busca cupinzeiros durante o dia.' },
  { id: 'veado', nome: 'Veado-campeiro', sci: 'Ozotoceros bezoarticus', ciclo: 'diurno', bioma: 'lavrado', vel: 5.2, cor: [1.0, 0.95, 0.90], tam: 0.86, desc: 'Ágil cervídeo das savanas abertas; foge rapidamente ao perceber movimento.' },
  { id: 'macaco', nome: 'Macaco-prego', sci: 'Sapajus apella', ciclo: 'diurno', bioma: 'mata', vel: 3.1, cor: [1.0, 0.95, 0.90], tam: 0.54, desc: 'Primata curioso que forrageia no sub-bosque e nas árvores da floresta.' },
  { id: 'arara_tucano', nome: 'Arara-vermelha & Tucano', sci: 'Ara chloropterus / Ramphastos', ciclo: 'diurno', bioma: 'mata', vel: 7.5, cor: [1.0, 1.0, 1.0], tam: 0.62, desc: 'Aves coloridas do dossel e das copas de buriti durante o dia.' },
  { id: 'jacare', nome: 'Jacaré-açu', sci: 'Melanosuchus niger', ciclo: 'noturno_crep', bioma: 'agua', vel: 1.9, cor: [0.95, 1.0, 0.92], tam: 1.25, desc: 'Predador semi-aquático das margens e lagos, mais ativo ao cair da tarde.' },
  { id: 'cobra', nome: 'Sucuri / Cobra Amazônica', sci: 'Eunectes murinus', ciclo: 'crep_dia', bioma: 'agua', vel: 1.7, cor: [1.0, 1.0, 0.95], tam: 0.85, desc: 'Serpente de movimento sinuoso entre samambaias e igarapés.' },
  { id: 'insetos', nome: 'Borboletas Morpho & Vaga-lumes', sci: 'Morpho menelaus / Lampyridae', ciclo: 'continuo', bioma: 'mata', vel: 2.4, cor: [1.0, 1.0, 1.0], tam: 0.25, desc: 'Borboletas azuis iridescentes de dia e vaga-lumes bioluminescentes à noite.' },
  { id: 'peixe_anfibio', nome: 'Tucunaré & Sapo-boi', sci: 'Cichla / Rhinella', ciclo: 'continuo', bioma: 'agua', vel: 2.1, cor: [1.0, 1.0, 0.92], tam: 0.38, desc: 'Cardumes nos igarapés cristalinos e anfíbios cantando nas margens.' }
];

function semeado(seed) {
  var s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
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

export function ativoNoCiclo(ciclo, hora) {
  var noite = hora < 5.5 || hora >= 18.5;
  var crep = (hora >= 5 && hora <= 7.5) || (hora >= 17 && hora <= 19.5);
  if (ciclo === 'continuo') return true;
  if (ciclo === 'diurno') return !noite;
  if (ciclo === 'noturno_crep') return noite || crep;
  if (ciclo === 'crep_dia') return !noite || crep;
  return true;
}

export function criaFaunaEcossistema(gl, ctx) {
  ctx = ctx || {};
  var campo = ctx.campo;
  var prog = gl ? criaPrograma(gl, 'fauna_eco_pbr', { vs: PBR_WORLD_VS, fs: PBR_WORLD_FS }) : null;
  var esfera = gl ? criaEsferaUV(gl, 14, 10) : null;
  var capsula = gl ? criaCapsulaUV(gl, 12) : null;
  var atlas = null;

  if (gl && prog) {
    gl.useProgram(prog.p);
    if (prog.u.uDif) gl.uniform1i(prog.u.uDif, UN_DIF);
    if (prog.u.uNor) gl.uniform1i(prog.u.uNor, UN_NOR);
    if (prog.u.uArm) gl.uniform1i(prog.u.uArm, UN_ARM);
    atlas = geraAtlasFaunaPBR(gl);
  }

  var animais = [];
  var catalogoFotos = Object.create(null);
  var ultPx = 0, ultPz = 0, ultHora = 12;
  var rnd = semeado(197704);

  function chao(x, z) {
    return campo ? (campo.chao ? campo.chao(x, z) : campo.altura(x, z)) : 0;
  }

  function povoar() {
    animais.length = 0;
    var quantidades = {
      onca: 4, capivara: 10, tamandua: 6, veado: 9, macaco: 8,
      arara_tucano: 10, jacare: 6, cobra: 6, insetos: 24, peixe_anfibio: 16
    };

    var seq = 1;
    ESPECIES_ECO.forEach(function (esp) {
      var qtd = quantidades[esp.id] || 4;
      for (var i = 0; i < qtd; i++) {
        var bestX = (rnd() - 0.5) * 950, bestZ = (rnd() - 0.5) * 950;
        for (var t = 0; t < 12; t++) {
          var tx = (rnd() - 0.5) * 980, tz = (rnd() - 0.5) * 980;
          var cl = campo && campo.classe ? campo.classe(tx, tz) : 1;
          var aq = campo && campo.agua ? campo.agua(tx, tz) : 0;
          if (esp.bioma === 'agua' && (aq > 0.15 || cl === 2 || cl === 3)) { bestX = tx; bestZ = tz; break; }
          if (esp.bioma === 'mata' && cl === 0) { bestX = tx; bestZ = tz; break; }
          if (esp.bioma === 'lavrado' && cl === 1) { bestX = tx; bestZ = tz; break; }
        }
        var altBase = chao(bestX, bestZ);
        animais.push({
          id: seq++, esp: esp,
          x: bestX, z: bestZ,
          y: esp.id === 'arara_tucano' ? altBase + 10 + rnd() * 10 : altBase,
          homeX: bestX, homeZ: bestZ,
          yaw: rnd() * Math.PI * 2,
          fase: rnd() * 10,
          comportamento: 'passear',
          timer: 2 + rnd() * 6,
          tranquilizado: false
        });
      }
    });
  }

  function atualiza(dt, jogadorPose, horaDia) {
    var px = jogadorPose ? jogadorPose.x : 0;
    var pz = jogadorPose ? jogadorPose.z : 0;
    ultPx = px; ultPz = pz; ultHora = horaDia;

    for (var i = 0; i < animais.length; i++) {
      var a = animais[i];
      if (a.tranquilizado) continue;
      var ativo = ativoNoCiclo(a.esp.ciclo, horaDia);
      a.ativo = ativo;
      if (!ativo) continue;

      var dx = a.x - px, dz = a.z - pz;
      var distJog = Math.hypot(dx, dz);

      a.timer -= dt;
      if (distJog < 20 && a.esp.id !== 'onca' && a.esp.id !== 'jacare' && a.esp.id !== 'insetos') {
        a.comportamento = 'fugir';
        a.yaw = Math.atan2(dx, dz);
        a.timer = 3.5;
      } else if (a.esp.id === 'onca' && distJog < 26 && distJog > 4) {
        a.comportamento = 'cacar';
        a.yaw = Math.atan2(-dx, -dz);
      } else if (a.timer <= 0) {
        a.timer = 3 + rnd() * 7;
        a.comportamento = rnd() < 0.25 ? 'descansar' : 'passear';
        a.yaw += (rnd() - 0.5) * 2.4;
      }

      if (a.comportamento !== 'descansar') {
        var multVel = a.comportamento === 'fugir' ? 1.85 : a.comportamento === 'cacar' ? 1.25 : 0.65;
        var v = a.esp.vel * multVel;
        a.x += Math.sin(a.yaw) * v * dt;
        a.z += Math.cos(a.yaw) * v * dt;
        a.fase += dt * v * 2.8;

        if (Math.hypot(a.x - a.homeX, a.z - a.homeZ) > 95) {
          a.yaw = Math.atan2(a.homeX - a.x, a.homeZ - a.z);
        }
      }

      var ch = chao(a.x, a.z);
      if (a.esp.id === 'arara_tucano') a.y = ch + 9 + Math.sin(a.fase * 0.45) * 3.5;
      else if (a.esp.id === 'insetos') a.y = ch + 1.2 + Math.sin(a.fase * 0.9) * 0.6;
      else if (a.esp.id === 'macaco') a.y = ch + 0.55 + Math.abs(Math.sin(a.fase * 0.5)) * 1.1;
      else if (a.esp.id === 'peixe_anfibio') a.y = ch + 0.18 + Math.max(0, Math.sin(a.fase * 0.6)) * 0.35;
      else a.y = ch;
    }
  }

  function drawPart(malha, posW, matM, cel, tint, em) {
    gl.uniform3f(prog.u.uPosW, posW[0], posW[1], posW[2]);
    gl.uniformMatrix4fv(prog.u.uModel, false, matM);
    gl.uniform4f(prog.u.uTint, tint[0], tint[1], tint[2], em || 0);
    gl.uniform4f(prog.u.uAtlasUv, cel[0], cel[1], cel[2], cel[3]);
    gl.bindVertexArray(malha.vao);
    gl.drawElements(gl.TRIANGLES, malha.nDraw, malha.tipoIdx, 0);
  }

  function desenha(R, gl2) {
    if (!gl2 || !prog || !atlas) return;
    R.usa(prog);
    gl2.enable(gl2.DEPTH_TEST);
    gl2.enable(gl2.CULL_FACE);
    gl2.activeTexture(gl2.TEXTURE0 + UN_DIF); gl2.bindTexture(gl2.TEXTURE_2D, atlas.dif);
    gl2.activeTexture(gl2.TEXTURE0 + UN_NOR); gl2.bindTexture(gl2.TEXTURE_2D, atlas.nor);
    gl2.activeTexture(gl2.TEXTURE0 + UN_ARM); gl2.bindTexture(gl2.TEXTURE_2D, atlas.arm);

    var noite = ultHora < 5.5 || ultHora >= 18.5;
    var desenhados = 0;

    for (var j = 0; j < animais.length; j++) {
      var an = animais[j];
      if (!an.ativo || Math.hypot(an.x - ultPx, an.z - ultPz) > 220) continue;
      desenhados++;
      var cel = atlas.mapaCel[an.esp.id] || [0, 0, 0.25, 0.33];
      var s = an.esp.tam;
      var sy = Math.sin(an.yaw), cy = Math.cos(an.yaw);

      if (an.esp.id === 'cobra') {
        for (var seg = 0; seg < 7; seg++) {
          var off = seg * 0.34;
          var ond = Math.sin(an.fase - seg * 0.9) * 0.26;
          var rx = 0.22 * (1 - seg * 0.08);
          drawPart(esfera, [an.x - sy * off + cy * ond, an.y + 0.12, an.z - cy * off - sy * ond], mat4TRS(0, 0, 0, 0, an.yaw, 0, rx, rx * 0.85, rx * 1.4), cel, an.esp.cor, 0);
        }
      } else if (an.esp.id === 'insetos') {
        var corIns = noite ? [0.75, 1.0, 0.35] : [1, 1, 1];
        var emIns = noite ? (0.7 + 0.6 * Math.sin(an.fase * 2)) : 0.12;
        var asa = 0.14 + Math.abs(Math.sin(an.fase * 3.5)) * 0.16;
        drawPart(esfera, [an.x, an.y, an.z], mat4TRS(0, 0, 0, 0, an.yaw, 0, asa, 0.04, 0.14), cel, corIns, Math.max(0, emIns));
      } else if (an.esp.id === 'arara_tucano') {
        var bat = Math.sin(an.fase * 2.2) * 0.45;
        drawPart(capsula, [an.x, an.y, an.z], mat4TRS(0, 0, 0, Math.PI * 0.45, an.yaw, 0, 0.24 * s, 0.62 * s, 0.24 * s), cel, an.esp.cor, 0.05);
        drawPart(esfera, [an.x + cy * 0.42 * s, an.y + bat * 0.28, an.z - sy * 0.42 * s], mat4TRS(0, 0, 0, 0, an.yaw, bat, 0.65 * s, 0.06 * s, 0.28 * s), cel, an.esp.cor, 0.05);
        drawPart(esfera, [an.x - cy * 0.42 * s, an.y + bat * 0.28, an.z + sy * 0.42 * s], mat4TRS(0, 0, 0, 0, an.yaw, -bat, 0.65 * s, 0.06 * s, 0.28 * s), cel, an.esp.cor, 0.05);
      } else if (an.esp.id === 'jacare') {
        // Corpo alongado achatado + focinho + cauda ondulante
        drawPart(capsula, [an.x, an.y + 0.22 * s, an.z], mat4TRS(0, 0, 0, Math.PI * 0.5, an.yaw, 0, 0.48 * s, 1.25 * s, 0.28 * s), cel, an.esp.cor, 0);
        drawPart(capsula, [an.x + sy * 0.72 * s, an.y + 0.24 * s, an.z + cy * 0.72 * s], mat4TRS(0, 0, 0, Math.PI * 0.5, an.yaw, 0, 0.26 * s, 0.55 * s, 0.18 * s), cel, an.esp.cor, 0);
        var ondC = Math.sin(an.fase) * 0.25;
        drawPart(capsula, [an.x - sy * 0.9 * s + cy * ondC, an.y + 0.18 * s, an.z - cy * 0.9 * s - sy * ondC], mat4TRS(0, 0, 0, Math.PI * 0.5, an.yaw + ondC, 0, 0.22 * s, 0.95 * s, 0.20 * s), cel, an.esp.cor, 0);
      } else {
        // Mamíferos / anfíbios orgânicos: tronco elipsoide + cabeça + pescoço/focinho + 4 patas
        var passo = Math.sin(an.fase) * 0.16;
        drawPart(capsula, [an.x, an.y + 0.48 * s, an.z], mat4TRS(0, 0, 0, Math.PI * 0.5, an.yaw, 0, 0.46 * s, 0.92 * s, 0.44 * s), cel, an.esp.cor, 0);
        var cabY = an.esp.id === 'veado' ? 0.85 * s : 0.64 * s;
        var focTam = an.esp.id === 'tamandua' ? 0.52 * s : 0.34 * s;
        drawPart(esfera, [an.x + sy * 0.50 * s, an.y + cabY, an.z + cy * 0.50 * s], mat4TRS(0, 0, 0, 0, an.yaw, 0, 0.30 * s, 0.28 * s, focTam), cel, an.esp.cor, 0);
        // Cauda
        var caudaL = (an.esp.id === 'onca' || an.esp.id === 'tamandua') ? 0.75 * s : 0.25 * s;
        drawPart(capsula, [an.x - sy * 0.58 * s, an.y + 0.44 * s, an.z - cy * 0.58 * s], mat4TRS(0, 0, 0, 1.1, an.yaw, 0, 0.14 * s, caudaL, 0.14 * s), cel, an.esp.cor, 0);
        // Patas
        drawPart(capsula, [an.x + sy * (0.25 + passo) * s + cy * 0.18 * s, an.y + 0.24 * s, an.z + cy * (0.25 + passo) * s - sy * 0.18 * s], mat4TRS(0, 0, 0, 0, an.yaw, 0, 0.14 * s, 0.44 * s, 0.14 * s), cel, an.esp.cor, 0);
        drawPart(capsula, [an.x + sy * (0.25 - passo) * s - cy * 0.18 * s, an.y + 0.24 * s, an.z + cy * (0.25 - passo) * s + sy * 0.18 * s], mat4TRS(0, 0, 0, 0, an.yaw, 0, 0.14 * s, 0.44 * s, 0.14 * s), cel, an.esp.cor, 0);
        drawPart(capsula, [an.x - sy * (0.25 - passo) * s + cy * 0.18 * s, an.y + 0.24 * s, an.z - cy * (0.25 - passo) * s - sy * 0.18 * s], mat4TRS(0, 0, 0, 0, an.yaw, 0, 0.14 * s, 0.44 * s, 0.14 * s), cel, an.esp.cor, 0);
        drawPart(capsula, [an.x - sy * (0.25 + passo) * s - cy * 0.18 * s, an.y + 0.24 * s, an.z - cy * (0.25 + passo) * s + sy * 0.18 * s], mat4TRS(0, 0, 0, 0, an.yaw, 0, 0.14 * s, 0.44 * s, 0.14 * s), cel, an.esp.cor, 0);
      }
    }

    gl2.bindVertexArray(null);
    gl2.disable(gl2.CULL_FACE);
    gl2.activeTexture(gl2.TEXTURE0);
    if (desenhados > 0) R.conta(120, desenhados);
  }

  function fotografar(origem, dir, canvasGl) {
    var melhor = null, melhorAng = 0.24, melhorDist = 180;
    for (var i = 0; i < animais.length; i++) {
      var a = animais[i];
      if (!a.ativo) continue;
      var vx = a.x - origem[0], vy = (a.y + 0.5) - origem[1], vz = a.z - origem[2];
      var dist = Math.hypot(vx, vy, vz);
      if (dist > 180 || dist < 1.5) continue;
      var dot = (vx * dir[0] + vy * dir[1] + vz * dir[2]) / dist;
      var ang = Math.acos(Math.min(1, Math.max(-1, dot)));
      if (ang < melhorAng && dist < melhorDist) { melhorAng = ang; melhorDist = dist; melhor = a; }
    }
    if (!melhor) return { sucesso: false };

    var nota = melhorAng < 0.06 && melhorDist < 45 ? 'Ouro' : melhorAng < 0.14 ? 'Prata' : 'Bronze';
    var thumb = '';
    try {
      if (canvasGl) {
        var cThumb = document.createElement('canvas');
        cThumb.width = 220; cThumb.height = 124;
        cThumb.getContext('2d').drawImage(canvasGl, 0, 0, 220, 124);
        thumb = cThumb.toDataURL('image/jpeg', 0.72);
      }
    } catch (e) {}

    var reg = catalogoFotos[melhor.esp.id] || { fotos: 0, melhorNota: nota, thumb: '' };
    reg.fotos++;
    if (nota === 'Ouro' || (nota === 'Prata' && reg.melhorNota === 'Bronze')) reg.melhorNota = nota;
    if (thumb) reg.thumb = thumb;
    catalogoFotos[melhor.esp.id] = reg;

    return { sucesso: true, animal: melhor, especie: melhor.esp, nota: nota, dist: Math.round(melhorDist), totalDescobertas: Object.keys(catalogoFotos).length };
  }

  function aplicaBioScanner(origem, dir) {
    for (var i = 0; i < animais.length; i++) {
      var a = animais[i];
      if (!a.ativo) continue;
      var vx = a.x - origem[0], vy = (a.y + 0.5) - origem[1], vz = a.z - origem[2];
      var dist = Math.hypot(vx, vy, vz);
      if (dist > 95) continue;
      var dot = (vx * dir[0] + vy * dir[1] + vz * dir[2]) / Math.max(0.1, dist);
      if (dot > 0.96) { a.tranquilizado = true; return { marcado: true, especie: a.esp }; }
    }
    return { marcado: false };
  }

  return {
    animais: animais,
    especies: ESPECIES_ECO,
    catalogoFotos: catalogoFotos,
    povoar: povoar,
    atualiza: atualiza,
    desenha: desenha,
    fotografar: fotografar,
    aplicaBioScanner: aplicaBioScanner,
    serializa: function () { return catalogoFotos; },
    restaura: function (d) {
      if (!d) return;
      for (var k in catalogoFotos) delete catalogoFotos[k];
      for (var k2 in d) catalogoFotos[k2] = d[k2];
    }
  };
}
