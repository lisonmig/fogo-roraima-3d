/* gl/progs_copas.js — sombreadores das COPAS DO ALTO (copas_alto.js).
   Instância: iA = (x, y do centro, z, raio horizontal), iB = (h.x, raio vertical, h.y, tipo).
   Tipos (sorteio por copa, ILUSTRAÇÃO): 0 couve-flor (a maioria), 1 emergente em guarda-chuva (larga, achatada, saia),
   2 estreita (cônica), 3 embaúba (rala, prateada, com buracos).
   SOMBRA: mapa de profundidade visto do sol (só as copas), refeito quando a lista muda ou o sol anda; as copas e o fundo
   do vão (progs_terreno.js) leem o mesmo mapa -> uma copa faz sombra na vizinha e no buraco entre elas. */
import { FOG_GLSL, FOGO_GLSL } from './progs_perto.js';
import { PALETA_GLSL } from './paleta.js';

/* ILUSTRAÇÃO: giro por copa da textura de tufos (e da forma). Sem ele, todas as copas repetiam o mesmo padrão celular */
var ROTA = `
highp vec2 rodaT(highp vec2 s,float a){float c=cos(a),n=sin(a);return vec2(c*s.x-n*s.y,n*s.x+c*s.y);}
`;

/* ILUSTRAÇÃO: tamanho da copa (fração de célula de 10 m) pelo 2º sorteio. Mesma conta em copas_alto.js (fatorTamanho)
   e no mosaico de progs_terreno.js: muitas pequenas, algumas médias, raras emergentes */
export var TAMANHO_COPA_GLSL = `
float fatorTamanho(vec2 h2){return h2.y>.94?1.25+.15*(h2.y-.94)/.06:.6+.55*pow(h2.x,1.3);}
`;

/* forma da copa (igual no desenho e na sombra): 7 lobos sorteados + jeito do tipo + relevo dos cachos (textura de tufos) */
var FORMA = `${ROTA}
layout(location=0)in vec3 aD;layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
uniform highp sampler2D uTufosV;uniform float uRaio;uniform highp mat4 uLuzM;uniform highp vec3 uLuzO;
float sem;
float lobos(vec3 d){
 float a=0.,tp=iB.w;
 for(int k=0;k<7;k++){float fk=float(k);
  float az=sem*6.2832+fk*2.39996+.6*sin(sem*37.+fk*1.7),el=k==0?1.45:(tp>.5&&tp<1.5||tp>3.5?.05+.35*fract(sem*13.7+fk*.618):.1+.8*fract(sem*13.7+fk*.618));
  vec3 L=vec3(cos(el)*cos(az),sin(el),cos(el)*sin(az));
  float c=max(dot(d,L),0.);c*=c;c*=c;c*=c;a+=(.55+.7*fract(sem*7.3+fk*.37))*c;}
 return .74+.28*min(a,1.3);}
vec3 forma(vec3 d){
 float tp=iB.w;vec3 p=vec3(d.x*iA.w,d.y*iB.y,d.z*iA.w)*lobos(d);
 /* ILUSTRAÇÃO: cada copa gira e se alonga um pouco (raras bem alongadas: duas copas juntas). Quebra a grade de domos iguais */
 float al=1.+.22*fract(sem*4.1+iB.x)+(fract(sem*9.7+iB.z)>.93?.35:0.);
 p.xz=rodaT(vec2(p.x*al,p.z),sem*6.2832+iB.z*1.3);
 if(tp>.5&&tp<1.5)p.xz*=1.+.2*smoothstep(-.1,.12,d.y)*(1.-smoothstep(.12,.45,d.y)); /* guarda-chuva: saia larga logo abaixo do topo chato */
 else if(tp>1.5&&tp<2.5)p.xz*=1.-.42*max(d.y,0.); /* estreita: afina para cima */
 else if(tp>3.5)p.xz+=vec2(cos(sem*6.2832),sin(sem*6.2832))*iA.w*.3*max(d.y,0.); /* lavrado: copa torta, puxada para um lado (caimbé) */
 if(d.y<0.)p.xz*=1.+d.y*.4;
 return p;}
/* coordenada da textura de tufos sobre o domo: projeção estereográfica (sem costura) */
highp vec2 estereo(vec3 pl){highp float rl=max(length(pl),.01);return pl.xz*(2./(1.+max(pl.y/rl,-.5)));}
bool escondida(vec3 cr,float liga){ /* liga: entrada por altura (38 -> 50 m), copa a copa */return length(cr.xz)>uRaio-40.*fract(sem*3.71)||fract(sem*5.17)>=liga;}
/* relevo: sub-copas (galhos de ~4,5 m) e cachos (~2 m) empurram a superfície; a silhueta deixa de ser um travesseiro liso */
vec3 relevoCachos(vec3 p0,vec3 d){highp vec2 s=rodaT(estereo(p0),sem*6.2832);float tg=textureLod(uTufosV,s*.022+sem*vec2(.61,.29),0.).b,tb=textureLod(uTufosV,s*.05+sem*vec2(.37,.71),0.).b;
 return p0+d*((tg-.55)*1.6+(tb-.55)*1.3 /* ILUSTRAÇÃO: cachos quebram o contorno redondo da copa */)*min(1.,iA.w/6.);}
`;

