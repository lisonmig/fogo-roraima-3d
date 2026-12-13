/* gl/progs_flora.js — sombreadores das plantas instanciadas.
   Instância = 2 vec4: iA = (x, y, z, escala) em coordenada de mundo; iB = (cos rot, sen rot, tinta 0..1, estado).
   estado = 0 (fora da cicatriz) ou 1 + hora de chegada do fogo no pé da planta (calculada na CPU ao gerar a parcela):
   queimou/brilho saem de uma conta no vértice, sem ler textura de máscara nem de tempo.
   Fragmento: sem hash, sem ruído. Recorte (discard) SÓ em folhagem de perto/médio; o longe (manchas) é opaco, sem recorte. */

import { FOG_GLSL, IGN_FS } from './progs_perto.js';
import { PALETA_GLSL } from './paleta.js';
import { HASH_POS_GLSL } from './hash_glsl.js';

var FLORA_COMUM = `
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
const vec3 CARVAO=vec3(.035,.03,.027);
vec3 giraEscala(vec3 p){p*=iA.w;return vec3(iB.x*p.x+iB.y*p.z,p.y,-iB.y*p.x+iB.x*p.z);}
/* iB.z = tinta (0..1) + 2 se a planta está em mata + 4 x nível de luz de borda (0..3) */
float zr(){return iB.z-4.*floor(iB.z*.25);}
float tn(){float z=zr();return z-2.*step(1.5,z);}
float lzB(){return floor(iB.z*.25)/3.;}
vec3 tinta(){float u=tn();return vec3(.86+.28*u,.9+.2*u,1.08-.24*u);}
/* mata dentro do anel perto: a árvore do médio encolhe de 48 m (cheia) até 38 m (some); o anel perto faz o inverso */
float escPerto(vec3 c){float m=step(1.5,zr())*uPertoLig;return mix(1.,smoothstep(38.,48.,length(c.xz-uCam.xz)),m);}
void estadoFogo(out float q,out float br){float cic=step(.5,iB.w),ta=iB.w-1.;
 q=cic*step(ta,uFase);br=q*(1.-smoothstep(0.,uBanda,uFase-ta))*step(uFase,1.5);}
const vec4 ESCONDE=vec4(2.,2.,2.,1.);
float luzN(vec3 p){return mix(.5,1.,sombraN(p));} /* sombra de nuvem: a planta inteira escurece (sem separar sol e céu) */`;

/* árvore / palmeira: cor por vértice + cartões de folhagem (uv 0..1 recortados pela silhueta) */
export var MALHA_VS = FLORA_COMUM + `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aC;layout(location=2)in vec2 aU;
out mediump vec3 vC;out mediump vec2 vUv;out mediump float vQ;
void main(){
 vec3 w=iA.xyz-uOrg.xyz+giraEscala(aP)*escPerto(iA.xyz-uOrg.xyz);float q,br;estadoFogo(q,br);
 vec3 col=mix(aC*tinta()*uBrilho*uExposicao*1.4*luzN(w),CARVAO,q)+vec3(1.2,.35,.05)*br*.4;
 vC=mix(col,uFogCor.rgb,nevoaD(length(uCam.xyz-w)));vUv=aU;vQ=q;
 gl_Position=iA.w>0.?uVP*vec4(w,1.):ESCONDE;}`;
export var MALHA_FS = `
in mediump vec3 vC;in mediump vec2 vUv;in mediump float vQ;
uniform sampler2D uSil;
void main(){
 vec2 dx=dFdx(vUv),dy=dFdy(vUv);
 if(vUv.x>=0.){float a=textureGrad(uSil,vUv,dx,dy).a*(1.-vQ);if(a<.5)discard;}
 o=vec4(vC,1.);}`;

