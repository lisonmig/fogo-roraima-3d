/* ibgl/roraima_atlas_ui.js — Interactive Statewide Roraima Atlas Picker Modal
   Allows selecting ANY point across all 15 municipalities (224,300 km²) via interactive map,
   search across communities/villages, municipality chips, natural landmarks, GPS, or Macro 3D view. */

import {
  RORAIMA_BBOX,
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
      width: min(1040px, 100%); height: min(680px, 95dvh);
      background: #0e1511; border: 1px solid rgba(62, 242, 200, 0.55);
      border-radius: 10px; display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 18px 48px rgba(0,0,0,0.75); color: #e8efe9;
      font: 12px/1.35 system-ui, -apple-system, Segoe UI, sans-serif;
    }
    .rra-hdr {
      display: flex; align-items: center; gap: 8px; padding: 8px 12px;
      background: #0a100d; border-bottom: 1px solid rgba(108,178,134,0.28); flex-wrap: wrap;
    }
    .rra-title { font: 800 12.5px ui-monospace, Consolas, monospace; color: #3ef2c8; }
    .rra-body {
      flex: 1; min-height: 0; display: grid; grid-template-columns: 1.08fr 1fr;
    }
    .rra-map-col {
      position: relative; background: #050907; border-right: 1px solid rgba(108,178,134,0.25);
      display: flex; flex-direction: column; min-height: 0;
    }
    #rraCanvas { width: 100%; height: 100%; display: block; cursor: crosshair; touch-action: none; }
    .rra-map-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 7px 10px; background: #0c1310; border-top: 1px solid rgba(108,178,134,0.24);
      font: 11px ui-monospace, Consolas, monospace;
    }
    .rra-side {
      display: flex; flex-direction: column; gap: 8px; padding: 10px; overflow-y: auto; min-height: 0;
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
      width: 100%; background: transparent; border: none; color: #e8efe9; padding: 4px 6px; border-radius: 4px; cursor: pointer;
    }
    .rra-item:hover { background: #1a2d22; }
    .rra-item small { color: #8ea396; font-size: 10px; }
    .rra-primary {
      background: linear-gradient(135deg, #217a49, #3ab56d); border: 1px solid #84f5b4;
      color: #fff; font-weight: 800; padding: 6px 11px; border-radius: 6px; cursor: pointer;
    }
    .rra-fps-btn {
      background: linear-gradient(135deg, #b83b1e, #e86b2a); border: 1px solid #ffba82;
      color: #fff; font-weight: 800; padding: 6px 11px; border-radius: 6px; cursor: pointer;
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
    @media (max-width: 780px) {
      .rra-body { grid-template-columns: 1fr; grid-template-rows: 46% 54%; }
      .rra-map-col { border-right: none; border-bottom: 1px solid rgba(108,178,134,0.25); }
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
        <span class="rra-title">🗺 ATLAS DE RORAIMA · 15 MUNICÍPIOS (224.300 km²)</span>
        <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">
          <button id="rraBtnMacro" type="button" style="border-color:#f0b857;color:#ffd98a;font-weight:700">🏔 Estado Inteiro (Macro 3D)</button>
          <button id="rraBtnClose" type="button">✕ Fechar</button>
        </div>
      </div>
      <div class="rra-body">
        <div class="rra-map-col">
          <div class="rra-flt-bar">
            <label class="rra-flt"><input type="checkbox" data-flt="inpe" checked> <span style="color:#ff5238">● INPE</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="queim" checked> <span style="color:#ff9442">● Cicatrizes</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="deter" checked> <span style="color:#eb66ff">● DETER</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="prodes"> <span style="color:#d69d46">● PRODES</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="calor" checked> <span style="color:#ffea54">● Focos</span></label>
            <label class="rra-flt"><input type="checkbox" data-flt="ti" checked> <span style="color:#3ef2c8">▢ Terras Ind.</span></label>
          </div>
          <div style="flex:1;position:relative;min-height:0">
            <canvas id="rraCanvas"></canvas>
            <div style="position:absolute;top:6px;left:6px;background:rgba(7,11,9,0.82);padding:2px 7px;border-radius:4px;font:10px ui-monospace,monospace;color:#96cbff;pointer-events:none">
              Toque ou clique em qualquer passivo ou região de Roraima
            </div>
          </div>
          <div class="rra-map-bar">
            <div style="flex:1;min-width:190px">
              <div id="rraInfo" style="color:#ffd98a">Boa Vista · 2.8208, -60.6720</div>
              <div id="rraPassInfo" style="font-size:10px;color:#ffb48a">Carregando passivos…</div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              <button id="rraBtnLoadHere" type="button" class="rra-primary">🔎 Zoom 4×4 km</button>
              <button id="rraBtnDropFps" type="button" class="rra-fps-btn">🎮 Investigar no FPS</button>
            </div>
          </div>
        </div>
        <div class="rra-side">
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
    const aspect = (E - W) / (N - S);
    const pad = 12;
    let mw = cw - pad * 2;
    let mh = mw / aspect;
    if (mh > ch - pad * 2) {
      mh = ch - pad * 2;
      mw = mh * aspect;
    }
    return { x0: (cw - mw) * 0.5, y0: (ch - mh) * 0.5, w: mw, h: mh, bbox: RORAIMA_BBOX };
  }

  function geoToCanvas(lon, lat, r) {
    const [W, S, E, N] = r.bbox;
    return [r.x0 + ((lon - W) / (E - W)) * r.w, r.y0 + ((N - lat) / (N - S)) * r.h];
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
      ctx.drawImage(assets.satImg, mr.x0, mr.y0, mr.w, mr.h);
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
      if (filters.ti) drawPolyLayer(passivesData.ti, 'rgba(62, 242, 200, 0.14)', 'rgba(62, 242, 200, 0.72)', 1.1);
      if (filters.prodes) drawPolyLayer(passivesData.prodes, 'rgba(214, 152, 62, 0.40)', null, 0.8);
      if (filters.deter) drawPolyLayer(passivesData.deter, 'rgba(228, 76, 224, 0.55)', 'rgba(255, 136, 250, 0.85)', 0.9);
      if (filters.queim) drawPolyLayer(passivesData.queim, 'rgba(245, 118, 42, 0.55)', 'rgba(255, 166, 86, 0.85)', 0.9);
      if (filters.inpe) drawPolyLayer(passivesData.inpe, 'rgba(255, 58, 42, 0.65)', 'rgba(255, 198, 92, 0.92)', 1.2);
      if (filters.calor && Array.isArray(passivesData.calor)) {
        ctx.fillStyle = '#ffe954';
        ctx.strokeStyle = '#ff3824';
        ctx.lineWidth = 0.8 * dpr;
        for (let i = 0; i < passivesData.calor.length; i++) {
          const c = passivesData.calor[i];
          if (!Array.isArray(c) || c.length < 2) continue;
          const [px, py] = geoToCanvas(c[0], c[1], mr);
          ctx.beginPath(); ctx.arc(px, py, 2.2 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    }

    // Municipality seat dots
    ctx.font = `700 ${Math.round(8.5 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    RORAIMA_MUNICIPALITIES.forEach((m) => {
      const [px, py] = geoToCanvas(m.lon, m.lat, mr);
      ctx.fillStyle = '#08100c';
      ctx.beginPath(); ctx.arc(px, py, 3.8 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f0b857';
      ctx.beginPath(); ctx.arc(px, py, 2.4 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillText(m.name, px + 4 * dpr, py + 2.5 * dpr);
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
    updateReadout();
    drawMap();
    if (launchImmediately) {
      close();
      onSelectPoint?.({ lat: pt.lat, lon: pt.lon, name });
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const mr = getMapRect(canvas.width, canvas.height);
    const px = (e.clientX - rect.left) * dpr;
    const py = (e.clientY - rect.top) * dpr;
    const [W, S, E, N] = mr.bbox;
    const lon = W + ((px - mr.x0) / mr.w) * (E - W);
    const lat = N - ((py - mr.y0) / mr.h) * (N - S);
    selectPoint(lat, lon, '', false);
  });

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
