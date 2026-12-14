// Mobile detection, multi-touch canvas gesture controller, and virtual touch controls for IBGL-OPS & IBGL-SANDBOX.

/**
 * Detects whether the current viewport/device is primarily touch/mobile or narrow-screen.
 * @param {Window} [win]
 * @returns {boolean}
 */
export function isMobileDevice(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  const w = win.innerWidth || 0;
  const h = win.innerHeight || 0;
  const coarse = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  const maxTouch = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) > 0 : false;
  return Boolean(coarse || (maxTouch && Math.min(w, h) <= 960) || w <= 900);
}

/**
 * Pure multi-pointer canvas gesture state machine:
 * - Default (Ground/Drone/Desktop): 1 pointer drag -> onLook(dx, dy) (or onPan when button === 2 || shiftKey)
 * - Map Mode (`isMapMode?.() === true`): copies Main Map (`Fogo em Roraima 3D`) touch ergonomics:
 *   - 1 touch drag -> onPan(dx, dy) (Google Earth 1-finger pan)
 *   - 1 mouse left-drag -> onLook(dx, dy) (or onPan when button === 2 || shiftKey)
 *   - 2 pointers -> onPinch(ddist, ratio) + onRotate(dAngle) + vertical slide onTilt(dcy) / pan onPan(dcx, dcy)
 *   - 1 pointer tap -> onTap(clientX, clientY), quick 2nd tap -> onDoubleTap(clientX, clientY)
 * @param {{
 *   isMapMode?: () => boolean,
 *   onLook?: (dx: number, dy: number) => void,
 *   onPan?: (dx: number, dy: number) => void,
 *   onPinch?: (ddist: number, ratio: number) => void,
 *   onRotate?: (dAngle: number) => void,
 *   onTilt?: (dcy: number) => void,
 *   onTap?: (x: number, y: number) => void,
 *   onDoubleTap?: (x: number, y: number) => void,
 *   onInteract?: () => void
 * }} cb
 */
