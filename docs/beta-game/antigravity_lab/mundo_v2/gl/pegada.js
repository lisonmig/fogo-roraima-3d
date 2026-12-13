/* gl/pegada.js — "Pegada do satélite" em GL: cada foco vira o quadrado do pixel do sensor, no chão, norte para cima.
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl), texto, legenda, contagem, estado }.
   Quando a fase do "Queimando" passa a hora da passagem, um feixe vertical acende por ~1,5 s e o quadrado
   aparece e fica. Um desenho só. Geometria e regras: pegada_logica.js.
   Tempo: a escala vem do modelo do "Queimando" (fogo.info.duracaoH). Antes de o Rever ser calculado, linear.
   Sem focos utilizáveis no modelo (plano B), a fase é a hora do modelo em cada foco (fogo.hora).
   MEDIDO: foco, satélite, FRP e hora (INPE). ESTIMADO: tamanho do pixel (nominal no nadir). Sem alocação por quadro. */
import { criaPrograma, atributo } from './nucleo.js';
import {
  montaGeometria, tempoRelativo, escalaDoTempo, faseDeValor, textoPegada, contagemPorSensor, legendaPegada, ALTURA_FEIXE_M
} from './pegada_logica.js';

var DURACAO_FEIXE_S = 1.5, PULO_MAX_FASE = 0.05, NUNCA = -1e6;

var VS = `
layout(location=0) in vec3 aP;      /* posição absoluta (m) */
layout(location=1) in vec3 aD;      /* quadrado: lado da fita (x, 0, z); feixe: (0, t, 0), t = 0 no chão, 1 no topo */
layout(location=2) in vec3 aC;      /* cor do sensor */
layout(location=3) in vec3 aF;      /* x valor do tempo (fase = valor * uInvDur); y instante do feixe (s); z tipo: 0 sólido, 1 feixe/cruz, 2 tracejado */
layout(location=4) in float aS;     /* distância ao longo da aresta (m): o vão do tracejado sai daqui */
uniform highp float uRelogio;       /* relógio da pegada (s), anda no quadro */
uniform highp float uAlturaFeixe;
uniform highp float uInvDur;        /* 1 / duração (escala do tempo); 1 no plano B */
out mediump vec4 vC;
out mediump float vF;
out highp float vS;
out mediump float vTr;
out mediump float vPt;
void main() {
  vec3 w = aP - uOrg.xyz;
  vS = aS; vTr = (aF.z > 1.5 && aF.z < 2.5) ? 1. : 0.; vPt = aF.z > 2.5 ? 1. : 0.;
  float d = length(w - uCam.xyz);
  float fase = min(1., aF.x * uInvDur);
  float a;
  vec3 col = aC;
  if (abs(aF.z - 1.) > .5) {                                    /* quadrado (sólido ou tracejado): fita com meia largura que cresce */
    float hoje = step(1.5, uFase);                              /* Hoje (fase 2): arestas mais finas e fracas */
    float hw = clamp(d * .0012, 1.2, 3.) * mix(1., .5, hoje);   /* aresta fina vista do alto (antes até 8 m) */
    w += aD * hw;
    w.y += .6 + d * .0008;                                      /* um pouco acima do relevo: não some na terra */
    float opac = aF.z > 2.5 ? .35 : (aF.z > 1.5 ? .45 : .9);    /* pontilhado (depois do modelo) 0,35; tracejado 0,45; sólido 0,9 */
    float passou = mix(1., .12, smoothstep(fase, fase + .1, uFase)); /* depois da passagem o quadrado some até 12% (em 10% da fase) */
    a = smoothstep(fase - .003, fase + .003, uFase) * opac * passou; /* aparece na hora da passagem */
  } else {                                                      /* feixe e cruz: sobe do chão, some em 1,5 s */
    float idade = uRelogio - aF.y;
    w.y += aD.y * uAlturaFeixe;
    float pulso = smoothstep(0., .18, idade) * (1. - smoothstep(.6, 1.5, idade));
    a = (idade >= 0. && idade < 1.5) ? pulso * pow(1. - aD.y, 1.6) * .45 : 0.;
    col = mix(col, vec3(1., .96, .78), .6);
  }
  vF = nevoaD(d);
  vC = vec4(col, a);
  gl_Position = uVP * vec4(w, 1.);
}`;

var FS = `
in mediump vec4 vC;
in mediump float vF;
in highp float vS;
in mediump float vTr;
in mediump float vPt;
void main() {
  if (vC.a < .004) discard;
  if (vTr > .5 && mod(vS, 80.) > 40.) discard;   /* tracejado: 40 m de traço, 40 m de vão */
  if (vPt > .5 && mod(vS, 10.) > 4.) discard;    /* pontilhado: 4 m de ponto, 6 m de vão */
  o = vec4(mix(vC.rgb, uFogCor.rgb, vF), vC.a);
}`;

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{campo: object, U: object, focos: Array<object>, lado: number, fogo?: object}} ctx
 */
