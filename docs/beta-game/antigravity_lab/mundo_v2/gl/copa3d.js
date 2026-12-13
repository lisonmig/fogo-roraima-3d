/* gl/copa3d.js — COPA INVENTADA, 2ª versão: VÁRIAS ESPÉCIES de folhagem 3D geradas por código, perto da câmera.
   Cada tufo de copa vira um ramalhete de ramos em 3D (dobrados no eixo, caídos na ponta, com balanço próprio) e cada ramo
   é uma folha desenhada por fórmula no fragment shader. Sem fotos.
   Espécies (inspiradas na mata de Roraima; liberdade criativa onde ninguém confere):
     0 ingá       — folha composta de poucos folíolos grandes        4 bambu (taboca) — folhas estreitas em leque
     1 castanheira— folhas largas, ovais, enceradas, alternadas      5 palmeira  — palha longa, folíolos finos e caídos
     2 embaúba    — folha palmada grande, avesso prateado            6 louro     — folhas lanceoladas pequenas, escuras
     3 paricá     — folha bipinada fininha (a "samambaia", agora rara) 7 apuí    — folhinhas redondas em cacho
   Cada COPA (grupo de ~9 m, a mesma sorte do cartão) tem uma espécie só; vizinhas variam. Embaúba gosta de borda/clareira.
   Bambu e palmeira chegam de fora (touceiras.js), pelo gancho ctx.extras.
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) }.
   Troca com os cartões por dither: o cartão de copa some (progs_perto: uCopa3d) onde o tufo 3D aparece, com a mesma
   sorte por instância (hI do cartão de origem, iC.yz), numa faixa de 5 m na borda do raio. */
import { criaPrograma } from './nucleo.js';
import { PALETA_ESP, PALETA_GLSL } from './paleta.js';
import { FOG_GLSL, FOGO_GLSL, IGN_FS } from './progs_perto.js';
import { N_VARIANTES, tabelaCopaFloat } from './variantes.js';

var POR_NIVEL = { 3: { max: 2600, k: 1, raio: 42 }, 2: { max: 900, k: 0.6, raio: 30 }, 1: { max: 500, k: 0.45, raio: 24 } };
var AGL_MAX = 60, FAIXA = 5, MOVE_REFAZ = 1.5, TEMPO_REFAZ = 0.25, CAP_LISTA = 14000;
var FLT = 12; // floats por instância: iA (x,y,z,raio) iB (giro,luz,tinta,borda) iC (chão, x e z do cartão de origem, espécie)