export function createCanvasGestureController(cb = {}) {
  const pointers = new Map();
  let single = null;
  let pinchPrev = null;
  let lastTap = null;

  function pairMetrics() {
    if (pointers.size < 2) return null;
    const vals = Array.from(pointers.values());
    const a = vals[0];
    const b = vals[1];
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    return { cx, cy, dist, angle };
  }

  function pointerDown(e) {
    cb.onInteract?.();
    const pt = { id: e.pointerId, x: e.clientX, y: e.clientY, pointerType: e.pointerType || 'mouse' };
    pointers.set(e.pointerId, pt);
    if (pointers.size === 1) {
      const mapTouchPan = pt.pointerType === 'touch' && Boolean(cb.isMapMode?.());
      single = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        pointerType: pt.pointerType,
        pan: Boolean(e.button === 2 || e.shiftKey || mapTouchPan),
      };
      pinchPrev = null;
    } else {
      if (single) single.moved = true;
      pinchPrev = pairMetrics();
    }
  }

  function pointerMove(e) {
    const pt = pointers.get(e.pointerId);
    if (!pt) return;
    const prevX = pt.x;
    const prevY = pt.y;
    pt.x = e.clientX;
    pt.y = e.clientY;

    if (pointers.size >= 2) {
      const m = pairMetrics();
      if (pinchPrev && m) {
        const dcx = m.cx - pinchPrev.cx;
        const dcy = m.cy - pinchPrev.cy;
        const ddist = m.dist - pinchPrev.dist;
        const ratio = pinchPrev.dist > 8 ? m.dist / pinchPrev.dist : 1;
        const dAngle = Math.atan2(Math.sin(m.angle - pinchPrev.angle), Math.cos(m.angle - pinchPrev.angle));
        const mapMode = Boolean(cb.isMapMode?.());

        if (mapMode && Math.abs(dAngle) > 0.002) {
          cb.onRotate?.(dAngle);
        }
        if (mapMode && cb.onTilt && Math.abs(dcy) > 0.2 && Math.abs(dcy) >= Math.abs(dcx) * 0.75) {
          cb.onTilt(dcy);
        } else if (Math.abs(dcx) > 0.01 || Math.abs(dcy) > 0.01) {
          cb.onPan?.(dcx, dcy);
        }
        if (Math.abs(ddist) > 0.2) {
          cb.onPinch?.(ddist, ratio);
        }
      }
      pinchPrev = m;
      return;
    }

    if (single && e.pointerId === single.id) {
      const dx = pt.x - prevX;
      const dy = pt.y - prevY;
      const tapThresh = single.pointerType === 'touch' ? 7 : 5;
      if (Math.hypot(pt.x - single.startX, pt.y - single.startY) > tapThresh) {
        single.moved = true;
      }
      if (single.pan) {
        cb.onPan?.(dx, dy);
      } else {
        cb.onLook?.(dx, dy);
      }
    }
  }

  function pointerUp(e) {
    const hadSingleTap =
      pointers.size === 1 &&
      single &&
      e.pointerId === single.id &&
      !single.moved &&
      (e.button === 0 || e.pointerType === 'touch' || e.button === undefined);
    pointers.delete(e.pointerId);

    if (pointers.size === 0) {
      single = null;
      pinchPrev = null;
      if (hadSingleTap) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (lastTap && (now - lastTap.t) <= 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= 28 && cb.onDoubleTap) {
          lastTap = null;
          cb.onDoubleTap(e.clientX, e.clientY);
        } else {
          lastTap = { t: now, x: e.clientX, y: e.clientY };
          cb.onTap?.(e.clientX, e.clientY);
        }
      }
    } else if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];
      const mapTouchPan = remaining.pointerType === 'touch' && Boolean(cb.isMapMode?.());
      single = {
        id: remaining.id,
        startX: remaining.x,
        startY: remaining.y,
        moved: true,
        pointerType: remaining.pointerType || 'mouse',
        pan: mapTouchPan,
      };
      pinchPrev = null;
    } else {
      pinchPrev = pairMetrics();
    }
  }

  function reset() {
    pointers.clear();
    single = null;
    pinchPrev = null;
    lastTap = null;
  }

  return {
    pointerDown,
    pointerMove,
    pointerUp,
    reset,
    getActiveCount: () => pointers.size,
  };
}

/**
 * Attaches multi-touch canvas gestures + virtual joystick/action buttons for IBGL mobile UX.
 */