/* tom igual ao do relevo e das plantas (linear -> ACES -> raiz) */
var TOM = `vec3 tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);return sqrt(c);}`;

/* ILUSTRAÇÃO: CAMPO DO DOSSEL no mundo (mesmo no mosaico de progs_terreno.js). Ruído de valor com derivada analítica,
   3 escalas: copa ~12 m, cacho ~4 m, tufo ~1,2 m. Cada copa NÃO é iluminada sozinha: a luz vem deste campo contínuo,
   então vizinhas dividem a luz e a borda entre elas é um vale do campo, não um contorno de domo. Escalas finas somem com a distância (fw = pixel) */
export var CANOPY_GLSL = `
highp float hCop(highp vec2 p){highp vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec3 ruidoD(highp vec2 p){highp vec2 i=floor(p),f=fract(p);highp vec2 u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
 float a=hCop(i),b=hCop(i+vec2(1.,0.)),c=hCop(i+vec2(0.,1.)),d=hCop(i+vec2(1.,1.));
 float k1=b-a,k2=c-a,k3=a-b-c+d;
 return vec3(a+k1*u.x+k2*u.y+k3*u.x*u.y,du.x*(k1+k3*u.y),du.y*(k2+k3*u.x));}
vec3 dosselD(highp vec2 xz,float fw){float w2=1.-smoothstep(.2,.9,fw),w3=1.-smoothstep(.15,.6,fw);
 vec3 a=ruidoD(xz/12.),b=ruidoD(xz/4.+vec2(17.3,5.1)),c=ruidoD(xz/1.2+vec2(3.7,41.9));
 return vec3(3.2*(a.x-.5)+1.1*w2*(b.x-.5)+.3*w3*(c.x-.5),
  3.2*a.y/12.+1.1*w2*b.y/4.+.3*w3*c.y/1.2, 3.2*a.z/12.+1.1*w2*b.z/4.+.3*w3*c.z/1.2);}
`;

