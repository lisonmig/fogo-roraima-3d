/* ibgl/tactical_map.js — Synchronized 2D Topographic/Tactical Map + Dual-Mode Subsurface/LOS/Route Profile Canvas */

import { GEO_UNITS } from './geology.js';
import { isMobileDevice } from './mobile_touch.js';

export function createTacticalMap2D(canvas) {
  const ctx = canvas.getContext('2d');
  let baseCanvas = null;
  let overlayCanvas = null;

  function buildBaseImage(field) {
    const N = 400;
    baseCanvas = document.createElement('canvas');
    baseCanvas.width = N;
    baseCanvas.height = N;
    const bctx = baseCanvas.getContext('2d');

    if (field.corImg) {
      bctx.drawImage(field.corImg, 0, 0, N, N);
    } else {
      bctx.fillStyle = '#1d2b1f';
      bctx.fillRect(0, 0, N, N);
    }
    if (field.cbersImg && !field.isStateMacro) {
      // CBERS-4A 2m covers central 1600x1600m inside 4000x4000m (40% = 160px centered)
      const sz = (1600 / field.L) * N;
      const off = (N - sz) * 0.5;
      bctx.drawImage(field.cbersImg, off, off, sz, sz);
      bctx.strokeStyle = 'rgba(93, 212, 255, 0.75)';
      bctx.lineWidth = 1.2;
      bctx.setLineDash([4, 3]);
      bctx.strokeRect(off, off, sz, sz);
      bctx.setLineDash([]);
    }

    overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = field.nr;
    overlayCanvas.height = field.nr;
  }

  function updateOverlay(rgbaUint8, size = 201) {
    if (!overlayCanvas) return;
    if (overlayCanvas.width !== size || overlayCanvas.height !== size) {
      overlayCanvas.width = size;
      overlayCanvas.height = size;
    }
    const octx = overlayCanvas.getContext('2d');
    const img = octx.createImageData(size, size);
    img.data.set(rgbaUint8);
    octx.putImageData(img, 0, 0);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, isMobileDevice() ? 1.25 : 2);
    const w = Math.max(100, Math.round(rect.width * dpr));
    const h = Math.max(100, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, dpr };
  }

  function getSquareViewport(w, h) {
    const pad = 16;
    const size = Math.max(80, Math.min(w, h) - pad * 2);
    const x0 = (w - size) * 0.5;
    const y0 = (h - size) * 0.5;
    return { x0, y0, size };
  }

  function worldToPx(x, z, field, vp) {
    return [
      vp.x0 + ((x + field.half) / field.L) * vp.size,
      vp.y0 + ((z + field.half) / field.L) * vp.size
    ];
  }

  function clientToWorld(clientX, clientY, field) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const px = (clientX - rect.left) * dpr;
    const py = (clientY - rect.top) * dpr;
    const vp = getSquareViewport(canvas.width, canvas.height);
    if (px < vp.x0 || px > vp.x0 + vp.size || py < vp.y0 || py > vp.y0 + vp.size) return null;
    const wx = ((px - vp.x0) / vp.size) * field.L - field.half;
    const wz = ((py - vp.y0) / vp.size) * field.L - field.half;
    return { x: wx, z: wz };
  }

  function draw({ field, state, t = null }) {
    const { w, h } = resize();
    ctx.fillStyle = '#090e0c';
    ctx.fillRect(0, 0, w, h);
    if (!field || !baseCanvas) return;

    const vp = getSquareViewport(w, h);
    ctx.drawImage(baseCanvas, vp.x0, vp.y0, vp.size, vp.size);

    // GIS Overlay Heatmap
    if (overlayCanvas && state.overlayAlpha > 0.01 && state.layer !== 'cbers_sat') {
      ctx.save();
      ctx.globalAlpha = state.overlayAlpha;
      ctx.drawImage(overlayCanvas, vp.x0, vp.y0, vp.size, vp.size);
      ctx.restore();
    }

    // Drainage network (blue)
    ctx.strokeStyle = 'rgba(66, 168, 245, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let s = 0; s < field.streamSegs.length; s++) {
      const seg = field.streamSegs[s];
      const [x0, y0] = worldToPx(seg[0], seg[1], field, vp);
      const [x1, y1] = worldToPx(seg[2], seg[3], field, vp);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();

    // Topographic contours (10m)
    if (state.showContours) {
      ctx.strokeStyle = 'rgba(20, 16, 10, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let l = 0; l < field.contourPolylines.length; l++) {
        const segs = field.contourPolylines[l].segs;
        for (let k = 0; k < segs.length; k += 4) {
          const [x0, y0] = worldToPx(segs[k], segs[k + 1], field, vp);
          const [x1, y1] = worldToPx(segs[k + 2], segs[k + 3], field, vp);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
      }
      ctx.stroke();
    }

    // Adaptive UTM/Tactical grid (500 m for 4km sectors, 10 km or 100 km for Macro/Regional)
    if (state.showGrid) {
      const gridStep = field.L > 100000 ? 100000 : field.L > 20000 ? 10000 : 500;
      const startM = Math.ceil((-field.half + gridStep * 0.25) / gridStep) * gridStep;
      const endM = Math.floor((field.half - gridStep * 0.25) / gridStep) * gridStep;
      ctx.strokeStyle = 'rgba(110, 215, 255, 0.25)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let m = startM; m <= endM; m += gridStep) {
        const [gx0, gy0] = worldToPx(m, -field.half, field, vp);
        const [gx1, gy1] = worldToPx(m, field.half, field, vp);
        ctx.moveTo(gx0, gy0); ctx.lineTo(gx1, gy1);
        const [hx0, hy0] = worldToPx(-field.half, m, field, vp);
        const [hx1, hy1] = worldToPx(field.half, m, field, vp);
        ctx.moveTo(hx0, hy0); ctx.lineTo(hx1, hy1);
      }
      ctx.stroke();
    }

    // 15 Roraima Municipality Boundaries (Statewide Macro 3D mode)
    if (Array.isArray(field.municipalityPolylines) && field.municipalityPolylines.length) {
      ctx.strokeStyle = 'rgba(126, 240, 176, 0.62)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      field.municipalityPolylines.forEach((mp) => {
        const pts = mp.pts || [];
        pts.forEach((p, idx) => {
          const [px, py] = worldToPx(p[0], p[1], field, vp);
          if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
      });
      ctx.stroke();
    }

    // Real Environmental Passives Overlay Vectors (INPE Burn Scars, DETER, TIs, Active Hotspots)
    if (field.passives && state.layer !== 'cbers_sat') {
      const drawPolySet = (list, stroke, lineW, dash = null) => {
        if (!Array.isArray(list) || !list.length) return;
        ctx.save();
        if (dash) ctx.setLineDash(dash);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineW;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const pts = list[i].pts;
          if (!pts || pts.length < 3) continue;
          for (let k = 0; k < pts.length; k++) {
            const [px, py] = worldToPx(pts[k][0], pts[k][1], field, vp);
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
        ctx.stroke();
        ctx.restore();
      };
      drawPolySet(field.passives.tiRings, 'rgba(62, 242, 200, 0.85)', 1.3, [4, 3]);
      drawPolySet(field.passives.deterRings, 'rgba(235, 102, 255, 0.88)', 1.2);
      drawPolySet(field.passives.queimRings, 'rgba(255, 152, 66, 0.90)', 1.2);
      drawPolySet(field.passives.inpeRings, 'rgba(255, 72, 48, 0.95)', 1.5);
      if (Array.isArray(field.passives.hotspots)) {
        ctx.fillStyle = '#ffe954';
        ctx.strokeStyle = '#ff3824';
        ctx.lineWidth = 1.1;
        for (let i = 0; i < field.passives.hotspots.length; i++) {
          const h = field.passives.hotspots[i];
          const [hx, hy] = worldToPx(h.x, h.z, field, vp);
          ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    }

    // OSM Roads
    ctx.strokeStyle = '#f0c46c';
    ctx.lineWidth = 2.0;
    field.roadPolylines.forEach((road) => {
      ctx.beginPath();
      road.pts.forEach((p, idx) => {
        const [px, py] = worldToPx(p[0], p[1], field, vp);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });

    // Geological Transect A -> B
    if (state.transect) {
      const [ax, ay] = worldToPx(state.transect.ax, state.transect.az, field, vp);
      const [bx, by] = worldToPx(state.transect.bx, state.transect.bz, field, vp);
      ctx.strokeStyle = '#e86bff';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      drawPin(ctx, ax, ay, '#e86bff', 'A');
      drawPin(ctx, bx, by, '#e86bff', 'B');
    }

    // Active A* Route & Waypoints
    if (state.route && state.route.pts && state.route.pts.length >= 2) {
      ctx.strokeStyle = '#3ef2c8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      state.route.pts.forEach((p, idx) => {
        const [px, py] = worldToPx(p.x, p.z, field, vp);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    if (state.waypoints) {
      state.waypoints.forEach((wp, idx) => {
        const [wx, wy] = worldToPx(wp.x, wp.z, field, vp);
        drawPin(ctx, wx, wy, '#3ef2c8', `${idx + 1}`);
      });
    }

    // Point-to-Point LOS Sightline
    if (state.losResult && state.op && state.losTarget) {
      const [ox, oy] = worldToPx(state.op.x, state.op.z, field, vp);
      const [tx, ty] = worldToPx(state.losTarget.x, state.losTarget.z, field, vp);
      if (state.losResult.clear) {
        ctx.strokeStyle = '#4ad687';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(tx, ty); ctx.stroke();
      } else if (state.losResult.blockPoint) {
        const [bx, by] = worldToPx(state.losResult.blockPoint.x, state.losResult.blockPoint.z, field, vp);
        ctx.strokeStyle = '#4ad687';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(bx, by); ctx.stroke();
        ctx.strokeStyle = '#ff4d4d';
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.setLineDash([]);
        drawPin(ctx, bx, by, '#ff4d4d', 'X');
      }
      drawPin(ctx, tx, ty, '#ffd98a', 'T');
    }

    // OP Beacon
    if (state.op) {
      const [ox, oy] = worldToPx(state.op.x, state.op.z, field, vp);
      drawPin(ctx, ox, oy, '#ff9c3b', 'OP');
    }

    // Unit Marker (during scripted ops / replay)
    if (state.unitPos) {
      const [ux, uy] = worldToPx(state.unitPos.x, state.unitPos.z, field, vp);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ux, uy, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Live 3D Camera Position & Frustum Cone
    if (state.cam) {
      const [cx, cy] = worldToPx(state.cam.eyeX, state.cam.eyeZ, field, vp);
      const fx = -Math.sin(state.cam.yaw), fz = -Math.cos(state.cam.yaw);
      const ang = Math.atan2(fz, fx);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 224, 112, 0.20)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 42, ang - 0.45, ang + 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Inspected point crosshair
    if (state.inspectPt) {
      const [ix, iy] = worldToPx(state.inspectPt.x, state.inspectPt.z, field, vp);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix - 8, iy); ctx.lineTo(ix + 8, iy);
      ctx.moveTo(ix, iy - 8); ctx.lineTo(ix, iy + 8);
      ctx.stroke();
    }

    // Border, North Arrow & Scale Bar (1 km)
    ctx.strokeStyle = 'rgba(130, 210, 160, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vp.x0, vp.y0, vp.size, vp.size);

    const scaleM = field.L > 100000 ? 100000 : field.L > 20000 ? 10000 : 1000;
    const kmPx = (scaleM / field.L) * vp.size;
    const scaleTxt = scaleM >= 10000 ? `${scaleM / 1000} km · N↑` : (t ? t('map_scale_north') : '1 km · N↑');
    ctx.fillStyle = 'rgba(10, 15, 12, 0.85)';
    ctx.fillRect(vp.x0 + 8, vp.y0 + vp.size - 24, Math.max(76, kmPx + 16), 18);
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(vp.x0 + 14, vp.y0 + vp.size - 11);
    ctx.lineTo(vp.x0 + 14 + kmPx, vp.y0 + vp.size - 11);
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    ctx.fillText(scaleTxt, vp.x0 + 14, vp.y0 + vp.size - 15);
  }

  function drawPin(ctx2, x, y, color, label) {
    ctx2.fillStyle = color;
    ctx2.strokeStyle = '#090e0c';
    ctx2.lineWidth = 1.5;
    ctx2.beginPath(); ctx2.arc(x, y, 7.5, 0, Math.PI * 2); ctx2.fill(); ctx2.stroke();
    ctx2.fillStyle = '#08100b';
    ctx2.font = '700 9px ui-monospace, Consolas, monospace';
    ctx2.textAlign = 'center';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(label, x, y + 0.5);
    ctx2.textAlign = 'left';
    ctx2.textBaseline = 'alphabetic';
  }

  return { buildBaseImage, updateOverlay, clientToWorld, draw };
}

/**
 * Bottom Dock Profile / Subsurface Cross-Section Canvas:
 * Supports modes: 'geology' | 'los' | 'route'
 */
export function createProfileCanvas(canvas) {
  const ctx = canvas.getContext('2d');

  function draw({ mode, transect, losResult, route, t = null }) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, isMobileDevice() ? 1.25 : 2);
    const w = Math.max(200, Math.round(rect.width * dpr));
    const h = Math.max(80, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    ctx.fillStyle = '#0a100d';
    ctx.fillRect(0, 0, w, h);

    const padL = 46, padR = 16, padT = 18, padB = 20;
    const pw = w - padL - padR, ph = h - padT - padB;

    if (mode === 'los' && losResult && losResult.samples.length >= 2) {
      const s = losResult.samples;
      let minE = Infinity, maxE = -Infinity;
      for (let i = 0; i < s.length; i++) {
        minE = Math.min(minE, s[i].groundASL - 2);
        maxE = Math.max(maxE, s[i].canopyASL + 2, s[i].rayASL + 2);
      }
      const spanE = Math.max(5, maxE - minE);
      const sx = (d) => padL + (d / Math.max(1, losResult.totalDistM)) * pw;
      const sy = (e) => padT + ph - ((e - minE) / spanE) * ph;

      // Canopy fill
      ctx.fillStyle = 'rgba(46, 138, 70, 0.38)';
      ctx.beginPath();
      ctx.moveTo(sx(0), sy(s[0].groundASL));
      for (let i = 0; i < s.length; i++) ctx.lineTo(sx(s[i].distM), sy(s[i].canopyASL));
      for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(sx(s[i].distM), sy(s[i].groundASL));
      ctx.closePath(); ctx.fill();

      // Ground terrain fill
      ctx.fillStyle = '#5a4128';
      ctx.beginPath();
      ctx.moveTo(sx(0), padT + ph);
      for (let i = 0; i < s.length; i++) ctx.lineTo(sx(s[i].distM), sy(s[i].groundASL));
      ctx.lineTo(sx(losResult.totalDistM), padT + ph);
      ctx.closePath(); ctx.fill();

      // Sightline ray
      const blkDist = losResult.blockDistM ?? losResult.totalDistM;
      const bIdx = s.findIndex((p) => p.distM >= blkDist);
      const bx = sx(blkDist);
      const by = sy(bIdx >= 0 ? s[bIdx].rayASL : s[s.length - 1].rayASL);
      ctx.strokeStyle = '#4ad687';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(sx(0), sy(s[0].rayASL)); ctx.lineTo(bx, by); ctx.stroke();
      if (!losResult.clear) {
        ctx.strokeStyle = '#ff4d4d';
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(sx(losResult.totalDistM), sy(s[s.length - 1].rayASL)); ctx.stroke();
        ctx.setLineDash([]);
      }
      const blkTxt = !losResult.clear && t ? t('blk_' + losResult.blockedBy) : (losResult.blockedBy || '').toUpperCase();
      const statusTxt = losResult.clear
        ? (t ? t('los_clear') : 'CLEAR')
        : (t ? t('los_blocked_by', { by: blkTxt, dist: Math.round(blkDist) }) : `BLOCKED BY ${blkTxt} @ ${Math.round(blkDist)} m`);
      const losTitle = t
        ? t('chart_los_title', { dist: Math.round(losResult.totalDistM), az: losResult.azimuthDeg.toFixed(0), status: statusTxt })
        : `LOS PROFILE (${Math.round(losResult.totalDistM)} m · Az ${losResult.azimuthDeg.toFixed(0)}° · ${statusTxt})`;
      drawAxes(ctx, w, h, padL, padT, pw, ph, minE, maxE, losResult.totalDistM, losTitle);
      return;
    }

    if (mode === 'route' && route && route.pts && route.pts.length >= 2) {
      const s = route.pts;
      let minE = Infinity, maxE = -Infinity;
      for (let i = 0; i < s.length; i++) {
        if (s[i].y < minE) minE = s[i].y;
        if (s[i].y > maxE) maxE = s[i].y;
      }
      minE -= 3; maxE += 5;
      const spanE = Math.max(5, maxE - minE);
      const sx = (d) => padL + (d / Math.max(1, route.totalDistM)) * pw;
      const sy = (e) => padT + ph - ((e - minE) / spanE) * ph;

      // Trafficability color bands under route curve
      for (let i = 0; i < s.length - 1; i++) {
        ctx.fillStyle = s[i].cls === 0 ? 'rgba(74, 214, 135, 0.35)' : s[i].cls === 1 ? 'rgba(240, 184, 87, 0.45)' : 'rgba(239, 108, 68, 0.55)';
        ctx.beginPath();
        ctx.moveTo(sx(s[i].distM), padT + ph);
        ctx.lineTo(sx(s[i].distM), sy(s[i].y));
        ctx.lineTo(sx(s[i + 1].distM), sy(s[i + 1].y));
        ctx.lineTo(sx(s[i + 1].distM), padT + ph);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#3ef2c8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      s.forEach((p, idx) => { if (idx === 0) ctx.moveTo(sx(p.distM), sy(p.y)); else ctx.lineTo(sx(p.distM), sy(p.y)); });
      ctx.stroke();

      const routeTitle = t
        ? t('chart_route_title', { km: (route.totalDistM / 1000).toFixed(2), min: route.estTimeMin.toFixed(1), cross: route.crossings, goLbl: t('cls_go'), go: Math.round(route.goPct) })
        : `ROUTE MOBILITY PROFILE (${(route.totalDistM / 1000).toFixed(2)} km · Est ${route.estTimeMin.toFixed(1)} min · Crossings: ${route.crossings} · GO ${Math.round(route.goPct)}%)`;
      drawAxes(ctx, w, h, padL, padT, pw, ph, minE, maxE, route.totalDistM, routeTitle);
      return;
    }

    // Default: Subsurface Geological & Pedological Cross-Section (A -> B)
    if (transect && transect.samples.length >= 2) {
      const s = transect.samples;
      const minE = transect.minElev;
      const maxE = transect.maxElev;
      const spanE = Math.max(8, maxE - minE);
      const sx = (d) => padL + (d / Math.max(1, transect.totalDistM)) * pw;
      const sy = (e) => padT + ph - ((e - minE) / spanE) * ph;

      // Bedrock
      ctx.fillStyle = '#30343a';
      ctx.beginPath();
      ctx.moveTo(sx(0), padT + ph);
      for (let i = 0; i < s.length; i++) ctx.lineTo(sx(s[i].distM), sy(s[i].saproliteBottomASL));
      ctx.lineTo(sx(transect.totalDistM), padT + ph);
      ctx.closePath(); ctx.fill();

      // Saprolite / weathered granite-gneiss regolith
      ctx.fillStyle = '#6f5544';
      ctx.beginPath();
      ctx.moveTo(sx(0), sy(s[0].saproliteBottomASL));
      for (let i = 0; i < s.length; i++) ctx.lineTo(sx(s[i].distM), sy(s[i].topsoilBottomASL));
      for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(sx(s[i].distM), sy(s[i].saproliteBottomASL));
      ctx.closePath(); ctx.fill();

      // Topsoil colored by geological unit along transect
      for (let i = 0; i < s.length - 1; i++) {
        const c = s[i].geoColor;
        ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.beginPath();
        ctx.moveTo(sx(s[i].distM), sy(s[i].topsoilBottomASL));
        ctx.lineTo(sx(s[i].distM), sy(s[i].groundASL));
        ctx.lineTo(sx(s[i + 1].distM), sy(s[i + 1].groundASL));
        ctx.lineTo(sx(s[i + 1].distM), sy(s[i + 1].topsoilBottomASL));
        ctx.closePath(); ctx.fill();
      }

      // Canopy strata above ground
      ctx.fillStyle = 'rgba(64, 178, 92, 0.38)';
      ctx.beginPath();
      ctx.moveTo(sx(0), sy(s[0].groundASL));
      for (let i = 0; i < s.length; i++) ctx.lineTo(sx(s[i].distM), sy(s[i].canopyTopASL));
      for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(sx(s[i].distM), sy(s[i].groundASL));
      ctx.closePath(); ctx.fill();

      // Seasonal water table dashed blue line
      ctx.strokeStyle = '#5da9f6';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      s.forEach((p, idx) => { if (idx === 0) ctx.moveTo(sx(p.distM), sy(p.waterTableASL)); else ctx.lineTo(sx(p.distM), sy(p.waterTableASL)); });
      ctx.stroke();
      ctx.setLineDash([]);

      // Ground surface line
      ctx.strokeStyle = '#ffd98a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      s.forEach((p, idx) => { if (idx === 0) ctx.moveTo(sx(p.distM), sy(p.groundASL)); else ctx.lineTo(sx(p.distM), sy(p.groundASL)); });
      ctx.stroke();

      const geoTitle = t
        ? t('chart_geo_title', { dist: Math.round(transect.totalDistM) })
        : `GEOLOGICAL CROSS-SECTION A→B (${Math.round(transect.totalDistM)} m) · Canopy / Topsoil / Saprolite / Bedrock / Water Table [Modeled]`;
      drawAxes(ctx, w, h, padL, padT, pw, ph, minE, maxE, transect.totalDistM, geoTitle);
    }
  }

  function drawAxes(ctx2, w, h, padL, padT, pw, ph, minE, maxE, distM, title) {
    ctx2.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(padL, padT, pw, ph);
    ctx2.fillStyle = '#c8d6cc';
    ctx2.font = '700 10px ui-monospace, Consolas, monospace';
    ctx2.fillText(title, padL, 12);
    ctx2.fillStyle = '#92a599';
    ctx2.fillText(`${Math.round(maxE)}m`, 6, padT + 9);
    ctx2.fillText(`${Math.round(minE)}m`, 6, padT + ph);
    ctx2.fillText('0 m', padL, h - 5);
    ctx2.fillText(`${Math.round(distM)} m`, padL + pw - 42, h - 5);
  }

  return { draw };
}