export function criaPegada(gl, ctx) {
  var focos = ctx.focos || [], campo = ctx.campo, U = ctx.U, fogo = ctx.fogo || null;
  var altura = campo.chao || campo.altura;
  var P = criaPrograma(gl, 'pegada', { vs: VS, fs: FS });
  var maxTRel = Math.max(0, ...tempoRelativo(focos).filter(Number.isFinite));
  var atual = null, infoVisto, modo = 'linear', invDur = 1, fases = [], valoresDet = [];
  var relogio = 0, fasePrev = U.fase, estado = { quadros: 0, feixes: 0, reconstrucoes: 0, modo: modo };

  /* monta a geometria com a escala atual e manda os buffers para a GPU (um VAO novo por reconstrução) */
  function reconstroi() {
    var info = fogo && fogo.info ? fogo.info : null, escala = escalaDoTempo(info, maxTRel);
    var valores = escala.modo === 'hora'
      ? focos.map(function (f) { return f && Number.isFinite(f.t_h) ? fogo.hora(f.x, f.z) : NaN; })
      : tempoRelativo(focos);
    var geo = montaGeometria(focos, altura, { valores: valores, limite: escala.modo === 'modelo' ? info.duracaoH : undefined });
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bPD = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bPD); gl.bufferData(gl.ARRAY_BUFFER, geo.PD, gl.STATIC_DRAW);
    atributo(gl, 0, bPD, 3, 6, 0); atributo(gl, 1, bPD, 3, 6, 3);
    var bKK = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bKK); gl.bufferData(gl.ARRAY_BUFFER, geo.KK, gl.DYNAMIC_DRAW);
    atributo(gl, 2, bKK, 3, 8, 0); atributo(gl, 3, bKK, 3, 8, 3); atributo(gl, 4, bKK, 1, 8, 6);
    gl.bindVertexArray(null);
    if (atual && atual.vao) gl.deleteVertexArray(atual.vao);
    atual = { geo: geo, vao: vao, bKK: bKK, kk: new Float32Array(geo.KK) };
    modo = escala.modo; invDur = escala.invDur; valoresDet = geo.valores;
    fases = valoresDet.map(function (v) { return faseDeValor(v, invDur); });
    fasePrev = U.fase; // sem rajada de feixes logo após a reconstrução
    estado.modo = modo; estado.reconstrucoes++;
    if (typeof window !== 'undefined' && window.dispatchEvent) window.dispatchEvent(new Event('pegada-atualizada')); // a legenda relê os tardios
    estado.quadrados = geo.quadrados; estado.detec = geo.desenhados;
  }

  /* liga o feixe da detecção k no instante atual e manda só esse trecho à GPU */
  function acendeFeixe(k) {
    var g = atual.geo.grupos[k]; if (!g) return;
    var kk = atual.kk, v0 = g.feixe[0], v1 = g.feixe[1];
    if (v1 <= v0) return; // foco sem feixe (depois do fim do modelo)
    for (var v = v0; v < v1; v++) kk[v * 8 + 4] = relogio;
    gl.bindBuffer(gl.ARRAY_BUFFER, atual.bKK);
    gl.bufferSubData(gl.ARRAY_BUFFER, v0 * 8 * 4, kk, v0 * 8, (v1 - v0) * 8);
    estado.feixes++;
  }

  var gancho = {
    contagem: contagemPorSensor(focos),
    estado: estado,
    geometria: null,
    atualiza: function (dt) {
      relogio += dt;
      if (fogo && fogo.info && fogo.info !== infoVisto) { infoVisto = fogo.info; reconstroi(); }
      if (!atual) reconstroi();
      var f = U.fase;
      if (f > fasePrev && f - fasePrev <= PULO_MAX_FASE) { // passou pela hora da passagem andando (pulo grande não acende)
        for (var k = 0; k < fases.length; k++) if (fases[k] > fasePrev && fases[k] <= f) acendeFeixe(k);
      }
      fasePrev = f;
    },
    desenha: function (R, glx) {
      if (!atual || !atual.geo.nVert) return;
      R.usa(P);
      glx.uniform1f(P.u.uRelogio, relogio);
      glx.uniform1f(P.u.uAlturaFeixe, ALTURA_FEIXE_M);
      glx.uniform1f(P.u.uInvDur, invDur);
      glx.enable(glx.BLEND); glx.blendFunc(glx.SRC_ALPHA, glx.ONE_MINUS_SRC_ALPHA); glx.depthMask(false);
      glx.bindVertexArray(atual.vao);
      glx.drawArrays(glx.TRIANGLES, 0, atual.geo.nVert);
      R.conta(atual.geo.nVert, 1);
      glx.depthMask(true); glx.disable(glx.BLEND); glx.bindVertexArray(null);
      estado.quadros++;
    }
  };
  Object.defineProperty(gancho, 'legenda', { get: function () { return legendaPegada(focos, atual ? atual.geo.tarde : 0); } });
  Object.defineProperty(gancho, 'texto', { get: function () { return textoPegada(focos, atual ? atual.geo.desenhados : 0); } });
  reconstroi(); // a geometria já existe ao criar: o painel lê o texto e a legenda antes do primeiro quadro
  Object.defineProperty(gancho, 'geometria', { get: function () { return atual ? { vertices: atual.geo.nVert, triangulos: atual.geo.tris, desenhados: atual.geo.desenhados, quadrados: atual.geo.quadrados, total: atual.geo.total, depoisDoModelo: atual.geo.tarde, modo: modo } : null; } });
  return gancho;
}
