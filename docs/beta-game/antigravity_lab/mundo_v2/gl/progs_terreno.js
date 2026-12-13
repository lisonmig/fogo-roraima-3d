/* gl/progs_terreno.js — sombreadores do terreno (GLSL ES 3.00).
   Estático (Antes/Hoje): fragmento lê cor + máscara (+ ruído fino só perto) = 2 a 3 leituras.
   QUEIMANDO: + tempo do fogo (1 leitura filtrada em hardware) e o ruído fino sempre.
   O ruído grosso (período ~31 m) é lido no VÉRTICE (VTF). Nenhum hash em coordenada de mundo.
   Lavrado/vereda: o chão é CAPIM (mesma paleta do tapete de capim_campo.js), com vãos de solo entre touceiras só de perto.
   Cor final pelo MESMO tom das plantas (linear -> ACES -> raiz): o chão e as plantas não parecem recortados um do outro. */
import { CAPIM_COR_GLSL } from './capim_campo.js';
import { TAMANHO_COPA_GLSL, CANOPY_GLSL } from './progs_copas.js';
import { PALETA_GLSL } from './paleta.js';

export var TERRENO_VS = `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec2 aU;
uniform highp sampler2D uRuidoV;uniform highp sampler2D uDosselT;uniform float uCopaR;uniform highp mat4 uLuzM;uniform highp vec3 uLuzO;
out highp vec2 vUvM;out highp vec2 vLoc;out mediump vec4 vA;out mediump vec3 vB;out mediump float vCopa;out mediump vec3 vV;out mediump float vFundo;out highp vec3 vShC;out mediump float vDc;
void main(){
 vUvM=clamp((aP.xz+uLado*.5)/uLado,0.,1.);
 /* TETO DO DOSSEL: voando (acima de ~60 m, quando o anel perto já saiu) o relevo da MATA sobe até a altura medida das copas
    e vira a superfície do dossel; descendo, volta ao chão. As árvores do atlas furam essa superfície: copas emergentes */
 float dos=textureLod(uDosselT,vUvM,0.).r*63.75,fA=uCopaR>0.?smoothstep(38.,50.,uPertoAgl):smoothstep(45.,90.,uPertoAgl);
 /* COPAS DO ALTO (copas_alto.js) ligadas: dentro do raio delas o teto sobe só até ~metade do dossel (vão fundo entre copas 3D) */
 float dHc=length(aP.xz-uOrg.xz-uCam.xz);vFundo=uCopaR>0.?1.-smoothstep(uCopaR-40.,uCopaR,dHc):0.;
 vec3 pT=aP+vec3(0.,dos*fA*mix(.92,.5,vFundo),0.);
 vShC=(uLuzM*vec4(pT-uLuzO,1.)).xyz*.5+.5; /* sombra das copas 3D no fundo do vão */vCopa=smoothstep(0.,.45,fA)*smoothstep(3.,9.,dos); /* cor de copa já cheia na metade da subida: sem chão marrom-esverdeado no meio */
 vec3 w=pT-uOrg.xyz;vec3 V=uCam.xyz-w;float d=length(V);vDc=d;
 float perto=1.-smoothstep(40.,320.,d),perto2=1.-smoothstep(25.,220.,d);
 float ndl=dot(aN,uSol.xyz);
 float luz=mix(.5,1.,clamp(ndl*1.15+.12,0.,1.)*(1.-uNuvens*uNuvens*.55)*sombraN(w))*uBrilho*(1.-uNuvens*uNuvens*.18); /* céu fechado: sem sol direto, luz difusa */
 vec2 rl=textureLod(uRuidoV,aU*.032,0.).gb;
 vLoc=aU;
 vA=vec4(luz,nevoaD(d),perto,perto2);vB=vec3(V.y/max(d,1e-3),rl);vV=V/max(d,1e-3);
 gl_Position=uVP*vec4(w,1.);}`;

