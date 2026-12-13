/* gl/arvore.js — ESQUELETO DE ÁRVORE por código: tronco (torto ou reto), galhos curvos que se dividem em níveis,
   folhagem só nas pontas (tufos da copa3d), e peças próprias de cada espécie (vagens do ingá, raízes do apuí).
   Cada galho é uma curva de Bézier quadrática desenhada como tubo instanciado; a casca usa a MESMA textura escaneada
   dos troncos do anel perto (unidade 6, ligada por perto.js).
   Genérico e reutilizável (motor de jogo/simulador): forma = parâmetros; geraArvore() é puro (roda no Node);
   criaArvores() guarda uma lista de árvores, desenha os galhos e entrega os tufos pelo gancho tufos() da copa3d.
   Hoje o anel perto usa só para o espécime da vitrine; a mata pode passar a registrar as árvores mais próximas. */
import { criaPrograma } from './nucleo.js';
import { FOG_GLSL } from './progs_perto.js';
import { indiceVariante, variantesEsqueleto, formaVariante } from './variantes.js';

/* casca: 0 lisa manchada, 1 áspera marrom (camadas da textura do perto); 2 vagem; 3 raiz (casca lisa, mais clara); 4 fruto lenhoso (ouriço: esfera marrom) */
var CASCA_LISA = 0, CASCA_ASPERA = 1, VAGEM = 2, RAIZ = 3, OURICO = 4;
var LADOS = 12, ANEIS = 10, FLT = 16, CAP = 1600;

/**
 * Formas pelas espécies da copa3d (mesmo índice). Comprimentos em fração da altura h.
 * forq: altura da forquilha · torto: quanto o tronco entorta · nP: galhos principais [min, max] · ang: abertura (graus da vertical)
 * sobe: curva para cima (candelabro) · sinu: sinuosidade · niveis: divisões depois dos principais · filhos [min, max]
 * encurta/afina: razão filho/pai · lenP: comprimento dos principais · tufo: raio dos tufos [min, max] · pontas: tufos por ponta
 * achata: puxa os galhos para a horizontal (copa chata, guarda-chuva) · encher: nível a partir do qual põe folhagem também ao longo
 * dos galhos (copa contínua, não bolas soltas) · abre: multiplica o ângulo dos filhos · sapopema: alargamento em aletas no pé do tronco · casca · extras próprios (vagens, ouricos, raizes, aereas)
 */
export var FORMAS = [
  { nome: 'ingá', forq: 0.2, torto: 0.45, nP: [3, 4], ang: 60, sobe: 0.2, sinu: 0.55, niveis: 3, filhos: [2, 3], encurta: 0.64, afina: 0.62, lenP: 0.27, tufo: [1.2, 1.6], pontas: 3, achata: 0.35, casca: CASCA_LISA, vagens: 0.45 },
  { nome: 'castanheira', forq: 0.62, torto: 0.03, nP: [5, 6], ang: 58, sobe: 0.12, sinu: 0.3, niveis: 3, filhos: [2, 3], encurta: 0.66, afina: 0.62, lenP: 0.2, tufo: [2.3, 3.1], pontas: 3, achata: 0.85, sapopema: 0.7, casca: CASCA_ASPERA, ouricos: 0.35, encher: 1, abre: 1.5 },
  { nome: 'embaúba', forq: 0.55, torto: 0.06, nP: [3, 4], ang: 48, sobe: 1.0, sinu: 0.08, niveis: 1, filhos: [2, 3], encurta: 0.55, afina: 0.65, lenP: 0.2, tufo: [1.6, 2.0], pontas: 1, achata: 0, casca: CASCA_LISA, soPonta: true },
  { nome: 'faveira', sapopema: 0.5, forq: 0.6, torto: 0.05, nP: [4, 5], ang: 66, sobe: 0.12, sinu: 0.22, niveis: 3, filhos: [2, 3], encurta: 0.6, afina: 0.6, lenP: 0.22, tufo: [1.5, 2.0], pontas: 3, achata: 0.8, pontaSeca: 0.14, casca: CASCA_LISA },
  null, // taboca: touceiras.js
  null, // palmeira: touceiras.js
  { nome: 'louro', sapopema: 0.35, forq: 0.45, torto: 0.08, nP: [4, 5], ang: 40, sobe: 0.3, sinu: 0.22, niveis: 3, filhos: [2, 3], encurta: 0.62, afina: 0.6, lenP: 0.22, tufo: [1.3, 1.8], pontas: 3, achata: 0.2, casca: CASCA_ASPERA },
  { nome: 'apuí', forq: 0.38, torto: 0.05, nP: [5, 6], ang: 62, sobe: 0.2, sinu: 0.32, niveis: 3, filhos: [2, 3], encurta: 0.62, afina: 0.6, lenP: 0.25, tufo: [1.5, 2.1], pontas: 3, achata: 0.45, casca: CASCA_LISA, raizes: 15, aereas: 10, hospede: 0.6, sapopema: 0.3 },
  null, // 8 inajá: touceiras.js
  null, // 9 buriti: touceiras.js
  { nome: 'caimbé', forq: 0.24, torto: 0.58, nP: [3, 4], ang: 64, sobe: 0.15, sinu: 0.62, niveis: 2, filhos: [2, 3], encurta: 0.68, afina: 0.64, lenP: 0.32, tufo: [1.2, 1.7], pontas: 3, achata: 0.78, casca: CASCA_ASPERA }
];

