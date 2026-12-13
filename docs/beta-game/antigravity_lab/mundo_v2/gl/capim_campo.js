/* gl/capim_campo.js — TAPETE DE CAPIM do lavrado e da vereda, em volta da câmera (WebGL2 puro).
   Substitui os tufos-cartão (tipo 3 do atlas): o lavrado de Roraima é capim em touceiras cobrindo o chão, não terra com tufos.
   - Ladrilhos de 4 m num raio R (nível 3: 42 m, nível 2: 32 m, nível 1: 24 m); até 10 m o ladrilho denso, depois o ralo
     (menos lâminas, mais largas: a cobertura vista de longe é a mesma). 2 desenhos instanciados, opacos, SEM textura e SEM
     recorte no fragmento (o Mali mantém o teste de profundidade antecipado): a conta toda é no vértice.
   - Desenhado ANTES do relevo: o capim esconde o chão e o chão não paga pelos pixels cobertos.
   - Cor de cada lâmina = cor do satélite no pé dela (uCor) passada pela MESMA paleta que o relevo usa de longe (CAPIM_COR_GLSL):
     ao sumir no fim do raio a lâmina já tem a cor do chão atrás dela; não há linha.
   - Densidade por ladrilho: classe do chão nos 4 cantos (lavrado 1, vereda 0,85, mata/água 0) + ruído de manchas no mundo.
   - Fogo: o MESMO dado do chão (máscara + hora de chegada). Queimando: a frente acende a ponta; depois toco preto curto.
     Hoje: toco preto e rebrota verde baixa (ESTIMADO por literatura de fogo em savana: o capim rebrota em semanas).
   - Nada nasce perto: o raio só encolhe a lâmina no último terço do anel (a mais de 20 m), onde ela cobre < 1 pixel de altura. */
import { criaPrograma, bufferEstatico, bufferDinamico, atributo } from './nucleo.js';
import { FOGO_GLSL } from './progs_perto.js';

var LAD = 4, R_DENSO = 10;
var CFG = { 3: { raio: 42, denso: 1000, ralo: 240 }, 2: { raio: 32, denso: 700, ralo: 170 }, 1: { raio: 24, denso: 480, ralo: 120 } };
var MAX_DENSO = 64, MAX_RALO = 420, F = 12;

/* paleta do capim (espaço de tela, sRGB aproximado). sec = 0 verde de chuva .. 1 palha seca; t = 0 pé .. 1 ponta.
   Usada também pelo relevo (progs_terreno.js) para a cor do lavrado visto de longe. */
export var CAPIM_COR_GLSL = `
float secura(vec3 b){float l=dot(b,vec3(.3,.55,.15));return clamp((b.r-b.g)*5.5+.35+(l-.32)*1.2,0.,1.);}
/* r1,r2,r3: sorteios independentes 0..1. Lâmina: derivados de UM sorteio por fract (cada lâmina um tom).
   Relevo: ruídos LISOS (fract de campo liso vira faixas de curva de nível, os "anéis" vistos do alto) */
vec3 capimCor3(vec3 b,float sec,float r1,float r2,float r3,float t){
 vec3 verde=mix(vec3(.21,.29,.11),vec3(.34,.38,.16),r1);
 vec3 palha=mix(vec3(.47,.42,.27),vec3(.64,.56,.38),r2);
 vec3 c=mix(verde,palha,clamp(sec+(r3-.5)*.7,0.,1.));
 c=mix(c,c*vec3(1.08,1.04,.92)+vec3(.04,.035,.02),t*t*.6); /* pontas mais claras e secas */
 float lb=dot(b,vec3(.3,.55,.15)),lc=dot(c,vec3(.3,.55,.15));
 return c*clamp(sqrt(lb/max(lc,.05)),.78,1.22);}
vec3 capimCor(vec3 b,float sec,float r,float t){return capimCor3(b,sec,r,fract(r*7.13),fract(r*3.71),t);}`;

