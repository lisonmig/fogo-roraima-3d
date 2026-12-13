/* gl/pupila.js — adaptação do olho à luz (exposição automática). Custo de GPU: zero (só um número por quadro).
   Luz da cena ESTIMADA pelo dossel em volta: em cima da câmera e à frente, para onde se olha.
   Medido no próprio motor (exposição travada em 1, 09:30, céu com poucas nuvens): brilho médio da tela 0,205 dentro da mata
   e 0,547 no lavrado aberto; em luz linear a mata recebe ~1/7 do campo. LUZ_SOB_DOSSEL = 0,2 cobre isso com folga.
   O olho se adapta devagar ao escuro (TAU_ESCURO ~2,5 s) e depressa ao claro (TAU_CLARO ~0,5 s): entrar na mata
   escurece e depois clareia; sair dá um clarão que estoura e volta. Adaptado, o interior fica mais escuro que o campo. */
/* 2026-12-10: EXPOENTE .62 dava exposição 2,7 sob o dossel: tudo o que pegava sol estourava (print a pé na mata 1001120).
   Jogos (régua Planet Zoo 2) adaptam só parte: a mata fica mais escura que o campo e o verde ao sol sobrevive. .36 -> ~1,8. */
export var LUZ_SOB_DOSSEL = 0.2, TAU_ESCURO = 2.5, TAU_CLARO = 0.5, EXPOENTE = 0.36, EXP_MIN = 0.7, EXP_MAX = 1.85;
var AGL_SEM_PUPILA = 30, AGL_PLENA = 18; // acima das copas não há escuro de mata

function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * @param {{dossel?:function(number,number):number, classe:function(number,number):number}} campo
 * @returns {{atualiza:function(number,object,number,boolean):number, luzCena:function(object,number,boolean):number, adaptada:function():number}}
 */
export function criaPupila(campo) {
  var La = -1; // luz a que o olho está adaptado (1 = campo aberto); -1 = ainda não começou
  /** 0 aberto .. 1 dossel fechado, no ponto */
  function cobertura(x, z) {
    if (campo.dossel) return c01((campo.dossel(x, z) - 5) / 10);
    return campo.classe(x, z) === 0 ? 0.85 : 0;
  }
  /** luz relativa da cena (1 = campo aberto ao sol) */
  function luzCena(p, agl, solAlto) {
    if (!solAlto || agl > AGL_SEM_PUPILA) return 1;
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    var aqui = cobertura(p.x, p.z);
    var frente = cobertura(p.x + fx * 6, p.z + fz * 6) * 0.45 + cobertura(p.x + fx * 15, p.z + fz * 15) * 0.35 + cobertura(p.x + fx * 32, p.z + fz * 32) * 0.2;
    /* dentro da mata olhando a clareira: mais claro; de fora olhando a parede da mata: um pouco mais escuro */
    var c = aqui * (0.55 + 0.45 * frente) + (1 - aqui) * 0.3 * frente;
    c *= 1 - c01((agl - AGL_PLENA) / (AGL_SEM_PUPILA - AGL_PLENA));
    return 1 - (1 - LUZ_SOB_DOSSEL) * c;
  }
  return {
    luzCena: luzCena,
    /** avança a adaptação dt segundos e devolve a exposição (1 = campo aberto adaptado) */
    atualiza: function (dt, p, agl, solAlto) {
      var Ls = luzCena(p, agl, solAlto);
      if (La < 0) La = Ls; // ao abrir o mundo o olho já chega adaptado
      var tau = Ls > La ? TAU_CLARO : TAU_ESCURO;
      La += (Ls - La) * (1 - Math.exp(-dt / tau));
      var e = Math.pow(La, -EXPOENTE);
      return e < EXP_MIN ? EXP_MIN : e > EXP_MAX ? EXP_MAX : e;
    },
    adaptada: function () { return La; }
  };
}
