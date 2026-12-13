/* gl/progs_perto.js — sombreadores do anel PERTO (mata de floresta-amazonia/mata.js portada para o motor novo).
   Mesma conta de luz, névoa e tom do protótipo aprovado; mudanças só de plumbing:
     - posições de instância ABSOLUTAS (como no buffer); o vértice subtrai uOrg (origem deslocada em passos de 64 m);
     - sol, câmera e origem vêm do bloco `Cena` (UBO); luz por altura usa a altura ACIMA DO CHÃO: iC.x = chão desenhado no pé da instância;
     - fragmento mediump, 1 leitura de textura por pixel, sem hash e sem exp()/pow() caros (ACES racional + sqrt).
   Instância (3 vec4, atributos 4, 5, 6): iA = (x, y, z, escala), iB e iC conforme o programa (ver perto.js e perto_nucleo.js). */

/* luz por altura e névoa de mata (compartilhados com o médio, progs_flora.js: o mesmo tom nos dois lados) */
import { PALETA_GLSL } from './paleta.js';
import { HASH_POS_GLSL } from './hash_glsl.js';
/* NASCE_N = N de perto_nucleo.js (vagas por lado): a textura do nascimento tem NASCE_N x NASCE_N texels */
export var NASCE_N = 13;

export var FOG_GLSL = `
#ifndef SOL
#define SOL uSol.xyz
#endif
uniform highp sampler2D uNasc; /* nascimento por célula do perto (perto.js sobe 13 x 13; 0 = célula ainda não chegou) */
float nasceCel(vec2 p){return texelFetch(uNasc,ivec2(mod(floor(p*.1),${NASCE_N}.)),0).r;} /* célula de 10 m -> vaga (mesma conta de slotDe) */
float luzAlt(float h){return mix(.20,1.48,smoothstep(0.,20.,h));}
/* sob a copa: névoa densa de mata; de cima (câmera > 12..40 m sobre o chão): a névoa do motor (nevoaD, uFogCor) */
float kAlto(){return smoothstep(12.,40.,uPertoAgl);}
vec3 corNevoa(float h,vec3 dir){float a=clamp(h/20.,0.,1.);float s=pow(max(dot(dir,SOL),1e-4),4.);
 vec3 chaoS=vec3(.009,.024,.019),topoS=vec3(.24,.32,.28);
 return mix(mix(chaoS,topoS,pow(max(a,1e-4),1.32))+vec3(.22,.23,.14)*s*(.25+.75*a),uFogCor.rgb,kAlto());}
float nevoaP(float d,float h){float k=mix(1.16,.72,clamp(h/10.,0.,1.));return mix(.76*(1.-exp(-pow(max(d*.021*k,1e-4),1.85))),nevoaD(d),kAlto());}`;

/* fogo: os MESMOS dados do chão e do médio (máscara da cicatriz + hora de chegada). q = já queimou, br = na frente de fogo */
export var FOGO_GLSL = `
uniform sampler2D uMask;uniform sampler2D uTempoT;
void fogo(vec3 pa,out float q,out float br){
 vec2 uv=clamp((pa.xz+uLado*.5)/uLado,0.,1.);
 float cic=smoothstep(.25,.75,textureLod(uMask,uv,0.).b);vec2 th=textureLod(uTempoT,uv,0.).rg;float ta=th.r;
 float banda=clamp(th.g*.001*2.5,.0005,.08); /* frente ativa de ~2,5 m: laranja só ali; depois cinza e carvão */
 q=cic*step(ta,uFase);br=q*(1.-smoothstep(0.,banda,uFase-ta));br=br*br*br*step(uFase,1.5);}`;
/* dither de entrada/saída: 0..1 por pixel (ruído de gradiente intercalado), sem textura */
export var IGN_FS = `
float ign(){highp vec2 q=gl_FragCoord.xy;highp float f=dot(q,vec2(.06711056,.00583715));return fract(52.9829189*fract(f));}`;

