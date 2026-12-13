/* navega.js — joystick, gestos e teclado; do alto (3.000 m) até 2 m do chão no mesmo mundo.
   Usa ../teste/controle.js (window.imvControle) para a curva do joystick, a suavização
   e o fator de carga (anda mais devagar enquanto o mapa carrega).
   Também guarda o percurso automático da medição (?medir=1). Sem alocação por quadro. */
var CTL = window.imvControle;
var ALTURA_OLHOS = 1.7, ALT_MAX = 3400, LIMITE = 2150;
var FAIXA_BAIXO = 40, FAIXA_ALTO = 480, SALTO_TAU = 0.45; // faixa que a câmera pula (ver pulaFaixa)
/* piso duro: 1,2 m acima da superfície que se DESENHA, mais 0,8 x declive (até 1,5 m): o plano próximo corta o morro sem isso */
var PISO_DURO = 1.2, PISO_DECLIVE = 0.8, PISO_DECLIVE_MAX = 1.5;
/* depois de poe() a câmera assenta por ASSENTA_S s (sem subir/descer) sobre o desenho já refinado: o bloco grosso pode ter posto o olho alto */
var ASSENTA_S = 2.0, ASSENTA_AGL_MAX = 6;

function limita(v, a, b) { return v < a ? a : v > b ? b : v; }
function suave01(t) { t = limita(t, 0, 1); return t * t * (3 - 2 * t); }

