/* gl/ceu_real.js — o céu de Roraima de AGORA: sol na posição real (hora + latitude/longitude da área)
   e tempo ao vivo (nuvens e chuva) do Open-Meteo, aberto e sem chave.
   Eixos do mundo: norte = -z, leste = +x, cima = +y.
   Parâmetros de teste na URL: ?hora=18:10 (hora local de Boa Vista, UTC-4) e
   ?tempo=limpo|poucas|cumulos|pancadas|tempestade|nublado|estratos|chuva|cirros|altocumulos|veu.
   Ajuste fino por cima do tempo: ?cape=J/kg &base=m (base da nuvem) &baixas= &medias= &altas= (0..1). */

import { atmosfera } from './generos_nuvem.js';

var GRAU = Math.PI / 180;
var FUSO_RR_H = -4; // Roraima não tem horário de verão
var INTERVALO_TEMPO_MS = 10 * 60 * 1000; // o tempo ao vivo é buscado de novo a cada 10 min

/**
 * Posição do sol (algoritmo simplificado da NOAA, erro < 0,5°).
 * @param {Date} data
 * @param {number} lat graus
 * @param {number} lon graus (oeste negativo)
 * @returns {{elev:number, azim:number}} elevação e azimute em graus (azimute 0 = norte, 90 = leste)
 */
export function posicaoSol(data, lat, lon) {
  var jd = data.getTime() / 86400000 + 2440587.5, n = jd - 2451545.0;
  var L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * GRAU;
  var lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * GRAU;
  var eps = (23.439 - 0.0000004 * n) * GRAU;
  var dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  var ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  var gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  var ha = ((gmst * 15 + lon) * GRAU - ra);
  var phi = lat * GRAU;
  var sinEl = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
  var elev = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  var az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { elev: elev / GRAU, azim: ((az / GRAU) + 360) % 360 };
}

/** @returns {number[]} vetor unitário apontando PARA o sol, nos eixos do mundo */
export function vetorSol(elev, azim) {
  var e = elev * GRAU, a = azim * GRAU, c = Math.cos(e);
  return [Math.sin(a) * c, Math.sin(e), -Math.cos(a) * c];
}