var COMUM_VS = `
#define SOL uSol.xyz
layout(location=4)in vec4 iA;layout(location=5)in vec4 iB;layout(location=6)in vec4 iC;
uniform highp sampler2D uLuzV;
uniform highp sampler2D uRuidoV;
const vec4 ESC=vec4(2.,2.,2.,1.);
${FOG_GLSL}
vec2 gira(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
vec2 ventoRajada(vec2 xz){vec2 vDir=vec2(cos(uVentoAng),sin(uVentoAng));float r=textureLod(uRuidoV,fract(xz*.015-vDir*uTempo*.09),0.).g;return vDir*(.25+.75*r)*(.35+uVento);}
vec2 projSol(vec3 wa,float h){return wa.xz+SOL.xz*(max(0.,18.-h)/SOL.y);}
vec2 snapAbs(){return floor((uCam.xz+uOrg.xz)/16.)*16.;}
/* peso 0..1 da instância por distância. NADA muda de tamanho: o fragmento descarta por dither (ign) e a troca com o médio é complementar.
   dmax > 40 (árvore, copas): 1 - smoothstep(38,48) quando uPertoLig = 1 (de 60 a 100 m de altura uPertoLig cai a 0 e o médio assume tudo) */
float pesoD(float d,float dmax){return dmax>40.?uPertoLig*(1.-smoothstep(38.,48.,d)):1.-smoothstep(dmax*.84,dmax,d);}
float solMapa(vec2 sp){return textureLod(uLuzV,sp/64.+.5,0.).r;}
${FOGO_GLSL}`;

/* ACES racional + sqrt (o mesmo tom do protótipo) + adaptação da pupila e lentes científicas */
var TOM_FS = `
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt); /* luar: sem cor, azulado */c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);vec3 r=sqrt(c);if(uLente>.5){float l=dot(r,vec3(.3,.55,.15));if(uLente<1.5){float vg=clamp((r.g-r.r*.92)*4.5,0.,1.);r=mix(vec3(l*.75),vec3(.88,.15,.28)*(.5+.8*l),vg);}else if(uLente<2.5){r=vec3(l*.42+.04);}else{r=mix(vec3(l*.4,.55*l+.05,.4*l),vec3(.92,.38,.16),clamp((r.r-r.g)*3.,0.,1.));}}o=vec4(r,1.);}`;
var FLECK_FS = `
float flecks(vec2 uv){vec4 f=fract(vec4(uv,uv.x-2.*uv.y,2.*uv.x+uv.y))-.5;vec4 g=1.-4.*f*f;
 return smoothstep(.30,.76,g.x*g.y*.62+g.z*g.w*.52);}`;

