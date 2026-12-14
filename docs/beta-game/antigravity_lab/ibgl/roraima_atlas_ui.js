/* ibgl/roraima_atlas_ui.js — Interactive Statewide Roraima Atlas Picker Modal
   Allows selecting ANY point across all 15 municipalities (224,300 km²) via interactive map,
   search across communities/villages, municipality chips, natural landmarks, GPS, or Macro 3D view. */

import {
  RORAIMA_BBOX,
  RORAIMA_CENTER,
  RORAIMA_MUNICIPALITIES,
  RORAIMA_LANDMARKS,
  loadStateAssets,
  loadStatePassives,
  extractPassivesForSector,
  findMunicipalityAt,
  sampleStateElevationAt,
  searchRoraimaPlaces,
  decodeDeltaPolyline,
  clampToRoraima,
  isInsideRoraimaBbox
} from './roraima_state.js';
import { RORAIMA_SECTORS } from './terrain_synth.js';
import { latLonToUtmMgrs } from './geo_baliza.js';
import { createCanvasGestureController } from './mobile_touch.js';

function ensureStyles() {
  if (document.getElementById('rrAtlasStyles')) return;
  const st = document.createElement('style');
  st.id = 'rrAtlasStyles';
  st.textContent = `
    #rrAtlasModal {
      position: fixed; inset: 0; z-index: 120; background: rgba(4, 8, 6, 0.88);
      display: flex; align-items: center; justify-content: center; padding: 10px;
    }
    #rrAtlasModal.hidden { display: none; }
    .rra-card {
      width: min(1060px, 100%); height: min(700px, 95dvh);
      background: #0e1511; border: 1px solid rgba(62, 242, 200, 0.55);
      border-radius: 10px; display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 18px 48px rgba(0,0,0,0.75); color: #e8efe9;
      font: 12px/1.35 system-ui, -apple-system, Segoe UI, sans-serif;
    }
    .rra-card input[type="text"] {
      background: #0b120e; color: #e8efe9; border: 1px solid rgba(108,178,134,0.38);
      border-radius: 6px; padding: 6px 8px; outline: none; font: inherit;
    }
    .rra-card input[type="text"]:focus { border-color: #3ef2c8; }
    .rra-card input[type="text"]::placeholder { color: #8ea396; opacity: 1; }
    .rra-card button {
      background: #14201a; color: #e8efe9; border: 1px solid rgba(108,178,134,0.34);
      border-radius: 6px; padding: 5px 9px; font: 600 11.5px system-ui, sans-serif; cursor: pointer;
    }
    .rra-hdr {
      display: flex; align-items: center; gap: 6px; padding: 6px 10px;
      background: #0a100d; border-bottom: 1px solid rgba(108,178,134,0.28); flex-wrap: wrap;
    }
    .rra-title { font: 800 12px ui-monospace, Consolas, monospace; color: #3ef2c8; }
    .rra-body {
      flex: 1; min-height: 0; position: relative; display: grid; grid-template-columns: 1.12fr 0.95fr;
    }
    .rra-map-col {
      position: relative; background: #050907; border-right: 1px solid rgba(108,178,134,0.25);
      display: flex; flex-direction: column; min-height: 0;
    }
    .rra-canvas-wrap { flex: 1; position: relative; min-height: 0; overflow: hidden; }
    #rraCanvas { width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; }
    #rraCanvas:active { cursor: grabbing; }
    .rra-map-fabs {
      position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
      display: flex; flex-direction: column; gap: 6px; z-index: 6;
    }
    .rra-fab {
      width: 36px !important; height: 36px !important; padding: 0 !important;
      display: flex; align-items: center; justify-content: center;
      border-radius: 9px !important; background: rgba(14, 21, 17, 0.88) !important;
      border: 1px solid rgba(108, 178, 134, 0.45) !important; color: #e8efe9 !important;
      font: 700 17px/1 system-ui, sans-serif !important; box-shadow: 0 3px 10px rgba(0,0,0,0.45);
    }
    .rra-flt-toggle {
      position: absolute; left: 10px; top: 10px; z-index: 6; display: none;
      background: rgba(14, 21, 17, 0.9) !important; border: 1px solid rgba(62, 242, 200, 0.5) !important;
      color: #84f5b4 !important; font-weight: 700 !important; padding: 6px 10px !important;
    }
    .rra-drawer-btn { display: none; }
    .rra-drawer-back { display: none; margin-bottom: 4px; align-self: flex-start; }
    .rra-map-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 6px 10px; background: #0c1310; border-top: 1px solid rgba(108,178,134,0.24);
      font: 11px ui-monospace, Consolas, monospace;
    }
    .rra-side {
      display: flex; flex-direction: column; gap: 8px; padding: 10px; overflow-y: auto; min-height: 0;
      background: #0e1511;
    }
    .rra-sec { font: 700 10px ui-monospace, Consolas, monospace; color: #f0b857; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 2px; }
    .rra-row { display: flex; gap: 5px; flex-wrap: wrap; }
    .rra-chip {
      padding: 4px 7px; font-size: 11px; border-radius: 5px;
      background: #16201a; border: 1px solid rgba(108,178,134,0.28); color: #e8efe9; cursor: pointer;
    }
    .rra-chip:hover { border-color: #f0b857; }
    .rra-chip.hd { border-color: rgba(74, 214, 135, 0.55); color: #84f5b4; }
    .rra-list {
      display: flex; flex-direction: column; gap: 3px; max-height: 150px; overflow-y: auto;
      background: #0a100d; border: 1px solid rgba(108,178,134,0.22); border-radius: 6px; padding: 4px;
    }
    .rra-item {
      display: flex; justify-content: space-between; align-items: center; text-align: left;
      width: 100%; background: transparent !important; border: none !important; color: #e8efe9;
      padding: 5px 6px !important; border-radius: 4px; cursor: pointer;
    }
    .rra-item:hover { background: #1a2d22 !important; }
    .rra-item small { color: #8ea396; font-size: 10px; }
    .rra-primary {
      background: linear-gradient(135deg, #217a49, #3ab56d) !important; border: 1px solid #84f5b4 !important;
      color: #fff !important; font-weight: 800 !important; padding: 6px 11px !important; border-radius: 6px; cursor: pointer;
    }
    .rra-fps-btn {
      background: linear-gradient(135deg, #b83b1e, #e86b2a) !important; border: 1px solid #ffba82 !important;
      color: #fff !important; font-weight: 800 !important; padding: 6px 11px !important; border-radius: 6px; cursor: pointer;
    }
    .rra-flt-bar {
      display: flex; flex-wrap: wrap; gap: 5px; padding: 5px 8px;
      background: #0a100d; border-bottom: 1px solid rgba(108,178,134,0.22);
      font-size: 10.5px;
    }
    .rra-flt {
      display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px;
      border-radius: 4px; background: #141f19; border: 1px solid rgba(108,178,134,0.25); cursor: pointer;
    }
    .rra-pass-box {
      padding: 6px 8px; border-radius: 6px; background: #131c17; border: 1px solid rgba(255,140,80,0.4);
      font: 11px/1.35 ui-monospace, Consolas, monospace; color: #ffd4b0;
    }
    @media (max-width: 920px), (max-height: 540px) {
      #rrAtlasModal { padding: 0; }
      .rra-card { width: 100vw; height: 100dvh; border-radius: 0; border: none; }
      .rra-title { font-size: 11px; }
      .rra-body { display: block; position: relative; }
      .rra-map-col { position: absolute; inset: 0; border-right: none; }
      .rra-flt-toggle { display: inline-flex; align-items: center; gap: 4px; }
      .rra-drawer-btn { display: inline-flex; align-items: center; gap: 4px; border-color: #3ef2c8 !important; color: #84f5b4 !important; }
      .rra-flt-bar {
        display: none; position: absolute; left: 10px; top: 48px; z-index: 7; max-width: min(320px, 86vw);
        background: rgba(10, 16, 13, 0.96); border: 1px solid rgba(62, 242, 200, 0.45);
        border-radius: 8px; padding: 8px; box-shadow: 0 10px 28px rgba(0,0,0,0.7);
      }
      .rra-flt-bar.open { display: flex; }
      .rra-side {
        display: none; position: absolute; inset: 0; z-index: 10;
        padding: 10px 12px 18px; background: rgba(12, 19, 16, 0.98);
      }
      .rra-side.open { display: flex; }
      .rra-drawer-back { display: inline-flex; }
      .rra-map-bar { padding: 5px 8px; gap: 6px; }
    }
  `;
  document.head.appendChild(st);
}

