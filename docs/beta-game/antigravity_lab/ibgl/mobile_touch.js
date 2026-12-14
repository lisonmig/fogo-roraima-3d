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
 * - 1 pointer drag -> onLook(dx, dy) (or onPan when button === 2 || shiftKey)
 * - 1 pointer tap (<= 5px movement) -> onTap(clientX, clientY)
 * - 2 pointers -> onPan(dcx, dcy) + onPinch(ddist, ratio)
 * @param {{
 *   onLook?: (dx: number, dy: number) => void,
 *   onPan?: (dx: number, dy: number) => void,
 *   onPinch?: (ddist: number, ratio: number) => void,
 *   onTap?: (x: number, y: number) => void,
 *   onInteract?: () => void
 * }} cb
 */
export function createCanvasGestureController(cb = {}) {
  const pointers = new Map();
  let single = null;
  let pinchPrev = null;

  function pairMetrics() {
    if (pointers.size < 2) return null;
    const vals = Array.from(pointers.values());
    const a = vals[0];
    const b = vals[1];
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    return { cx, cy, dist };
  }

  function pointerDown(e) {
    cb.onInteract?.();
    const pt = { id: e.pointerId, x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, pt);
    if (pointers.size === 1) {
      single = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        pan: Boolean(e.button === 2 || e.shiftKey),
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
        if (Math.abs(dcx) > 0.01 || Math.abs(dcy) > 0.01) {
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
      if (Math.hypot(pt.x - single.startX, pt.y - single.startY) > 5) {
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
        cb.onTap?.(e.clientX, e.clientY);
      }
    } else if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];
      single = {
        id: remaining.id,
        startX: remaining.x,
        startY: remaining.y,
        moved: true,
        pan: false,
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
  onLook,
  onPan,
  onPinch,
  onTap,
  onZoomToggle,
  onInteract,
}) {
  const gestures = createCanvasGestureController({ onLook, onPan, onPinch, onTap, onInteract });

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