function mistura(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function passo(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/* paleta por elevação do sol: noite, crepúsculo, dourado, dia */
var ZEN = { noite: [0.03, 0.05, 0.11], crep: [0.16, 0.20, 0.38], dour: [0.25, 0.42, 0.72], dia: [0.18, 0.44, 0.90] };
var HOR = { noite: [0.06, 0.08, 0.13], crep: [0.80, 0.56, 0.44], dour: [0.86, 0.76, 0.64], dia: [0.60, 0.75, 0.93] };
var CINZA_CHUVA = [0.50, 0.53, 0.56];

/**
 * Cores do céu e da névoa para uma elevação de sol e um tempo.
 * @param {number} elev graus
 * @param {{nuvens:number, chuva:number}} tempo nuvens 0..1, chuva em mm/h
 * @returns {{zenite:number[], fogCor:number[], brilho:number, nuvens:number, fogFator:number}}
 */
export function coresCeu(elev, tempo) {
  var t = tempo || { nuvens: 0.3, chuva: 0 };
  var noiteCrep = passo(-10, -1, elev), crepDour = passo(-1, 6, elev), dourDia = passo(6, 20, elev);
  var zen = mistura(mistura(mistura(ZEN.noite, ZEN.crep, noiteCrep), ZEN.dour, crepDour), ZEN.dia, dourDia);
  var hor = mistura(mistura(mistura(HOR.noite, HOR.crep, noiteCrep), HOR.dour, crepDour), HOR.dia, dourDia);
  var chuva = Math.min(1, (t.chuva || 0) / 4); // 4 mm/h ou mais = chuva forte
  var cobre = Math.max(t.nuvens || 0, chuva, (t.codigo === 3 ? 0.85 : 0));
  var claro = 0.2 + 0.8 * passo(-8, 4, elev); // de noite fica a luz da lua: escuro, mas dá para ver os vultos
  var cinzaBase = mistura([0.64, 0.67, 0.71], [0.46, 0.49, 0.53], chuva);
  var cinza = mistura(cinzaBase, [0.05, 0.05, 0.06], 1 - passo(-6, 6, elev));
  // abaixo de 65% de cobertura o céu segue azul (nuvem só clareia um pouco); acima, fecha como antes (céu nublado/chuva)
  var mixZen = cobre > 0.65 ? Math.min(0.95, cobre * 0.88 + chuva * 0.12) : cobre * 0.35;
  var mixHor = cobre > 0.65 ? Math.min(0.92, cobre * 0.76 + chuva * 0.18) : cobre * 0.3;
  zen = mistura(zen, cinza, mixZen);
  hor = mistura(hor, cinza, mixHor);
  return {
    zenite: zen, fogCor: hor,
    brilho: claro * (1 - chuva * 0.30 - Math.max(0, cobre - 0.65) * 0.12),
    nuvens: Math.min(1, cobre),
    fogFator: 1 - chuva * 0.65 // chuva encurta a visibilidade
  };
}

/** Descrição legível em português para código WMO (Open-Meteo). */
export function descricaoWmo(codigo) {
  var c = Number(codigo);
  if (c === 0) return 'Céu limpo';
  if (c === 1) return 'Predominantemente limpo';
  if (c === 2) return 'Parcialmente nublado';
  if (c === 3) return 'Nublado / encoberto';
  if (c === 45 || c === 48) return 'Nevoeiro';
  if (c >= 51 && c <= 57) return 'Garoa';
  if (c >= 61 && c <= 65) return 'Chuva';
  if (c === 66 || c === 67) return 'Chuva congelante';
  if (c >= 80 && c <= 82) return 'Pancadas de chuva';
  if (c >= 95 && c <= 99) return 'Trovoada';
  return 'Tempo variável';
}

/* tempos de teste: temperatura e orvalho dão a BASE (Espy), CAPE dá o crescimento; valores típicos de Roraima, não medidos */
var TESTES = {
  limpo: { nuvens: 0.05, baixas: 0.03, medias: 0.02, altas: 0.02, chuva: 0, codigo: 0, temp: 33, orvalho: 20, cape: 200 },
  poucas: { nuvens: 0.3, baixas: 0.3, medias: 0.15, altas: 0.1, chuva: 0, codigo: 2, temp: 31, orvalho: 21, cape: 400 },
  cumulos: { nuvens: 0.45, baixas: 0.45, altas: 0.2, temp: 31, orvalho: 23, cape: 1400 },
  pancadas: { nuvens: 0.5, baixas: 0.5, medias: 0.4, altas: 0.4, chuva: 0, codigo: 81, temp: 31, orvalho: 24, cape: 2200 }, /* aqui não chove, mas há chuva ao longe */
  tempestade: { nuvens: 0.65, baixas: 0.45, medias: 0.3, altas: 0.5, temp: 32, orvalho: 24, cape: 3400, codigo: 95 },
  nublado: { nuvens: 0.92, baixas: 0.55, medias: 0.78, altas: 0.90, chuva: 0, codigo: 3, temp: 28, orvalho: 22, cape: 60 },
  estratos: { nuvens: 0.9, baixas: 0.9, temp: 24, orvalho: 23.2, cape: 0 },
  chuva: { nuvens: 1, baixas: 0.85, medias: 0.9, altas: 0.95, chuva: 6, codigo: 63, temp: 24, orvalho: 23, cape: 100 },
  cirros: { nuvens: 0.35, baixas: 0.05, altas: 0.6, temp: 33, orvalho: 19, cape: 150 },
  altocumulos: { nuvens: 0.5, baixas: 0.08, medias: 0.6, altas: 0.15, temp: 31, orvalho: 20, cape: 250 },
  veu: { nuvens: 0.6, baixas: 0.05, medias: 0.1, altas: 0.92, temp: 32, orvalho: 20, cape: 150 }
};

/** lê ?hora=HH:MM e ?tempo=... da URL; null = usar o real */
export function lerTeste(busca) {
  var p = new URLSearchParams(busca || ''), h = p.get('hora'), tp = p.get('tempo'), data = null, tempo = null;
  var m = h && /^(\d{1,2}):?(\d{2})?$/.exec(h);
  if (m) {
    var agora = new Date(), loc = new Date(agora.getTime() + FUSO_RR_H * 3600000);
    data = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), +m[1] - FUSO_RR_H, +(m[2] || 0)));
  }
  var T = TESTES[tp];
  if (T) tempo = Object.assign({ chuva: 0, fonte: 'teste', descricao: T.codigo != null ? descricaoWmo(T.codigo) : 'Teste: ' + tp }, T);
  if (tempo) { // ajuste fino pela URL (só em teste)
    [['cape', 'cape'], ['baixas', 'baixas'], ['medias', 'medias'], ['altas', 'altas']].forEach(function (k) { var v = parseFloat(p.get(k[0])); if (isFinite(v)) tempo[k[1]] = v; });
    var b = parseFloat(p.get('base')); if (isFinite(b)) { tempo.temp = 30; tempo.orvalho = 30 - b / 125; }
  }
  return { data: data, tempo: tempo };
}

