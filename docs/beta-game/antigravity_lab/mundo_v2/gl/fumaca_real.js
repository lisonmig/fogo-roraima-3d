/* gl/fumaca_real.js — a fumaça das queimadas no ar de AGORA, no lugar da área.
   Fonte: Open-Meteo Air Quality (modelo CAMS, que assimila satélite; aberto, sem chave): AOD a 550 nm (espessura óptica
   do aerossol) e PM2,5. ESTIMADO por modelo, não medido no lugar.
   O que vira na imagem (pos.js): névoa que cresce com a distância (azul-clara na fumaça fina, marrom na grossa), véu do céu (azul-claro ou marrom pelo AOD), luz do sol
   alaranjada (a partícula fina de fumaça tira mais azul que vermelho) e raios de sol mais fortes (a luz espalha para frente).
   ?fumaca=AOD força um valor (ex.: ?fumaca=1.2 = dia de queimada forte), para comparar. */

export var AOD_LIMPO = 0.1;          // ar limpo da Amazônia: ~0,05-0,15 (o motor já tem essa névoa de base)
export var ALTURA_AEROSSOL_M = 1600; // camada onde a fumaça fica misturada: extinção perto do chão = AOD / altura
export var ANGSTROM_FUMACA = 1.6;    // fumaça de biomassa: 1,4-2,0
export var INTERVALO_FUMACA_MS = 30 * 60 * 1000; // o modelo sai de hora em hora
var LAMBDA_NM = [650, 550, 450];     // vermelho, verde, azul
var KOSCHMIEDER = 3.912;             // visibilidade = 3,912 / extinção (contraste de 2%)
var COR_FUMACA_FINA = [0.80, 0.84, 0.90]; // fumaça fina (AOD baixo): espalha mais azul (Ångström ~1,6), névoa azul-clara
var COR_FUMACA_GROSSA = [0.62, 0.50, 0.38]; // fumaça pesada (AOD 2 ou mais): marrom
var AOD_COR_MEIO = 0.5, AOD_COR_FIM = 2;    // a cor passa da fina para a grossa entre esses dois AODs (smoothstep)

