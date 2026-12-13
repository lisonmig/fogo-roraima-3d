/* gl/ponte_realidade.js — Ponte da Realidade (Foto Real ↔ 3D) + pinos de campo em 1 draw call
   + leitor de patches locais de paisagem com selo obrigatório Medido × Estimado. */
import { criaPrograma, bufferEstatico, bufferDinamico, atributo } from './nucleo.js';
import { agrupaDiarioLugar } from '../../campo_rr/diario_lugar.js';

var KEY_API_3D = 'campo_rr_api_3d';
var KEY_CHAVE = 'campo_rr_chave';
var KEY_CAL_LOCAL = 'campo_rr_cal_local';
var DEMO_CATALOGO = '../campo_rr/demo/catalogo_demo.json';
var CATS_AGUA = new Set(['rio_branco', 'igarape', 'lago', 'praia_areia', 'cachoeira', 'varzea_alagado', 'ponte', 'ponte_infra', 'paisagem']);

function sanitizaPatch3D(p, item) {
  var pitch = item && item.camera ? Number(item.camera.pitch || 0) : 0;
  var cat = item ? item.categoria : '';
  var solo = p.solo_rgb ? p.solo_rgb.slice() : [0.42, 0.34, 0.24];
  var pesoAgua = p.peso_agua != null ? p.peso_agua : 0.6;
  var pesoSolo = p.peso_solo != null ? p.peso_solo : 0.6;
  if (pitch > 8 && !CATS_AGUA.has(cat)) {
    pesoAgua = 0;
  }
  if (solo[2] > solo[0] * 1.12 && solo[2] > 0.50) {
    solo = [0.42, 0.34, 0.24];
    pesoSolo = 0;
  }
  return {
    raio: p.raio_m || 1600,
    forca: p.forca != null ? p.forca : 0.45,
    solo: solo,
    agua: p.agua_rgb || [0.14, 0.16, 0.13],
    veg: p.vegetacao_rgb || [0.18, 0.30, 0.15],
    pesos: [pesoSolo, pesoAgua, p.peso_veg != null ? p.peso_veg : 0.6]
  };
}

var COR_CAT = {
  buritizal: [0.22, 0.86, 0.50],
  caimbe: [0.46, 0.80, 0.36],
  lavrado: [0.76, 0.78, 0.34],
  mata_galeria: [0.16, 0.68, 0.36],
  capoeira: [0.34, 0.74, 0.38],
  roca_pasto: [0.64, 0.76, 0.32],
  rio_branco: [0.24, 0.68, 0.96],
  igarape: [0.20, 0.80, 0.88],
  lago: [0.28, 0.62, 0.95],
  praia_areia: [0.92, 0.82, 0.52],
  cachoeira: [0.46, 0.86, 0.98],
  varzea_alagado: [0.24, 0.72, 0.72],
  ponte: [0.94, 0.72, 0.34],
  estrada_br: [0.82, 0.74, 0.56],
  urbano_praca: [0.88, 0.64, 0.42],
  casa_sitio: [0.90, 0.68, 0.48],
  monumento: [0.98, 0.84, 0.40],
  queimada_ativa: [0.98, 0.34, 0.22],
  cicatriz_fogo: [0.76, 0.42, 0.30],
  fumaca_pluma: [0.76, 0.78, 0.80],
  serra_morro: [0.56, 0.70, 0.86],
  laje_rocha: [0.68, 0.66, 0.62],
  solo_exposto: [0.84, 0.58, 0.36],
  aves: [0.84, 0.52, 0.96],
  animais: [0.92, 0.58, 0.72],
  repteis_anfibios: [0.58, 0.86, 0.52],
  insetos: [0.98, 0.78, 0.28],
  diversos: [0.72, 0.78, 0.84],
  ceu_clima: [0.64, 0.82, 0.98],
  cultura_placa: [0.90, 0.74, 0.48],
  teste_campo: [0.78, 0.78, 0.78],
  buriti_flora: [0.29, 0.84, 0.53],
  ponte_infra: [0.94, 0.72, 0.34],
  paisagem: [0.36, 0.66, 0.96],
  queimada: [0.94, 0.42, 0.27]
};