/* troncos, sapopemas e caules: iA = (x, y, z, altura) iB = (raio, giro, luz, casca + tinta) iC = (chão, sapopema, é árvore, 0); uDmax = distância de sumiço */
export var TRONCO_VS = COMUM_VS + `
layout(location=0)in vec3 aC;layout(location=1)in vec3 aD;layout(location=2)in vec3 aN;layout(location=3)in vec3 aU;
uniform float uDmax;
out highp vec3 vuv;out mediump vec2 vfk;out mediump vec3 vcor;out mediump vec3 vnev;out mediump float vMusgo;out mediump float vSol;out mediump float vW;
void main(){
 vec3 base=iA.xyz-uOrg.xyz;float es=pesoD(length(base.xz-uCam.xz),uDmax)*(uDmax>40.?nasceCel(iA.xz):1.); /* árvore nova: rampa de nascimento (Tarefa 2) */vW=es;float fq,br;fogo(iA.xyz,fq,br);float hj=step(1.5,uFase);float hs=fract(sin(dot(floor(iA.xz/9.),vec2(39.3,17.7)))*9137.1); /* sorteio por grupo de ~9 m (uma copa): igual no perto e no médio */float hI=fract(sin(dot(iA.xz,vec2(21.7,63.1)))*4371.7); /* limiar por INSTÂNCIA da troca perto/médio */
 float ehArv=step(.5,iC.z);float flare=ehArv*.48*exp(-max(0.,aC.y)*iA.w*1.6);
 vec3 p=aC*iA.w+aD*iB.x*(1.+flare);p.xz=gira(p.xz,iB.y);vec3 n=normalize(aN);n.xz=gira(n.xz,iB.y);
 vec3 w=base+p;vec3 wa=w+uOrg.xyz;float hag=wa.y-iC.x;
 vec3 V=uCam.xyz-w;float dist=length(V);vec3 Vn=V/max(dist,.001);
 vec2 sp=projSol(wa,hag)+vec2(sin(uTempo*.18),cos(uTempo*.14))*.6;float solM=mix(solMapa(sp),.42,max(uNuvens*.92,1.-uLuzCam));
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam;float la=.62+.52*ndl+.26*(n.y*.5+.5);float cs=floor(iB.w); /* luz de céu (ambiente) mais forte: o lado contra o sol não fica preto (régua Planet Zoo 2: sombra fria e clara) */
 vec3 tinta=mix(vec3(.50,.50,.47),vec3(.70,.62,.52),fract(iB.w)); /* troncos de mata: cinza e marrom escuros, não bambu */
 float pe=mix(.68,mix(.44,1.,smoothstep(0.,1.1,p.y)),ehArv);float cavAO=aU.z;
 /* fogo de sub-bosque (ESTIMADO por literatura, não medido): árvore grande fica de pé; base preta até ~1-2 m; no Hoje ~20% morrem (tronco todo preto); caules do sub-bosque queimam */
 float morta=hj*step(hs,.2);float charT=ehArv>.5?(morta+(1.-morta)*(1.-smoothstep(1.2,2.4,hag))):1.;
 float ab=iC.w;float altT=mix(mix(.40,1.08,smoothstep(0.,20.,hag)),1.2,ab); /* topo menos claro: com 1,48 o alto do tronco virava poste branco */solM=mix(solM,1.,ab*.8);
 vec3 m=tinta*la*iB.z*altT*pe*cavAO*3.9*(1.-.94*fq*charT);float f=nevoaP(dist,hag)*(1.-.75*ab);vcor=m*(1.-f);vnev=corNevoa(hag,-Vn)*f+vec3(1.3,.38,.06)*br*br*.05*(.4+solM);
 vMusgo=smoothstep(.24,.72,n.y)*mix(.85,smoothstep(5.5,.05,p.y),ehArv)*(.45+.55*cavAO)*(1.-fq);
 vSol=solM;vfk=(sp-snapAbs())*.375;
 vuv=vec3(aU.x*max(1.,floor(iB.x*5.5+.5)),aU.y*iA.w*.42+iB.y,cs);
 gl_Position=(es>hI&&(ehArv>.5||fq<.5))?uVP*vec4(w,1.):ESC;}`;
export var TRONCO_FS = `
precision mediump sampler2DArray;` + TOM_FS + FLECK_FS + IGN_FS + `
in highp vec3 vuv;in mediump vec2 vfk;in mediump vec3 vcor;in mediump vec3 vnev;in mediump float vMusgo;in mediump float vSol;in mediump float vW;
uniform sampler2DArray uCasca;
void main(){vec4 t=texture(uCasca,vuv);vec3 c=t.rgb*t.rgb;
 vec3 musgo=vec3(.026,.062,.016)*(.65+.7*t.g);c=mix(c,musgo,vMusgo*t.a*.78);
 float fk=flecks(vfk);float sol=vSol*mix(.34,1.,fk);
 vec3 solC=mix(vec3(.70,.80,.88),vec3(2.20,2.06,1.50),sol*sol); /* sombra: preenchimento frio azulado do céu */
 tom(c*vcor*solC+vnev);}`;

/* cartão assado (octógono de 6 triângulos) do atlas: iB = (lado, luz, tinta, célula), iC = (chão, distância de sumiço, giro, escondido).
   iC.w = 1 quando a planta está sendo desenhada em 3D (perto.js marca na compactação); células 12..15 = sub-bosque alto (some a menos de 0,8 m) */
