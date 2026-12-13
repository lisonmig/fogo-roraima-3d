/* gl/progs_fx.js — céu, contorno da cicatriz, chamas e fumaça.
   Smoothsteps com bordas invertidas (indefinidas em GLSL) foram reescritos como 1 - smoothstep(menor, maior, x). */

/* céu: triângulo de tela cheia em z = w (profundidade 1): só pinta onde nada ficou na frente */
export var CEU_VS = `
out mediump vec2 vN;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vec2 n=p*2.-1.;vN=n;gl_Position=vec4(n,1.,1.);}`;
export var CEU_FS = `
in mediump vec2 vN;uniform sampler2D uRuido;uniform mediump float uNuvem2D;
uniform mediump vec4 uAltas; /* OURS: x cirros (cobertura alta do modelo), y véu, zw vento lá em cima (generos_nuvem.js via ceu_real.js) */
void main(){
 highp vec3 d=normalize(uF.xyz+uR.xyz*vN.x+uU.xyz*vN.y);float y=d.y;
 vec3 fogc=uFogCor.rgb;
 vec3 grad=mix(mix(fogc*1.04,uZen.rgb,pow(clamp(y,0.,1.),.55)),fogc,1.-smoothstep(-.12,0.,y));
 highp float cs=clamp(dot(d,uSol.xyz),0.,1.);
 float sol=pow(cs,220.),halo=pow(cs,12.);
 highp vec2 cuv=d.xz/max(y+.25,.05)*.5+uTempo*.0015;
 highp vec2 gx=dFdx(cuv),gy=dFdy(cuv);float nu=0.;
 float n1=textureGrad(uRuido,cuv,gx,gy).b;
 float n2=textureGrad(uRuido,cuv*2.3+vec2(.37,.19),gx*2.3,gy*2.3).g;
 float padrao=n1*.68+n2*.32;
 highp vec2 cuvCir=cuv*vec2(.55,2.4)+vec2(.11,-.07);
 float cW1=textureGrad(uRuido,cuvCir,gx*.55,gy*2.4).r;
 float cW2=textureGrad(uRuido,cuvCir*2.1+vec2(.41,.23),gx*1.15,gy*5.0).b;
 float cir=smoothstep(.56,.84,cW1*.62+cW2*.38)*smoothstep(.04,.22,y)*(1.-smoothstep(.55,.88,y));
 float lim=mix(.72,.18,uNuvens); /* mais nuvens = limiar mais baixo = céu mais coberto */
 float encoberto=smoothstep(.65,.96,uNuvens);
 if(y>.00){
  float nuDet=smoothstep(lim,lim+.26,padrao);
  float nuBase=mix(nuDet,.78+.22*padrao,encoberto);
  nu=nuBase*smoothstep(.0,.16,y)*mix(.75,.98,uNuvens)*mix(uNuvem2D,1.,max(smoothstep(.55,.90,uNuvens),1.-smoothstep(.05,.22,y)));
 }
 float aqui=smoothstep(-.05,.12,uSol.y); /* sol de verdade ou lua: o disco quente só de dia */
 vec3 corSol=mix(vec3(1.,.55,.3),vec3(1.,.92,.7),smoothstep(.05,.35,uSol.y));
 float veu=uAltas.y*smoothstep(-.03,.3,y); /* OURS: véu (cirrostrato/altostrato): céu leitoso, sol de vidro fosco, halo de 22 graus */
 vec3 col=grad+corSol*(sol*1.2*(1.-veu*.75)+halo*.16+pow(cs,5.)*.22*veu)*aqui*(1.-smoothstep(.45,.92,uNuvens)*.95);
 float crepCir=smoothstep(-.08,.04,uSol.y)*(1.-smoothstep(.14,.34,uSol.y));
 vec3 corCir=mix(vec3(.95,.96,.99),vec3(1.04,.80,.78),crepCir);
 col=mix(col,corCir,cir*.28*(1.-nu*.7));
 col=mix(col,mix(fogc,vec3(.86,.88,.92),.55),veu*.5);
 float an=(cs-.927)/.007;col+=corSol*exp(-an*an)*veu*.12*aqui*mix(vec3(.75,.85,1.),vec3(1.,.72,.55),clamp(an*.5+.5,0.,1.)); /* por dentro avermelhado, por fora azulado */
 /* OURS: CIROS (~9 km): fios penteados pelo vento de cima, com gancho; a forma é ILUSTRAÇÃO, a quantidade é o modelo */
 highp vec2 ph=d.xz/max(y,.05)*.35+uTempo*.0006*uAltas.zw,wd=uAltas.zw,wp=vec2(-wd.y,wd.x);
 highp vec2 qa=vec2(dot(ph,wd)*.12,dot(ph,wp)*3.);
 float gancho=texture(uRuido,ph*.05).g-.5;qa.y+=gancho*1.1+(texture(uRuido,ph*.23+.7).b-.5)*.25;
 float fio=texture(uRuido,qa*.3).r*.55+texture(uRuido,qa*1.4+.4).r*.45;
 float mc=texture(uRuido,ph*.03+.2).b*.7+texture(uRuido,ph*.011+.5).g*.3,lc=1.-uAltas.x*.92;
 float ci=smoothstep(.47,.76,fio)*smoothstep(lc,lc+.16,mc)*smoothstep(.03,.22,y)*step(.01,uAltas.x)*.8;
 vec3 corCirro=mix(corSol*vec3(1.,.78,.7),vec3(1.,1.,.99),smoothstep(.06,.3,uSol.y))*(.86+.3*pow(cs,6.))*mix(.35,1.,smoothstep(-.1,.08,uSol.y));
 col=mix(col,corCirro,ci);
 vec3 corNuvem=mix(fogc*1.08,vec3(.96,.97,.97),smoothstep(.1,.4,uSol.y))*mix(1.,.74,uNuvens*uNuvens)*(.86+.18*padrao); /* nuvem pega a cor do horizonte no pôr do sol; estrutura nublada */
 float noite=1.-smoothstep(.14,.42,uBrilho); /* de noite: estrelas e lua (a luz da noite vem da lua, ver ceu_real.js) */
 if(noite>.01&&y>0.){
  highp vec3 g=floor(d*220.);highp float h=fract(sin(dot(g,vec3(12.9898,78.233,37.719)))*43758.5453);
  highp vec3 cc=(g+.5)/220.;float dd=length(d-normalize(cc))*220.;
  float est=step(.9965,h)*(1.-smoothstep(.15,.55,dd))*(.55+.45*sin(uTempo*(1.5+h*3.)+h*60.));
  float via=smoothstep(.55,.95,textureGrad(uRuido,d.xz*.8+.3,gx*0.,gy*0.).g)*.06*smoothstep(.0,.4,y); /* faixa leitosa fraca */
  col+=(vec3(.9,.93,1.)*est*1.6+vec3(.55,.6,.8)*via)*noite*(1.-uNuvens)*smoothstep(0.,.15,y)/max(uBrilho,.05);
  float lua=smoothstep(.99985,.99992,cs);col=mix(col,vec3(.95,.95,.88)/max(uBrilho,.05)*.9,lua*noite*(1.-uNuvens*.8));
  col+=vec3(.6,.65,.8)*pow(cs,60.)*.25*noite/max(uBrilho,.05);
 }
 o=vec4(1.-pow(max(1.-mix(col,corNuvem,nu)*uBrilho,0.),vec3(uExposicao)),1.);} /* OURS: pupila, o céu também estoura ao sair da mata */`;

