/* gl/sub_bosque.js — sub-bosque ESCANEADO (Poly Haven, CC0) em volta da câmera, dentro do mundo de 4 km.
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) }. Opaco, desenhado antes do céu.
   - Células de 4 m num raio de 46 m; cada célula sorteia plantas pela classe do chão (mata, vereda, lavrado) e pela semente
     da coordenada: o mesmo lugar dá sempre as mesmas plantas.
   - 3 níveis de detalhe por distância (modelo_l0/1/2.bin); orçamento de triângulos por qualidade, de perto para longe.
   - Luz igual à do anel perto (manchas de sol do mesmo mapa uLuzV, névoa de mata, tom ACES): as duas coisas se misturam.
   - Regra do projeto: nada aparece a menos de 40 m — a borda entra por dither entre 38 e 46 m.
   - Em área queimada (máscara) o sub-bosque some: o chão de cinza continua sendo do anel perto. */
import { criaPrograma } from './nucleo.js';
import { FOG_GLSL, FOGO_GLSL, IGN_FS } from './progs_perto.js';

var CEL = 4, RAIO = 46, LOD_D = [6, 16], AGL_MAX = 70;
var ORC_TRIS = { 3: 450000, 2: 60000, 1: 40000 }; // 2 = tablet: era 200 mil e 23-25 desenhos, o maior peso da cena no Mali-G72 (medido 08/12)
var BASE = new URL('../../../mundo/plantas_reais/', import.meta.url).href;

/* espécie: arquivo, escala [min,max], quantas por célula de 16 m² em cada classe [mata, lavrado, vereda] */
var ESPECIES = [
  { id: 'fern_02', esc: [1.6, 3.2], dens: [3.2, 0, 2.5] },
  { id: 'calathea_orbifolia_01', esc: [1.8, 3.0], dens: [1.6, 0, 1.6] },
  { id: 'anthurium_botany_01', esc: [1.8, 3.0], dens: [0.5, 0, 0.3], lodMin: 1, soPC: true },
  { id: 'shrub_03', esc: [1.6, 2.8], dens: [1.0, 0.05, 1.2] },
  { id: 'shrub_02', esc: [1.2, 2.0], dens: [0.35, 0, 0.2], lodMin: 1, soPC: true },
  { id: 'pachira_aquatica_01', esc: [1.8, 3.4], dens: [0.35, 0, 0.15], lodMin: 1, soPC: true },
  { id: 'weed_plant_02', esc: [2.0, 4.0], dens: [2.0, 0.08, 1.5] }, // lavrado: o capim (capim_campo.js) cobre o chão; erva larga ali destoava
  { id: 'dry_branches_medium_01', esc: [1.0, 1.6], dens: [0.8, 0.04, 0.2] },
  { id: 'shrub_04', esc: [1.5, 2.5], dens: [0.4, 0.12, 0.3], lodMin: 1 },
  { id: 'single_root', esc: [1.2, 2.0], dens: [0.25, 0, 0.05], lodMin: 1, soPC: true },
  { id: 'tree_stump_02', esc: [0.7, 1.1], dens: [0.05, 0.01, 0], soPC: true },
  { id: 'dead_tree_trunk_02', esc: [1.0, 1.6], dens: [0.05, 0, 0], lodMin: 1, soPC: true },
  { id: 'root_cluster_01', esc: [0.5, 0.8], dens: [0, 0, 0] } // desligado: o modelo sai bugado (bolha), rever depois
];