export var TERRENO_FS = PALETA_GLSL + `
in highp vec2 vUvM;in highp vec2 vLoc;in mediump vec4 vA;in mediump vec3 vB;in mediump float vCopa;in mediump vec3 vV;in mediump float vFundo;in highp vec3 vShC;in mediump float vDc;uniform highp sampler2DShadow uSombraC;
uniform sampler2D uCor;uniform sampler2D uMask;uniform sampler2D uRuido;uniform sampler2D uSolo;uniform sampler2D uSerap;uniform sampler2D uCinza;
#ifdef QUEIMANDO
uniform sampler2D uTempoT;
#endif
uniform float uQT;uniform mediump vec4 uNivel; /* régua da ANA (nivel_ana.js): x..y R da máscara com lâmina, z leito à mostra, w umidade das baixadas */
uniform highp sampler2D uDosselT; /* texturas.js: G..A = âncora de copa de cima por célula de 10 m (mesma árvore do perto e do cartão) */
uniform highp usampler2D uCamadas; /* camadas.js: R imóvel CAR, G bits de cor, B ano do desmate - 1985, A bits de passivo (1000x1000) */
${CAPIM_COR_GLSL}
${TAMANHO_COPA_GLSL}
${CANOPY_GLSL}
/* sorteio 2D sem seno (seno de argumento grande perde precisão no celular) */
vec2 hashC(highp vec2 p){highp vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
/* CAMADAS (camadas.js): só com filtro ligado (uFiltroCam != 0). Sem filtro, o chão é o mesmo de antes.
   Cada camada: preenchimento leve (0,25 a 0,30) onde ela está, e uma linha sólida (0,8) na divisa dela.
   A divisa é a borda da texela da máscara (4 m): dxm/dzm = distância, em metros, até a borda da texela mais próxima.
   A espessura da linha é fixa na tela: max(0,8 m; 0,006 x distância da câmera), com antialias pela fwidth.
   Cores: APP #2EC4B6, embargo #FF7A00, PRODES #B05CFF, DETER #FFD400, passivo vermelho pulsando, divisa do CAR #FFE08A. */
float linhaDivisa(float dxm,float dzm,bool ex,bool ez,float hw,float ax,float az){
 float l=0.;
 if(ex)l=max(l,1.-smoothstep(hw-ax,hw+ax,dxm));
 if(ez)l=max(l,1.-smoothstep(hw-az,hw+az,dzm));
 return l;}
vec3 camadaCor(vec3 o,float dxm,float dzm,float hw,float ax,float az,bool sS,bool sX,bool sZ,vec3 cor,float preenc){
 float l=linhaDivisa(dxm,dzm,sS!=sX,sS!=sZ,hw,ax,az);
 o=mix(o,cor,sS?preenc:0.);
 return mix(o,cor,l*.8);}
vec3 tintaCamadas(vec3 s,highp vec2 uv,highp vec2 wl,float pe,highp int fb,float dc){
 highp int tipoM=((fb&2048)!=0?1:0)|((fb&4096)!=0?2:0);if(tipoM==0)tipoM=3; /* passivo: só APP (1), só RL (2) ou os dois (3) */
 highp vec2 px=uv*1000.;
 highp ivec2 t0=clamp(ivec2(floor(px)),ivec2(0),ivec2(999));
 highp vec2 f=fract(px);
 highp ivec2 tx=clamp(t0+ivec2(f.x<.5?-1:1,0),ivec2(0),ivec2(999));
 highp ivec2 tz=clamp(t0+ivec2(0,f.y<.5?-1:1),ivec2(0),ivec2(999));
 uvec4 cs=texelFetch(uCamadas,t0,0),cx=texelFetch(uCamadas,tx,0),cz=texelFetch(uCamadas,tz,0);
 highp float dxm=min(f.x,1.-f.x)*4.,dzm=min(f.y,1.-f.y)*4.;
 highp float hw=.5*max(.8,.006*dc),ax=fwidth(dxm)+1e-3,az=fwidth(dzm)+1e-3;
 highp int gS=int(cs.g),gX=int(cx.g),gZ=int(cz.g),aS=int(cs.a),aX=int(cx.a),aZ=int(cz.a),rS=int(cs.r),rX=int(cx.r),rZ=int(cz.r);
 vec3 o=s;
 float fade=1.-smoothstep(.6,1.6,pe); /* de longe a listra some, não vira ruído */
 float pulso=1.+.25*sin(uTempo*2.513);
 if((fb&2)!=0)o=camadaCor(o,dxm,dzm,hw,ax,az,(gS&1)!=0,(gX&1)!=0,(gZ&1)!=0,vec3(.18,.77,.71),.28);
 if((fb&8)!=0)o=camadaCor(o,dxm,dzm,hw,ax,az,(gS&4)!=0,(gX&4)!=0,(gZ&4)!=0,vec3(1.,.478,0.),.28);
 if((fb&16)!=0)o=camadaCor(o,dxm,dzm,hw,ax,az,(aS&16)!=0,(aX&16)!=0,(aZ&16)!=0,vec3(.69,.36,1.),.28);
 if((fb&32)!=0)o=camadaCor(o,dxm,dzm,hw,ax,az,(aS&32)!=0,(aX&32)!=0,(aZ&32)!=0,vec3(1.,.83,0.),.28);
 if((fb&256)!=0)o=camadaCor(o,dxm,dzm,hw,ax,az,(aS&tipoM)!=0,(aX&tipoM)!=0,(aZ&tipoM)!=0,vec3(.85,.12,.08),.26*pulso);
 if((fb&1)!=0)o=mix(o,vec3(1.,.878,.541),linhaDivisa(dxm,dzm,rS!=rX,rS!=rZ,hw,ax,az)*.9);
 if((fb&4)!=0&&(gS&2)!=0){float d=abs(fract((wl.x+wl.y)*.125)-.5);o=mix(o,vec3(.22,.46,.16),(1.-smoothstep(.10,.16,d))*.40*fade);}
 if((fb&64)!=0&&(gS&8)!=0)o=mix(o,vec3(.30,.45,.85),.18);
 if((fb&128)!=0&&(gS&16)!=0)o=mix(o,vec3(.62,.50,.22),.16);
 if((fb&512)!=0){vec2 gx=abs(fract(wl/100.+.5)-.5)*100.;float l=1.-smoothstep(pe*.5+.2,pe*.5+.5,min(gx.x,gx.y));o=mix(o,vec3(.95,.93,.80),l*.10);}
 /* MALHA DE 1 HA (camadas.js malhaHectares): célula com passivo acende até o raio uRaioHa (centro <= raio, como a conta na CPU).
    APP em vermelho-laranja, RL em âmbar; contorno de 1 ha com espessura fixa na tela (mínimo de meio pixel). Sem passivo: nada. */
 if((fb&1024)!=0){
  highp vec2 cq=wl/100.,fq=fract(cq),cc=floor(cq)*100.+50.;
  highp vec2 ed=min(fq,1.-fq)*100.; /* distância, em metros, até a borda da célula de 1 ha */
  highp float hwH=max(.15,.5*pe);highp vec2 axH=fwidth(ed)+1e-3; /* linha de ~1 px na tela (não a divisa larga): derivadas fora do if por pixel */
  highp float rH=uRaioHa,rF=max(uRaioFlash,1.); /* cópias highp locais: a conta do raio e do clarão não cai em mediump */
  highp float dcel=length(cc),acesa=step(dcel,rH),fr=rH-dcel,fl=acesa*(1.-smoothstep(0.,rF,fr));
  highp int hb=int(cs.b);
  if((hb&192)!=0){
   bool apA=(hb&128)!=0;
   vec3 corH=apA?vec3(1.,.353,.212):vec3(1.,.69,.125);
   o=mix(o,corH,clamp(acesa*(apA?.24:.14)*(1.+.6*fl),0.,1.));
   float lin=max(1.-smoothstep(hwH-axH.x,hwH+axH.x,ed.x),1.-smoothstep(hwH-axH.y,hwH+axH.y,ed.y));
   float al=lin*(acesa>.5?.6:.2)*(1.+.5*fl);
   o=mix(o,mix(corH,vec3(1.,.95,.8),.6*fl),clamp(al,0.,1.));
  }
 }
 return o;}
vec3 tomT(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);return sqrt(c);}
/* DESTAQUE (passivos.js), depois da luz: o contorno e o preenchimento aparecem também à noite (a luz não os apaga).
   uDestaque = carIdx*4 + bits do tipo (1 APP, 2 RL); 0 = nenhum. Sem draw extra: a mesma conta por texel de tintaCamadas. */
vec3 destaqueCor(vec3 c,highp vec2 uv,float dc){
 highp vec2 px=uv*1000.,f=fract(px);
 highp ivec2 t0=clamp(ivec2(floor(px)),ivec2(0),ivec2(999));
 highp ivec2 tx=clamp(t0+ivec2(f.x<.5?-1:1,0),ivec2(0),ivec2(999));
 highp ivec2 tz=clamp(t0+ivec2(0,f.y<.5?-1:1),ivec2(0),ivec2(999));
 uvec4 cs=texelFetch(uCamadas,t0,0),cx=texelFetch(uCamadas,tx,0),cz=texelFetch(uCamadas,tz,0);
 highp float dxm=min(f.x,1.-f.x)*4.,dzm=min(f.y,1.-f.y)*4.;
 highp float hwD=.5*max(1.4,.008*dc),axD=fwidth(dxm)+1e-3,azD=fwidth(dzm)+1e-3;
 highp int dv=int(uDestaque+.5),dC=dv/4,dT=dv-dC*4;
 highp int aS=int(cs.a),aX=int(cx.a),aZ=int(cz.a);
 bool dS=(int(cs.r)==dC)&&((aS&dT)!=0),dX=(int(cx.r)==dC)&&((aX&dT)!=0),dZ=(int(cz.r)==dC)&&((aZ&dT)!=0);
 if(!(dS||dX||dZ))return c;
 float pD=1.+.35*sin(uTempo*2.513);
 vec3 o=c;
 if(dS)o=mix(o,vec3(1.,.8,.1),.30*pD);
 float bord=linhaDivisa(dxm,dzm,dS!=dX,dS!=dZ,hwD,axD,azD);
 return mix(o,vec3(1.,.97,.75),clamp(bord*pD,0.,1.));
}
void main(){
 float luz=vA.x,fog=vA.y,perto=vA.z,perto2=vA.w,vy=vB.x;vec2 rl=vB.yz;
 vec3 base=texture(uCor,vUvM).rgb;vec4 mk=texture(uMask,vUvM);vec3 base0=base;
 float lumB=dot(base,vec3(.3,.55,.15));float verde=clamp((base.g-max(base.r,base.b))*5.,0.,1.);
 base=mix(base,lumB*PAL_MEDIA/dot(PAL_MEDIA,vec3(.3,.55,.15)),verde*.62); /* faixa de satélite verde: a cor é a da paleta (antes puxava amarelo) */
 /* quebra de ladrilho (FastNoiseLite domain warping + 2 escalas rotacionadas) e mistura solo <-> serapilheira <-> cinza */
 /* vLoc = metros LOCAIS do bloco de 250 m (fp16 seguro, teste_precisao.js): toda escala sobre vLoc fecha número inteiro de
    repetições em 250 m, senão a textura emenda na borda do bloco. Variação mais lenta que o bloco: coordenada de mapa (vUvM, highp) */
 highp vec2 cw=(vUvM-.5)*uLado*.0045;
 vec3 dw=textureLod(uRuido,cw,3.).rgb; /* deformação LENTA (período ~220 m, mip alto): a rápida torcia a textura em redemoinho */
 highp vec2 cs=vLoc*.084+(dw.rg-.5)*.9; /* 21 repetições por bloco */
 highp vec2 cs2=vec2(cs.x-cs.y,cs.x+cs.y)+vec2(.37,.71); /* giro de 45 graus com matriz INTEIRA: sem emenda */
 highp vec2 gsx=dFdx(cs),gsy=dFdy(cs),g2x=vec2(gsx.x-gsx.y,gsx.x+gsx.y),g2y=vec2(gsy.x-gsy.y,gsy.x+gsy.y);
 vec3 sl=textureGrad(uSolo,cs,gsx,gsy).rgb;
 if(perto2>.01){
  vec3 slB=textureGrad(uSolo,cs2,g2x,g2y).rgb;
  sl=mix(sl,slB,smoothstep(.25,.75,dw.b));
 }
 float mataW=smoothstep(.01,.12,base.g-base.r*.92)*(1.-smoothstep(.22,.38,lumB));
 if(perto2>.01&&mataW>.01){
  vec3 sr=textureGrad(uSerap,cs2,g2x,g2y).rgb;
  sl=mix(sl,sr,mataW*perto2*.85);
 }
 float ls=dot(sl,vec3(.3,.55,.15));
 base*=mix(vec3(1.),sl/max(ls,.05),.36)*clamp(ls/.58,.58,1.38);
 highp vec2 c1=vLoc*.4;highp vec2 gx=dFdx(c1),gy=dFdy(c1);
 vec3 rf=vec3(.5);
#ifdef QUEIMANDO
 rf=textureGrad(uRuido,c1,gx,gy).rgb;
#else
 if(perto>.002)rf=textureGrad(uRuido,c1,gx,gy).rgb;
#endif
 float cic=smoothstep(.25,.75,mk.b),queimado=cic*uQT,brilho=0.;
#ifdef QUEIMANDO
 vec2 th=texture(uTempoT,vUvM).rg;
 float banda=clamp(th.g*.001*uLargFrente,.002,.08);
 float ta=th.r+(rf.g-.5)*banda*.9;
 queimado=cic*step(ta,uFase);
 brilho=queimado*(1.-smoothstep(0.,banda,uFase-ta))*step(uFase,1.5);
#endif
/* THEIRS: palha do lavrado aberto (mantido do merge) */
 if(perto2>.01){
  float lavAberto=(1.-smoothstep(.05,.35,mataW))*(1.-smoothstep(.15,.34,max(mk.r,mk.g)))*(1.-queimado);
  vec3 lavPalha=mix(vec3(.66,.56,.44),vec3(.54,.44,.24),smoothstep(.32,.68,dw.g));
  base=mix(base,lavPalha,lavAberto*perto2*.24);
 }
 float lum=dot(base,vec3(.3,.55,.15));
 float detalhe=mix(1.,mix(.84,1.16,mix(.5,rl.x,perto))*mix(.9,1.1,rf.r),perto);
 float fios=mix(.74,1.24,rf.g)*mix(.82,1.18,rf.b);
 /* sem fogo primeiro (capim no lavrado/vereda), o queimado por CIMA: na margem nada da cor crua do satélite vaza (era um halo creme) */
 vec3 solo=base*detalhe*mix(1.,fios,perto2);
 /* lavrado e vereda: capim. De longe a média das touceiras; de perto (perto2) vãos de solo e sombra entre elas */
 /* sombra das copas 3D (copas_alto.js; vFundo > 0 só dentro do raio delas): no vão da mata e no capim do lavrado */
 float shT=1.;if(vFundo>.01&&vShC.x>.002&&vShC.y>.002&&vShC.x<.998&&vShC.y<.998)shT=texture(uSombraC,vec3(vShC.xy,vShC.z-.0004));
 float lav=1.-mataW;
 /* VISTO DO ALTO (60-300 m): touceiras de ~1 m e manchas de areia de ~25 m em coordenada de MAPA (highp); some quando o pixel passa de ~1 m */
 highp vec2 wl=(vUvM-.5)*uLado;float pe=length(fwidth(wl)),visT=1.-smoothstep(.35,1.3,pe);
 float tc=texture(uRuido,wl*.06).r; /* fora de if: derivada uniforme */
 if(lav>.01){
  /* baixada úmida (hidro.js, HAND): o capim da vereda fica verde mesmo na seca */
  float um=clamp((mk.r-.07)/.19,0.,1.)*(1.-smoothstep(.26,.34,mk.r));
  float sec=secura(base0)*(1.-um*.85*mix(.55,1.,uNivel.w)); /* seca da régua: a vereda amarela um pouco, mas segue mais verde que o resto */
  vec3 cap=capimCor3(base0,sec,mix(.5,rl.x,.8),mix(.5,rl.y,.7),dw.b*.6+rl.y*.4,.55)*.72;
  float touc=smoothstep(.38,.62,rf.g*.7+rl.y*.3);
  vec3 vao=mix(sl*.62,cap*.55,.35);
  vec3 g=mix(cap,mix(vao,cap*mix(.92,1.1,rf.r),touc),perto2*.75);
  /* de cima: grão de touceiras e moitas (~8 m) que o mip apaga sozinho ao longe; sem ele o lavrado parecia areia lisa */
  float mt=texture(uRuido,vLoc*.128+dw.rg*.3).r; /* 32 repetições por bloco */
  g*=mix(.8,1.12,smoothstep(.2,.8,mt));
  g*=mix(1.,mix(.7,1.18,smoothstep(.3,.7,tc)),visT*.9); /* touceira clara, vão escuro entre elas */
  float ar=textureLod(uRuido,wl*.012+.21,1.).b,aB=smoothstep(.6,.72,ar+(tc-.5)*.25)*(1.-um)*clamp(sec*1.5,0.,1.);
  g=mix(g,mix(sl*.8,g,.35)*vec3(1.08,.98,.86),aB*.5); /* areia exposta (solo claro) em manchas */
  /* moita baixa e cupinzeiro de barro: ponto de ~1-2 m numa grade de 6 m (30% das células), com sombra para o lado oposto ao sol. ILUSTRAÇÃO */
  if(visT>.01){
   highp vec2 ce=floor(wl/6.);vec2 h=hashC(ce+vec2(31.7,57.1));highp vec2 cc=(ce+.2+.6*h)*6.;
   float hz=fract(h.y*13.7+h.x*.3),rr=(.35+.75*fract(h.x*7.1+h.y*3.3))*mix(.7,1.2,tc),aa=pe*.7+.04;
   float tem=step(hz,.07+.2*smoothstep(.35,.75,textureLod(uRuido,wl*.004+.6,2.).g)); /* agrupadas: 7% a 27% das células conforme a mancha (~80 m) */
   highp vec2 dc=wl-cc;dc*=1.+.35*(tc-.5)*2.;float dd=length(dc*vec2(1.,.75+.5*h.x)),ds=length(dc+uSol.xz/max(uSol.y,.3)*rr*1.1); /* borda torta e oval */
   float pt=(1.-smoothstep(rr-aa,rr+aa,dd))*tem,ps=(1.-smoothstep(rr-aa,rr+aa,ds))*tem*(1.-pt);
   bool cup=fract(h.x*5.3+h.y*1.9)<.15;
   vec3 cd=cup?g*vec3(.9,.72,.58):g*vec3(.5,.6,.36)*mix(.8,1.1,tc);
   cd*=mix(.75,1.2,clamp(dot(dc/max(dd,.01),normalize(uSol.xz+1e-4))*.5+.5,0.,1.)); /* lado do sol claro */
   g=mix(g,cd,pt*visT);g*=1.-ps*.5*visT;
  }
  g*=mix(.42,1.,shT); /* sombra da árvore no capim: de cima é ela que mostra a árvore */
  solo=mix(solo,g*mix(.9,1.1,rl.x),lav*.9);
 }
 /* chão queimado: carvão com manchas de cinza em escala de metros (ruído do vértice), sem veios do ruído fino (viravam redemoinho) */
 /* de longe: manchas de 30-200 m (mais combustível = mais preto; pouco = cinza-pardo), não um polígono chapado */
 vec3 carvao=mix(vec3(.075,.07,.064),vec3(.30,.28,.255)*mix(.72,1.,perto),smoothstep(.3,.8,mix(dw.b*.55+rl.y*.45,rl.y,perto)))*mix(.8,1.25,lum*2.)*mix(.92,1.06,mix(.5,rf.r,perto2));
 carvao*=mix(1.,mix(.55,1.45,smoothstep(.3,.7,tc)),visT*.9*lav); /* touceira queimada: pé preto, cinza clara entre elas */
 /* fogo de capim deixa ilhas que não queimaram (5-20 m, abaixo do que o satélite separa): palha crestada no meio do preto. ILUSTRAÇÃO */
 float ilha=smoothstep(.6,.66,textureLod(uRuido,wl*.009+.43,1.).r*.75+tc*.25)*lav;
 carvao=mix(carvao,solo*vec3(.8,.74,.64),ilha*.85);
 carvao=mix(carvao,vec3(.25,.19,.12)*mix(.8,1.2,rl.x),cic*(1.-cic)*2.4); /* franja chamuscada (parda) onde o fogo morreu */
 if(perto2>.01&&queimado>.01){
  vec3 cz=textureGrad(uCinza,cs2*3.,g2x*3.,g2y*3.).rgb; /* ~2,8 m por repetição: agulhas de carvão de 10-20 cm */
  carvao=mix(carvao,cz*mix(.95,1.25,rl.y)*1.15,perto2*.9);
 }
 solo=mix(solo,carvao*detalhe,queimado*cic); /* cic duas vezes (queimado já tem cic): margem mais suave */
 /* dossel visto de cima: mosaico de copas (cada copa um verde; poucas amarelas/avermelhadas), vãos escuros, lado do sol claro */
 if(vCopa>.01){
  highp vec2 wm=(vUvM-.5)*uLado;
  float c1=texture(uRuido,wm*.055).r,c1s=texture(uRuido,wm*.055+uSol.xz*.012).r,c2=texture(uRuido,wm*.017+.37).g,c3=texture(uRuido,wm*.031+.71).b;
  /* COPAS (Worley em células de ~11 m): cada célula uma copa redonda de 6 a 10 m, domo iluminado do lado do sol,
     vão escuro entre copas; tom por copa. Antes era ruído contínuo (tapete liso, sem copa nenhuma) */
  /* AS MESMAS ÁRVORES de copas_alto.js e do perto: a âncora de cada célula de 10 m vem do teto do dossel (texturas.js, G..A),
     sem sorteio por pixel. Worley de 3x3 células; a copa maior domina (copas se sobrepõem, sem linha de divisa) */
  highp vec2 ic=floor((wm+uLado*.5)/10.);vec2 h1=hashC(ic+vec2(.5));float qm=9.,r1=1.;vec2 o1=vec2(0.);
  ivec2 nT=textureSize(uDosselT,0);
  if(vFundo<.995)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   ivec2 cc=ivec2(ic)+ivec2(x,y);
   if(cc.x<0||cc.y<0||cc.x>=nT.x||cc.y>=nT.y)continue;
   vec4 an=texelFetch(uDosselT,cc,0);
   if(an.a<=0.)continue; /* sem copa de cima nesta célula */
   float r=an.a*8.;
   vec2 o=(vec2(cc)+.5)*10.-uLado*.5+vec2(an.g*7.-3.5,an.b*7.-3.5)-wm; /* centro da âncora em relação ao pixel (m) */
   float qq=length(o)/r;
   if(qq<qm){qm=qq;o1=o;r1=r;}
  }
  /* cor da mata: mistura LISA da paleta (cor média -> escura, pelo ruído de ~60 m) e manchas raras de floração. Sem sorteio por célula: isso virava xadrez de 10 m */
  float lb=dot(base0,vec3(.3,.55,.15));
  vec3 verde=mix(PAL_ESP[0],PAL_MEDIA,c2);
  verde=mix(verde,PAL_FLOR,smoothstep(.86,.95,c3)*.5);
  verde*=clamp(lb/.22,.7,1.3);
  float nq=texture(uRuido,wm*.085).g,nf=texture(uRuido,wm*.29+.5).r,q=qm+(nq-.5)*.5+(nf-.5)*.4; /* borda que avança e recua (~12 m) e recortada em tufos (~3 m) */
  float dentro=1.-smoothstep(.74,1.04,q); /* fora de toda copa: vão de sombra funda */
  /* ILUSTRAÇÃO: mesmo campo do dossel das copas 3D (progs_copas.js): luz contínua e vale = mais fundo */
  vec3 hm=dosselD(wm,pe); /* pe = pixel em metros, já calculado fora do if (derivada dentro de if não é válida) */
  float qd=clamp(qm,0.,1.);vec3 nC=normalize(vec3(-o1.x/r1*.9,sqrt(1.-qd*qd)+.3,-o1.y/r1*.9));
  float lam=clamp(dot(normalize(mix(normalize(vec3(-hm.y,1.,-hm.z)),nC,.25)),normalize(vec3(uSol.x,max(uSol.y,.25),uSol.z))),0.,1.);
  float tufo=texture(uRuido,wm*.33).r*.6+texture(uRuido,wm*.12+.3).b*.4; /* tufos de folhas (~3 m e ~8 m): a copa é couve-flor, não disco liso */
  float tl=smoothstep(.25,.75,tufo);
  float copa=mix(.32,1.06,lam)*mix(.42,1.3,tl)*mix(.18,1.,dentro)*mix(.6,1.,smoothstep(-1.8,1.8,hm.x)),relevo=mix(.6,1.2,lam)*mix(.75,1.15,tl);
  vec3 dos=verde*copa*1.12;
  /* Hoje: copas mortas cinza-pardas em manchas de 30-60 m (~1/3), o resto verde amarelado pelo estresse (ESTIMADO) */
  vec3 seca=mix(vec3(.31,.27,.20),vec3(.25,.23,.20),c1)*mix(.45,1.05,copa)*relevo;
  float morta=smoothstep(.52,.6,c3*.6+c2*.4);
  dos=mix(dos,mix(dos*vec3(1.08,.97,.66),seca,morta),queimado*step(1.5,uFase));
  /* Queimando: a copa continua verde (fogo de sub-bosque, ESTIMADO); Hoje: ~60% seca, resto verde */
  /* dentro do raio das copas 3D: o fundo do vão (sub-dossel escuro, tufos baixos); na faixa da borda vira o mosaico */
  /* fundo do vão: folhagem do andar de baixo; onde o sol entra pelo buraco ela acende, na sombra das copas fica quase preta */
  float shF=shT;
  vec3 fundo=verde*mix(.3,.62,tl)*mix(.7,1.1,c1)*mix(.32,1.,shF);
  solo=mix(solo,mix(dos,fundo,vFundo),vCopa);
 }
 float umido=smoothstep(.07,.26,mk.r)*(1.-smoothstep(.26,.34,mk.r));
 solo=mix(solo,solo*vec3(.66,.7,.6),umido*.45*uNivel.w); /* chão encharcado: mais escuro (na seca da régua, menos) */
 float barro=smoothstep(.26,.31,mk.r)*(1.-smoothstep(.31,.37,mk.r)); /* beira do igarapé: só uma franja de chão encharcado, escura (antes era faixa de barro clara: parecia canal cavado) */
 solo=mix(solo,solo*vec3(.5,.47,.42)+vec3(.02,.018,.014),barro*.85*(1.-vCopa)*(1.-.6*uNivel.z));
 /* LEITO À MOSTRA (seca da régua da ANA, ESTIMADO): o leito é o do mapa; a lâmina só ocupa o R acima de uNivel.x.
    Entre a beira e a água: areia clara com gretas no alto, lama escura junto da água. Igarapé que parou (R 0,5): só leito */
 float mxL=max(mk.r,mk.g),tetoA=1.-vCopa*(1.-smoothstep(.85,.95,mk.r))*(1.-step(.3,mk.g));
 /* na seca a lâmina não some por igual: trechos de ~50 m com poço comprido, trechos secos (o pixel de 4 m da máscara fazia contas regulares) */
 float poco=texture(uRuido,wl*.019+.27).b,limA=uNivel.x+(.5-smoothstep(.32,.68,poco))*.3*uNivel.z,limB=limA+uNivel.y-uNivel.x;
 float leito=smoothstep(.29,.37,mxL+(tc-.5)*.08)*(1.-smoothstep(limA,limB,mxL))*uNivel.z*tetoA;
 if(leito>.003){
  float lodL=log2(max(1.,pe*90.)),rl2=textureLod(uRuido,wl*.35,lodL).g,gr=textureLod(uRuido,wl*.5,lodL+.5).r;
  float lm=smoothstep(.36,max(.4,limA),mxL); /* 0 na beira, 1 junto da lâmina */
  vec3 areia=vec3(.66,.58,.44)*mix(.86,1.08,rl2),lama=vec3(.33,.28,.21)*mix(.8,1.05,rl2);
  float greta=smoothstep(.035,0.,abs(gr-.5))*.4*(1.-lm)*visT;
  solo=mix(solo,mix(areia,lama,lm)*(1.-greta),leito);
 }
 highp int fb=int(uFiltroCam+.5);
 if(fb!=0)solo=tintaCamadas(solo,vUvM,wl,pe,fb,vDc); /* camadas (camadas_gl.js): filtros ligados */
 vec3 col=tomT(solo*solo*luz*1.05);
#ifdef QUEIMANDO
 float calor=clamp(brilho,0.,1.)*cic;
 if(calor>.01){
  float n2=textureGrad(uRuido,vLoc*.8,gx*2.,gy*2.).r;
  float fag=smoothstep(.62,.8,n2*.55+rf.b*.45);
  col=mix(col,col*vec3(1.5,.8,.6)+vec3(.07,.015,0.),calor*.7);
  col+=vec3(1.5,.52,.08)*fag*calor;}
#endif
 float mxw=max(mk.r,mk.g);
 float agua=smoothstep(limA,limB,mxw)*tetoA; /* igarapé estreito some sob o teto do dossel (lago e rio do OSM, não) */
 /* ÁGUA: espelho com ondinhas que andam (duas camadas de ruído), Fresnel de verdade (de lado reflete quase tudo, de cima
    mostra o fundo), céu ou copa refletidos conforme o lugar, brilho do sol, fundo raso na beira e chá escuro no meio */
 if(agua>.003){
  highp vec2 wp=(vUvM-.5)*uLado;float tt=uTempo;
  vec2 r1=texture(uRuido,wp*.21+vec2(tt*.021,tt*.013)).rg,r2=texture(uRuido,wp*.53-vec2(tt*.017,-tt*.029)).gb;
  vec3 nA=normalize(vec3((r1.x-.5)*.3+(r2.x-.5)*.2,1.,(r1.y-.5)*.3+(r2.y-.5)*.2)),Vw=normalize(vV);
  float F=.02+.98*pow(1.-clamp(dot(nA,Vw),0.,1.),5.);
  vec3 Rf=reflect(-Vw,nA);
  vec3 ceuR=mix(uFogCor.rgb*.92,vec3(.28,.45,.70),smoothstep(0.,.55,Rf.y))*(1.-uNuvens*.3);
  float vaos=texture(uRuido,wp*.08+.4).r;
  vec3 copaR=mix(vec3(.016,.03,.018),vec3(.2,.24,.17),smoothstep(.64,.82,vaos)); /* sob a mata: copa escura com vãos de céu */
  vec3 refl=mix(ceuR,copaR,mataW*.92);
  float fundo=smoothstep(limA,.78,mxw);
  vec3 corpo=mix(vec3(.12,.095,.06),vec3(.026,.034,.022),fundo); /* raso: areia e folhas vistas pela água; fundo: água preta (chá) */
  corpo=mix(corpo,vec3(.02,.05,.075),smoothstep(.88,1.,mxw)); /* lago aberto e fundo: azul escuro */
  float sp=pow(max(dot(Rf,uSol.xyz),0.),160.)*(1.-uNuvens*.9)*uLuzCam*step(0.,uSol.y)*(1.-mataW*.75);
  vec3 cw=mix(corpo,refl,F)*uBrilho+vec3(1.,.95,.82)*sp*2.2;
  cw=1.-pow(max(1.-cw,0.),vec3(uExposicao)); /* já está em tela: pupila suave, sem estourar */
  col=mix(col,cw,agua);
 }
 if(uLente>.5){
  float lg=dot(col,vec3(.3,.55,.15));
  if(uLente<1.5){
   /* Lente 1: Satelite Falsa-Cor NIR / Severidade dNBR */
   vec3 nirVeg=mix(vec3(.45,.20,.26),vec3(.88,.14,.28),clamp(verde+mataW*.7,0.,1.));
   vec3 nirSolo=mix(vec3(.24,.34,.38),nirVeg,clamp(verde*1.4+mataW*.8,0.,1.));
   vec3 dnbr=mix(vec3(.16,.15,.18),vec3(.92,.76,.18),smoothstep(.45,.95,cic));
   col=mix(nirSolo,dnbr,queimado*.85)*(.65+.55*luz);
   col=mix(col,vec3(.03,.08,.22),agua);
  }else if(uLente<2.5){
   /* Lente 2: Rede d'Agua (drenagem e igarapes em destaque) */
   float rede=clamp(max(agua,umido*1.35),0.,1.);
   col=mix(vec3(lg*.55+.05),vec3(.08,.72,.98)*(.75+.45*luz),rede);
  }else{
   /* Lente 3: Espinha de Peixe (cicatriz + borda/solo exposto) */
   float exposto=smoothstep(.26,.46,lumB)*(1.-verde*.7)*(1.-agua);
   vec3 baseE=mix(vec3(.09,.24,.14),vec3(.82,.72,.44),exposto)*(.6+.5*luz);
   col=mix(baseE,vec3(.96,.28,.12),cic*.82);
   col=mix(col,vec3(.06,.16,.24),agua);
  }
 }
 if((fb&8192)!=0&&uDestaque>=1.)col=destaqueCor(col,vUvM,vDc); /* passivo destacado (passivos.js), depois da luz */
 o=vec4(mix(col,uFogCor.rgb,fog),1.);}`;

/* diagnóstico (?medir=2): terreno sem nenhuma textura */
export var LISO_VS = `
layout(location=0)in vec3 aP;
void main(){gl_Position=uVP*vec4(aP-uOrg.xyz,1.);}`;
export var LISO_FS = `void main(){o=vec4(.5,.45,.3,1.);}`;