/* touceira de capim: some com a distância (textura no VÉRTICE) e na cicatriz queimada. Sem leitura no fragmento */
export var CAPIM_VS = FLORA_COMUM + `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aC;layout(location=2)in vec2 aU;
uniform highp sampler2D uRuidoV;
out mediump vec3 vC;
void main(){
 vec3 pCap=giraEscala(aP);
 vec2 vDir=vec2(cos(uVentoAng),sin(uVentoAng));
 float raj=textureLod(uRuidoV,fract(iA.xz*.015-vDir*uTempo*.09),0.).g;
 float phCap=sin(uTempo*2.6+iA.x*.7+iA.z*.5)*.25+.75;
 pCap.xz+=vDir*(raj*phCap*(.18+uVento*.45)*max(pCap.y,0.));
 vec3 w=iA.xyz+pCap-uOrg.xyz;float q,br;estadoFogo(q,br);
 float d=length(uCam.xyz-(iA.xyz-uOrg.xyz));
 float r=textureLod(uRuidoV,fract(floor(iA.xz*.7)*.0371),0.).g;
 float vis=step(r,1.-smoothstep(22.,46.,d))*(1.-q);
 vec3 col=aC*tinta()*uBrilho*uExposicao*1.35*luzN(w);
 vC=mix(col,uFogCor.rgb,nevoaD(length(uCam.xyz-w)));
 gl_Position=(iA.w>0.&&vis>.5)?uVP*vec4(w,1.):ESCONDE;}`;
export var CAPIM_FS = `in mediump vec3 vC;void main(){o=vec4(vC,1.);}`;

/* cartão cruzado do médio (árvore inteira): silhueta + tronco na MESMA textura (R=0 tronco, A=forma) */
export var CARTAO_VS = FLORA_COMUM + `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aC;layout(location=2)in vec2 aU;
out mediump vec2 vUv;out mediump vec3 vT;out mediump float vF;out mediump float vQ;
void main(){
 vec3 w=iA.xyz-uOrg.xyz+giraEscala(aP)*escPerto(iA.xyz-uOrg.xyz);float q,br;estadoFogo(q,br);
 vUv=aU;vT=tinta()*luzN(w);vF=nevoaD(length(uCam.xyz-w));vQ=q;
 gl_Position=iA.w>0.?uVP*vec4(w,1.):ESCONDE;}`;
export var CARTAO_FS = `
in mediump vec2 vUv;in mediump vec3 vT;in mediump float vF;in mediump float vQ;
uniform sampler2D uSil;uniform vec3 uCopa;
void main(){
 vec4 s=texture(uSil,vUv);
 if(s.a*(1.-vQ*s.r)<.5)discard;
 vec3 cc=uCopa*mix(.7,1.3,vUv.y)*vT*1.25;
 vec3 col=mix(vec3(.24,.18,.12),cc,s.r)*uBrilho*uExposicao;
 col=mix(col,CARVAO_F,vQ);
 o=vec4(mix(col,uFogCor.rgb,vF),1.);}`.replace('void main', 'const vec3 CARVAO_F=vec3(.035,.03,.027);\nvoid main');

/* mancha de copa do LONGE: octógono opaco que olha para a câmera (só em torno do eixo vertical), centro mais claro.
   Sem textura, sem recorte. Dentro da cicatriz queimada (modo Hoje) some, como o cartão recortado fazia.
   aP = (x -.5..+.5, y 0..1) do leque; aU = (1 se é da borda, índice da borda); aC.x = brilho (1 centro, ~.55 borda). */
export var MANCHA_VS = FLORA_COMUM + `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aC;layout(location=2)in vec2 aU;
uniform vec2 uDim;uniform vec3 uCopa;
out mediump vec3 vC;
void main(){
 vec3 c=iA.xyz-uOrg.xyz;vec3 para=uCam.xyz-c;float q,br;estadoFogo(q,br);
 vec3 dir=normalize(vec3(para.z,0.,-para.x)+vec3(1e-4,0.,0.));
 vec2 l=vec2(aP.x,aP.y-.5);l*=1.+.14*sin(aU.y*2.7+tn()*25.)*aU.x;
 vec3 w=c+(dir*l.x*uDim.x+vec3(0.,l.y+.5,0.)*uDim.y)*iA.w;
 vec3 col=uCopa*tinta()*mix(.55,1.15,aC.x)*(.75+.5*aP.y)*uBrilho*uExposicao*1.25*luzN(c);
 vC=mix(col,uFogCor.rgb,nevoaD(length(para)));
 gl_Position=(iA.w>0.&&q<.5)?uVP*vec4(w,1.):ESCONDE;}`;
