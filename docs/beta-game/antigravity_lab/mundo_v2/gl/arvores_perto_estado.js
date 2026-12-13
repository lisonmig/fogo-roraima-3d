/* gl/arvores_perto_estado.js — Árvores 3D procedurais reais em baixa altitude (estado.html), usando os
   geradores puros de arvore.js (troncos curvos, galhos, sapopemas, raízes de apuí, vagens, ouriços),
   copa3d.js (folhagem SDF multi-espécie) e touceiras.js (buritis com leque + saia seca, inajás, açaís, tabocas).
   Usa apenas uRuido (unidade 2) + UBO Cena (0..38 m até AGL <= 65 m), sem conflito de texturas. */
import { criaPrograma } from './nucleo.js';
import { FORMAS, geraArvore } from './arvore.js';
import { ESPECIES_COPA, geraTufo, especieDaCopa } from './copa3d.js';
import { pontoCaule, touceirasDaCelula } from './touceiras.js';
import { FOG_GLSL, IGN_FS } from './progs_perto.js';

var CEL = 12, RAIO = 38, RAIO_ATIVO = 36, AGL_MAX = 65;
var R_TERRA = 6371000.0;
var CURVA = (1 / (2 * R_TERRA)).toExponential(6);
var LADOS_G = 7, ANEIS_G = 6, FLT_G = 16;
var LADOS_C = 7, ANEIS_C = 18, FLT_C = 8;
var FLT_T = 12;
var N_ESP = ESPECIES_COPA.length;
var EMBAUBA = 2;
function escolheEspecieMata(h4) {
  if (h4 < 0.34) return 6; // louro (34%)
  if (h4 < 0.62) return 0; // inga (28%)
  if (h4 < 0.84) return 3; // parica/faveira (22%)
  if (h4 < 0.96) return 2; // embauba (12%)
  return 7;                // apui raro (4%)
}