/* tom: o MESMO ACES + raiz do anel perto e do atlas (progs_perto.js / progs_flora.js), aqui no vértice */
var TOM_VS = `
vec3 tomV(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);
 c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);
 c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);vec3 r=sqrt(c);
 if(uLente>.5){float l=dot(r,vec3(.3,.55,.15));r=uLente<1.5?mix(vec3(l*.75),vec3(.88,.15,.28)*(.5+.8*l),.8):vec3(l*.45+.04);}
 return r;}`;

var VS = `
layout(location=0)in vec4 aA;layout(location=1)in vec4 aB;
layout(location=2)in vec4 iA;layout(location=3)in vec4 iH;layout(location=4)in vec4 iD;
uniform highp sampler2D uCor;uniform highp sampler2D uRuidoV;uniform float uRaio;uniform float uLarg;
${FOGO_GLSL}
${CAPIM_COR_GLSL}
${TOM_VS}
out mediump vec3 vC;
float bil(vec4 c,vec2 f){return mix(mix(c.x,c.y,f.x),mix(c.z,c.w,f.x),f.y);}
void main(){
 /* pé da lâmina: local no ladrilho (0..4 m), girado/espelhado por ladrilho para não repetir o desenho */
 vec2 l=aA.xy-2.;float rt=iA.z;
 if(rt>=4.){l.x=-l.x;rt-=4.;}
 l=rt<1.?l:rt<2.?vec2(-l.y,l.x):rt<3.?-l:vec2(l.y,-l.x);
 vec2 f=clamp((l+2.)/4.,0.,1.);
 vec2 pe=iA.xy+l+2.;
 vec3 nM=textureLod(uRuidoV,fract(pe*.031),0.).rgb,nP=textureLod(uRuidoV,fract(pe*.23),0.).rgb;
 float dens=bil(iD,f)*smoothstep(.12,.55,nM.r*.8+nP.g*.4);
 float s1=aA.z,s2=aA.w,t=aB.x,lado=aB.y,s3=aB.z,ang=aB.w;
 vec3 p0=vec3(pe.x,bil(iH,f)-.04,pe.y);
 vec3 c0=p0-uOrg.xyz;float d=length(uCam.xyz-c0);
 float fq,br;fogo(p0,fq,br);float hj=step(1.5,uFase);
 /* frente de fogo no capim: banda de ~5 m (mais larga que a do chão) onde a lâmina ARDE (cresce em língua, brilha), e uma
    faixa logo à frente que esquenta. Fora disso: toco preto só nas touceiras (s1 < .35; avulsas têm s1 >= .5) */
 float arde=0.,esquenta=0.;
 {vec2 uvF=clamp((pe+uLado*.5)/uLado,0.,1.);float cicF=smoothstep(.25,.75,textureLod(uMask,uvF,0.).b);vec2 th=textureLod(uTempoT,uvF,0.).rg;
  float bF=clamp(th.g*.001*5.,.001,.1),dF=uFase-th.r;
  arde=cicF*step(0.,dF)*(1.-smoothstep(0.,bF,dF))*step(uFase,1.5);
  esquenta=cicF*(1.-step(0.,dF))*(1.-smoothstep(0.,bF*.5,-dF))*step(uFase,1.5);
  fq*=1.-arde;}
 float haste=step(.94,s2)*step(.5,s3); /* hastes de semente acima da touceira (capim-agreste, Trachypogon) */
 float H=(.42+.62*s2)*mix(.62,1.25,nM.g)*mix(.85,1.12,nP.b);
 H*=1.-smoothstep(uRaio*.68,uRaio,d);
 float reb=fq*hj*step(s1,.2); /* rebrota verde baixa no Hoje, só no pé das touceiras */
 float toco=step(s1,.35);
 H*=mix(1.,mix(.1+.1*s2,.28+.12*s2,reb)*toco,fq);
 float tremor=sin(uTempo*15.+pe.x*3.1+pe.y*2.3+s3*9.)*.5+.5;
 H*=1.+arde*(.9+1.1*s2)*(.8+.4*tremor);
 float vis=step(s1,dens)*step(.015,H);
 /* forma: arco para fora da touceira + vento só na ponta */
 H*=mix(1.,1.5,haste);
 vec2 dir=vec2(cos(ang),sin(ang));float inc=(.12+.75*s3*s3)*H*mix(1.,.12,haste);
 vec2 vDir=vec2(cos(uVentoAng),sin(uVentoAng));
 float raj=textureLod(uRuidoV,fract(pe*.015-vDir*uTempo*.09),0.).g;
 float bal=sin(uTempo*(2.1+s3)+pe.x*.9+pe.y*.6)*.5+.5;
 vec2 vento=vDir*(raj*(.55+.45*bal))*(.10+uVento*.32)*H;
 float t2=t*t;
 vec2 hz=(dir*inc+vento)*t2;vec3 p=p0+vec3(hz.x,H*t*(1.-.22*t2*s3),hz.y);
 vec2 perp=vec2(-dir.y,dir.x);
 float lg=uLarg*(.75+.5*s1)*(1.-t*.92)*(1.+1.7*smoothstep(2.,uRaio,d))*mix(1.,.3,haste);
 p.xz+=perp*lado*lg;
 vec3 w=p-uOrg.xyz;
 /* cor: satélite no pé -> paleta do capim; luz linear (céu + sol + contraluz) e o mesmo tom do resto */
 vec3 b=textureLod(uCor,clamp((pe+uLado*.5)/uLado,0.,1.),0.).rgb;
 float mr=textureLod(uMask,clamp((pe+uLado*.5)/uLado,0.,1.),0.).r,um=clamp((mr-.07)/.19,0.,1.)*(1.-smoothstep(.26,.34,mr)); /* baixada úmida (hidro.js): verde na seca */
 float sec=secura(b)*(1.-um*.85);
 vec3 alb=capimCor(b,sec,s3,t);
 alb=mix(alb,mix(vec3(.62,.58,.50),vec3(.52,.36,.28),smoothstep(.7,1.,t)),haste*.85);
 alb=mix(alb,mix(mix(vec3(.04,.035,.03),vec3(.28,.26,.24),step(.8,t)*step(.5,s3)),vec3(.26,.34,.14),reb),fq);
 alb=mix(alb,alb*vec3(.55,.38,.25),esquenta);
 alb*=alb;
 vec3 V=normalize(uCam.xyz-w);
 float sN=sombraN(w)*(1.-uNuvens*.85);
 float ao=mix(.16,1.,smoothstep(0.,.85,t))*mix(.72,1.08,nP.r)*mix(.85,1.,s2);
 float lam=.55+.45*clamp(dot(normalize(vec3(dir.x*.6,1.,dir.y*.6)),uSol.xyz),0.,1.);
 float contra=pow(max(dot(-V,uSol.xyz),0.),3.)*smoothstep(.15,.9,t)*.9;
 vec3 sol=vec3(1.05,.98,.84)*max(uSol.y,0.)*sN;
 vec3 ceu=mix(vec3(.62,.70,.78),uZen.rgb*1.2,.35)*(.55+.45*uNuvens);
 vec3 lin=alb*(ceu*.55*ao+sol*(lam*ao*1.45+contra*vec3(1.1,1.05,.6)));
 lin=mix(lin,vec3(1.5,.48,.07)*mix(.25,1.25,t)*(.7+.6*tremor)+vec3(.6,.42,.15)*step(.9,t)*.5,arde); /* língua de fogo no próprio capim */
 lin+=vec3(1.4,.42,.06)*esquenta*.5;
 vec3 c=tomV(lin);
 vC=mix(c,uFogCor.rgb,nevoaD(d));
 gl_Position=vis>.5?uVP*vec4(w,1.):vec4(2.,2.,2.,1.);}`;