/* espécie: geometria do tufo + cor (albedo linear: cima, avesso) + peso no dossel (0 = só vem de touceiras.js) */
export var ESPECIES_COPA = [
  { nome: 'ingá', K: 10, L: [0.6, 0.85], W: 0.55, cai: 0.25, sobe: 0.4, pal: 0, peso: 0.2 },
  { nome: 'castanheira', K: 9, L: [0.7, 0.95], W: 0.55, cai: 0.15, sobe: 0.3, pal: 0, peso: 0 }, // peso 0: só emergente, por regiao.js + arvore.js
  { nome: 'embaúba', K: 6, L: [0.8, 1.1], W: 0.5, cai: 0.05, sobe: 0.08, pal: 3, peso: 0.06, esc: 1.2 },
  { nome: 'paricá', K: 12, L: [0.6, 0.9], W: 0.45, cai: 0.35, sobe: 0.35, pal: 1, peso: 0.1 },
  { nome: 'bambu', K: 10, L: [0.8, 1.2], W: 0.4, cai: 0.6, sobe: 0.3, pal: 1, peso: 0, leque: true },
  { nome: 'palmeira', K: 13, L: [1.5, 1.9], W: 0.32, cai: 1.25, sobe: 1.1, dobra: 1.45, linhas: 6, pal: 1, peso: 0, leque: true },
  { nome: 'louro', K: 12, L: [0.5, 0.75], W: 0.5, cai: 0.2, sobe: 0.35, pal: 2, peso: 0.26 },
  { nome: 'apuí', K: 12, L: [0.55, 0.8], W: 0.55, cai: 0.15, sobe: 0.3, pal: 2, peso: 0.18 },
  /* 8 e 9 só chegam forçadas (touceiras.js): peso 0 no sorteio do dossel */
  { nome: 'inajá', K: 13, L: [1.6, 2.1], W: 0.34, cai: 0.75, sobe: 1.7, dobra: 0.55, linhas: 6, pal: 1, peso: 0, leque: true },
  { nome: 'buriti', K: 26, L: [1.2, 1.5], W: 0.9, cai: 0.3, sobe: 1.1, sobeVar: [-0.55, 2.4], dobra: 0.62, secas: 0.1, linhas: 5, leque: true, palmaLeque: true, pal: 1, peso: 0 }, /* coroa em domo: leques em todas as inclinações, dobrados em V; verde vivo como o buriti assado do atlas (buriti_a/b/c) */
  /* 10: caimbé do lavrado (Curatella americana): copa aberta verde-limão sob sol forte; peso 0 no dossel fechado */
  { nome: 'caimbé', K: 10, L: [0.55, 0.80], W: 0.62, cai: 0.12, sobe: 0.22, cima: [0.095, 0.145, 0.028], avesso: [0.115, 0.155, 0.042], peso: 0 }
];
/* cor da copa 3D = PALETA da espécie (paleta.js): variante do meio x fator (cima = folha de cima, avesso um pouco mais claro) */
var FATOR_CIMA = 0.25, FATOR_AVESSO = 0.36;
ESPECIES_COPA.forEach(function (e) { if (e.pal === undefined) return; /* caimbé: cor própria do lavrado */ var m = PALETA_ESP[e.pal][1]; e.cima = m.map(function (v) { return v * FATOR_CIMA; }); e.avesso = m.map(function (v) { return v * FATOR_AVESSO; }); });
var N_ESP = ESPECIES_COPA.length, EMBAUBA = 2;
/* variantes (variantes.js): 4 floats por variante, espécie a espécie; a variante da copa = hashPal(centro) % N_VARIANTES (o mesmo sorteio da âncora) */
var TABELA_VARIANTES = tabelaCopaFloat(N_ESP);