function hash(x, z, k) {
  var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ---- 1. Programa de troncos e galhos (Bezier instanciado + casca procedural em uRuido) ---- */
var VS_GALHO = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;layout(location=5)in vec4 iC;layout(location=6)in vec4 iD;
uniform float uRaio;
${FOG_GLSL}
out mediump vec3 vluz;out mediump vec3 vnev;out highp vec2 vuv;out mediump float vMusgo;out mediump float vHag;flat out mediump float vTipo;flat out mediump float vTinta;
void main(){
 float t=aP.z,s=1.-t;vec3 p0=iA.xyz,p1=iB.xyz,p2=iC.xyz;
 vec3 c=s*s*p0+2.*s*t*p1+t*t*p2,tg=normalize(2.*s*(p1-p0)+2.*t*(p2-p1)+vec3(0.,1e-5,0.));
 vec3 ref=abs(tg.y)<.95?vec3(0.,1.,0.):vec3(1.,0.,0.),bx=normalize(cross(tg,ref)),bz=cross(bx,tg);
 vec3 n=normalize(bx*aP.x+bz*aP.y);float r=mix(iA.w,iB.w,t),tipo=floor(iC.w);
 if(tipo>3.5){float e=2.*t-1.;r*=sqrt(max(0.,1.-e*e));n=normalize(n*sqrt(max(0.,1.-e*e))+tg*e);}
 if(tipo>1.5&&tipo<2.5)c.xz+=vec2(sin(uTempo*1.3+p0.x),cos(uTempo*1.1+p0.z))*.05*t*t;
 float hag=c.y-iD.x;
 if(iD.y>0.){float ang=atan(aP.y,aP.x);r*=1.+iD.y*exp(-max(0.,hag)/max(.5,iA.w*2.5))*(.55+.45*pow(abs(sin(ang*2.5+p0.x)),3.));}
 vec3 w=c+n*r-uOrg.xyz;
 vec2 relC=w.xz-uCam.xz;
 float dH=length(relC);
 float hI=fract(sin(dot(p0.xz,vec2(21.7,63.1)))*4371.7);
 if(dH>=uRaio-3.+3.*hI){gl_Position=vec4(2.,2.,2.,1.);return;}
 w.y-=dot(relC,relC)*${CURVA};
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float sn=sombraN(w);
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam*sn;
 float la=.42+.58*ndl+.28*(n.y*.5+.5);
 vluz=vec3(la*mix(mix(.28,1.02,smoothstep(0.,18.,hag)),.92,.25));
 vMusgo=tipo<1.5?smoothstep(.15,.75,n.y)*.7+.5*(1.-smoothstep(.3,1.8,hag)):0.;
 float f=nevoaP(dist,hag);vluz*=1.-f;vnev=corNevoa(hag,-V)*f;
 float voltas=max(1.,floor(r*5.5+.5));
 vuv=vec2(atan(aP.y,aP.x)/6.2832*voltas,t*length(p2-p0)*.42);
 vHag=hag;
 vTipo=tipo;vTinta=fract(iC.w);
 gl_Position=uVP*vec4(w,1.);}`;

var FS_GALHO = `
in mediump vec3 vluz;in mediump vec3 vnev;in highp vec2 vuv;in mediump float vMusgo;in mediump float vHag;flat in mediump float vTipo;flat in mediump float vTinta;
uniform sampler2D uRuido;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
void main(){
 vec3 alb;
 if(vTipo>1.5&&vTipo<2.5){
  float can=.75+.25*abs(sin(vuv.x*6.2832*5.));alb=vec3(.085,.13,.035)*can;
 }else{
  float fenda=texture(uRuido,vec2(vuv.x*2.6,vuv.y*.55)).r;
  float grao=texture(uRuido,vec2(vuv.x*7.5,vuv.y*2.4)).g;
  float mancha=texture(uRuido,vuv.xy*.35+.37).b;
  vec3 cCinza=vec3(.036,.034,.030)*(.60+.60*fenda)*(.85+.30*grao);
  vec3 cMarrom=vec3(.050,.033,.020)*(.58+.62*fenda)*(.85+.30*grao);
  alb=mix(cCinza,cMarrom,vTinta);
  float liq=smoothstep(.54,.78,mancha)*.48;
  alb=mix(alb,vec3(.13,.14,.11)*(.75+.5*grao),liq*(1.-vMusgo));
  alb=mix(alb,vec3(.018,.045,.010)*(.75+.5*grao),min(1.,vMusgo)*.78);
  if(vTinta>.92&&vTipo>.5&&vTipo<1.5){
   float cham=1.-smoothstep(.2,2.2,vHag);
   alb=mix(alb,vec3(.015,.013,.011)*(.8+.4*fenda),cham*.82);
  }
  if(vTipo>3.5)alb=vec3(.10,.055,.025)*(.8+.4*fenda);
  else if(vTipo>2.5)alb*=.72;
 }
 tom(alb*vluz+vnev);}`;

/* ---- 2. Programa de caules curvos (buriti com saia seca, inajá, açaí, taboca) ---- */
var VS_CAULE = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
uniform float uRaio;
${FOG_GLSL}
out mediump vec3 vcor;out mediump vec3 vnev;out highp vec2 vC;out mediump float vSaia;flat out mediump float vTipo;flat out mediump float vH;flat out mediump float vLs;
void main(){
 float t=aP.z,h=iA.w,r=iB.x*(iB.w>.5?1.-.25*t:1.);
 if(iB.w<.5){float bPalha=1.-smoothstep(0.,.65,t*h);r*=1.+2.2*bPalha;}
 if(iB.w>.5&&iB.w<1.5)r*=1.+.3*smoothstep(h-2.,h-1.7,t*h);
 vSaia=0.;vLs=0.;
 if(iB.w>1.5&&iB.w<2.5){
  float hz=fract(sin(dot(iA.xz,vec2(41.3,17.9)))*2917.3);
  float Ls=hz<.55?1.4+1.6*fract(hz*7.13):0.;vLs=Ls;
  float y=t*h,k=clamp((y-(h-Ls))/max(Ls-.2,.1),0.,1.),sk=Ls>0.?smoothstep(h-Ls-.3,h-Ls+.1,y)*(1.-smoothstep(h-.3,h-.05,y)):0.;
  float an=atan(aP.y,aP.x),rs=mix(.36,.82,pow(k,.7))*(1.+.22*sin(an*5.+iA.x)+.14*sin(an*11.+iA.z));
  if(sk>.01&&rs>r){r=mix(r,rs,sk);vSaia=sk;}
 }
 vec3 dir=vec3(cos(iB.y),0.,sin(iB.y));
 float cb=iB.w<.5?iB.z*h*0.55:0.;
 vec3 c=iA.xyz+vec3(0.,h*t-cb*t*t*t*t,0.)+dir*iB.z*h*t*t;
 vec3 tg=normalize(vec3(0.,h-4.*cb*t*t*t,0.)+dir*2.*iB.z*h*t),bx=normalize(cross(tg,vec3(0.,0.,1.))),bz=cross(bx,tg);
 vec3 n=normalize(bx*aP.x+bz*aP.y);
 vec2 relH=iA.xz-uOrg.xz-uCam.xz;
 float dH=length(relH);
 float hI=fract(sin(dot(iA.xz,vec2(21.7,63.1)))*4371.7);
 if(dH>=uRaio-3.+3.*hI){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 w=c+n*r-uOrg.xyz;
 float ph=iA.x*.37+iA.z*.21;w.xz+=vec2(sin(uTempo*.6+ph),cos(uTempo*.5+ph))*.04*t*t*h*.1;
 vec2 relC=w.xz-uCam.xz;
 w.y-=dot(relC,relC)*${CURVA};
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float hag=h*t;
 float sn=sombraN(w);
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam*sn;
 vec3 amb=vec3(.50,.66,.62)*(.35+.3*n.y);
 vcor=(amb+vec3(1.05,1.,.8)*ndl*.9)*luzAlt(hag)*1.9;
 float f=nevoaP(dist,hag)*((iB.w>1.5&&iB.w<2.5)||iB.w>3.2?.25:1.);vcor*=1.-f;vnev=corNevoa(hag,-V)*f;
 vC=vec2(t*h,atan(aP.y,aP.x));vTipo=iB.w;vH=h;
 gl_Position=uVP*vec4(w,1.);}`;

var FS_CAULE = `
in mediump vec3 vcor;in mediump vec3 vnev;in highp vec2 vC;in mediump float vSaia;flat in mediump float vTipo;flat in mediump float vH;flat in mediump float vLs;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
float hs(float x){return fract(sin(x*91.7)*43758.5453);}
void main(){
 vec3 alb;float y=vC.x;
 if(vTipo<.5){
  float no=1.-smoothstep(0.,.035,abs(fract(y/.42)-.5)-.465);float seg=floor(y/.42);
  alb=mix(vec3(.13,.17,.035),vec3(.20,.20,.06),hs(seg))*(1.-.45*no);
  alb=mix(alb,vec3(.10,.09,.06),smoothstep(.6,.9,hs(seg*3.1+floor(vC.y*3.))))*mix(.85,1.1,hs(seg+7.));
  float palhaBase=1.-smoothstep(.22,.68,y);
  alb=mix(alb,vec3(.18,.13,.075)*mix(.82,1.15,hs(floor(y*12.)+floor(vC.y*5.))),palhaBase*.92);
 }else if(vTipo<1.5){
  float an=smoothstep(.0,.25,abs(fract(y/.16)-.5));alb=vec3(.13,.12,.10)*(.8+.2*an)*mix(.9,1.1,hs(floor(y/.16)));
  alb=mix(alb,vec3(.075,.12,.045)*(.9+.1*sin(vC.y*9.)),smoothstep(vH-2.05,vH-1.95,y));
 }else if(vTipo>2.5){
  float bo=fract(y/.55+floor(vC.y*1.6/3.14159)*.5),fu=smoothstep(.55,.95,bo);
  alb=mix(vec3(.11,.085,.055),vec3(.05,.04,.03),fu)*mix(.85,1.15,hs(floor(y/.55)*7.+floor(vC.y*1.6)));
  alb=mix(alb,vec3(.13,.12,.10),smoothstep(vH*.5,vH*.2,y));
 }else{
  float an=smoothstep(.0,.3,abs(fract(y/.5)-.5));alb=vec3(.165,.155,.14)*(.84+.16*an)*mix(.9,1.06,hs(floor(y/.5)));
  if(vSaia>.05){
   highp float col=floor(vC.y*14.);float pa=hs(col),fio=abs(fract(vC.y*14.)-.5);
   if(y<vH-vLs+.7*pa)discard;
   alb=mix(vec3(.105,.075,.045),vec3(.065,.05,.035),pa)*(.72+.38*smoothstep(.0,.45,fio))*mix(.8,1.1,hs(col*3.1+floor(y*1.5)));
  }
 }
 tom(alb*vcor+vnev);}`;

/* ---- 3. Programa de folhagem SDF multi-espécie (copa3d sem textura de fogo) ---- */
var VS_COPA = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec4 aU;
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;layout(location=5)in vec4 iC;
uniform float uRaio;
${FOG_GLSL}
vec2 gira(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
out highp vec2 vuv;out mediump vec4 vInfo;flat out mediump int vEsp;out mediump vec3 vcor;out mediump vec3 vad;out mediump vec3 vnev;
void main(){
 vec3 base=iA.xyz-uOrg.xyz;
 float dH=length(iC.yz-uOrg.xz-uCam.xz);
 float hI=fract(sin(dot(iC.yz,vec2(21.7,63.1)))*4371.7);
 if(dH>=uRaio-4.+4.*hI){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 p=aP;p.xz=gira(p.xz,iB.x);vec3 n0=normalize(aN);n0.xz=gira(n0.xz,iB.x);
 float t=aU.y,sd=aU.w,ph=sd*40.+iA.x*.3+iA.z*.2;
 p+=vec3(sin(uTempo*1.1+ph),sin(uTempo*1.7+ph*1.3)*.5,cos(uTempo*.9+ph))*.03*t;
 vec3 w=base+p*iA.w+vec3(sin(uTempo*.35+iA.x*.05),0.,cos(uTempo*.3+iA.z*.05))*.05*iA.w;
 vec3 wa=w+uOrg.xyz;float hag=wa.y-iC.x;
 vec2 relC=w.xz-uCam.xz;
 w.y-=dot(relC,relC)*${CURVA};
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float lado=dot(normalize(p+vec3(0.,.01,0.)),SOL)*.5+.5,miolo=smoothstep(.3,1.,length(aP));
 float occ=mix(.3,1.,miolo)*mix(.5,1.,lado);
 float avesso=step(dot(n0,V),0.);vec3 n=avesso>.5?-n0:n0;
 float sn=sombraN(w);
 float ndl=max(dot(n0,SOL),0.),vis=(1.-uNuvens*.85)*uLuzCam*sn*occ*smoothstep(-.05,.15,SOL.y);
 vec3 amb=vec3(.52,.70,.64)*(.45+.55*(n.y*.5+.5))*mix(.6,1.,occ);
 vec3 dirL=avesso>.5?vec3(.26,.54,.14)*ndl*vis+vec3(.38,.60,.18)*pow(max(dot(-V,SOL),1e-4),4.)*vis*.55
                    :vec3(.92,.90,.74)*ndl*vis*1.35;
 float k=iB.y*max(luzAlt(hag),.48);
 vcor=(amb+dirL)*k*1.52;
 float espId=floor(iC.w+.5);
 float ehPalm=(abs(espId-5.)<.2||(espId>7.5&&espId<9.5))?1.:0.;
 float specK=mix(1.,2.1,ehPalm*smoothstep(.25,.65,SOL.y));
 vad=avesso>.5?vec3(0.):vec3(1.,.98,.85)*pow(max(dot(n,normalize(SOL+V)),1e-4),28.)*.25*vis*k*specK;
 float f=nevoaP(dist,hag)*(1.-.75*iB.w);vcor*=1.-f;vad*=1.-f;vnev=corNevoa(hag,-V)*f;
 vInfo=vec4(avesso,0.,sd,iB.z);vEsp=int(iC.w+.5);vuv=vec2(aU.x,t);
 gl_Position=uVP*vec4(w,1.);}`;

var FS_COPA = IGN_FS + `
in highp vec2 vuv;in mediump vec4 vInfo;flat in mediump int vEsp;in mediump vec3 vcor;in mediump vec3 vad;in mediump vec3 vnev;
uniform vec3 uAlbC[${N_ESP}];uniform vec3 uAlbB[${N_ESP}];
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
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
float leque(float u,float t,float sd,out float lum,out float veia,out float lf){
 float au=abs(u);
 if(t<.3){lum=.75;veia=1.;lf=0.;return (au-.03)*.5;}
 vec2 q=vec2(u*.9,t-.3);float r=length(q),th=atan(q.x,q.y);
 highp float sg=th*11.;float cel=floor(sg),f=fract(sg)-.5;
 float R=.68*(1.-.2*hs(vec2(cel,sd*7.)));
 float d=max(r-R,abs(th)-1.62)*.6;
 if(r>R*.74&&abs(f)>.44)d=1.;
 veia=(1.-.18*(1.-smoothstep(0.,.12,abs(f))))*(1.-.2*(1.-smoothstep(0.,.025,abs(q.x)))*step(r,R*.7));
 lum=(.88+.22*hs(vec2(cel,sd*9.)))*(1.+f*.2);lf=smoothstep(.02,.06,fwidth(r));
 return d;}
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
 if(e==0){d=pinada(u,t,4.,.44,.5,.7,-.3,0.,.6,sd,lum,veia,lf);
  float wg=(.02+.07*fract(t*4.-.5))*step(.1,t)*(1.-step(.9,t));d=min(d,(au-wg)*.5);}
 else if(e==1)d=pinada(u,t,3.2,.48,.55,.98,0.,1.,.55,sd,lum,veia,lf);
 else if(e==2)d=palmada(u,t,sd,lum,veia,lf);
 else if(e==3)d=pinada(u,t,16.,.40,.7,.95,.4,0.,.65,sd,lum,veia,lf);
 else if(e==4)d=pinada(u,t,5.,.14,1.3,.97,.1,1.,.8,sd,lum,veia,lf);
 else if(e==5)d=pinada(u,t,22.,.22,.9,.98,.3,0.,.9,sd,lum,veia,lf);
 else if(e==6)d=pinada(u,t,7.,.30,.45,.8,.25,1.,.75,sd,lum,veia,lf);
 else if(e==8)d=pinada(u,t,17.,.28,.55,.97,.2,0.,.85,sd,lum,veia,lf);
 else if(e==9)d=leque(u,t,sd,lum,veia,lf);
 else d=pinada(u,t,3.4,.46,.45,.85,.15,1.,.5,sd,lum,veia,lf);
 if(e==1||e==6||e==7){float ln=abs(fract((au/.98)*6.-abs(fract(t*3.2)-.5)*2.5)-.5);veia*=1.-.08*(1.-smoothstep(0.,.08,ln));}
 float raqW=e==2?.025*step(t,.3):e==9?.0:(e==5||e==8)?.05*(1.-t*.7):.03*(1.-t*.6),dr=au-raqW;
 float al=clamp(.5-d/max(fwidth(d),1e-5),0.,1.);
 float alR=clamp(.5-dr/max(fwidth(dr),1e-5),0.,1.)*step(t,.97)*step(.0,t);
 float env=e==2?length(vec2(u*.5,t-.48))-.42:e==9?(t<.3?au-.03:length(vec2(u*.9,t-.3))-.6):au-(.85-.35*t);float alL=clamp(.5-env/max(fwidth(env),1e-5),0.,1.)*.62;
 al=mix(al,alL,lf);float a2=max(al,alR*(1.-lf));
 if(a2<.5)discard;
 vec3 alb=mix(uAlbC[e],uAlbB[e],vInfo.x)*mix(.88,1.12,vInfo.w*.5+.5);
 if(e==9)alb=sd<.1?vec3(.062,.044,.026)*(.9+.2*lum):sd<.16?mix(alb,vec3(.12,.11,.04),.45):alb;
 else alb=sd<.035?mix(alb,vec3(.13,.05,.03),.8):sd<.09?mix(alb,vec3(.11,.10,.035),.6):alb;
 alb*=lum*veia;
 if(alR>al)alb=(e==5||e==8)?vec3(.08,.08,.04):vec3(.07,.06,.035);
 tom(alb*vcor+vad*lum+vnev);}`;

function criaTuboGalho() {
  var pos = [], idx = [], i, j;
  for (j = 0; j <= ANEIS_G; j++) for (i = 0; i <= LADOS_G; i++) {
    var a = i / LADOS_G * Math.PI * 2;
    pos.push(Math.cos(a), Math.sin(a), j / ANEIS_G);
  }
  for (j = 0; j < ANEIS_G; j++) for (i = 0; i < LADOS_G; i++) {
    var q = j * (LADOS_G + 1) + i;
    idx.push(q, q + 1, q + LADOS_G + 2, q, q + LADOS_G + 2, q + LADOS_G + 1);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

function criaTuboCaule() {
  var pos = [], idx = [], i, j;
  for (j = 0; j <= ANEIS_C; j++) for (i = 0; i < LADOS_C; i++) {
    var a = i / LADOS_C * Math.PI * 2;
    pos.push(Math.cos(a), Math.sin(a), j / ANEIS_C);
  }
  for (j = 0; j < ANEIS_C; j++) for (i = 0; i < LADOS_C; i++) {
    var a0 = j * LADOS_C + i, a1 = j * LADOS_C + (i + 1) % LADOS_C;
    idx.push(a0, a1, a1 + LADOS_C, a0, a1 + LADOS_C, a0 + LADOS_C);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

export function criaArvoresPertoEstado(gl, opc) {
  var relevo = opc.relevo;
  var ocupacaoFn = opc.ocupacaoCidadeFn || null;
  var toque = !!opc.toque;
  var visivel = opc.visivel !== false;

  var CAP_SEG = toque ? 650 : 1150;
  var CAP_TUFOS = toque ? 480 : 850;
  var CAP_CAULE = toque ? 200 : 400;
  var K_TUFO = toque ? 0.55 : 0.85;

  var estado = { arvores: 0, galhos: 0, tufos: 0, caules: 0, ativo: false };
  var raioReal = 0;
  var PG = null, PC = null, PF = null;
  var vaoG = null, biG = null, nIdxG = 0;
  var vaoC = null, biC = null, nIdxC = 0;
  var biF = null, moldesF = [], faixasF = [];

  var instG = new Float32Array(CAP_SEG * FLT_G);
  var instC = new Float32Array(CAP_CAULE * FLT_C);
  var listaF = new Float32Array(CAP_TUFOS * FLT_T);
  var instF = new Float32Array(CAP_TUFOS * FLT_T);
  var distF = new Float32Array(CAP_TUFOS);
  var nSeg = 0, nCaule = 0, nTufos = 0;
  var arvoresMem = [], caulesMem = [];
  var celAnt = null, lastVer = -1;

  try {
    PG = criaPrograma(gl, 'arvores_perto_galho', { vs: VS_GALHO, fs: FS_GALHO });
    gl.useProgram(PG.p);
    if (PG.u.uRuido) gl.uniform1i(PG.u.uRuido, 2);
    var mg = criaTuboGalho();
    vaoG = gl.createVertexArray(); gl.bindVertexArray(vaoG);
    var bvg = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bvg); gl.bufferData(gl.ARRAY_BUFFER, mg.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    biG = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, biG); gl.bufferData(gl.ARRAY_BUFFER, instG.byteLength, gl.DYNAMIC_DRAW);
    for (var l = 0; l < 4; l++) {
      gl.enableVertexAttribArray(3 + l);
      gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT_G * 4, l * 16);
      gl.vertexAttribDivisor(3 + l, 1);
    }
    var beg = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, beg); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mg.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null); nIdxG = mg.idx.length;

    PC = criaPrograma(gl, 'arvores_perto_caule', { vs: VS_CAULE, fs: FS_CAULE });
    var mc = criaTuboCaule();
    vaoC = gl.createVertexArray(); gl.bindVertexArray(vaoC);
    var bvc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bvc); gl.bufferData(gl.ARRAY_BUFFER, mc.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    biC = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, biC); gl.bufferData(gl.ARRAY_BUFFER, instC.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    var bec = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bec); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mc.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null); nIdxC = mc.idx.length;

    PF = criaPrograma(gl, 'arvores_perto_copa', { vs: VS_COPA, fs: FS_COPA });
    gl.useProgram(PF.p);
    var ac = new Float32Array(N_ESP * 3), ab = new Float32Array(N_ESP * 3);
    ESPECIES_COPA.forEach(function (e, idxE) { ac.set(e.cima, idxE * 3); ab.set(e.avesso, idxE * 3); });
    gl.uniform3fv(PF.u['uAlbC[0]'] || PF.u.uAlbC, ac);
    gl.uniform3fv(PF.u['uAlbB[0]'] || PF.u.uAlbB, ab);
    biF = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, biF); gl.bufferData(gl.ARRAY_BUFFER, instF.byteLength, gl.DYNAMIC_DRAW);
    ESPECIES_COPA.forEach(function (esp, idxE) {
      var m = geraTufo(esp, Math.max(4, Math.round(esp.K * K_TUFO)), 20261205 + idxE * 977);
      var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      [[m.pos, 0, 3], [m.nor, 1, 3], [m.uv, 2, 4]].forEach(function (b) {
        var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, b[0], gl.STATIC_DRAW);
        gl.enableVertexAttribArray(b[1]); gl.vertexAttribPointer(b[1], b[2], gl.FLOAT, false, 0, 0);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, biF);
      for (var lf = 0; lf < 3; lf++) {
        gl.enableVertexAttribArray(3 + lf);
        gl.vertexAttribPointer(3 + lf, 4, gl.FLOAT, false, FLT_T * 4, lf * 16);
        gl.vertexAttribDivisor(3 + lf, 1);
      }
      var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      moldesF.push({ vao: vao, nIdx: m.idx.length });
    });
  } catch (e) {
    console.error('arvores_perto_estado:', e);
    PG = PC = PF = null;
  }

  function aguaPonto(ax, az) {
    var ah = relevo.hidro ? relevo.hidro(ax, az) : null;
    if (ah && ah.temHidro && ah.agua > 0.30) return true;
    var as = relevo.dosselSat ? relevo.dosselSat(ax, az) : null;
    return Boolean(as && as.temSat && (as.agua || as.alga));
  }

  function ehDiqueEstreito(wx, wz, emParque, h, sat) {
    if (emParque) return false;
    if ((aguaPonto(wx + 26, wz) && aguaPonto(wx - 26, wz)) ||
        (aguaPonto(wx, wz + 26) && aguaPonto(wx, wz - 26)) ||
        (aguaPonto(wx + 17, wz + 17) && aguaPonto(wx - 17, wz - 17)) ||
        (aguaPonto(wx + 17, wz - 17) && aguaPonto(wx - 17, wz + 17))) return true;
    var ehMataFechada = (h && h.temHidro && h.mata >= 0.45) || (sat && sat.temSat && sat.canopy >= 0.36);
    if (!ehMataFechada) {
      return (aguaPonto(wx + 58, wz) && aguaPonto(wx - 58, wz)) ||
             (aguaPonto(wx, wz + 58) && aguaPonto(wx, wz - 58)) ||
             (aguaPonto(wx + 41, wz + 41) && aguaPonto(wx - 41, wz - 41)) ||
             (aguaPonto(wx + 41, wz - 41) && aguaPonto(wx - 41, wz + 41));
    }
    return false;
  }

  function classeSolo(x, z) {
    var b = relevo.bioma(x, z);
    if (b.agua > 0.22) return { ok: false };
    var oc = ocupacaoFn ? ocupacaoFn(x, z) : -1;
    if (oc === 1) return { ok: false };
    var h = relevo.hidro ? relevo.hidro(x, z) : { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
    if (h.temHidro && (h.agua > 0.14 || h.areia > 0.18)) return { ok: false };
    var sat = relevo.dosselSat ? relevo.dosselSat(x, z) : { temSat: false, canopy: 0, alga: false, agua: false, areiaSat: false, luma: 0.3 };
    var algaReal = sat.alga && !(h.temHidro && h.mata > 0.50);
    if (sat.temSat && (sat.agua || algaReal || sat.areiaSat)) return { ok: false };

    var emParque = oc === 2;
    if (ehDiqueEstreito(x, z, emParque, h, sat)) return { ok: false };

    var mataEff = h.temHidro ? Math.max(h.mata, sat.temSat ? sat.canopy * 0.85 : 0) : (sat.temSat ? sat.canopy : b.mata);
    if (oc === 0 && mataEff < 0.28) return { ok: false };

    var cl = -1;
    if (mataEff >= 0.30 || emParque) cl = 0; // Mata densa / parque arborizado
    else if (h.temHidro && h.vereda >= 0.25) cl = 2; // Vereda
    else if (oc < 0 && (!sat.temSat || sat.luma < 0.50)) cl = 1; // Lavrado aberto
    if (cl < 0) return { ok: false };
    return { ok: true, cl: cl, mataEff: mataEff, h: h, emParque: emParque };
  }

  function chao(x, z) { return relevo.altura(x, z); }
  function aguaFn(x, z) {
    var h = relevo.hidro ? relevo.hidro(x, z) : null;
    if (h && h.temHidro) return Math.max(h.agua, h.vereda * 0.5);
    return relevo.bioma(x, z).agua;
  }

  function monta(cx, cz, pose) {
    arvoresMem.length = 0;
    caulesMem.length = 0;
    nSeg = 0; nCaule = 0; nTufos = 0;
    raioReal = 0;

    var r = Math.ceil(RAIO / CEL), cels = [];
    for (var j = -r; j <= r; j++) for (var i = -r; i <= r; i++) {
      var gx = cx + i, gz = cz + j;
      var mx = (gx + 0.5) * CEL, mz = (gz + 0.5) * CEL;
      var d = Math.hypot(mx - pose.x, mz - pose.z);
      if (d <= RAIO + CEL * 0.7) cels.push({ gx: gx, gz: gz, d: d });
    }
    cels.sort(function (a, b) { return a.d - b.d; });

    for (var ci = 0; ci < cels.length; ci++) {
      var gx = cels[ci].gx, gz = cels[ci].gz;
      var x0 = gx * CEL, z0 = gz * CEL;
      var mx = x0 + CEL * 0.5, mz = z0 + CEL * 0.5;
      var st = classeSolo(mx, mz);
      if (!st.ok) continue;

      if (st.cl === 0) {
        var nArv = st.emParque ? (hash(gx, gz, 1) < 0.45 ? 1 : 0) : (hash(gx, gz, 1) < 0.55 ? 3 : 2);
        for (var k = 0; k < nArv; k++) {
          var wx = x0 + (0.12 + 0.76 * hash(gx, gz, k * 13 + 3)) * CEL;
          var wz = z0 + (0.12 + 0.76 * hash(gx, gz, k * 13 + 5)) * CEL;
          var dArv = Math.hypot(wx - pose.x, wz - pose.z);
          if (dArv > RAIO) continue;
          var sp = classeSolo(wx, wz);
          if (!sp.ok || sp.cl !== 0) continue;

          var latPt = relevo.paraGraus ? relevo.paraGraus(wx, wz)[1] : 2.8;
          var h4 = hash(gx, gz, k * 13 + 7);
          var h5 = hash(gx, gz, k * 13 + 9);
          var h6 = hash(gx, gz, k * 13 + 11);
          var emerg = !sp.emParque && latPt < 2.0 && h6 < 0.04;
          var esp = emerg ? 1 : escolheEspecieMata(h4);
          var f = FORMAS[esp];
          if (!f) continue;

          var hArv = emerg ? (32 + h5 * 10) : (11 + h5 * 13);
          var dap = emerg ? (0.72 + h5 * 0.30) : (0.24 + h4 * 0.44);
          var y0 = chao(wx, wz) - 0.15;
          var sem = ((gx * 73856093) ^ (gz * 19349663) ^ (k * 83492791)) >>> 0;
          var g = geraArvore(f, { h: hArv, dap: dap, tinta: h6, leve: true }, wx, y0, wz, sem);
          if (nSeg + g.seg.length > CAP_SEG) continue;

          for (var s = 0; s < g.seg.length; s++) {
            instG.set(g.seg[s], nSeg * FLT_G);
            nSeg++;
          }
          arvoresMem.push({ x: wx, z: wz, y0: y0, r: dap * 0.5, esp: esp, tufos: g.tufos });
          if (dArv > raioReal) raioReal = dArv;
        }
      } else if (st.cl === 1 && hash(gx, gz, 1) < 0.14) {
        /* Lavrado aberto: caimbe tortuoso isolado (Curatella americana) */
        var wxC = x0 + (0.2 + 0.6 * hash(gx, gz, 3)) * CEL;
        var wzC = z0 + (0.2 + 0.6 * hash(gx, gz, 5)) * CEL;
        var dC = Math.hypot(wxC - pose.x, wzC - pose.z);
        if (dC <= RAIO) {
          var spC = classeSolo(wxC, wzC);
          if (spC.ok && spC.cl === 1 && FORMAS[10]) {
            var h4c = hash(gx, gz, 7), h5c = hash(gx, gz, 9);
            var hCaimbe = 4.5 + h5c * 3.0;
            var dapCaimbe = 0.24 + h4c * 0.18;
            var y0C = chao(wxC, wzC) - 0.15;
            var semC = ((gx * 73856093) ^ (gz * 19349663) ^ 104729) >>> 0;
            var gC = geraArvore(FORMAS[10], { h: hCaimbe, dap: dapCaimbe, tinta: 0.96, leve: true }, wxC, y0C, wzC, semC);
            if (nSeg + gC.seg.length <= CAP_SEG) {
              for (var sc = 0; sc < gC.seg.length; sc++) {
                instG.set(gC.seg[sc], nSeg * FLT_G);
                nSeg++;
              }
              arvoresMem.push({ x: wxC, z: wzC, y0: y0C, r: dapCaimbe * 0.5, esp: 10, tufos: gC.tufos });
              if (dC > raioReal) raioReal = dC;
            }
          }
        }
      }

      if (caulesMem.length < CAP_CAULE) {
        var cs = touceirasDaCelula(gx, gz, st.cl, chao, aguaFn);
        for (var q = 0; q < cs.length && caulesMem.length < CAP_CAULE; q++) {
          var c = cs[q];
          if (Math.hypot(c.x - pose.x, c.z - pose.z) > RAIO) continue;
          var scPt = classeSolo(c.x, c.z);
          if (!scPt.ok) continue;
          caulesMem.push(c);
          instC.set([
            c.x, c.y, c.z, c.h, c.r, c.dir, c.inclina,
            c.tipo === 0 ? 0 : c.buriti ? 2 : c.inaja ? (c.aberto ? 3.5 : 3) : 1
          ], nCaule * FLT_C);
          nCaule++;
        }
      }
    }

    if (nSeg > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, biG);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instG.subarray(0, nSeg * FLT_G));
    }
    if (nCaule > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, biC);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instC.subarray(0, nCaule * FLT_C));
    }

    // Recolhe tufos das árvores + palmeiras/tabocas, ordenando por proximidade à câmera
    var nTmp = 0;
    for (var ai = 0; ai < arvoresMem.length && nTmp < CAP_TUFOS; ai++) {
      var A = arvoresMem[ai];
      for (var ti = 0; ti < A.tufos.length && nTmp < CAP_TUFOS; ti++) {
        var t = A.tufos[ti], o = nTmp * FLT_T;
        var hh = hash(Math.round(A.x * 10) + ti, Math.round(A.z * 10), ai + 17);
        listaF[o] = t[0]; listaF[o + 1] = t[1]; listaF[o + 2] = t[2]; listaF[o + 3] = t[3];
        listaF[o + 4] = hh * 6.2832; listaF[o + 5] = 0.85 + 0.3 * hh; listaF[o + 6] = hh * 2 - 1; listaF[o + 7] = 0;
        listaF[o + 8] = A.y0; listaF[o + 9] = A.x; listaF[o + 10] = A.z;
        listaF[o + 11] = A.esp;
        distF[nTmp] = Math.hypot(A.x - pose.x, A.z - pose.z);
        nTmp++;
      }
    }
    for (var ci2 = 0; ci2 < caulesMem.length && nTmp < CAP_TUFOS; ci2++) {
      var C = caulesMem[ci2];
      var ts = C.tipo === 0 ? [0.55, 0.72, 0.88, 1.0] : [1.0];
      for (var q2 = 0; q2 < ts.length && nTmp < CAP_TUFOS; q2++) {
        var pC = pontoCaule(C, ts[q2]), o2 = nTmp * FLT_T;
        var palm = C.tipo !== 0;
        listaF[o2] = pC[0]; listaF[o2 + 1] = pC[1] + (palm ? 0.2 : 0); listaF[o2 + 2] = pC[2];
        listaF[o2 + 3] = palm ? (C.buriti ? 3.8 : C.inaja ? 4.6 : 2.6 + C.r * 4) : 1.0 + 0.5 * hash(ci2, q2, 9);
        listaF[o2 + 4] = hash(ci2, q2, 3) * 6.2832; listaF[o2 + 5] = 0.85 + 0.3 * hash(ci2, q2, 5);
        listaF[o2 + 6] = hash(ci2, q2, 7) * 2 - 1; listaF[o2 + 7] = C.aberto ? 1 : 0;
        listaF[o2 + 8] = C.y; listaF[o2 + 9] = C.x; listaF[o2 + 10] = C.z;
        listaF[o2 + 11] = !palm ? 4 : C.buriti ? 9 : C.inaja ? 8 : 5;
        distF[nTmp] = Math.hypot(C.x - pose.x, C.z - pose.z);
        nTmp++;
      }
    }

    var ord = [];
    for (var oi = 0; oi < nTmp; oi++) ord.push(oi);
    ord.sort(function (a, b) { return distF[a] - distF[b]; });
    var kMax = Math.min(nTmp, CAP_TUFOS);
    var cont = new Array(N_ESP).fill(0), ini = new Array(N_ESP).fill(0);
    for (var ii = 0; ii < kMax; ii++) cont[listaF[ord[ii] * FLT_T + 11]]++;
    for (var ei = 1; ei < N_ESP; ei++) ini[ei] = ini[ei - 1] + cont[ei - 1];
    var posE = ini.slice();
    for (var jj = 0; jj < kMax; jj++) {
      var idxOrd = ord[jj];
      var espT = listaF[idxOrd * FLT_T + 11];
      instF.set(listaF.subarray(idxOrd * FLT_T, idxOrd * FLT_T + FLT_T), posE[espT]++ * FLT_T);
    }
    faixasF = cont.map(function (cnt, espIdx) { return { ini: ini[espIdx], n: cnt }; });
    nTufos = kMax;
    if (nTufos > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, biF);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instF.subarray(0, nTufos * FLT_T));
    }

    estado.arvores = arvoresMem.length;
    estado.galhos = nSeg;
    estado.tufos = nTufos;
    estado.caules = nCaule;
  }

  return {
    estado: estado,
    defineVisivel: function (v) { visivel = !!v; },
    reancora: function () { celAnt = null; },
    raioAtivo: function () { return (PG && visivel && estado.ativo && raioReal > 6) ? Math.min(RAIO_ATIVO, Math.max(0, raioReal - 2.0)) : 0; },
    empurra: function (x, z, folga) {
      if (!PG || !visivel || !estado.ativo) return [x, z];
      for (var i = 0; i < arvoresMem.length; i++) {
        var A = arvoresMem[i], dx = x - A.x, dz = z - A.z, rr = A.r * 1.45 + folga, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) {
          var d = Math.sqrt(d2);
          x = A.x + dx / d * rr; z = A.z + dz / d * rr;
        }
      }
      for (var k = 0; k < caulesMem.length; k++) {
        var C = caulesMem[k], dx2 = x - C.x, dz2 = z - C.z, rr2 = C.r + folga + (C.tipo === 0 ? 0.12 : 0), d2c = dx2 * dx2 + dz2 * dz2;
        if (d2c < rr2 * rr2 && d2c > 1e-8) {
          var dc = Math.sqrt(d2c);
          x = C.x + dx2 / dc * rr2; z = C.z + dz2 / dc * rr2;
        }
      }
      return [x, z];
    },
    atualiza: function (dt, pose, agl) {
      if (!PG || !visivel || agl > AGL_MAX) {
        celAnt = null;
        raioReal = 0;
        nSeg = 0; nCaule = 0; nTufos = 0;
        estado.arvores = 0; estado.galhos = 0; estado.tufos = 0; estado.caules = 0; estado.ativo = false;
        return;
      }
      var ver = (relevo.hidroVersao ? relevo.hidroVersao() : 0) + (relevo.satVegVersao ? relevo.satVegVersao() : 0) * 1000 + relevo.prontos() * 100000;
      var cx = Math.floor(pose.x / CEL), cz = Math.floor(pose.z / CEL), ch = cx + ',' + cz;
      if (ch !== celAnt || ver !== lastVer) {
        celAnt = ch; lastVer = ver;
        monta(cx, cz, pose);
      }
      estado.ativo = nSeg > 0 || nCaule > 0;
    },
    desenha: function (R, gl2) {
      if (!PG || !visivel || !estado.ativo) return;
      gl2.disable(gl2.CULL_FACE);
      if (nSeg > 0) {
        R.usa(PG);
        gl2.activeTexture(gl2.TEXTURE2);
        gl2.uniform1f(PG.u.uRaio, RAIO);
        gl2.bindVertexArray(vaoG);
        gl2.drawElementsInstanced(gl2.TRIANGLES, nIdxG, gl2.UNSIGNED_SHORT, 0, nSeg);
        R.conta(nIdxG, nSeg);
      }
      if (nCaule > 0 && PC) {
        R.usa(PC);
        gl2.uniform1f(PC.u.uRaio, RAIO);
        gl2.bindVertexArray(vaoC);
        gl2.drawElementsInstanced(gl2.TRIANGLES, nIdxC, gl2.UNSIGNED_SHORT, 0, nCaule);
        R.conta(nIdxC, nCaule);
      }
      if (nTufos > 0 && PF) {
        R.usa(PF);
        gl2.uniform1f(PF.u.uRaio, RAIO);
        for (var s = 0; s < moldesF.length; s++) {
          var fx = faixasF[s];
          if (!fx || !fx.n) continue;
          gl2.bindVertexArray(moldesF[s].vao);
          gl2.bindBuffer(gl2.ARRAY_BUFFER, biF);
          for (var lf = 0; lf < 3; lf++) {
            gl2.vertexAttribPointer(3 + lf, 4, gl2.FLOAT, false, FLT_T * 4, fx.ini * FLT_T * 4 + lf * 16);
          }
          gl2.drawElementsInstanced(gl2.TRIANGLES, moldesF[s].nIdx, gl2.UNSIGNED_SHORT, 0, fx.n);
          R.conta(moldesF[s].nIdx, fx.n);
        }
      }
      gl2.bindVertexArray(null);
      gl2.activeTexture(gl2.TEXTURE0);
    }
  };
}