export function attachIbglTouchControls({
  glCanvas,
  touchPadEl,
  joyBaseEl,
  joyKnobEl,
  btnUpEl,
  btnDownEl,
  btnZoomEl,
  btnBoostEl,
  isMapMode,
  onLook,
  onPan,
  onPinch,
  onRotate,
  onTilt,
  onTap,
  onDoubleTap,
  onZoomToggle,
  onInteract,
}) {
  const gestures = createCanvasGestureController({
    isMapMode,
    onLook,
    onPan,
    onPinch,
    onRotate,
    onTilt,
    onTap,
    onDoubleTap,
    onInteract,
  });

  if (glCanvas) {
    glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    glCanvas.addEventListener('pointerdown', (e) => {
      try { glCanvas.setPointerCapture?.(e.pointerId); } catch {}
      gestures.pointerDown(e);
    });
    glCanvas.addEventListener('pointermove', (e) => gestures.pointerMove(e));
    glCanvas.addEventListener('pointerup', (e) => gestures.pointerUp(e));
    glCanvas.addEventListener('pointercancel', (e) => gestures.pointerUp(e));
  }

  const axes = { fwd: 0, right: 0, up: 0, boost: false };
  let joyPointerId = null;
  let upHeld = false;
  let downHeld = false;

  function syncVertical() {
    axes.up = (upHeld ? 1 : 0) - (downHeld ? 1 : 0);
  }

  function updateJoystick(clientX, clientY) {
    if (!joyBaseEl) return;
    const rect = joyBaseEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = Math.max(20, rect.width * 0.38);
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    const nx = dx / maxR;
    const ny = dy / maxR;
    const dead = 0.14;
    axes.right = Math.abs(nx) < dead ? 0 : nx;
    axes.fwd = Math.abs(ny) < dead ? 0 : -ny;
    if (joyKnobEl) {
      joyKnobEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
  }

  function resetJoystick() {
    joyPointerId = null;
    axes.fwd = 0;
    axes.right = 0;
    if (joyKnobEl) {
      joyKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
    }
  }

  if (joyBaseEl) {
    joyBaseEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      joyPointerId = e.pointerId;
      try { joyBaseEl.setPointerCapture?.(e.pointerId); } catch {}
      updateJoystick(e.clientX, e.clientY);
    });
    joyBaseEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.preventDefault();
      updateJoystick(e.clientX, e.clientY);
    });
    const endJoy = (e) => {
      if (e.pointerId !== joyPointerId) return;
      resetJoystick();
    };
    joyBaseEl.addEventListener('pointerup', endJoy);
    joyBaseEl.addEventListener('pointercancel', endJoy);
  }

  function bindHoldButton(el, onState) {
    if (!el) return;
    let pid = null;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      pid = e.pointerId;
      try { el.setPointerCapture?.(e.pointerId); } catch {}
      el.classList.add('active');
      onState(true);
    });
    const release = (e) => {
      if (pid === null || e.pointerId !== pid) return;
      pid = null;
      el.classList.remove('active');
      onState(false);
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  bindHoldButton(btnUpEl, (v) => { upHeld = v; syncVertical(); });
  bindHoldButton(btnDownEl, (v) => { downHeld = v; syncVertical(); });
  bindHoldButton(btnBoostEl, (v) => { axes.boost = v; });

  if (btnZoomEl) {
    btnZoomEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      onZoomToggle?.();
    });
  }

  function resetAll() {
    gestures.reset();
    resetJoystick();
    upHeld = false;
    downHeld = false;
    axes.up = 0;
    axes.boost = false;
    btnUpEl?.classList.remove('active');
    btnDownEl?.classList.remove('active');
    btnBoostEl?.classList.remove('active');
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('blur', resetAll);
  }

  return {
    getAxes: () => ({ ...axes }),
    setTouchPadVisible(visible) {
      if (!touchPadEl) return;
      touchPadEl.classList.toggle('hidden', !visible);
      if (!visible) resetJoystick();
    },
    isTouchPadVisible: () => Boolean(touchPadEl && !touchPadEl.classList.contains('hidden')),
    reset: resetAll,
  };
}

/**
 * Main-Map style damped orbital camera & navigation controller shared by IBGL-OPS and IBGL-SANDBOX.
 * Provides smooth target interpolation, ground-plane pan, pinch/wheel zoom, 2-finger twist/tilt,
 * double-tap zoom, touchpad 2-finger pan vs mouse-wheel zoom, and keyboard shortcuts.
 */
