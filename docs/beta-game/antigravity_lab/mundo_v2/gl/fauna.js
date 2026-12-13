/* gl/fauna.js — aves do lavrado em GL: 4 famílias de malha (planador, pernalta, quero, papagaio), cada uma com
   buffer estático e desenho instanciado (4 desenhos no total). Cor por zona (paleta de espécie, textura RGBA8).
   Voo e pouso: uma pose de voo (asas abertas) e uma de pouso (asas dobradas sobre o corpo), misturadas no vértice
   pelo valor `pouso` da instância (0 a 1; 0,4 s de transição em fauna_logica.js).
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl), texto, reinicia() }.
   ILUSTRAÇÃO: posições e voos sorteados (fauna_logica.js). Espécies e registros: GBIF (MEDIDO).
   Regras: nada aparece a menos de 40 m (o sombreador some com a ave) e a ave clareia entre 40 e 52 m;
   nenhuma ave é virada para a câmera (cada ave tem eixos X, Y, Z do próprio voo). Sem alocação por quadro.
   ?faunaVer=grupo (urubu | gaviao | garca | queroquero | bando): SÓ PARA CONFERIR AS FOTOS. Põe esse grupo
   20 a 25 m à frente da câmera inicial; só nesse modo o corte de 40 m sai.
   ?faunaFicha=dist (com faunaVer): o grupo em fila lateral a dist m, parado e de perfil, só batendo as asas.
   ?faunaFichaAlt=m põe os voadores m metros acima dos olhos (vista de baixo). Só para conferir a malha nos prints. */
import { criaPrograma, bufferEstatico, bufferDinamico, atributo, perspectiva, vistaProj } from './nucleo.js';
import { criaSimulacao, atualizaSimulacao, escreveAves, resumo, contaDe, ESPECIES, TEXTO, ESCALA_VISUAL, STRIDE, ZONAS, FAMILIAS_N, FAMILIA, TIPO } from './fauna_logica.js';