var ROTULO_CAT = {
  buritizal: '🌴 Buritizal/Vereda',
  caimbe: '🌳 Caimbé/Murici',
  lavrado: '🌾 Lavrado',
  mata_galeria: '🌲 Mata/Floresta',
  capoeira: '🌿 Capoeira/Regen.',
  roca_pasto: '🚜 Roça/Pasto',
  rio_branco: '🌊 Rio Branco/Rio',
  igarape: '💧 Igarapé',
  lago: '🏞️ Lago/Lagoa',
  praia_areia: '🏖️ Praia/Areia',
  cachoeira: '💦 Cachoeira/Corr.',
  varzea_alagado: '🌊 Várzea/Igapó',
  ponte: '🌉 Ponte',
  estrada_br: '🛣️ Estrada/Vicinal',
  urbano_praca: '🏙️ Urbano/Orla',
  casa_sitio: '🏠 Casa/Sítio/Galpão',
  monumento: '🗿 Monumento/Marco',
  queimada_ativa: '🔥 Queimada ativa',
  cicatriz_fogo: '🪵 Cicatriz pós-fogo',
  fumaca_pluma: '💨 Fumaça/Pluma',
  serra_morro: '⛰️ Serra/Tepequém',
  laje_rocha: '🪨 Laje/Pedra',
  solo_exposto: '🏜️ Solo exposto',
  aves: '🦜 Ave/Pássaro',
  animais: '🐾 Animal/Mamífero',
  repteis_anfibios: '🦎 Réptil/Anfíbio',
  insetos: '🦋 Inseto/Aracnídeo',
  diversos: '📦 Diversos',
  ceu_clima: '🌦️ Céu/Clima',
  cultura_placa: '🪧 Placa/Marco',
  teste_campo: '🧪 Teste de campo',
  buriti_flora: '🌴 Buriti/Flora',
  ponte_infra: '🌉 Ponte/Infra',
  paisagem: '🏞️ Paisagem',
  queimada: '🔥 Queimada'
};

// Shader instanciado de pinos discretos (1 draw call para todos os pontos; regra Mali-G72 highp VS / mediump FS)
var PIN_VS = `
layout(location=0)in vec3 aPos;
layout(location=1)in vec3 aNrm;
layout(location=2)in vec4 aInstPos; // xyz absoluto, w = escala base
layout(location=3)in vec4 aInstCor; // rgb categoria, w = destaque (0/1)
out mediump vec3 vCor;
out mediump float vNev;
void main(){
 vec3 base=vec3(aInstPos.x-uOrg.x,aInstPos.y,aInstPos.z-uOrg.z);
 float d=length(uCam.xyz-base);
 float esc=clamp(d*.016,2.2,65.)*aInstPos.w;
 float bob=sin(uTempo*2.2+aInstPos.x*.01)*esc*.12;
 vec3 w=base+vec3(aPos.x*esc,aPos.y*esc+bob,aPos.z*esc);
 float luz=clamp(dot(normalize(aNrm),normalize(uSol.xyz))*.55+.55,.35,1.15);
 vCor=mix(aInstCor.rgb,vec3(1.,.96,.78),aInstCor.w*.38)*luz;
 vNev=nevoaD(d)*.72;
 gl_Position=uVP*vec4(w,1.);
}`;

var PIN_FS = `
in mediump vec3 vCor;
in mediump float vNev;
void main(){
 o=vec4(mix(vCor,uFogCor.rgb,vNev),.94);
}`;

function criaGeometriaPino() {
  // Haste fina + octaedro flutuante (12 triângulos no total por pino)
  var pts = [], nrm = [];
  function tri(a, b, c) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var ln = Math.hypot(nx, ny, nz) || 1;
    nx /= ln; ny /= ln; nz /= ln;
    pts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  }
  var r = 0.55, y0 = 0.0, y1 = 1.6, y2 = 2.45, y3 = 3.3;
  var pN = [0, y2, -r], pL = [r, y2, 0], pS = [0, y2, r], pO = [-r, y2, 0];
  var topo = [0, y3, 0], base = [0, y1, 0], pe = [0, y0, 0];
  // Octaedro superior (8 tris)
  tri(topo, pL, pN); tri(topo, pS, pL); tri(topo, pO, pS); tri(topo, pN, pO);
  tri(base, pN, pL); tri(base, pL, pS); tri(base, pS, pO); tri(base, pO, pN);
  // Haste piramidal (4 tris)
  var rh = 0.12;
  var hN = [0, y1, -rh], hL = [rh, y1, 0], hS = [0, y1, rh], hO = [-rh, y1, 0];
  tri(pe, hN, hL); tri(pe, hL, hS); tri(pe, hS, hO); tri(pe, hO, hN);
  return { pos: new Float32Array(pts), nrm: new Float32Array(nrm), count: pts.length / 3 };
}

function formataDataBR(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return 'data n/d';
  var dd = String(d.getDate()).padStart(2, '0');
  var mm = String(d.getMonth() + 1).padStart(2, '0');
  var aa = d.getFullYear();
  return dd + '/' + mm + '/' + aa;
}

function formataHoraRR(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '--:--';
  var rr = new Date(d.getTime() - 4 * 3600000);
  return String(rr.getUTCHours()).padStart(2, '0') + ':' + String(rr.getUTCMinutes()).padStart(2, '0') + ' (RR)';
}