function passoSuave(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/* cor da fumaça pelo AOD: mistura entre a fina e a grossa */
function corDaFumaca(aod) {
  var t = passoSuave(AOD_COR_MEIO, AOD_COR_FIM, aod);
  return COR_FUMACA_FINA.map(function (v, i) { return v + (COR_FUMACA_GROSSA[i] - v) * t; });
}

/**
 * Efeito do aerossol na imagem. aod sem dado = ar limpo. elevSolGraus: elevação do sol (graus).
 * @returns {{aod:number, beta:number, visibilidadeKm:number, tinta:number[], raios:number, cor:number[]}}
 *   beta: extinção extra por metro (além do ar limpo), para a névoa por distância;
 *   tinta: cor da luz do sol depois da fumaça (só a cor: o brilho fica com a pupila), verde = 1;
 *   raios: 0..1, força dos raios de sol na tela.
 */
export function efeitoFumaca(aod, elevSolGraus) {
  var a = typeof aod === 'number' && isFinite(aod) ? Math.max(0, Math.min(4, aod)) : AOD_LIMPO;
  var extra = Math.max(0, a - AOD_LIMPO);
  var el = isFinite(elevSolGraus) ? elevSolGraus : 45;
  var massa = 1 / Math.max(0.08, Math.sin(Math.max(1, el) * Math.PI / 180)); // sol baixo atravessa mais fumaça
  var t = LAMBDA_NM.map(function (l) { return Math.exp(-extra * Math.pow(l / 550, -ANGSTROM_FUMACA) * massa); });
  var tinta = t.map(function (v) { return Math.pow(v / t[1], 0.35); }); // 0,35: boa parte da luz já chega difusa
  return {
    aod: a,
    beta: extra / ALTURA_AEROSSOL_M,
    visibilidadeKm: KOSCHMIEDER / (a / ALTURA_AEROSSOL_M) / 1000,
    tinta: tinta,
    raios: Math.min(1, 0.3 + 0.7 * Math.min(1, extra / 0.8)),
    cor: corDaFumaca(a)
  };
}

/** palavra para o painel */
export function classeFumaca(aod) {
  if (!(aod >= 0)) return 'sem dado';
  if (aod < 0.15) return 'ar limpo';
  if (aod < 0.4) return 'pouca fumaça';
  if (aod < 1) return 'fumaça';
  return 'fumaça forte';
}

/** uma frase para o painel "medido × estimado" */
export function textoFumaca(f) {
  if (!f) return 'Fumaça no ar: sem dado agora (o mundo usa ar limpo).';
  var e = efeitoFumaca(f.aod, 45), v = e.visibilidadeKm;
  return 'FUMAÇA NO AR — ESTIMADO por modelo (' + f.fonte + (f.hora ? ', ' + String(f.hora).replace('T', ' ') : '') + '): AOD ' +
    f.aod.toFixed(2).replace('.', ',') + (isFinite(f.pm25) ? ', PM2,5 ' + Math.round(f.pm25) + ' µg/m³' : '') + ' → ' + classeFumaca(f.aod) +
    ' (visibilidade ~' + (v >= 50 ? 'mais de 50' : Math.round(v)) + ' km). A névoa, a cor do sol e os raios saem desse número.';
}

/** aerossol de agora no ponto. Resolve null se falhar: o mundo segue com ar limpo. */
export async function buscaFumaca(lat, lon) {
  var url = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3) +
    '&current=aerosol_optical_depth,pm2_5&timezone=America%2FBoa_Vista';
  try {
    var r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var j = await r.json(), c = j && j.current;
    if (!c || typeof c.aerosol_optical_depth !== 'number') throw new Error('resposta sem AOD');
    return { aod: c.aerosol_optical_depth, pm25: typeof c.pm2_5 === 'number' ? c.pm2_5 : NaN, hora: c.time, fonte: 'CAMS via Open-Meteo' };
  } catch (e) {
    console.warn('fumaça real: aerossol indisponível —', e && e.message);
    return null;
  }
}

/**
 * Liga a fumaça aos uniformes U (U.fumaca = efeitoFumaca). atualiza() a cada quadro é barato (recalcula a cada 20 s).
 * @param {object} U uniformes do motor (usa U.sol para a massa de ar)
 * @param {{lat:number, lon:number}} area
 * @param {string} busca location.search
 * @param {function(object)} [aoChegar] chamado quando chega um dado novo (para o painel)
 */
export function criaFumacaReal(U, area, busca, aoChegar) {
  var q = new URLSearchParams(busca || ''), txt = q.get('aod');
  if (txt == null) txt = q.get('fumaca'); // ?aod= e ?fumaca= são o mesmo teste
  var forca = parseFloat(String(txt).replace(',', '.'));
  var desliga = q.get('pos') === '0'; // ?pos=0: o painel mostra o dado, mas o motor fica com ar limpo (sem névoa nem raios)
  var dado = isFinite(forca) ? { aod: forca, pm25: NaN, hora: '', fonte: 'valor de teste (?aod=)', teste: true } : null, ultimo = -1e9;
  async function renova() {
    var f = await buscaFumaca(area.lat, area.lon);
    if (f) { dado = f; ultimo = -1e9; if (aoChegar) aoChegar(f); }
    else if (!dado && aoChegar) aoChegar(null); // falha na primeira busca: o painel diz "sem dado"; depois, mantém o último dado
  }
  if (!isFinite(forca)) { renova(); setInterval(renova, INTERVALO_FUMACA_MS); } else if (aoChegar) aoChegar(dado);
  U.fumaca = efeitoFumaca(desliga ? null : dado && dado.aod, 45);
  return {
    dado: function () { return dado; },
    atualiza: function (agoraMs) {
      if (agoraMs - ultimo < 20000) return;
      ultimo = agoraMs;
      var el = Math.asin(Math.max(-1, Math.min(1, U.sol[1]))) * 180 / Math.PI;
      U.fumaca = efeitoFumaca(desliga ? null : dado && dado.aod, el);
    }
  };
}