export function createOrbitalMapController(initial = {}) {
  const clampV = (v, a, b) => (v < a ? a : v > b ? b : v);
  const cam = {
    tx: initial.tx ?? 0,
    tz: initial.tz ?? 0,
    yaw: initial.yaw ?? 0.08,
    pitch: initial.pitch ?? -0.82,
    dist: initial.dist ?? 2450,
    tTx: initial.tx ?? 0,
    tTz: initial.tz ?? 0,
    tYaw: initial.yaw ?? 0.08,
    tPitch: initial.pitch ?? -0.82,
    tDist: initial.dist ?? 2450,
  };

  function getRange(field) {
    const L = field?.L || 4000;
    return {
      half: field?.half || L * 0.5,
      minD: Math.max(55, L * 0.018),
      maxD: Math.max(5200, L * 1.45),
    };
  }

  function reset({ tx = 0, tz = 0, yaw = 0.08, pitch = -0.82, dist = 2450, immediate = true } = {}) {
    cam.tTx = tx; cam.tTz = tz; cam.tYaw = yaw; cam.tPitch = pitch; cam.tDist = dist;
    if (immediate) {
      cam.tx = tx; cam.tz = tz; cam.yaw = yaw; cam.pitch = pitch; cam.dist = dist;
    }
  }

  function pan(dx, dy, field, viewportH = 600) {
    const { half } = getRange(field);
    const sy = Math.sin(cam.tYaw), cy = Math.cos(cam.tYaw);
    const scale = cam.tDist / Math.max(320, viewportH * 1.05);
    cam.tTx = clampV(cam.tTx - (cy * dx - sy * dy) * scale, -half, half);
    cam.tTz = clampV(cam.tTz - (-sy * dx - cy * dy) * scale, -half, half);
  }

  function look(dx, dy, sens = 1.0) {
    cam.tYaw -= dx * 0.005 * sens;
    cam.tPitch = clampV(cam.tPitch - dy * 0.0045 * sens, -1.52, -0.14);
  }

  function pinch(ratio, field) {
    const { minD, maxD } = getRange(field);
    cam.tDist = clampV(cam.tDist / clampV(ratio, 0.72, 1.38), minD, maxD);
  }

  function zoomBy(factor, field) {
    const { minD, maxD } = getRange(field);
    cam.tDist = clampV(cam.tDist * factor, minD, maxD);
  }

  function rotate(dAngle) {
    cam.tYaw += dAngle * 1.15;
  }

  function tilt(dcy) {
    cam.tPitch = clampV(cam.tPitch - dcy * 0.0045, -1.52, -0.14);
  }

  function flyTo(x, z, field, factor = 0.56) {
    const { half, minD, maxD } = getRange(field);
    cam.tTx = clampV(x, -half, half);
    cam.tTz = clampV(z, -half, half);
    if (factor && factor !== 1) {
      cam.tDist = clampV(cam.tDist * factor, minD, maxD);
    }
  }

  function snapNorth() {
    const twoPi = Math.PI * 2;
    const mod = ((cam.tYaw % twoPi) + twoPi) % twoPi;
    const shortDelta = mod > Math.PI ? mod - twoPi : mod;
    cam.tYaw -= shortDelta;
  }

  function toggleTopView() {
    const isTop = cam.tPitch < -1.32;
    cam.tPitch = isTop ? -0.74 : -1.50;
    return !isTop;
  }

  function handleWheel(e, field, viewportH = 600) {
    const isTouchpadPan =
      !e.ctrlKey &&
      e.deltaMode === 0 &&
      (e.deltaX !== 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 50);
    if (isTouchpadPan) {
      pan(-e.deltaX, -e.deltaY, field, viewportH);
    } else {
      zoomBy(Math.exp(e.deltaY * 0.0012), field);
    }
  }

  function handleKeys(keys, dt, field, boost = false) {
    const up = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0);
    const rt = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    const rot = (keys.e ? 1 : 0) - (keys.q ? 1 : 0);
    const zIn = (keys['='] || keys['+'] || keys.pageup ? 1 : 0) - (keys['-'] || keys._ || keys.pagedown ? 1 : 0);
    if (up || rt) {
      const { half } = getRange(field);
      const spd = cam.tDist * 0.65 * dt * (boost ? 2.0 : 1.0);
      const sy = Math.sin(cam.tYaw), cy = Math.cos(cam.tYaw);
      cam.tTx = clampV(cam.tTx + (-sy * up + cy * rt) * spd, -half, half);
      cam.tTz = clampV(cam.tTz + (-cy * up - sy * rt) * spd, -half, half);
    }
    if (rot) cam.tYaw += rot * 1.25 * dt;
    if (zIn) zoomBy(Math.exp(-zIn * 1.4 * dt), field);
  }

  function step(dt) {
    const k = 1 - Math.exp(-12 * Math.min(0.1, Math.max(0.001, dt)));
    cam.tx += (cam.tTx - cam.tx) * k;
    cam.tz += (cam.tTz - cam.tz) * k;
    cam.yaw += (cam.tYaw - cam.yaw) * k;
    cam.pitch += (cam.tPitch - cam.pitch) * k;
    cam.dist += (cam.tDist - cam.dist) * k;
  }

  return {
    cam,
    reset,
    pan,
    look,
    pinch,
    zoomBy,
    rotate,
    tilt,
    flyTo,
    snapNorth,
    toggleTopView,
    handleWheel,
    handleKeys,
    step,
  };
}