function extrairPatchCliente(imgEl, categoria, pitchDeg) {
  var cv = document.createElement('canvas');
  cv.width = 96; cv.height = 64;
  var ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(imgEl, 0, 0, 96, 64);
  var d = ctx.getImageData(0, 0, 96, 64).data;
  var sV = [0, 0, 0, 0], sA = [0, 0, 0, 0], sS = [0, 0, 0, 0];
  var pDeg = Number(pitchDeg) || 0;
  var fyCeu = Math.min(0.68, 0.28 + Math.max(0, pDeg - 8) * 0.014);
  var yStart = Math.max(18, Math.round(64 * fyCeu));
  var catAgua = CATS_AGUA.has(categoria);
  for (var y = yStart; y < 64; y++) {
    for (var x = 0; x < 96; x++) {
      var o = (y * 96 + x) * 4;
      var r = d[o] / 255, g = d[o + 1] / 255, b = d[o + 2] / 255;
      var v = Math.max(r, g, b), mn = Math.min(r, g, b), sat = v > 0.001 ? (v - mn) / v : 0;
      var ehCeuAzul = (b > r * 1.12 && b > g * 1.02 && v > 0.45);
      var pareceAzul = (b > r * 1.05 && b >= g * 0.95);
      var permiteAguaAzul = !(pDeg > 8 && !catAgua);
      var ehAguaAzul = permiteAguaAzul && pareceAzul;
      if (g > r * 1.04 && g > b * 1.05 && v > 0.08) {
        sV[0] += r; sV[1] += g; sV[2] += b; sV[3]++;
      } else if (ehAguaAzul || (y >= 32 && v >= 0.08 && v <= 0.36 && sat < 0.36 && Math.abs(r - g) < 0.07)) {
        sA[0] += r; sA[1] += g; sA[2] += b; sA[3]++;
      } else if (!ehCeuAzul && !(!permiteAguaAzul && pareceAzul)) {
        sS[0] += r; sS[1] += g; sS[2] += b; sS[3]++;
      }
    }
  }
  function med(s, pad) { return s[3] > 0 ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : pad; }
  var tot = Math.max(1, sV[3] + sA[3] + sS[3]);
  return {
    metodo: 'navegador_local_v1',
    luz_descontada: true,
    patch_3d: {
      raio_m: 1500,
      forca: 0.45,
      solo_rgb: med(sS, [0.42, 0.34, 0.24]),
      agua_rgb: med(sA, [0.14, 0.16, 0.13]),
      vegetacao_rgb: med(sV, [0.18, 0.30, 0.15]),
      peso_agua: Math.min(1, (sA[3] / tot) * 2.2),
      peso_veg: Math.min(1, (sV[3] / tot) * 1.8),
      peso_solo: Math.min(1, (sS[3] / tot) * 1.4)
    }
  };
}

function carregarCalibracoesLocais() {
  try { return JSON.parse(localStorage.getItem(KEY_CAL_LOCAL) || '{}'); } catch (e) { return {}; }
}

function salvarCalibracaoLocal(id, cal) {
  var mapa = carregarCalibracoesLocais();
  mapa[id] = cal;
  try { localStorage.setItem(KEY_CAL_LOCAL, JSON.stringify(mapa)); } catch (e) {}
}

/**
 * Cria o módulo Ponte da Realidade integrado ao motor de estado.js.
 */