export var MANCHA_FS = `in mediump vec3 vC;void main(){o=vec4(vC,1.);}`;

/* árvore do atlas assado (médio e longe, mundo/img/atlas_biomas*): GEOMETRIA FIXA NO MUNDO, nada gira para a câmera e nada balança.
   Por planta: 2 planos verticais cruzados (90 graus, giro sorteado e gravado na instância) + 1 plano horizontal na copa (a vista de cima).
   Mesma luz, névoa e tom do anel perto (FOG_GLSL + ACES). A troca com o perto é complementar por dither (sem crescer nem encolher).
   Instância = iA (x, y, z, escala) + iB (cos, sen, tinta + 2 mata + 4 x luz de borda, estado de fogo).
   uTp = (vértices por plano, n células, capim?, quadrilátero?); uLista = células do tipo, escolhidas pela tinta;
   uQueim = célula depois do fogo (-1: árvore vira silhueta carbonizada; capim some).
   Contorno: 8 triângulos lidos de uContorno por gl_VertexID; quadrilátero (longe e capim): 6 vértices por plano e recorte por alfa. */
/* tronco do médio (Tarefa 1): o texel de chroma baixa (cinza-bege do atlas) usa o próprio albedo, sem a paleta verde, e ganha K_TRONCO
   no vcor. Medido no atlas de mata: tronco chroma 0,02-0,05; copa chroma p10 0,155. Ver teste_cor_lod.mjs (o que K_TRONCO iguala). */