export var CARTAO_VS = COMUM_VS + PALETA_GLSL + `
uniform vec2 uForma[128];uniform vec4 uCel[16];uniform vec4 uDim[16];uniform float uSemSub;uniform float uCopa3d; /* 1 = sub-bosque escaneado ligado: plantas baixas desenhadas (células 0..7) saem até 44 m */
out highp vec2 vuv;out mediump vec3 vcor;out mediump vec3 vnev;out mediump float vW;out mediump vec3 vpal;
${HASH_POS_GLSL}
void main(){
 int c=int(iB.w+.5);int vid=iB.x<0.?7-gl_VertexID:gl_VertexID;
 vec2 q=uForma[c*8+vid];vec4 d=uDim[c];
 vec3 base=iA.xyz-uOrg.xyz;float dH=length(base.xz-uCam.xz);
 float hideMin=c>11?.8:0.;
 float hP=ditherPos(iA.xz); /* corte do cartão = o do médio (hash_glsl.js); o hI sin abaixo fica só para a copa 3D */
 float W=pesoD(dH,iC.y)*(iC.y>40.?nasceCel(iA.xz):1.);vW=W; /* árvore nova: rampa de nascimento (Tarefa 2); o médio tem o complemento */float fq,br;fogo(iA.xyz,fq,br);
 float hj=step(1.5,uFase);float hs=fract(sin(dot(floor(iA.xz/9.),vec2(39.3,17.7)))*9137.1); /* sorteio por grupo de ~9 m (uma copa): igual no perto e no médio */float hI=fract(sin(dot(iA.xz,vec2(21.7,63.1)))*4371.7); /* limiar por INSTÂNCIA da troca perto/médio */bool copa=c>7&&c<12;float seco=copa?fq*hj:0.; /* copa de árvore grande NUNCA some no fogo: fica verde (crestada na frente) e seca no Hoje (estimado) */
 vec2 l=(q-vec2(.5,d.z))*d.xy*iA.w;l.x*=iB.x;
 /* orientação FIXA no mundo (sorteada pela posição): nada gira para a câmera */
 float yaw=fract(sin(dot(iA.xz,vec2(12.9898,78.233)))*43758.5453)*6.28318;
 vec3 dir=vec3(cos(yaw),0.,sin(yaw));vec3 nh=vec3(-sin(yaw),0.,cos(yaw));
 bool plano=copa&&fract(hs*7.3+hI)<.5; /* metade das copas deitadas: vistas de cima têm volume */
 vec3 cima=plano?nh:(d.w>.5?normalize(vec3(0.,.55,0.)+nh*iB.z*.85):vec3(0.,1.,0.));
 float ph=mod(iA.x*1.3+iA.z,6.28318);float b=sin(uTempo*1.05+ph)*.5+sin(uTempo*2.2+ph*1.7)*.25;
 vec3 w=base+dir*l.x+cima*l.y;float hh=max(q.y-d.z,0.);
 if(d.w<.5||c==15){vec2 raj=ventoRajada(iA.xz);w+=dir*b*.035*hh*hh+vec3(raj.x,0.,raj.y)*.055*hh*hh;} /* vento e rajada espacial nas pontas de plantas e cipós */
 vec3 wa=w+uOrg.xyz;float hag=wa.y-iC.x;
 vec4 cel=uCel[c];vuv=vec2(cel.x+q.x*cel.z,cel.y+(1.-q.y)*cel.w);
 vec2 sp=projSol(wa,hag)+vec2(sin(uTempo*.18),cos(uTempo*.14))*.6;float solM=mix(solMapa(sp),.42,max(uNuvens*.92,1.-uLuzCam));
 float ab=iC.z;solM=mix(solM,1.,ab*.8);vec3 solC=mix(vec3(.46,.58,.56),vec3(2.12,2.02,1.48),solM*solM);
 vec2 s=(q-.5)*2.;float esf=d.w>.5?.58+.58*s.y+.16*s.x*iB.x:.54+.60*q.y+.12*s.x*iB.x;
 vec3 Vdir=normalize(w-uCam.xyz);float tr=pow(max(dot(Vdir,SOL),1e-4),3.5)*.6*q.y*(1.-uNuvens*.85)*uLuzCam;
 float t=iB.z;vec3 matiz=vec3(1.);vpal=corPal(t,hashPal(iA.xz)); /* cor da copa: paleta (paleta.js); o cartão normaliza o atlas por ela */
 matiz=mix(matiz,vec3(.95,.42,.16)*(.8+.4*fract(hI*7.3)),clamp(seco*step(.4,hs)+(copa?br*.3:0.),0.,1.));
 if(!copa&&c<8){ab*=.35;} /* plantas baixas no aberto: sem amarelo estourado */
 vec3 m=matiz*(1.-.2*seco)*solC*iB.y*(esf+tr*vec3(.9,1.2,.3))*mix(luzAlt(hag),1.35,ab)*1.38;
 if(copa){float baixo=smoothstep(0.,.45,Vdir.y);m=mix(m,m*vec3(.45,.60,.28)+vec3(.04,.08,.02)*tr*6.,baixo*.9);} /* copa vista de baixo: contraluz escuro, verde translúcido onde o sol passa */
 float f=nevoaP(length(uCam.xyz-w),hag)*(1.-.75*ab);vcor=m*(1.-f);vnev=corNevoa(hag,Vdir)*f+vec3(1.3,.38,.06)*br*br*.1;
 gl_Position=(W>hP&&dH>=hideMin&&iC.w<.5&&(fq<.5||copa)&&!(seco>.5&&hs<.2)&&!(uSemSub>.5&&c<8&&dH<44.&&hI<.45)&&!(copa&&dH<uCopa3d-5.+5.*hI)&&!(copa&&fract(hI*5.17)<smoothstep(38.,47.,uPertoAgl))) /* copa 3D (copa3d.js) toma o lugar; de cima, as copas do alto (copas_alto.js) */?uVP*vec4(w,1.):ESC;}`;