/**
 * Binds Main-Map floating UI controls (Compass, Zoom +/-, Top-View, Home, Layers Popover, Bottom Close).
 */
export function bindFloatingMapControls({
  btnCompass,
  compassNeedle,
  btnZoomIn,
  btnZoomOut,
  btnTopView,
  btnHome,
  btnCamadas,
  camadasPopover,
  btnMacroClose,
  macroDropBar,
  onZoomIn,
  onZoomOut,
  onSnapNorth,
  onToggleTopView,
  onHome,
  onSelectLayer,
  onSelectCamMode,
  onToggleFlag,
}) {
  btnCompass?.addEventListener('click', (e) => {
    e.stopPropagation();
    onSnapNorth?.();
  });
  btnZoomIn?.addEventListener('click', (e) => {
    e.stopPropagation();
    onZoomIn?.();
  });
  btnZoomOut?.addEventListener('click', (e) => {
    e.stopPropagation();
    onZoomOut?.();
  });
  btnTopView?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isTop = onToggleTopView?.();
    btnTopView.classList.toggle('active', Boolean(isTop));
  });
  btnHome?.addEventListener('click', (e) => {
    e.stopPropagation();
    onHome?.();
  });
  btnMacroClose?.addEventListener('click', (e) => {
    e.stopPropagation();
    macroDropBar?.classList.add('hidden');
  });

  if (btnCamadas && camadasPopover) {
    btnCamadas.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = camadasPopover.classList.contains('hidden');
      camadasPopover.classList.toggle('hidden', !opening);
      btnCamadas.classList.toggle('active', opening);
    });
    camadasPopover.querySelectorAll('[data-flayer]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectLayer?.(b.dataset.flayer);
      });
    });
    camadasPopover.querySelectorAll('[data-fcam]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectCamMode?.(b.dataset.fcam);
      });
    });
    camadasPopover.querySelectorAll('[data-fflag]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onToggleFlag?.(b.dataset.fflag);
      });
    });
    document.addEventListener('pointerdown', (e) => {
      if (!camadasPopover.classList.contains('hidden') && !camadasPopover.contains(e.target) && e.target !== btnCamadas) {
        camadasPopover.classList.add('hidden');
        btnCamadas.classList.remove('active');
      }
    });
  }

  return {
    sync({ yaw = 0, pitch = -0.82, layer = 'passivos', camMode = 'orbital', flags = {} } = {}) {
      if (compassNeedle) {
        const deg = ((-yaw * 180) / Math.PI).toFixed(1);
        compassNeedle.style.transform = `rotate(${deg}deg)`;
      }
      btnTopView?.classList.toggle('active', camMode === 'orbital' && pitch < -1.32);
      if (camadasPopover) {
        camadasPopover.querySelectorAll('[data-flayer]').forEach((b) => b.classList.toggle('active', b.dataset.flayer === layer));
        camadasPopover.querySelectorAll('[data-fcam]').forEach((b) => b.classList.toggle('active', b.dataset.fcam === camMode));
        camadasPopover.querySelectorAll('[data-fflag]').forEach((b) => {
          const k = b.dataset.fflag;
          if (k in flags) b.classList.toggle('active', Boolean(flags[k]));
        });
      }
    }
  };
}