var VS = `
layout(location=0) in vec4 aV;     /* a, b, c, parte: 0 corpo, 1 pescoço, 2 cabeça, 3 cauda, 4 asa, 5 dedo, 6 perna, 7 bico, 8 crista */
layout(location=1) in vec4 aS;     /* zona da paleta, folha (+1 cima, -1 baixo; lado na perna), índice do dedo, nº de dedos */
layout(location=2) in vec4 iC;     /* centro (m, relativo à origem) + fase de bater */
layout(location=3) in vec4 iX;     /* eixo X da ave + amplitude de bater (rad) */
layout(location=4) in vec4 iY;     /* eixo Y da ave + pouso (0 voo, 1 pousada) */
layout(location=5) in vec4 iZ;     /* eixo Z (frente) da ave + corda da asa (m) */
layout(location=6) in vec4 iF;     /* comprimento do corpo, raio máx. do corpo, meia envergadura, diedro */
layout(location=7) in vec4 iG;     /* perna, comprimento da cauda, bico, pescoço pousado (m) */
layout(location=8) in vec4 iH;     /* raio da cabeça, pescoço em voo (m), leque da cauda, inclinação ao pousar (rad) */
layout(location=9) in vec4 iP;     /* linha da paleta, fração da mão, forma do pescoço em voo, deslocamento do bater (rad) */
layout(location=10) in vec4 iJ;    /* afunilamento da asa, largura da cauda (fração do comprimento), largura do corpo, altura/largura do corpo */
layout(location=11) in vec4 iK;    /* pescoço em pousada: S0 (z, y) e P1 (z, y), em m, a partir do centro do corpo */
layout(location=12) in vec4 iL;    /* pescoço em pousada: P2 e P3 (z, y) */
layout(location=13) in vec4 iM;    /* pescoço em pousada: P4 (z, y) */
uniform float uEsc;                /* exagero de tamanho só na tela (ILUSTRAÇÃO) para a ave ser vista de longe; 1 = tamanho real; ?faunaEsc=N muda */
uniform float uVerDist;            /* 1 só com ?faunaVer (fotos de verificação): corte de 40 m desligado; 2 = diagnóstico em vermelho */
flat out int vZona;
flat out int vLinha;
out highp vec3 vW;
out mediump float vF;

#define COMP iF.x
#define RAIO iF.y
#define SEMI iF.z
#define DIEDRO iF.w
#define PERNA iG.x
#define CAUDA iG.y
#define BICO iG.z
#define PESCOP iG.w
#define CABRAIO iH.x
#define PESCOV iH.y
#define LEQUE iH.z
#define INCL iH.w
#define MAO iP.y
#define ZPESC iP.z
#define DESL iP.w
#define AFUN iJ.x
#define LARGC iJ.y
#define FC iJ.z
#define FH iJ.w
#define CORDA iZ.w
#define AMP iX.w
#define FASE iC.w
#define POUSO iY.w

vec3 rotX(vec3 p, float t) { float c = cos(t), s = sin(t); return vec3(p.x, p.y * c + p.z * s, p.z * c - p.y * s); }

/* centro do pescoço (w = 0 na base, 1 na cabeça); q = 0 voo, 1 pousada (S com dobra: a parte de baixo vai para a frente, a de cima para trás) */
vec3 pescoco(float w, float q) {
  vec3 base = vec3(0., .30 * RAIO, .40 * COMP);
  if (q > .5) return base + vec3(0., PESCOP * w, .40 * PESCOP * sin(6.2831853 * w));
  return base + vec3(0., PESCOV * (.45 * w + .12 * sin(3.1415927 * w)), PESCOV * ZPESC * w);
}

/* pontos do pescoço em pousada: i = 0 é S0 (origem da curva), 1..4 os pontos (z, y) relativos a S0 */
vec2 pontoN(int i) { return i == 0 ? vec2(0.) : i == 1 ? iK.zw : i == 2 ? iL.xy : i == 3 ? iL.zw : iM.xy; }

/* curva de Catmull-Rom por S0..P4 (w = 0 na base, 1 na cabeça); devolve o ponto (x = 0, y, z) no mundo da ave, antes da inclinação */
vec3 pescocoPouso(float w) {
  float u = clamp(w, 0., 1.) * 4.;
  int s = min(int(floor(u)), 3);
  float t = u - float(s);
  vec2 p0 = pontoN(max(s - 1, 0)), p1 = pontoN(s), p2 = pontoN(s + 1), p3 = pontoN(min(s + 2, 4));
  vec2 q = .5 * ((2. * p1) + (-p0 + p2) * t + (2. * p0 - 5. * p1 + 4. * p2 - p3) * t * t + (-p0 + 3. * p1 - 3. * p2 + p3) * t * t * t);
  return vec3(0., iK.y + q.y, iK.x + q.x);
}

/* meia largura do corpo (fração do raio) em t = z / comprimento: perfil de 5 anéis (0; .55; 1; .85; .35) */
float perfil(float t) {
  if (t < -.5) return 0.;
  if (t < -.25) return mix(0., .55, (t + .5) / .25);
  if (t < 0.) return mix(.55, 1., (t + .25) / .25);
  if (t < .25) return mix(1., .85, t / .25);
  if (t < .5) return mix(.85, .35, (t - .25) / .25);
  return .35;
}

/* ponto da asa: lado, s = fração da meia envergadura, c = corda (-1 bordo de ataque, +1 de fuga), fol = folha.
   Voo: asa aberta com bater. Pouso: asa dobrada sobre o flanco, seguindo a superfície do corpo a 2-3 mm, afinando até a ponta sobre a cauda */
vec3 asaPos(float lado, float s, float c, float fol, float q) {
  float tm = clamp((s - MAO) / max(1. - MAO, .05), 0., 1.);
  if (q < .5) {
    float r = SEMI * s, cr = .5 * CORDA * (1. - AFUN * tm) * (1.12 - .25 * s);   /* raiz larga, punho mais estreito */
    float a = DESL + AMP * sin(FASE - .6 * tm) * (.3 + .7 * s) + .2 * tm;   /* a mão atrasa 0,6 rad (punho) e sobe 0,2 rad (planeio) */
    vec3 p = vec3(lado * (.5 * RAIO + r * cos(a)), r * (sin(a) + sin(DIEDRO)), .05 * COMP - c * cr);
    p.y += fol * .02 * COMP * cos(a);
    return p;
  }
  float z = .05 * COMP - .85 * SEMI * s, t = z / COMP;
  float rw = max(RAIO * FC * perfil(t), .012 * COMP), rh = max(RAIO * FH * perfil(t), .010 * COMP);
  float ang = mix(.55, 1.5, (c * (1. - AFUN * tm) + 1.) * .5);   /* ângulo em volta do corpo: bordo de ataque no alto do flanco, de fuga embaixo (o lombo fica livre) */
  float sx = sin(ang), cx = cos(ang);
  vec3 nrm = normalize(vec3(lado * sx / rw, cx / rh, 0.));
  return vec3(lado * rw * sx, rh * cx, z) + nrm * (fol * .0025);
}

/* anel de tubo em volta do centro c, na direção t */
vec3 tubo(vec3 c, vec3 t, float r, vec2 an) {
  vec3 T = normalize(t), B = normalize(cross(T, vec3(1., 0., 0.))), N = cross(T, B);
  return c + r * (an.x * B + an.y * N);
}

void main() {
  vec3 c = iC.xyz;
  float d = length(c - uCam.xyz);
  float corte = uVerDist > .5 ? 1. : 40.;                         /* nada aparece perto da câmera (40 m); só a verificação passa de 1 m */
  if (d < corte) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float k = uVerDist > .5 ? 1. : smoothstep(corte, corte + 12., d);   /* a ave clareia da névoa entre o corte e 12 m depois (na verificação, sem esse clareamento) */
  float parte = aV.w, fol = aS.y;
  vec3 pv, pp;                                                    /* posição na pose de voo (pv) e na de pouso (pp), corpo local */
  if (parte < .5) {                                               /* corpo: 5 anéis (perfil da família), largura FC, altura FH */
    pv = vec3(aV.x * RAIO * FC, aV.y * RAIO * FH, aV.z * COMP); pp = pv;
  } else if (parte < 1.5) {                                       /* pescoço */
    float w = aV.z, r = .28 * RAIO * (1. - .3 * w);
    vec3 tv = pescoco(w + .02, 0.) - pescoco(w - .02, 0.);
    vec3 tp = pescocoPouso(w + .02) - pescocoPouso(w - .02);
    pv = tubo(pescoco(w, 0.), tv, r, aV.xy);
    pp = rotX(tubo(pescocoPouso(w), tp, r, aV.xy), -INCL);   /* pousada: desenhado já inclinado no mundo e girado de volta ao corpo */
  } else if (parte < 2.5) {                                       /* cabeça: bloco arredondado na ponta do pescoço */
    pv = pescoco(1., 0.) + vec3(0., 0., CABRAIO) + CABRAIO * aV.xyz;
    pp = rotX(pescocoPouso(1.) + vec3(0., 0., CABRAIO) + CABRAIO * aV.xyz, -INCL);
  } else if (parte < 3.5) {                                       /* cauda: faixa que abre em leque (LEQUE) */
    float hw = .5 * LARGC * COMP * (1. + LEQUE * aV.y);
    pv = vec3(aV.x * hw, -.04 * RAIO * aV.y, -.5 * COMP - CAUDA * aV.y); pp = pv;
  } else if (parte < 4.5) {                                       /* asa: sem dedos; a mão afunila */
    pv = asaPos(aV.x, aV.y, aV.z, fol, 0.); pp = asaPos(aV.x, aV.y, aV.z, fol, 1.);
  } else if (parte < 5.5) {                                       /* dedo: faixas finas que saem do mesmo ponto da mão e abrem em leque no plano da asa */
    float nd = aS.w, jj = aS.z / max(nd - 1., 1.);
    float th = mix(-.05, -.5, jj);                                /* leque de ~25 graus para trás, girando em volta da normal da asa */
    float tm82 = clamp((.82 - MAO) / max(1. - MAO, .05), 0., 1.);
    float ah = DESL + AMP * sin(FASE - .6 * tm82) * (.3 + .7 * .82) + .2 * tm82;   /* mesmo ângulo da mão em asaPos */
    vec3 bv = asaPos(aV.x, .82, 0., fol, 0.), bp = asaPos(aV.x, .82, 0., fol, 1.);
    vec3 es = normalize(vec3(aV.x * cos(ah), sin(ah) + sin(DIEDRO), 0.));
    vec3 nw = normalize(cross(es, vec3(0., 0., 1.)));
    vec3 dv = normalize(es * cos(th) + vec3(0., 0., 1.) * sin(th));   /* no plano da asa: es e a corda */
    float fl = .18 * SEMI, fw = .10 * CORDA;
    pv = bv + dv * (fl * aV.y) + normalize(cross(nw, dv)) * (aV.z * .5 * fw) + nw * (fol * .02 * COMP);
    vec3 dp = normalize(vec3(0., 0., -1.) * cos(th) + vec3(0., 1., 0.) * sin(th));
    pp = bp + dp * (fl * aV.y * .8) + normalize(cross(vec3(0., 1., 0.), dp)) * (aV.z * .5 * fw) + vec3(0., fol * .0025, 0.);
  } else if (parte < 6.5) {                                       /* perna: 2 trechos com joelho; em voo vai para trás; pousada, vertical até o chão */
    vec3 hip = vec3(fol * .07 * COMP, -.25 * RAIO, .02 * COMP);
    float trail = step(.15 * COMP, PERNA);
    vec3 fv = vec3(hip.x, trail > .5 ? -.1 * COMP : hip.y - .02 * COMP, trail > .5 ? -.5 * COMP - .6 * COMP : hip.z - .05 * COMP);
    vec3 kv = mix(hip, fv, .5);
    vec3 kp = vec3(hip.x, -(.4 * PERNA + .8 * RAIO), hip.z + .06 * COMP);   /* calcanhar (articulação) um pouco à frente */
    vec3 fp = vec3(hip.x, -(PERNA + .8 * RAIO), kp.z);                      /* canela vertical até o chão */
    float rl = max(.006, .018 * COMP);
    vec3 offs = rl * (aV.x * vec3(1., 0., 0.) + aV.y * vec3(0., 0., 1.));
    pv = (aV.z < .5 ? mix(hip, kv, aV.z * 2.) : mix(kv, fv, aV.z * 2. - 1.)) + offs;
    pp = (aV.z < .5 ? mix(hip, kp, aV.z * 2.) : mix(kp, fp, aV.z * 2. - 1.)) + offs;
  } else if (parte < 7.5) {                                       /* bico: cone a partir da frente da cabeça */
    float w = aV.z, rb = .35 * CABRAIO * (1. - w);
    vec3 bo = vec3(0., 0., 2. * CABRAIO), dobra = vec3(aV.x * rb, aV.y * rb + .1 * BICO * w * w, w * BICO);
    pv = pescoco(1., 0.) + bo + dobra; pp = rotX(pescocoPouso(1.) + bo + dobra, -INCL);
  } else if (parte < 8.5) {                                       /* crista (quero-quero): pluma curta (4-5 cm) para trás */
    vec3 cr0 = vec3(aV.x * .2 * CABRAIO * (1. - aV.y), .5 * CABRAIO * (1. - aV.y) + .15 * CABRAIO * aV.y, -.2 * CABRAIO - .9 * CABRAIO * aV.y);
    pv = pescoco(1., 0.) + cr0; pp = rotX(pescocoPouso(1.) + cr0, -INCL);
  } else {                                                        /* dedo do pé: triângulo fino a partir do pé (em voo fica recolhido no quadril) */
    pv = vec3(fol * .07 * COMP, -.25 * RAIO, .02 * COMP);
    pp = vec3(fol * .07 * COMP, -(PERNA + .8 * RAIO), .08 * COMP) + vec3(sin(aV.x) * .03, 0., cos(aV.x) * .03) * aV.y + vec3(aV.z * .006, 0., 0.) * (1. - aV.y);
  }
  vec3 pl = mix(pv, pp, POUSO);
  if (abs(parte - 6.) > .5 && abs(parte - 9.) > .5) pl = rotX(pl, POUSO * INCL);          /* pousada: corpo inclinado (garça 37 graus, quero 20); a perna fica vertical */
  pl *= uEsc;
  vec3 q = c + iX.xyz * pl.x + iY.xyz * pl.y + iZ.xyz * pl.z;
  vW = q; vZona = int(aS.x + .5); vLinha = int(iP.x + .5);
  vF = clamp(nevoaD(d) + (1. - k), 0., .98);
  gl_Position = uVP * vec4(q, 1.);
}`;

