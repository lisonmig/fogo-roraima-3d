/* gl/estado_relevo.js — relevo do estado inteiro em árvore de quadrados (quadtree), para o voo grande (antigravity_lab/mundo_v2/estado.html).
   Dados locais de relevo em ../../mundo/estado/: meta.json, h/<n>/<x>_<z>.png e c/<n>/<x>_<z>.jpg (PRODES + água).
   Camada de imagem real: Sentinel-2 Cloudless 2025/2024 (EOX WMS, CC-BY 4.0) aplicada dinamicamente por bloco com fallback ancestral e fallback offline para PRODES. */
import { criaPrograma, bufferEstatico } from './nucleo.js';

var G = 64;
var NIV_VIRTUAL = 3;
var SIMULT = 6;
var SIMULT_SAT = 8;
var CAP_BLOCOS = 150;
var CAP_SAT = 160;
var UN_ALT = 13, UN_COR = 14, UN_SAT = 5, UN_HIDRO = 6;
var R_TERRA = 6371000;
var MAX_NOS = 600;

function montaVS(gMalha) {
  return `
layout(location=0)in vec3 aG;
uniform highp sampler2D uAlt;
uniform highp vec4 uNo;
uniform highp vec4 uTx;
uniform highp vec4 uSatUv;
uniform highp vec4 uHidroUv;
out highp vec2 vUv;out highp vec2 vSatUv;out highp vec2 vHidroUv;out highp vec2 vW;out highp vec2 vRelXZ;out mediump vec4 vA;out mediump vec3 vV;out mediump vec3 vLuzAmb;
float alt(ivec2 t){return texelFetch(uAlt,clamp(t,ivec2(0),ivec2(256)),0).r;}
/* altura bilinear no ponto fracionário sm (texels): a MESMA conta de relevo.altura (estado_relevo.js), para a malha e a câmera verem o mesmo relevo */
float altB(vec2 sm){vec2 f=floor(sm);vec2 w=sm-f;ivec2 t=ivec2(f);float a=alt(t),b=alt(t+ivec2(1,0)),c=alt(t+ivec2(0,1)),d=alt(t+ivec2(1,1));return mix(mix(a,b,w.x),mix(c,d,w.x),w.y);}
void main(){
 vec2 sm=uTx.xy+aG.xy*uTx.z;ivec2 t=ivec2(sm+.5);int s=max(int(uTx.z+.5),1);
 float h=altB(sm);
 float hx=alt(t+ivec2(s,0))-alt(t-ivec2(s,0)),hz=alt(t+ivec2(0,s))-alt(t-ivec2(0,s));
 vec3 n=normalize(vec3(-hx*1.5,2.*float(s)*uTx.w,-hz*1.5));
 vec3 w=vec3(uNo.x+aG.x*uNo.z,h-aG.z*uNo.w,uNo.y+aG.y*uNo.z);
 vec2 rel=w.xz-uCam.xz;w.y-=dot(rel,rel)*${(1 / (2 * R_TERRA)).toExponential(6)};
 vec3 V=uCam.xyz-w;float d=length(V);
 float ndl=max(dot(n,uSol.xyz),0.);
 float sn=sombraN(w);
 float solVis=clamp(ndl*1.12+.06,0.,1.)*(1.-uNuvens*uNuvens*.55)*sn;
 float amb=mix(.46,.62,clamp(n.y,0.,1.))*(1.-uNuvens*uNuvens*.18);
 vUv=sm/256.;vSatUv=uSatUv.xy+(aG.xy/${gMalha}.)*uSatUv.zw;vHidroUv=uHidroUv.xy+(aG.xy/${gMalha}.)*uHidroUv.zw;vW=mod(uOrg.xz,2048.)+w.xz;vRelXZ=w.xz;
 vA=vec4(solVis,nevoaD(d),1.-smoothstep(350.,6500.,d),1.-smoothstep(120.,2600.,d));
 vLuzAmb=vec3(amb,clamp(n.y,0.,1.),d);
 vV=V/max(d,1e-3);
 gl_Position=uVP*vec4(w,1.);}`;
}