var VS = `
#define SOL uSol.xyz
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec2 aU;
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB;
uniform highp sampler2D uLuzV;uniform float uDmax;
${FOG_GLSL}
${FOGO_GLSL}
vec2 gira(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
vec2 projSol(vec3 wa,float h){return wa.xz+SOL.xz*(max(0.,18.-h)/SOL.y);}
vec2 snapAbs(){return floor((uCam.xz+uOrg.xz)/16.)*16.;}
out highp vec2 vuv;out mediump vec2 vfk;out mediump vec3 vcor;out mediump vec3 vad;out mediump vec3 vnev;out mediump float vSol;out mediump float vD;
out highp vec3 vW;out mediump vec3 vN;
void main(){
 vec3 p=aP*iA.w;p.xz=gira(p.xz,iB.x);vec3 n=normalize(aN);n.xz=gira(n.xz,iB.x);
 vec3 wa=iA.xyz+p;float hag=wa.y-iA.y;
 float ph=mod(wa.x*2.+wa.z*3.,6.28318);float b=sin(uTempo*1.3+ph)*.5+sin(uTempo*2.7+ph*2.1)*.25;
 wa+=vec3(b,b*.4,b*.7)*.012*hag*hag; /* só as pontas mexem com o vento */
 {vec2 dc=wa.xz-(uCam.xz+uOrg.xz);float dd=length(dc),pc=(1.-smoothstep(.3,1.3,dd))*smoothstep(-.5,.6,uCam.y+uOrg.y-wa.y)*min(hag*.9,1.2); /* o corpo passa: a planta cede para o lado e baixa um pouco */
  wa.xz+=dc/max(dd,.05)*pc*.6;wa.y-=pc*.25*hag;}
 vec3 w=wa-uOrg.xyz;vec3 V=uCam.xyz-w;float dist=length(V);V/=max(dist,.001);
 float fq,br;fogo(iA.xyz,fq,br);
 vec2 sp=projSol(wa,hag)+vec2(sin(uTempo*.18),cos(uTempo*.14))*.6;
 float solM=mix(textureLod(uLuzV,sp/64.+.5,0.).r,.42,max(uNuvens*.92,1.-uLuzCam));
 if(dot(n,V)<0.)n=-n;
 float ndl=max(dot(n,SOL),0.)*(1.-uNuvens*.85)*uLuzCam;float topo=n.y*.5+.5;
 float tr=max(-n.y,0.)*.48+pow(max(dot(-V,SOL),1e-4),3.2)*.82;
 vec3 amb=vec3(.56,.78,.72)*(.32+.64*topo*topo);
 vec3 dirL=vec3(1.02,.98,.72)*ndl+vec3(.38,.68,.16)*tr*.5*(.35+.65*solM)*(1.-uNuvens*.7); /* contraluz: verde fundo, só onde o sol entra */
 float k=iB.y*luzAlt(hag+1.5);
 vcor=mix(vec3(.80,.97,1.0),vec3(1.10,1.0,.80),iB.z)*(amb+dirL)*k*2.6;
 vec3 H=normalize(SOL+V);float espSol=pow(max(dot(n,H),1e-4),40.)*.4;
 float f=nevoaP(dist,hag);vcor*=1.-f;vad=vec3(1.06,1.02,.82)*espSol*k*(1.-f)*.6;
 vnev=corNevoa(hag,-V)*f;vSol=solM;vfk=(sp-snapAbs())*.375;
 vD=length(w.xz-uCam.xz);vW=w;vN=n;vuv=aU;
 gl_Position=fq<.5?uVP*vec4(w,1.):vec4(2.,2.,2.,1.);}`;