export var COPAS_VS = `
#define SOL uSol.xyz
uniform highp sampler2D uRuidoV;uniform highp sampler2D uCor;
${FOG_GLSL}
${FOGO_GLSL}
${CANOPY_GLSL}
${PALETA_GLSL}
${FORMA}
out mediump vec3 vN;out highp vec3 vL;out mediump vec3 vAlb;out mediump vec4 vI;out highp float vS;out highp vec3 vSh;out highp vec3 vW;out highp vec2 vXZ;out mediump float vK;
float fv; /* ILUSTRAÇÃO: alongamento vertical da copa perto da câmera (domo, não lente achatada) */
vec3 formaV(vec3 d){vec3 p=forma(d);p.y*=fv;return p;}
void main(){
 sem=fract(iB.x*7.13+iB.z*3.7);
 vec3 base=iA.xyz-uOrg.xyz,cr=base-uCam.xyz;
 if(escondida(cr,smoothstep(38.,50.,uPertoAgl))||length(cr)<max(iA.w,iB.y)*1.3){gl_Position=vec4(2.,2.,2.,1.);return;}
 float pn=1.-smoothstep(60.,130.,length(cr)); /* perto da câmera: copa mais alta e silhueta mais grumosa */
 fv=mix(1.,max(1.,.65*iA.w/max(iB.y,.01)),pn);
 vec3 d=normalize(aD),t1=normalize(cross(d,abs(d.y)>.99?vec3(1.,0.,0.):vec3(0.,1.,0.))),t2=cross(d,t1);
 vec3 p0=formaV(d),p1=formaV(normalize(d+t1*.07)),p2=formaV(normalize(d+t2*.07));
 vec3 n=normalize(cross(p1-p0,p2-p0));if(dot(n,d)<0.)n=-n;
 /* ILUSTRAÇÃO: silhueta grumosa: ruído de 4,7 m (perto: 1,5 a 2,8 m) + oitava de 2,1 m (perto), fixos no mundo */
 float cl=(ruidoD((iA.xz+p0.xz)/4.7).x-.5)*mix(1.5,2.8,pn)+(ruidoD((iA.xz+p0.xz)/2.1+vec2(7.3,2.9)).x-.5)*pn;
 vec3 pr=relevoCachos(p0,d)+d*cl*min(1.,iA.w/6.),w=base+pr;
 /* cor: manchas de mata em escala de mapa (como antes), variação por copa de no máximo ±6% */
 vec2 wm=iA.xz;
 float c1=textureLod(uRuidoV,wm*.055,0.).r,c2=textureLod(uRuidoV,wm*.017+.37,0.).g,c3=textureLod(uRuidoV,wm*.031+.71,0.).b;
 /* cor da copa: paleta da espécie da âncora (iB.w = tipo de ancoras.especie; 4 = caimbé do lavrado, usa a estreita) */
 uint hpC=hashPal(iA.xz);int espC=iB.w>3.5?2:int(min(iB.w+.5,3.));
 vec3 verde=corEsp(espC,hpC)*mix(.92,1.08,c2);
 float lb=dot(textureLod(uCor,clamp((wm+uLado*.5)/uLado,0.,1.),0.).rgb,vec3(.3,.55,.15));verde*=clamp(lb/.22,.7,1.3);
 verde*=mix(.94,1.06,iB.z);
 float v=fract(iB.z*11.3+iB.x*3.1);
 float fq,br;fogo(iA.xyz,fq,br);
 vec3 seca=mix(vec3(.30,.26,.14),vec3(.27,.23,.13),c1);float morta=smoothstep(.52,.6,c3*.6+c2*.4);
 if(iB.w>3.5){seca=mix(vec3(.34,.22,.11),vec3(.29,.25,.14),v);morta=.25+.6*fract(v*5.3);}
 verde=mix(verde,mix(verde*vec3(1.08,.97,.66),seca,morta),fq*step(1.5,uFase)); /* Hoje: copas mortas em manchas (ESTIMADO) */
 vec3 a2=verde*verde*.8;vAlb=mix(a2,vec3(dot(a2,vec3(.3,.55,.15)))*vec3(.8,1.05,1.),.22);
 vN=n;vL=p0;vS=sem;vW=w;vXZ=w.xz+uOrg.xz;vK=clamp(iA.w/6.,.6,2.5);
 vI=vec4(clamp((p0.y/max(iB.y*fv,.01)+.45)/1.45,0.,1.),nevoaD(length(cr+pr)),sombraN(w)*(1.-uNuvens*uNuvens*.55),iB.w);
 vSh=(uLuzM*vec4(iA.xyz+pr+n*.8-uLuzO,1.)).xyz*.5+.5; /* desvio pela normal: sem acne de sombra */
 gl_Position=uVP*vec4(w,1.);}`;

