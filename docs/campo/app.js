/* app.js — Campo RR 3D (PWA offline-first, zero dependência externa) */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const DB_NOME = 'campo_rr_3d_db';
  const STORE_FILA = 'fila_fotos';
  const KEY_API = 'campo_rr_api';
  const KEY_CHAVE = 'campo_rr_chave';
  const KEY_HIST = 'campo_rr_hist';
  const MAX_BYTES_DIRETO = 7 * 1024 * 1024;
  const BBOX = { latMin: -1.5, latMax: 5.5, lonMin: -65.0, lonMax: -58.5 };

  const GRUPOS_CAT = {
    flora: [
      ['buritizal', '🌴 Buritizal / Vereda'],
      ['caimbe', '🌳 Caimbé / Murici'],
      ['lavrado', '🌾 Lavrado (campo)'],
      ['mata_galeria', '🌲 Mata / Floresta'],
      ['capoeira', '🌿 Capoeira / Regen.'],
      ['roca_pasto', '🚜 Roça / Pasto']
    ],
    agua: [
      ['rio_branco', '🌊 Rio Branco / Rio'],
      ['igarape', '💧 Igarapé'],
      ['lago', '🏞️ Lago / Lagoa'],
      ['praia_areia', '🏖️ Praia / Areia'],
      ['cachoeira', '💦 Cachoeira / Corr.'],
      ['varzea_alagado', '🌊 Várzea / Igapó']
    ],
    fauna: [
      ['aves', '🦜 Ave / Pássaro'],
      ['animais', '🐾 Animal / Mamífero'],
      ['repteis_anfibios', '🦎 Réptil / Anfíbio'],
      ['insetos', '🦋 Inseto / Aracnídeo']
    ],
    infra: [
      ['ponte', '🌉 Ponte'],
      ['estrada_br', '🛣️ Estrada / Vicinal'],
      ['urbano_praca', '🏙️ Urbano / Orla'],
      ['casa_sitio', '🏠 Casa / Sítio / Galpão'],
      ['monumento', '🗿 Monumento / Marco']
    ],
    fogo: [
      ['queimada_ativa', '🔥 Queimada ativa'],
      ['cicatriz_fogo', '🪵 Cicatriz pós-fogo'],
      ['fumaca_pluma', '💨 Fumaça / Pluma'],
      ['serra_morro', '⛰️ Serra / Tepequém'],
      ['laje_rocha', '🪨 Laje / Pedra'],
      ['solo_exposto', '🏜️ Solo exposto']
    ],
    diversos: [
      ['diversos', '📦 Diversos / Outro'],
      ['ceu_clima', '🌦️ Céu / Nuvens / Chuva'],
      ['cultura_placa', '🪧 Placa / Marco'],
      ['teste_campo', '🧪 Teste de campo']
    ]
  };
  const ROTULOS_CAT = {};
  Object.keys(GRUPOS_CAT).forEach((g) => GRUPOS_CAT[g].forEach(([id, rot]) => { ROTULOS_CAT[id] = rot; }));

  const estado = {
    grupoCat: 'flora',
    categoria: 'buritizal',
    agl: 1.7,
    gps: { lat: null, lon: null, precisao: null, ts: 0, erro: '' },
    orient: { yaw: null, pitch: -4, roll: 0, ativo: false },
    captura: null, // { blob, nome, url, tele }
    enviando: false,
    filaN: 0,
    watchId: null,
    stream: null
  };

  // ---- URL padrão inteligente do servidor
  function urlPadrao() {
    const salvo = localStorage.getItem(KEY_API);
    if (salvo) return salvo.replace(/\/+$/, '');
    const h = location.hostname;
    if (h === 'fogororaima.com.br' || h === 'www.fogororaima.com.br') {
      return 'https://campo.fogororaima.com.br';
    }
    if (h.endsWith('.ts.net') || h === 'campo.fogororaima.com.br' || location.port === '8780') {
      return location.origin;
    }
    return 'https://campo.fogororaima.com.br';
  }

  function apiBase() {
    return (localStorage.getItem(KEY_API) || urlPadrao()).replace(/\/+$/, '');
  }

  function chaveEnvio() {
    return (localStorage.getItem(KEY_CHAVE) || '').trim();
  }

  function toast(msg, erro) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'on' + (erro ? ' erro' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = ''; }, 3600);
  }

  function dentroRR(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) &&
      lat >= BBOX.latMin && lat <= BBOX.latMax &&
      lon >= BBOX.lonMin && lon <= BBOX.lonMax;
  }

  function rumoCardinal(deg) {
    const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  }

  // ---- IndexedDB (fila offline resiliente)
  function abrirDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NOME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_FILA)) {
          db.createObjectStore(STORE_FILA, { keyPath: 'localId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function filaListar() {
    const db = await abrirDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FILA, 'readonly');
      const req = tx.objectStore(STORE_FILA).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function filaSalvar(item) {
    const db = await abrirDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FILA, 'readwrite');
      tx.objectStore(STORE_FILA).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function filaRemover(localId) {
    const db = await abrirDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FILA, 'readwrite');
      tx.objectStore(STORE_FILA).delete(localId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ---- UI Telemetria e Status
  function atualizaTelemetriaUI() {
    const g = estado.gps;
    const tGps = $('tGps');
    if (g.lat !== null) {
      const acc = g.precisao != null ? `±${Math.round(g.precisao)}m` : 'ok';
      const emRR = dentroRR(g.lat, g.lon);
      tGps.textContent = emRR ? `GPS ${acc}` : `Fora RR (${acc})`;
      tGps.className = !emRR ? 'bad' : (g.precisao <= 25 ? 'ok' : 'warn');
      $('tCoord').textContent = `${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}`;
    } else if (g.erro) {
      tGps.textContent = g.erro;
      tGps.className = 'warn';
    } else {
      tGps.textContent = 'aguardando…';
      tGps.className = '';
    }

    const o = estado.orient;
    $('tYaw').textContent = o.yaw !== null ? `${Math.round(o.yaw)}° ${rumoCardinal(o.yaw)}` : '—°';
    $('tTilt').textContent = `${Math.round(o.pitch)}° / ${Math.round(o.roll)}°`;
    const hud = $('camHud');
    if (hud && estado.stream) {
      const yTxt = o.yaw !== null ? `${Math.round(o.yaw)}° ${rumoCardinal(o.yaw)}` : '—°';
      hud.textContent = `Yaw ${yTxt} · Pitch ${Math.round(o.pitch)}° · AGL ${estado.agl}m`;
    }

    const online = navigator.onLine;
    const p = $('pStatus');
    p.textContent = `${online ? '● Online' : '◌ Offline'} · Fila (${estado.filaN})`;
    p.className = 'pill' + (online && estado.filaN === 0 ? '' : ' off');
    $('bSinc').classList.toggle('oculto', estado.filaN === 0 || !online);
    if ($('bSincCard')) {
      $('bSincCard').classList.toggle('oculto', estado.filaN === 0);
      $('bSincCard').textContent = `↑ Enviar fila (${estado.filaN})`;
    }
  }

  // ---- Sensores (GPS + Bússola + Inclinação)
  function iniciarGPS() {
    if (!('geolocation' in navigator)) {
      estado.gps.erro = 'sem GPS';
      atualizaTelemetriaUI();
      return;
    }
    if (estado.watchId !== null) navigator.geolocation.clearWatch(estado.watchId);
    estado.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        estado.gps.lat = pos.coords.latitude;
        estado.gps.lon = pos.coords.longitude;
        estado.gps.precisao = pos.coords.accuracy;
        estado.gps.ts = Date.now();
        estado.gps.erro = '';
        atualizaTelemetriaUI();
      },
      (err) => {
        estado.gps.erro = err.code === 1 ? 'permissão GPS' : 'sinal fraco';
        atualizaTelemetriaUI();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  function tratarOrientacao(ev) {
    let heading = null;
    if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
      heading = ev.webkitCompassHeading;
    } else if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
      const angTela = (screen.orientation && screen.orientation.angle) || 0;
      heading = (360 - ev.alpha + angTela) % 360;
    }
    if (heading !== null) {
      estado.orient.yaw = ((heading % 360) + 360) % 360;
      estado.orient.ativo = true;
    }
    if (typeof ev.beta === 'number' && Number.isFinite(ev.beta)) {
      // Celular em pé mirando o horizonte: beta ~ 90° => pitch ~ 0°
      const pitch = Math.max(-85, Math.min(75, ev.beta - 90));
      estado.orient.pitch = pitch;
    }
    if (typeof ev.gamma === 'number' && Number.isFinite(ev.gamma)) {
      estado.orient.roll = Math.max(-90, Math.min(90, ev.gamma));
    }
    atualizaTelemetriaUI();
  }

  async function iniciarOrientacao(porGesto) {
    try {
      if (porGesto && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        await DeviceOrientationEvent.requestPermission();
      }
      window.removeEventListener('deviceorientationabsolute', tratarOrientacao);
      window.removeEventListener('deviceorientation', tratarOrientacao);
      window.addEventListener('deviceorientationabsolute', tratarOrientacao, true);
      window.addEventListener('deviceorientation', tratarOrientacao, true);
    } catch (_) {
      // Ignora em navegadores sem sensor
    }
  }

  // ---- Redimensionamento leve se foto > 7 MB (evita rejeição 413 no modo 64 MP)
  async function prepararImagem(file) {
    if (file.size <= MAX_BYTES_DIRETO) return file;
    const bmp = await createImageBitmap(file);
    const maxLado = 2400;
    const esc = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * esc));
    cv.height = Math.max(1, Math.round(bmp.height * esc));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close();
    return new Promise((resolve) => {
      cv.toBlob((blob) => resolve(blob || file), 'image/jpeg', 0.88);
    });
  }

  function congelarTelemetria() {
    return {
      lat: estado.gps.lat,
      lon: estado.gps.lon,
      precisao_m: estado.gps.precisao,
      yaw: estado.orient.yaw !== null ? Number(estado.orient.yaw.toFixed(1)) : 0,
      pitch: Number(estado.orient.pitch.toFixed(1)),
      roll: Number(estado.orient.roll.toFixed(1)),
      agl: estado.agl,
      categoria: estado.categoria,
      nota: ($('inNota').value || '').trim().slice(0, 240),
      capturado_em: new Date().toISOString()
    };
  }

  async function abrirPrevia(file) {
    if (!file) return;
    try {
      const tele = congelarTelemetria();
      const blob = await prepararImagem(file);
      if (estado.captura && estado.captura.url) URL.revokeObjectURL(estado.captura.url);
      const url = URL.createObjectURL(blob);
      estado.captura = { blob, nome: file.name || 'campo.jpg', url, tele };

      $('prevImg').src = url;
      const semGps = !dentroRR(tele.lat, tele.lon);
      $('coordManual').classList.toggle('oculto', !semGps);
      if (semGps) {
        $('inLatMan').value = tele.lat != null ? tele.lat.toFixed(5) : '2.7995';
        $('inLonMan').value = tele.lon != null ? tele.lon.toFixed(5) : '-60.6715';
      }
      const kb = Math.round(blob.size / 1024);
      const rotCat = ROTULOS_CAT[tele.categoria] || tele.categoria;
      $('prevMeta').textContent =
        `${rotCat} · ${kb} KB · AGL ${tele.agl}m\n` +
        `GPS: ${tele.lat != null ? tele.lat.toFixed(5) + ', ' + tele.lon.toFixed(5) : 'manual'} · ` +
        `Yaw ${tele.yaw}° · Pitch ${tele.pitch}° · ${new Date(tele.capturado_em).toLocaleTimeString('pt-BR')}`;
      $('bEnviar').textContent = navigator.onLine ? '↑ Enviar agora' : '💾 Salvar na fila offline';
      $('previa').classList.add('on');
      $('previa').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      toast('Erro ao abrir foto: ' + (err && err.message ? err.message : err), true);
    }
  }

  function limparPrevia() {
    if (estado.captura && estado.captura.url) URL.revokeObjectURL(estado.captura.url);
    estado.captura = null;
    $('previa').classList.remove('on');
    if ($('inGal')) $('inGal').value = '';
  }

  // ---- Câmera integrada (getUserMedia) com mira de horizonte + fallback seguro
  function fecharCamera() {
    if (estado.stream) {
      estado.stream.getTracks().forEach((t) => t.stop());
      estado.stream = null;
    }
    const v = $('camVideo');
    if (v) v.srcObject = null;
    if ($('camWrap')) $('camWrap').classList.remove('on');
  }

  async function abrirCamera() {
    if (estado.stream) {
      fecharCamera();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Câmera direta indisponível — use o botão Galeria.', true);
      return;
    }
    try {
      toast('Abrindo câmera traseira…');
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      estado.stream = stream;
      const v = $('camVideo');
      v.srcObject = stream;
      await v.play().catch(() => {});
      $('camWrap').classList.add('on');
      atualizaTelemetriaUI();
      $('camWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      const msg = err && err.name === 'NotAllowedError'
        ? 'Permita o acesso à câmera no cadeado da barra do navegador (ou use Galeria).'
        : ('Não consegui abrir a câmera (' + (err && err.message ? err.message : err) + '). Use Galeria.');
      toast(msg, true);
    }
  }

  function capturarDaCamera() {
    const v = $('camVideo');
    if (!v || !v.videoWidth || !v.videoHeight) {
      toast('Aguarde 1 segundo a câmera focar…', true);
      return;
    }
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth;
    cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    cv.toBlob((blob) => {
      if (!blob) {
        toast('Falha ao capturar quadro da câmera.', true);
        return;
      }
      fecharCamera();
      const arq = new File([blob], 'campo_' + Date.now() + '.jpg', { type: 'image/jpeg' });
      abrirPrevia(arq);
    }, 'image/jpeg', 0.90);
  }

  // ---- Envio HTTP + Fallback Offline
  async function enviarRegistroServidor(reg) {
    const chave = chaveEnvio();
    if (!chave) {
      throw Object.assign(new Error('Configure a Chave de Envio (⚙️) antes de enviar.'), { fatal: true });
    }
    const fd = new FormData();
    fd.append('foto', reg.blob, reg.nome || 'campo.jpg');
    fd.append('lat', String(reg.tele.lat));
    fd.append('lon', String(reg.tele.lon));
    if (reg.tele.precisao_m != null) fd.append('precisao_m', String(reg.tele.precisao_m));
    fd.append('yaw', String(reg.tele.yaw));
    fd.append('pitch', String(reg.tele.pitch));
    fd.append('roll', String(reg.tele.roll));
    fd.append('agl', String(reg.tele.agl));
    fd.append('categoria', reg.tele.categoria);
    fd.append('nota', reg.tele.nota || '');
    fd.append('capturado_em', reg.tele.capturado_em);

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tOut = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    let resp;
    try {
      resp = await fetch(`${apiBase()}/api/fotos`, {
        method: 'POST',
        headers: { 'X-Campo-Chave': chave },
        body: fd,
        signal: ctrl ? ctrl.signal : undefined
      });
    } finally {
      if (tOut) clearTimeout(tOut);
    }
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = dados.erro || `Erro HTTP ${resp.status}`;
      const fatal = resp.status === 400 || resp.status === 401 || resp.status === 413;
      throw Object.assign(new Error(msg), { fatal });
    }
    return dados.item;
  }

  function salvarHistoricoEnviado(item) {
    let hist = [];
    try { hist = JSON.parse(localStorage.getItem(KEY_HIST) || '[]'); } catch (_) {}
    hist.unshift({
      id: item.id,
      categoria: item.categoria,
      municipio: (item.geo && item.geo.municipio) || 'Roraima',
      capturado_em: item.capturado_em,
      nota: item.nota || ''
    });
    localStorage.setItem(KEY_HIST, JSON.stringify(hist.slice(0, 12)));
  }

  async function renderizarFilaEHistorico() {
    const fila = await filaListar().catch(() => []);
    estado.filaN = fila.length;
    atualizaTelemetriaUI();

    let hist = [];
    try { hist = JSON.parse(localStorage.getItem(KEY_HIST) || '[]'); } catch (_) {}
    const total = fila.length + hist.length;
    $('secHist').classList.toggle('oculto', total === 0);
    if (!total) return;

    const cont = $('listaHist');
    cont.textContent = '';
    function criaLinhaHist(titulo, subtitulo, seloTxt, ehFila, localIdRemover) {
      const div = document.createElement('div');
      div.className = 'hist-item';
      const box = document.createElement('div');
      box.style.minWidth = '0';
      const st = document.createElement('strong');
      st.textContent = titulo;
      const sm = document.createElement('small');
      sm.textContent = subtitulo;
      box.appendChild(st);
      box.appendChild(sm);
      const dir = document.createElement('div');
      dir.style.cssText = 'display:flex;align-items:center;gap:5px;flex:none';
      const bd = document.createElement('span');
      bd.className = 'badge-st' + (ehFila ? ' fila' : '');
      bd.textContent = seloTxt;
      dir.appendChild(bd);
      if (ehFila && localIdRemover) {
        const bRm = document.createElement('button');
        bRm.type = 'button';
        bRm.className = 'btn-mini';
        bRm.title = 'Remover da fila';
        bRm.textContent = '🗑️';
        bRm.addEventListener('click', async () => {
          if (window.confirm('Remover esta foto da fila offline?')) {
            await filaRemover(localIdRemover);
            await renderizarFilaEHistorico();
            toast('Removida da fila offline');
          }
        });
        dir.appendChild(bRm);
      }
      div.appendChild(box);
      div.appendChild(dir);
      cont.appendChild(div);
    }
    fila.forEach((f) => {
      const notaTxt = f.tele.nota ? ` · ${f.tele.nota}` : '';
      criaLinhaHist(
        ROTULOS_CAT[f.tele.categoria] || f.tele.categoria,
        `${f.tele.lat.toFixed(4)}, ${f.tele.lon.toFixed(4)} · ${new Date(f.tele.capturado_em).toLocaleTimeString('pt-BR')}${notaTxt}`,
        'No aparelho',
        true,
        f.localId
      );
    });
    hist.slice(0, 6).forEach((h) => {
      criaLinhaHist(
        `${h.municipio} · ${ROTULOS_CAT[h.categoria] || h.categoria}`,
        h.nota || h.id,
        'Enviado ✓',
        false
      );
    });
  }

  async function sincronizarFila(silencioso) {
    if (estado.enviando || !navigator.onLine) return;
    const fila = await filaListar().catch(() => []);
    if (!fila.length) return;
    if (!chaveEnvio()) {
      if (!silencioso) toast('Informe a Chave de Envio em ⚙️ para sincronizar.', true);
      return;
    }
    estado.enviando = true;
    let enviados = 0;
    try {
      for (const reg of fila) {
        try {
          const item = await enviarRegistroServidor(reg);
          await filaRemover(reg.localId);
          salvarHistoricoEnviado(item);
          enviados++;
        } catch (err) {
          if (err && err.fatal) {
            toast(`Fila pausada: ${err.message}`, true);
            break;
          }
          break; // sem rede ou servidor indisponível -> tenta depois
        }
      }
      if (enviados > 0) toast(`${enviados} foto(s) da fila enviada(s) ✓`);
    } finally {
      estado.enviando = false;
      await renderizarFilaEHistorico();
    }
  }

  function montarRegistroAtual() {
    const notaAtual = ($('inNota').value || '').trim().slice(0, 200);
    const reg = {
      localId: 'loc_' + Date.now() + '_' + Math.random().toString(16).slice(2, 8),
      blob: estado.captura.blob,
      nome: estado.captura.nome,
      tele: Object.assign({}, estado.captura.tele, {
        categoria: estado.categoria,
        nota: notaAtual || estado.captura.tele.nota || ''
      })
    };
    if (!dentroRR(reg.tele.lat, reg.tele.lon)) {
      const la = parseFloat($('inLatMan').value);
      const lo = parseFloat($('inLonMan').value);
      if (!dentroRR(la, lo)) {
        toast('Informe coordenadas válidas dentro de Roraima (lat -1.5..5.5, lon -65..-58.5).', true);
        return null;
      }
      reg.tele.lat = la;
      reg.tele.lon = lo;
    }
    return reg;
  }

  async function guardarOfflineAgora() {
    if (!estado.captura || estado.enviando) return;
    const reg = montarRegistroAtual();
    if (!reg) return;
    await filaSalvar(reg);
    toast('Foto guardada no aparelho! Mande depois em ↑ Enviar fila ✓');
    $('inNota').value = '';
    limparPrevia();
    await renderizarFilaEHistorico();
  }

  function baixarCopiaJpg() {
    if (!estado.captura || !estado.captura.url) return;
    const a = document.createElement('a');
    a.href = estado.captura.url;
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `campo_rr_${estado.categoria}_${ts}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Cópia JPG salva em Downloads ✓');
  }

  async function confirmarEnvio() {
    if (!estado.captura || estado.enviando) return;
    const reg = montarRegistroAtual();
    if (!reg) return;

    $('bEnviar').disabled = true;
    try {
      if (navigator.onLine && chaveEnvio()) {
        try {
          const item = await enviarRegistroServidor(reg);
          salvarHistoricoEnviado(item);
          toast(`Enviado! ${(item.geo && item.geo.municipio) || 'Roraima'} ✓`);
          $('inNota').value = '';
          limparPrevia();
          await renderizarFilaEHistorico();
          return;
        } catch (err) {
          if (err && err.fatal) {
            toast(err.message, true);
            return;
          }
        }
      }
      await filaSalvar(reg);
      toast('Sem sinal/servidor — guardada no aparelho para enviar depois ✓');
      $('inNota').value = '';
      limparPrevia();
      await renderizarFilaEHistorico();
    } finally {
      $('bEnviar').disabled = false;
    }
  }

  // ---- Eventos da UI (grupos e 16 categorias detalhadas de Roraima)
  function renderCategorias() {
    const grade = $('gradeCats');
    grade.innerHTML = '';
    const lista = GRUPOS_CAT[estado.grupoCat] || GRUPOS_CAT.flora;
    lista.forEach(([id, rot]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat' + (estado.categoria === id ? ' ativo' : '');
      btn.dataset.cat = id;
      btn.dataset.grp = estado.grupoCat;
      btn.setAttribute('aria-checked', String(estado.categoria === id));
      btn.textContent = rot;
      btn.addEventListener('click', () => {
        estado.categoria = id;
        $('catSelecionada').textContent = rot;
        renderCategorias();
      });
      grade.appendChild(btn);
    });
    $('catSelecionada').textContent = ROTULOS_CAT[estado.categoria] || estado.categoria;
  }

  document.querySelectorAll('.aba-cat').forEach((aba) => {
    aba.addEventListener('click', () => {
      estado.grupoCat = aba.dataset.grp;
      document.querySelectorAll('.aba-cat').forEach((b) => {
        const on = b === aba;
        b.classList.toggle('ativo', on);
        b.setAttribute('aria-selected', String(on));
      });
      renderCategorias();
    });
  });
  renderCategorias();

  document.querySelectorAll('[data-agl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      estado.agl = parseFloat(btn.dataset.agl) || 1.7;
      document.querySelectorAll('[data-agl]').forEach((b) => b.classList.toggle('ativo', b === btn));
    });
  });

  $('bFoto').addEventListener('click', abrirCamera);
  $('bDisparar').addEventListener('click', capturarDaCamera);
  $('bFecharCam').addEventListener('click', fecharCamera);
  $('inGal').addEventListener('click', (e) => { e.target.value = ''; });
  $('inGal').addEventListener('change', (e) => abrirPrevia(e.target.files[0]));
  $('bDescartar').addEventListener('click', limparPrevia);
  $('bEnviar').addEventListener('click', confirmarEnvio);
  $('bGuardar').addEventListener('click', guardarOfflineAgora);
  $('bBaixarJpg').addEventListener('click', baixarCopiaJpg);
  $('bSinc').addEventListener('click', () => sincronizarFila(false));
  if ($('bSincCard')) $('bSincCard').addEventListener('click', () => sincronizarFila(false));

  $('bSensores').addEventListener('click', async () => {
    iniciarGPS();
    await iniciarOrientacao(true);
    toast('Sensores GPS e bússola ativados');
  });

  $('bCfg').addEventListener('click', () => {
    const aberto = $('cfg').classList.toggle('on');
    $('bCfg').setAttribute('aria-expanded', String(aberto));
    if (aberto) {
      $('inApi').value = apiBase();
      $('inChave').value = chaveEnvio();
    }
  });

  document.querySelectorAll('[data-url]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const u = chip.dataset.url === '__ORIGEM__' ? location.origin : chip.dataset.url;
      $('inApi').value = u;
    });
  });

  $('bSalvarCfg').addEventListener('click', () => {
    const u = ($('inApi').value || '').trim().replace(/\/+$/, '');
    const k = ($('inChave').value || '').trim();
    if (u) localStorage.setItem(KEY_API, u);
    else localStorage.removeItem(KEY_API);
    if (k) localStorage.setItem(KEY_CHAVE, k);
    else localStorage.removeItem(KEY_CHAVE);
    $('cfgMsg').textContent = `Salvo! Servidor: ${apiBase()}`;
    toast('Configuração salva neste aparelho');
    sincronizarFila(true);
  });

  $('bTestarApi').addEventListener('click', async () => {
    const u = ($('inApi').value || apiBase()).trim().replace(/\/+$/, '');
    $('cfgMsg').textContent = 'Testando /saude…';
    try {
      const r = await fetch(`${u}/saude`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error('HTTP ' + r.status);
      $('cfgMsg').textContent = `Conectado ✓ · ${d.total_aprovados} pontos · ${d.espaco_livre_gb} GB livres` + (d.uso_ram_mb ? ` · ${d.uso_ram_mb} MB RAM` : '');
    } catch (e) {
      $('cfgMsg').textContent = `Sem resposta de ${u}/saude (${e.message})`;
    }
  });

  window.addEventListener('online', () => {
    atualizaTelemetriaUI();
    sincronizarFila(true);
  });
  window.addEventListener('offline', atualizaTelemetriaUI);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Inicialização
  iniciarGPS();
  iniciarOrientacao(false);
  renderizarFilaEHistorico().then(() => {
    if (navigator.onLine) sincronizarFila(true);
  });
  atualizaTelemetriaUI();
})();