var FS = IGN_FS + `
in highp vec2 vuv;in mediump vec2 vfk;in mediump vec3 vcor;in mediump vec3 vad;in mediump vec3 vnev;in mediump float vSol;in mediump float vD;
in highp vec3 vW;in mediump vec3 vN;
uniform sampler2D uDif;uniform sampler2D uNor;uniform mediump float uCorte;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt); /* luar: sem cor, azulado */c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);vec3 r=sqrt(c);if(uLente>.5){float l=dot(r,vec3(.3,.55,.15));if(uLente<1.5){float vg=clamp((r.g-r.r*.92)*4.5,0.,1.);r=mix(vec3(l*.75),vec3(.88,.15,.28)*(.5+.8*l),vg);}else if(uLente<2.5){r=vec3(l*.42+.04);}else{r=mix(vec3(l*.4,.55*l+.05,.4*l),vec3(.92,.38,.16),clamp((r.r-r.g)*3.,0.,1.));}}o=vec4(r,1.);}
float flecks(vec2 uv){vec4 f=fract(vec4(uv,uv.x-2.*uv.y,2.*uv.x+uv.y))-.5;vec4 g=1.-4.*f*f;return smoothstep(.30,.76,g.x*g.y*.62+g.z*g.w*.52);}
void main(){
 vec4 d=texture(uDif,vuv);if(d.a<uCorte)discard;
 if(ign()<smoothstep(38.,46.,vD))discard; /* entra pela borda sem estalo */
 vec3 N=normalize(vN);vec3 dp1=dFdx(vW),dp2=dFdy(vW);vec2 du1=dFdx(vuv),du2=dFdy(vuv);
 vec3 T=dp1*du2.y-dp2*du1.y;float tl=length(T);
 float relevo=1.;
 if(tl>1e-6){T/=tl;vec3 B=normalize(cross(N,T));vec3 tn=texture(uNor,vuv).xyz*2.-1.;vec3 Nn=normalize(T*tn.x+B*tn.y+N*tn.z);relevo=.65+.35*clamp(dot(Nn,N)+(Nn.y-N.y)*.8,0.,1.4);}
 vec3 c=d.rgb*d.rgb;
 float fk=flecks(vfk);float sol=vSol*mix(.42,1.,fk);
 vec3 solC=mix(vec3(.46,.58,.56),vec3(2.12,2.02,1.48),sol*sol);
 tom(c*vcor*solC*relevo+vad*mix(.7,1.3,sol)+vnev);}`;

function hash(x, z, k) { var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/* relevo plano (0,5 0,5 1): sem mapa de relevo a folha fica com a normal do vértice (antes ligava a cor no lugar = luz errada) */
var texNormalPlano = null;
function normalPlano(gl) {
  if (texNormalPlano) return texNormalPlano;
  texNormalPlano = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texNormalPlano);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); // sem mip: com o filtro padrão a textura ficaria incompleta (preta)
  return texNormalPlano;
}

async function textura(gl, url) {
  var r = await fetch(url); if (!r.ok) throw new Error('textura ' + url + ': HTTP ' + r.status);
  var img = await createImageBitmap(await r.blob());
  // unidade própria (14): sem isso a textura nova toma o lugar da que estiver ativa — era a cor do terreno (unidade 0), que virou um normal map roxo.
  // A 12 é da sombra das nuvens (nuvens.js) e não pode ser usada aqui: o chão passava a ler a folha como sombra
  gl.activeTexture(gl.TEXTURE14);
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return t;
}

/* opc.semNormal: não baixa o mapa de relevo (arvores_scan não usa; no tablet economiza MB). opc.lodMin: não baixa os níveis
   mais pesados que esse (o lugar fica vazio e nunca é escolhido). Pelo Tailscale em relay o tablet baixa devagar: 42 MB não abriam */
