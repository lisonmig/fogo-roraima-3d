/* jogo/jogador_fps.js — Física e controle em primeira pessoa do Guardião de Roraima.
   Inclui: caminhada, corrida, agachar, salto, escalada/mantle, natação e mergulho,
   lama deformável/escorregadia, fadiga, hidratação, roupa molhada e suja de barro,
   colisões sólidas contra troncos/árvores/objetos, reação de contato com vegetação
   e modo de Câmera Aérea Livre / Modo Foto. */

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

export var RAIO_SETOR_2KM2 = 707; // círculo/quadrado equivalente a ~2 km² (1414m x 1414m) dentro da área de 4 km

/**
 * Cria o controlador de personagem FPS e física.
 * @param {object} ctx { campo, perto, touceiras, arvores, raioSetor }
 */
export function criaJogadorFPS(ctx) {
  ctx = ctx || {};
  var campo = ctx.campo;
  var raioSetor = ctx.raioSetor || RAIO_SETOR_2KM2;

  var st = {
    x: 0,
    y: 12,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.05,
    noChao: true,
    agachado: false,
    correndo: false,
    nadando: false,
    mergulhando: false,
    escalando: 0,
    naLama: false,
    naVegetacao: false,
    vida: 100,
    vidaMax: 100,
    estamina: 100,
    estaminaMax: 100,
    hidratacao: 100,
    energia: 100,
    oxigenio: 100,
    molhado: 0,   // 0..1
    lama: 0,      // 0..1
    fadiga: 0,    // 0..1
    respiracaoFase: 0,
    passoFase: 0,
    lanterna: false,
    mirando: false,
    zoomExtra: 1.0,
    zoomAtual: 1.0,
    cameraAerea: false,
    modoFoto: false,
    foraDoSetor: false,
    sensibilidade: 1.0,
    danoRecente: 0
  };

  // Pose alternativa para câmera aérea livre / modo foto
  var camLivre = { x: 0, y: 80, z: 0, yaw: 0, pitch: -0.4 };

  var teclas = Object.create(null);
  var arrastando = false;
  var ultMouse = { x: 0, y: 0 };
  var touchInput = { moveX: 0, moveY: 0, correr: false, pular: false, agachar: false };

  function defineMovimentoTouch(mx, my, correr) {
    touchInput.moveX = clamp(mx || 0, -1, 1);
    touchInput.moveY = clamp(my || 0, -1, 1);
    touchInput.correr = !!correr;
  }

  function defineAcaoTouch(acao, ativo) {
    if (acao === 'pular') touchInput.pular = !!ativo;
    else if (acao === 'agachar') touchInput.agachar = !!ativo;
    else if (acao === 'mirar') st.mirando = !!ativo;
  }

  function giraCameraDelta(dx, dy) {
    var fatorZoom = st.mirando ? Math.max(1, st.zoomAtual || 1) : 1.0;
    var sens = (0.0038 * st.sensibilidade) / fatorZoom;
    var alvo = (st.cameraAerea || st.modoFoto) ? camLivre : st;
    alvo.yaw -= (dx || 0) * sens;
    alvo.pitch = clamp(alvo.pitch - (dy || 0) * sens, -1.45, 1.38);
  }

  function ajustaZoom(delta) {
    st.zoomExtra = clamp((st.zoomExtra || 1.0) + (delta || 0), 0.5, 2.5);
    return st.zoomExtra;
  }

  function chaoEm(x, z) {
    if (!campo) return 0;
    return campo.chao ? campo.chao(x, z) : campo.altura(x, z);
  }

  function nivelAguaEm(x, z, alagamento) {
    var aq = campo && campo.agua ? campo.agua(x, z) : 0;
    var um = campo && campo.umidade ? campo.umidade(x, z) : 0;
    var h = chaoEm(x, z);
    // Igarapé/rio real ou baixada alagada pela chuva progressiva
    if (aq > 0.28) return h + 0.55 + (alagamento || 0) * 0.75;
    if (um > 0.68 && (alagamento || 0) > 0.45) return h + ((alagamento - 0.45) * 1.15);
    return h - 2.0;
  }

  function posicionaNoChao(x, z) {
    st.x = x;
    st.z = z;
    st.y = chaoEm(x, z) + 1.68;
    st.vy = 0;
    st.noChao = true;
  }

  function alternaCameraAerea(forcar) {
    st.cameraAerea = forcar !== undefined ? !!forcar : !st.cameraAerea;
    if (st.cameraAerea) {
      camLivre.x = st.x;
      camLivre.y = Math.max(st.y + 18, chaoEm(st.x, st.z) + 28);
      camLivre.z = st.z;
      camLivre.yaw = st.yaw;
      camLivre.pitch = -0.35;
    }
    return st.cameraAerea;
  }

  function alternaModoFoto(forcar) {
    st.modoFoto = forcar !== undefined ? !!forcar : !st.modoFoto;
    if (st.modoFoto) {
      camLivre.x = st.x;
      camLivre.y = st.y + 0.6;
      camLivre.z = st.z;
      camLivre.yaw = st.yaw;
      camLivre.pitch = st.pitch;
    }
    return st.modoFoto;
  }

  function ligaEventos(canvas, callbacks) {
    callbacks = callbacks || {};
    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      teclas[k] = true;
      if (callbacks.aoTecla) callbacks.aoTecla(k, e);
    });
    window.addEventListener('keyup', function (e) {
      teclas[e.key.toLowerCase()] = false;
    });
    window.addEventListener('blur', function () {
      for (var k in teclas) teclas[k] = false;
      arrastando = false;
      st.mirando = false;
    });

    var ultTouchMs = 0;
    window.addEventListener('touchstart', function () {
      ultTouchMs = performance.now();
    }, { passive: true });

    if (!canvas) return;
    canvas.addEventListener('wheel', function (e) {
      if (!st.mirando) return;
      e.preventDefault();
      var passo = e.deltaY < 0 ? 0.18 : -0.18;
      st.zoomExtra = clamp(st.zoomExtra + passo, 0.5, 2.5);
    }, { passive: false });
    canvas.addEventListener('mousedown', function (e) {
      if (performance.now() - ultTouchMs < 700) return;
      if (e.button === 0) {
        arrastando = true;
        ultMouse.x = e.clientX;
        ultMouse.y = e.clientY;
        if (callbacks.aoCliqueEsquerdo) callbacks.aoCliqueEsquerdo(e);
      } else if (e.button === 2) {
        st.mirando = true;
      }
    });
    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) arrastando = false;
      if (e.button === 2) st.mirando = false;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    window.addEventListener('mousemove', function (e) {
      if (performance.now() - ultTouchMs < 700) return;
      var locked = document.pointerLockElement === canvas;
      if (!locked && !arrastando) return;
      var dx = locked ? (e.movementX || 0) : (e.clientX - ultMouse.x);
      var dy = locked ? (e.movementY || 0) : (e.clientY - ultMouse.y);
      ultMouse.x = e.clientX;
      ultMouse.y = e.clientY;
      var fatorZoom = st.mirando ? Math.max(1, st.zoomAtual || 1) : 1.0;
      var sens = (0.0023 * st.sensibilidade) / fatorZoom;
      var alvo = (st.cameraAerea || st.modoFoto) ? camLivre : st;
      alvo.yaw -= dx * sens;
      alvo.pitch = clamp(alvo.pitch - dy * sens, -1.45, 1.38);
    });
  }

  /**
   * Atualiza física FPS, colisões, natação, fadiga e sobrevivência.
   * @param {number} dt
   * @param {object} env { chuva, alagamento, colisaoExtras, dificuldade, pausado }
   */
  function atualiza(dt, env) {
    env = env || {};
    if (env.pausado) return poseAtual();
    dt = Math.min(0.05, Math.max(0.001, dt));
    st.danoRecente = Math.max(0, st.danoRecente - dt);

    // Câmera aérea livre ou Modo Foto
    if (st.cameraAerea || st.modoFoto) {
      var velCam = ((teclas['shift'] || touchInput.correr) ? 55 : 18) * (st.modoFoto ? 0.45 : 1.0);
      var syc = Math.sin(camLivre.yaw), cyc = Math.cos(camLivre.yaw);
      var spc = Math.sin(camLivre.pitch), cpc = Math.cos(camLivre.pitch);
      var av = clamp((teclas['w'] || teclas['arrowup'] ? 1 : 0) - (teclas['s'] || teclas['arrowdown'] ? 1 : 0) + touchInput.moveY, -1, 1);
      var ld = clamp((teclas['d'] || teclas['arrowright'] ? 1 : 0) - (teclas['a'] || teclas['arrowleft'] ? 1 : 0) + touchInput.moveX, -1, 1);
      var vb = (teclas[' '] || teclas['e'] || touchInput.pular ? 1 : 0) - (teclas['c'] || teclas['q'] || touchInput.agachar ? 1 : 0);
      camLivre.x += (-syc * cpc * av + cyc * ld) * velCam * dt;
      camLivre.z += (-cyc * cpc * av - syc * ld) * velCam * dt;
      camLivre.y += (spc * av + vb) * velCam * dt;
      var chL = chaoEm(camLivre.x, camLivre.z);
      if (camLivre.y < chL + 1.2) camLivre.y = chL + 1.2;
      if (camLivre.y > chL + 1200) camLivre.y = chL + 1200;
      return poseAtual();
    }

    // 1. Entrada de movimento
    var frente = clamp((teclas['w'] || teclas['arrowup'] ? 1 : 0) - (teclas['s'] || teclas['arrowdown'] ? 1 : 0) + touchInput.moveY, -1, 1);
    var lado = clamp((teclas['d'] || teclas['arrowright'] ? 1 : 0) - (teclas['a'] || teclas['arrowleft'] ? 1 : 0) + touchInput.moveX, -1, 1);
    var mag = Math.hypot(frente, lado);
    if (mag > 1) { frente /= mag; lado /= mag; }

    st.agachado = !!(teclas['c'] || teclas['control'] || touchInput.agachar);
    var querCorrer = !!(teclas['shift'] || touchInput.correr) && mag > 0.1 && !st.agachado && st.estamina > 3;
    var querPular = !!(teclas[' '] || touchInput.pular);
    st.correndo = querCorrer;

    // 2. Ambiente local (bioma, água, lama, vegetação)
    var chao = chaoEm(st.x, st.z);
    var classe = campo && campo.classe ? campo.classe(st.x, st.z) : 1;
    var umid = campo && campo.umidade ? campo.umidade(st.x, st.z) : 0;
    var nivAgua = nivelAguaEm(st.x, st.z, env.alagamento || 0);
    var profAgua = nivAgua - chao;

    st.nadando = profAgua > 0.85 && (st.y - 1.2) <= nivAgua;
    st.mergulhando = st.nadando && (st.y < nivAgua - 0.15);
    st.naLama = !st.nadando && ((umid > 0.55 && (env.umidadeSolo || 0) > 0.35) || (profAgua > 0.08 && profAgua <= 0.85));
    st.naVegetacao = !st.nadando && (classe === 0 || classe === 2) && mag > 0.1;

    // Roupa molha na chuva ou água e seca devagar no sol; lama suja ao caminhar em solo argiloso molhado
    var chuva = env.chuva || 0;
    if (st.nadando) {
      st.molhado = clamp(st.molhado + dt * 0.9, 0, 1);
      st.lama = Math.max(0, st.lama - dt * 0.45); // água lava parte da lama
    } else {
      if (chuva > 0.4) st.molhado = clamp(st.molhado + dt * 0.04 * (chuva / 6), 0, 1);
      else st.molhado = clamp(st.molhado - dt * 0.015, 0, 1);
      if (st.naLama && mag > 0.1) st.lama = clamp(st.lama + dt * 0.12, 0, 1);
      else st.lama = clamp(st.lama - dt * 0.005, 0, 1);
    }

    // 3. Velocidade alvo e física
    var alturaOlho = st.nadando ? 0.35 : (st.agachado ? 1.02 : 1.68);
    var velBase = st.nadando ? 3.2 : (st.agachado ? 2.6 : (st.correndo ? 7.4 : 4.5));
    if (st.naLama) velBase *= 0.72;
    if (st.mirando) velBase *= 0.65;
    if (st.estamina < 8) velBase *= 0.88;

    var sy = Math.sin(st.yaw), cy = Math.cos(st.yaw);
    var dirX = -sy * frente + cy * lado;
    var dirZ = -cy * frente - sy * lado;

    var acel = st.noChao || st.nadando ? 14 : 4.5;
    st.vx += (dirX * velBase - st.vx) * Math.min(1, dt * acel);
    st.vz += (dirZ * velBase - st.vz) * Math.min(1, dt * acel);

    if (st.nadando) {
      var alvoFlutuar = nivAgua + 0.15;
      if (querPular) st.vy += 9.5 * dt;
      else if (st.agachado) st.vy -= 8.0 * dt;
      else st.vy += (alvoFlutuar - st.y) * 5.0 * dt;
      st.vy *= Math.exp(-dt * 4.5);
      st.noChao = false;
    } else {
      if (querPular && st.noChao && st.estamina > 3) {
        // Verifica se há obstáculo/degrau para escalar (mantle)
        var chaoFrente = chaoEm(st.x - sy * 1.1, st.z - cy * 1.1);
        if (chaoFrente - chao > 0.55 && chaoFrente - chao < 2.2) {
          st.vy = 8.4;
          st.escalando = 0.45;
        } else {
          st.vy = 6.2;
        }
        st.noChao = false;
        st.estamina = Math.max(0, st.estamina - 4);
      }
      st.vy -= 19.6 * dt;
    }

    st.escalando = Math.max(0, st.escalando - dt);

    var nx = st.x + st.vx * dt;
    var nz = st.z + st.vz * dt;
    var ny = st.y + st.vy * dt;

    // 4. Colisões com troncos do motor (perto, touceiras, arvores) e obstáculos do jogo
    if (ctx.perto && ctx.perto.empurra) {
      var p1 = ctx.perto.empurra(nx, nz, 0.38);
      nx = p1[0]; nz = p1[1];
    }
    if (ctx.touceiras && ctx.touceiras.empurra) {
      var p2 = ctx.touceiras.empurra(nx, nz, 0.35);
      nx = p2[0]; nz = p2[1];
    }
    if (ctx.arvores && ctx.arvores.empurra) {
      var p3 = ctx.arvores.empurra(nx, nz, 0.38);
      nx = p3[0]; nz = p3[1];
    }
    if (env.colisaoExtras) {
      var p4 = env.colisaoExtras(nx, nz, 0.42);
      nx = p4[0]; nz = p4[1];
    }

    // Limite do setor de 2 km² (suave para não prender, com aviso na HUD)
    var lim = 1900; // limite absoluto da grade de 4km (-2000..2000)
    nx = clamp(nx, -lim, lim);
    nz = clamp(nz, -lim, lim);
    st.foraDoSetor = Math.abs(nx) > raioSetor || Math.abs(nz) > raioSetor;

    // 5. Chão e dano de queda
    var novoChao = chaoEm(nx, nz);
    var pisoY = novoChao + alturaOlho;
    if (!st.nadando && ny <= pisoY) {
      if (!st.noChao && st.vy < -13.5) {
        var danoQueda = Math.round((-st.vy - 13.0) * 5.2);
        aplicaDano(danoQueda);
      }
      ny = pisoY;
      st.vy = 0;
      st.noChao = true;
    } else if (!st.nadando && ny > pisoY + 0.08) {
      st.noChao = false;
    }
    if (st.nadando && ny < novoChao + 0.45) {
      ny = novoChao + 0.45;
      st.vy = Math.max(0, st.vy);
    }

    st.x = nx;
    st.y = ny;
    st.z = nz;

    // 6. Sobrevivência: fadiga, hidratação, energia, oxigênio
    var taxaDif = env.dificuldade === 'sobrevivente' ? 1.45 : env.dificuldade === 'dificil' ? 1.2 : env.dificuldade === 'facil' ? 0.7 : 1.0;
    if (st.correndo || (st.nadando && mag > 0.1)) {
      st.estamina = clamp(st.estamina - dt * 5.8 * taxaDif, 0, st.estaminaMax);
    } else {
      var recup = st.agachado ? 30 : (mag < 0.1 ? 26 : 19);
      st.estamina = clamp(st.estamina + dt * recup, 0, st.estaminaMax);
    }
    st.fadiga = clamp(1 - st.estamina / st.estaminaMax, 0, 1);

    st.hidratacao = clamp(st.hidratacao - dt * (0.028 + (st.correndo ? 0.042 : 0)) * taxaDif, 0, 100);
    if (!st.correndo && st.hidratacao > 30) {
      st.energia = clamp(st.energia + dt * 2.5, 0, 100);
    } else {
      st.energia = clamp(st.energia - dt * 0.015 * taxaDif, 0, 100);
    }
    if (st.hidratacao < 5 || st.energia < 5) {
      st.vida = clamp(st.vida - dt * 1.4 * taxaDif, 0, st.vidaMax);
    }

    if (st.mergulhando) {
      st.oxigenio = clamp(st.oxigenio - dt * 10, 0, 100);
      if (st.oxigenio <= 0) st.vida = clamp(st.vida - dt * 8, 0, st.vidaMax);
    } else {
      st.oxigenio = clamp(st.oxigenio + dt * 28, 0, 100);
    }

    // Fases de respiração e passo
    var velHoriz = Math.hypot(st.vx, st.vz);
    st.respiracaoFase += dt * (1.8 + st.fadiga * 3.4);
    if (st.noChao && velHoriz > 0.3) st.passoFase += dt * velHoriz * 1.65;

    return poseAtual();
  }

  function aplicaDano(qtd) {
    if (qtd <= 0) return;
    st.vida = clamp(st.vida - qtd, 0, st.vidaMax);
    st.danoRecente = 0.45;
  }

  function cura(vida, hidratacao, energia, estamina) {
    if (vida) st.vida = clamp(st.vida + vida, 0, st.vidaMax);
    if (hidratacao) st.hidratacao = clamp(st.hidratacao + hidratacao, 0, 100);
    if (energia) st.energia = clamp(st.energia + energia, 0, 100);
    if (estamina || hidratacao || energia) {
      st.estamina = clamp(st.estamina + Math.max(estamina || 0, 35), 0, st.estaminaMax);
    }
  }

  function poseAtual() {
    if (st.cameraAerea || st.modoFoto) {
      return { x: camLivre.x, y: camLivre.y, z: camLivre.z, yaw: camLivre.yaw, pitch: camLivre.pitch };
    }
    var velH = Math.hypot(st.vx, st.vz);
    var bobY = (st.noChao && velH > 0.4) ? Math.sin(st.passoFase) * (st.correndo ? 0.055 : 0.028) : 0;
    var respY = Math.sin(st.respiracaoFase) * (0.008 + st.fadiga * 0.015);
    return {
      x: st.x,
      y: st.y + bobY + respY,
      z: st.z,
      yaw: st.yaw,
      pitch: st.pitch
    };
  }

  function direcaoOlhar() {
    var p = poseAtual();
    var sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    var sp = Math.sin(p.pitch), cp = Math.cos(p.pitch);
    return [-sy * cp, sp, -cy * cp];
  }

  function serializa() {
    return {
      x: st.x, y: st.y, z: st.z, yaw: st.yaw, pitch: st.pitch,
      vida: st.vida, estamina: st.estamina, hidratacao: st.hidratacao,
      energia: st.energia, molhado: st.molhado, lama: st.lama, lanterna: st.lanterna
    };
  }

  function restaura(d) {
    if (!d) return;
    ['x', 'y', 'z', 'yaw', 'pitch', 'vida', 'estamina', 'hidratacao', 'energia', 'molhado', 'lama'].forEach(function (k) {
      if (isFinite(d[k])) st[k] = d[k];
    });
    if (typeof d.lanterna === 'boolean') st.lanterna = d.lanterna;
  }

  return {
    estado: st,
    ligaEventos: ligaEventos,
    atualiza: atualiza,
    posicionaNoChao: posicionaNoChao,
    poseAtual: poseAtual,
    direcaoOlhar: direcaoOlhar,
    aplicaDano: aplicaDano,
    cura: cura,
    alternaCameraAerea: alternaCameraAerea,
    alternaModoFoto: alternaModoFoto,
    chaoEm: chaoEm,
    nivelAguaEm: nivelAguaEm,
    serializa: serializa,
    restaura: restaura,
    defineMovimentoTouch: defineMovimentoTouch,
    defineAcaoTouch: defineAcaoTouch,
    giraCameraDelta: giraCameraDelta,
    ajustaZoom: ajustaZoom
  };
}