export var CARTAO_FS = TOM_FS + IGN_FS + PALETA_GLSL + `
in highp vec2 vuv;in mediump vec3 vcor;in mediump vec3 vnev;in mediump float vW;in mediump vec3 vpal;uniform sampler2D uAtlas;
void main(){vec4 t=texture(uAtlas,vuv);if(t.a<.45)discard;
 vec3 c=tintaPal(t.rgb*t.rgb,vpal);float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,1.);
 tom(c*vcor+vnev);}`;

/* folhas 3D (plantas a menos de 3,2 m): iB = (giro, luz, tinta, 0), iC = (chão, ...) */
export var FOLHA_VS = COMUM_VS + PALETA_GLSL + `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec3 aU;
out highp vec2 vuv;out mediump vec2 vfk;out mediump vec3 vcor;out mediump vec3 vad;out mediump vec3 vnev;out mediump float vSol;out mediump vec3 vpal;
void main(){
 vec3 base=iA.xyz-uOrg.xyz;float fq,br;fogo(iA.xyz,fq,br);
 vec3 p=aP*iA.w;p.xz=gira(p.xz,iB.x);vec3 n=normalize(aN);n.xz=gira(n.xz,iB.x);vec3 w=base+p;vec3 wa=w+uOrg.xyz;float hag=wa.y-iC.x;
 float ph=mod(wa.x*2.+wa.z*3.,6.28318);float b=sin(uTempo*1.3+ph)*.5+sin(uTempo*2.7+ph*2.1)*.25;
 vec2 raj=ventoRajada(wa.xz);
 w.xyz+=(vec3(b,b*.4,b*.7)*.018+vec3(raj.x,0.,raj.y)*.024)*smoothstep(.22,2.2,p.y);
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);if(dot(n,V)<0.)n=-n;
 vec2 sp=projSol(wa,hag)+vec2(sin(uTempo*.18),cos(uTempo*.14))*.6;float solM=mix(solMapa(sp),.42,max(uNuvens*.92,1.-uLuzCam));
 float ndl=max((dot(n,SOL)+.4)/1.4,0.)*(1.-uNuvens*.85)*uLuzCam;float topo=n.y*.5+.5;
 float tr=max(-n.y,0.)*.48+pow(max(dot(-V,SOL),1e-4),3.2)*.82*(1.-uNuvens*.85);float ao=aU.z;
 vec3 amb=vec3(.56,.78,.72)*(.32+.64*topo*topo);
 vec3 dirL=vec3(1.02,.98,.72)*ndl+vec3(.9,1.2,.3)*tr*.9;
 float k=iB.y*luzAlt(hag)*ao;
 vcor=(amb+dirL)*k*2.95;vpal=corPal(iB.z,hashPal(iA.xz));
 vec3 R=reflect(-V,n);float ndv=clamp(dot(n,V),0.,1.);float fr=.03+.52*pow(max(1.-ndv,1e-4),4.4);
 vec3 H=normalize(SOL+V);float espSol=pow(max(dot(n,H),1e-4),48.)*.55;
 float espCeu=pow(max(smoothstep(.58,.98,R.y),1e-4),2.8)*(.06+fr*.62);
 float f=nevoaP(dist,hag);vcor*=1.-f;
 vad=(vec3(.78,.88,.94)*espCeu+vec3(1.06,1.02,.82)*espSol)*k*(1.-f)*.72;
 vnev=corNevoa(hag,-V)*f+vec3(1.3,.38,.06)*br*br*.1;vSol=solM;vfk=(sp-snapAbs())*.375;
 vuv=aU.xy;gl_Position=fq<.5?uVP*vec4(w,1.):ESC;}`;
