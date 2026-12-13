/* jogo/clima_dinamico.js — Ciclo dia/noite completo, clima tropical dinâmico de Roraima,
   hidrologia progressiva (acúmulo de água, alagamento, lama e evaporação), raios/trovões
   e efeitos cinematográficos na lente 2D (gotas de chuva, arco-íris, DoF, subaquático). */

import { posicaoSol, vetorSol, coresCeu } from '../gl/ceu_real.js';

export var ESTADOS_CLIMA = ['limpo', 'nublado', 'chuva_tropical', 'tempestade', 'pos_chuva'];

var DESCRICOES_CLIMA = {
  limpo: { nome: 'Céu Limpo', icone: '☀', chuva: 0, nuvens: 0.14, vento: 0.42 },
  nublado: { nome: 'Nublado Amazônico', icone: '⛅', chuva: 0.1, nuvens: 0.72, vento: 0.65 },
  chuva_tropical: { nome: 'Chuva Tropical', icone: '🌧', chuva: 6.8, nuvens: 0.94, vento: 1.05 },
  tempestade: { nome: 'Tempestade Severa', icone: '⛈', chuva: 11.5, nuvens: 0.99, vento: 1.75 },
  pos_chuva: { nome: 'Evaporação & Arco-Íris', icone: '🌈', chuva: 0, nuvens: 0.38, vento: 0.48 }
};

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

/**
 * Cria o controlador climático e de ciclo dia/noite.
 * @param {{lat:number, lon:number, modoInicial?:string, horaInicial?:number}} opc
 */
