/* ibgl/optics_hud.js — Tactical Optics HUD Overlay (Compass Tape, Laser Rangefinder, 1x/4x/8x Zoom Vignette, NVG/FLIR Framing, Gait & Provenance) */

import { isMobileDevice } from './mobile_touch.js';
import { RORAIMA_MUNICIPALITIES, lonLatToLocalMeters } from './roraima_state.js';

function degWrap(deg) {
  return ((deg % 360) + 360) % 360;
}

function yawToCompassDeg(yawRad) {
  // Camera forward vector is (-sin(yaw), cos(yaw)*sp, -cos(yaw)) so North (-Z) is yaw=0, East (+X) is yaw=-pi/2 -> compass heading = degWrap(-yawRad * 180 / Math.PI)
  return degWrap((-yawRad * 180) / Math.PI);
}

function cardinalText(deg, t) {
  const raw = t ? t('cardinals') : 'N,NE,E,SE,S,SW,W,NW';
  const dirs = raw && raw.includes(',') ? raw.split(',') : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(degWrap(deg) / 45) % 8];
}

export function createOpticsHud(canvas) {
  const ctx = canvas.getContext('2d');

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, isMobileDevice() ? 1.25 : 2);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, dpr };
  }

  function draw({
    cam,
    mode = 'orbital',
    opticalMode = 'standard',
    zoom = 1,
    visualGrade = 'photoreal',
    loco = null,
    atmo = null,
    envState = null,
    field = null,
    targetHit = null,
    showTrees = false,
    showCanopy3D = false,
    isSynthetic = false,
    t = (k) => k,
    drill = null,
    projectToScreen = null,
    municipalities = null
  }) {
    const { w, h, dpr } = resize();
    ctx.clearRect(0, 0, w, h);
    if (!cam || !field) return;

    const scale = dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const mobile = isMobileDevice();
    const cleanMapHud = mode === 'orbital' && (Boolean(field.isStateMacro) || mobile);

    // 0. Main-Map Style Projected Municipality Labels in Statewide Macro 3D
    if (field.isStateMacro && typeof projectToScreen === 'function') {
      const muns = Array.isArray(municipalities) && municipalities.length ? municipalities : RORAIMA_MUNICIPALITIES;
      // Put Boa Vista first so capital label wins collision checks
      const ordered = muns.slice().sort((a, b) => (a.id === 'boa_vista' ? -1 : b.id === 'boa_vista' ? 1 : 0));
      const placed = [];
      const effEx = field._vertExag || (field.macroVertBoost || 1.0);
      ctx.save();
      ctx.font = `700 ${Math.round(10.5 * scale)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (let i = 0; i < ordered.length; i++) {
        const m = ordered[i];
        const [wx, wz] = lonLatToLocalMeters(m.lon, m.lat, field.area.lat, field.area.lon);
        const wy = field.groundHeight(wx, wz) * effEx + 120;
        const p = projectToScreen(wx, wy, wz);
        if (!p || !p.visible) continue;
        const sx = p.u * w;
        const sy = p.v * h;
        if (sx < 26 * scale || sx > w - 48 * scale || sy < 28 * scale || sy > h - 22 * scale) continue;
        const tw = ctx.measureText(m.name).width + 8 * scale;
        const th = 14 * scale;
        const box = [sx - tw * 0.5, sy - th - 3 * scale, sx + tw * 0.5, sy + 2 * scale];
        if (placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
        placed.push(box);

        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#08100c';
        ctx.lineWidth = 2.4 * scale;
        ctx.beginPath();
        ctx.arc(sx, sy, (m.id === 'boa_vista' ? 3.2 : 2.3) * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();

        ctx.strokeStyle = 'rgba(4, 8, 6, 0.9)';
        ctx.lineWidth = 3 * scale;
        ctx.strokeText(m.name, sx, sy - 5 * scale);
        ctx.fillStyle = m.id === 'boa_vista' ? '#ffd98a' : '#f4f8f5';
        ctx.fillText(m.name, sx, sy - 5 * scale);
      }
      ctx.restore();
    }

    // Color scheme adapts cleanly to Optical Sensor Mode & Vision Grade
    const accent = opticalMode === 'nvg_sim'
      ? '#6dff92'
      : opticalMode === 'thermal_sim'
        ? '#e8f4ff'
        : visualGrade === 'tactical'
          ? '#4df5cb'
          : '#f2c166';
    const subCol = opticalMode === 'nvg_sim'
      ? 'rgba(130, 255, 165, 0.85)'
      : opticalMode === 'thermal_sim'
        ? 'rgba(220, 238, 255, 0.85)'
        : 'rgba(224, 240, 228, 0.86)';

    // 1. Optical Vignette & Binocular Aperture (for 4x / 8x Zoom or NVG / Thermal optics)
    if (zoom > 1 || opticalMode !== 'standard') {
      const rOuter = Math.hypot(cx, cy);
      const rInner = zoom >= 8 ? Math.min(w, h) * 0.34 : zoom >= 4 ? Math.min(w, h) * 0.41 : Math.min(w, h) * 0.46;
      const g = ctx.createRadialGradient(cx, cy, rInner * 0.78, cx, cy, rOuter * 0.92);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.75, opticalMode === 'nvg_sim' ? 'rgba(2, 18, 6, 0.58)' : 'rgba(3, 6, 5, 0.62)');
      g.addColorStop(1, 'rgba(2, 4, 3, 0.92)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      if (zoom > 1) {
        ctx.save();
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1.4 * scale;
        ctx.beginPath();
        ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Top Scrolling Compass Heading Tape (hidden in clean Orbital Map mode so the map breathes)
    const hdgDeg = yawToCompassDeg(cam.yaw);
    if (!cleanMapHud) {
      const tapeW = Math.min(w * 0.36, 280 * scale);
      const tapeY = 44 * scale;
      const pxPerDeg = tapeW / 92;

      ctx.save();
      ctx.fillStyle = 'rgba(6, 10, 8, 0.66)';
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1 * scale;
      ctx.fillRect(cx - tapeW * 0.5, tapeY - 14 * scale, tapeW, 24 * scale);
      ctx.strokeRect(cx - tapeW * 0.5, tapeY - 14 * scale, tapeW, 24 * scale);

      ctx.beginPath();
      ctx.rect(cx - tapeW * 0.5, tapeY - 14 * scale, tapeW, 24 * scale);
      ctx.clip();

      ctx.font = `700 ${Math.round(9.5 * scale)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      const startDeg = Math.floor((hdgDeg - 50) / 5) * 5;
      for (let d = startDeg; d <= hdgDeg + 50; d += 5) {
        const diff = d - hdgDeg;
        const x = cx + diff * pxPerDeg;
        const major = ((d % 15) + 15) % 15 === 0;
        const wd = degWrap(d);
        ctx.strokeStyle = major ? accent : 'rgba(255,255,255,0.34)';
        ctx.lineWidth = (major ? 1.5 : 1) * scale;
        ctx.beginPath();
        ctx.moveTo(x, tapeY + 10 * scale);
        ctx.lineTo(x, tapeY + (major ? 1 : 5) * scale);
        ctx.stroke();

        if (major) {
          ctx.fillStyle = wd % 45 === 0 ? accent : subCol;
          const lbl = wd % 45 === 0 ? cardinalText(wd, t) : String(wd).padStart(3, '0');
          ctx.fillText(lbl, x, tapeY - 2 * scale);
        }
      }

      if (drill && drill.active && !drill.hideBearing && drill.bearingDeg != null) {
        let bDiff = degWrap(drill.bearingDeg - hdgDeg);
        if (bDiff > 180) bDiff -= 360;
        const bx = Math.max(cx - tapeW * 0.48, Math.min(cx + tapeW * 0.48, cx + bDiff * pxPerDeg));
        ctx.fillStyle = '#3ef2c8';
        ctx.beginPath();
        ctx.moveTo(bx, tapeY - 13 * scale);
        ctx.lineTo(bx - 5 * scale, tapeY - 5 * scale);
        ctx.lineTo(bx + 5 * scale, tapeY - 5 * scale);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Numeric HDG readout box below tape center
      ctx.save();
      ctx.fillStyle = 'rgba(8, 12, 10, 0.85)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2 * scale;
      const hdgText = `${t('hud_hdg')} ${String(Math.round(hdgDeg)).padStart(3, '0')}° ${cardinalText(hdgDeg, t)}`;
      const boxW = 92 * scale;
      ctx.fillRect(cx - boxW * 0.5, tapeY + 11 * scale, boxW, 15 * scale);
      ctx.strokeRect(cx - boxW * 0.5, tapeY + 11 * scale, boxW, 15 * scale);
      ctx.fillStyle = accent;
      ctx.font = `800 ${Math.round(9.5 * scale)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(hdgText, cx, tapeY + 21.5 * scale);
      ctx.restore();
    }

    // 3. Center Stadia Reticle & Laser Rangefinder (full reticle in Drone / Ground / Zoomed)
    if (mode !== 'orbital' || zoom > 1 || opticalMode !== 'standard') {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.35 * scale;
      ctx.globalAlpha = 0.88;
      const gap = 8 * scale;
      const arm = (zoom > 1 ? 26 : 16) * scale;
      ctx.beginPath();
      ctx.moveTo(cx - arm, cy); ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + arm, cy);
      ctx.moveTo(cx, cy - arm); ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + arm);
      // Stadia ticks at 4x / 8x
      if (zoom > 1) {
        for (let k = -2; k <= 2; k++) {
          if (k === 0) continue;
          const off = k * 28 * scale;
          ctx.moveTo(cx + off, cy - 4 * scale);
          ctx.lineTo(cx + off, cy + 4 * scale);
        }
      }
      ctx.stroke();

      // Center rangefinder dot
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.8 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Target Rangefinder Readout right below reticle
      const chmLbl = t('strip_chm') === 'strip_chm' ? 'CHM' : t('strip_chm');
      const rngDistStr = targetHit ? (targetHit.distM >= 10000 ? `${(targetHit.distM / 1000).toFixed(1)}km` : `${Math.round(targetHit.distM)}m`) : '';
      const rngTxt = targetHit
        ? `${t('hud_rng')} ${rngDistStr} · ${targetHit.mgrs} · ${Math.round(targetHit.elevASL)}m / ${chmLbl} ${targetHit.chm.toFixed(0)}m`
        : `${t('hud_rng')}: ${t('hud_no_ret')}`;
      ctx.font = `700 ${Math.round(9.5 * scale)}px ui-monospace, Consolas, monospace`;
      const rw = Math.max(120 * scale, ctx.measureText(rngTxt).width + 14 * scale);
      ctx.fillStyle = 'rgba(6, 10, 8, 0.74)';
      ctx.fillRect(cx - rw * 0.5, cy + 28 * scale, rw, 16 * scale);
      ctx.fillStyle = targetHit ? accent : 'rgba(255, 160, 120, 0.9)';
      ctx.textAlign = 'center';
      ctx.fillText(rngTxt, cx, cy + 39 * scale);
      ctx.restore();
    }

    // 4. Bottom-Right Optics & Locomotion Telemetry Pill (suppressed in clean orbital map mode)
    if (cleanMapHud) return;
    ctx.save();
    const rightX = w - 12 * scale;
    const ownGround = field.groundHeight(cam.eyeX, cam.eyeZ);
    const agl = Math.max(0, cam.eyeY / Math.max(0.5, field._vertExag || 1) - ownGround);
    const optTag = opticalMode === 'nvg_sim' ? t('hud_opt_nvg') : opticalMode === 'thermal_sim' ? t('hud_opt_thm') : t('hud_opt_std');
    const provTag = isSynthetic
      ? t('hud_prov_synth')
      : showTrees
        ? t('hud_prov_trees')
        : t('hud_prov_pure');

    const visTag = visualGrade === 'tactical' ? t('hud_vis_2') : t('hud_vis_1');
    const pitchLbl = t('hud_pitch') === 'hud_pitch' ? 'PITCH' : t('hud_pitch');
    const aglStr = agl >= 10000 ? `${(agl / 1000).toFixed(1)}km` : `${agl.toFixed(1)}m`;
    const lines = [
      `${optTag} · ${zoom}× · ${visTag === 'hud_vis_2' || visTag === 'hud_vis_1' ? (visualGrade === 'tactical' ? 'VISION 2' : 'VISION 1') : visTag}`,
      `${t('hud_agl')} ${aglStr} · ${pitchLbl} ${Math.round((cam.pitch * 180) / Math.PI)}°`,
      provTag
    ];
    if (mode === 'ground' && loco) {
      const gaitTxt = t('gait_' + loco.gait);
      const gaitLbl = gaitTxt && !gaitTxt.startsWith('gait_') ? gaitTxt : loco.gait.toUpperCase();
      lines.splice(2, 0, `${t('hud_spd')} ${loco.speed.toFixed(1)} m/s (${gaitLbl}) · ${t('hud_stam')} ${Math.round(loco.stamina * 100)}%`);
    }
    if (drill && drill.active) {
      lines.push(drill.arrived
        ? `★ ${t('hud_arrived')}`
        : `${t('hud_obj')} ${drill.objMgrs} · ${Math.round(drill.distM)}m`);
    }

    ctx.font = `700 ${Math.round(9.5 * scale)}px ui-monospace, Consolas, monospace`;
    let maxTw = 0;
    for (const ln of lines) maxTw = Math.max(maxTw, ctx.measureText(ln).width);
    const boxPad = 8 * scale;
    const panelW = maxTw + boxPad * 2;
    const panelH = lines.length * 14 * scale + 8 * scale;
    const padEl = typeof document !== 'undefined' ? document.getElementById('ibglTouchPad') : null;
    const touchActive = Boolean(padEl && !padEl.classList.contains('hidden'));
    const bottomGap = (touchActive ? (h / scale <= 440 ? 104 : 122) : 28) * scale;
    const panelY = Math.max(46 * scale, h - panelH - bottomGap);

    ctx.fillStyle = 'rgba(6, 10, 8, 0.72)';
    ctx.strokeStyle = 'rgba(108, 178, 134, 0.35)';
    ctx.lineWidth = 1 * scale;
    ctx.fillRect(rightX - panelW, panelY, panelW, panelH);
    ctx.strokeRect(rightX - panelW, panelY, panelW, panelH);

    ctx.textAlign = 'right';
    lines.forEach((ln, idx) => {
      ctx.fillStyle = idx === 0 ? accent : idx === lines.length - 1 && isSynthetic ? '#ffd98a' : subCol;
      ctx.fillText(ln, rightX - boxPad, panelY + (15 + idx * 14) * scale);
    });
    ctx.restore();
  }

  return { resize, draw };
}