/* 10 variantes por espécie (variantes.js): a árvore-âncora escolhe a sua pelo mesmo índice do cartão */
var ESQ_VARIANTES = FORMAS.map(function (f, i) { return f ? variantesEsqueleto(i) : null; });

function sorte(semente) {
  var a = semente >>> 0;
  return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function soma(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
function bez(p0, p1, p2, t) { var s = 1 - t; return [0, 1, 2].map(function (k) { return s * s * p0[k] + 2 * s * t * p1[k] + t * t * p2[k]; }); }
function entre(u, par) { return par[0] + (par[1] - par[0]) * u(); }
function inteiro(u, par) { return par[0] + Math.floor(u() * (par[1] - par[0] + 1)); }

/** gira v em volta do eixo (unitário) pelo ângulo a (Rodrigues) */
function gira(v, eixo, a) {
  var c = Math.cos(a), s = Math.sin(a), d = v[0] * eixo[0] + v[1] * eixo[1] + v[2] * eixo[2], x = cruz(eixo, v);
  return [0, 1, 2].map(function (k) { return v[k] * c + x[k] * s + eixo[k] * d * (1 - c); });
}
function perpendicular(d, u) { // eixo aleatório perpendicular a d
  var r = norm(cruz(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return gira(r, d, u() * Math.PI * 2);
}

/** versão leve para as árvores da mata (muitas de uma vez): um nível de galho a menos, tufos maiores, menos extras */
function versaoLeve(f) {
  var g = Object.assign({}, f);
  g.niveis = Math.max(1, f.niveis - 1); g.lenP = f.lenP * 1.12; g.tufo = [f.tufo[0] * 1.4, f.tufo[1] * 1.4];
  g.pontas = Math.min(2, f.pontas); if (g.encher !== undefined) g.encher = Math.min(g.encher, g.niveis);
  if (f.vagens) g.vagens = f.vagens * 0.5; if (f.ouricos) g.ouricos = f.ouricos * 0.5;
  if (f.raizes) g.raizes = Math.ceil(f.raizes * 0.6); if (f.aereas) g.aereas = Math.ceil(f.aereas * 0.5);
  return g;
}

/**
 * Gera uma árvore. Puro (sem GL). e.leve = versão da mata (versaoLeve).
 * @param {Object} f forma (FORMAS[i]) · @param {{h:number,dap:number,tinta:number}} e tamanho · x, y0 (chão), z · semente
 * @returns {{seg:number[][], tufos:number[][]}} seg = [p0x,p0y,p0z,r0, p1x,p1y,p1z,r1, p2x,p2y,p2z, casca+tinta, chão,0,0,0]; tufo = [x,y,z,raio]
 */
export function geraArvore(f, e, x, y0, z, semente) {
  if (e.leve) f = versaoLeve(f);
  var u = sorte(semente), seg = [], tufos = [], h = e.h, tinta = Math.min(0.98, e.tinta || 0);
  function poe(p0, p1, p2, r0, r1, casca, sap) { seg.push([p0[0], p0[1], p0[2], r0, p1[0], p1[1], p1[2], r1, p2[0], p2[1], p2[2], casca + (casca === VAGEM || casca === OURICO ? 0.5 : tinta), y0, sap || 0, 0, 0]); }

  /* tronco: do chão à forquilha, com um "S" leve se for torto */
  var hF = h * f.forq, rT = e.dap * 0.5 * (f.hospede || 1), az = u() * Math.PI * 2, lado = [Math.cos(az), 0, Math.sin(az)];
  var base = [x, y0 - 0.1, z], topo = [x + lado[0] * f.torto * hF * 0.6, y0 + hF, z + lado[2] * f.torto * hF * 0.6];
  var meio = soma(soma(base, [0, hF * 0.5, 0], 1), [Math.cos(az + 2), 0, Math.sin(az + 2)], f.torto * hF * 0.45);
  poe(base, meio, topo, rT, rT * 0.78, f.casca, f.sapopema);
  var dirT = norm([topo[0] - meio[0], topo[1] - meio[1], topo[2] - meio[2]]);

  /* galho recursivo: curva, filhos espalhados no último terço, folhagem nas pontas */
  function galho(p0, dir, len, r, nivel) {
    var lat = perpendicular(dir, u), p2 = soma(p0, dir, len);
    var p1 = soma(soma(soma(p0, dir, len * 0.5), lat, len * f.sinu * (u() - 0.3)), [0, 1, 0], len * f.sobe * 0.3);
    var r1 = r * (nivel >= f.niveis ? 0.35 : 0.72);
    poe(p0, p1, p2, r, r1, f.casca);
    if (nivel >= f.niveis) { if (!f.pontaSeca || u() >= f.pontaSeca) folhas(p0, p1, p2, len); return; }
    if (f.aereas && nivel === 0) aereas(p0, p1, p2);
    if (!f.soPonta && nivel >= (f.encher ?? f.niveis - 1)) folhas(p0, p1, p2, len, true); // enche o miolo da copa ao longo dos galhos finos
    var n = inteiro(u, f.filhos);
    for (var i = 0; i < n; i++) {
      var t = 0.55 + 0.45 * (n === 1 ? 1 : i / (n - 1)) * (0.8 + 0.2 * u()), q = bez(p0, p1, p2, t);
      var d = gira(dir, perpendicular(dir, u), (25 + u() * 25) * (f.abre || 1) * Math.PI / 180);
      d = norm([d[0], d[1] * (1 - f.achata * 0.6) + f.sobe * 0.25, d[2]]);
      galho(q, d, len * f.encurta * (0.8 + 0.4 * u()), Math.min(r1 * 1.05, r * f.afina), nivel + 1);
    }
  }
  /* folhagem: tufos ao longo do fim do galho e na ponta, puxados para fora e para cima */
  function folhas(p0, p1, p2, len, miolo) {
    var ts = f.soPonta ? [1] : miolo ? (f.encher !== undefined ? [0.45, 0.8] : [0.7]) : [0.55, 0.8, 1].slice(3 - f.pontas);
    var fora = norm([p2[0] - x, 0, p2[2] - z]);
    ts.forEach(function (t) {
      var q = bez(p0, p1, p2, t), rr = entre(u, f.tufo) * (miolo ? 0.85 : 1);
      tufos.push([q[0] + fora[0] * rr * 0.3, q[1] + rr * (f.soPonta ? 0.35 : 0.2), q[2] + fora[2] * rr * 0.3, rr]);
      if (f.vagens && !miolo && u() < f.vagens) vagens([q[0], q[1] - rr * 0.45, q[2]]);
      if (f.ouricos && !miolo && u() < f.ouricos) ouricos(q, rr);
    });
  }
  /* ingá: vagens compridas, verdes e caneladas, penduradas em cacho de 1 a 3 */
  function vagens(q) {
    var n = 1 + Math.floor(u() * 3);
    for (var i = 0; i < n; i++) {
      var L = 0.4 + u() * 0.6, a = u() * Math.PI * 2, dx = Math.cos(a) * 0.12, dz = Math.sin(a) * 0.12;
      var p0 = [q[0] + dx * 0.5, q[1] - 0.15, q[2] + dz * 0.5], p2 = [q[0] + dx * 2, q[1] - 0.15 - L, q[2] + dz * 2];
      poe(p0, soma(soma(p0, [0, -L * 0.5, 0], 1), [dx, 0, dz], 1.6), p2, 0.02, 0.026, VAGEM); // Inga edulis: 2 a 3 cm de grossura
    }
  }
  /* castanheira: ouriços (cápsula lenhosa redonda de 10 a 15 cm) presos na ponta dos galhos, por baixo da folhagem */
  function ouricos(q, rr) {
    var n = 1 + Math.floor(u() * 3);
    for (var i = 0; i < n; i++) {
      var a = u() * Math.PI * 2, d = rr * (0.3 + 0.5 * u()), R = 0.055 + u() * 0.02;
      var c = [q[0] + Math.cos(a) * d, q[1] - rr * 0.35 - u() * 0.4, q[2] + Math.sin(a) * d];
      poe([c[0], c[1] + R, c[2]], c, [c[0], c[1] - R, c[2]], R, R, OURICO);
    }
  }
  /* apuí: raízes aéreas descendo dos galhos principais até o chão */
  function aereas(p0, p1, p2) {
    var n = Math.round(f.aereas / ((f.nP[0] + f.nP[1]) * 0.5));
    for (var i = 0; i < n; i++) {
      var q = bez(p0, p1, p2, 0.3 + u() * 0.6), j = (u() - 0.5) * 0.6, k = (u() - 0.5) * 0.6, chao = [q[0] + j, y0 - 0.1, q[2] + k];
      poe(q, [q[0] + j * 0.3, (q[1] + chao[1]) * 0.5, q[2] + k * 0.3], chao, 0.02, u() < 0.3 ? 0.07 : 0.035, RAIZ); // algumas já engrossaram ao chegar no chão
    }
  }

  /* apuí: o tronco é um feixe de raízes trançadas em volta do hospedeiro */
  if (f.raizes) {
    var rr0 = e.dap * 0.5 + 0.04;
    for (var k = 0; k < f.raizes; k++) {
      var a0 = k / f.raizes * Math.PI * 2 + u() * 0.4, giro = (k % 2 ? -1 : 1) * (1.0 + u() * 1.2); // metade gira para cada lado: as raízes se cruzam (treliça)
      var p0 = [x + Math.cos(a0) * rr0 * 1.5, y0 - 0.1, z + Math.sin(a0) * rr0 * 1.5];
      var pm = [x + Math.cos(a0 + giro * 0.5) * rr0 * 1.05 + lado[0] * f.torto * hF * 0.3, y0 + hF * 0.5, z + Math.sin(a0 + giro * 0.5) * rr0 * 1.05 + lado[2] * f.torto * hF * 0.3];
      var p2 = [topo[0] + Math.cos(a0 + giro) * rr0 * 0.8, topo[1] + 0.3, topo[2] + Math.sin(a0 + giro) * rr0 * 0.8];
      poe(p0, pm, p2, 0.11 + u() * 0.08, 0.07, RAIZ);
    }
  }

  /* galhos principais saindo da forquilha, em volta do tronco */
  var nP = inteiro(u, f.nP), lenP = h * f.lenP;
  for (var i = 0; i < nP; i++) {
    var aa = i / nP * Math.PI * 2 + u() * 0.6, ab = (f.ang + (u() - 0.5) * 16) * Math.PI / 180;
    var d0 = norm([Math.sin(ab) * Math.cos(aa) + dirT[0] * 0.3, Math.cos(ab), Math.sin(ab) * Math.sin(aa) + dirT[2] * 0.3]);
    var desce = u() * hF * 0.12; // os galhos não saem todos do mesmo ponto
    galho(soma(topo, dirT, -desce), d0, lenP * (0.85 + 0.3 * u()), rT * 0.62, 0);
  }
  return { seg: seg, tufos: tufos };
}

var VS = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;layout(location=5)in vec4 iC;layout(location=6)in vec4 iD;
${FOG_GLSL}
out mediump vec3 vluz;out mediump vec3 vnev;out highp vec3 vuv;out mediump float vMusgo;flat out mediump float vTipo;flat out mediump float vTinta;
void main(){
 float t=aP.z,s=1.-t;vec3 p0=iA.xyz,p1=iB.xyz,p2=iC.xyz;
 vec3 c=s*s*p0+2.*s*t*p1+t*t*p2,tg=normalize(2.*s*(p1-p0)+2.*t*(p2-p1)+vec3(0.,1e-5,0.));
 vec3 ref=abs(tg.y)<.95?vec3(0.,1.,0.):vec3(1.,0.,0.),bx=normalize(cross(tg,ref)),bz=cross(bx,tg);
 vec3 n=normalize(bx*aP.x+bz*aP.y);float r=mix(iA.w,iB.w,t),tipo=floor(iC.w);
 if(tipo>3.5){float e=2.*t-1.;r*=sqrt(max(0.,1.-e*e));n=normalize(n*sqrt(max(0.,1.-e*e))+tg*e);} /* ouriço: o tubo vira esfera */
 if(tipo>1.5&&tipo<2.5)c.xz+=vec2(sin(uTempo*1.3+p0.x),cos(uTempo*1.1+p0.z))*.05*t*t; /* vagem balança */
 float hag=c.y-iD.x;
 if(iD.y>0.){float ang=atan(aP.y,aP.x);r*=1.+iD.y*exp(-max(0.,hag)/max(.5,iA.w*2.5))*(.55+.45*pow(abs(sin(ang*2.5+p0.x)),3.));} /* sapopema: aletas no pé do tronco */
 vec3 w=c+n*r-uOrg.xyz;
 vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam;float la=.46+.64*ndl+.32*(n.y*.5+.5);
 vluz=vec3(la*mix(mix(.40,1.48,smoothstep(0.,20.,hag)),1.35,.3)*1.8)*(tipo<1.5?mix(1.,.48,smoothstep(6.,14.,hag)):1.); /* galho dentro da copa fica na sombra das folhas: antes saía cinza-claro e brilhava entre as folhas */
 vMusgo=tipo<1.5?smoothstep(.15,.75,n.y)*.7+.5*(1.-smoothstep(.3,1.8,hag)):0.; /* musgo e líquen em cima dos galhos e no pé */
 float f=nevoaP(dist,hag);vluz*=1.-f;vnev=corNevoa(hag,-V)*f;
 float voltas=max(1.,floor(r*5.5+.5));
 vuv=vec3(atan(aP.y,aP.x)/6.2832*voltas,t*length(p2-p0)*.42,tipo>2.5?(tipo>3.5?1.:0.):min(tipo,1.));vTipo=tipo;vTinta=fract(iC.w);
 gl_Position=uVP*vec4(w,1.);}`;

var FS = `
precision mediump sampler2DArray;
in mediump vec3 vluz;in mediump vec3 vnev;in highp vec3 vuv;in mediump float vMusgo;flat in mediump float vTipo;flat in mediump float vTinta;
uniform sampler2DArray uCasca;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
void main(){
 vec3 alb;
 if(vTipo>1.5&&vTipo<2.5){ /* vagem: verde, caneladas no comprimento */
  float can=.75+.25*abs(sin(vuv.x*6.2832*5.));alb=vec3(.085,.13,.035)*can;
 }else{
  vec4 tx=texture(uCasca,vuv);alb=tx.rgb*tx.rgb;alb=mix(alb,vec3(dot(alb,vec3(.3,.5,.2))),vuv.z<.5?.62:.45)*mix(vec3(.50,.50,.48),vec3(.64,.54,.44),vTinta); /* a textura escaneada é bege: puxa para cinza */
  float liq=smoothstep(.5,.75,texture(uCasca,vec3(vuv.xy*.31+.37,vuv.z)).g)*.55; /* manchas de líquen claro (a casca em outra escala serve de máscara) */
  alb=mix(alb,vec3(.30,.32,.27)*(.7+.6*tx.g),liq*(1.-vMusgo));alb=mix(alb,vec3(.035,.07,.02)*(.7+.6*tx.g),min(1.,vMusgo)*tx.a*.8);
  if(vTipo>3.5)alb=tx.rgb*tx.rgb*vec3(.55,.36,.20); /* ouriço: marrom de madeira */
  else if(vTipo>2.5)alb*=1.15; /* raiz de apuí: mais clara que o hospedeiro */
 }
 tom(alb*vluz+vnev);}`;

/** malha do tubo: aP = (cos, sin, t) */
function tubo() {
  var pos = [], idx = [], i, j;
  for (j = 0; j <= ANEIS; j++) for (i = 0; i <= LADOS; i++) { var a = i / LADOS * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), j / ANEIS); }
  for (j = 0; j < ANEIS; j++) for (i = 0; i < LADOS; i++) {
    var q = j * (LADOS + 1) + i; idx.push(q, q + 1, q + LADOS + 2, q, q + LADOS + 2, q + LADOS + 1);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

/**
 * Camada de árvores com esqueleto. ctx.campo (chao); ctx.raio() opcional = até onde desenhar as árvores da mata (m).
 * Gancho de cena + tufos() para a copa3d + empurra() para a colisão.
 * adiciona(especie, e, x, z, semente[, vaga]): e = { h, dap, tinta }; devolve { meioCopa } (m sobre o chão) ou false.
 *   vaga < 0 (padrão, ex.: espécime da vitrine) = sempre desenhada; vaga >= 0 = árvore de uma célula do anel perto (some longe).
 * porVaga(vaga, lista): troca as árvores daquela vaga (a célula foi regerada); lista = [{ esp, e, x, z, semente }].
 */
export function criaArvores(gl, ctx) {
  var campo = ctx.campo, P = null, vao = null, bi = null, nIdx = 0, arvores = [], nSeg = 0, sujo = false, vistas = '', relogio = 0;
  var raio = ctx.raio || function () { return 48; };
  var estado = { arvores: 0, galhos: 0, tufos: 0, erro: null, ligado: true };
  var inst = new Float32Array(CAP * FLT);
  try {
    P = criaPrograma(gl, 'arvore', { vs: VS, fs: FS });
    gl.useProgram(P.p); if (P.u.uCasca) gl.uniform1i(P.u.uCasca, 6); // textura de casca do anel perto
    var m = tubo();
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bv); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    for (var l = 0; l < 4; l++) { gl.enableVertexAttribArray(3 + l); gl.vertexAttribPointer(3 + l, 4, gl.FLOAT, false, FLT * 4, l * 16); gl.vertexAttribDivisor(3 + l, 1); }
    var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null); nIdx = m.idx.length;
  } catch (e) { estado.erro = e.message; P = null; console.error('árvores:', e); }

  function chao(x, z) { return campo.chao ? campo.chao(x, z) : campo.altura(x, z); }
  function adiciona(esp, e0, x, z, semente, vaga) {
    if (!FORMAS[esp]) return false;
    var v = ESQ_VARIANTES[esp][indiceVariante(x, z)], f = formaVariante(FORMAS[esp], v), e = Object.assign({}, e0, { h: e0.h * v.alt });
    var y0 = chao(x, z), g = geraArvore(f, e, x, y0, z, semente || 1), soma = 0;
    g.tufos.forEach(function (t) { soma += t[1]; });
    arvores.push({ esp: esp, x: x, z: z, y0: y0, r: e.dap * 0.5, seg: g.seg, tufos: g.tufos, vaga: vaga === undefined ? -1 : vaga, vista: vaga === undefined || vaga < 0 });
    sujo = true;
    return { meioCopa: g.tufos.length ? soma / g.tufos.length - y0 : e.h * 0.7 }; // altura média da folhagem sobre o chão
  }
  function sobe() {
    nSeg = 0;
    arvores.forEach(function (a) { if (a.vista) a.seg.forEach(function (s) { if (nSeg < CAP) inst.set(s, nSeg++ * FLT); }); });
    gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, nSeg * FLT));
    estado.galhos = nSeg; estado.arvores = arvores.length; estado.tufos = arvores.reduce(function (t, a) { return t + a.tufos.length; }, 0);
    sujo = false;
  }

  return {
    estado: estado,
    adiciona: adiciona,
    /** resumo das árvores registradas (para teste e para a câmera) */
    lista: function () { return arvores.map(function (a) { return { esp: a.esp, x: a.x, z: a.z, y0: a.y0, vaga: a.vaga, vista: a.vista, tufos: a.tufos.length }; }); },
    porVaga: function (vaga, lista) {
      var antes = arvores.length;
      arvores = arvores.filter(function (a) { return a.vaga !== vaga; });
      lista.forEach(function (q) { adiciona(q.esp, q.e, q.x, q.z, q.semente, vaga); });
      if (arvores.length !== antes || lista.length) { vistas = ''; sujo = true; }
    },
    /** tufos de folhagem para a copa3d (mesmo formato de touceiras.tufos) */
    tufos: function (px, pz, R, out, n, max) {
      for (var a = 0; a < arvores.length; a++) {
        var A = arvores[a]; if (!A.vista) continue;
        for (var k = 0; k < A.tufos.length && n < max; k++) {
          var t = A.tufos[k]; if (Math.hypot(t[0] - px, t[2] - pz) > R) continue;
          var o = n * 12, hh = Math.sin(k * 12.9898 + a * 78.233) * 43758.5453; hh -= Math.floor(hh);
          out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2]; out[o + 3] = t[3];
          out[o + 4] = hh * 6.2832; out[o + 5] = 0.85 + 0.3 * hh; out[o + 6] = hh * 2 - 1; out[o + 7] = 0;
          out[o + 8] = A.y0; out[o + 9] = A.x; out[o + 10] = A.z; out[o + 11] = A.esp + 1; n++;
        }
      }
      return n;
    },
    /** colisão com o pé de cada árvore */
    empurra: function (x, z, folga) {
      for (var a = 0; a < arvores.length; a++) {
        var A = arvores[a], dx = x - A.x, dz = z - A.z, rr = A.r * 1.5 + folga, d2 = dx * dx + dz * dz;
        if (!A.vista) continue;
        if (d2 < rr * rr && d2 > 1e-8) { var d = Math.sqrt(d2); x = A.x + dx / d * rr; z = A.z + dz / d * rr; }
      }
      return [x, z];
    },
    /* a cada ~0,3 s: quais árvores da mata estão perto o bastante para desenhar (as de longe ficam com a camada média) */
    atualiza: function (dt, pose) {
      relogio -= dt || 0;
      if (pose && (relogio <= 0 || sujo)) {
        relogio = 0.3; var R = raio(), R2 = R * R, ass = '';
        for (var a = 0; a < arvores.length; a++) {
          var A = arvores[a], dx = A.x - pose.x, dz = A.z - pose.z;
          A.vista = A.vaga < 0 || dx * dx + dz * dz < R2; ass += A.vista ? '1' : '0';
        }
        if (ass !== vistas) { vistas = ass; sujo = true; }
      }
      if (P && sujo) sobe();
    },
    desenha: function (R, gl) {
      if (!P || !estado.ligado || !nSeg || !R.vis.flora) return;
      R.usa(P); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(vao); gl.drawElementsInstanced(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0, nSeg);
      R.conta(nIdx, nSeg); gl.bindVertexArray(null);
    }
  };
}