/* contorno do INPE: fita fina no chão; a largura cresce com a distância */
export var LINHA_VS = `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;
out mediump float vF;
void main(){
 vec3 w=aP-uOrg.xyz;float d=length(w-uCam.xyz);
 w+=aN*(uLarguraLinha*clamp(d*.0007,.4,3.))+vec3(0.,.25+d*.0012,0.);
 vF=nevoaD(d);gl_Position=uVP*vec4(w,1.);}`;
export var LINHA_FS = `in mediump float vF;void main(){o=vec4(mix(vec3(1.,.84,.2),uFogCor.rgb,vF),.85);}`;

/* chamas e fumaça: cartões cruzados. Instância: iA = (x,y,z,largura), iB = (altura,0,0,0) */
var CARTAO_FX = `
layout(location=0)in vec3 aP;layout(location=1)in vec2 aU;
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
out highp vec2 vUv;out highp float vPh;out mediump float vF;
vec3 base(){return aP*vec3(iA.w,iB.x,iA.w);}`;
export var CHAMA_VS = CARTAO_FX + `
void main(){
 vec3 p=base();float v=aU.y,ph=mod(iA.x*.9+iA.z*.7,6.28318);
 float bal=sin(uTempo*9.+ph)*.35*v;
 p+=vec3(bal,sin(uTempo*13.+ph*2.)*.18*v,bal*.7);
 vec3 w=iA.xyz+p-uOrg.xyz;
 vUv=aU;vPh=fract(iA.x*.013+iA.z*.017);vF=nevoaD(length(uCam.xyz-w));
 gl_Position=uVP*vec4(w,1.);}`;