export function criaClimaDinamico(opc) {
  opc = opc || {};
  var lat = opc.lat != null ? opc.lat : 1.91;
  var lon = opc.lon != null ? opc.lon : -61.35;

  var modo = opc.modoInicial || 'dinamico';
  var estado = modo === 'dinamico' ? 'limpo' : (DESCRICOES_CLIMA[modo] ? modo : 'limpo');
  var horaDia = opc.horaInicial != null ? opc.horaInicial : 9.5; // 09:30 hora local de Roraima
  var velocidadeTempo = 12; // 12x por padrão (~2h reais = 24h no jogo)
  var timerEstado = 95;
  var chuvaAtual = DESCRICOES_CLIMA[estado].chuva;
  var nuvensAtual = DESCRICOES_CLIMA[estado].nuvens;
  var ventoAtual = DESCRICOES_CLIMA[estado].vento;
  var ventoAng = 0.7;

  // Hidrologia progressiva do terreno
  var umidadeSolo = estado === 'chuva_tropical' || estado === 'tempestade' ? 0.65 : 0.25;
  var alagamento = 0.08;
  var evaporacao = 0;

  // Relâmpagos e trovões
  var proxRaio = 4;
  var flashRaio = 0;
  var trovaoPendente = null;

  // Temperatura e Umidade simuladas
  var tempC = 30.5;
  var umidadeRel = 72;

  // Gotas na lente (Canvas 2D)
  var gotas = [];
  for (var i = 0; i < 42; i++) {
    gotas.push({ x: Math.random(), y: Math.random(), r: 2 + Math.random() * 5.5, vy: 0.05 + Math.random() * 0.14, op: 0 });
  }

  function proximoEstadoAutomatico(atual) {
    if (atual === 'limpo') return Math.random() < 0.65 ? 'nublado' : 'limpo';
    if (atual === 'nublado') return Math.random() < 0.55 ? 'chuva_tropical' : (Math.random() < 0.5 ? 'tempestade' : 'limpo');
    if (atual === 'chuva_tropical') return Math.random() < 0.45 ? 'tempestade' : 'pos_chuva';
    if (atual === 'tempestade') return 'pos_chuva';
    return 'limpo';
  }

  function defineEstado(novo, fixar) {
    if (!DESCRICOES_CLIMA[novo]) return;
    estado = novo;
    timerEstado = 80 + Math.random() * 75;
    if (fixar) modo = novo;
  }

  function atualiza(dt, ctx) {
    ctx = ctx || {};
    // 1. Relógio 24h
    horaDia = (horaDia + (dt * velocidadeTempo) / 3600) % 24;
    if (horaDia < 0) horaDia += 24;

    // 2. Transição automática de estados climáticos
    if (modo === 'dinamico') {
      timerEstado -= dt;
      if (timerEstado <= 0) {
        defineEstado(proximoEstadoAutomatico(estado), false);
      }
    } else if (DESCRICOES_CLIMA[modo] && estado !== modo) {
      estado = modo;
    }

    var alvo = DESCRICOES_CLIMA[estado] || DESCRICOES_CLIMA.limpo;
    var kSuave = Math.min(1, dt * 0.35);
    chuvaAtual = lerp(chuvaAtual, alvo.chuva, kSuave);
    nuvensAtual = lerp(nuvensAtual, alvo.nuvens, kSuave);
    ventoAtual = lerp(ventoAtual, alvo.vento + Math.sin(horaDia * 2.1) * 0.18, kSuave);
    ventoAng += dt * 0.03 * Math.sin(horaDia * 1.3);

    // 3. Acúmulo na terra, alagamento e evaporação pós-chuva
    if (chuvaAtual > 0.4) {
      var ganho = (chuvaAtual / 12) * dt * 0.035;
      umidadeSolo = clamp(umidadeSolo + ganho, 0.1, 1);
      alagamento = clamp(alagamento + ganho * 0.72, 0.05, 1);
      evaporacao = lerp(evaporacao, 0.12, dt * 0.5);
    } else {
      var solForte = clamp((Math.sin((horaDia - 6) / 12 * Math.PI)), 0, 1);
      var secagem = (0.008 + 0.018 * solForte) * dt;
      umidadeSolo = clamp(umidadeSolo - secagem, 0.12, 1);
      alagamento = clamp(alagamento - secagem * 0.55, 0.05, 1);
      var alvoEvap = estado === 'pos_chuva' ? clamp(umidadeSolo * (0.45 + 0.55 * solForte), 0, 0.95) : 0;
      evaporacao = lerp(evaporacao, alvoEvap, dt * 0.4);
    }

    // 4. Relâmpagos e trovões na tempestade
    flashRaio = Math.max(0, flashRaio - dt * 4.5);
    if (trovaoPendente && ctx.aoTrovao) {
      trovaoPendente.espera -= dt;
      if (trovaoPendente.espera <= 0) {
        ctx.aoTrovao(trovaoPendente.forca, trovaoPendente.ang);
        trovaoPendente = null;
      }
    }
    if (estado === 'tempestade' && chuvaAtual > 5) {
      proxRaio -= dt;
      if (proxRaio <= 0) {
        proxRaio = 6 + Math.random() * 14;
        flashRaio = 0.8 + Math.random() * 0.4;
        var distKm = 0.3 + Math.random() * 2.1;
        trovaoPendente = {
          espera: distKm * 0.85,
          forca: clamp(1.1 - distKm * 0.35, 0.25, 1),
          ang: Math.random() * Math.PI * 2
        };
      }
    }

    // 5. Sol, lua, névoa e iluminação global no UBO do motor
    var dtRef = new Date(Date.UTC(2026, 8, 22, 4, 0, 0) + horaDia * 3600000);
    var solPos = posicaoSol(dtRef, lat, lon);
    var vecSol = vetorSol(solPos.elev, solPos.azim);
    var cores = coresCeu(solPos.elev, { nuvens: nuvensAtual, chuva: chuvaAtual, codigo: estado === 'tempestade' ? 95 : 0 });

    if (ctx.U) {
      var U = ctx.U;
      U.sol[0] = vecSol[0];
      U.sol[1] = vecSol[1];
      U.sol[2] = vecSol[2];
      U.nuvens = cores.nuvens;
      U.chuvaMmH = chuvaAtual;
      U.vento = ventoAtual;
      U.ventoAng = ventoAng;
      U.ventoNuvem = [Math.cos(ventoAng) * (4 + ventoAtual * 6), Math.sin(ventoAng) * (4 + ventoAtual * 6)];
      U.nuvensAltas = estado === 'limpo' ? 0.22 : 0.48;
      U.veuAlto = estado === 'nublado' ? 0.35 : 0.08;
      U.raioFlash = flashRaio;

      // Iluminação noturna com luar e clarão de raio
      var luzBase = Math.max(0.24, cores.brilho) + flashRaio * 0.75;
      U.brilho = luzBase;
      U.zenite[0] = clamp(cores.zenite[0] + flashRaio * 0.35, 0, 1);
      U.zenite[1] = clamp(cores.zenite[1] + flashRaio * 0.4, 0, 1);
      U.zenite[2] = clamp(cores.zenite[2] + flashRaio * 0.55, 0, 1);

      var evapMix = evaporacao * 0.14;
      U.fogCor = [
        clamp(cores.fogCor[0] + evapMix + flashRaio * 0.35, 0, 1),
        clamp(cores.fogCor[1] + evapMix + flashRaio * 0.4, 0, 1),
        clamp(cores.fogCor[2] + evapMix * 1.1 + flashRaio * 0.5, 0, 1)
      ];
      U.fogFator = clamp(cores.fogFator * (1 - evaporacao * 0.28), 0.24, 1);
    }

    // Atualiza altura dinâmica da água nos igarapés/baixadas quando disponível
    if (ctx.R && ctx.R.defNivel) {
      var limBase = lerp(0.44, 0.28, alagamento);
      ctx.R.defNivel({
        limAgua: limBase,
        limAgua2: clamp(limBase + 0.28, 0.54, 0.72),
        leitoExposto: clamp(1 - alagamento * 1.5, 0, 0.8),
        chaoUmido: clamp(0.45 + umidadeSolo * 0.55, 0.45, 1)
      });
    }

    // 6. Temperatura e umidade simuladas por hora + bioma + chuva
    var naMata = ctx.classe === 0;
    var cicloT = Math.sin((horaDia - 9) / 24 * Math.PI * 2);
    var alvoT = (naMata ? 26.5 : 31.0) + cicloT * (naMata ? 3.2 : 5.2) - chuvaAtual * 0.42;
    var alvoU = clamp((naMata ? 84 : 62) - cicloT * 14 + chuvaAtual * 2.2 + evaporacao * 14, 38, 99);
    tempC = lerp(tempC, alvoT, Math.min(1, dt * 0.4));
    umidadeRel = lerp(umidadeRel, alvoU, Math.min(1, dt * 0.4));

    return {
      horaDia: horaDia,
      elevSol: solPos.elev,
      azimSol: solPos.azim,
      estado: estado,
      chuva: chuvaAtual,
      nuvens: nuvensAtual,
      vento: ventoAtual,
      umidadeSolo: umidadeSolo,
      alagamento: alagamento,
      evaporacao: evaporacao,
      tempC: tempC,
      umidadeRel: umidadeRel,
      flashRaio: flashRaio
    };
  }

  /**
   * Desenha efeitos atmosféricos na lente 2D: gotas na câmera, arco-íris,
   * vinheta de profundidade de campo, fadiga/dano e subaquático.
   */
  function desenhaEfeitosLente(canvas2d, dt, params) {
    if (!canvas2d) return;
    var w = canvas2d.width = window.innerWidth;
    var h = canvas2d.height = window.innerHeight;
    var g = canvas2d.getContext('2d');
    g.clearRect(0, 0, w, h);

    params = params || {};
    var posAtivo = params.posAtivo !== false;
    var embaixoAgua = !!params.embaixoAgua;
    var molhado = params.molhado || 0;
    var vida = params.vida == null ? 100 : params.vida;
    var fadiga = params.fadiga || 0;
    var mirando = !!params.mirando;
    var dofExtra = params.dofExtra || 0;

    // 1. Efeito subaquático
    if (embaixoAgua) {
      var grdAg = g.createLinearGradient(0, 0, 0, h);
      grdAg.addColorStop(0, 'rgba(18, 88, 96, 0.42)');
      grdAg.addColorStop(1, 'rgba(6, 36, 44, 0.62)');
      g.fillStyle = grdAg;
      g.fillRect(0, 0, w, h);
    }

    // 2. Arco-íris pós-chuva (aparece no lado oposto ao sol)
    if (posAtivo && estado === 'pos_chuva' && params.elevSol > 2 && params.elevSol < 48) {
      var angOposto = ((params.azimSol + 180) % 360) * Math.PI / 180;
      var yaw = params.yaw || 0;
      var dxAng = Math.atan2(Math.sin(angOposto - (-yaw)), Math.cos(angOposto - (-yaw)));
      if (Math.abs(dxAng) < 1.1) {
        var cx = w * 0.5 + dxAng * w * 0.48;
        var cy = h * 0.72 + (params.pitch || 0) * h * 0.4;
        var raio = Math.min(w, h) * 0.58;
        g.save();
        g.globalAlpha = clamp(evaporacao * 0.38, 0.08, 0.34);
        var coresArco = ['#ff5555', '#ffa538', '#ffe852', '#52e076', '#4dc4ff', '#7c6aff'];
        for (var c = 0; c < coresArco.length; c++) {
          g.beginPath();
          g.arc(cx, cy, raio - c * 7, Math.PI * 1.05, Math.PI * 1.95);
          g.strokeStyle = coresArco[c];
          g.lineWidth = 8;
          g.stroke();
        }
        g.restore();
      }
    }

    // 3. Gotas d'água na lente da câmera (chuva ou ao sair do rio)
    if (posAtivo) {
      var intensidadeGotas = clamp(chuvaAtual / 8 + (molhado > 0.5 && !embaixoAgua ? 0.35 : 0), 0, 1);
      if (intensidadeGotas > 0.04) {
        g.save();
        for (var i = 0; i < gotas.length; i++) {
          var gt = gotas[i];
          if (intensidadeGotas > 0.05 && Math.random() < dt * 1.8 * intensidadeGotas && gt.op < 0.15) {
            gt.x = Math.random();
            gt.y = Math.random() * 0.75;
            gt.op = 0.45 + Math.random() * 0.45;
          }
          gt.y += gt.vy * dt * (0.5 + intensidadeGotas);
          gt.op = Math.max(0, gt.op - dt * 0.22);
          if (gt.y > 1.05) { gt.y = 0; gt.op = 0; }
          if (gt.op <= 0.02) continue;

          var gx = gt.x * w, gy = gt.y * h;
          g.globalAlpha = gt.op * 0.55;
          g.fillStyle = 'rgba(215, 240, 255, 0.35)';
          g.beginPath();
          g.ellipse(gx, gy, gt.r, gt.r * 1.35, 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
          g.lineWidth = 1;
          g.stroke();
        }
        g.restore();
      }
    }

    // 4. Profundidade de campo cinematográfica (vinheta suave ao mirar / modo foto) + dano
    if (posAtivo && (mirando || dofExtra > 0.05 || vida < 45 || fadiga > 0.55)) {
      var força = Math.max(mirando ? 0.48 : 0.18, dofExtra * 0.55);
      var grad = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * (mirando ? 0.26 : 0.36), w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      var corBorda = vida < 40 ? 'rgba(130, 12, 12, ' + (0.45 * (1 - vida / 40)).toFixed(2) + ')' : 'rgba(6, 10, 8, ' + força.toFixed(2) + ')';
      grad.addColorStop(1, corBorda);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    }

    // 5. Clarão residual de raio
    if (flashRaio > 0.1) {
      g.fillStyle = 'rgba(225, 240, 255, ' + (flashRaio * 0.25).toFixed(2) + ')';
      g.fillRect(0, 0, w, h);
    }

    // 6. Retícula óptica tática ao mirar com Carabina Curupira-X7
    if (params.miraLuneta) {
      g.save();
      var cxL = w * 0.5, cyL = h * 0.5, rL = Math.min(w, h) * 0.25;
      // Máscara preta total cobrindo toda a tela fora do visor circular da luneta
      g.fillStyle = 'rgba(8, 12, 10, 0.94)';
      g.beginPath();
      g.rect(0, 0, w, h);
      g.arc(cxL, cyL, rL, 0, Math.PI * 2, true);
      g.fill('evenodd');

      // Anel interno suave e borda óptica
      g.strokeStyle = 'rgba(240, 185, 91, 0.85)';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(cxL, cyL, rL, 0, Math.PI * 2); g.stroke();
      g.beginPath();
      g.moveTo(cxL - rL, cyL); g.lineTo(cxL - 12, cyL);
      g.moveTo(cxL + 12, cyL); g.lineTo(cxL + rL, cyL);
      g.moveTo(cxL, cyL - rL); g.lineTo(cxL, cyL - 12);
      g.moveTo(cxL, cyL + 12); g.lineTo(cxL, cyL + rL);
      // Marcações mil-dot nos eixos da retícula
      for (var m = -4; m <= 4; m++) {
        if (m === 0) continue;
        var off = m * (rL * 0.19);
        g.moveTo(cxL + off, cyL - 4); g.lineTo(cxL + off, cyL + 4);
        g.moveTo(cxL - 4, cyL + off); g.lineTo(cxL + 4, cyL + off);
      }
      g.stroke();

      g.fillStyle = 'rgba(91, 227, 140, 0.92)';
      g.beginPath(); g.arc(cxL, cyL, 2.5, 0, Math.PI * 2); g.fill();

      g.fillStyle = '#d7f4e0';
      g.font = '12px ui-monospace, monospace';
      g.fillText('LUNETA · ' + (params.zoom || 4.5).toFixed(1) + 'x (Scroll +/-)', cxL - rL, cyL + rL + 20);
      g.restore();
    }

    // 7. Overlay de lente teleobjetiva (quando com a câmera Arara-Pro)
    if (params.modoCameraFoto) {
      g.save();
      g.strokeStyle = 'rgba(240, 185, 91, 0.75)';
      g.lineWidth = 1.5;
      var m = 56;
      g.strokeRect(m, m, w - m * 2, h - m * 2);
      g.beginPath();
      g.arc(w * 0.5, h * 0.5, 48, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(240, 185, 91, 0.9)';
      g.font = '600 12px ui-monospace, Consolas, monospace';
      g.fillText('ARARA-PRO TELE · F/2.8 · ISO 200 · ZOOM ' + (params.zoom || 1).toFixed(1) + 'x', m + 10, m + 22);
      g.restore();
    }

    // 8. Indicador visual de animação de uso de item (Cantil, Kit Médico, Erva/Tônico)
    if (params.animItem && params.animItem.ativo) {
      var tp = params.animItem.tipo;
      var prog = clamp(params.animItem.progresso || 0, 0, 1);
      var corAnel = tp === 'agua_pura' ? '#55d0ff' : tp === 'tonico' ? '#f0b95b' : '#5be38c';
      var rotulo = tp === 'agua_pura' ? 'Bebendo Cantil…' : tp === 'kit_medico' ? 'Aplicando Kit Médico…' : 'Usando Erva / Tônico…';
      g.save();
      var cxI = w * 0.5, cyI = h * 0.71;
      g.strokeStyle = 'rgba(255,255,255,0.22)';
      g.lineWidth = 4;
      g.beginPath(); g.arc(cxI, cyI, 24, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = corAnel;
      g.beginPath(); g.arc(cxI, cyI, 24, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2); g.stroke();
      g.fillStyle = '#eef4ef';
      g.font = '700 12.5px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(rotulo, cxI, cyI + 42);
      g.restore();
    }

    // 9. Vinheta rápida do especial de fogo / contenção hídrica
    if (params.flashEspecial && params.flashEspecial.t > 0) {
      g.save();
      var aEsp = clamp(params.flashEspecial.t * 1.4, 0, 0.42);
      var gradE = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
      gradE.addColorStop(0, 'rgba(0,0,0,0)');
      gradE.addColorStop(1, params.flashEspecial.modo === 'chamas' ? 'rgba(255, 122, 34, ' + aEsp.toFixed(3) + ')' : 'rgba(74, 216, 255, ' + aEsp.toFixed(3) + ')');
      g.fillStyle = gradE;
      g.fillRect(0, 0, w, h);
      g.restore();
    }
  }

  function textoHora() {
    var h = Math.floor(horaDia) % 24;
    var m = Math.floor((horaDia - Math.floor(horaDia)) * 60);
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function serializa() {
    return { modo: modo, estado: estado, horaDia: horaDia, umidadeSolo: umidadeSolo, alagamento: alagamento, velocidadeTempo: velocidadeTempo };
  }

  function restaura(d) {
    if (!d) return;
    if (d.modo) modo = d.modo;
    if (d.estado && DESCRICOES_CLIMA[d.estado]) estado = d.estado;
    if (isFinite(d.horaDia)) horaDia = d.horaDia;
    if (isFinite(d.umidadeSolo)) umidadeSolo = d.umidadeSolo;
    if (isFinite(d.alagamento)) alagamento = d.alagamento;
    if (isFinite(d.velocidadeTempo)) velocidadeTempo = d.velocidadeTempo;
  }

  return {
    atualiza: atualiza,
    desenhaEfeitosLente: desenhaEfeitosLente,
    defineEstado: defineEstado,
    defineModo: function (m) { modo = m; if (m !== 'dinamico' && DESCRICOES_CLIMA[m]) estado = m; },
    defineHora: function (h) { horaDia = ((h % 24) + 24) % 24; },
    defineVelocidadeTempo: function (v) { velocidadeTempo = Math.max(0, v); },
    textoHora: textoHora,
    infoEstado: function () { return DESCRICOES_CLIMA[estado] || DESCRICOES_CLIMA.limpo; },
    estado: function () { return { modo: modo, estado: estado, horaDia: horaDia, chuva: chuvaAtual, nuvens: nuvensAtual, vento: ventoAtual, umidadeSolo: umidadeSolo, alagamento: alagamento, evaporacao: evaporacao, tempC: tempC, umidadeRel: umidadeRel, flashRaio: flashRaio }; },
    serializa: serializa,
    restaura: restaura
  };
}
