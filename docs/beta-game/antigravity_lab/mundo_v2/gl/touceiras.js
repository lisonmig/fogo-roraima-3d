/* gl/touceiras.js — TABOCAIS (touceiras de bambu) e PALMEIRAS (açaí em touceira, palmeira solteira alta, buriti na vereda)
   em volta da câmera, gerados por código. Caules = tubos instanciados curvados no shader; copas = tufos da copa 3D
   (copa3d.js, espécies "bambu" e "palmeira"), entregues pelo gancho tufos().
   Sorteio por células de 20 m (sempre o mesmo lugar dá a mesma coisa); escolhe pelo tipo de chão; some em área queimada.
   Curva do caule (igual no JS e no GLSL): p(t) = base + (0, h·t, 0) + dir·inclina·h·t²; no bambu a ponta ainda cai
   (− inclina·h·CAI_BAMBU·t⁴): a taboca (Guadua) faz arco para fora e a ponta pende.
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) } + empurra(x, z, folga) para a colisão. */
import { criaPrograma } from './nucleo.js';
import { FOG_GLSL } from './progs_perto.js';
import { naClareira } from './vitrine.js';

var CEL = 20, RAIO = 44, AGL_MAX = 60, LADOS = 7, ANEIS = 24, CAP = 3000; // 24 anéis: a saia do buriti (4 m) precisa de resolução
var BAMBU = 0, PALMEIRA = 1, CAI_BAMBU = 0.55;
var ESP_BAMBU = 4, ESP_PALMEIRA = 5, ESP_INAJA = 8, ESP_BURITI = 9; // índices em ESPECIES_COPA (copa3d.js)
/* frequências (verificadas no GBIF/RR, ver comparacao_especies): taboca rara (7 registros); açaí em touceira (E. oleracea) quase
   não ocorre (4), então touceira só perto d'água; inajá é a palmeira mais comum (162), sobretudo no lavrado e na capoeira */
var P_TABOCAL = 0.025, P_PALM_MATA = 0.42, P_PALM_LAVRADO = 0.09, P_TOUCEIRA_AGUA = 0.5, P_INAJA_MATA = 0.45;
/* BURITI SÓ COM ÁGUA: nasce na baixada úmida (umidade >= LIMIAR_BURITI, hidro.js/HAND), em grupos (buritizal), nunca no seco.
   Na mata úmida divide a beira do igarapé com açaí e inajá. Tamanhos: ~1/4 jovens (4-8 m), adultos de 13 a 26 m.
   Dioico: só as fêmeas adultas dão cacho (P_FEMEA); 2 a 4 cachos pendurados embaixo da coroa. */
var LIMIAR_BURITI = 0.45, P_PALM_BREJO = 0.8, P_BURITI_MATA = 0.55, P_JOVEM = 0.25, P_FEMEA = 0.55, CAP_CACHOS = 900;