export function createRoraimaAtlasModal({ onSelectMacro, onSelectBundled, onSelectPoint, onInvestigateFps }) {
  ensureStyles();

  const modal = document.createElement('div');
  modal.id = 'rrAtlasModal';
  modal.className = 'hidden';
  modal.innerHTML = `
    <div class="rra-card">
      <div class="rra-hdr">
        <span class="rra-title">🗺 ATLAS DE RORAIMA · 15 MUNICÍPIOS</span>
        <div style="margin-left:auto;display:flex;gap:5px;flex-wrap:wrap">
          <button id="rraBtnDrawer" type="button" class="rra-drawer-btn">🔍 Buscar / Lista</button>
          <button id="rraBtnMacro" type="button" style="border-color:#f0b857;color:#ffd98a;font-weight:700">🏔 Macro 3D</button>
          <button id="rraBtnClose" type="button">✕ Fechar</button>
        </div>
      </div>
      <div class="rra-body">
        <div class="rra-map-col">
          <div id="rraFltBar" class="rra-flt-bar">
            <label class="rra-flt"><input type="checkbox" data-flt="inpe" checked> <span style="color:#ff5238">● INPE</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="queim" checked> <span style="color:#ff9442">● Cicatrizes</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="deter" checked> <span style="color:#eb66ff">● DETER</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="prodes"> <span style="color:#d69d46">● PRODES</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="calor" checked> <span style="color:#ffea54">● Focos</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="ti" checked> <span style="color:#3ef2c8">▢ Terras Ind.</span></label>
          </div>
          <div class="rra-canvas-wrap">
            <canvas id="rraCanvas"></canvas>
            <button id="rraBtnFilters" type="button" class="rra-flt-toggle">🎛 Filtros</button>
            <div class="rra-map-fabs">
              <button id="rraBtnZoomIn" type="button" class="rra-fab" title="Aproximar (+)">+</button>
              <button id="rraBtnZoomOut" type="button" class="rra-fab" title="Afastar (-)">−</button>
              <button id="rraBtnZoomReset" type="button" class="rra-fab" title="Enquadrar Roraima inteira">⌖</button>
            </div>
          </div>
          <div class="rra-map-bar">
            <div style="flex:1;min-width:170px">
              <div id="rraInfo" style="color:#ffd98a">Boa Vista · 2.8208, -60.6720</div>
              <div id="rraPassInfo" style="font-size:10px;color:#ffb48a">Carregando passivos…</div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              <button id="rraBtnLoadHere" type="button" class="rra-primary">🔎 Zoom 4×4 km</button>
              <button id="rraBtnDropFps" type="button" class="rra-fps-btn">🎮 Investigar no FPS</button>
            </div>
          </div>
        </div>
        <div id="rraSideDrawer" class="rra-side">
          <button id="rraBtnDrawerBack" type="button" class="rra-drawer-back">← Voltar ao Mapa</button>
          <div id="rraPassDossier" class="rra-pass-box">Clique no mapa ou escolha um passivo abaixo para inspecionar hectares queimados, alertas DETER e ameaças.</div>
          <div class="rra-sec">🔥 Maiores Passivos em Roraima (Clique p/ Investigar)</div>
          <div id="rraTopPassives" class="rra-list" style="max-height:110px"></div>

          <div class="rra-sec">Buscar Município, Comunidade, Serra ou Rio</div>
          <div style="display:flex;gap:5px">
            <input id="rraSearch" type="text" placeholder="Ex: Tepequém, Pacaraima, Surucucu, Caroebe…" style="flex:1;padding:5px 8px">
            <button id="rraBtnGps" type="button" title="Usar GPS do dispositivo">📍 Meu GPS</button>
          </div>
          <div id="rraResults" class="rra-list"></div>

          <div class="rra-sec">Setores HD Locais (CBERS 2m / Copernicus)</div>
          <div id="rraHdChips" class="rra-row"></div>

          <div class="rra-sec">15 Municípios de Roraima</div>
          <div id="rraMunChips" class="rra-row"></div>

          <div class="rra-sec">Marcos Naturais &amp; Fronteiras</div>
          <div id="rraLmChips" class="rra-row"></div>

          <div class="rra-sec">Coordenadas Manuais (WGS84)</div>
          <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
            <input id="rraInLat" type="text" value="2.8208" style="width:92px" aria-label="Latitude">
            <input id="rraInLon" type="text" value="-60.6720" style="width:96px" aria-label="Longitude">
            <button id="rraBtnGoCoord" type="button">Ir para Coord</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const $m = (id) => modal.querySelector('#' + id);
  const canvas = $m('rraCanvas');
  const ctx = canvas.getContext('2d');
  let assets = null;
  let passivesData = null;
  let selected = { lat: 2.8208, lon: -60.6720, name: 'Boa Vista' };
  let activeMarker = null;
  let lastSectorPassives = null;
  const filters = { inpe: true, queim: true, deter: true, prodes: false, calor: true, ti: true };
  const view = { zoom: 1, cx: RORAIMA_CENTER.lon, cy: RORAIMA_CENTER.lat };

  function clampView() {
    const [W, S, E, N] = RORAIMA_BBOX;
    view.zoom = Math.max(1, Math.min(16, view.zoom));
    if (view.zoom <= 1.02) {
      view.zoom = 1;
      view.cx = RORAIMA_CENTER.lon;
      view.cy = RORAIMA_CENTER.lat;
    } else {
      view.cx = Math.max(W, Math.min(E, view.cx));
      view.cy = Math.max(S, Math.min(N, view.cy));
    }
  }

  function renderTopPassives() {
    const el = $m('rraTopPassives');
    if (!el) return;
    el.innerHTML = '';
    if (!passivesData || !Array.isArray(passivesData.inpe) || !passivesData.inpe.length) {
      el.innerHTML = '<div style="padding:5px;color:#8ea396">Sem eventos INPE carregados.</div>';
      return;
    }
    const sorted = passivesData.inpe
      .filter((e) => e && Array.isArray(e.r) && e.r[0] && e.r[0].length >= 6)
      .slice()
      .sort((a, b) => (b.ha || 0) - (a.ha || 0))
      .slice(0, 10);
    sorted.forEach((ev) => {
      const ring = ev.r[0];
      let slon = 0, slat = 0, n = Math.floor(ring.length / 2);
      for (let k = 0; k + 1 < ring.length; k += 2) { slon += ring[k]; slat += ring[k + 1]; }
      const lat = slat / Math.max(1, n), lon = slon / Math.max(1, n);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rra-item';
      b.innerHTML = `<span style="color:#ffb48a">🔥 ${ev.m || 'Roraima'} · ${ev.ti || 'Incêndio'}</span><small>${Math.round(ev.ha || 0)} ha (${ev.a || ''})</small>`;
      b.onclick = () => selectPoint(lat, lon, `${ev.m || ''} (${ev.ti || 'Passivo'})`, false);
      el.appendChild(b);
    });
  }

  function renderChips() {
    const hdWrap = $m('rraHdChips');
    hdWrap.innerHTML = '';
    RORAIMA_SECTORS.forEach((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rra-chip hd';
      b.textContent = `${s.name.split(' (')[0]} (${s.id})`;
      b.onclick = () => {
        close();
        onSelectBundled?.(s);
      };
      hdWrap.appendChild(b);
    });

    const munWrap = $m('rraMunChips');
    munWrap.innerHTML = '';
    RORAIMA_MUNICIPALITIES.forEach((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rra-chip';
      b.textContent = m.name;
      b.title = `${m.biome} — ${m.desc}`;
      b.onclick = () => selectPoint(m.lat, m.lon, m.name, true);
      munWrap.appendChild(b);
    });

    const lmWrap = $m('rraLmChips');
    lmWrap.innerHTML = '';
    RORAIMA_LANDMARKS.forEach((lm) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rra-chip';
      b.textContent = lm.name.split(' (')[0];
      b.title = `${lm.name} (${lm.mun})`;
      b.onclick = () => selectPoint(lm.lat, lm.lon, lm.name.split(' (')[0], true);
      lmWrap.appendChild(b);
    });
  }

  function renderSearchList() {
    const listEl = $m('rraResults');
    const q = $m('rraSearch').value;
    const rows = searchRoraimaPlaces(q, assets?.lugares || [], RORAIMA_MUNICIPALITIES, RORAIMA_LANDMARKS, 30);
    listEl.innerHTML = '';
    if (!rows.length) {
      listEl.innerHTML = '<div style="padding:6px;color:#8ea396">Nenhum local encontrado com esse nome.</div>';
      return;
    }
    rows.forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rra-item';
      b.innerHTML = `<span>${item.name}</span><small>${item.sub}</small>`;
      b.onclick = () => selectPoint(item.lat, item.lon, item.name, true);
      listEl.appendChild(b);
    });
  }

  function getMapRect(cw, ch) {
    const [W, S, E, N] = RORAIMA_BBOX;
    const baseScale = Math.min((cw - 16) / (E - W), (ch - 16) / (N - S));
    const pxPerDeg = baseScale * view.zoom;
    return { cw, ch, pxPerDeg, cx: view.cx, cy: view.cy, bbox: RORAIMA_BBOX };
  }

  function geoToCanvas(lon, lat, r) {
    return [r.cw * 0.5 + (lon - r.cx) * r.pxPerDeg, r.ch * 0.5 + (r.cy - lat) * r.pxPerDeg];
  }

  function canvasToGeo(px, py, r) {
    return [r.cx + (px - r.cw * 0.5) / r.pxPerDeg, r.cy - (py - r.ch * 0.5) / r.pxPerDeg];
  }

  function panByCss(dx, dy) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const mr = getMapRect(Math.max(180, rect.width * dpr), Math.max(180, rect.height * dpr));
    view.cx -= (dx * dpr) / mr.pxPerDeg;
    view.cy += (dy * dpr) / mr.pxPerDeg;
    clampView();
    drawMap();
  }

  function zoomAtClient(factor, clientX = null, clientY = null) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.max(180, Math.round(rect.width * dpr));
    const ch = Math.max(180, Math.round(rect.height * dpr));
    const px = clientX != null ? (clientX - rect.left) * dpr : cw * 0.5;
    const py = clientY != null ? (clientY - rect.top) * dpr : ch * 0.5;
    const before = getMapRect(cw, ch);
    const [glon, glat] = canvasToGeo(px, py, before);
    view.zoom = Math.max(1, Math.min(16, view.zoom * factor));
    const [W, S, E, N] = RORAIMA_BBOX;
    const newPxPerDeg = Math.min((cw - 16) / (E - W), (ch - 16) / (N - S)) * view.zoom;
    view.cx = glon - (px - cw * 0.5) / newPxPerDeg;
    view.cy = glat + (py - ch * 0.5) / newPxPerDeg;
    clampView();
    drawMap();
  }

  function drawMap() {
    if (modal.classList.contains('hidden')) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.max(180, Math.round(rect.width * dpr));
    const ch = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.fillStyle = '#050907';
    ctx.fillRect(0, 0, cw, ch);

    const mr = getMapRect(cw, ch);
    if (assets?.satImg) {
      const [W0, S0, E0, N0] = RORAIMA_BBOX;
      const [sx0, sy0] = geoToCanvas(W0, N0, mr);
      const [sx1, sy1] = geoToCanvas(E0, S0, mr);
      ctx.drawImage(assets.satImg, sx0, sy0, sx1 - sx0, sy1 - sy0);
    }

    // Major rivers
    if (assets?.riosJson?.lines) {
      const [ox, oy] = assets.riosJson.origin;
      const q = assets.riosJson.q || 10000;
      ctx.strokeStyle = 'rgba(93, 185, 255, 0.52)';
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      for (let i = 0; i < assets.riosJson.lines.length; i++) {
        const l = assets.riosJson.lines[i];
        if (!l[0]) continue;
        const pts = decodeDeltaPolyline(ox, oy, q, l.slice(2));
        for (let k = 0; k < pts.length; k += 2) {
          const [px, py] = geoToCanvas(pts[k][0], pts[k][1], mr);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    }

    // 15 Municipality borders
    if (assets?.muns) {
      ctx.strokeStyle = 'rgba(132, 245, 180, 0.65)';
      ctx.lineWidth = 1.15 * dpr;
      ctx.beginPath();
      assets.muns.forEach((m) => {
        const r = m.r || [];
        for (let k = 0; k + 1 < r.length; k += 2) {
          const [px, py] = geoToCanvas(r[k], r[k + 1], mr);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
      });
      ctx.stroke();
    }

    // Environmental Passives Overlay (TI, PRODES, DETER, Queimadas, INPE, Hotspots)
    if (passivesData) {
      const drawPolyLayer = (list, fill, stroke, lineW) => {
        if (!Array.isArray(list) || !list.length) return;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const rList = Array.isArray(list[i]?.r) ? list[i].r : [];
          for (let r = 0; r < rList.length; r++) {
            const rg = rList[r];
            if (!Array.isArray(rg) || rg.length < 6) continue;
            for (let k = 0; k + 1 < rg.length; k += 2) {
              const [px, py] = geoToCanvas(rg[k], rg[k + 1], mr);
              if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
          }
        }
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineW * dpr; ctx.stroke(); }
      };
      if (filters.ti) drawPolyLayer(passivesData.ti, 'rgba(62, 242, 200, 0.08)', 'rgba(62, 242, 200, 0.52)', 0.9);
      if (filters.prodes) drawPolyLayer(passivesData.prodes, 'rgba(214, 152, 62, 0.24)', null, 0.7);
      if (filters.deter) drawPolyLayer(passivesData.deter, 'rgba(220, 76, 214, 0.32)', 'rgba(245, 136, 242, 0.58)', 0.75);
      if (filters.queim) drawPolyLayer(passivesData.queim, 'rgba(235, 114, 46, 0.34)', 'rgba(248, 156, 78, 0.58)', 0.75);
      if (filters.inpe) drawPolyLayer(passivesData.inpe, 'rgba(240, 66, 44, 0.40)', 'rgba(255, 174, 88, 0.66)', 0.9);
      if (filters.calor && Array.isArray(passivesData.calor)) {
        const dotR = Math.max(1.0, 1.25 * dpr);
        ctx.fillStyle = 'rgba(255, 172, 58, 0.68)';
        ctx.strokeStyle = 'rgba(204, 46, 26, 0.48)';
        ctx.lineWidth = 0.5 * dpr;
        for (let i = 0; i < passivesData.calor.length; i++) {
          const c = passivesData.calor[i];
          if (!Array.isArray(c) || c.length < 2) continue;
          const [px, py] = geoToCanvas(c[0], c[1], mr);
          ctx.beginPath(); ctx.arc(px, py, dotR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    }

    // Municipality seat dots + collision-avoided labels (Boa Vista prioritized)
    const fs = Math.round(9.5 * dpr);
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    const placed = [];
    const orderedMuns = RORAIMA_MUNICIPALITIES.slice().sort((a, b) => (a.name === 'Boa Vista' ? -1 : b.name === 'Boa Vista' ? 1 : 0));
    orderedMuns.forEach((m) => {
      const [px, py] = geoToCanvas(m.lon, m.lat, mr);
      if (px < -10 || px > cw + 10 || py < -10 || py > ch + 10) return;
      ctx.fillStyle = '#08100c';
      ctx.beginPath(); ctx.arc(px, py, 3.8 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = m.name === 'Boa Vista' ? '#3ef2c8' : '#f0b857';
      ctx.beginPath(); ctx.arc(px, py, 2.5 * dpr, 0, Math.PI * 2); ctx.fill();

      const tw = ctx.measureText(m.name).width + 8 * dpr;
      const th = 14 * dpr;
      const lx = px + 5 * dpr;
      const ly = py - th * 0.5;
      const overlaps = placed.some((b) => !(lx + tw + 4 < b[0] || lx - 4 > b[2] || ly + th + 3 < b[1] || ly - 3 > b[3]));
      if (!overlaps) {
        placed.push([lx, ly, lx + tw, ly + th]);
        ctx.fillStyle = 'rgba(6, 10, 8, 0.72)';
        ctx.fillRect(lx - 2 * dpr, ly, tw, th);
        ctx.fillStyle = m.name === 'Boa Vista' ? '#84f5b4' : 'rgba(255,255,255,0.92)';
        ctx.fillText(m.name, lx + 2 * dpr, py + 3 * dpr);
      }
    });

    // HD Sector markers
    RORAIMA_SECTORS.forEach((s) => {
      const [px, py] = geoToCanvas(s.lon, s.lat, mr);
      ctx.strokeStyle = '#3ef2c8';
      ctx.lineWidth = 1.4 * dpr;
      ctx.strokeRect(px - 4 * dpr, py - 4 * dpr, 8 * dpr, 8 * dpr);
    });

    // Current active sector marker
    if (activeMarker) {
      const [ax, ay] = geoToCanvas(activeMarker.lon, activeMarker.lat, mr);
      ctx.strokeStyle = '#5da9f6';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath(); ctx.arc(ax, ay, 8 * dpr, 0, Math.PI * 2); ctx.stroke();
    }

    // Selected point crosshair
    const [sx, sy] = geoToCanvas(selected.lon, selected.lat, mr);
    ctx.strokeStyle = '#ff6b4a';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.arc(sx, sy, 7 * dpr, 0, Math.PI * 2);
    ctx.moveTo(sx - 12 * dpr, sy); ctx.lineTo(sx + 12 * dpr, sy);
    ctx.moveTo(sx, sy - 12 * dpr); ctx.lineTo(sx, sy + 12 * dpr);
    ctx.stroke();
  }

  function updateReadout() {
    const mun = findMunicipalityAt(selected.lat, selected.lon, assets?.muns);
    const elev = assets ? Math.round(sampleStateElevationAt(assets, selected.lat, selected.lon)) : '--';
    const mgrs = latLonToUtmMgrs(selected.lat, selected.lon).mgrs;
    const prefix = selected.name ? `${selected.name} (${mun})` : mun;
    $m('rraInfo').textContent = `${prefix} · ${mgrs} · Elev ~${elev}m`;
    $m('rraInLat').value = selected.lat.toFixed(4);
    $m('rraInLon').value = selected.lon.toFixed(4);

    if (passivesData) {
      lastSectorPassives = extractPassivesForSector(passivesData, selected.lat, selected.lon, 4000);
      const s = lastSectorPassives.summary;
      const tiTxt = s.tiNames.length ? ` · TI: ${s.tiNames.join(', ')}` : '';
      $m('rraPassInfo').textContent = `Queimada: ${s.totalQueimadaHa} ha · DETER: ${s.deterCount} · PRODES: ${s.prodesCount} · Focos: ${s.hotspotCount}${tiTxt}`;
      $m('rraPassDossier').innerHTML =
        `<strong>📍 Dossiê 4×4 km — ${mun}</strong> (${s.threatLevel} · ~${s.enemyCountEst} hostis)<br>` +
        `🔥 Área queimada: <strong>${s.totalQueimadaHa} ha</strong> (${s.inpeCount} INPE, ${s.queimCount} cicatrizes) · ` +
        `🟣 DETER: <strong>${s.deterCount}</strong> (${s.deterHa} ha) · 🟤 PRODES: <strong>${s.prodesCount}</strong> · ` +
        `⚡ Focos ativos: <strong>${s.hotspotCount}</strong>` +
        (s.tiNames.length ? `<br>🛡 Terra Indígena: <strong>${s.tiNames.join(', ')}</strong>` : '');
    }
  }

  function selectPoint(lat, lon, name = '', launchImmediately = false) {
    const pt = clampToRoraima(lat, lon);
    selected = { lat: pt.lat, lon: pt.lon, name };
    if (launchImmediately && view.zoom <= 1.1) {
      view.cx = pt.lon;
      view.cy = pt.lat;
    }
    updateReadout();
    drawMap();
    $m('rraSideDrawer')?.classList.remove('open');
    if (launchImmediately) {
      close();
      onSelectPoint?.({ lat: pt.lat, lon: pt.lon, name });
    }
  }

  const atlasGestures = createCanvasGestureController({
    isMapMode: () => true,
    onPan: (dx, dy) => panByCss(dx, dy),
    onLook: (dx, dy) => panByCss(dx, dy),
    onPinch: (_dd, ratio) => zoomAtClient(ratio),
    onDoubleTap: (clientX, clientY) => zoomAtClient(1.85, clientX, clientY),
    onTap: (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const mr = getMapRect(canvas.width, canvas.height);
      const px = (clientX - rect.left) * dpr;
      const py = (clientY - rect.top) * dpr;
      const [lon, lat] = canvasToGeo(px, py, mr);
      selectPoint(lat, lon, '', false);
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    atlasGestures.pointerDown(e);
  });
  canvas.addEventListener('pointermove', (e) => atlasGestures.pointerMove(e));
  canvas.addEventListener('pointerup', (e) => {
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    atlasGestures.pointerUp(e);
  });
  canvas.addEventListener('pointercancel', (e) => atlasGestures.pointerCancel(e));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    zoomAtClient(factor, e.clientX, e.clientY);
  }, { passive: false });

  $m('rraBtnZoomIn').onclick = () => zoomAtClient(1.45);
  $m('rraBtnZoomOut').onclick = () => zoomAtClient(1 / 1.45);
  $m('rraBtnZoomReset').onclick = () => {
    view.zoom = 1;
    view.cx = RORAIMA_CENTER.lon;
    view.cy = RORAIMA_CENTER.lat;
    drawMap();
  };
  $m('rraBtnFilters').onclick = () => $m('rraFltBar').classList.toggle('open');
  $m('rraBtnDrawer').onclick = () => $m('rraSideDrawer').classList.toggle('open');
  $m('rraBtnDrawerBack').onclick = () => $m('rraSideDrawer').classList.remove('open');

  modal.querySelectorAll('[data-flt]').forEach((chk) => {
    chk.addEventListener('change', () => {
      filters[chk.dataset.flt] = chk.checked;
      drawMap();
    });
  });
  $m('rraBtnClose').onclick = close;
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  $m('rraSearch').addEventListener('input', renderSearchList);
  $m('rraBtnLoadHere').onclick = () => {
    close();
    onSelectPoint?.({ lat: selected.lat, lon: selected.lon, name: selected.name });
  };
  $m('rraBtnDropFps').onclick = () => {
    const mun = findMunicipalityAt(selected.lat, selected.lon, assets?.muns);
    close();
    if (onInvestigateFps) {
      onInvestigateFps({
        lat: selected.lat,
        lon: selected.lon,
        name: selected.name || mun,
        mun,
        summary: lastSectorPassives?.summary || null
      });
    } else {
      onSelectPoint?.({ lat: selected.lat, lon: selected.lon, name: selected.name });
    }
  };
  $m('rraBtnMacro').onclick = () => {
    close();
    onSelectMacro?.();
  };
  $m('rraBtnGoCoord').onclick = () => {
    const la = parseFloat($m('rraInLat').value);
    const lo = parseFloat($m('rraInLon').value);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return;
    selectPoint(la, lo, '', true);
  };
  $m('rraBtnGps').onclick = () => {
    if (!navigator.geolocation) {
      $m('rraInfo').textContent = 'GPS indisponível neste navegador.';
      return;
    }
    $m('rraInfo').textContent = 'Obtendo posição GPS…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!isInsideRoraimaBbox(latitude, longitude)) {
          $m('rraInfo').textContent = `GPS fora de Roraima (${latitude.toFixed(2)}, ${longitude.toFixed(2)}). Escolha no mapa.`;
          return;
        }
        selectPoint(latitude, longitude, 'Meu GPS', true);
      },
      () => { $m('rraInfo').textContent = 'Não foi possível ler o GPS. Permita acesso ou toque no mapa.'; },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  async function open(currentPos = null) {
    modal.classList.remove('hidden');
    if (currentPos && Number.isFinite(currentPos.lat) && Number.isFinite(currentPos.lon)) {
      activeMarker = { lat: currentPos.lat, lon: currentPos.lon };
      selected = { lat: currentPos.lat, lon: currentPos.lon, name: currentPos.name || '' };
    }
    renderChips();
    try {
      const [loadedAssets, loadedPassives] = await Promise.all([
        loadStateAssets(),
        loadStatePassives().catch(() => null)
      ]);
      assets = loadedAssets;
      passivesData = loadedPassives;
    } catch (e) {
      $m('rraInfo').textContent = String(e.message || e);
    }
    renderTopPassives();
    renderSearchList();
    updateReadout();
    requestAnimationFrame(drawMap);
  }

  function close() {
    modal.classList.add('hidden');
  }

  window.addEventListener('resize', () => {
    if (!modal.classList.contains('hidden')) drawMap();
  });

  return {
    open,
    close,
    updateActiveMarker(lat, lon) {
      activeMarker = { lat, lon };
      if (!modal.classList.contains('hidden')) drawMap();
    }
  };
}