export var K_TRONCO = 14;
export var ATLAS_VS = FLORA_COMUM + FOG_GLSL + PALETA_GLSL + `
/* ILUSTRAÇÃO: corte por árvore (dither) em INTEIROS, igual a hashPos() de ancoras.js (mesma conta bit a bit em CPU e GPU) */
${HASH_POS_GLSL}
uniform vec4 uCel[64];uniform vec4 uDim[64];uniform vec4 uBox[64];uniform vec4 uTp;uniform float uWide;uniform float uScanR;uniform float uDos;uniform float uSomeAlto;uniform float uCopaRF;uniform float uLista[16];uniform float uQueim[16];
uniform highp sampler2D uContorno;uniform highp sampler2D uRuidoV;
out highp vec2 vuv;out mediump vec3 vcor;out mediump vec3 vnev;out mediump float vF;out mediump float vM;out mediump float vK;out mediump float vE;out mediump vec3 vpal;out mediump float vTr;
void main(){
 float q,br;estadoFogo(q,br);float t=tn();
 int k=int(min(floor(t*uTp.y),uTp.y-1.));
 float cf=uLista[k];float vk=0.;
 /* ESTIMADO por literatura (fogo de sub-bosque, mortalidade tardia), não medido: copa de mata NUNCA vira silhueta carbonizada; fica verde e no Hoje seca/rala */
 float hj=step(1.5,uFase);float hs=fract(sin(dot(floor(iA.xz/9.),vec2(39.3,17.7)))*9137.1);float hI=ditherPos(iA.xz);float semC=0.;
 if(q>.5){if(uQueim[k]>=0.)cf=uQueim[k];else if(uTp.z>.5)cf=-1.;else{semC=1.;vk=hj*step(.4,hs)*.95;}}
 vk=max(vk,br*.3*(1.-uTp.z));
 int c=int(max(cf,0.)+.5);
 int pv=int(uTp.x);int vid=gl_VertexID;int pl=vid/pv;int lv=vid-pl*pv;bool cap=pl>=2;
 vec2 p;
 if(cap||uTp.w>.5){p=lv==0||lv==3?vec2(0.,0.):(lv==1?vec2(1.,0.):(lv==2||lv==4?vec2(1.,1.):vec2(0.,1.)));}
 else p=texelFetch(uContorno,ivec2(lv,c),0).xy;
 vec3 base=iA.xyz-uOrg.xyz;float dH=length(base.xz-uCam.xz);
 float wm=mix(1.,smoothstep(38.,48.,dH),step(1.5,zr())*uPertoLig);wm=1.-(1.-wm)*nasceCel(iA.xz); /* complemento do nascimento do perto (Tarefa 2): a árvore nova fica aqui até o perto chegar */
 float ok=(cf>=0.&&p.x>=0.&&iA.w>0.&&1.-wm<=hI)?1.:0.; /* complemento do perto (progs_perto: W>hI), com wm = 1-W nas árvores de mata: um lado ou o outro, nunca os dois */
 if(uSomeAlto>.5&&dH<uCopaRF&&hI<smoothstep(38.,50.,uPertoAgl))ok=0.; /* de cima a árvore do lavrado é copa 3D com sombra (copas_alto.js, mesmo lugar) */
 if(uScanR>0.&&iB.w<.5&&dH<uScanR-12.*fract(sin(dot(iA.xz,vec2(41.3,27.9)))*5813.3))ok=0.; /* aqui a árvore escaneada ocupa o lugar (arvores_scan.js usa a MESMA conta) */
 if(uTp.z>.5){float r=fract(sin(dot(floor(iA.xz*.7),vec2(12.9898,78.233)))*43758.5453);ok*=step(r,1.-smoothstep(16.,32.,dH));}
 vec4 dm=uDim[c];vec4 cel=uCel[c];vec4 bx=uBox[c];float sc=iA.w*(q>.5&&uTp.z>.5?2.2:1.);
 ok*=1.-step(.5,semC)*hj*step(hs,.2);
 vec3 dA=vec3(iB.x,0.,iB.y),dB=vec3(-iB.y,0.,iB.x);vec3 w;
 if(!cap){vec2 pp=uTp.w>.5?mix(bx.xy,bx.zw,p):p;vec2 l=(pp-dm.zw)*dm.xy*vec2(uWide,1.)*sc;w=base+(pl==0?dA:dB)*l.x+vec3(0.,l.y,0.);
  if(uTp.z>.5&&l.y>.08){vec2 vDir=vec2(cos(uVentoAng),sin(uVentoAng));float raj=textureLod(uRuidoV,fract(iA.xz*.015-vDir*uTempo*.09),0.).g;w.xz+=vDir*(raj*(.14+uVento*.35)*l.y);}
  vuv=vec2(cel.x+pp.x*cel.z,cel.y+(1.-pp.y)*cel.w);}
 else{vec2 a=(p-.5)*(bx.z-bx.x)*dm.x*uWide*sc*.9;w=base+dA*a.x+dB*a.y+vec3(0.,(bx.y+(bx.w-bx.y)*.78-dm.w)*dm.y*sc,0.);
  vec2 pp=vec2(mix(bx.x,bx.z,p.x),mix(bx.y+(bx.w-bx.y)*.5,bx.w,p.y));vuv=vec2(cel.x+pp.x*cel.z,cel.y+(1.-pp.y)*cel.w);}
 /* voando: a copa da MATA vira o teto do dossel do relevo (progs_terreno.js, mesma conta fA); sobra ~1 cartão em 10, as emergentes */
 if(uDos>.5)ok*=step(smoothstep(38.,50.,uPertoAgl),hI); /* somem até 47 m: de cima quem desenha o dossel são as copas 3D (copas_alto.js) */
 /* plano visto de quina (de cima os dois planos cruzados viravam um X): afina pelo alfa. Nada gira para a câmera */
 vec3 vv=normalize(w-uCam.xyz);float fc=cap?abs(vv.y):abs(dot(vv,pl==0?dB:dA));vE=1.-smoothstep(.12,.42,fc);
 float hag=max(w.y-base.y,0.);float ab=lzB();
 vec3 pal=corPal(t,hashPos(iA.xz)); /* cor da copa: paleta por espécie (paleta.js), o mesmo sorteio do cartão perto e da copa 3D */
 float esf=cap?.86:.62+.5*p.y; /* o plano de cima mostra a metade de cima da copa (já clara na foto): 1,15 desbotava a mata vista de cima */
 vec3 m=vec3(mix(.27,.55,ab)*esf*mix(luzAlt(hag),1.35,max(ab,.55))*.12*luzN(base));
 /* névoa: até 48 m a de mata do anel perto (soma linear antes do ACES); além, e de cima, a do motor (mistura DEPOIS do tom, em vF) */
 float dw=length(uCam.xyz-w);float tl=smoothstep(48.,220.,dw);float wP=(1.-tl)*(1.-smoothstep(12.,40.,uPertoAgl));
 float fP=.25*(1.-exp(-pow(max(dw*.021*mix(1.16,.72,clamp(hag/10.,0.,1.)),1e-4),1.85)))*(1.-.75*ab)*wP;
 vcor=m*(1.-fP);vnev=corNevoa(hag,normalize(w-uCam.xyz))*fP+vec3(1.3,.38,.06)*br*br*.1;vF=nevoaD(dw)*(1.-wP);vM=wm;vK=vk;vpal=pal;vTr=pow(max(dot(vv,SOL),1e-4),4.)*(1.-uNuvens*.85)*uLuzCam*2.5; /* translucidez: sol atravessa a folha de costas para ele (sem o tronco: ver ATLAS_FS) */
 gl_Position=ok>.5?uVP*vec4(w,1.):ESCONDE;}`;