export var COPAS_FS = `
in mediump vec3 vN;in highp vec3 vL;in mediump vec3 vAlb;in mediump vec4 vI;in highp float vS;in highp vec3 vSh;in highp vec3 vW;in highp vec2 vXZ;in mediump float vK;
uniform highp sampler2DShadow uSombraC;uniform sampler2D uTufos;
${ROTA}
${CANOPY_GLSL}
${TOM}
float sombraC(){
 if(vSh.x<.002||vSh.y<.002||vSh.x>.998||vSh.y>.998||vSh.z>.999)return 1.;
 float z=vSh.z-.0003,e=TEXEL*.7;
 return .25*(texture(uSombraC,vec3(vSh.xy+vec2(-e,-e),z))+texture(uSombraC,vec3(vSh.xy+vec2(e,-e),z))+texture(uSombraC,vec3(vSh.xy+vec2(-e,e),z))+texture(uSombraC,vec3(vSh.xy+vec2(e,e),z)));}
void main(){
 vec3 L=normalize(vec3(uSol.x,max(uSol.y,.12),uSol.z));
 float dist=length(uCam.xyz-vW),perto=mix(.55,1.,1.-smoothstep(120.,420.,dist)); /* 2026-12-10: antes sumia de 40 a 120 m e a copa virava domo liso (folha de alface); de drone o cacho ainda se vê */ /* ILUSTRAÇÃO: folhagem de perto (tufos) some com a distância */
 /* luz CONTÍNUA: normal do campo do dossel (75%) + normal do domo (25%); a mesma para todas as copas */
 float fw=length(fwidth(vXZ));
 vec3 hd=dosselD(vXZ,fw);
 vec3 nb=normalize(mix(normalize(vec3(-hd.y,1.,-hd.z)),normalize(vN),.25));
 /* TUFOS da copa (textura de unidade 14): perto volta com força total, na normal, na cor e na fenda */
 highp vec3 pl=vL;highp float rl=max(length(pl),.01);
 highp vec2 st=rodaT(pl.xz*(2./(1.+max(pl.y/rl,-.5))),vS*6.2832)*vK;
 vec4 t1=texture(uTufos,st*.05+vS*vec2(.37,.71)),t2=texture(uTufos,st*.15+vS*vec2(.13,.57)+.5),t3=texture(uTufos,st*.42+vS*vec2(.83,.19));
 vec3 Tx=normalize(vec3(1.,0.,0.)-nb*nb.x),Tz=normalize(vec3(0.,0.,1.)-nb*nb.z);
 vec2 gt=((t1.rg-.5)*3.2+(t2.rg-.5)*1.6+(t3.rg-.5)*.6)*perto; /* cacho grande manda; o miúdo parecia papel amassado */
 nb=normalize(nb+Tx*gt.x+Tz*gt.y);
 float ndl=clamp((dot(nb,L)+.4)/1.4,0.,1.),sh=sombraC();
 float alt=t1.b*.62+t2.b*.38;
 float ao=mix(.42,1.,smoothstep(-1.1,1.1,hd.x)); /* vale do campo = mais fundo (oclusão) */
 ao*=mix(1.,.4+.6*smoothstep(.1,.6,alt),perto); /* fenda escura entre tufos */
 ao*=mix(1.,.35+.65*smoothstep(.2,.6,t3.b),perto*.5);
 ao*=mix(1.,.30+.70*smoothstep(.12,.7,t1.b),perto); /* volume: cachos grandes com vão escuro entre eles (copa de drone) */
 float pm=ruidoD(vXZ/110.).x,pm2=ruidoD(vXZ/60.+7.3).x;
 float folha=smoothstep(.15,.65,t3.b),fol=mix(1.,mix(.4,1.15,folha),perto);
 vec3 alb=vAlb*mix(.88,1.12,pm)*mix(.96,1.04,pm2)*fol*mix(vec3(.80,1.,.78),vec3(1.14,1.06,.86),fract(vS*7.13)); /* cada copa um verde: de cima a mata não é um tapete só */
 float dirT=ndl*mix(.25,1.,ao)*sh;
 vec3 amb=vec3(.40,.44,.36)*(.35+.65*(nb.y*.5+.5))*mix(.6,1.,ao);
 vec3 c=alb*(amb*.62+vec3(1.1,1.,.8)*dirT*vI.z*2.25)*uBrilho;
 o=vec4(mix(tom(c),uFogCor.rgb,vI.y),1.);
#ifdef VER_SOMBRA
 o=vec4(vec3(sombraC()),1.);if(vSh.x<.002||vSh.y<.002||vSh.x>.998||vSh.y>.998)o=vec4(1.,0.,0.,1.);
#endif
}`;