export function criaPonteRealidade(gl, ctx) {
  var relevo = ctx.relevo;
  var nav = ctx.nav;
  var ceu = ctx.ceu;
  var U = ctx.U;
  var canvas = ctx.canvas;
  var onParaVoo = ctx.paraVoo || function () {};
  var q = new URLSearchParams(location.search);

  var MAX_PINOS = 256;
  var prog = criaPrograma(gl, 'pinos_campo', { vs: PIN_VS, fs: PIN_FS });
  var geo = criaGeometriaPino();
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var bPos = bufferEstatico(gl, gl.ARRAY_BUFFER, geo.pos);
  atributo(gl, 0, bPos, 3, 3, 0, 0);
  var bNrm = bufferEstatico(gl, gl.ARRAY_BUFFER, geo.nrm);
  atributo(gl, 1, bNrm, 3, 3, 0, 0);
  var instData = new Float32Array(MAX_PINOS * 8);
  var bInst = bufferDinamico(gl, gl.ARRAY_BUFFER, instData.byteLength);
  atributo(gl, 2, bInst, 4, 8, 0, 1);
  atributo(gl, 3, bInst, 4, 8, 4, 1);
  gl.bindVertexArray(null);

  var st = {
    visivelPinos: q.get('pinos') !== '0',
    aplicarPatches: q.get('patches') !== '0',
    itens: [],
    origemCatalogo: 'nenhum',
    apiUrl: (q.get('campo_api') || localStorage.getItem(KEY_API_3D) || '').replace(/\/+$/, ''),
    ativo: null, // item aberto na Ponte da Realidade
    diario: { grupos: [], porId: new Map() },
    cortina: 50, // % esquerda = foto real
    opacidade: 100,
    patchAplicadoId: '',
    nInst: 0,
    ultimoVP: null,
    ultimoW: 1,
    ultimoH: 1,
    ultimoOrgX: 0,
    ultimoOrgZ: 0
  };

  // ---- Elementos DOM (criados uma única vez)
  var elBadge = document.getElementById('seloCampo');
  var elLista = document.getElementById('listaCampo');
  var elStatus = document.getElementById('statusCampo');
  var elInApi = document.getElementById('inCampoApi');
  var elBtnCarregar = document.getElementById('bCarregarCampo');
  var elBtnLocal = document.getElementById('bFotoLocal');
  var elInLocal = document.getElementById('inFotoLocal');
  var elBtnPinos = document.getElementById('bPinosCampo');
  var elBtnPatches = document.getElementById('bPatchesCampo');

  var elOverlay = document.getElementById('ponteOverlay');
  var elFoto = document.getElementById('ponteFoto');
  var elDivisor = document.getElementById('ponteDivisor');
  var elDock = document.getElementById('ponteDock');
  var elTitulo = document.getElementById('ponteTitulo');
  var elMeta = document.getElementById('ponteMeta');
  var elMsg = document.getElementById('ponteMsg');

  var elSlCortina = document.getElementById('slCortina');
  var elSlOpac = document.getElementById('slOpac');
  var elSlYaw = document.getElementById('slYaw');
  var elSlPitch = document.getElementById('slPitch');
  var elSlFov = document.getElementById('slFov');
  var elSlAgl = document.getElementById('slAgl');
  var elValCortina = document.getElementById('vCortina');
  var elValOpac = document.getElementById('vOpac');
  var elValYaw = document.getElementById('vYaw');
  var elValPitch = document.getElementById('vPitch');
  var elValFov = document.getElementById('vFov');
  var elValAgl = document.getElementById('vAgl');

  if (elInApi) elInApi.value = st.apiUrl;

  function resolveUrlFoto(item, baseUrl) {
    if (item._blobUrl) return item._blobUrl;
    var u = item.foto_url || '';
    if (/^https?:\/\//i.test(u) || u.startsWith('blob:') || u.startsWith('data:')) return u;
    return baseUrl.replace(/\/+$/, '') + '/' + u.replace(/^\/+/, '');
  }

  function preparaItem(raw, baseUrl, ehDemo) {
    var calLoc = carregarCalibracoesLocais()[raw.id];
    var cam = Object.assign({ yaw: 0, pitch: -4, roll: 0, agl: 1.7, fov: 60, calibrado: false }, raw.camera || {}, calLoc || {});
    var geoI = raw.geo || { lat: 2.82, lon: -60.67, municipio: 'Boa Vista' };
    var m = relevo.paraMetros(geoI.lon, geoI.lat);
    return Object.assign({}, raw, {
      camera: cam,
      geo: geoI,
      _x: m[0],
      _z: m[1],
      _y: relevo.altura(m[0], m[1]),
      _fotoResolvida: resolveUrlFoto(raw, baseUrl),
      _demo: !!ehDemo,
      _local: !!raw._local
    });
  }

  function sobeInstanciasPinos() {
    var n = Math.min(MAX_PINOS, st.itens.length);
    for (var i = 0; i < n; i++) {
      var it = st.itens[i];
      it._y = relevo.altura(it._x, it._z);
      var cor = COR_CAT[it.categoria] || COR_CAT.paisagem;
      var o = i * 8;
      instData[o] = it._x;
      instData[o + 1] = it._y + 1.2;
      instData[o + 2] = it._z;
      instData[o + 3] = st.ativo && st.ativo.id === it.id ? 1.35 : 1.0;
      instData[o + 4] = cor[0];
      instData[o + 5] = cor[1];
      instData[o + 6] = cor[2];
      instData[o + 7] = st.ativo && st.ativo.id === it.id ? 1.0 : 0.0;
    }
    st.nInst = n;
    if (n > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bInst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instData.subarray(0, n * 8));
    }
  }

  function renderDiarioDock(it) {
    if (!elDock) return;
    var elDiario = document.getElementById('ponteDiario');
    if (!elDiario) {
      elDiario = document.createElement('div');
      elDiario.id = 'ponteDiario';
      elDiario.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px;padding:5px 6px;background:rgba(16,24,20,.88);border:1px solid rgba(93,169,246,.35);border-radius:7px;font-size:11px;align-items:center';
      if (elMeta && elMeta.parentNode) elMeta.parentNode.insertBefore(elDiario, elMeta.nextSibling);
      else elDock.appendChild(elDiario);
    }
    var grupo = st.diario && st.diario.porId ? st.diario.porId.get(String(it.id)) : null;
    if (!grupo || grupo.total <= 1) {
      elDiario.innerHTML = '<span style="color:#9eb0a5">📅 Diário do Mesmo Lugar (50 m): 1 data registrada · MEDIDO</span>';
      return;
    }
    elDiario.innerHTML = '<span style="color:#8cd0ff;font-weight:700;width:100%">📅 Diário do Mesmo Lugar (≤50 m · ' + grupo.total + ' datas reais · MEDIDO):</span>';
    grupo.entradas.forEach(function (ent) {
      var b = document.createElement('button');
      b.type = 'button';
      var ativoBtn = ent.item.id === it.id;
      b.style.cssText = 'min-height:24px;padding:2px 7px;font-size:10.5px;border-radius:6px;border:1px solid ' + (ativoBtn ? '#4ad687' : 'rgba(255,255,255,.22)') + ';background:' + (ativoBtn ? '#1b4d32' : '#121a16') + ';color:#f3eee6;cursor:pointer';
      b.textContent = formataDataBR(ent.dataIso) + ' · ' + ent.estacao;
      b.addEventListener('click', function () { abrirPonto(ent.item.id); });
      elDiario.appendChild(b);
    });
  }

  function renderListaPainel() {
    if (!elLista) return;
    elLista.innerHTML = '';
    if (!st.itens.length) {
      elLista.innerHTML = '<div style="font-size:11px;opacity:.75">Nenhum ponto carregado.</div>';
      return;
    }
    st.itens.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      var tag = it._local ? '📁 ' : (it._demo ? '🧪 ' : '📷 ');
      var grp = st.diario && st.diario.porId ? st.diario.porId.get(String(it.id)) : null;
      var dTag = grp && grp.total > 1 ? (' [' + grp.total + ' datas]') : '';
      b.textContent = tag + (it.geo.municipio || 'RR') + ' · ' + (ROTULO_CAT[it.categoria] || it.categoria).replace(/^[^\s]+\s/, '') + dTag;
      b.title = (it.nota || it.id) + ' (' + formataDataBR(it.capturado_em) + ')';
      if (st.ativo && st.ativo.id === it.id) b.classList.add('ligado');
      b.addEventListener('click', function () { abrirPonto(it.id); });
      elLista.appendChild(b);
    });
  }

  function atualizaCortinaUI() {
    if (!elFoto || !elDivisor) return;
    var pct = Math.max(0, Math.min(100, st.cortina));
    var rightClip = (100 - pct).toFixed(2);
    elFoto.style.clipPath = 'inset(0 ' + rightClip + '% 0 0)';
    elFoto.style.opacity = String(Math.max(0.1, Math.min(1, st.opacidade / 100)));
    elDivisor.style.left = pct.toFixed(2) + '%';
    if (elSlCortina) elSlCortina.value = String(Math.round(pct));
    if (elValCortina) elValCortina.textContent = Math.round(pct) + '%';
    if (elSlOpac) elSlOpac.value = String(Math.round(st.opacidade));
    if (elValOpac) elValOpac.textContent = Math.round(st.opacidade) + '%';
  }

  function aplicaCameraAtiva() {
    var it = st.ativo;
    if (!it) return;
    var c = it.camera;
    var yawRad = -(c.yaw || 0) * Math.PI / 180;
    var pitchRad = (c.pitch || 0) * Math.PI / 180;
    var agl = Math.max(1.5, c.agl || 1.7);
    nav.zoom = 1;
    U.fovDeg = Math.max(25, Math.min(105, c.fov || 60));
    nav.poe(it._x, it._z, agl, yawRad, pitchRad);

    if (elSlYaw) { elSlYaw.value = String(c.yaw); elValYaw.textContent = Number(c.yaw).toFixed(1) + '°'; }
    if (elSlPitch) { elSlPitch.value = String(c.pitch); elValPitch.textContent = Number(c.pitch).toFixed(1) + '°'; }
    if (elSlFov) { elSlFov.value = String(c.fov); elValFov.textContent = Math.round(c.fov) + '°'; }
    if (elSlAgl) { elSlAgl.value = String(Math.min(300, agl)); elValAgl.textContent = Number(agl).toFixed(1) + ' m'; }
  }

  function aplicaPatchDoItem(it) {
    if (!it || !st.aplicarPatches || !it.paleta_real || !it.paleta_real.patch_3d) {
      relevo.definePatch(null);
      if (st.patchAplicadoId !== '') {
        st.patchAplicadoId = '';
        if (elBadge) elBadge.style.display = 'none';
      }
      return;
    }
    var p = sanitizaPatch3D(it.paleta_real.patch_3d, it);
    relevo.definePatch({
      x: it._x,
      z: it._z,
      raio: p.raio,
      forca: p.forca,
      solo: p.solo,
      agua: p.agua,
      veg: p.veg,
      pesos: p.pesos
    });
    if (st.patchAplicadoId !== it.id) {
      st.patchAplicadoId = it.id;
      if (elBadge) {
        var pref = it._local ? 'TESTE LOCAL · ' : (it._demo ? 'DEMO LOCAL · ' : '');
        var selo = it.selo || ('CALIBRADO POR FOTO DE CAMPO (' + formataDataBR(it.capturado_em) + ') — foto medida; geometria 3D estimada');
        elBadge.textContent = pref + selo;
        elBadge.style.display = 'block';
      }
    }
  }

  function abrirPonto(idOuIdx) {
    var it = typeof idOuIdx === 'number' ? st.itens[idOuIdx] : st.itens.find(function (x) { return x.id === idOuIdx; });
    if (!it) return false;
    onParaVoo();
    st.ativo = it;
    st.cortina = 50;
    st.opacidade = 100;

    // 1. Posiciona câmera em lat/lon/agl/yaw/pitch/fov exatos
    aplicaCameraAtiva();

    // 2. Coloca o sol na data/hora real da foto via ceu_real.js
    if (it.capturado_em && ceu && ceu.defineData) {
      ceu.defineData(new Date(it.capturado_em), 'poucas');
    }

    // 3. Aplica patch local de paisagem + selo Medido × Estimado
    aplicaPatchDoItem(it);

    // 4. Mostra cortina Foto Real ↔ 3D
    if (elFoto) elFoto.src = it._fotoResolvida;
    if (elOverlay) elOverlay.classList.add('on');
    if (elDock) elDock.classList.add('on');
    if (elTitulo) {
      var catTxt = ROTULO_CAT[it.categoria] || it.categoria;
      elTitulo.textContent = (it.geo.municipio || 'Roraima') + ' · ' + catTxt + (it._demo ? ' (demo)' : it._local ? ' (local)' : '');
    }
    if (elMeta) {
      var solTxt = it.sol ? ('Sol ' + it.sol.elevacao_deg + '° / Az ' + it.sol.azimute_deg + '°') : '';
      elMeta.textContent = formataDataBR(it.capturado_em) + ' ' + formataHoraRR(it.capturado_em) + ' · ' + solTxt + (it.nota ? ' · ' + it.nota : '');
    }
    if (elMsg) elMsg.textContent = '';

    var lugarEl = document.getElementById('lugar');
    if (lugarEl) lugarEl.textContent = 'Ponte da Realidade · ' + (it.geo.municipio || 'Roraima');

    atualizaCortinaUI();
    renderDiarioDock(it);
    sobeInstanciasPinos();
    renderListaPainel();
    return true;
  }

  function fecharPonte() {
    if (!st.ativo) return;
    st.ativo = null;
    U.fovDeg = null;
    if (ceu && ceu.restauraReal) ceu.restauraReal();
    if (elOverlay) elOverlay.classList.remove('on');
    if (elDock) elDock.classList.remove('on');
    sobeInstanciasPinos();
    renderListaPainel();
  }

  async function salvarEncaixe() {
    var it = st.ativo;
    if (!it) return;
    var payload = {
      yaw: Number(it.camera.yaw),
      pitch: Number(it.camera.pitch),
      fov: Number(it.camera.fov),
      agl: Number(it.camera.agl)
    };
    if (it._demo || it._local || !st.apiUrl) {
      it.camera.calibrado = true;
      salvarCalibracaoLocal(it.id, Object.assign({ calibrado: true }, payload));
      if (elMsg) elMsg.textContent = 'Encaixe salvo localmente no navegador ✓';
      return;
    }
    var chave = (localStorage.getItem(KEY_CHAVE) || '').trim();
    if (!chave) {
      chave = (window.prompt('Informe a X-Campo-Chave do servidor para salvar o encaixe:') || '').trim();
      if (!chave) {
        if (elMsg) elMsg.textContent = 'Cancelado (chave não informada).';
        return;
      }
      localStorage.setItem(KEY_CHAVE, chave);
    }
    if (elMsg) elMsg.textContent = 'Salvando encaixe no servidor…';
    try {
      var resp = await fetch(st.apiUrl + '/api/fotos/' + encodeURIComponent(it.id) + '/calibracao', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Campo-Chave': chave },
        body: JSON.stringify(payload)
      });
      var d = await resp.json().catch(function () { return {}; });
      if (!resp.ok) throw new Error(d.erro || ('HTTP ' + resp.status));
      it.camera.calibrado = true;
      if (elMsg) elMsg.textContent = 'Encaixe salvo no servidor ✓';
    } catch (e) {
      if (elMsg) elMsg.textContent = 'Erro ao salvar: ' + e.message;
    }
  }

  async function carregarCatalogo(urlOpcional) {
    var api = (urlOpcional !== undefined ? urlOpcional : st.apiUrl).trim().replace(/\/+$/, '');
    st.apiUrl = api;
    if (api) localStorage.setItem(KEY_API_3D, api);
    if (elInApi) elInApi.value = api;

    var carregado = false;
    if (api) {
      try {
        var r = await fetch(api + '/catalogo.json', { cache: 'no-store' });
        if (r.ok) {
          var j = await r.json();
          if (Array.isArray(j.itens) && j.itens.length > 0) {
            st.itens = j.itens.map(function (raw) { return preparaItem(raw, api, false); });
            st.origemCatalogo = api;
            carregado = true;
          }
        }
      } catch (e) {
        console.warn('Ponte da Realidade: servidor remoto indisponível, usando demo local.', e && e.message);
      }
    }

    if (!carregado) {
      try {
        var rd = await fetch(DEMO_CATALOGO, { cache: 'no-store' });
        if (rd.ok) {
          var jd = await rd.json();
          var baseDemo = DEMO_CATALOGO.replace(/\/[^/]+$/, '');
          st.itens = (jd.itens || []).map(function (raw) { return preparaItem(raw, baseDemo, true); });
          st.origemCatalogo = 'demo_local';
        }
      } catch (e) {
        st.itens = [];
        st.origemCatalogo = 'vazio';
      }
    }

    st.diario = agrupaDiarioLugar(st.itens, 50);
    sobeInstanciasPinos();
    renderListaPainel();
    if (elStatus) {
      elStatus.textContent = st.origemCatalogo === 'demo_local'
        ? (st.itens.length + ' pontos (demo local — conecte seu servidor ou teste foto local)')
        : (st.itens.length + ' pontos reais de ' + st.origemCatalogo);
    }

    var fotoParam = q.get('foto');
    if (fotoParam && !st.ativo) {
      if (!abrirPonto(fotoParam) && st.itens.length) abrirPonto(0);
    } else if (q.get('ponte') === '1' && !st.ativo && st.itens.length) {
      abrirPonto(0);
    }
    return st.itens.length;
  }

  function testarFotoLocal(file) {
    if (!file) return;
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var g = relevo.paraGraus(nav.pose.x, nav.pose.z);
      var yawDeg = (((-nav.pose.yaw * 180 / Math.PI) % 360) + 360) % 360;
      var pitchDeg = Math.max(-60, Math.min(45, nav.pose.pitch * 180 / Math.PI));
      var iso = new Date().toISOString();
      var paleta = extrairPatchCliente(img, 'paisagem', pitchDeg);
      var id = 'local_' + Date.now();
      var item = preparaItem({
        id: id,
        capturado_em: iso,
        categoria: 'paisagem',
        nota: 'Foto local no navegador (' + (file.name || 'imagem') + ')',
        _blobUrl: url,
        _local: true,
        geo: { lat: Number(g[1].toFixed(5)), lon: Number(g[0].toFixed(5)), municipio: 'Ponto atual' },
        camera: { yaw: Number(yawDeg.toFixed(1)), pitch: Number(pitchDeg.toFixed(1)), agl: Number(Math.max(1.7, nav.agl).toFixed(1)), fov: 60 },
        paleta_real: paleta,
        selo: 'CALIBRADO POR FOTO DE CAMPO (' + formataDataBR(iso) + ') — foto medida; geometria 3D estimada'
      }, '', false);
      st.itens.unshift(item);
      st.diario = agrupaDiarioLugar(st.itens, 50);
      sobeInstanciasPinos();
      renderListaPainel();
      abrirPonto(id);
    };
    img.src = url;
  }

  // ---- Interação da cortina deslizável (mouse e toque)
  if (elDivisor) {
    var arrastando = false;
    function moveDivisor(ev) {
      var pct = (ev.clientX / Math.max(1, window.innerWidth)) * 100;
      st.cortina = Math.max(0, Math.min(100, pct));
      atualizaCortinaUI();
    }
    elDivisor.addEventListener('pointerdown', function (ev) {
      ev.stopPropagation();
      ev.preventDefault();
      arrastando = true;
      elDivisor.setPointerCapture(ev.pointerId);
      moveDivisor(ev);
    });
    elDivisor.addEventListener('pointermove', function (ev) {
      if (!arrastando) return;
      ev.stopPropagation();
      moveDivisor(ev);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
      elDivisor.addEventListener(t, function () { arrastando = false; });
    });
  }

  // ---- Controles de ajuste fino na dock
  function ligaSlider(el, cb) {
    if (!el) return;
    el.addEventListener('input', function () { cb(parseFloat(el.value)); });
  }
  ligaSlider(elSlCortina, function (v) { st.cortina = v; atualizaCortinaUI(); });
  ligaSlider(elSlOpac, function (v) { st.opacidade = v; atualizaCortinaUI(); });
  ligaSlider(elSlYaw, function (v) { if (st.ativo) { st.ativo.camera.yaw = v; aplicaCameraAtiva(); } });
  ligaSlider(elSlPitch, function (v) { if (st.ativo) { st.ativo.camera.pitch = v; aplicaCameraAtiva(); } });
  ligaSlider(elSlFov, function (v) { if (st.ativo) { st.ativo.camera.fov = v; aplicaCameraAtiva(); } });
  ligaSlider(elSlAgl, function (v) { if (st.ativo) { st.ativo.camera.agl = v; aplicaCameraAtiva(); } });

  var bSalvar = document.getElementById('bSalvarEncaixe');
  if (bSalvar) bSalvar.addEventListener('click', salvarEncaixe);
  var bFechar = document.getElementById('bFecharPonte');
  if (bFechar) bFechar.addEventListener('click', fecharPonte);
  var bPatchToggle = document.getElementById('bTogglePatchPonte');
  if (bPatchToggle) {
    bPatchToggle.addEventListener('click', function () {
      st.aplicarPatches = !st.aplicarPatches;
      bPatchToggle.classList.toggle('ligado', st.aplicarPatches);
      bPatchToggle.textContent = st.aplicarPatches ? 'Patch cor: ON' : 'Patch cor: OFF';
      if (elBtnPatches) elBtnPatches.classList.toggle('ligado', st.aplicarPatches);
      aplicaPatchDoItem(st.ativo);
    });
  }

  if (elBtnCarregar) {
    elBtnCarregar.addEventListener('click', function () {
      carregarCatalogo(elInApi ? elInApi.value : '');
    });
  }
  if (elBtnLocal && elInLocal) {
    elBtnLocal.addEventListener('click', function () { elInLocal.click(); });
    elInLocal.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) testarFotoLocal(e.target.files[0]);
      e.target.value = '';
    });
  }
  if (elBtnPinos) {
    elBtnPinos.classList.toggle('ligado', st.visivelPinos);
    elBtnPinos.addEventListener('click', function () {
      st.visivelPinos = !st.visivelPinos;
      elBtnPinos.classList.toggle('ligado', st.visivelPinos);
    });
  }
  if (elBtnPatches) {
    elBtnPatches.classList.toggle('ligado', st.aplicarPatches);
    elBtnPatches.addEventListener('click', function () {
      st.aplicarPatches = !st.aplicarPatches;
      elBtnPatches.classList.toggle('ligado', st.aplicarPatches);
      if (!st.aplicarPatches) aplicaPatchDoItem(null);
    });
  }

  // ---- Clique em pino 3D na tela (hit-test leve por projeção CPU, zero draw call extra)
  var pDown = null;
  canvas.addEventListener('pointerdown', function (ev) {
    pDown = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', function (ev) {
    if (!pDown || !st.visivelPinos || !st.ultimoVP || !st.itens.length) return;
    var distMove = Math.hypot(ev.clientX - pDown.x, ev.clientY - pDown.y);
    var dtTap = performance.now() - pDown.t;
    pDown = null;
    if (distMove > 7 || dtTap > 450) return;

    var vp = st.ultimoVP;
    var wCss = window.innerWidth, hCss = window.innerHeight;
    var melhor = null, bestPx = 28;
    for (var i = 0; i < st.itens.length; i++) {
      var it = st.itens[i];
      var rx = it._x - st.ultimoOrgX;
      var ry = it._y + 18;
      var rz = it._z - st.ultimoOrgZ;
      var cx = vp[0] * rx + vp[4] * ry + vp[8] * rz + vp[12];
      var cy = vp[1] * rx + vp[5] * ry + vp[9] * rz + vp[13];
      var cw = vp[3] * rx + vp[7] * ry + vp[11] * rz + vp[15];
      if (cw <= 0.1) continue;
      var sx = (cx / cw * 0.5 + 0.5) * wCss;
      var sy = (0.5 - cy / cw * 0.5) * hCss;
      var dp = Math.hypot(sx - ev.clientX, sy - ev.clientY);
      if (dp < bestPx) { bestPx = dp; melhor = it; }
    }
    if (melhor) abrirPonto(melhor.id);
  });

  // Carregamento inicial assíncrono (não trava o relevo)
  carregarCatalogo();

  return {
    estado: st,
    carregarCatalogo: carregarCatalogo,
    abrirPonto: abrirPonto,
    fecharPonte: fecharPonte,
    defineCortina: function (pct) { st.cortina = Math.max(0, Math.min(100, pct)); atualizaCortinaUI(); },
    defineOpacidade: function (pct) { st.opacidade = Math.max(10, Math.min(100, pct)); atualizaCortinaUI(); },
    reancora: function () { sobeInstanciasPinos(); },
    atualiza: function (pose, vp, ox, oz, W, H) {
      st.ultimoVP = vp;
      st.ultimoOrgX = ox;
      st.ultimoOrgZ = oz;
      st.ultimoW = W;
      st.ultimoH = H;
      if (st.ativo) {
        aplicaPatchDoItem(st.ativo);
        return;
      }
      if (!st.aplicarPatches || !st.itens.length) {
        aplicaPatchDoItem(null);
        return;
      }
      // Ativa automaticamente o patch calibrado mais próximo quando a câmera entra no raio do ponto
      var melhor = null, bestD = 1e9;
      for (var i = 0; i < st.itens.length; i++) {
        var it = st.itens[i];
        var raio = (it.paleta_real && it.paleta_real.patch_3d && it.paleta_real.patch_3d.raio_m) || 1600;
        var d = Math.hypot(pose.x - it._x, pose.z - it._z);
        if (d < raio && d < bestD) { bestD = d; melhor = it; }
      }
      aplicaPatchDoItem(melhor);
    },
    desenha: function (Rc, glCtx) {
      if (!st.visivelPinos || st.nInst <= 0) return;
      Rc.usa(prog);
      glCtx.bindVertexArray(vao);
      glCtx.drawArraysInstanced(glCtx.TRIANGLES, 0, geo.count, st.nInst);
      Rc.conta(geo.count, st.nInst);
      glCtx.bindVertexArray(null);
    }
  };
}