/** gerador determinístico (mulberry32) */
function sorte(semente) {
  var a = semente >>> 0;
  return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function hash2(x, z) { var h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }

/**
 * Molde de um tufo de raio 1 para uma espécie: K ramos, cada um uma grade linhas×3 (3×3 = 8 triângulos), dobrada no eixo e caída.
 * "leque" (bambu, palmeira): os ramos saem do centro para fora, como palha.
 * @returns {{pos:Float32Array, nor:Float32Array, uv:Float32Array, idx:Uint16Array, tris:number}}
 */
export function geraTufo(esp, K, semente) {
  var u = sorte(semente), pos = [], nor = [], uv = [], idx = [], CIMA = [0, 1, 0];
  for (var s = 0; s < K; s++) {
    var ang = (esp.leque ? s / K : 0) * Math.PI * 2 + u() * (esp.leque ? 0.5 : Math.PI * 2);
    var el = Math.asin(Math.min(1, u() * 1.5 - 0.5)), r = esp.leque ? 0.08 * u() : 0.45 + 0.55 * Math.sqrt(u());
    var c = [Math.cos(ang) * Math.cos(el) * r, Math.sin(el) * 0.55 * r, Math.sin(ang) * Math.cos(el) * r];
    var sv = esp.sobeVar ? esp.sobeVar[0] + (esp.sobeVar[1] - esp.sobeVar[0]) * u() : 0.5 + u(); /* sobeVar: faixa de inclinação (buriti tem leque caído e leque em pé) */
    var sdF = esp.secas ? u() : -1; /* sorte da folha (cor no shader); folha seca (sd < secas) pende rente ao tronco em vez de ficar espetada */
    if (esp.secas && sdF < esp.secas) sv = -3.2;
    var a = norm([Math.cos(ang) + (u() - 0.5) * 0.5, esp.sobe * sv, Math.sin(ang) + (u() - 0.5) * 0.5]);
    var sd = sdF >= 0 ? sdF : u(), L = esp.L[0] + (esp.L[1] - esp.L[0]) * u(), W = L * esp.W;
    var b = norm(cruz(a, CIMA)), n = norm(cruz(b, a)); if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    var base = esp.leque ? c : [c[0] - a[0] * L * 0.4, c[1] - a[1] * L * 0.4, c[2] - a[2] * L * 0.4], v0 = pos.length / 3;
    var NL = esp.linhas || 3; /* linhas ao longo do ramo: a palha da palmeira precisa de mais para fazer o arco (sobe e depois cai) */
    for (var ti = 0; ti < NL; ti++) for (var ui = 0; ui < 3; ui++) {
      var t = ti / (NL - 1), uu = ui - 1, au = Math.abs(uu), cai = L * esp.cai * t * t, dobra = W * (esp.dobra || 0.26) * au; /* palmeira: dobra funda = folíolos pendurados */
      var larg = esp.palmaLeque ? (t < 0.2 ? 0.05 : t < 0.3 ? 0.12 : t < 0.55 ? 0.75 : 1) : 1; /* buriti: pecíolo fino (até t=.3) e depois o leque largo */
      var bordaCai = esp.palmaLeque ? L * 0.2 * au * Math.max(0, t - 0.45) : 0; /* leque: as bordas pendem, a folha vira concha */
      for (var k = 0; k < 3; k++) pos.push(base[k] + a[k] * L * t + b[k] * W * uu * larg - n[k] * dobra - CIMA[k] * (cai + bordaCai));
      var nn = norm([n[0] + b[0] * uu * 0.35, n[1] + b[1] * uu * 0.35, n[2] + b[2] * uu * 0.35]);
      nor.push(nn[0], nn[1], nn[2]); uv.push(uu, t, 0, sd);
    }
    for (ti = 0; ti < NL - 1; ti++) for (ui = 0; ui < 2; ui++) {
      var q = v0 + ti * 3 + ui; idx.push(q, q + 1, q + 4, q, q + 4, q + 3);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint16Array(idx), tris: idx.length / 3 };
}

/** espécie de uma copa do dossel: mesma para o grupo de ~9 m (uma copa), borda/clareira favorece embaúba */
export function especieDaCopa(cx, cz, borda) {
  var tot = 0, i, p = [];
  for (i = 0; i < N_ESP; i++) { p[i] = ESPECIES_COPA[i].peso * (i === EMBAUBA ? 1 + borda * 6 : 1); tot += p[i]; }
  var r = hash2(Math.floor(cx / 9), Math.floor(cz / 9)) * tot;
  for (i = 0; i < N_ESP; i++) { r -= p[i]; if (r <= 0 && p[i] > 0) return i; }
  return 6;
}

var VS = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec4 aU;
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;layout(location=5)in vec4 iC;
uniform float uRaio;
${FOG_GLSL}
${FOGO_GLSL}
${PALETA_GLSL}
uniform vec4 uVarC[${N_ESP * N_VARIANTES}]; /* variantes: larg, alt, cai, falha (variantes.js) */
vec2 gira(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
out highp vec2 vuv;out mediump vec4 vInfo;flat out mediump int vEsp;out mediump vec3 vcor;out mediump vec3 vad;out mediump vec3 vnev;out mediump float vHue;
void main(){
 vec3 base=iA.xyz-uOrg.xyz;float dH=length(iC.yz-uOrg.xz-uCam.xz); /* distância e sorte do CARTÃO de origem (iC.yz) */
 float hI=fract(sin(dot(iC.yz,vec2(21.7,63.1)))*4371.7);
 if(dH>=uRaio-${FAIXA}.+${FAIXA}.*hI||fract(hI*5.17)<smoothstep(38.,47.,uPertoAgl)){gl_Position=vec4(2.,2.,2.,1.);return;} /* subindo: as copas do alto (copas_alto.js) assumem, tufo a tufo */
 int ve=int(iC.w+.5),vk=int(hashPal(iC.yz)%${N_VARIANTES}u);vec4 vq=uVarC[ve*${N_VARIANTES}+vk]; /* variante da árvore (mesma âncora do cartão) */
 vHue=matizH(hashPal(iC.yz)); /* matiz desta copa (paleta.js MATIZ_VAR), o mesmo sorteio da variante */
 if(fract(aU.w*61.7+float(vk)*.137)<vq.w){gl_Position=vec4(2.,2.,2.,1.);return;} /* ramo que falta na variante: recorte da copa */
 vec3 p=aP;p.xz*=vq.x;p.y=p.y*vq.y-vq.z*aU.y*aU.y*.35;p.xz=gira(p.xz,iB.x);
 vec3 n0=normalize(vec3(aN.x/vq.x,aN.y/vq.y,aN.z/vq.x));n0.xz=gira(n0.xz,iB.x);
 float t=aU.y,sd=aU.w,ph=sd*40.+iA.x*.3+iA.z*.2;
 p+=vec3(sin(uTempo*1.1+ph),sin(uTempo*1.7+ph*1.3)*.5,cos(uTempo*.9+ph))*.03*t; /* pontas dos ramos balançam */
 vec3 w=base+p*iA.w+vec3(sin(uTempo*.35+iA.x*.05),0.,cos(uTempo*.3+iA.z*.05))*.05*iA.w;
 vec3 wa=w+uOrg.xyz;float hag=wa.y-iC.x;
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float fq,br;fogo(iA.xyz,fq,br);
 float lado=dot(normalize(p+vec3(0.,.01,0.)),SOL)*.5+.5,miolo=smoothstep(.3,1.,length(aP));
 float occ=mix(.3,1.,miolo)*mix(.5,1.,lado); /* lado da copa virado para o sol e casca externa: claros; miolo: sombra */
 float avesso=step(dot(n0,V),0.);vec3 n=avesso>.5?-n0:n0;
 float ndl=max((dot(n0,SOL)+.4)/1.4,0.),vis=(1.-uNuvens*.85)*uLuzCam*occ*smoothstep(-.05,.15,SOL.y);
 vec3 amb=vec3(.52,.70,.64)*(.45+.55*(n.y*.5+.5))*mix(.6,1.,occ); /* céu e luz rebatida da mata: folha de baixo não fica preta */
 vec3 dirL=avesso>.5?vec3(.55,.86,.24)*ndl*vis*1.15+vec3(.6,.8,.3)*pow(max(dot(-V,SOL),1e-4),4.)*vis*.7 /* contraluz: o sol atravessa a folha */
                    :vec3(1.05,1.,.8)*ndl*vis*1.6;
 float k=iB.y*max(luzAlt(hag),.6); /* folhagem baixa: sombra, mas não preta (a luz da mata é difusa) */
 vcor=(amb+dirL)*k*2.5;
 float espId=floor(iC.w+.5);
 float ehPalm=(abs(espId-5.)<.2||(espId>7.5&&espId<9.5))?1.:0.;
 float specK=mix(1.,2.1,ehPalm*smoothstep(.25,.65,SOL.y));
 vad=avesso>.5?vec3(0.):vec3(1.,.98,.85)*pow(max(dot(n,normalize(SOL+V)),1e-4),28.)*.35*vis*k*specK; /* brilho de folha encerada, mais forte em palmeiras ao sol alto */
 float f=nevoaP(dist,hag)*(1.-.75*iB.w);vcor*=1.-f;vad*=1.-f;vnev=corNevoa(hag,-V)*f;
 vInfo=vec4(avesso,fq*step(1.5,uFase),sd,iB.z);vEsp=int(iC.w+.5);vuv=vec2(aU.x,t);
 gl_Position=uVP*vec4(w,1.);}`;

var FS = IGN_FS + PALETA_GLSL + `
in highp vec2 vuv;in mediump vec4 vInfo;flat in mediump int vEsp;in mediump vec3 vcor;in mediump vec3 vad;in mediump vec3 vnev;in mediump float vHue;
uniform vec3 uAlbC[${N_ESP}];uniform vec3 uAlbB[${N_ESP}];
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);vec3 r=sqrt(c);if(uLente>.5){float l=dot(r,vec3(.3,.55,.15));if(uLente<1.5){float vg=clamp((r.g-r.r*.92)*4.5,0.,1.);r=mix(vec3(l*.75),vec3(.88,.15,.28)*(.5+.8*l),vg);}else if(uLente<2.5){r=vec3(l*.42+.04);}else{r=mix(vec3(l*.4,.55*l+.05,.4*l),vec3(.92,.38,.16),clamp((r.r-r.g)*3.,0.,1.));}}o=vec4(r,1.);}
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
/* folha "pinada" genérica: folíolos ao longo do eixo. N por unidade de comprimento, hw = meia-largura (fração da célula),
   sl = inclinação para a ponta, lenA/lenB = comprimento do folíolo na base/queda até a ponta, alt = alternadas, pw = forma */
float pinada(float u,float t,float N,float hwK,float sl,float lenA,float lenB,float alt,float pw,float sd,out float lum,out float veia,out float lf){
 float au=abs(u),raq=.03*(1.-t*.6);
 float len=max((lenA-lenB*t)*smoothstep(.02,.1,t)*(1.-smoothstep(.93,.995,t)),.02);
 float a=(au-raq)/len;highp float s=t*N-max(a,0.)*sl;float cel=floor(s);float f=fract(s)-.5;
 float hw=hwK*pow(max(sin(3.14159*clamp(a,0.,1.)),1e-3),pw);
 float d=max((abs(f)-hw)/N,(a-1.)*len*.5);
 if(a<0.)d=1.;
 if(alt>.5&&sign(u)!=(mod(cel,2.)<.5?1.:-1.))d=1.;
 lum=(.8+.4*hs(vec2(cel,sign(u))+sd*13.))*(1.+f*.3*sign(u));
 veia=1.-.2*(1.-smoothstep(0.,.07,abs(f)/max(hw,.01)))*step(0.,a);
 lf=smoothstep(.3,.75,fwidth(s));
 return d;}
/* folha em leque (buriti, costapalmada): pecíolo até t=.3 e depois um leque quase redondo de segmentos
   dobrados, com as pontas rasgadas; q em unidades do comprimento da folha (largura W=.9 L no molde) */
float leque(float u,float t,float sd,out float lum,out float veia,out float lf){
 float au=abs(u);
 if(t<.3){lum=.75;veia=1.;lf=0.;return (au-.03)*.5;}
 vec2 q=vec2(u*.9,t-.3);float r=length(q),th=atan(q.x,q.y);
 highp float sg=th*11.;float cel=floor(sg),f=fract(sg)-.5;
 float R=.68*(1.-.2*hs(vec2(cel,sd*7.)));
 float d=max(r-R,abs(th)-1.62)*.6;
 if(r>R*.74&&abs(f)>.44)d=1.; /* segmentos soltos só na ponta, como no buriti de verdade */
 veia=(1.-.18*(1.-smoothstep(0.,.12,abs(f))))*(1.-.2*(1.-smoothstep(0.,.025,abs(q.x)))*step(r,R*.7)); /* dobras dos segmentos e a costa no meio (suaves: de longe viravam listras de pente) */
 lum=(.88+.22*hs(vec2(cel,sd*9.)))*(1.+f*.2);lf=smoothstep(.02,.06,fwidth(r));
 return d;}
/* folha palmada (embaúba): lobos fundos saindo de um ponto, pecíolo comprido */
float palmada(float u,float t,float sd,out float lum,out float veia,out float lf){
 vec2 q=vec2(u*.5,t-.48);float r=length(q),th=atan(q.x,q.y);
 float lob=pow(abs(cos(th*4.)),.55),R=.5*mix(.32,1.,lob)*(1.-.35*smoothstep(2.6,3.14,abs(th)));
 float d=(r-R)*.6;
 float raio=abs(fract(th*4./3.14159+.5)-.5);veia=1.-.25*(1.-smoothstep(0.,.05,raio))*step(.05,r);
 lum=.85+.3*hs(vec2(floor(th*4./3.14159+.5),sd*9.));lf=smoothstep(.02,.06,fwidth(r));
 return d;}
void main(){
 highp float u=vuv.x,t=vuv.y;float au=abs(u),sd=vInfo.z;int e=vEsp;
 float lum=1.,veia=1.,lf=0.,d;
 if(e==0){d=pinada(u,t,4.,.44,.5,.7,-.3,0.,.6,sd,lum,veia,lf);       /* ingá: 4 pares de folíolos grandes, crescendo para a ponta */
  float wg=(.02+.07*fract(t*4.-.5))*step(.1,t)*(1.-step(.9,t));d=min(d,(au-wg)*.5);} /* e o eixo ALADO entre os pares (marca do ingá) */
 else if(e==1)d=pinada(u,t,3.2,.48,.55,.98,0.,1.,.55,sd,lum,veia,lf); /* castanheira: folhas largas alternadas */
 else if(e==2)d=palmada(u,t,sd,lum,veia,lf);                          /* embaúba */
 else if(e==3)d=pinada(u,t,16.,.40,.7,.95,.4,0.,.65,sd,lum,veia,lf);  /* paricá: fininha */
 else if(e==4)d=pinada(u,t,5.,.14,1.3,.97,.1,1.,.8,sd,lum,veia,lf);   /* bambu: lâminas estreitas para a ponta */
 else if(e==5)d=pinada(u,t,22.,.22,.9,.98,.3,0.,.9,sd,lum,veia,lf);   /* palmeira: folíolos longos e finos */
 else if(e==6)d=pinada(u,t,7.,.30,.45,.8,.25,1.,.75,sd,lum,veia,lf);  /* louro: lanceoladas pontudas */
 else if(e==8)d=pinada(u,t,17.,.28,.55,.97,.2,0.,.85,sd,lum,veia,lf); /* inajá: folíolos rígidos, abertos em V (não pendem) */
 else if(e==9)d=leque(u,t,sd,lum,veia,lf);                             /* buriti: folha em leque redondo */
 else d=pinada(u,t,3.4,.46,.45,.85,.15,1.,.5,sd,lum,veia,lf);         /* apuí: elípticas de couro, alternadas */
 if(e==1||e==6||e==7){float ln=abs(fract((au/.98)*6.-abs(fract(t*3.2)-.5)*2.5)-.5);veia*=1.-.08*(1.-smoothstep(0.,.08,ln));}
 float raqW=e==2?.025*step(t,.3):e==9?.0:(e==5||e==8)?.05*(1.-t*.7):.03*(1.-t*.6),dr=au-raqW;
 float al=clamp(.5-d/max(fwidth(d),1e-5),0.,1.);
 float alR=clamp(.5-dr/max(fwidth(dr),1e-5),0.,1.)*step(t,.97)*step(.0,t);
 float env=e==2?length(vec2(u*.5,t-.48))-.42:e==9?(t<.3?au-.03:length(vec2(u*.9,t-.3))-.6):au-(.85-.35*t);float alL=clamp(.5-env/max(fwidth(env),1e-5),0.,1.)*.62;
 al=mix(al,alL,lf);float a2=max(al,alR*(1.-lf));
 if(a2<.5)discard; /* corte firme: sem pontilhado */
 vec3 alb=mix(uAlbC[e],uAlbB[e],vInfo.x)*mix(.88,1.12,vInfo.w*.5+.5);
 if(e!=9)alb=variaH(alb,vHue); /* matiz por copa (buriti tem cor própria, fica como está) */
 if(e==9)alb=sd<.1?vec3(.062,.044,.026)*(.9+.2*lum):sd<.16?mix(alb,vec3(.12,.11,.04),.45):alb; /* buriti: folha seca pendurada, marrom-palha; sem broto vermelho */
 else alb=sd<.035?mix(alb,vec3(.13,.05,.03),.8):sd<.09?mix(alb,vec3(.11,.10,.035),.6):alb; /* broto avermelhado, folha velha */
 alb*=lum*veia;
 if(alR>al)alb=(e==5||e==8)?vec3(.08,.08,.04):vec3(.07,.06,.035); /* talo / ráquis */
 float crF=fract(sd*7.31+vHue*.37),cr=vInfo.y*smoothstep(.12,.5,crF); /* copa crestada no "Hoje" (ESTIMADO): manchada, folha a folha, com verdes no meio */
 alb=mix(alb,mix(vec3(.085,.036,.012),vec3(.075,.055,.025),fract(crF*3.7))*(.75+.5*lum),cr); /* ferrugem a palha-seca escura; antes .16/.09/.04 liso virava papel creme */
 tom(alb*vcor+vad*lum+vnev);}`;

export function criaCopa3d(gl, ctx) {
  var perto = ctx.perto, cfg = POR_NIVEL[ctx.nivel] || POR_NIVEL[2], P = null;
  if (ctx.vitrine) cfg = { max: Math.max(cfg.max, 4000), k: cfg.k, raio: Math.max(cfg.raio, ctx.vitrine.dist + ctx.vitrine.e.copa + 4) }; // vitrine: o espécime inteiro em 3D
  var estado = { tufos: 0, raio: 0, tris: 0, erro: null, ligado: true, porEspecie: [] };
  var inst = new Float32Array(cfg.max * FLT), lista = new Float32Array(CAP_LISTA * FLT), dist = new Float32Array(CAP_LISTA);
  var vit = ctx.vitrine || null;
  var forcada = vit ? vit.esp : +(new URLSearchParams(location.search).get('especie') ?? -1); // teste/comparação: ?especie=N põe todas as copas numa espécie só
  if (!(forcada >= 0 && forcada < N_ESP)) forcada = -1;
  var moldes = [], bi = null, ultX = 1e9, ultZ = 1e9, relogio = 0, faixa = [];
  try {
    P = criaPrograma(gl, 'copa3d', { vs: VS, fs: FS });
    gl.useProgram(P.p); if (P.u.uMask) gl.uniform1i(P.u.uMask, 1); if (P.u.uTempoT) gl.uniform1i(P.u.uTempoT, 3);
    var ac = new Float32Array(N_ESP * 3), ab = new Float32Array(N_ESP * 3);
    ESPECIES_COPA.forEach(function (e, i) { ac.set(e.cima, i * 3); ab.set(e.avesso, i * 3); });
    gl.uniform3fv(P.u['uAlbC[0]'] || P.u.uAlbC, ac); gl.uniform3fv(P.u['uAlbB[0]'] || P.u.uAlbB, ab);
    gl.uniform4fv(P.u['uVarC[0]'] || P.u.uVarC, TABELA_VARIANTES);
    bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    ESPECIES_COPA.forEach(function (esp, i) {
      var m = geraTufo(esp, Math.max(4, Math.round(esp.K * cfg.k)), 20261204 + i * 977);
      var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      [[m.pos, 0, 3], [m.nor, 1, 3], [m.uv, 2, 4]].forEach(function (b) {
        var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, b[0], gl.STATIC_DRAW);
        gl.enableVertexAttribArray(b[1]); gl.vertexAttribPointer(b[1], b[2], gl.FLOAT, false, 0, 0);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, bi);
      for (var l = 0; l < 3; l++) { gl.enableVertexAttribArray(3 + l); gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, l * 16); gl.vertexAttribDivisor(3 + l, 1); }
      var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      moldes.push({ vao: vao, nIdx: m.idx.length, tris: m.tris });
    });
  } catch (e) { estado.erro = e.message; P = null; console.error('copa 3D:', e); }

  function refaz(px, pz) {
    var n = perto.copas ? perto.copas(px, pz, cfg.raio, lista, CAP_LISTA) : 0, i, o;
    if (ctx.extras) n = ctx.extras(px, pz, cfg.raio, lista, n, CAP_LISTA);
    for (i = 0; i < n; i++) {
      o = i * FLT; dist[i] = Math.hypot(lista[o + 9] - px, lista[o + 10] - pz);
      // espécie: vinda de fora (iC.w = espécie + 1) ou sorteada pela copa
      lista[o + 11] = forcada >= 0 ? forcada : lista[o + 11] > 0.5 ? lista[o + 11] - 1 : especieDaCopa(lista[o + 9], lista[o + 10], lista[o + 7]);
      if (lista[o + 11] === EMBAUBA) lista[o + 3] *= ESPECIES_COPA[EMBAUBA].esc;
    }
    var ord = []; for (i = 0; i < n; i++) ord.push(i);
    ord.sort(function (a, b) { return dist[a] - dist[b]; });
    var k = Math.min(n, cfg.max), cont = new Array(N_ESP).fill(0), ini = new Array(N_ESP).fill(0), pos;
    for (i = 0; i < k; i++) cont[lista[ord[i] * FLT + 11]]++;
    for (i = 1; i < N_ESP; i++) ini[i] = ini[i - 1] + cont[i - 1];
    pos = ini.slice();
    for (i = 0; i < k; i++) { var s = lista[ord[i] * FLT + 11]; inst.set(lista.subarray(ord[i] * FLT, ord[i] * FLT + FLT), pos[s]++ * FLT); }
    faixa = cont.map(function (c, s) { return { ini: ini[s], n: c }; });
    estado.tufos = k; estado.porEspecie = cont;
    estado.raio = k === 0 ? 0 : k < n ? Math.max(0, dist[ord[k - 1]]) : cfg.raio; // cortou pelo orçamento: o raio encolhe até o último que coube
    estado.tris = cont.reduce(function (t, c, s) { return t + c * moldes[s].tris; }, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, k * FLT));
  }

  return {
    estado: estado,
    /** raio (m) dentro do qual os cartões de copa dão lugar à copa 3D; 0 = desligada */
    raio: function () { return P && estado.ligado ? estado.raio : 0; },
    atualiza: function (dt, pose, agl) {
      if (!P || !estado.ligado) return;
      if (agl > AGL_MAX) { estado.raio = 0; estado.tufos = 0; ultX = 1e9; return; }
      relogio += dt;
      if (Math.hypot(pose.x - ultX, pose.z - ultZ) > MOVE_REFAZ || relogio > TEMPO_REFAZ) { relogio = 0; ultX = pose.x; ultZ = pose.z; refaz(pose.x, pose.z); }
    },
    desenha: function (R, gl) {
      if (!P || !estado.ligado || !estado.tufos || !R.vis.flora) return;
      R.usa(P); gl.disable(gl.CULL_FACE); gl.uniform1f(P.u.uRaio, estado.raio);
      for (var s = 0; s < moldes.length; s++) {
        var f = faixa[s]; if (!f || !f.n) continue;
        gl.bindVertexArray(moldes[s].vao); gl.bindBuffer(gl.ARRAY_BUFFER, bi);
        for (var l = 0; l < 3; l++) gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, f.ini * FLT * 4 + l * 16);
        gl.drawElementsInstanced(gl.TRIANGLES, moldes[s].nIdx, gl.UNSIGNED_SHORT, 0, f.n);
        R.conta(moldes[s].nIdx, f.n);
      }
      gl.bindVertexArray(null);
    }
  };
}