export var CHAMA_FS = `
in highp vec2 vUv;in highp float vPh;in mediump float vF;uniform sampler2D uRuido;uniform sampler2D uFlipFx;
vec4 amostraFlip(float q,highp vec2 uv){
 float i=mod(floor(q),16.);
 highp vec2 cel=vec2(mod(i,4.),floor(i*.25));
 return texture(uFlipFx,(cel+vec2(clamp(uv.x,.01,.99),clamp(1.-uv.y,.01,.99)))*.25);
}
void main(){
 bool leito=vUv.x>5.;float v=vUv.y,x=vUv.x-(leito?10.5:.5);highp float t=uTempo;
 if(leito){
  float n1=texture(uRuido,vec2((vUv.x-10.)*1.4+vPh*7.,v*.9-t*.4)).g;
  float zz=(v-.16)/.3-.5;
  float a=(1.-smoothstep(.16,.46,length(vec2(x,zz))+(n1-.5)*.28))*(.5+.5*n1);
  if(a<.05)discard;
  vec3 brasa=mix(vec3(.75,.14,.02),vec3(1.,.72,.22),n1)*uExposicao;
  o=vec4(mix(brasa,uFogCor.rgb,vF)*a,a*.88);
  return;
 }
 highp float frm=(t*(11.+vPh*5.)+vPh*16.);
 float k=floor(frm),fr=frm-k;
 vec4 f0=amostraFlip(k,vUv),f1=amostraFlip(k+1.,vUv);
 vec4 fb=mix(f0,f1,fr);
 float flick=.86+.22*sin(t*(10.+vPh*8.)+vPh*37.);
 float a=fb.a;
 if(a<.05)discard;
 vec3 cor=fb.rgb*flick*1.25*uExposicao;
 o=vec4(mix(cor,uFogCor.rgb,vF)*a,a*.92);}`;

export var FUMACA_VS = CARTAO_FX + `
void main(){
 vec3 p=base();float v=aU.y,ph=iA.x*.013+iA.z*.011;
 p+=vec3(sin(uTempo*.5+ph*40.)*12.*v+v*v*uVento*60.,0.,cos(uTempo*.4+ph*31.)*10.*v);
 vec3 w=iA.xyz+p-uOrg.xyz;
 vUv=aU;vPh=iA.x*.0007;vF=nevoaD(length(uCam.xyz-w));
 gl_Position=uVP*vec4(w,1.);}`;
export var FUMACA_FS = `
in highp vec2 vUv;in highp float vPh;in mediump float vF;uniform sampler2D uRuido;uniform sampler2D uFlipFx;
vec4 amostraFlipF(float q,highp vec2 uv){
 float i=mod(floor(q),16.);
 highp vec2 cel=vec2(mod(i,4.),floor(i*.25));
 return texture(uFlipFx,(cel+vec2(clamp(uv.x,.01,.99),clamp(1.-uv.y,.01,.99)))*.25);
}
void main(){
 highp float frm=uTempo*4.5+fract(vPh*17.3)*16.;
 float k=floor(frm),fr=frm-k;
 vec4 fb=mix(amostraFlipF(k,vUv),amostraFlipF(k+1.,vUv),fr);
 float a=fb.a*.78;
 if(a<.02)discard;
 vec3 cor=mix(fb.rgb*vec3(.92,.88,.84),uFogCor.rgb,vF)*uExposicao;
 o=vec4(cor,a);}`;