/**
 * Roteador multi-toque puro que separa dedos independentes pelo identifier:
 * - Joystick (mover), Câmera livre (mirar/olhar), Gatilho (atirar + arraste opcional) e Pulo.
 */
export function criaRoteadorMultiTouch(cb) {
  cb = cb || {};
  var joyId = null, lookId = null, fireId = null, jumpId = null;
  var lookPos = { x: 0, y: 0 };
  var firePos = { x: 0, y: 0 };

  function iniciaJoy(id, x, y) {
    if (joyId !== null) return false;
    joyId = id;
    if (cb.aoMoverJoy) cb.aoMoverJoy(x, y);
    return true;
  }

  function iniciaLook(id, x, y) {
    if (id === joyId || id === fireId || id === jumpId || lookId !== null) return false;
    lookId = id;
    lookPos.x = x;
    lookPos.y = y;
    return true;
  }

  function iniciaFogo(id, x, y) {
    if (id === joyId || id === lookId || id === jumpId || fireId !== null) return false;
    fireId = id;
    firePos.x = x;
    firePos.y = y;
    if (cb.aoIniciarFogo) cb.aoIniciarFogo();
    return true;
  }

  function iniciaPulo(id) {
    if (id === joyId || id === lookId || id === fireId || jumpId !== null) return false;
    jumpId = id;
    if (cb.aoPular) cb.aoPular(true);
    return true;
  }

  function move(id, x, y) {
    if (id === joyId) {
      if (cb.aoMoverJoy) cb.aoMoverJoy(x, y);
      return true;
    }
    if (id === lookId) {
      if (cb.aoGirarCamera) cb.aoGirarCamera(x - lookPos.x, y - lookPos.y);
      lookPos.x = x;
      lookPos.y = y;
      return true;
    }
    if (id === fireId) {
      var dx = x - firePos.x;
      var dy = y - firePos.y;
      firePos.x = x;
      firePos.y = y;
      if (lookId === null && cb.aoGirarCamera && (dx !== 0 || dy !== 0)) {
        cb.aoGirarCamera(dx, dy);
      }
      return true;
    }
    return id === jumpId;
  }

  function termina(id) {
    var mudou = false;
    if (id === joyId) {
      joyId = null;
      if (cb.aoSoltarJoy) cb.aoSoltarJoy();
      mudou = true;
    }
    if (id === lookId) {
      lookId = null;
      mudou = true;
    }
    if (id === fireId) {
      fireId = null;
      if (cb.aoPararFogo) cb.aoPararFogo();
      mudou = true;
    }
    if (id === jumpId) {
      jumpId = null;
      if (cb.aoPular) cb.aoPular(false);
      mudou = true;
    }
    return mudou;
  }

  function limpaTudo() {
    if (joyId !== null) { joyId = null; if (cb.aoSoltarJoy) cb.aoSoltarJoy(); }
    lookId = null;
    if (fireId !== null) { fireId = null; if (cb.aoPararFogo) cb.aoPararFogo(); }
    if (jumpId !== null) { jumpId = null; if (cb.aoPular) cb.aoPular(false); }
  }

  function estado() {
    return { joyId: joyId, lookId: lookId, fireId: fireId, jumpId: jumpId };
  }

  return {
    iniciaJoy: iniciaJoy,
    iniciaLook: iniciaLook,
    iniciaFogo: iniciaFogo,
    iniciaPulo: iniciaPulo,
    move: move,
    termina: termina,
    limpaTudo: limpaTudo,
    estado: estado
  };
}
