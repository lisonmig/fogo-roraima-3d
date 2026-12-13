/* ==========================================================================
   modelo.js — O "coração" do simulador de fogo no lavrado de Roraima.
   --------------------------------------------------------------------------
   Cinco perguntas, cinco respostas. É só isso que este arquivo faz:

     1. Quanta água tem no capim?          -> emcSimard() + fmcAtrasada()
     2. Como está o tempo naquela hora?    -> climaNaHora()
     3. Quão rápido a frente anda?         -> regraDoFogo()
     4. Aquilo barra o fogo?               -> barreiraBarra()
     5. Em que direção e a que velocidade? -> velocidadeNaDirecao()

   Tudo o que está aqui veio do MODELO_FOGO.md / PARA_O_SIMULADOR.md do
   projeto "Fogo em Roraima 3D". Nenhuma conta nova foi inventada: as
   fórmulas são as mesmas que o laboratório 3D já usa (extraídas de
   imv.js: calculaRegraLavrado, simardEMC, interpClimaLavrado24h), para
   que exista UMA fonte de verdade — e não duas que se contradizem.

   Roda no navegador (window.ModeloFogo) e no Node (module.exports).
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModeloFogo = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------
     0. Constantes físicas do modelo SPITFIRE-Rothermel.
        sigma = 66 cm-1 é a "finura" do capim (superfície/volume).
        Todas as outras constantes são derivadas dela, como em Rothermel
        (1972) e Thonicke et al. (2010).
     ------------------------------------------------------------------ */
  var SIGMA = 66;                                   // cm^-1
  var RHO_P = 513;                                  // kg/m3 (densidade da partícula)
  var BETA_OP = 0.200395 * Math.pow(SIGMA, -0.8189);// compactação ótima
  var GAMMA_MAX = 1 / (0.0591 + 2.926 * Math.pow(SIGMA, -1.5));
  var A = 8.9033 * Math.pow(SIGMA, -0.7913);
  var C = 7.47 * Math.exp(-0.8711 * Math.pow(SIGMA, 0.55));
  var B = 0.15988 * Math.pow(SIGMA, 0.54);
  /* ATENÇÃO — divergência encontrada no imv.js do laboratório 3D:
     lá está escrito  0.715 * exp(-0.01094 * sigma)
     aqui está        0.7515 * exp(-0.01094 * sigma)
     O valor correto (e o usado no validar_modelo_lavrado.py, que gerou a
     tabela publicada) é 0.7515. O 0.715 do imv.js deixa o fogo do 3D
     ~1% mais lento que o modelo validado. É um caractere. */
  var E = 0.7515 * Math.exp(-0.01094 * SIGMA);
  var EPS = Math.exp(-4.528 / SIGMA);
  // eta_s = 0.174 * se^-0.19 com se = 0.01 (Rothermel). No imv.js está
  // fixado em 0.41739, que é este mesmo número arredondado.
  var ETA_S = 0.174 * Math.pow(0.01, -0.19);

  var H_CALOR = 18000;      // kJ/kg — poder calorífico do capim
  var ME = 0.30;            // 30%: acima disto o capim não pega fogo (umidade de extinção)
  var CARGA_LIMPO = 0.25516;// kg/m2 — campo limpo  (2.551,6 kg/ha, Barbosa & Fearnside 2005)
  var CARGA_SUJO = 0.32617; // kg/m2 — campo sujo   (3.261,7 kg/ha)
  var RHO_B_LIMPO = 1.68;   // kg/m3 — densidade aparente do campo limpo
  var RHO_B_SUJO = 2.00;    // kg/m3 — densidade aparente do campo sujo

  /* ------------------------------------------------------------------
     1. UMIDADE DO CAPIM

     O ar "quer" deixar o capim numa umidade de equilíbrio (EMC) que
     depende da temperatura e da umidade relativa (Simard, 1968).
     Mas o capim não obedece na hora: ele chega lá devagar, com atraso
     de ~1 hora (Fosberg & Deeming, 1971). É isto que faz o fogo
     enfraquecer de madrugada e acordar no meio da manhã.
     ------------------------------------------------------------------ */
  function emcSimard(T, UR) {
    var tf = 1.8 * T + 32;                    // temperatura em Fahrenheit
    if (UR < 10) {
      return 0.03229 + 0.281073 * UR - 0.000578 * UR * tf;
    }
    if (UR <= 50) {
      return 2.22749 + 0.160107 * UR - 0.014784 * tf;
    }
    return 21.0606 + 0.005565 * UR * UR - 0.00035 * UR * tf - 0.483199 * UR;
  }

  // Atraso de 1 hora: fmcNovo = emc + (fmcVelho - emc) * e^-dt
  function fmcAtrasada(fmcAnterior, emc, horas) {
    var dt = (typeof horas === 'number') ? horas : 1;
    return emc + (fmcAnterior - emc) * Math.exp(-dt);
  }

  // Piso de seca acumulada: depois de muitos dias sem chuva, o capim
  // não consegue ficar mais úmido do que este teto.
  function fmcComPisoDeSeca(fmc, diasSemChuva) {
    if (typeof diasSemChuva !== 'number') return fmc;
    var teto = ME * 100 * Math.exp(-0.001 * Math.max(0, diasSemChuva) * 18);
    return Math.min(fmc, teto);
  }

  /* ------------------------------------------------------------------
     2. O DIA TÍPICO DE SECA EM BOA VISTA

     Uma linha por hora (00h..23h): temperatura, umidade relativa,
     vento a 10 m e a umidade do capim já calculada. Vem da estação
     INMET A135 (médias de dez-mar 2022-2024, horário de Roraima).
     ------------------------------------------------------------------ */
  var CLIMA_24H = [
    { hora: 0,  T: 26.5, UR: 64.5, u10: 1.92, fmc: 11.0 },
    { hora: 1,  T: 26.1, UR: 66.5, u10: 1.90, fmc: 11.4 },
    { hora: 2,  T: 25.7, UR: 68.1, u10: 2.00, fmc: 11.9 },
    { hora: 3,  T: 25.4, UR: 69.7, u10: 2.09, fmc: 12.3 },
    { hora: 4,  T: 25.1, UR: 70.8, u10: 2.17, fmc: 12.6 },
    { hora: 5,  T: 24.9, UR: 71.7, u10: 2.20, fmc: 12.9 },
    { hora: 6,  T: 24.6, UR: 72.6, u10: 2.21, fmc: 13.2 },
    { hora: 7,  T: 25.0, UR: 71.3, u10: 2.35, fmc: 13.1 },
    { hora: 8,  T: 26.4, UR: 65.8, u10: 2.95, fmc: 12.1 },
    { hora: 9,  T: 28.1, UR: 58.8, u10: 3.33, fmc: 10.9 },
    { hora: 10, T: 29.8, UR: 52.4, u10: 3.43, fmc: 10.0 },
    { hora: 11, T: 31.0, UR: 48.0, u10: 3.35, fmc: 9.1  },
    { hora: 12, T: 31.9, UR: 44.7, u10: 3.17, fmc: 8.4  },
    { hora: 13, T: 32.6, UR: 42.1, u10: 2.99, fmc: 7.9  },
    { hora: 14, T: 33.0, UR: 40.8, u10: 2.79, fmc: 7.6  },
    { hora: 15, T: 33.0, UR: 40.6, u10: 2.66, fmc: 7.5  },
    { hora: 16, T: 32.7, UR: 41.6, u10: 2.43, fmc: 7.5  },
    { hora: 17, T: 32.0, UR: 43.5, u10: 2.30, fmc: 7.7  },
    { hora: 18, T: 30.7, UR: 47.5, u10: 1.98, fmc: 8.2  },
    { hora: 19, T: 29.6, UR: 51.5, u10: 1.78, fmc: 9.0  },
    { hora: 20, T: 28.8, UR: 54.7, u10: 1.91, fmc: 9.4  },
    { hora: 21, T: 28.2, UR: 57.6, u10: 2.06, fmc: 9.8  },
    { hora: 22, T: 27.6, UR: 60.2, u10: 2.06, fmc: 10.2 },
    { hora: 23, T: 27.0, UR: 62.4, u10: 2.00, fmc: 10.6 }
  ];

  function lerp(a, b, f) { return a + (b - a) * f; }

  // Clima em qualquer hora (aceita 14.5 = 14h30) com interpolação linear.
  function climaNaHora(h) {
    var hr = ((h % 24) + 24) % 24;
    var i0 = Math.floor(hr) % 24;
    var i1 = (i0 + 1) % 24;
    var f = hr - Math.floor(hr);
    var a = CLIMA_24H[i0], b = CLIMA_24H[i1];
    return {
      hora: hr,
      T: lerp(a.T, b.T, f),
      UR: lerp(a.UR, b.UR, f),
      u10: lerp(a.u10, b.u10, f),
      fmc: lerp(a.fmc, b.fmc, f)
    };
  }

  /* ------------------------------------------------------------------
     3. A REGRA DO FOGO (lavrado)

     Entra: vento, umidade do capim, tipo de campo, declive.
     Sai:   velocidade da cabeça, da cauda e do flanco (m/min),
            razão comprimento/largura da elipse, intensidade (kW/m)
            e altura da chama (m).

     A ideia em uma frase: o fogo só anda se o capim estiver seco
     (FMC < 30%) e houver vento (>= 1 m/s); quanto mais vento e mais
     seco, mais rápido; a chama só é alta se muita energia passar por
     metro de frente por segundo.
     ------------------------------------------------------------------ */
  function regraDoFogo(entrada) {
    var o = entrada || {};
    var u10 = (typeof o.u10 === 'number') ? o.u10 : 2.0;
    var fmcPct = (typeof o.fmcPct === 'number') ? o.fmcPct : 10.0;
    var campoLimpo = !!o.campoLimpo;
    var declivePct = (typeof o.declivePct === 'number') ? o.declivePct : 0;
    var cargaFator = (typeof o.cargaFator === 'number') ? o.cargaFator : 1.0;

    var fmc = fmcPct / 100.0;

    // Regra de extinção: capim úmido demais ou ar parado.
    if (fmc >= ME || u10 < 1.0) {
      return {
        extinto: true,
        motivo: (fmc >= ME) ? 'capim úmido demais (FMC >= 30%)' : 'vento abaixo de 1,0 m/s',
        rosCabeca: 0, rosCauda: 0, rosFlanco: 0, lb: 1.0,
        intensidade: 0, lChama: 0, phiVento: 0, fmc: fmcPct
      };
    }

    var w = (campoLimpo ? CARGA_LIMPO : CARGA_SUJO) * cargaFator; // kg/m2
    var rhoB = campoLimpo ? RHO_B_LIMPO : RHO_B_SUJO;
    var beta = rhoB / RHO_P;
    var rB = beta / BETA_OP;
    var gammaP = GAMMA_MAX * Math.pow(rB, A) * Math.exp(A * (1.0 - rB));

    var rm = fmc / ME;                                   // 0 = seco, 1 = no limite
    var etaM = Math.max(0.0, 1.0 - 2.59 * rm + 5.11 * rm * rm - 3.52 * rm * rm * rm);

    // Intensidade reativa: quanta energia a frente libera por unidade de área.
    var IR = gammaP * (0.945 * w) * H_CALOR * etaM * ETA_S;
    // Fração da energia que realmente aquece o combustível à frente.
    var xi = Math.exp((0.792 + 3.7597 * Math.sqrt(SIGMA)) * (beta + 0.1)) /
             (192.0 + 7.9095 * SIGMA);

    // Vento no nível do capim (a 60 cm o vento é ~60% do vento a 10 m).
    var uFwd = 0.6 * u10 * 60.0;                          // m/min
    var phiVento = C * Math.pow(3.281 * uFwd, B) * Math.pow(rB, -E);

    var Qig = 581.0 + 2594.0 * fmc;                       // kJ/kg para acender
    var thetaDeg = Math.atan(declivePct * 0.01) * (180.0 / Math.PI);

    var rosCabeca = (IR * xi * (1.0 + phiVento)) / (rhoB * EPS * Qig) *
                    Math.exp(0.069 * thetaDeg);

    // Elipse: o vento alonga o fogo. WSV em km/h (Wotton et al., 2009).
    var wsv = 3.6 * u10;
    var lb = (wsv >= 1.0) ? 1.1 * Math.pow(wsv, 0.464) : 1.0;

    var rosCauda = rosCabeca * Math.exp(-0.012 * uFwd);
    var rosFlanco = (rosCabeca + rosCauda) / (2.0 * lb);

    // 90% da carga fina queima de fato.
    var intensidade = H_CALOR * (w * 0.90) * (rosCabeca / 60.0); // kW/m
    var lChama = Math.sqrt(intensidade / 300.0);                 // m (Byram)

    if (!(intensidade >= 50.0) || !isFinite(rosCabeca)) {
      return {
        extinto: true,
        motivo: 'fogo fraco demais (intensidade < 50 kW/m)',
        rosCabeca: 0, rosCauda: 0, rosFlanco: 0, lb: lb,
        intensidade: intensidade || 0, lChama: 0, phiVento: phiVento, fmc: fmcPct
      };
    }

    return {
      extinto: false,
      motivo: '',
      rosCabeca: rosCabeca,
      rosCauda: rosCauda,
      rosFlanco: rosFlanco,
      lb: lb,
      intensidade: intensidade,
      lChama: lChama,
      phiVento: phiVento,
      fmc: fmcPct
    };
  }

  /* ------------------------------------------------------------------
     4. BARREIRAS

     Uma barreira (aceiro, estrada, trilha) só segura o fogo se for mais
     larga que a chama. A regra do projeto: largura >= 1,5 x altura da
     chama. É por isso que um aceiro de 2 m segura fogo de chama baixa
     e falha quando o vento levanta a chama para 3 m.
     ------------------------------------------------------------------ */
  function barreiraBarra(larguraM, lChamaM) {
    return larguraM >= 1.5 * lChamaM;
  }

  /* ------------------------------------------------------------------
     5. VELOCIDADE EM CADA DIREÇÃO

     A frente anda para onde o vento empurra (cabeça). Contra o vento,
     devagar (cauda). De lado, no meio do caminho (flanco). Aqui
     interpolamos suavemente entre esses três valores medidos, então:

       angulo =   0 -> rosCabeca
       angulo =  90 -> rosFlanco
       angulo = 180 -> rosCauda
     ------------------------------------------------------------------ */
  function velocidadeNaDirecao(regra, anguloGraus) {
    if (!regra || regra.extinto) return 0;
    var a = Math.abs(((anguloGraus % 360) + 360) % 360);
    if (a > 180) a = 360 - a;
    if (a <= 90) {
      var w1 = (1 + Math.cos(2 * a * Math.PI / 180)) / 2;
      return regra.rosFlanco + (regra.rosCabeca - regra.rosFlanco) * w1;
    }
    var b = a - 90;
    var w2 = (1 - Math.cos(2 * b * Math.PI / 180)) / 2;
    return regra.rosFlanco + (regra.rosCauda - regra.rosFlanco) * w2;
  }

  return {
    CONST: {
      SIGMA: SIGMA, RHO_P: RHO_P, H_CALOR: H_CALOR, ME: ME,
      CARGA_LIMPO: CARGA_LIMPO, CARGA_SUJO: CARGA_SUJO
    },
    CLIMA_24H: CLIMA_24H,
    emcSimard: emcSimard,
    fmcAtrasada: fmcAtrasada,
    fmcComPisoDeSeca: fmcComPisoDeSeca,
    climaNaHora: climaNaHora,
    regraDoFogo: regraDoFogo,
    barreiraBarra: barreiraBarra,
    velocidadeNaDirecao: velocidadeNaDirecao
  };
}));