var FS = `
in highp vec2 vUv;in highp vec2 vSatUv;in highp vec2 vHidroUv;in highp vec2 vW;in highp vec2 vRelXZ;in mediump vec4 vA;in mediump vec3 vV;in mediump vec3 vLuzAmb;
uniform sampler2D uCorE;uniform sampler2D uRuido;uniform sampler2D uSat;uniform sampler2D uHidro;uniform mediump float uTemSat;uniform mediump float uTemHidro;
uniform highp vec4 uMPPos[8];uniform mediump vec3 uMPSolo[8];uniform mediump vec3 uMPAgua[8];uniform mediump vec3 uMPVeg[8];uniform mediump vec3 uMPPesos[8];uniform mediump float uMPBacia[8];uniform int uMPCount;uniform mediump float uQualidade;
void main(){
 vec3 prodes=texture(uCorE,vUv).rgb;
 vec3 sat=uTemSat>.5?texture(uSat,vSatUv).rgb:prodes;
 vec3 c=mix(prodes,sat,uTemSat);
 vec4 hd=uTemHidro>.5?texture(uHidro,vHidroUv):vec4(0.);
 float agP=smoothstep(.025,.06,prodes.b-prodes.g)*(1.-smoothstep(.2,.3,prodes.g));
 float satLuma=dot(sat,vec3(.299,.587,.114));
 float naoIlha=1.-smoothstep(.025,.065,sat.g-sat.r);
 float naoAreia=1.-smoothstep(.50,.68,satLuma);
 float naoAreiaH=1.-smoothstep(.25,.60,hd.b);
 float agSat=(1.-smoothstep(.08,.16,satLuma))*(1.-smoothstep(.01,.06,sat.g-sat.b));
 float agBarro=(1.-smoothstep(.16,.32,satLuma))*(1.-smoothstep(.005,.035,sat.g-sat.r))*smoothstep(.0,.03,agP);
 float ag=uTemSat>.5?max(agP*naoIlha*naoAreia,max(agSat*smoothstep(.0,.02,agP+.008),agBarro*naoIlha*naoAreia)):agP;
 float agHidro=smoothstep(.22,.62,hd.r);
 float ehLagoaAlga=uTemSat>.5?smoothstep(-.008,.012,sat.b-sat.r)*smoothstep(.035,.075,sat.g-sat.r)*(1.-smoothstep(.20,.28,satLuma)):0.;
 float ehAguaMat=max(max(ag,agHidro),ehLagoaAlga);
 float agTot=uTemHidro>.5?max(agHidro,max(ag*naoAreiaH,ehLagoaAlga*.68)):max(ag,ehLagoaAlga*.68);
 float perto=vA.z;
 if(perto>.01){
  float n1=texture(uRuido,vW*(1./160.)).g;
  float n2=texture(uRuido,vW*(1./36.)).b;
  float n3=texture(uRuido,vW*(1./9.)).r;
  float n4=vLuzAmb.z<280.?texture(uRuido,vW*(1./2.8)).g:.5;
  c*=mix(1.,(.78+.44*n1)*(.84+.32*n2)*(.88+.24*n3)*(.88+.24*n4),perto*(1.-ehAguaMat));
  if(vLuzAmb.z<90.){
   float pertoSolo=1.-smoothstep(18.,90.,vLuzAmb.z);
   float n5=texture(uRuido,vW*.55).b,n6=texture(uRuido,vW*1.85).r;
   c*=mix(1.,(.80+.40*n5)*(.86+.28*n6),pertoSolo*(1.-agTot));
   if(hd.g>.55)c*=mix(1.,.82,pertoSolo*smoothstep(.55,.85,hd.g)*(1.-hd.b));
   float lavAberto=(1.-smoothstep(.008,.045,c.g-c.r))*(1.-smoothstep(.35,.65,hd.g))*(1.-agTot)*smoothstep(.16,.24,satLuma)*(1.-smoothstep(.44,.58,satLuma));
   vec3 lavSeco=mix(vec3(.66,.56,.44),vec3(.54,.44,.24),smoothstep(.30,.70,n5*.6+n6*.4));
   c=mix(c,lavSeco,pertoSolo*lavAberto*.20);
  }
 }
 float ehMata=smoothstep(.0,.045,c.g-c.r)*(1.-ehAguaMat)*naoAreiaH*vA.w;
 if(ehMata>.01){
  float cr=texture(uRuido,vW*(1./26.)).r,cr2=texture(uRuido,vW*(1./9.5)).g;
  c*=mix(1.,(.60+.56*smoothstep(.22,.78,cr))*(.82+.36*cr2),ehMata);
 }
 if(agHidro>.10){
  vec3 corRio=mix(vec3(.13,.11,.075),vec3(.05,.065,.055),smoothstep(.08,.24,satLuma));
  float estouro=smoothstep(.26,.46,satLuma);
  c=mix(c,corRio,agHidro*mix(.35,.88,estouro));
 }
 vec3 accSolo=vec3(0.),accVeg=vec3(0.),accAgua=vec3(0.);
 float wS=0.,wV=0.,wA=0.,domBacia=0.,wDom=0.;
 for(int i=0;i<8;i++){
  if(i>=uMPCount)break;
  float pd=length(vRelXZ-uMPPos[i].xy);
  float pw=(1.-smoothstep(uMPPos[i].z*.35,uMPPos[i].z,pd))*uMPPos[i].w;
  if(pw>.002){
   accSolo+=uMPSolo[i]*pw*uMPPesos[i].x;wS+=pw*uMPPesos[i].x;
   accVeg+=uMPVeg[i]*pw*uMPPesos[i].z;wV+=pw*uMPPesos[i].z;
   accAgua+=uMPAgua[i]*pw*uMPPesos[i].y;wA+=pw*uMPPesos[i].y;
   if(pw>wDom){wDom=pw;domBacia=uMPBacia[i];}
  }
 }
 if(wS>.002){
  float fSo=clamp(1.-agTot-ehMata,0.,1.);
  c=mix(c,accSolo/wS,clamp(wS,0.,.85)*fSo*.55);
 }
 if(wV>.002){
  c=mix(c,accVeg/wV,clamp(wV,0.,.85)*ehMata*.45);
 }
 if(wA>.002){
  c=mix(c,accAgua/wA,clamp(wA,0.,.90)*agTot*.68);
 }
 vec3 solTint=mix(vec3(1.18,.64,.36),vec3(1.03,1.,.95),smoothstep(.02,.32,uSol.y));
 vec3 ambTint=mix(uZen.rgb,uFogCor.rgb,.55);
 vec3 col=c*(vA.x*solTint*1.06+ambTint*vLuzAmb.x*1.28)*uBrilho;
 if(agTot>.01){
  float ond1=texture(uRuido,vW*(1./18.)+uTempo*vec2(.018,.011)).r-.5;
  float ond2=texture(uRuido,vW*(1./6.5)-uTempo*vec2(.024,-.014)).g-.5;
  vec3 Nw=normalize(vec3(ond1*(.22+.06*uQualidade),1.,ond2*(.22+.06*uQualidade)));
  float fres=pow(1.-clamp(dot(Nw,vV),0.,1.),4.5);
  vec3 Rdir=reflect(-vV,Nw);
  float bri=pow(max(dot(Rdir,uSol.xyz),0.),110.+40.*uQualidade)*smoothstep(.0,.14,uSol.y)*(1.-uNuvens*.8);
  vec3 corBacia=domBacia<.5?vec3(.22,.18,.12):(domBacia<1.5?vec3(.055,.062,.054):vec3(.11,.17,.14));
  vec3 tanino=mix(c*.76,corBacia,wDom>.01?.38:.22);
  vec3 ceuAgua=mix(ambTint,uFogCor.rgb,.55)*uBrilho;
  vec3 agua=mix(tanino*(vA.x*.65+vLuzAmb.x*.55)*uBrilho,ceuAgua,.07+fres*(.28+.08*uQualidade))+solTint*bri*(1.35+.25*uQualidade)*uBrilho;
  col=mix(col,agua,agTot);
 }
 float mie=pow(max(dot(-vV,uSol.xyz),0.),5.)*smoothstep(-.02,.20,uSol.y)*(1.-uNuvens*.75);
 vec3 haze=mix(uFogCor.rgb*vec3(.92,.96,1.04),uFogCor.rgb+solTint*.32,mie);
 o=vec4(mix(col,haze,vA.y),1.);}`;