function num(v, padrao) { return typeof v === 'number' && isFinite(v) ? v : padrao; }

/** códigos WMO de pancada e trovoada (80-82, 95-99): chuva em parte do céu, mesmo se aqui está seco */
export function forcaPancadas(codigo) {
  if (codigo >= 95) return 1;
  if (codigo >= 80 && codigo <= 82) return 0.45 + 0.25 * (codigo - 80);
  if (codigo >= 61 && codigo <= 65) return 0.5; // chuva comum: algumas nuvens despejando à vista
  return 0;
}

/**
 * Vento nas nuvens (m/s, eixos do mundo) a partir do vento a 10 m: velocidade km/h e direção DE ONDE sopra (graus).
 * Na altura das nuvens o vento é ~2x o de superfície. Sem dado: alísio de leste-nordeste.
 */
export function ventoNasNuvens(kmh, de) {
  if (!isFinite(kmh) || !isFinite(de)) return [-5, 1.5];
  var v = Math.max(2, Math.min(18, kmh / 3.6 * 2)), para = (de + 180) * GRAU; // sopra PARA o lado oposto
  return [Math.sin(para) * v, -Math.cos(para) * v];
}

/** tempo de agora no ponto (Open-Meteo). Resolve null se falhar: o céu segue com o último valor. */
export async function buscaTempo(lat, lon) {
  var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3) +
    '&current=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,wind_speed_10m,wind_direction_10m,temperature_2m,relative_humidity_2m&timezone=America%2FBoa_Vista';
  var mais = url.replace('&current=cloud_cover,', '&current=cloud_cover,cape,dew_point_2m,');
  try {
    var r = await fetch(mais);
    if (!r.ok) r = await fetch(url); // sem o CAPE e o ponto de orvalho (se o serviço recusar): o céu segue com o básico
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var j = await r.json(), c = j && j.current;
    if (!c || typeof c.cloud_cover !== 'number') throw new Error('resposta sem current');
    return {
      nuvens: c.cloud_cover / 100,
      baixas: num(c.cloud_cover_low, c.cloud_cover) / 100,
      medias: num(c.cloud_cover_mid, 0) / 100,
      altas: num(c.cloud_cover_high, 0) / 100,
      chuva: +c.precipitation || 0,
      codigo: c.weather_code,
      descricao: descricaoWmo(c.weather_code),
      vento: num(c.wind_speed_10m, NaN),
      ventoDe: num(c.wind_direction_10m, NaN),
      tempC: num(c.temperature_2m, NaN),
      temp: num(c.temperature_2m, NaN),
      orvalho: num(c.dew_point_2m, NaN),
      cape: num(c.cape, NaN),
      umidade: num(c.relative_humidity_2m, NaN),
      hora: c.time,
      fonte: 'Open-Meteo'
    };
  } catch (e) {
    console.warn('céu real: tempo ao vivo indisponível —', e && e.message);
    return null;
  }
}

/**
 * Liga o céu real aos uniformes U do motor. Chame atualiza() a cada quadro (barato: só recalcula a cada 20 s).
 * @param {object} U uniformes do motor (sol, zenite, fogCor, brilho, nuvens, fogFator)
 * @param {{lat:number, lon:number}} area
 */