/* passada de sombra: só profundidade, vista do sol (uLuzM = projeção ortográfica relativa a uLuzO) */
export var SOMBRA_VS = `
${FORMA}
uniform highp vec3 uCamA;uniform float uLiga; /* câmera ABSOLUTA e entrada por altura: a passada roda antes do quadro (o bloco Cena ainda é do quadro anterior) */
void main(){
 sem=fract(iB.x*7.13+iB.z*3.7);
 vec3 cr=iA.xyz-uCamA;
 if(escondida(cr,uLiga)){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 d=normalize(aD),pr=relevoCachos(forma(d),d);
 gl_Position=uLuzM*vec4(iA.xyz+pr-uLuzO,1.);}`;
export var SOMBRA_FS = `void main(){o=vec4(1.);}`;

/* TRONCO das árvores do lavrado (mesma instância da copa): prisma de 5 lados, torto em 2 sentidos sorteados, afina para cima.
   Sem balanço (árvore inteira não balança). Do alto é o risco escuro que prende a copa no chão: sem ele a copa parecia pedra solta.
   Pé: o chão sai da mesma conta de copas_alto.js (yc = chão + 2,4 s + 0,2 Rv; Rh = 2,1 s (0,8 + 0,4 h.y)) */
export var TRONCO_VS = `
${FOG_GLSL}
${FOGO_GLSL}
${FORMA}
out mediump vec3 vN;out mediump vec4 vI;out highp vec3 vSh;out mediump vec3 vAlb;
void main(){
 sem=fract(iB.x*7.13+iB.z*3.7);
 vec3 cr=iA.xyz-uOrg.xyz-uCam.xyz;
 if(escondida(cr,smoothstep(38.,50.,uPertoAgl))||length(cr)<4.){gl_Position=vec4(2.,2.,2.,1.);return;}
 float s=iA.w/(2.1*(.8+.4*iB.z)),y0=iA.y-2.4*s-iB.y*.2-.3,y1=iA.y-iB.y*.1,t=aD.y;
 vec2 dobra=vec2(sin(t*2.3+sem*6.28),cos(t*1.9+sem*11.))*s*.5*t;
 float r=.2*s*mix(1.,.5,t)*(1.+.5*(1.-smoothstep(0.,.08,t)));
 vec3 n=normalize(vec3(aD.x,.15,aD.z)),c=vec3(iA.x+dobra.x,mix(y0,y1,t),iA.z+dobra.y)+vec3(aD.x,0.,aD.z)*r;
 float v=fract(iB.z*11.3+iB.x*3.1),fq,br;fogo(iA.xyz,fq,br);
 vec3 casca=vec3(.27,.24,.20)*mix(.85,1.1,v);
 casca=mix(casca,vec3(.07,.065,.06),fq*step(1.5,uFase)*(1.-smoothstep(.45,.8,t+.3*v))); /* Hoje: pé do tronco preto de fuligem (ESTIMADO) */
 vAlb=casca*casca*.8;vN=n;
 vec3 w=c-uOrg.xyz;
 vI=vec4(mix(.55,1.,t),nevoaD(length(w-uCam.xyz)),sombraN(w)*(1.-uNuvens*uNuvens*.55),0.);
 vSh=(uLuzM*vec4(c+n*.3-uLuzO,1.)).xyz*.5+.5;
 gl_Position=uVP*vec4(w,1.);}`;
export var TRONCO_FS = `
in mediump vec3 vN;in mediump vec4 vI;in highp vec3 vSh;in mediump vec3 vAlb;
uniform highp sampler2DShadow uSombraC;
${TOM}
void main(){
 vec3 n=normalize(vN),L=normalize(vec3(uSol.x,max(uSol.y,.12),uSol.z));
 float sh=1.;if(vSh.x>.002&&vSh.y>.002&&vSh.x<.998&&vSh.y<.998&&vSh.z<.999)sh=texture(uSombraC,vec3(vSh.xy,vSh.z-.0003));
 vec3 amb=vec3(.36,.50,.62)*(.55+.25*n.y)*vI.x;
 vec3 c=vAlb*(amb*.62+vec3(1.1,1.,.8)*clamp(dot(n,L),0.,1.)*sh*vI.z*2.25)*uBrilho;
 o=vec4(mix(tom(c),uFogCor.rgb,vI.y),1.);}`;