var FS = `in mediump vec3 vC;void main(){o=vec4(vC,1.);}`;

/* gerador determinístico */
function rnd(s) { return function () { s = (s + 0x6D2B79F5) | 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* malha de um ladrilho: n lâminas em touceiras (≈ 1 touceira a cada 0,45 m²) + avulsas.
   seg = 2 (5 vértices, 3 triângulos) no denso; 1 (3 vértices, 1 triângulo) no ralo. Vértice: aA = (x, z, s1, s2), aB = (t, lado, s3, ang) */
function malhaLadrilho(n, seg, semente) {
  var r = rnd(semente), A = [], Bv = [], I = [], k, j, nTouc = Math.max(4, Math.round(n / 14)), touc = [];
  for (k = 0; k < nTouc; k++) touc.push([r() * LAD, r() * LAD, 0.08 + r() * 0.2]);
  for (k = 0; k < n; k++) {
    var x, z, ang;
    if (k < n * 0.82) { // na touceira: pé perto do centro, folha abre para fora
      var tc = touc[k % nTouc], a = r() * 6.2832, rr = Math.sqrt(r()) * tc[2];
      x = tc[0] + Math.cos(a) * rr; z = tc[1] + Math.sin(a) * rr; ang = a + (r() - 0.5) * 0.9;
    } else { x = r() * LAD; z = r() * LAD; ang = r() * 6.2832; }
    var avulsa = k >= n * 0.82;
    x = ((x % LAD) + LAD) % LAD; z = ((z % LAD) + LAD) % LAD;
    var s1 = r(), s2 = r(), s3 = r(), b0 = A.length / 4;
    if (avulsa) s1 = 0.5 + 0.5 * s1; // avulsa nunca vira toco nem rebrota (s1 < .35 = pé de touceira)
    var ts = seg === 2 ? [[0, -1], [0, 1], [0.5, -1], [0.5, 1], [1, 0]] : [[0, -1], [0, 1], [1, 0]];
    for (j = 0; j < ts.length; j++) { A.push(x, z, s1, s2); Bv.push(ts[j][0], ts[j][1], s3, ang); }
    if (seg === 2) I.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2, b0 + 2, b0 + 3, b0 + 4); else I.push(b0, b0 + 1, b0 + 2);
  }
  return { a: new Float32Array(A), b: new Float32Array(Bv), i: new Uint16Array(I), nIdx: I.length };
}

export function criaCapimCampo(gl, ctx) {
  var campo = ctx.campo, cfg = CFG[ctx.nivel] || CFG[2];
  var P = criaPrograma(gl, 'capim_campo', { vs: VS, fs: FS });
  var cache = new Map(), nCache = 0;
  var E = { ligado: true, nDenso: 0, nRalo: 0, raio: cfg.raio, tris: 0 };

  function camada(n, seg, semente, max) {
    var m = malhaLadrilho(n, seg, semente), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    atributo(gl, 0, bufferEstatico(gl, gl.ARRAY_BUFFER, m.a), 4, 4, 0); atributo(gl, 1, bufferEstatico(gl, gl.ARRAY_BUFFER, m.b), 4, 4, 0);
    var inst = new Float32Array(max * F), bi = bufferDinamico(gl, gl.ARRAY_BUFFER, inst);
    atributo(gl, 2, bi, 4, F, 0, 1); atributo(gl, 3, bi, 4, F, 4, 1); atributo(gl, 4, bi, 4, F, 8, 1);
    bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, m.i);
    gl.bindVertexArray(null);
    return { vao: vao, bi: bi, inst: inst, max: max, n: 0, nIdx: m.nIdx, larg: seg === 2 ? 0.019 : 0.05 };
  }
  var denso = camada(cfg.denso, 2, 20261208, MAX_DENSO), ralo = camada(cfg.ralo, 1, 20261209, MAX_RALO);

  function densCanto(x, z) {
    var c = campo.classe(x, z), d = c === 1 ? 1 : c === 2 ? 0.85 : 0;
    if (d > 0 && campo.agua(x, z) > 0.3) d = 0;
    return d;
  }
  /* altura igual à da MALHA do relevo (vértices a cada 10 m no nível 0, geo.js SEGS[0] = 25 em 250 m): a lâmina nasce no chão desenhado */
  var yDe0 = campo.chao || campo.altura, meio = ctx.lado / 2, PM = 10;
  function yDe(x, z) {
    var gx = (x + meio) / PM, gz = (z + meio) / PM, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    var x0 = i * PM - meio, z0 = j * PM - meio;
    var a = yDe0(x0, z0), b = yDe0(x0 + PM, z0), c = yDe0(x0, z0 + PM), d = yDe0(x0 + PM, z0 + PM);
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  }
  function ladrilho(i, j) { // dados fixos do ladrilho (cache): alturas e densidades nos 4 cantos
    var k = i * 100003 + j, v = cache.get(k);
    if (v) return v;
    var x0 = i * LAD, z0 = j * LAD;
    v = new Float32Array(9);
    v[0] = yDe(x0, z0); v[1] = yDe(x0 + LAD, z0); v[2] = yDe(x0, z0 + LAD); v[3] = yDe(x0 + LAD, z0 + LAD);
    v[4] = densCanto(x0, z0); v[5] = densCanto(x0 + LAD, z0); v[6] = densCanto(x0, z0 + LAD); v[7] = densCanto(x0 + LAD, z0 + LAD);
    var h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663); v[8] = ((h >>> 0) % 8);
    if (++nCache > 6000) { cache.clear(); nCache = 0; }
    cache.set(k, v); return v;
  }
  var ult = { x: 1e9, z: 1e9, yaw: 1e9, pitch: 1e9 };
  function monta(pose) {
    var R = cfg.raio, ci = Math.floor(pose.x / LAD), cj = Math.floor(pose.z / LAD), nR = Math.ceil(R / LAD) + 1;
    var fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw), meiaH = 1.0 + Math.abs(pose.pitch) * 0.8; // meio ângulo horizontal com folga (tela larga)
    denso.n = 0; ralo.n = 0;
    for (var j = cj - nR; j <= cj + nR; j++) for (var i = ci - nR; i <= ci + nR; i++) {
      var mx = (i + 0.5) * LAD - pose.x, mz = (j + 0.5) * LAD - pose.z, d = Math.hypot(mx, mz);
      if (d > R + 3) continue;
      if (d > 4.5 && Math.acos(Math.max(-1, Math.min(1, (mx * fx + mz * fz) / d))) > meiaH + Math.atan(3 / d)) continue; // fora do campo de visão
      var v = ladrilho(i, j);
      if (v[4] + v[5] + v[6] + v[7] === 0) continue;
      var c = d < R_DENSO ? denso : ralo;
      if (c.n >= c.max) continue;
      var o = c.n * F, a = c.inst;
      a[o] = i * LAD; a[o + 1] = j * LAD; a[o + 2] = v[8]; a[o + 3] = 0;
      a[o + 4] = v[0]; a[o + 5] = v[1]; a[o + 6] = v[2]; a[o + 7] = v[3];
      a[o + 8] = v[4]; a[o + 9] = v[5]; a[o + 10] = v[6]; a[o + 11] = v[7];
      c.n++;
    }
    [denso, ralo].forEach(function (c) { if (c.n) { gl.bindBuffer(gl.ARRAY_BUFFER, c.bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, c.inst, 0, c.n * F); } });
    E.nDenso = denso.n; E.nRalo = ralo.n;
  }

  E.atualiza = function (dt, pose, agl) {
    E.visivel = E.ligado && agl < 60;
    if (!E.visivel) return;
    var mov = Math.hypot(pose.x - ult.x, pose.z - ult.z), gir = Math.abs(pose.yaw - ult.yaw) + Math.abs(pose.pitch - ult.pitch);
    if (mov < 0.6 && gir < 0.03) return;
    ult.x = pose.x; ult.z = pose.z; ult.yaw = pose.yaw; ult.pitch = pose.pitch;
    monta(pose);
  };
  E.desenha = function (R, gl) {
    if (!E.visivel) return;
    R.usa(P); gl.disable(gl.CULL_FACE);
    gl.uniform1f(P.u.uRaio, cfg.raio);
    E.tris = 0;
    [denso, ralo].forEach(function (c) {
      if (!c.n) return;
      gl.uniform1f(P.u.uLarg, c.larg);
      gl.bindVertexArray(c.vao); gl.drawElementsInstanced(gl.TRIANGLES, c.nIdx, gl.UNSIGNED_SHORT, 0, c.n);
      R.conta(c.nIdx, c.n); E.tris += c.nIdx / 3 * c.n;
    });
    gl.bindVertexArray(null);
  };
  return E;
}