export var FOLHA_FS = TOM_FS + FLECK_FS + PALETA_GLSL + `
in highp vec2 vuv;in mediump vec2 vfk;in mediump vec3 vcor;in mediump vec3 vad;in mediump vec3 vnev;in mediump float vSol;in mediump vec3 vpal;uniform sampler2D uAtlas;
void main(){vec3 t=texture(uAtlas,vuv).rgb;vec3 c=tintaPal(t*t,vpal);
 float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,1.);
 float fk=flecks(vfk);float sol=vSol*mix(.42,1.,fk);
 vec3 solC=mix(vec3(.46,.58,.56),vec3(2.12,2.02,1.48),sol*sol);
 float cera=smoothstep(.05,.18,l);
 tom(c*vcor*solC+vad*cera*mix(.70,1.32,sol)+vnev);}`;

/* chão de folhiço sobre o terreno: malha de 2 m, absoluta; alfa some na borda da janela (mistura com o terreno) */
export var CHAO_VS = `
layout(location=0)in vec4 aP;uniform highp sampler2D uLuzV;
out highp vec2 vuv;out highp vec2 vl;out mediump vec4 vn;out mediump float vA;out mediump float vQ;out mediump vec3 vE;
#define SOL uSol.xyz
${FOGO_GLSL}
float kAlto(){return smoothstep(12.,40.,uPertoAgl);}
vec3 corNevoa(float h,vec3 dir){float s=pow(max(dot(dir,SOL),1e-4),4.);return mix(vec3(.009,.024,.019)+vec3(.22,.23,.14)*s*.25,uFogCor.rgb,kAlto());}
void main(){
 vec3 w=aP.xyz-uOrg.xyz;vec3 V=uCam.xyz-w;float d=length(V);vec3 Vdir=-V/max(d,.001);vuv=aP.xz*.46;
 vl=(aP.xz+vec2(sin(uTempo*.18),cos(uTempo*.14))*.6)/64.+.5;
 float f=mix(.76*(1.-exp(-pow(max(d*.0244,1e-4),1.85))),nevoaD(d),kAlto());
 vn=vec4(corNevoa(0.,Vdir)*f,1.-f);
 vA=(1.-smoothstep(38.,48.,length(w.xz-uCam.xz)))*(1.-smoothstep(25.,90.,uPertoAgl))*aP.w;
 float fq,br;fogo(aP.xyz,fq,br);vQ=fq;vE=vec3(1.2,.2,.02)*br;
 gl_Position=uVP*vec4(w,1.);}`;
export var CHAO_FS = TOM_FS + `
in highp vec2 vuv;in highp vec2 vl;in mediump vec4 vn;in mediump float vA;in mediump float vQ;in mediump vec3 vE;uniform sampler2D uChaoT;uniform sampler2D uLuz;
void main(){vec3 t=texture(uChaoT,vuv).rgb;float l=mix(texture(uLuz,vl).r,.42,max(uNuvens*.92,1.-uLuzCam)); /* céu fechado: some a mancha de sol, fica luz difusa */
 vec3 c=t*t;c=mix(vec3(dot(c,vec3(.33))),c,.80);
 vec3 luzQ=mix(vec3(.14,.19,.18),vec3(2.25,2.08,1.42),l*l);
 float lu=dot(c,vec3(.33)),hj=step(1.5,uFase);
 /* folhiço CARBONIZADO: a mesma forma das folhas, sem cor; a borda clara da folha vira cinza branca. Sem fract() da cor (fazia faixas em redemoinho) */
 float tl=dot(t,vec3(.33));
 vec3 qc=mix(vec3(.028,.026,.024),vec3(.30,.29,.275),smoothstep(.22,.62,tl))*mix(.85,1.12,t.g);
 qc=mix(qc,c*vec3(1.05,.78,.52)*.75,hj*.3*smoothstep(.55,.7,t.r-t.b+.35)); /* Hoje: folhas secas novas caídas por cima */
 c=mix(c,qc,vQ*.96);
 float pt=smoothstep(.55,.8,fract(t.r*9.1+t.b*6.3+t.g*3.7)); /* brasas: pontos brilhantes sobre o folhiço */
 tom(c*luzQ*vn.w+vn.rgb+vE*(vE.r*.04+.01+2.2*pt*vE.r));o.a=vA;}`;