var FS = `
flat in int vZona;
flat in int vLinha;
in highp vec3 vW;
in mediump float vF;
uniform highp float uVerDist;   /* mesma precisão do vértice (o link falha se diferir) */
uniform highp sampler2D uPaleta; /* linha = espécie, coluna = zona (RGBA8) */
uniform float uZonas;           /* ?faunaZonas=1: cada zona numa cor falsa e sem luz (conferir a malha) */
void tom(vec3 c) {
  c = max(c, 0.) * 1.26 * uBrilho * uExposicao;
  float nt = 1. - smoothstep(.2, .5, uBrilho);
  c = mix(c, vec3(dot(c, vec3(.3, .6, .1))) * vec3(.62, .76, 1.), nt * .85) * mix(1., .55, nt);
  c = clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.);
  o = vec4(sqrt(c), 1.);
}
void main() {
  if (uVerDist > 1.5) { o = vec4(1., 0., 0., 1.); return; }   /* diagnóstico (?faunaVerDebug=1): aves vermelhas, sem sombreamento */
  if (uZonas > 1.5) { vec3 cs = texelFetch(uPaleta, ivec2(vZona, vLinha), 0).rgb; o = vec4(cs, 1.); return; }   /* ?faunaZonas=2: cor da paleta sem luz */
  if (uZonas > .5) { float z = float(vZona); o = vec4(fract(sin(z * 12.9898) * 43758.5453), fract(sin(z * 78.233) * 24634.6345), fract(sin(z * 39.346) * 9151.1), 1.); return; }
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));   /* normal da faceta: a ave tem sombra de facetas, sem suavizar */
  if (dot(n, uCam.xyz - vW) < 0.) n = -n;
  vec3 cc = texelFetch(uPaleta, ivec2(vZona, vLinha), 0).rgb;   /* cor da zona na espécie (fosco) */
  cc = cc * cc;                                                   /* a paleta é cor em gama (sRGB): vai para linear, como a saída (sqrt) volta */
  float ndl = max(dot(n, uSol.xyz), 0.) * (1. - uNuvens * .85);
  float topo = n.y * .5 + .5;
  vec3 amb = mix(uFogCor.rgb * .5, uZen.rgb * .85 + .12, topo) * (.5 + .3 * topo);
  tom(cc * (amb + vec3(1.05, .98, .85) * ndl * 1.15));
  o.rgb = mix(o.rgb, uFogCor.rgb, vF);
}`;