export function criaCeuReal(U, area, busca, aoAtualizar) {
  var teste = lerTeste(busca), tempo = teste.tempo || { nuvens: 0.3, chuva: 0, fonte: 'padrão' };
  var ultimo = -1e9, estado = { elev: 0, azim: 0, tempo: tempo };
  var tempoReal = null;
  var ultLat = area.lat, ultLon = area.lon, ultBuscaMs = 0;
  function aplica() {
    var d = teste.data || new Date(), s = posicaoSol(d, area.lat, area.lon), c = coresCeu(s.elev, tempo);
    estado.elev = s.elev; estado.azim = s.azim; estado.data = d;
    // de noite a luz vem da lua (aprox.: lado oposto ao sol, sempre acima do horizonte)
    var e = s.elev > -4 ? Math.max(s.elev, 2) : Math.max(25, -s.elev * 0.8), a = s.elev > -4 ? s.azim : (s.azim + 180) % 360;
    var v = vetorSol(e, a);
    U.sol[0] = v[0]; U.sol[1] = v[1]; U.sol[2] = v[2];
    U.zenite = c.zenite; U.fogCor = c.fogCor; U.brilho = c.brilho; U.nuvens = c.nuvens; U.fogFator = c.fogFator; U.chuvaMmH = tempo.chuva || 0;
    U.nuvensBaixas = tempo.baixas != null ? tempo.baixas : c.nuvens * 0.8;
    U.nuvensMedias = tempo.medias != null ? tempo.medias : c.nuvens * 0.5;
    U.nuvensAltas = tempo.altas || 0;
    U.codigoTempo = tempo.codigo || 0;
    U.pancadas = forcaPancadas(tempo.codigo || 0); U.ventoNuvem = ventoNasNuvens(tempo.vento, tempo.ventoDe);
    var hl = ((d.getUTCHours() + FUSO_RR_H + 24) % 24) + d.getUTCMinutes() / 60, at = atmosfera(tempo, hl); // gêneros de nuvem (generos_nuvem.js)
    U.atmosfera = at; U.nuvensMedias = at.medias; U.nuvensAltas = at.altas; U.veuAlto = at.veu; estado.atmosfera = at;
  }
  async function renova() {
    ultLat = area.lat; ultLon = area.lon;
    ultBuscaMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    var t = await buscaTempo(area.lat, area.lon);
    if (t) {
      tempoReal = t;
      if (!teste.tempo) {
        tempo = t;
        estado.tempo = t;
        aplica();
        ultimo = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (aoAtualizar) aoAtualizar(estado);
      }
    }
  }
  if (!teste.tempo) { renova(); setInterval(renova, INTERVALO_TEMPO_MS); } else { renova(); }
  return {
    estado: estado,
    atualiza: function (agoraMs) {
      if (!teste.tempo && Math.hypot(area.lat - ultLat, area.lon - ultLon) > 0.35 && agoraMs - ultBuscaMs > 15000) {
        renova();
      }
      if (agoraMs - ultimo > 20000) { ultimo = agoraMs; aplica(); }
    },
    defineTeste: function (horaStr, tempoStr) {
      var q = new URLSearchParams();
      if (horaStr) q.set('hora', horaStr);
      if (tempoStr) q.set('tempo', tempoStr);
      var t = lerTeste('?' + q.toString());
      if (horaStr !== undefined) teste.data = t.data;
      if (tempoStr !== undefined) {
        teste.tempo = t.tempo;
        tempo = t.tempo || tempoReal || { nuvens: 0.3, chuva: 0, fonte: 'padrão' };
        estado.tempo = tempo;
      }
      aplica();
      ultimo = performance.now();
      if (aoAtualizar) aoAtualizar(estado);
    },
    /** Trava o sol na data/hora exata (Date ou ISO-8601) de uma foto de campo. */
    defineData: function (dataOuIso, tempoStr) {
      var d = dataOuIso instanceof Date ? dataOuIso : new Date(dataOuIso);
      if (isNaN(d.getTime())) return;
      teste.data = d;
      if (tempoStr !== undefined) {
        var t = lerTeste('?tempo=' + encodeURIComponent(tempoStr || ''));
        teste.tempo = t.tempo;
        tempo = t.tempo || tempoReal || { nuvens: 0.3, chuva: 0, fonte: 'padrão' };
        estado.tempo = tempo;
      }
      aplica();
      ultimo = performance.now();
      if (aoAtualizar) aoAtualizar(estado);
    },
    /** Restaura o relógio/clima definidos na URL ou ao vivo. */
    restauraReal: function () {
      var orig = lerTeste(busca);
      teste.data = orig.data;
      teste.tempo = orig.tempo;
      tempo = orig.tempo || tempoReal || { nuvens: 0.3, chuva: 0, fonte: 'padrão' };
      estado.tempo = tempo;
      aplica();
      ultimo = performance.now();
      if (aoAtualizar) aoAtualizar(estado);
    }
  };
}