/* opc (opcional): { limite: m do centro até a borda, altMax: m, velMax: m/s, x0, z0: centro da área } — o voo do estado usa outros limites */
export function criaNavegacao(camera, campo, el, opc) {
  opc = opc || {};
  var lim = opc.limite || LIMITE, altMax = opc.altMax || ALT_MAX, velMax = opc.velMax || 1500, cx0 = opc.x0 || 0, cz0 = opc.z0 || 0;
  var pose = { x: 0, y: 3000, z: 1800, yaw: 0, pitch: -0.55 };
  var salto = 0; // 0 = livre; senão, a altura (agl) para onde a câmera está voando
  var N = { zoom: 1, empurra: 0, pose: pose, agl: 3000, chao: 0, velocidade: 0, correr: false, auto: null, pendentes: 0 };
  var joy = { id: null, x: 0, y: 0, raio: 70 }, teclas = {}, botoes = {}, suav = { fr: 0, la: 0, vt: 0 };
  var dedos = new Map(), pinca = 0, tmp = { dx: 0, dz: 0 }, assentando = 0;

  function soltaTudo() { teclas = {}; botoes = {}; joy.id = null; joy.x = 0; joy.y = 0; dedos.clear(); pinca = 0; if (el.miolo) el.miolo.style.transform = ''; }
  window.addEventListener('blur', soltaTudo);
  document.addEventListener('visibilitychange', function () { if (document.hidden) soltaTudo(); });
  window.addEventListener('keydown', function (e) { teclas[e.key.toLowerCase()] = true; N.auto = null; });
  window.addEventListener('keyup', function (e) { teclas[e.key.toLowerCase()] = false; });

  // ---- olhar (1 dedo) e pinça (2 dedos: aproxima/afasta andando para a frente)
  var tela = el.tela;
  tela.addEventListener('pointerdown', function (e) {
    if (e.target !== tela) return;
    tela.setPointerCapture(e.pointerId); dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); N.auto = null;
    if (dedos.size === 2) pinca = distPinca();
  });
  tela.addEventListener('pointermove', function (e) {
    var d = dedos.get(e.pointerId);
    if (!d) return;
    if (dedos.size === 1) {
      var sens = 0.0035 / (N.zoom || 1); // com zoom o olhar fica mais fino
      pose.yaw -= (e.clientX - d.x) * sens; pose.pitch = limita(pose.pitch - (e.clientY - d.y) * sens, -1.5, 1.25);
      d.x = e.clientX; d.y = e.clientY;
    } else {
      d.x = e.clientX; d.y = e.clientY;
      var p = distPinca(), delta = p - pinca; pinca = p;
      if (pinca > 0 && p > 0) N.zoom = limita((N.zoom || 1) * p / Math.max(1, p - delta), 1, 8); // pinça = zoom (lente), não anda
    }
  });
  function fimDedo(e) { dedos.delete(e.pointerId); pinca = dedos.size === 2 ? distPinca() : 0; }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { tela.addEventListener(ev, fimDedo); });
  function distPinca() {
    var it = dedos.values(), a = it.next().value, b = it.next().value;
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // ---- zoom pela roda do mouse (lente: muda o campo de visão, a câmera não sai do lugar)
  tela.addEventListener('wheel', function (e) { e.preventDefault(); N.zoom = limita((N.zoom || 1) * Math.exp(-e.deltaY * 0.0015), 1, 8); }, { passive: false });

  // ---- joystick
  var elJoy = el.joy;
  function moveJoy(e) {
    var r = elJoy.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var v = CTL.vetorJoystick(e.clientX - cx, e.clientY - cy, r.width / 2);
    joy.x = v.x; joy.y = v.y;
    var lim = r.width / 2 - 28, dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy) || 1, k = Math.min(1, lim / d);
    el.miolo.style.transform = 'translate(' + (dx * k).toFixed(0) + 'px,' + (dy * k).toFixed(0) + 'px)';
  }
  elJoy.addEventListener('pointerdown', function (e) {
    if (joy.id !== null) return;
    joy.id = e.pointerId; elJoy.setPointerCapture(e.pointerId); N.auto = null; moveJoy(e);
  });
  elJoy.addEventListener('pointermove', function (e) { if (e.pointerId === joy.id) moveJoy(e); });
  function fimJoy(e) { if (e.pointerId === joy.id) { joy.id = null; joy.x = 0; joy.y = 0; el.miolo.style.transform = ''; } }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { elJoy.addEventListener(ev, fimJoy); });

  function segura(botao, chave) {
    if (!botao) return;
    botao.addEventListener('pointerdown', function (e) { e.preventDefault(); botao.setPointerCapture(e.pointerId); botoes[chave] = true; N.auto = null; });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { botao.addEventListener(ev, function () { botoes[chave] = false; }); });
  }
  segura(el.subir, 'subir'); segura(el.descer, 'descer');
  if (el.correr) el.correr.addEventListener('click', function () { N.correr = !N.correr; el.correr.setAttribute('aria-pressed', N.correr ? 'true' : 'false'); el.correr.classList.toggle('ligado', N.correr); });

  /* anda `fr` (frente, m) e `la` (lado, m); `livre` = segue o olhar também na vertical (voo) */
  function avanca(fr, la, livre) {
    var cp = Math.cos(pose.pitch), sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw);
    var w = livre ? 1 : suave01((N.agl - 25) / 110); // perto do chão a frente é horizontal; no alto, para onde se olha
    pose.x += (-sy) * (cp * w + (1 - w)) * fr + cy * la;
    pose.z += (-cy) * (cp * w + (1 - w)) * fr - sy * la;
    pose.y += Math.sin(pose.pitch) * fr * w;
  }

  function limites() {
    pose.x = limita(pose.x, cx0 - lim, cx0 + lim); pose.z = limita(pose.z, cz0 - lim, cz0 + lim); pose.y = limita(pose.y, -50, altMax);
  }

  function aplicaCamera() {
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
  }

  /* dt em s; pendentes = trabalhos de bloco na fila */
  N.atualiza = function (dt, pendentes) {
    N.pendentes = pendentes;
    if (N.auto) { percursoPasso(Math.min(dt, 0.5)); return; }
    if (dt > 0.1) dt = 0.1;
    var fr = (teclas.w || teclas.arrowup ? 1 : 0) - (teclas.s || teclas.arrowdown ? 1 : 0) + joy.y;
    var la = (teclas.d || teclas.arrowright ? 1 : 0) - (teclas.a || teclas.arrowleft ? 1 : 0) + joy.x;
    var vt = (teclas[' '] || teclas.e || botoes.subir ? 1 : 0) - (teclas.c || teclas.q || botoes.descer ? 1 : 0);
    fr = limita(fr + N.empurra, -1, 1); la = limita(la, -1, 1);
    suav.fr = CTL.suaviza(suav.fr, fr, dt, CTL.TAU_ANDAR, CTL.TAU_PARAR);
    suav.la = CTL.suaviza(suav.la, la, dt, CTL.TAU_ANDAR, CTL.TAU_PARAR);
    suav.vt = CTL.suaviza(suav.vt, vt, dt, CTL.TAU_ANDAR, CTL.TAU_PARAR);
    var agl = N.agl, mult = (teclas.shift || N.correr ? 2.4 : 1);
    var v = Math.min(velMax, 3.2 + agl * 0.55) * mult * CTL.fatorCarga(pendentes);
    N.velocidade = v;
    avanca(suav.fr * v * dt, suav.la * v * dt, false);
    pose.y += suav.vt * (6 + agl * 0.5) * dt * mult;
    pulaFaixa(dt, agl);
    limites();
    colisao(dt, Math.abs(suav.vt) < 0.05);
    aplicaCamera();
  };

  /* FAIXA PULADA (decisão de projeto, 2026-12-10): entre ~42 e ~480 m sobre o chão as copas de cima ainda não convencem.
     A câmera não para ali: subindo da mata voa direto até a vista de mapa; descendo do alto desce direto até a copa.
     Como jogos de gestão fazem (câmera com faixas). Só no controle da pessoa: poe() e o percurso automático ficam livres. */
  function pulaFaixa(dt, aglAntes) {
    var gh = campo.altura(pose.x, pose.z), a = pose.y - gh;
    if (!salto) {
      if (a > FAIXA_BAIXO && a < FAIXA_ALTO) salto = (a > aglAntes + 0.01 || (Math.abs(a - aglAntes) <= 0.01 && a - FAIXA_BAIXO > (FAIXA_ALTO - FAIXA_BAIXO) * 0.5)) ? FAIXA_ALTO : FAIXA_BAIXO;
      else return;
    }
    var alvo = gh + salto; pose.y += (alvo - pose.y) * (1 - Math.exp(-dt / SALTO_TAU));
    if (Math.abs(alvo - pose.y) < (salto === FAIXA_ALTO ? 6 : 1)) { pose.y = alvo; salto = 0; suav.vt = 0; }
  }

  /* superfície que se DESENHA em (x,z): campo.vista (nível de LOD + teto do dossel); sem ele, o chão pontual */
  function superficie(x, z, agl) { return campo.vista ? campo.vista(x, z, agl) : campo.altura(x, z); }
  /* declive do chão (m por m) em volta do ponto: nas encostas o plano próximo do olho alcança o morro */
  function declive(x, z) {
    var e = 2, gx = (campo.altura(x + e, z) - campo.altura(x - e, z)) / (2 * e), gz = (campo.altura(x, z + e) - campo.altura(x, z - e)) / (2 * e);
    return Math.max(Math.abs(gx), Math.abs(gz));
  }
  /* abaixo deste y a câmera nunca fica (dura: vale no mesmo quadro, sem suavizar) */
  function pisoDuro(x, z, top) { return top + PISO_DURO + Math.min(PISO_DECLIVE_MAX, PISO_DECLIVE * declive(x, z)); }

  /* o chão é um piso: nunca abaixo da altura dos olhos sobre o que se desenha; colado ao chão quando a pessoa está "a pé" */
  function colisao(dt, semVertical) {
    var gh = campo.altura(pose.x, pose.z), top = superficie(pose.x, pose.z, pose.y - gh), piso = top + ALTURA_OLHOS;
    N.chao = gh;
    var pousa = semVertical && (pose.y - top < 6 || assentando > 0);
    if (pose.y < piso || pousa) pose.y += (piso - pose.y) * (1 - Math.exp(-dt / (pose.y < piso ? 0.06 : 0.18)));
    if (assentando > 0) assentando = semVertical ? assentando - dt : 0;
    var duro = pisoDuro(pose.x, pose.z, top);
    if (pose.y < duro) pose.y = duro;
    N.agl = pose.y - gh;
  }

  // ---- percurso automático (medição): alto -> médio -> chão -> correr
  var plano = null;
  N.iniciaPercurso = function (alvo, duracao, voltas) {
    plano = { alvo: alvo, dur: duracao, voltas: voltas, t: 0, volta: 0, fase: 'alto', aoMudar: null, aoFim: null };
    N.auto = plano; return plano;
  };
  function percursoPasso(dt) {
    var p = plano, u = p.t / p.dur, a = p.alvo, f;
    p.t += dt;
    if (p.t >= p.dur) { p.volta++; p.t = 0; if (p.volta >= p.voltas) { N.auto = null; if (p.aoFim) p.aoFim(); return; } }
    u = p.t / p.dur;
    var gh0 = 0, x, z, agl, yaw, pitch, fase;
    if (u < 0.25) { fase = 'alto'; f = u / 0.25; x = 0; z = 2000; agl = 3000; yaw = 0.12 * Math.sin(f * 3.14); pitch = -1.0; }
    else if (u < 0.5) { fase = 'medio'; f = suave01((u - 0.25) / 0.25); x = a.cx * f; z = 2000 + (a.cz + 500 - 2000) * f; agl = 3000 - 2650 * f; yaw = -0.1 * f; pitch = -1.0 + 0.76 * f; }
    else if (u < 0.65) { fase = 'medio'; f = suave01((u - 0.5) / 0.15); x = a.cx + 40 * f; z = a.cz + 500 - 300 * f; agl = 350 - 348 * f; yaw = -0.1 + 0.1 * f; pitch = -0.24 + 0.2 * f; }
    else { fase = 'chao'; f = (u - 0.65) / 0.35; x = a.cx + 40 + 6 * Math.sin(f * 6); z = a.cz + 200 - 190 * f; agl = ALTURA_OLHOS; yaw = 0.05 * Math.sin(f * 9); pitch = -0.04 + 0.03 * Math.sin(f * 5); }
    if (fase !== p.fase) { p.fase = fase; if (p.aoMudar) p.aoMudar(fase, p.volta); }
    tmp.dx = x; tmp.dz = z;
    pose.x = limita(x, cx0 - lim, cx0 + lim); pose.z = limita(z, cz0 - lim, cz0 + lim); pose.yaw = yaw; pose.pitch = pitch;
    gh0 = campo.altura(pose.x, pose.z); N.chao = gh0;
    var top = superficie(pose.x, pose.z, pose.y - gh0), alvoY = top + Math.max(ALTURA_OLHOS, agl);
    pose.y += (alvoY - pose.y) * (1 - Math.exp(-dt / 0.15));
    var duro = pisoDuro(pose.x, pose.z, top); if (pose.y < duro) pose.y = duro;
    N.agl = pose.y - gh0; N.velocidade = 0; aplicaCamera();
  }
  N.poe = function (x, z, agl, yaw, pitch) {
    pose.x = x; pose.z = z; pose.yaw = yaw; pose.pitch = pitch; limites();
    var gh = campo.altura(pose.x, pose.z), duro = pisoDuro(pose.x, pose.z, superficie(pose.x, pose.z, agl));
    /* só assenta quem foi posto "a pé": um voo (ir até, 230 m) não pode ser puxado de volta ao chão */
    pose.y = Math.max(gh + agl, duro); N.agl = pose.y - gh; assentando = agl < ASSENTA_AGL_MAX ? ASSENTA_S : 0; aplicaCamera(); // poe() também respeita o desenho (antes punha o olho dentro do morro)
  };
  return N;
}