/* ---- malhas: uma por família. Vértice = (a, b, c, parte, zona, q, r, t); ver VS para o significado de cada parte ---- */
var PARTE = { CORPO: 0, PESCOCO: 1, CABECA: 2, CAUDA: 3, ASA: 4, DEDO: 5, PERNA: 6, BICO: 7, CRISTA: 8, DEDO_PE: 9 };
var Z = {};
ZONAS.forEach(function (nome, k) { Z[nome] = k; });
var SEG_ASA = [0, 0.55, 0.68, 0.82];   /* segmentos da asa: interior (0 a .55), mão (.55 a .68), ponta da mão (.68 a .82) */
/* perfil do corpo por família (anéis da cauda à frente): planador, pernalta esguia, quero em ovo, papagaio redondo */
var PERFIL = [[0, 0.55, 1.0, 0.85, 0.35], [0, 0.5, 0.9, 0.7, 0.3], [0, 0.7, 1.0, 0.85, 0.4], [0, 0.7, 1.0, 0.95, 0.6]];
var CONFIG = [
  { dedos: 5, pernas: false, crista: false, faixas: [-1, 0, 1] },   /* planador */
  { dedos: 0, pernas: true, crista: false, faixas: [-1, 1] },      /* pernalta (garça, tuiuiú): asa de uma faixa, pernas com joelho */
  { dedos: 0, pernas: true, crista: true, faixas: [-1, 1] },       /* quero: asa de uma faixa */
  { dedos: 0, pernas: false, crista: false, faixas: [-1, 0, 1] }   /* papagaio */
];