export async function criaRelevoEstado(gl, base, opc) {
  opc = opc || {};
  var usaSat = opc.sat !== false;
  var altaRes = opc.altaRes !== false;
  var toque = !!opc.toque;
  var gMalha = toque ? 32 : G;
  var r = await fetch(base + 'meta.json');
  if (!r.ok) throw new Error('não achei ' + base + 'meta.json (rode ferramentas/relevo_estado.py)');
  var meta = await r.json();
  var L = meta.lado, maxN = meta.niveis - 1, maxV = maxN + (toque ? 2 : NIV_VIRTUAL), K = opc.k || 2.0;
  var existe = new Set();
  Object.keys(meta.blocos).forEach(function (n) { meta.blocos[n].forEach(function (c) { existe.add(n + '_' + c); }); });

  var hidroBase = '../hidrografia/saida/';
  var hidroMeta = null, hidroExiste = new Set(), hidroMaxN = 0, hidroMinN = 2;
  try {
    var rh = await fetch(hidroBase + 'meta.json');
    if (rh.ok) {
      hidroMeta = await rh.json();
      hidroMaxN = hidroMeta.niveis_max || 7;
      hidroMinN = hidroMeta.niveis_min || 2;
      Object.keys(hidroMeta.blocos || {}).forEach(function (n) {
        (hidroMeta.blocos[n] || []).forEach(function (c) { hidroExiste.add(n + '_' + c); });
      });
    } else {
      console.warn('hidro meta HTTP:', rh.status, hidroBase + 'meta.json');
    }
  } catch (e) { console.warn('hidro meta err:', e && e.message); }

  var P = criaPrograma(gl, 'relevo_estado', { vs: montaVS(gMalha), fs: FS });
  gl.useProgram(P.p);
  gl.uniform1i(P.u.uAlt, UN_ALT);
  gl.uniform1i(P.u.uCorE, UN_COR);
  gl.uniform1i(P.u.uSat, UN_SAT);
  gl.uniform1i(P.u.uHidro, UN_HIDRO);
  var patchAtivo = null, patchesRegionais = [];
  var mpPos = new Float32Array(32), mpSolo = new Float32Array(24), mpAgua = new Float32Array(24);
  var mpVeg = new Float32Array(24), mpPesos = new Float32Array(24), mpBacia = new Float32Array(8);
  var maxPatches = toque ? 4 : 8;
  gl.uniform1i(P.u.uMPCount, 0);
  gl.uniform1f(P.u.uQualidade, toque ? 0.0 : 1.0);
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic'), anisoMax = aniso ? Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;

  var M = gMalha + 3, vtx = new Float32Array(M * M * 3), idx = new Uint16Array((M - 1) * (M - 1) * 6), i, j, k = 0;
  for (j = -1; j <= gMalha + 1; j++) for (i = -1; i <= gMalha + 1; i++) {
    vtx[k++] = Math.max(0, Math.min(gMalha, i)); vtx[k++] = Math.max(0, Math.min(gMalha, j)); vtx[k++] = (i < 0 || j < 0 || i > gMalha || j > gMalha) ? 1 : 0;
  }
  k = 0;
  for (j = 0; j < M - 1; j++) for (i = 0; i < M - 1; i++) {
    var a = j * M + i, b = a + 1, c = a + M, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  bufferEstatico(gl, gl.ARRAY_BUFFER, vtx); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  bufferEstatico(gl, gl.ELEMENT_ARRAY_BUFFER, idx);
  gl.bindVertexArray(null);
  var nIdx = idx.length;

  var blocos = new Map(), baixando = 0, quadro = 0, prontos = 0, falhas = 0;
  var cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(257, 257) : Object.assign(document.createElement('canvas'), { width: 257, height: 257 });
  var cx2 = cv.getContext('2d', { willReadFrequently: true });
  var cvCor = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(64, 64) : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  var cxCor = cvCor.getContext('2d', { willReadFrequently: true });

  var satMap = new Map(), baixandoSat = 0, satProntos = 0, satFalhas = 0, satVegVer = 0;
  var cvSatVeg = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  var cxSatVeg = cvSatVeg.getContext('2d', { willReadFrequently: true });
  var lumSatTmp = new Float32Array(256 * 256);
  var texSatVazio = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UN_SAT); gl.bindTexture(gl.TEXTURE_2D, texSatVazio);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([38, 52, 34, 255]));
  var hidroMap = new Map(), baixandoHidro = 0, hidroProntos = 0, hidroVer = 0;
  var CAP_HIDRO = 140, SIMULT_HIDRO = 8;
  var cvHidro = null, cxHidro = null;
  var pHidroCopia = criaPrograma(gl, 'hidro_copia', {
    vs: 'out highp vec2 vUv;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}',
    fs: 'in highp vec2 vUv;uniform sampler2D uHidro;void main(){o=texture(uHidro,vUv);}'
  });
  gl.useProgram(pHidroCopia.p);
  gl.uniform1i(pHidroCopia.u.uHidro, UN_HIDRO);
  var texHidroTmp = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UN_HIDRO);
  gl.bindTexture(gl.TEXTURE_2D, texHidroTmp);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  param(gl.LINEAR, gl.LINEAR);
  var fbHidro = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbHidro);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texHidroTmp, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  var vaoHidroVazio = gl.createVertexArray();
  var texHidroVazio = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UN_HIDRO); gl.bindTexture(gl.TEXTURE_2D, texHidroVazio);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.activeTexture(gl.TEXTURE0);

  function param(mn, mg) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mn); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mg);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  async function imagem(url) {
    var resp = await fetch(url);
    if (!resp.ok) throw new Error(url + ': HTTP ' + resp.status);
    return createImageBitmap(await resp.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  }
  async function imagemSat(urls) {
    for (var ui = 0; ui < urls.length; ui++) {
      try { return await imagem(urls[ui]); }
      catch (e) {}
    }
    throw new Error('nenhuma fonte de imagem respondeu');
  }
  function carrega(chave, n, tx, tz) {
    var bl = { n: n, tx: tx, tz: tz, pronto: false, falhou: false, uso: quadro, alt: null, rgb: null, hmin: 0, hmax: 3000, tA: null, tC: null };
    blocos.set(chave, bl); baixando++;
    var nome = n + '/' + tx + '_' + tz;
    Promise.all([imagem(base + 'h/' + nome + '.png'), imagem(base + 'c/' + nome + '.jpg')]).then(function (im) {
      cx2.clearRect(0, 0, 257, 257); cx2.drawImage(im[0], 0, 0);
      var px = cx2.getImageData(0, 0, 257, 257).data, alt = new Float32Array(257 * 257), mn = 1e9, mx = -1e9;
      for (var q = 0, p = 0; q < alt.length; q++, p += 4) {
        var h = px[p] * 256 + px[p + 1] + px[p + 2] / 256 - 32768; alt[q] = h;
        if (h < mn) mn = h; if (h > mx) mx = h;
      }
      im[0].close();
      if (!blocos.has(chave)) { im[1].close(); return; }
      cxCor.clearRect(0, 0, 64, 64); cxCor.drawImage(im[1], 0, 0, 64, 64);
      var pxC = cxCor.getImageData(0, 0, 64, 64).data, rgb = new Uint8Array(64 * 64 * 3);
      for (var q2 = 0, p2 = 0, p3 = 0; q2 < 4096; q2++, p2 += 4, p3 += 3) {
        rgb[p3] = pxC[p2]; rgb[p3 + 1] = pxC[p2 + 1]; rgb[p3 + 2] = pxC[p2 + 2];
      }
      bl.alt = alt; bl.rgb = rgb; bl.hmin = mn; bl.hmax = mx;
      bl.tA = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UN_ALT); gl.bindTexture(gl.TEXTURE_2D, bl.tA);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 257, 257, 0, gl.RED, gl.FLOAT, alt);
      param(gl.NEAREST, gl.NEAREST);
      bl.tC = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UN_COR); gl.bindTexture(gl.TEXTURE_2D, bl.tC);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im[1]); im[1].close();
      gl.generateMipmap(gl.TEXTURE_2D); param(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
      if (anisoMax > 1) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      gl.activeTexture(gl.TEXTURE0);
      bl.pronto = true; prontos++;
    }).catch(function (e) {
      bl.falhou = true; falhas++; console.warn('relevo do estado: bloco ' + nome + ' falhou —', e && e.message);
    }).finally(function () { baixando--; });
  }
  function carregaSat(chave, n, tx, tz) {
    var sb = { n: n, tx: tx, tz: tz, pronto: false, falhou: false, uso: quadro, tex: null, veg: null, luma: null };
    satMap.set(chave, sb); baixandoSat++;
    var t = L / (1 << n), x0 = -L / 2 + tx * t, z0 = -L / 2 + tz * t;
    var lon0 = x0 / meta.kx + meta.lon0, lon1 = (x0 + t) / meta.kx + meta.lon0;
    var lat1 = meta.lat0 - z0 / meta.kz, lat0 = meta.lat0 - (z0 + t) / meta.kz;
    var szS2 = n <= 2 ? 256 : 512;
    var szEsri = (n >= 8 && !toque) ? 1024 : 512;
    var bbox = lon0.toFixed(6) + ',' + lat0.toFixed(6) + ',' + lon1.toFixed(6) + ',' + lat1.toFixed(6);
    var u25 = 'https://tiles.maps.eox.at/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=s2cloudless-2025&SRS=EPSG:4326&BBOX=' + bbox + '&WIDTH=' + szS2 + '&HEIGHT=' + szS2 + '&FORMAT=image/jpeg';
    var u24 = 'https://tiles.maps.eox.at/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=s2cloudless-2024&SRS=EPSG:4326&BBOX=' + bbox + '&WIDTH=' + szS2 + '&HEIGHT=' + szS2 + '&FORMAT=image/jpeg';
    var uEsri = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=' + bbox + '&bboxSR=4326&imageSR=4326&size=' + szEsri + ',' + szEsri + '&format=jpg&f=image';
    var usaEsri = altaRes && n >= 7;
    var listaUrls = usaEsri ? [uEsri, u25, u24] : [u25, u24];
    (async function () {
      var im = await imagemSat(listaUrls);
      if (!satMap.has(chave)) { im.close(); return; }
      var pxS = null;
      if (n >= 6) {
        cxSatVeg.clearRect(0, 0, 256, 256);
        cxSatVeg.drawImage(im, 0, 0, 256, 256);
        pxS = cxSatVeg.getImageData(0, 0, 256, 256).data;
        if (usaEsri) {
          var nuvemPx = 0;
          for (var pqN = 0, ppN = 0; pqN < 65536; pqN++, ppN += 4) {
            var rn = pxS[ppN] / 255.0, gn = pxS[ppN + 1] / 255.0, bn = pxS[ppN + 2] / 255.0;
            var lumn = 0.299 * rn + 0.587 * gn + 0.114 * bn;
            if (lumn > 0.72 && (Math.max(rn, gn, bn) - Math.min(rn, gn, bn)) < 0.12) nuvemPx++;
          }
          if (nuvemPx / 65536.0 > 0.045) {
            im.close();
            im = await imagemSat([u25, u24]);
            if (!satMap.has(chave)) { im.close(); return; }
            cxSatVeg.clearRect(0, 0, 256, 256);
            cxSatVeg.drawImage(im, 0, 0, 256, 256);
            pxS = cxSatVeg.getImageData(0, 0, 256, 256).data;
          }
        }
        for (var pq = 0, pp = 0; pq < 65536; pq++, pp += 4) {
          lumSatTmp[pq] = (0.299 * pxS[pp] + 0.587 * pxS[pp + 1] + 0.114 * pxS[pp + 2]) / 255.0;
        }
        var rawFlag = new Uint8Array(128 * 128);
        var rawCanopy = new Float32Array(128 * 128);
        var veg = new Uint8Array(128 * 128);
        var lumaArr = new Uint8Array(128 * 128);
        for (var iz = 0; iz < 128; iz++) {
          var py0 = iz * 2;
          for (var ix = 0; ix < 128; ix++) {
            var px0 = ix * 2;
            var rSum = 0, gSum = 0, bSum = 0;
            for (var dy = 0; dy < 2; dy++) {
              for (var dx = 0; dx < 2; dx++) {
                var off = ((py0 + dy) * 256 + (px0 + dx)) * 4;
                rSum += pxS[off]; gSum += pxS[off + 1]; bSum += pxS[off + 2];
              }
            }
            var rr = rSum / 1020.0, gg = gSum / 1020.0, bb = bSum / 1020.0;
            var lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
            var exG = gg - Math.max(rr, bb);
            var sumW = 0, maxLumW = 0, nVerdeW = 0;
            var yA = Math.max(0, py0 - 1), yB = Math.min(255, py0 + 2), xA = Math.max(0, px0 - 1), xB = Math.min(255, px0 + 2);
            var cntW = (yB - yA + 1) * (xB - xA + 1);
            for (var wy = yA; wy <= yB; wy++) {
              for (var wx2 = xA; wx2 <= xB; wx2++) {
                var pIdxW = wy * 256 + wx2;
                var lw = lumSatTmp[pIdxW];
                sumW += lw;
                if (lw > maxLumW) maxLumW = lw;
                var oW = pIdxW * 4;
                if (pxS[oW + 1] > pxS[oW] + 2 && lw < 0.44) nVerdeW++;
              }
            }
            var meanW = sumW / cntW, madSum = 0;
            for (var wy2 = yA; wy2 <= yB; wy2++) for (var wx3 = xA; wx3 <= xB; wx3++) madSum += Math.abs(lumSatTmp[wy2 * 256 + wx3] - meanW);
            var madL = madSum / cntW;
            var ehAlga = (n >= 7) && (bb > rr + 0.008) && (gg - rr > 0.036) && (lum > 0.12) && (madL < 0.018);
            var ehRioBarro = (lum > 0.06 && lum < 0.22) && (exG < -0.004) && (rr - bb > 0.015) && (Math.abs(rr - gg) < 0.035) && (madL < 0.015);
            var ehAgua = ((bb > gg - 0.012) && (lum < 0.36) && (madL < 0.022)) || ((lum < 0.14) && (exG < 0.006) && (madL < 0.014)) || ehRioBarro;
            var ehClaro = (lum > 0.50);
            var ehAreiaSat = (rr > gg + 0.004) && (gg > bb + 0.008) && (lum > 0.22) && (madL < 0.035);
            var corVerde = Math.max(0, Math.min(1, (gg - rr - 0.004) / 0.032)) * Math.max(0, Math.min(1, (gg - bb - 0.015) / 0.042));
            var lumaOk = Math.max(0, Math.min(1, (0.39 - lum) / 0.13)) * Math.max(0, Math.min(1, (lum - 0.03) / 0.06));
            var calorOk = Math.max(0, Math.min(1, (rr - bb + 0.008) / 0.026));
            var textOk = (n >= 7) ? Math.max(0, Math.min(1, (madL - 0.007) / 0.012)) : 1.0;
            if (n >= 7 && (maxLumW > 0.52 || nVerdeW < cntW * 0.55)) textOk = 0.0;
            var canopy = (ehAgua || ehAlga || ehClaro || ehAreiaSat) ? 0.0 : corVerde * lumaOk * calorOk * textOk;
            var cIdx = iz * 128 + ix;
            rawFlag[cIdx] = ehAgua ? 2 : (ehAlga ? 1 : ((ehClaro || ehAreiaSat) ? 3 : 0));
            rawCanopy[cIdx] = canopy;
            lumaArr[cIdx] = Math.round(Math.max(0, Math.min(1, lum)) * 255);
          }
        }
        for (var iz2 = 0; iz2 < 128; iz2++) {
          for (var ix2 = 0; ix2 < 128; ix2++) {
            var idx2 = iz2 * 128 + ix2;
            var fOut = rawFlag[idx2] === 3 ? 0 : rawFlag[idx2];
            var cOut = rawCanopy[idx2];
            if (n >= 7) {
              var temAlgaViz = false, temClaroViz = false, temAguaViz = false;
              for (var ddy = -1; ddy <= 1; ddy++) {
                var ny = iz2 + ddy;
                if (ny < 0 || ny > 127) continue;
                for (var ddx = -1; ddx <= 1; ddx++) {
                  var nx = ix2 + ddx;
                  if (nx < 0 || nx > 127) continue;
                  var nIdx = ny * 128 + nx;
                  var nf = rawFlag[nIdx];
                  if (nf === 1) temAlgaViz = true;
                  else if (nf === 2) temAguaViz = true;
                  else if (nf === 3 && lumaArr[nIdx] / 255.0 > 0.56) temClaroViz = true;
                }
              }
              if (temAlgaViz) { fOut = 1; cOut = 0.0; }
              else if (temAguaViz && cOut < 0.65) { cOut = 0.0; }
              else if (temClaroViz) { if (rawFlag[idx2] === 3) fOut = 3; if (cOut < 0.65) cOut = 0.0; }
            }
            veg[idx2] = (fOut << 6) | Math.round(cOut * 63);
          }
        }
        sb.veg = veg;
        sb.luma = lumaArr;
        satVegVer++;
      }
      sb.tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + UN_SAT);
      gl.bindTexture(gl.TEXTURE_2D, sb.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      im.close();
      gl.generateMipmap(gl.TEXTURE_2D);
      param(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
      if (anisoMax > 1) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      gl.activeTexture(gl.TEXTURE0);
      sb.pronto = true; satProntos++;
    })().catch(function () {
      sb.falhou = true; satFalhas++;
    }).finally(function () { baixandoSat--; });
  }
  function carregaHidro(chave, n, tx, tz) {
    var hb = { n: n, tx: tx, tz: tz, pronto: false, falhou: false, uso: quadro, tex: null, rgba: null };
    hidroMap.set(chave, hb); baixandoHidro++;
    imagem(hidroBase + n + '/' + tx + '_' + tz + '.png').then(function (im) {
      if (!hidroMap.has(chave)) { im.close(); return; }
      hb.tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + UN_HIDRO);
      gl.bindTexture(gl.TEXTURE_2D, hb.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      im.close();
      gl.generateMipmap(gl.TEXTURE_2D);
      param(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
      if (anisoMax > 1) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);

      /* Leitura GPU -> CPU sem Canvas2D (preserva R/G/B mesmo quando A=0!) */
      var vpAnt = gl.getParameter(gl.VIEWPORT);
      var fbAnt = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbHidro);
      gl.viewport(0, 0, 128, 128);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(pHidroCopia.p);
      gl.bindVertexArray(vaoHidroVazio);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      var rgbaBuf = new Uint8Array(128 * 128 * 4);
      gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBuf);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbAnt);
      gl.viewport(vpAnt[0], vpAnt[1], vpAnt[2], vpAnt[3]);
      gl.enable(gl.DEPTH_TEST);
      hb.rgba = rgbaBuf;

      gl.activeTexture(gl.TEXTURE0);
      hb.pronto = true; hidroProntos++; hidroVer++;
    }).catch(function () {
      hb.falhou = true;
    }).finally(function () { baixandoHidro--; });
  }
  function solta() {
    if (prontos > CAP_BLOCOS) {
      var velhos = [];
      blocos.forEach(function (bl, ch) { if (bl.pronto && bl.n >= 2 && bl.uso < quadro - 2) velhos.push([bl.uso, ch]); });
      velhos.sort(function (x, y) { return x[0] - y[0]; });
      for (var q = 0; q < velhos.length && prontos > CAP_BLOCOS; q++) {
        var bl = blocos.get(velhos[q][1]);
        gl.deleteTexture(bl.tA); gl.deleteTexture(bl.tC); blocos.delete(velhos[q][1]); prontos--;
      }
    }
    if (satProntos > CAP_SAT) {
      var vSat = [];
      satMap.forEach(function (sb, ch) { if (sb.pronto && sb.n >= 2 && sb.uso < quadro - 2) vSat.push([sb.uso, ch]); });
      vSat.sort(function (x, y) { return x[0] - y[0]; });
      for (var q2 = 0; q2 < vSat.length && satProntos > CAP_SAT; q2++) {
        var sb = satMap.get(vSat[q2][1]);
        gl.deleteTexture(sb.tex); satMap.delete(vSat[q2][1]); satProntos--;
      }
    }
    if (hidroProntos > CAP_HIDRO) {
      var vHid = [];
      hidroMap.forEach(function (hb, ch) { if (hb.pronto && hb.n >= 3 && hb.uso < quadro - 2) vHid.push([hb.uso, ch]); });
      vHid.sort(function (x, y) { return x[0] - y[0]; });
      for (var q3 = 0; q3 < vHid.length && hidroProntos > CAP_HIDRO; q3++) {
        var hb = hidroMap.get(vHid[q3][1]);
        gl.deleteTexture(hb.tex); hidroMap.delete(vHid[q3][1]); hidroProntos--;
      }
    }
  }

  var tmpD = { chave: '', n: 0, tx: 0, tz: 0, off: [0, 0], passo: 4 };
  function dadoDe(n, tx, tz) {
    if (n <= maxN) { tmpD.n = n; tmpD.tx = tx; tmpD.tz = tz; tmpD.off[0] = 0; tmpD.off[1] = 0; tmpD.passo = 256 / gMalha; }
    else {
      var kk = n - maxN, m = (1 << kk) - 1, w = 256 >> kk;
      tmpD.n = maxN; tmpD.tx = tx >> kk; tmpD.tz = tz >> kk; tmpD.off[0] = (tx & m) * w; tmpD.off[1] = (tz & m) * w; tmpD.passo = (256 / gMalha) / (1 << kk);
    }
    tmpD.chave = tmpD.n + '_' + tmpD.tx + '_' + tmpD.tz;
    return tmpD;
  }
  function situacao(n, tx, tz) {
    var dd = dadoDe(n, tx, tz);
    if (!existe.has(dd.chave)) return 0;
    var bl = blocos.get(dd.chave);
    if (!bl) return 2;
    if (bl.falhou) return 0;
    return bl.pronto ? 1 : 3;
  }

  var nos = [], nNos = 0, pedidos = [], nPed = 0, pedidosSat = [], nPedSat = 0, pedidosHidro = [], nPedHidro = 0;
  var cam = { x: 0, y: 0, z: 0 }, org = { x: 0, z: 0 }, pl = new Float64Array(24), longe = 4e5;
  for (i = 0; i < MAX_NOS; i++) nos.push({ n: 0, tx: 0, tz: 0, x0: 0, z0: 0, t: 0, bl: null, ox: 0, oz: 0, passo: 4, mps: 0 });
  for (i = 0; i < 64; i++) pedidos.push({ chave: '', n: 0, tx: 0, tz: 0, prio: 0 });
  for (i = 0; i < MAX_NOS; i++) pedidosSat.push({ chave: '', n: 0, tx: 0, tz: 0, prio: 0 });
  for (i = 0; i < MAX_NOS; i++) pedidosHidro.push({ chave: '', n: 0, tx: 0, tz: 0, prio: 0 });

  function planos(vp) {
    for (var q = 0; q < 3; q++) for (var s = 0; s < 2; s++) {
      var sg = s ? -1 : 1, o = (q * 2 + s) * 4;
      pl[o] = vp[3] + sg * vp[q]; pl[o + 1] = vp[7] + sg * vp[4 + q]; pl[o + 2] = vp[11] + sg * vp[8 + q]; pl[o + 3] = vp[15] + sg * vp[12 + q];
    }
  }
  function naVista(x0, y0, z0, x1, y1, z1) {
    for (var q = 0; q < 6; q++) {
      var o = q * 4, a = pl[o], b = pl[o + 1], c = pl[o + 2];
      if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + pl[o + 3] < 0) return false;
    }
    return true;
  }
  function pede(n, tx, tz, prio) {
    var dd = dadoDe(n, tx, tz);
    for (var q = 0; q < nPed; q++) if (pedidos[q].chave === dd.chave) { if (prio < pedidos[q].prio) pedidos[q].prio = prio; return; }
    if (nPed >= pedidos.length) return;
    var p = pedidos[nPed++]; p.chave = dd.chave; p.n = dd.n; p.tx = dd.tx; p.tz = dd.tz; p.prio = prio;
  }
  function pedeSat(n, tx, tz, prio) {
    if (!usaSat) return;
    var ch = n + '_' + tx + '_' + tz;
    var ex = satMap.get(ch);
    if (ex) { if (ex.pronto) ex.uso = quadro; return; }
    for (var q = 0; q < nPedSat; q++) if (pedidosSat[q].chave === ch) { if (prio < pedidosSat[q].prio) pedidosSat[q].prio = prio; return; }
    if (nPedSat >= pedidosSat.length) return;
    var p = pedidosSat[nPedSat++]; p.chave = ch; p.n = n; p.tx = tx; p.tz = tz; p.prio = prio;
  }
  function pedeHidro(n, tx, tz, prio) {
    if (!hidroMeta) return;
    for (var an = Math.min(n, hidroMaxN); an >= hidroMinN; an--) {
      var dk = n - an, atx = tx >> dk, atz = tz >> dk;
      var ch = an + '_' + atx + '_' + atz;
      if (!hidroExiste.has(ch)) continue;
      var ex = hidroMap.get(ch);
      if (ex) { if (ex.pronto) ex.uso = quadro; return; }
      for (var q = 0; q < nPedHidro; q++) if (pedidosHidro[q].chave === ch) { if (prio < pedidosHidro[q].prio) pedidosHidro[q].prio = prio; return; }
      if (nPedHidro >= pedidosHidro.length) return;
      var p = pedidosHidro[nPedHidro++]; p.chave = ch; p.n = an; p.tx = atx; p.tz = atz; p.prio = prio;
      return;
    }
  }
  function visita(n, tx, tz) {
    var t = L / (1 << n), x0 = -L / 2 + tx * t, z0 = -L / 2 + tz * t;
    var dd = dadoDe(n, tx, tz), bl = blocos.get(dd.chave);
    if (!bl || !bl.pronto) return;
    bl.uso = quadro;
    var ox = dd.off[0], oz = dd.off[1], passo = dd.passo;
    var dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + t)), dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + t)), dy = Math.max(bl.hmin - cam.y, 0, cam.y - bl.hmax);
    var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist > longe) return;
    var dl = dist + t * 1.5, queda = dl * dl / (2 * R_TERRA);
    if (!naVista(x0 - org.x, bl.hmin - queda - t / gMalha, z0 - org.z, x0 + t - org.x, bl.hmax, z0 + t - org.z)) return;
    if (n < maxV && dist < K * t) {
      var tudo = true, q, s;
      for (q = 0; q < 4; q++) {
        s = situacao(n + 1, tx * 2 + (q & 1), tz * 2 + (q >> 1));
        if (s >= 2) { tudo = false; if (s === 2) pede(n + 1, tx * 2 + (q & 1), tz * 2 + (q >> 1), (n + 1) * 1e7 + dist); }
      }
      if (tudo) { for (q = 0; q < 4; q++) if (situacao(n + 1, tx * 2 + (q & 1), tz * 2 + (q >> 1)) === 1) visita(n + 1, tx * 2 + (q & 1), tz * 2 + (q >> 1)); return; }
    }
    if (nNos >= MAX_NOS) return;
    var no = nos[nNos++];
    no.n = n; no.tx = tx; no.tz = tz;
    no.x0 = x0; no.z0 = z0; no.t = t; no.bl = bl; no.ox = ox; no.oz = oz; no.passo = passo; no.mps = (L / (1 << bl.n)) / 256;
    var limSat = n <= 4 ? 400000 : (n === 5 ? 50000 : (n === 6 ? 28000 : (n === 7 ? 16000 : 8500)));
    var prioSat = (n >= 7 && dist < 8500) ? dist * 0.12 : (dist + n * 150);
    if (usaSat && dist < limSat) pedeSat(n, tx, tz, prioSat);
    if (hidroMeta && (dist < 180000 || n <= 4)) pedeHidro(n, tx, tz, prioSat);
  }

  var R = {
    meta: meta, nos: function () { return nNos; }, prontos: function () { return prontos; }, falhas: function () { return falhas; },
    pendentes: function () { return baixando + nPed; },
    satProntos: function () { return satProntos; },
    satPendentes: function () { return baixandoSat + nPedSat; },
    satVegVersao: function () { return satVegVer; },
    hidroVersao: function () { return hidroVer; },
    hidroPendentes: function () { return baixandoHidro + nPedHidro; },
    defineSat: function (v) { usaSat = !!v; },
    usaSat: function () { return usaSat; },
    definePatch: function (p) { patchAtivo = p && p.forca > 0.001 ? p : null; },
    patchAtivo: function () { return patchAtivo; },
    definePatchesRegionais: function (lista) { patchesRegionais = Array.isArray(lista) ? lista : []; },
    patchesRegionaisCount: function () { return patchesRegionais.length; },
    raizPronta: function () { var b = blocos.get('0_0_0'); return !!(b && b.pronto); },
    seleciona: function (pose, vp, ox, oz, distLonge) {
      quadro++; cam.x = pose.x; cam.y = pose.y; cam.z = pose.z; org.x = ox; org.z = oz; longe = distLonge;
      planos(vp); nNos = 0; nPed = 0; nPedSat = 0; nPedHidro = 0;
      if (!blocos.has('0_0_0')) carrega('0_0_0', 0, 0, 0);
      for (var q = 0; q < 4; q++) { var ch = '1_' + (q & 1) + '_' + (q >> 1); if (existe.has(ch) && !blocos.has(ch)) carrega(ch, 1, q & 1, q >> 1); }
      if (usaSat) {
        if (!satMap.has('0_0_0')) carregaSat('0_0_0', 0, 0, 0);
        for (var qs = 0; qs < 4; qs++) { var chs = '1_' + (qs & 1) + '_' + (qs >> 1); if (!satMap.has(chs) && baixandoSat < SIMULT_SAT) carregaSat(chs, 1, qs & 1, qs >> 1); }
      }
      visita(0, 0, 0);
      if (nPed > 1) pedidos.slice(0, nPed).sort(function (x, y) { return x.prio - y.prio; }).forEach(function (p, ii) { pedidos[ii] = p; });
      for (q = 0; q < nPed && baixando < SIMULT; q++) { var p = pedidos[q]; if (!blocos.has(p.chave)) carrega(p.chave, p.n, p.tx, p.tz); }
      if (usaSat) {
        if (nPedSat > 1) pedidosSat.slice(0, nPedSat).sort(function (x, y) { return x.prio - y.prio; }).forEach(function (p, ii) { pedidosSat[ii] = p; });
        for (q = 0; q < nPedSat && baixandoSat < SIMULT_SAT; q++) { var ps = pedidosSat[q]; if (!satMap.has(ps.chave)) carregaSat(ps.chave, ps.n, ps.tx, ps.tz); }
      }
      if (hidroMeta) {
        if (nPedHidro > 1) pedidosHidro.slice(0, nPedHidro).sort(function (x, y) { return x.prio - y.prio; }).forEach(function (p, ii) { pedidosHidro[ii] = p; });
        for (q = 0; q < nPedHidro && baixandoHidro < SIMULT_HIDRO; q++) { var ph = pedidosHidro[q]; if (!hidroMap.has(ph.chave)) carregaHidro(ph.chave, ph.n, ph.tx, ph.tz); }
      }
      solta();
    },
    desenha: function (Rc, gl) {
      if (!nNos) return;
      Rc.usa(P); gl.bindVertexArray(vao);
      var nMP = 0;
      function empilhaPatch(pt) {
        if (nMP >= maxPatches) return;
        var k3 = nMP * 3, k4 = nMP * 4;
        var ps = pt.solo || [0.42, 0.34, 0.24];
        var pa = pt.agua || [0.14, 0.16, 0.13];
        var pv = pt.veg || [0.18, 0.30, 0.15];
        var pp = pt.pesos || [0.6, 0.6, 0.6];
        mpPos[k4] = pt.x - org.x; mpPos[k4 + 1] = pt.z - org.z; mpPos[k4 + 2] = pt.raio || 1600; mpPos[k4 + 3] = pt.forca || 0;
        mpSolo[k3] = ps[0]; mpSolo[k3 + 1] = ps[1]; mpSolo[k3 + 2] = ps[2];
        mpAgua[k3] = pa[0]; mpAgua[k3 + 1] = pa[1]; mpAgua[k3 + 2] = pa[2];
        mpVeg[k3] = pv[0]; mpVeg[k3 + 1] = pv[1]; mpVeg[k3 + 2] = pv[2];
        mpPesos[k3] = pp[0]; mpPesos[k3 + 1] = pp[1]; mpPesos[k3 + 2] = pp[2];
        mpBacia[nMP] = pt.baciaId != null ? pt.baciaId : 0.0;
        nMP++;
      }
      if (patchAtivo) empilhaPatch(patchAtivo);
      if (patchesRegionais.length) {
        var pertoZ = [];
        for (var zi = 0; zi < patchesRegionais.length; zi++) {
          var z = patchesRegionais[zi];
          var dz = Math.hypot(z.x - cam.x, z.z - cam.z);
          if (dz < (z.raio || 1800) * 1.45 + 1200) pertoZ.push({ z: z, d: dz });
        }
        pertoZ.sort(function (a, b) { return a.d - b.d; });
        for (var pk = 0; pk < pertoZ.length && nMP < maxPatches; pk++) empilhaPatch(pertoZ[pk].z);
      }
      gl.uniform1i(P.u.uMPCount, nMP);
      gl.uniform1f(P.u.uQualidade, toque ? 0.0 : 1.0);
      if (nMP > 0) {
        gl.uniform4fv(P.u.uMPPos, mpPos);
        gl.uniform3fv(P.u.uMPSolo, mpSolo);
        gl.uniform3fv(P.u.uMPAgua, mpAgua);
        gl.uniform3fv(P.u.uMPVeg, mpVeg);
        gl.uniform3fv(P.u.uMPPesos, mpPesos);
        gl.uniform1fv(P.u.uMPBacia, mpBacia);
      }
      for (var q = 0; q < nNos; q++) {
        var no = nos[q];
        gl.activeTexture(gl.TEXTURE0 + UN_ALT); gl.bindTexture(gl.TEXTURE_2D, no.bl.tA);
        gl.activeTexture(gl.TEXTURE0 + UN_COR); gl.bindTexture(gl.TEXTURE_2D, no.bl.tC);
        var satTex = null, su0 = 0, sv0 = 0, sdu = 1, sdv = 1;
        if (usaSat) {
          for (var an = no.n; an >= 0; an--) {
            var dk = no.n - an, atx = no.tx >> dk, atz = no.tz >> dk;
            var sb = satMap.get(an + '_' + atx + '_' + atz);
            if (sb && sb.pronto && sb.tex) {
              sb.uso = quadro; satTex = sb.tex;
              var sc = 1 / (1 << dk), mk = (1 << dk) - 1;
              su0 = (no.tx & mk) * sc; sv0 = (no.tz & mk) * sc; sdu = sc; sdv = sc;
              break;
            }
          }
        }
        gl.activeTexture(gl.TEXTURE0 + UN_SAT); gl.bindTexture(gl.TEXTURE_2D, satTex || texSatVazio);
        gl.uniform1f(P.u.uTemSat, satTex ? 1.0 : 0.0);
        gl.uniform4f(P.u.uSatUv, su0, sv0, sdu, sdv);
        var hidTex = null, hu0 = 0, hv0 = 0, hdu = 1, hdv = 1;
        if (hidroMeta) {
          for (var hn = Math.min(no.n, hidroMaxN); hn >= hidroMinN; hn--) {
            var hdk = no.n - hn, htx = no.tx >> hdk, htz = no.tz >> hdk;
            var hb = hidroMap.get(hn + '_' + htx + '_' + htz);
            if (hb && hb.pronto && hb.tex) {
              hb.uso = quadro; hidTex = hb.tex;
              var hsc = 1 / (1 << hdk), hmk = (1 << hdk) - 1;
              hu0 = (no.tx & hmk) * hsc; hv0 = (no.tz & hmk) * hsc; hdu = hsc; hdv = hsc;
              break;
            }
          }
        }
        gl.activeTexture(gl.TEXTURE0 + UN_HIDRO); gl.bindTexture(gl.TEXTURE_2D, hidTex || texHidroVazio);
        gl.uniform1f(P.u.uTemHidro, hidTex ? 1.0 : 0.0);
        gl.uniform4f(P.u.uHidroUv, hu0, hv0, hdu, hdv);
        var cel = no.t / gMalha;
        gl.uniform4f(P.u.uNo, no.x0 - org.x, no.z0 - org.z, cel, Math.max(12, cel * 0.6));
        gl.uniform4f(P.u.uTx, no.ox, no.oz, no.passo, no.mps);
        gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0); Rc.conta(nIdx, 1);
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(null);
    },
    altura: function (x, z) {
      for (var n = maxN; n >= 0; n--) {
        var t = L / (1 << n), tx = Math.floor((x + L / 2) / t), tz = Math.floor((z + L / 2) / t), bl = blocos.get(n + '_' + tx + '_' + tz);
        if (!bl || !bl.pronto) continue;
        var fx = (x + L / 2 - tx * t) / t * 256, fz = (z + L / 2 - tz * t) / t * 256;
        var i0 = Math.max(0, Math.min(255, Math.floor(fx))), j0 = Math.max(0, Math.min(255, Math.floor(fz))), u = fx - i0, v = fz - j0, A = bl.alt;
        return (A[j0 * 257 + i0] * (1 - u) + A[j0 * 257 + i0 + 1] * u) * (1 - v) + (A[(j0 + 1) * 257 + i0] * (1 - u) + A[(j0 + 1) * 257 + i0 + 1] * u) * v;
      }
      return 0;
    },
    /* altura que se DESENHA em (x, z) — a malha (vértices bilinear, como altB do sombreador), não relevo.altura.
       Ver geo.js vistaQuadtree: bloco mais fino pronto e subdivisão virtual (maxV) nele. */
    vista: function (x, z) {
      return window.MundoGeo.vistaQuadtree(L, maxN, maxV - maxN, gMalha, function (n, tx, tz) {
        var bl = blocos.get(n + '_' + tx + '_' + tz); return bl && bl.pronto ? bl : null;
      }, x, z);
    },
    bioma: function (x, z) {
      for (var n = maxN; n >= 0; n--) {
        var t = L / (1 << n), tx = Math.floor((x + L / 2) / t), tz = Math.floor((z + L / 2) / t), bl = blocos.get(n + '_' + tx + '_' + tz);
        if (!bl || !bl.pronto || !bl.rgb) continue;
        var i0 = Math.max(0, Math.min(63, Math.floor((x + L / 2 - tx * t) / t * 64)));
        var j0 = Math.max(0, Math.min(63, Math.floor((z + L / 2 - tz * t) / t * 64)));
        var o = (j0 * 64 + i0) * 3;
        var rr = bl.rgb[o] / 255, gg = bl.rgb[o + 1] / 255, bb = bl.rgb[o + 2] / 255;
        var agua = Math.max(0, Math.min(1, (bb - gg - 0.025) / 0.035)) * (1 - Math.max(0, Math.min(1, (gg - 0.2) / 0.1)));
        var mata = Math.max(0, Math.min(1, (gg - rr) / 0.06)) * (1 - agua);
        return { mata: mata, lavrado: Math.max(0, 1 - mata - agua), agua: agua, r: rr, g: gg, b: bb };
      }
      return { mata: 0.4, lavrado: 0.6, agua: 0, r: 0.2, g: 0.3, b: 0.15 };
    },
    dosselSat: function (x, z) {
      for (var n = maxV; n >= 6; n--) {
        var t = L / (1 << n), tx = Math.floor((x + L / 2) / t), tz = Math.floor((z + L / 2) / t), sb = satMap.get(n + '_' + tx + '_' + tz);
        if (!sb || !sb.pronto || !sb.veg) continue;
        var i0 = Math.max(0, Math.min(127, Math.floor((x + L / 2 - tx * t) / t * 128)));
        var j0 = Math.max(0, Math.min(127, Math.floor((z + L / 2 - tz * t) / t * 128)));
        var cIdx = j0 * 128 + i0;
        var v = sb.veg[cIdx];
        var flg = v >> 6;
        return { temSat: true, canopy: (v & 63) / 63.0, alga: flg === 1, agua: flg === 2, areiaSat: flg === 3, luma: sb.luma[cIdx] / 255.0 };
      }
      return { temSat: false, canopy: 0, alga: false, agua: false, areiaSat: false, luma: 0.3 };
    },
    hidro: function (x, z) {
      if (!hidroMeta) return { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
      for (var n = hidroMaxN; n >= hidroMinN; n--) {
        var t = L / (1 << n), tx = Math.floor((x + L / 2) / t), tz = Math.floor((z + L / 2) / t), hb = hidroMap.get(n + '_' + tx + '_' + tz);
        if (!hb || !hb.pronto || !hb.rgba) continue;
        var i0 = Math.max(0, Math.min(127, Math.floor((x + L / 2 - tx * t) / t * 128)));
        var j0 = Math.max(0, Math.min(127, Math.floor((z + L / 2 - tz * t) / t * 128)));
        var o = (j0 * 128 + i0) * 4;
        return {
          temHidro: true,
          agua: hb.rgba[o] / 255.0,
          mata: hb.rgba[o + 1] / 255.0,
          areia: hb.rgba[o + 2] / 255.0,
          vereda: hb.rgba[o + 3] / 255.0
        };
      }
      return { temHidro: false, agua: 0, mata: 0, areia: 0, vereda: 0 };
    },
    paraMetros: function (lon, lat) { return [(lon - meta.lon0) * meta.kx, -(lat - meta.lat0) * meta.kz]; },
    paraGraus: function (x, z) { return [x / meta.kx + meta.lon0, meta.lat0 - z / meta.kz]; }
  };
  return R;
}