export async function carregaEspecie(gl, esp, opc) { // também usada por arvores_scan.js
  opc = opc || {};
  var base = BASE + esp.id + '/';
  var info = await (await fetch(base + 'modelo.json')).json();
  var mats = {};
  for (var nm in info.materiais) {
    var m = info.materiais[nm];
    mats[nm] = { d: await textura(gl, base + m.diff), n: m.nor && !opc.semNormal ? await textura(gl, base + m.nor) : null, corte: m.alfa === 'MASK' ? m.corte : m.alfa === 'BLEND' ? 0.4 : 0.02 };
  }
  var lods = [];
  for (var l = 0; l < info.lods.length; l++) {
    var L = info.lods[l];
    if (l < (opc.lodMin || 0) && l < info.lods.length - 1) { lods.push({ vao: null, bi: null, variantes: L.variantes, tris: L.variantes.map(function () { return 1e9; }), inst: L.variantes.map(function () { return []; }), ini: [], n: [] }); continue; }
    var buf = await (await fetch(base + 'modelo_l' + l + '.bin')).arrayBuffer(), nv = L.nVert, o = 0;
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    var bv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bv); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, 0, nv * 24), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); o = nv * 12;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 4, o); o += nv * 4;
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, o); o += nv * 8;
    var bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(4, 1);
    var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(buf, o, L.nIdx * 4), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    // uma lista de instâncias por variante; o buffer de instâncias é dividido em trechos por variante
    var tris = L.variantes.map(function (v) { return v.faixas.reduce(function (s, f) { return s + f.n / 3; }, 0); });
    lods.push({ vao: vao, bi: bi, variantes: L.variantes, tris: tris, inst: L.variantes.map(function () { return []; }), ini: [], n: [] });
  }
  return { esp: esp, mats: mats, lods: lods, nVar: info.lods[0].variantes.length };
}

import { naClareira } from './vitrine.js';