/* gera a malha de uma família (não indexada): devolve { dados: Float32Array, nv, tris } */
function malhaFamilia(f) {
  var cfg = CONFIG[f], V = [], lados = 6, RT = [-0.5, -0.25, 0, 0.25, 0.5], RHO = PERFIL[f];
  var j, j2, k;
  function vtx(a, b, c, parte, zona, q, r, t) { return [a, b, c, parte, zona, q || 0, r || 0, t || 0]; }
  function tri(p, q, r) { [p, q, r].forEach(function (x) { for (var k2 = 0; k2 < 8; k2++) V.push(x[k2]); }); }
  function quad(p, q, r, s) { tri(p, q, r); tri(p, r, s); }
  var ang = function (jj) { return jj * 2 * Math.PI / lados; };
  /* corpo: zona por faixa (costas, ventre e, no quero-quero, peito preto na frente de baixo) */
  function zonaCorpo(kk, jj) {
    var sn = Math.sin(ang(jj) + Math.PI / lados), frente = (RT[kk] + RT[kk + 1]) / 2 > 0;
    if (f === FAMILIA.QUERO && sn < 0.3 && frente) return Z.garganta;   /* peito preto: metade da frente, até a altura do meio do flanco */
    return sn < -0.6 ? Z.ventre : Z.corpo;                               /* barriga branca só embaixo, atrás do peito */
  }
  for (j = 0; j < lados; j++) {
    j2 = (j + 1) % lados;
    var zc = zonaCorpo(3, j);
    tri(vtx(0, 0, RT[0], PARTE.CORPO, Z.corpo), vtx(RHO[1] * Math.cos(ang(j)), RHO[1] * Math.sin(ang(j)), RT[1], PARTE.CORPO, Z.corpo), vtx(RHO[1] * Math.cos(ang(j2)), RHO[1] * Math.sin(ang(j2)), RT[1], PARTE.CORPO, Z.corpo));
    tri(vtx(0, 0, RT[4], PARTE.CORPO, zc), vtx(RHO[4] * Math.cos(ang(j2)), RHO[4] * Math.sin(ang(j2)), RT[4], PARTE.CORPO, zc), vtx(RHO[4] * Math.cos(ang(j)), RHO[4] * Math.sin(ang(j)), RT[4], PARTE.CORPO, zc));
    for (k = 1; k < 4; k++) {
      var zk = zonaCorpo(k, j);
      quad(vtx(RHO[k] * Math.cos(ang(j)), RHO[k] * Math.sin(ang(j)), RT[k], PARTE.CORPO, zk), vtx(RHO[k] * Math.cos(ang(j2)), RHO[k] * Math.sin(ang(j2)), RT[k], PARTE.CORPO, zk),
        vtx(RHO[k + 1] * Math.cos(ang(j2)), RHO[k + 1] * Math.sin(ang(j2)), RT[k + 1], PARTE.CORPO, zk), vtx(RHO[k + 1] * Math.cos(ang(j)), RHO[k + 1] * Math.sin(ang(j)), RT[k + 1], PARTE.CORPO, zk));
    }
  }
  /* cabeça: anéis (raio, z) em unidades da cabeça, ponta na frente; zona: topo e frente = rosto (quero: coroa e testa pretas),
     topo das outras = cabeça, resto = pescoço */
  var HR = [[0.75, -0.45], [1, 0], [0.55, 0.45]], HP = 0.75;
  function zonaCabeca(rho, zz, th) {
    var y = rho * Math.sin(th);
    if (f === FAMILIA.QUERO && (y > 0.3 || zz > 0.2)) return Z.rosto;
    return y > 0.3 ? Z.cabeca : zz > 0.2 ? Z.rosto : Z.pescoco;
  }
  for (j = 0; j < lados; j++) {
    j2 = (j + 1) % lados;
    var thm = ang(j) + Math.PI / lados;
    for (k = 0; k < 2; k++) {
      var zh = zonaCabeca((HR[k][0] + HR[k + 1][0]) / 2, (HR[k][1] + HR[k + 1][1]) / 2, thm);
      quad(
        vtx(HR[k][0] * Math.cos(ang(j)), HR[k][0] * Math.sin(ang(j)), HR[k][1], PARTE.CABECA, zh),
        vtx(HR[k][0] * Math.cos(ang(j2)), HR[k][0] * Math.sin(ang(j2)), HR[k][1], PARTE.CABECA, zh),
        vtx(HR[k + 1][0] * Math.cos(ang(j2)), HR[k + 1][0] * Math.sin(ang(j2)), HR[k + 1][1], PARTE.CABECA, zh),
        vtx(HR[k + 1][0] * Math.cos(ang(j)), HR[k + 1][0] * Math.sin(ang(j)), HR[k + 1][1], PARTE.CABECA, zh));
    }
    var zf = zonaCabeca(0.55 / 2, 0.6, thm);
    tri(vtx(0, 0, HP, PARTE.CABECA, zf), vtx(HR[2][0] * Math.cos(ang(j2)), HR[2][0] * Math.sin(ang(j2)), HR[2][1], PARTE.CABECA, zf), vtx(HR[2][0] * Math.cos(ang(j)), HR[2][0] * Math.sin(ang(j)), HR[2][1], PARTE.CABECA, zf));
  }
  /* pescoço: 5 lados, 4 faixas (anéis em w = 0; .25; .5; .75; 1); a da base é a faixa da garganta (tuiuiú: colar vermelho) */
  var NR = [0, 0.25, 0.5, 0.75, 1], NL = 5;
  for (j = 0; j < NL; j++) {
    var an0 = j * 2 * Math.PI / NL, an1 = ((j + 1) % NL) * 2 * Math.PI / NL;
    for (k = 0; k < 4; k++) {
      var zp = k === 0 ? Z.garganta : Z.pescoco;
      quad(vtx(Math.cos(an0), Math.sin(an0), NR[k], PARTE.PESCOCO, zp), vtx(Math.cos(an1), Math.sin(an1), NR[k], PARTE.PESCOCO, zp),
        vtx(Math.cos(an1), Math.sin(an1), NR[k + 1], PARTE.PESCOCO, zp), vtx(Math.cos(an0), Math.sin(an0), NR[k + 1], PARTE.PESCOCO, zp));
    }
  }
  /* bico: cone de 6 lados (base em w = 0, ponta em w = 1) */
  for (j = 0; j < lados; j++) {
    j2 = (j + 1) % lados;
    tri(vtx(Math.cos(ang(j)), Math.sin(ang(j)), 0, PARTE.BICO, Z.bico), vtx(Math.cos(ang(j2)), Math.sin(ang(j2)), 0, PARTE.BICO, Z.bico), vtx(0, 0, 1, PARTE.BICO, Z.bico));
  }
  /* cauda: duas faixas (base e faixa terminal) */
  var TW = [0, 0.7, 1];
  for (k = 0; k < 2; k++) {
    var zt = k ? Z.faixa_cauda : Z.cauda;
    quad(vtx(-1, TW[k], 0, PARTE.CAUDA, zt), vtx(1, TW[k], 0, PARTE.CAUDA, zt), vtx(1, TW[k + 1], 0, PARTE.CAUDA, zt), vtx(-1, TW[k + 1], 0, PARTE.CAUDA, zt));
  }
  /* asas: duas faces (cima e baixo) por lado; bordo de ataque e de fuga em faixas separadas na face de baixo */
  var FAIXAS = cfg.faixas;
  [-1, 1].forEach(function (lado) {
    [1, -1].forEach(function (fol) {
      for (var s = 0; s < 3; s++) for (var c = 0; c < FAIXAS.length - 1; c++) {
        var sA = SEG_ASA[s], sB = SEG_ASA[s + 1], cA = FAIXAS[c], cB = FAIXAS[c + 1], zona;
        if (fol > 0) zona = sA < 0.55 ? Z.asa_sup : Z.mao_sup;
        else if (sA < 0.55) zona = cA < 0 ? Z.asa_inf_ant : Z.asa_inf_post;
        else zona = sA < 0.68 ? Z.mao_inf : Z.ponta_inf;
        quad(vtx(lado, sA, cA, PARTE.ASA, zona, fol), vtx(lado, sA, cB, PARTE.ASA, zona, fol),
          vtx(lado, sB, cB, PARTE.ASA, zona, fol), vtx(lado, sB, cA, PARTE.ASA, zona, fol));
      }
      for (var jd = 0; jd < cfg.dedos; jd++) {
        var zd = fol > 0 ? Z.mao_sup : Z.ponta_inf;
        quad(vtx(lado, 0, -1, PARTE.DEDO, zd, fol, jd, cfg.dedos), vtx(lado, 0, 1, PARTE.DEDO, zd, fol, jd, cfg.dedos),
          vtx(lado, 1, 1, PARTE.DEDO, zd, fol, jd, cfg.dedos), vtx(lado, 1, -1, PARTE.DEDO, zd, fol, jd, cfg.dedos));
      }
    });
  });
  /* pernas: tubo de 6 lados em 2 trechos (joelho em w = 0,5); q = lado */
  if (cfg.pernas) [-1, 1].forEach(function (lado) {
    for (var b = 0; b < 2; b++) for (var jp = 0; jp < lados; jp++) {
      var jq = (jp + 1) % lados, w0 = b * 0.5, w1 = (b + 1) * 0.5;
      quad(vtx(Math.cos(ang(jp)), Math.sin(ang(jp)), w0, PARTE.PERNA, Z.perna, lado), vtx(Math.cos(ang(jq)), Math.sin(ang(jq)), w0, PARTE.PERNA, Z.perna, lado),
        vtx(Math.cos(ang(jq)), Math.sin(ang(jq)), w1, PARTE.PERNA, Z.perna, lado), vtx(Math.cos(ang(jp)), Math.sin(ang(jp)), w1, PARTE.PERNA, Z.perna, lado));
    }
  });
  /* dedos do pé: 3 por pé, triângulos finos (ângulo em aV.x, base em aV.y = 0, ponta em 1) */
  if (cfg.pernas) [-1, 1].forEach(function (lado) {
    [-0.45, 0, 0.45].forEach(function (an) {
      tri(vtx(an, 0, -1, PARTE.DEDO_PE, Z.perna, lado), vtx(an, 0, 1, PARTE.DEDO_PE, Z.perna, lado), vtx(an, 1, 0, PARTE.DEDO_PE, Z.perna, lado));
    });
  });
  /* crista do quero-quero: um triângulo curto para trás, da nuca */
  if (cfg.crista) tri(vtx(-1, 0, 0, PARTE.CRISTA, Z.rosto), vtx(1, 0, 0, PARTE.CRISTA, Z.rosto), vtx(0, 1, 0, PARTE.CRISTA, Z.rosto));
  var dados = new Float32Array(V.length), nv = V.length / 8;
  dados.set(V);
  return { dados: dados, nv: nv, tris: nv / 3 };
}