function hash(x, z, k) { var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/** ponto do caule em t (0 = pé, 1 = ponta) */
export function pontoCaule(c, t) {
  var k = c.inclina * c.h * t * t, cai = c.tipo === BAMBU ? c.inclina * c.h * CAI_BAMBU * t * t * t * t : 0;
  return [c.x + Math.cos(c.dir) * k, c.y + c.h * t - cai, c.z + Math.sin(c.dir) * k];
}

/**
 * Touceiras de uma célula de 20 m. classe: 0 mata, 1 lavrado, 2 vereda. agua(x, z) opcional (0..1): açaí em touceira só perto d'água.
 * @returns {Array} caule = {x,y,z,h,r,dir,inclina,tipo,buriti,inaja}
 */
export function touceirasDaCelula(gx, gz, classe, chao, agua, umid, anc) {
  var caules = [], h0 = hash(gx, gz, 1), cx = (gx + 0.2 + 0.6 * hash(gx, gz, 2)) * CEL, cz = (gz + 0.2 + 0.6 * hash(gx, gz, 3)) * CEL, i;
  /* ILUSTRAÇÃO: buriti = as ÂNCORAS de buriti (cartão tipo 6) desta célula: a mesma palmeira do cartão, na mesma posição. Sem sorteio próprio. */
  if (anc) for (i = 0; i < anc.length; i++) {
    var a = anc[i], jov = hash(gx, gz, 300 + i) < P_JOVEM;
    caules.push({ x: a.x, y: chao(a.x, a.z) - 0.1, z: a.z, h: jov ? 4 + 4 * hash(gx, gz, 240 + i) : 13 + 13 * hash(gx, gz, 240 + i), r: 0.17 + 0.07 * hash(gx, gz, 260 + i),
      dir: a.rot, inclina: 0.02 + 0.04 * hash(gx, gz, 280 + i), tipo: PALMEIRA, buriti: true, inaja: false, aberto: classe !== 0,
      cachos: !jov && hash(gx, gz, 320 + i) < P_FEMEA ? 2 + Math.floor(hash(gx, gz, 340 + i) * 3) : 0 });
  }
  var molhado = umid ? umid(cx, cz) >= LIMIAR_BURITI : false;
  if (classe === 2 && !molhado) classe = 1; // "vereda" do mapa longe da água: é lavrado
  var pBambu = classe === 0 && !molhado ? P_TABOCAL : 0, pPalm = molhado ? P_PALM_BREJO : classe === 0 ? P_PALM_MATA : classe === 1 ? P_PALM_LAVRADO : 0;
  if (h0 < pBambu) tabocal(gx, gz, cx, cz, chao, caules);
  else if (h0 < pBambu + pPalm) {
    var umido = agua ? Math.max(agua(cx, cz), agua(cx + 15, cz), agua(cx - 15, cz), agua(cx, cz + 15), agua(cx, cz - 15)) > 0.1 : false;
    var buriti = !anc && molhado && (classe !== 0 || hash(gx, gz, 8) < P_BURITI_MATA);
    var touceira = !buriti && classe === 0 && umido && hash(gx, gz, 5) < P_TOUCEIRA_AGUA;
    var inaja = !touceira && !buriti && (classe === 1 || hash(gx, gz, 7) < P_INAJA_MATA);
    var m = touceira ? 3 + Math.floor(hash(gx, gz, 6) * 5) : buriti ? 1 + Math.floor(hash(gx, gz, 6) * 3) : 1;
    for (i = 0; i < m; i++) {
      var b = hash(gx, gz, 200 + i) * Math.PI * 2, rr = touceira ? 0.9 * Math.sqrt(hash(gx, gz, 220 + i)) : buriti && i ? 3 + 5 * Math.sqrt(hash(gx, gz, 220 + i)) : 0, px = cx + Math.cos(b) * rr, pz = cz + Math.sin(b) * rr;
      if (buriti && umid && umid(px, pz) < LIMIAR_BURITI * 0.7) continue; // cada pé no molhado, não só o centro da célula
      var jovem = buriti && hash(gx, gz, 300 + i) < P_JOVEM;
      caules.push({ x: px, y: chao(px, pz) - 0.1, z: pz,
        h: buriti ? (jovem ? 4 + 4 * hash(gx, gz, 240 + i) : 13 + 13 * hash(gx, gz, 240 + i)) : inaja ? 8 + 9 * hash(gx, gz, 240 + i) : touceira ? 9 + 8 * hash(gx, gz, 240 + i) : 13 + 10 * hash(gx, gz, 240 + i),
        r: buriti ? 0.17 + 0.07 * hash(gx, gz, 260 + i) : inaja ? 0.2 + 0.08 * hash(gx, gz, 260 + i) : touceira ? 0.07 + 0.03 * hash(gx, gz, 260 + i) : 0.07 + 0.04 * hash(gx, gz, 260 + i),
        dir: b, inclina: touceira ? 0.06 + 0.1 * hash(gx, gz, 280 + i) : 0.02 + 0.04 * hash(gx, gz, 280 + i), tipo: PALMEIRA, buriti: buriti, inaja: inaja, aberto: classe !== 0,
        cachos: buriti && !jovem && hash(gx, gz, 320 + i) < P_FEMEA ? 2 + Math.floor(hash(gx, gz, 340 + i) * 3) : 0 });
    }
  }
  return caules;
}

/** tabocal: muitos colmos finos arqueando para fora, em volta de (cx, cz) */
function tabocal(gx, gz, cx, cz, chao, caules) {
  var i, n = 14 + Math.floor(hash(gx, gz, 4) * 18);
  for (i = 0; i < n; i++) {
    var a = hash(gx, gz, 10 + i) * Math.PI * 2, r = 1.6 * Math.sqrt(hash(gx, gz, 40 + i)), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    caules.push({ x: x, y: chao(x, z) - 0.1, z: z, h: 9 + 8 * hash(gx, gz, 70 + i), r: 0.045 + 0.035 * hash(gx, gz, 100 + i),
      dir: a + (hash(gx, gz, 130 + i) - 0.5) * 0.8, inclina: 0.18 + 0.4 * hash(gx, gz, 160 + i), tipo: BAMBU });
  }
}

/** espécime da vitrine (taboca, açaí-solteiro, inajá ou buriti) no centro da clareira */
export function especimeTouceira(v, chao) {
  var caules = [];
  if (v.esp === ESP_BAMBU) tabocal(7777, 7777, v.x, v.z, chao, caules);
  else if (v.esp === ESP_PALMEIRA || v.esp === ESP_INAJA || v.esp === ESP_BURITI) {
    var bu = v.esp === ESP_BURITI, ina = v.esp === ESP_INAJA;
    caules.push({ x: v.x, y: chao(v.x, v.z) - 0.1, z: v.z, h: v.e.h, r: bu ? 0.21 : ina ? 0.24 : 0.09, dir: 0.4, inclina: 0.03, tipo: PALMEIRA, buriti: bu, inaja: ina, cachos: bu ? 3 : 0, aberto: true });
  }
  return caules;
}

var VS = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
uniform float uRaio;
${FOG_GLSL}
out mediump vec3 vcor;out mediump vec3 vnev;out highp vec2 vC;out mediump float vSaia;flat out mediump float vTipo;flat out mediump float vH;flat out mediump float vLs;
void main(){
 float t=aP.z,h=iA.w,r=iB.x*(iB.w>.5?1.-.25*t:1.); /* palmeira afina para cima; bambu não */
 if(iB.w>.5&&iB.w<1.5)r*=1.+.3*smoothstep(h-2.,h-1.7,t*h); /* açaí: o palmito (bainha verde) é mais grosso */
 vSaia=0.;vLs=0.;
 if(iB.w>1.5&&iB.w<2.5){ /* buriti: saia de folhas secas penduradas embaixo da coroa (larga em cima, estreita embaixo) */
  float hz=fract(sin(dot(iA.xz,vec2(41.3,17.9)))*2917.3); /* nem todo buriti guarda as folhas secas: ~55% têm saia, de 1,4 a 3 m */
  float Ls=(hz<.55&&h>11.)?1.4+1.6*fract(hz*7.13):0.;vLs=Ls; /* jovem não tem saia */
  float y=t*h,k=clamp((y-(h-Ls))/max(Ls-.2,.1),0.,1.),sk=Ls>0.?smoothstep(h-Ls-.3,h-Ls+.1,y)*(1.-smoothstep(h-.3,h-.05,y)):0.;
  float an=atan(aP.y,aP.x),rs=mix(.36,.82,pow(k,.7))*(1.+.22*sin(an*5.+iA.x)+.14*sin(an*11.+iA.z)); /* folhas secas penduradas: abre logo embaixo da coroa */
  if(sk>.01&&rs>r){r=mix(r,rs,sk);vSaia=sk;}}
 vec3 dir=vec3(cos(iB.y),0.,sin(iB.y));
 float cb=iB.w<.5?iB.z*h*0.55:0.; /* bambu: a ponta pende (CAI_BAMBU, igual a pontoCaule) */
 vec3 c=iA.xyz+vec3(0.,h*t-cb*t*t*t*t,0.)+dir*iB.z*h*t*t;
 vec3 tg=normalize(vec3(0.,h-4.*cb*t*t*t,0.)+dir*2.*iB.z*h*t);float hag=h*t;
 if(iB.w>4.5){ /* cacho de frutos do buriti: sai entre as bases das folhas, abre um pouco para fora e pende (h = comprimento) */
  r=iB.x*(t<.14?.3:.55+.45*sin(3.1416*min(1.,(t-.14)/.86)));
  c=iA.xyz+vec3(0.,-h*t,0.)+dir*iB.z*h*t*(1.-.45*t);
  tg=normalize(vec3(0.,-h,0.)+dir*iB.z*h*(1.-.9*t));hag=12.;}
 vec3 bx=normalize(cross(tg,vec3(0.,0.,1.))),bz=cross(bx,tg);
 vec3 n=normalize(bx*aP.x+bz*aP.y);
 float dH=length(iA.xz-uOrg.xz-uCam.xz);
 float hI=fract(sin(dot(iA.xz,vec2(21.7,63.1)))*4371.7);
 if(dH>=uRaio-5.+5.*hI){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 w=c+n*r-uOrg.xyz;
 float ph=iA.x*.37+iA.z*.21;w.xz+=vec2(sin(uTempo*.6+ph),cos(uTempo*.5+ph))*.04*t*t*h*.1; /* a ponta balança */
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam;
 vec3 amb=vec3(.50,.66,.62)*(.35+.3*n.y);
 vcor=(amb+vec3(1.05,1.,.8)*ndl*.9)*luzAlt(hag)*1.9;
 float f=nevoaP(dist,hag)*((iB.w>1.5&&iB.w<2.5)||iB.w>3.2?.25:1.);vcor*=1.-f;vnev=corNevoa(hag,-V)*f; /* buriti e inajá do campo aberto: névoa do motor, não a da mata */
 vC=vec2(t*h,atan(aP.y,aP.x));vTipo=iB.w;vH=h;
 gl_Position=uVP*vec4(w,1.);}`;

var FS = `
in mediump vec3 vcor;in mediump vec3 vnev;in highp vec2 vC;in mediump float vSaia;flat in mediump float vTipo;flat in mediump float vH;flat in mediump float vLs;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
float hs(float x){return fract(sin(x*91.7)*43758.5453);}
void main(){
 vec3 alb;float y=vC.x;
 if(vTipo<.5){ /* bambu: verde-amarelado, nós escuros a cada ~40 cm, manchas */
  float palhaBase=1.-smoothstep(.22,.68,y); /* THEIRS: palha seca acumulada no pé do tabocal */
  alb=mix(alb,vec3(.18,.13,.075)*mix(.82,1.15,hs(floor(y*12.)+floor(vC.y*5.))),palhaBase*.92);
  float no=1.-smoothstep(0.,.035,abs(fract(y/.42)-.5)-.465);float seg=floor(y/.42);
  alb=mix(vec3(.13,.17,.035),vec3(.20,.20,.06),hs(seg))*(1.-.45*no);
  alb=mix(alb,vec3(.10,.09,.06),smoothstep(.6,.9,hs(seg*3.1+floor(vC.y*3.))))*mix(.85,1.1,hs(seg+7.));
 }else if(vTipo<1.5){ /* palmeira: cinza com anéis das folhas que caíram */
  float an=smoothstep(.0,.25,abs(fract(y/.16)-.5));alb=vec3(.13,.12,.10)*(.8+.2*an)*mix(.9,1.1,hs(floor(y/.16)));
  alb=mix(alb,vec3(.075,.12,.045)*(.9+.1*sin(vC.y*9.)),smoothstep(vH-2.05,vH-1.95,y)); /* palmito: bainha verde-lisa no topo */
 }else if(vTipo>4.5){ /* cacho do buriti: centenas de frutos de ~5 cm, casca de escamas marrom-avermelhada; no topo o pedúnculo */
  if(y<vH*.14)alb=vec3(.10,.075,.045);
  else{highp vec2 q=vec2(vC.y*3.18,y/.052);q.x+=.5*mod(floor(q.y),2.); /* ~20 frutos na volta, fileiras desencontradas */
   vec2 f=fract(q)-.5;float d=length(f),fr=1.-smoothstep(.32,.5,d);
   float es=.82+.18*step(.5,fract(q.x*5.+q.y*4.)); /* escamas da casca */
   vec3 casca=mix(vec3(.15,.045,.02),vec3(.30,.10,.04),hs(floor(q.x)*7.+floor(q.y)))*es;
   alb=mix(vec3(.035,.022,.014),casca*(.7+.55*(1.-d*1.6)),fr);}
 }else if(vTipo>2.5){ /* inajá: tronco grosso coberto pelas bases das folhas velhas ("botas"), marrom-escuro e áspero */
  float bo=fract(y/.55+floor(vC.y*1.6/3.14159)*.5),fu=smoothstep(.55,.95,bo);
  alb=mix(vec3(.11,.085,.055),vec3(.05,.04,.03),fu)*mix(.85,1.15,hs(floor(y/.55)*7.+floor(vC.y*1.6)));
  alb=mix(alb,vec3(.13,.12,.10),smoothstep(vH*.5,vH*.2,y)); /* embaixo as botas já caíram: cinza */
 }else{ /* buriti: tronco liso, cinza-claro; no topo, a saia de palha seca */
  float an=smoothstep(.0,.3,abs(fract(y/.5)-.5));alb=vec3(.165,.155,.14)*(.84+.16*an)*mix(.9,1.06,hs(floor(y/.5))); /* cinza com anéis, como no atlas (antes saía quase branco ao sol) */
  if(vSaia>.05){
   highp float col=floor(vC.y*14.);float pa=hs(col),fio=abs(fract(vC.y*14.)-.5);
   if(y<vH-vLs+.7*pa)discard; /* barra rasgada: cada folha seca termina numa altura */
   alb=mix(vec3(.105,.075,.045),vec3(.065,.05,.035),pa)*(.72+.38*smoothstep(.0,.45,fio))*mix(.8,1.1,hs(col*3.1+floor(y*1.5))); /* palha velha: marrom-acinzentada, não dourada */
  }
 }
 tom(alb*vcor+vnev);}`;

/** tubo unitário: aP = (cos, sin, t) */
function tubo(aneis, lados) {
  var pos = [], idx = [], i, j;
  for (j = 0; j <= aneis; j++) for (i = 0; i < lados; i++) { var a = i / lados * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), j / aneis); }
  for (j = 0; j < aneis; j++) for (i = 0; i < lados; i++) {
    var a0 = j * lados + i, a1 = j * lados + (i + 1) % lados; idx.push(a0, a1, a1 + lados, a0, a1 + lados, a0 + lados);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

export function criaTouceiras(gl, ctx) {
  var campo = ctx.campo, P = null, vao = null, bi = null, nIdx = 0, celAnt = null, caules = [];
  var vaoC = null, biC = null, nIdxC = 0, nCachos = 0; // cachos do buriti: tubo baixo (10 anéis x 6 lados = 120 triângulos)
  var estado = { caules: 0, touceiras: 0, cachos: 0, erro: null, ligado: true };
  var inst = new Float32Array(CAP * 8), instC = new Float32Array(CAP_CACHOS * 8);
  /* VAO de tubo instanciado: aP no atributo 0, iA/iB (8 floats por instância) nos atributos 3 e 4 */
  function montaVao(m, bytes) {
    var v = gl.createVertexArray(); gl.bindVertexArray(v);
    var bv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bv); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null); return { vao: v, bi: b, n: m.idx.length };
  }
  try {
    P = criaPrograma(gl, 'touceiras', { vs: VS, fs: FS });
    var t1 = montaVao(tubo(ANEIS, LADOS), inst.byteLength); vao = t1.vao; bi = t1.bi; nIdx = t1.n;
    var t2 = montaVao(tubo(10, 6), instC.byteLength); vaoC = t2.vao; biC = t2.bi; nIdxC = t2.n;
  } catch (e) { estado.erro = e.message; P = null; console.error('touceiras:', e); }

  function classeIdx(x, z) {
    if (!campo.dentro(x, z) || campo.agua(x, z) > 0.4 || campo.queimada(x, z) > 0.5) return -1;
    var c = campo.classe(x, z); return c <= 2 ? c : -1;
  }
  function chao(x, z) { return campo.chao ? campo.chao(x, z) : campo.altura(x, z); }

  function monta(gx0, gz0) {
    caules = []; var r = Math.ceil(RAIO / CEL) + 1, nT = 0;
    for (var j = -r; j <= r; j++) for (var i = -r; i <= r; i++) {
      var gx = gx0 + i, gz = gz0 + j, cl = classeIdx((gx + 0.5) * CEL, (gz + 0.5) * CEL); if (cl < 0) continue;
      var anc = ctx.ancoras ? ctx.ancoras(gx * CEL, gz * CEL, CEL).filter(function (q) { return q.tipo === 6; }) : null;
      var cs = touceirasDaCelula(gx, gz, cl, chao, campo.agua, campo.umidade, anc).filter(function (c) { return classeIdx(c.x, c.z) >= 0 && !naClareira(ctx.vitrine, c.x, c.z); });
      if (cs.length) nT++;
      caules.push.apply(caules, cs);
    }
    if (ctx.vitrine) caules = especimeTouceira(ctx.vitrine, chao).concat(caules); // o espécime primeiro (nunca fica fora do CAP)
    var n = Math.min(CAP, caules.length);
    for (var k = 0; k < n; k++) {
      var c = caules[k];
      inst.set([c.x, c.y, c.z, c.h, c.r, c.dir, c.inclina, c.tipo === BAMBU ? 0 : c.buriti ? 2 : c.inaja ? (c.aberto ? 3.5 : 3) : 1], k * 8); // 3.5 = inajá no campo aberto (névoa do motor, não a da mata)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, n * 8));
    estado.caules = n; estado.touceiras = nT;
    montaCachos(n);
  }
  /* cachos: saem 0,3-0,7 m abaixo do topo do estipe, a 0,45 m do eixo, em volta (ângulo sorteado por pé); 1,5 a 2,4 m de comprimento */
  function montaCachos(n) {
    nCachos = 0;
    for (var k = 0; k < n && nCachos < CAP_CACHOS; k++) {
      var c = caules[k]; if (!c.cachos) continue;
      var topo = pontoCaule(c, 1), ix = Math.round(c.x * 10), iz = Math.round(c.z * 10), a0 = hash(ix, iz, 17) * 6.2832;
      for (var q = 0; q < c.cachos && nCachos < CAP_CACHOS; q++) {
        var a = a0 + q / c.cachos * 6.2832 + (hash(ix + q * 7919, iz, 19) - 0.5) * 0.9, L = 1.5 + 0.9 * hash(ix + q * 7919, iz, 23);
        instC.set([topo[0] + Math.cos(a) * 0.45, topo[1] - 0.3 - 0.4 * hash(ix + q * 7919, iz, 29), topo[2] + Math.sin(a) * 0.45, L, 0.17 + 0.05 * hash(ix + q * 7919, iz, 31), a, 0.22 + 0.2 * hash(ix + q * 7919, iz, 37), 5], nCachos * 8);
        nCachos++;
      }
    }
    if (nCachos) { gl.bindBuffer(gl.ARRAY_BUFFER, biC); gl.bufferSubData(gl.ARRAY_BUFFER, 0, instC.subarray(0, nCachos * 8)); }
    estado.cachos = nCachos;
  }

  return {
    estado: estado,
    /** tufos de copa (bambu: folhas ao longo do terço de cima; palmeira: coroa de palhas) para copa3d.js. Devolve o novo n. */
    tufos: function (px, pz, R, out, n, max) {
      if (!P || !estado.ligado) return n;
      for (var k = 0; k < caules.length && n < max; k++) {
        var c = caules[k]; if (Math.hypot(c.x - px, c.z - pz) > R) continue;
        var ts = c.tipo === BAMBU ? [0.55, 0.72, 0.88, 1.0] : [1.0];
        for (var q = 0; q < ts.length && n < max; q++) {
          var p = pontoCaule(c, ts[q]), o = n * 12, palm = c.tipo !== BAMBU;
          var ix = Math.round(c.x * 10) + q * 7919, iz = Math.round(c.z * 10); // sorteio por pé: o índice k muda quando a lista é refeita a cada 20 m (a copa girava)
          out[o] = p[0]; out[o + 1] = p[1] + (palm ? 0.2 : 0); out[o + 2] = p[2];
          out[o + 3] = palm ? (c.buriti ? 2.1 + 1.7 * Math.min(1, c.h / 16) : c.inaja ? 4.6 : 2.6 + c.r * 4) : 1.0 + 0.5 * hash(ix, iz, 9);
          out[o + 4] = hash(ix, iz, 3) * 6.2832; out[o + 5] = 0.85 + 0.3 * hash(ix, iz, 5); out[o + 6] = hash(ix, iz, 7) * 2 - 1; out[o + 7] = c.aberto ? 1 : 0; // borda = 1: campo aberto, quase sem a névoa da mata
          out[o + 8] = c.y; out[o + 9] = c.x; out[o + 10] = c.z; out[o + 11] = (!palm ? ESP_BAMBU : c.buriti ? ESP_BURITI : c.inaja ? ESP_INAJA : ESP_PALMEIRA) + 1; n++;
        }
      }
      return n;
    },
    /** colisão: tira (x,z) de dentro dos caules (um tabocal é quase uma parede) */
    empurra: function (x, z, folga) {
      for (var k = 0; k < caules.length; k++) {
        var c = caules[k], dx = x - c.x, dz = z - c.z, rr = c.r + folga + (c.tipo === BAMBU ? 0.12 : 0), d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) { var d = Math.sqrt(d2); x = c.x + dx / d * rr; z = c.z + dz / d * rr; }
      }
      return [x, z];
    },
    atualiza: function (dt, pose, agl) {
      if (!P || !estado.ligado) return;
      if (agl > AGL_MAX) { celAnt = null; estado.caules = 0; estado.cachos = 0; nCachos = 0; caules = []; return; }
      var gx = Math.floor(pose.x / CEL), gz = Math.floor(pose.z / CEL), ch = gx + ',' + gz;
      if (ch !== celAnt) { celAnt = ch; monta(gx, gz); }
    },
    desenha: function (R, gl) {
      if (!P || !estado.ligado || !estado.caules || !R.vis.flora) return;
      R.usa(P); gl.disable(gl.CULL_FACE); gl.uniform1f(P.u.uRaio, ctx.raio ? ctx.raio() || RAIO : RAIO);
      gl.bindVertexArray(vao); gl.drawElementsInstanced(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0, estado.caules);
      R.conta(nIdx, estado.caules);
      if (nCachos) { gl.bindVertexArray(vaoC); gl.drawElementsInstanced(gl.TRIANGLES, nIdxC, gl.UNSIGNED_SHORT, 0, nCachos); R.conta(nIdxC, nCachos); }
      gl.bindVertexArray(null);
    }
  };
}