export function criaSubBosque(gl, ctx) {
  var campo = ctx.campo, nivel = ctx.nivel || 2, especies = [], pronto = false, celAnt = null, P = null;
  var estado = { plantas: 0, tris: 0, erro: null, ligado: true };
  try {
    P = criaPrograma(gl, 'sub_bosque', { vs: VS, fs: FS });
    gl.useProgram(P.p); gl.uniform1i(P.u.uLuzV, 8); gl.uniform1i(P.u.uDif, 14); gl.uniform1i(P.u.uNor, 15);
    if (P.u.uMask) gl.uniform1i(P.u.uMask, 1); if (P.u.uTempoT) gl.uniform1i(P.u.uTempoT, 3);
  } catch (e) { estado.erro = e.message; console.error('sub-bosque:', e); }
  var leve = (ctx.nivel || 2) <= 2, LOD_MIN_LEVE = 1;
  var lista0 = ESPECIES.filter(function (e) { return Math.max.apply(null, e.dens) > 0 && !(e.soPC && (ctx.nivel || 2) <= 2); }); // tablet: só as espécies que mais cobrem (cada espécie = 1 a 3 desenhos)
  if (P) Promise.all(lista0.map(function (e) { return carregaEspecie(gl, e, { semNormal: leve, lodMin: leve ? LOD_MIN_LEVE : 0 }); }))
    .then(function (lista) { especies = lista; pronto = true; celAnt = null; })
    .catch(function (e) { estado.erro = e.message; console.error('sub-bosque:', e); });

  function classeIdx(x, z) {
    if (!campo.dentro(x, z) || campo.agua(x, z) > 0.4) return -1;
    if (campo.queimada(x, z) > 0.5) return -1;
    var c = campo.classe(x, z);
    if (c === 0) return 0; if (c === 1) return 1; if (c === 2) return 2; return -1;
  }

  function monta(cx, cz, pose) {
    especies.forEach(function (s) { s.lods.forEach(function (l) { l.inst.forEach(function (a) { a.length = 0; }); }); });
    var lista = [], r = Math.ceil(RAIO / CEL), i, j, k, q;
    for (j = -r; j <= r; j++) for (i = -r; i <= r; i++) {
      var gx = cx + i, gz = cz + j, x0 = gx * CEL, z0 = gz * CEL, mx = x0 + CEL / 2, mz = z0 + CEL / 2;
      var dc = Math.hypot(mx - pose.x, mz - pose.z); if (dc > RAIO + CEL) continue;
      var cl = classeIdx(mx, mz); if (cl < 0) continue;
      for (k = 0; k < especies.length; k++) {
        var s = especies[k], dens = s.esp.dens[cl]; if (!dens) continue;
        var n = Math.floor(dens) + (hash(gx, gz, k * 7 + 1) < dens % 1 ? 1 : 0);
        for (q = 0; q < n; q++) {
          var x = x0 + hash(gx, gz, k * 131 + q * 17 + 3) * CEL, z = z0 + hash(gx, gz, k * 131 + q * 17 + 5) * CEL;
          var d = Math.hypot(x - pose.x, z - pose.z); if (d > RAIO) continue;
          if (cl !== classeIdx(x, z) || naClareira(ctx.vitrine, x, z)) continue; // vitrine: clareira limpa em volta do espécime
          lista.push({ d: d, s: s, x: x, z: z, h: hash(gx, gz, k * 131 + q * 17 + 9), v: Math.floor(hash(gx, gz, k * 131 + q * 17 + 11) * s.nVar) });
        }
      }
    }
    lista.sort(function (a, b) { return a.d - b.d; });
    var orc = ORC_TRIS[nivel] || ORC_TRIS[2], tris = 0, cont = 0;
    for (i = 0; i < lista.length; i++) {
      var it = lista[i], lv = Math.max(it.s.esp.lodMin || 0, leve ? LOD_MIN_LEVE : 0, it.d < LOD_D[0] ? 0 : it.d < LOD_D[1] ? 1 : 2), L = it.s.lods[lv], t = L.tris[it.v];
      if (tris + t > orc) continue; // orçamento: os de longe mais pesados ficam de fora
      tris += t; cont++;
      var e = it.s.esp.esc, esc = e[0] + (e[1] - e[0]) * it.h, y = campo.chao(it.x, it.z) - 0.03;
      L.inst[it.v].push(it.x, y, it.z, esc, it.h * 6.283, 0.85 + 0.3 * hash(it.x * 10, it.z * 10, 3), hash(it.x * 7, it.z * 7, 5), 0);
    }
    especies.forEach(function (s) {
      s.lods.forEach(function (L) {
        if (!L.bi) return;
        var tot = 0; L.inst.forEach(function (a) { tot += a.length; });
        var arr = new Float32Array(tot), o = 0;
        L.inst.forEach(function (a, v) { L.ini[v] = o / 8; L.n[v] = a.length / 8; arr.set(a, o); o += a.length; });
        gl.bindBuffer(gl.ARRAY_BUFFER, L.bi); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      });
    });
    estado.plantas = cont; estado.tris = Math.round(tris);
  }

  return {
    estado: estado,
    atualiza: function (dt, pose, agl) {
      if (!pronto || !estado.ligado) return;
      var cx = Math.floor(pose.x / CEL), cz = Math.floor(pose.z / CEL), ch = cx + ',' + cz;
      if (agl > AGL_MAX) { celAnt = null; estado.plantas = 0; return; }
      if (ch !== celAnt) { celAnt = ch; monta(cx, cz, pose); }
    },
    desenha: function (R, gl) {
      if (!pronto || !estado.ligado || !estado.plantas || !R.vis.flora) return;
      R.usa(P); gl.disable(gl.CULL_FACE);
      for (var k = 0; k < especies.length; k++) {
        var s = especies[k];
        for (var l = 0; l < s.lods.length; l++) {
          var L = s.lods[l];
          if (!L.vao) continue;
          gl.bindVertexArray(L.vao);
          for (var v = 0; v < L.variantes.length; v++) {
            var n = L.n[v]; if (!n) continue;
            var off = L.ini[v] * 32;
            gl.bindBuffer(gl.ARRAY_BUFFER, L.bi);
            gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, off); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, off + 16);
            var fx = L.variantes[v].faixas;
            for (var f = 0; f < fx.length; f++) {
              var mt = s.mats[fx[f].material];
              gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, mt.d);
              gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, mt.n || normalPlano(gl));
              gl.uniform1f(P.u.uCorte, mt.corte);
              gl.drawElementsInstanced(gl.TRIANGLES, fx[f].n, gl.UNSIGNED_INT, fx[f].ini * 4, n);
              R.conta(fx[f].n, n);
            }
          }
        }
      }
      gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0); // quem vem depois supõe a unidade 0 ativa
    }
  };
}