/* uma malha por família (ordem = FAMILIA) */
export function geraMalhas() {
  var out = [];
  for (var f = 0; f < FAMILIAS_N; f++) out.push(malhaFamilia(f));
  return out;
}

/* paleta: uma linha por espécie (ordem de ESPECIES), uma coluna por zona (ordem de ZONAS), RGBA8 */
export function geraPaleta() {
  var n = ZONAS.length, dados = new Uint8Array(ESPECIES.length * n * 4);
  ESPECIES.forEach(function (e, linha) {
    e.cores.forEach(function (cor, col) {
      var o = (linha * n + col) * 4;
      dados[o] = Math.round(cor[0] * 255); dados[o + 1] = Math.round(cor[1] * 255); dados[o + 2] = Math.round(cor[2] * 255); dados[o + 3] = 255;
    });
  });
  return dados;
}

/* espelho em JS da função asaPos da VS (só para o teste de pouso): posição [x, y, z] de um ponto da asa no corpo local */
function perfilJS(t) {
  if (t < -0.5) return 0;
  if (t < -0.25) return (t + 0.5) / 0.25 * 0.55;
  if (t < 0) return 0.55 + (t + 0.25) / 0.25 * 0.45;
  if (t < 0.25) return 1 + t / 0.25 * (0.85 - 1);
  if (t < 0.5) return 0.85 + (t - 0.25) / 0.25 * (0.35 - 0.85);
  return 0.35;
}
export function posicaoAsa(e, lado, s, c, fol, pouso, fase, amp) {
  var tm = Math.min(1, Math.max(0, (s - e.mao) / Math.max(1 - e.mao, 0.05)));
  if (!pouso) {
    var r = e.env * s, cr = 0.5 * e.corda * (1 - e.afun * tm) * (1.12 - 0.25 * s);
    var a = e.desl + amp * Math.sin(fase - 0.6 * tm) * (0.3 + 0.7 * s) + 0.2 * tm;
    return [lado * (0.5 * e.raio + r * Math.cos(a)), r * (Math.sin(a) + Math.sin(e.dih)) + fol * 0.02 * e.bl * Math.cos(a), 0.05 * e.bl - c * cr];
  }
  var z = 0.05 * e.bl - 0.85 * e.env * s, t = z / e.bl;
  var rw = Math.max(e.raio * e.fc * perfilJS(t), 0.012 * e.bl), rh = Math.max(e.raio * e.asp * perfilJS(t), 0.010 * e.bl);
  var ang = 0.55 + (1.5 - 0.55) * ((c * (1 - e.afun * tm) + 1) * 0.5);
  var sx = Math.sin(ang), cx = Math.cos(ang);
  var nx = lado * sx / rw, ny = cx / rh, nn = Math.hypot(nx, ny);
  return [lado * rw * sx + nx / nn * fol * 0.0025, rh * cx + ny / nn * fol * 0.0025, z];
}