export var ATLAS_FS = IGN_FS + PALETA_GLSL + `
in highp vec2 vuv;in mediump vec3 vcor;in mediump vec3 vnev;in mediump float vF;in mediump float vM;in mediump float vK;in mediump float vE;in mediump vec3 vpal;in mediump float vTr;uniform sampler2D uAtlasB;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);vec3 r=sqrt(c);if(uLente>.5){float l=dot(r,vec3(.3,.55,.15));if(uLente<1.5){float vg=clamp((r.g-r.r*.92)*4.5,0.,1.);r=mix(vec3(l*.75),vec3(.88,.15,.28)*(.5+.8*l),vg);}else if(uLente<2.5){r=vec3(l*.42+.04);}else{r=mix(vec3(l*.4,.55*l+.05,.4*l),vec3(.92,.38,.16),clamp((r.r-r.g)*3.,0.,1.));}}o=vec4(r,1.);}
void main(){vec4 t=texture(uAtlasB,vuv);
 /* folhagem não "derrete" de longe: no mip alto o alfa médio cai e a copa vira bolinha; compensa pelo nível do mip */
 highp vec2 tsz=vec2(textureSize(uAtlasB,0));highp vec2 ex=dFdx(vuv)*tsz,ey=dFdy(vuv)*tsz;float mip=max(0.,.5*log2(max(dot(ex,ex),dot(ey,ey))));
 float al=t.a*(1.+mip*.28);
 if(al<mix(.45,.6,vK)+vE*.55)discard;
 float ch=(max(max(t.r,t.g),t.b)-min(min(t.r,t.g),t.b))/(max(max(t.r,t.g),t.b)+min(min(t.r,t.g),t.b)+1e-4);float tr=1.-smoothstep(.10,.14,ch); /* tronco: chroma baixa (ver K_TRONCO) */vec3 c=mix(cartaoPal(t.rgb*t.rgb,vpal),t.rgb*t.rgb*vec3(1.04,1.,.76),tr); /* sol do perto no tronco (solC normalizado pelo verde): matiz quente, luminância igual */float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,mix(1.,.95,tr));c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.,.96,.82)*mix(1.,.7,vK),vK*.6); /* copa seca (Hoje, ESTIMADO): cinza-oliva, nunca laranja */
 tom(c*mix(vcor,vcor*${K_TRONCO.toFixed(1)},tr)+vnev+c*vec3(.9,1.2,.3)*vcor*vTr*(1.-tr));o.rgb=mix(o.rgb,uFogCor.rgb,vF);}`;