var VERS = ['urubu', 'gaviao', 'garca', 'queroquero', 'bando'];
var UNID_PALETA = 18;   /* unidade de textura da paleta (as outras ficam com cena, sombras, relevo e perto) */

function criaPaletaGL(gl) {
  var t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UNID_PALETA); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ZONAS.length, ESPECIES.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, geraPaleta());
  gl.activeTexture(gl.TEXTURE0);
  return t;
}

function criaVao(gl, bufMalha, cap) {
  var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  atributo(gl, 0, bufMalha, 4, 8, 0);
  atributo(gl, 1, bufMalha, 4, 8, 4);
  var arr = new Float32Array(cap * STRIDE), bi = bufferDinamico(gl, gl.ARRAY_BUFFER, arr);
  for (var k = 0; k < STRIDE / 4; k++) atributo(gl, 2 + k, bi, 4, STRIDE, 4 * k, 1);
  gl.bindVertexArray(null);
  return { vao: vao, bi: bi, arr: arr };
}

function capacidade(familia) {
  var n = 0;
  ESPECIES.forEach(function (e) { if (e.fam === familia) n += contaDe(e); });
  return n;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{campo: object, fogo: object, lado: number, id: string}} ctx
 */
export function criaFauna(gl, ctx) {
  var P = criaPrograma(gl, 'fauna', { vs: VS, fs: FS });
  var malhas = geraMalhas();
  var familias = malhas.map(function (m, f) {
    var bm = bufferEstatico(gl, gl.ARRAY_BUFFER, m.dados), g = criaVao(gl, bm, capacidade(f));
    g.nv = m.nv; g.tris = m.tris;
    return g;
  });
  var paleta = criaPaletaGL(gl);
  gl.useProgram(P.p); gl.uniform1i(P.u.uPaleta, UNID_PALETA);
  var params = new URLSearchParams(location.search), ver = VERS.indexOf(params.get('faunaVer')) >= 0 ? params.get('faunaVer') : null;
  var escala = ver ? 1 : Math.min(8, Math.max(1, parseFloat(params.get('faunaEsc')) || ESCALA_VISUAL)); // verificação (?faunaVer) segue no tamanho real
  var zonasVer = ver ? (params.get('faunaZonas') === '2' ? 2 : params.get('faunaZonas') === '1' ? 1 : 0) : 0;   /* só em verificação */
  var semente = Number(ctx.id) || 7, sim = null, ultima = null;
  var estado = { aves: 0, grandes: 0, pequenas: 0, familias: [0, 0, 0, 0], trisPorAve: malhas.map(function (m) { return m.tris; }), draws: 0 };

  function novaSim(pose) {
    return criaSimulacao({ campo: ctx.campo, lado: ctx.lado, semente: semente, camera: pose, ver: ver,
      ficha: Number(params.get('faunaFicha')) || 0, fichaAlt: Number(params.get('faunaFichaAlt')) || 0 });
  }
  function desenhaFamilia(R, glx, g, f, ox, oz) {
    var n = escreveAves(sim, g.arr, ox, oz, f);
    estado.familias[f] = n;
    if (!n) return;
    glx.bindBuffer(glx.ARRAY_BUFFER, g.bi);
    glx.bufferSubData(glx.ARRAY_BUFFER, 0, g.arr, 0, n * STRIDE);
    glx.bindVertexArray(g.vao);
    glx.drawArraysInstanced(glx.TRIANGLES, 0, g.nv, n);
    R.conta(g.nv, n);
  }

  return {
    texto: TEXTO,
    estado: estado,
    resumo: function () { return sim ? resumo(sim) : null; },
    /* refaz o sorteio com a pose atual (usado pelos roteiros de foto; não muda o comportamento) */
    reinicia: function () { sim = novaSim(ultima || { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }); },
    /* lista das aves (posição do mundo, envergadura) para o roteiro de foto: centróide e enquadramento */
    aves: function () {
      if (!sim) return [];
      var out = [], i;
      for (i = 0; i < sim.N; i++) out.push({ x: sim.px[i], y: sim.py[i], z: sim.pz[i], tipo: sim.kind[i], env: ESPECIES[sim.sp[i]].env, nome: ESPECIES[sim.sp[i]].nome });
      return out;
    },
    /* RELATÓRIO DE PROJEÇÃO (verificação): para cada ave do grupo de ?faunaVer, a tela (x, y em px) com a MESMA
       matriz de vista e projeção do render, a envergadura projetada (px), a distância (m) e se o corte/a névoa esconde a ave */
    projecao: function (R) {
      if (!sim || !ultima || !R) return null;
      var proj = new Float32Array(16), vp = new Float64Array(16), f = (R.h / 2) / Math.tan(R.fov / 2), out = [], i, c, k, cl, w;
      perspectiva(proj, R.fov, R.w / R.h, 0.5, 9000);
      vistaProj(vp, proj, ultima.x - R.org.x, ultima.y, ultima.z - R.org.z, ultima.yaw, ultima.pitch, {});
      var corte = ver ? 1 : 40;
      for (i = 0; i < sim.N; i++) {
        if (ver && VERS.indexOf(ver) >= 0) { var tipoV = { urubu: 0, gaviao: 1, garca: 2, queroquero: 3, bando: 4 }[ver]; if (sim.kind[i] !== tipoV) continue; }
        w = [sim.px[i] - R.org.x, sim.py[i], sim.pz[i] - R.org.z, 1];
        cl = [0, 0, 0, 0];
        for (c = 0; c < 4; c++) for (k = 0; k < 4; k++) cl[c] += vp[k * 4 + c] * w[k];
        var d = Math.hypot(sim.px[i] - ultima.x, sim.py[i] - ultima.y, sim.pz[i] - ultima.z);
        var sx = (cl[0] / cl[3] * 0.5 + 0.5) * R.w, sy = (1 - (cl[1] / cl[3] * 0.5 + 0.5)) * R.h;
        var env = ESPECIES[sim.sp[i]].env;
        var fade = d < corte ? 0 : Math.min(1, Math.max(0, (d - corte) / 12));
        var solo = ctx.campo.chao ? ctx.campo.chao(sim.px[i], sim.pz[i]) : ctx.campo.altura(sim.px[i], sim.pz[i]);
        out.push({ especie: ESPECIES[sim.sp[i]].nome, x_px: Math.round(sx), y_px: Math.round(sy), envergadura_px: Math.round(2 * env * f / d * 10) / 10, dist_m: Math.round(d * 10) / 10, alfa: Math.round(fade * 100) / 100, na_tela: cl[3] > 0 && sx >= 0 && sx <= R.w && sy >= 0 && sy <= R.h, corte_m: corte, y_m: Math.round(sim.py[i] * 10) / 10, solo_m: Math.round(solo * 10) / 10 });
      }
      return out;
    },
    /* leitura para diagnóstico (fotos): posição da primeira ave e da câmera */
    debug: function () { if (!sim || !ultima) return null; var i = 0; while (i < sim.N && sim.kind[i] !== 1) i++; return { ave: [sim.px[i], sim.py[i], sim.pz[i]], alvo: [sim.tx[i], sim.ty[i], sim.tz[i]], camera: [ultima.x, ultima.y, ultima.z, ultima.yaw, ultima.pitch], i: i, verDist: ver }; },
    atualiza: function (dt, pose, agl) {
      ultima = pose;
      if (!sim) sim = novaSim(pose);
      atualizaSimulacao(sim, dt, pose, ctx.fogo);
      estado.aves = sim.N;
      estado.grandes = estado.familias[0] + estado.familias[1];
      estado.pequenas = estado.familias[2] + estado.familias[3];
    },
    desenha: function (R, glx) {
      if (!sim) return;
      R.usa(P);
      glx.uniform1f(P.u.uVerDist, ver ? (params.get('faunaVerDebug') === '1' ? 2 : 1) : 0);
      glx.uniform1f(P.u.uEsc, escala);
      glx.uniform1f(P.u.uZonas, zonasVer);
      glx.disable(glx.CULL_FACE);
      glx.activeTexture(glx.TEXTURE0 + UNID_PALETA); glx.bindTexture(glx.TEXTURE_2D, paleta);
      for (var f = 0; f < FAMILIAS_N; f++) desenhaFamilia(R, glx, familias[f], f, R.org.x, R.org.z);
      glx.activeTexture(glx.TEXTURE0);
      glx.bindVertexArray(null);
    }
  };
}
