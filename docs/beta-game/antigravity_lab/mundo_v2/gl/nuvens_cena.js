/* gl/nuvens.js — nuvens com volume (cúmulos) e cortinas de chuva vistas de longe.
   Cada nuvem é um cacho de "bolhas": quadros virados para a câmera que o fragmento desenha como esfera
   (espessura da corda, luz do sol pelo normal, base chata, borda roída pelo ruído). Ordenadas de trás
   para a frente a cada 0,3 s; o vento arrasta tudo por um uniforme (sem refazer buffer por quadro).
   O campo é determinístico: grade de células de CEL m no referencial do ar; cada célula tem ou não uma
   nuvem conforme a cobertura (U.nuvensBaixas, ou U.nuvens). Com chuva, parte delas vira nuvem de
   chuva: mais alta, escura por baixo, com uma cortina cinza até o chão.
   Entradas em U (ceu_real.js): nuvens, nuvensBaixas, chuvaMmH, pancadas (0..1), ventoNuvem [vx, vz] m/s.
   Desenhado depois do céu, com teste de profundidade (o relevo esconde) e sem escrever profundidade.
   Também faz a SOMBRA das nuvens: um mapa 128 x 128 visto de cima (unidade 12) que o chão e as plantas leem
   no vértice (sombraN, nucleo.js); o anel perto usa um valor só, a sombra em cima da câmera (U.luzCam). */
import { criaPrograma } from './nucleo.js';
import { escolheGenero, formaNuvem, altocumulo, ALTO_AC } from './generos_nuvem.js';

var CEL = 1400;               // m: lado da célula de uma nuvem
var BASE_SOBRE_CHAO = 1000;   // m: base dos cúmulos sem dado de umidade (com dado: fórmula de Espy, generos_nuvem.js)
var CEL_AC = 2600;            // m: célula das placas de altocúmulo (camada média)
var REORDENA_S = 0.3;         // s entre ordenações
var VENTO_PADRAO = [-5, 1.5]; // m/s: alísio de leste-nordeste empurra para oés-sudoeste
var POR_NIVEL = { 3: { raio: 8500, bolhas: 15, max: 2200 }, 2: { raio: 7000, bolhas: 9, max: 900 }, 1: { raio: 5500, bolhas: 5, max: 400 } };
var F_INST = 8;               // floats por bolha
var SOMBRA_N = 128, SOMBRA_LADO = 12000; // mapa de sombra das nuvens: 128 x 128 texels cobrindo 12 km (~94 m por texel)
var SOMBRA_FORCA = 0.85;      // quanto da luz direta a sombra tira (o céu ainda ilumina)
var UNIDADE_SOMBRA = 12;      // = UNIDADES.uSombraN (nucleo.js)

var VS = `
layout(location=0)in vec2 aQ;layout(location=1)in vec4 iP;layout(location=2)in vec4 iB;
uniform highp vec2 uDeriva;uniform highp float uRaioCampo;
out highp vec2 vQ;out highp vec2 vRu;
out mediump vec4 vS;  /* sol: dot com direita, cima, vista; altura do centro sobre a base (em raios) */
out mediump vec4 vG;  /* cima.y, vista.y, névoa do ar, alfa geral */
out mediump vec2 vChove;
void main(){
 highp vec3 c=vec3(iP.x+uDeriva.x,iP.y,iP.z+uDeriva.y)-uOrg.xyz;
 highp vec3 rel=c-uCam.xyz;highp float d=max(length(rel),1.);
 vec3 V=rel/d;
 vec3 Rt=cross(V,vec3(0.,1.,0.));float lr=length(Rt);Rt=lr>.02?Rt/lr:uR.xyz/max(length(uR.xyz),1e-4);
 vec3 Up=cross(Rt,V);
 float r=iP.w;
 float ach=iB.w>.01?iB.w:1.; /* achatamento da bolha (estrato, bigorna, carneirinho): só no eixo vertical do mundo */
 vec3 w=c+(Rt*aQ.x+Up*aQ.y*mix(1.,ach,abs(Up.y)))*r*1.08;
 vQ=aQ*1.08;
 vRu=(iP.xz+aQ*max(r,320.))/650.+iB.y*7.31+uTempo*vec2(.0021,.0013); /* bolha pequena (farrapo, carneirinho) também tem borda roída */
 vS=vec4(dot(Rt,uSol.xyz),dot(Up,uSol.xyz),dot(V,uSol.xyz),(c.y-iB.x)/r);
 highp float dh=length(rel.xz);
 float borda=1.-smoothstep(uRaioCampo*.72,uRaioCampo,dh);
 float perto=smoothstep(r*.35,r*1.5,d); /* dentro da nuvem a bolha some (o véu cuida) */
 vG=vec4(Up.y,V.y,(1.-exp(-d/22000.))*.7,borda*perto);
 vChove=vec2(iB.z,ach);
 gl_Position=uVP*vec4(w,1.);}`;

var FS = `
in highp vec2 vQ;in highp vec2 vRu;in mediump vec4 vS;in mediump vec4 vG;in mediump vec2 vChove;
uniform sampler2D uRuido;uniform mediump float uEscura;
void main(){
 float q2=dot(vQ,vQ);if(q2>1.)discard;
 float n1=texture(uRuido,vRu).b,n2=texture(uRuido,vRu*2.9+.37).g;
 float ero=(n1-.5)*.9+(n2-.5)*.55;
 float dens=(1.-q2)-.22-ero*.6; /* silhueta roída: a borda da bolha nunca é um círculo */
 float t=sqrt(1.-q2);
 float h=vS.w+(vG.x*vQ.y-vG.y*t)*vChove.y; /* altura do ponto da frente sobre a base, em raios (bolha achatada: menos) */
 float hb=vS.w+(vG.x*vQ.y+vG.y*t)*vChove.y; /* ponto de trás: olhando de baixo o raio entra pela BASE (chata e escura), não some */
 dens*=smoothstep(-.02,.12,max(h,hb)+ero*.08); /* base chata */
 if(dens<=0.)discard;
 float a=(1.-exp(-dens*2.3))*vG.w; /* borda mais rala: o contorno não fica recortado */
 if(a<.004)discard;
 float ns=vS.x*vQ.x+vS.y*vQ.y-vS.z*t; /* normal da esfera de frente para a câmera, com o sol */
 /* luz mais pela ALTURA na nuvem (base cinza, topo branco) do que por bolha: esfera forte em cada bolha virava algodão de desenho */
 float fundo=mix(.42,.8,(1.-vChove.y)*(1.-vChove.x)); /* camada fina e alta (carneirinho, bigorna): translúcida, base menos escura */
 float luz=clamp(.52+.36*ns*mix(.35,1.,vChove.y)-ero*.3,0.,1.)*mix(fundo,1.,smoothstep(-.05,2.4*mix(.4,1.,vChove.y),h));
 luz=mix(luz,max(luz,.8),smoothstep(.3,0.,dens)*.55); /* borda fina: o sol atravessa */
 float alto=smoothstep(.1,.4,uSol.y);
 vec3 corSol=mix(uFogCor.rgb*vec3(1.3,1.05,.85),vec3(1.04,1.02,.98),alto);
 vec3 corSombra=mix(uZen.rgb,uFogCor.rgb,.6)*mix(.8,.55,uEscura);
 float baixo=vChove.x*(1.-smoothstep(.2,3.5,h)); /* nuvem de chuva (e camada cinza): base de chumbo, topo ainda branco */
 corSombra=mix(corSombra,vec3(.25,.27,.3),baixo*.85);
 vec3 col=mix(corSombra,corSol*mix(1.,.7,uEscura),luz*(1.-baixo*.6));
 col+=corSol*pow(max(vS.z,0.),6.)*(1.-t)*.8*(1.-uEscura); /* forro de prata: sol atrás da nuvem */
 col=mix(col,uFogCor.rgb,vG.z);
 o=vec4(1.-pow(max(1.-col*uBrilho,0.),vec3(uExposicao)),a);}`;

/* cortina de chuva: quadro vertical virado para a câmera (só gira em y), da base da nuvem ao chão */
var VS_CORT = `
layout(location=0)in vec2 aQ;layout(location=1)in vec4 iP;layout(location=2)in vec4 iB;
uniform highp vec2 uDeriva;uniform highp float uRaioCampo;uniform highp float uChao;
out highp vec2 vU;out mediump vec3 vA;
void main(){
 highp vec3 c=vec3(iP.x+uDeriva.x,0.,iP.z+uDeriva.y)-uOrg.xyz;
 highp vec2 rel=c.xz-uCam.xz;highp float d=max(length(rel),1.);
 vec2 lado=vec2(-rel.y,rel.x)/d;
 float topo=iB.x+60.,alt=topo-uChao+40.;
 float inc=iB.w*alt; /* o vento inclina a cortina */
 vec3 w=vec3(c.x+lado.x*aQ.x*iP.w,uChao-40.+aQ.y*alt,c.z+lado.y*aQ.x*iP.w);
 w.x+=inc*.25*(1.-aQ.y);
 vU=vec2(aQ.x*iP.w/90.+iB.y*13.,aQ.y*alt/600.+uTempo*.05);
 float borda=1.-smoothstep(uRaioCampo*.72,uRaioCampo,d);
 vA=vec3(aQ.y,borda*smoothstep(150.,900.,d)*iB.z,aQ.x);
 gl_Position=uVP*vec4(w,1.);}`;
var FS_CORT = `
in highp vec2 vU;in mediump vec3 vA;uniform sampler2D uRuido;
void main(){
 float fx=texture(uRuido,vec2(vU.x*.18,vU.y*.05)).g;
 float fios=texture(uRuido,vec2(vU.x*.9,vU.y*.12)).r;
 float a=smoothstep(.12,.7,fx*.8+fios*.3);
 a*=smoothstep(0.,.25,vA.x)*(1.-smoothstep(.75,1.,vA.x)*.6)*vA.y*(1.-smoothstep(.35,1.,abs(vA.z)+fx*.25));
 if(a<.004)discard;
 vec3 col=mix(vec3(.34,.37,.41),uFogCor.rgb,.3);
 o=vec4(1.-pow(max(1.-col*uBrilho,0.),vec3(uExposicao)),a*.62);}`;

/* véu: tela inteira esbranquiçada quando a câmera entra numa nuvem */
var VS_VEU = `
layout(location=0)in vec2 aQ;
void main(){gl_Position=vec4(aQ,0.,1.);}`;
var FS_VEU = `
uniform mediump vec4 uVeu;
void main(){o=uVeu;}`;

function hash2(i, j, k) {
  var h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function passo(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/**
 * @param {WebGL2RenderingContext} gl
 * @param {object} U uniformes do motor (lê nuvens, nuvensBaixas, chuvaMmH, pancadas, ventoNuvem)
 * @param {{campo:object, lado:number, nivel:number}} o
 */
export function criaNuvens(gl, U, o) {
  var cfg = POR_NIVEL[o.nivel] || POR_NIVEL[2];
  var P = criaPrograma(gl, 'nuvens', { vs: VS, fs: FS });
  var PC = criaPrograma(gl, 'cortinas', { vs: VS_CORT, fs: FS_CORT });
  var PV = criaPrograma(gl, 'veu', { vs: VS_VEU, fs: FS_VEU });
  var chaoMedio = mediaChao(o.campo, o.lado);
  var base = chaoMedio + BASE_SOBRE_CHAO;

  var quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
  var cortQuad = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);
  function vaoCom(q, bufInst) {
    var v = gl.createVertexArray(); gl.bindVertexArray(v);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, q, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (bufInst) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufInst);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, F_INST * 4, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F_INST * 4, 16); gl.vertexAttribDivisor(2, 1);
    }
    gl.bindVertexArray(null); return v;
  }
  var bufB = gl.createBuffer(), bufC = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufB); gl.bufferData(gl.ARRAY_BUFFER, cfg.max * F_INST * 4, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.bufferData(gl.ARRAY_BUFFER, 256 * F_INST * 4, gl.DYNAMIC_DRAW);
  var vaoB = vaoCom(quad, bufB), vaoC = vaoCom(cortQuad, bufC), vaoV = vaoCom(quad, null);

  var bolhas = [], cortinas = [], ordem = [], dadosB = new Float32Array(cfg.max * F_INST), dadosC = new Float32Array(256 * F_INST), tmp = [];
  var somb = criaMapaSombra(gl), somb0 = [0, 0];
  var nB = 0, nC = 0, deriva = [0, 0], relogio = REORDENA_S, chaveAnt = '', veu = 0, est = { nuvens: 0, bolhas: 0, cortinas: 0, base: base, generos: {}, altocumulos: 0 };

  function cobertura() {
    var c = U.nuvensBaixas != null ? U.nuvensBaixas : (U.nuvens == null ? 0.3 : U.nuvens) * 0.8;
    return Math.max(0, Math.min(1, c));
  }
  function chanceChuva() {
    var mm = U.chuvaMmH || 0, p = U.pancadas || 0;
    return Math.max(passo(0.05, 3, mm) * 0.55, p * 0.4);
  }

  function sorteio(ci, cj, sal) { return function (k) { return hash2(ci + k * 7919 + sal, cj - k * 104729, 50 + (k % 97)); }; }
  function atm(cob) { // atmosfera do céu real (generos_nuvem.js); sem ela, a de antes: base fixa e convecção pelas pancadas
    var a = U.atmosfera;
    return a ? Object.assign({}, a, { baixas: cob }) : { base: BASE_SOBRE_CHAO, conv: 0.3 + 0.6 * (U.pancadas || 0), baixas: cob, medias: 0, chuva: Math.min(1, (U.chuvaMmH || 0) / 4) };
  }
  function vento() { var vn = U.ventoNuvem || VENTO_PADRAO, m = Math.hypot(vn[0], vn[1]) || 1; return [vn[0] / m, vn[1] / m]; }

  /* refaz a lista de bolhas em volta da câmera (no referencial do ar): cada célula tem um GÊNERO conforme o tempo */
  function gera(ax, az, cob, pch) {
    bolhas.length = 0; cortinas.length = 0;
    var a = atm(cob), vt = vento(), q = cfg.bolhas / POR_NIVEL[3].bolhas, gens = {}, cbs = [];
    base = chaoMedio + a.base; est.base = base;
    var pres = Math.min(0.94, cob * 1.08), R = cfg.raio + CEL, ci0 = Math.floor((ax - R) / CEL), ci1 = Math.floor((ax + R) / CEL);
    var cj0 = Math.floor((az - R) / CEL), cj1 = Math.floor((az + R) / CEL), nuv = 0;
    for (var cj = cj0; cj <= cj1; cj++) for (var ci = ci0; ci <= ci1; ci++) {
      if (hash2(ci, cj, 1) >= pres) continue;
      var cx = (ci + 0.2 + 0.6 * hash2(ci, cj, 2)) * CEL, cz = (cj + 0.2 + 0.6 * hash2(ci, cj, 3)) * CEL;
      if (Math.hypot(cx - ax, cz - az) > R) continue;
      var gen = escolheGenero(hash2(ci, cj, 4), hash2(ci, cj, 5), a);
      /* cumulonimbo ocupa várias células: no máximo um por bloco de 3 x 3 (o sorteado do bloco); os outros ficam torre */
      var bi = Math.floor(ci / 3), bj = Math.floor(cj / 3), eleito = Math.floor(hash2(bi, bj, 31) * 9);
      if (gen === 'cb' && (ci - bi * 3) + 3 * (cj - bj * 3) !== eleito) gen = 'cu_con';
      if (gen === 'cu_con' && (ci - bi * 3) + 3 * (cj - bj * 3) === eleito && hash2(ci, cj, 6) < pch && a.conv > 0.6) gen = 'cb'; // pancada ao longe
      var s = 0.7 + 0.45 * cob + 0.3 * hash2(ci, cj, 8), b0 = gen === 'st' ? Math.min(base, chaoMedio + 380) : base;
      tmp.length = 0;
      var res = formaNuvem(gen, sorteio(ci, cj, 0), { cx: cx, cz: cz, s: s, b0: b0, q: q, vento: vt, cel: CEL }, tmp);
      if (bolhas.length + tmp.length > cfg.max) continue;
      for (var k = 0; k < tmp.length; k++) bolhas.push(tmp[k]);
      if (res.chove && cortinas.length < 256) cortinas.push([cx + vt[0] * res.larg * 0.2, 0, cz + vt[1] * res.larg * 0.2, res.larg, b0, hash2(ci, cj, 13), 0.6 + 0.4 * hash2(ci, cj, 14), 0.15]);
      gens[gen] = (gens[gen] || 0) + 1; nuv++;
      if (gen === 'cb' && cbs.length < 4) cbs.push([Math.round(cx), Math.round(cz)]);
    }
    /* camada média: placas de altocúmulo (cobertura média do modelo) */
    var pm = Math.min(0.9, (a.medias || 0) * 1.1) * (1 - (a.veu || 0) * 0.7), nAc = 0;
    if (pm > 0.02) {
      var R2 = cfg.raio + CEL_AC;
      for (var mj = Math.floor((az - R2) / CEL_AC); mj <= Math.floor((az + R2) / CEL_AC); mj++) for (var mi = Math.floor((ax - R2) / CEL_AC); mi <= Math.floor((ax + R2) / CEL_AC); mi++) {
        if (hash2(mi, mj, 21) >= pm) continue;
        var mx = (mi + 0.2 + 0.6 * hash2(mi, mj, 22)) * CEL_AC, mz = (mj + 0.2 + 0.6 * hash2(mi, mj, 23)) * CEL_AC;
        if (Math.hypot(mx - ax, mz - az) > R2) continue;
        tmp.length = 0; altocumulo(sorteio(mi, mj, 333), { cx: mx, cz: mz, chao: chaoMedio, q: q, vento: vt }, tmp);
        if (bolhas.length + tmp.length > cfg.max) break;
        for (var k2 = 0; k2 < tmp.length; k2++) bolhas.push(tmp[k2]);
        if (!nAc) est.ac0 = tmp[0];
        nAc++;
      }
    }
    est.nuvens = nuv; est.bolhas = bolhas.length; est.cortinas = cortinas.length; est.generos = gens; est.altocumulos = nAc; est.cb = cbs; est.conv = a.conv;
    somb0 = [ax, az]; somb.preenche(bolhas, ax, az, chaoMedio + ALTO_AC - 300);
    nC = cortinas.length;
    for (var i = 0; i < nC; i++) dadosC.set(cortinas[i], i * F_INST);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.bufferSubData(gl.ARRAY_BUFFER, 0, dadosC.subarray(0, nC * F_INST));
  }

  /* ordena de trás para a frente e sobe; calcula o véu (câmera dentro de uma bolha) */
  function ordena(cx, cy, cz) {
    var n = bolhas.length, i, dentro = 0;
    ordem.length = n;
    for (i = 0; i < n; i++) {
      var b = bolhas[i], dx = b[0] + deriva[0] - cx, dy = b[1] - cy, dz = b[2] + deriva[1] - cz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      ordem[i] = { d: d, i: i };
      var f = 1 - passo(b[3] * 0.45, b[3] * 1.05, d), acima = cy - b[4];
      if (acima > -20) dentro = Math.max(dentro, f * passo(-20, 60, acima));
    }
    ordem.sort(function (a, c) { return c.d - a.d; });
    for (i = 0; i < n; i++) dadosB.set(bolhas[ordem[i].i], i * F_INST);
    nB = n; veu = dentro;
    gl.bindBuffer(gl.ARRAY_BUFFER, bufB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, dadosB.subarray(0, n * F_INST));
  }

  /* a sombra cai deslocada do sol: o chão em p fica sob a nuvem que está em p + sol.xz / sol.y * altura (no referencial do ar) */
  function aplicaSombra(pose) {
    var sol = U.sol || [0, 1, 0], sy = Math.max(sol[1], 0.12), alt = base + 200 - chaoMedio;
    var forca = SOMBRA_FORCA * passo(0.04, 0.2, sol[1]) * (1 - passo(0.62, 0.95, U.nuvens == null ? 0.3 : U.nuvens));
    var cx = somb0[0] + deriva[0] - sol[0] / sy * alt, cz = somb0[1] + deriva[1] - sol[2] / sy * alt;
    if (semSombra || forca <= 0.005) { U.sombraN = null; U.luzCam = 1; return; }
    U.sombraN = { cx: cx, cz: cz, lado: SOMBRA_LADO, forca: forca };
    U.luzCam = 1 - somb.le((pose.x - cx) / SOMBRA_LADO + 0.5, (pose.z - cz) / SOMBRA_LADO + 0.5) * forca;
    est.luzCam = U.luzCam;
  }
  var semSombra = new URLSearchParams(location.search).get('sombraNuvem') === '0'; // ?sombraNuvem=0 desliga, para comparar

  return {
    estado: est,
    atualiza: function (dt, pose) {
      var vn = U.ventoNuvem || VENTO_PADRAO;
      deriva[0] += vn[0] * dt; deriva[1] += vn[1] * dt;
      aplicaSombra(pose);
      relogio += dt;
      if (relogio < REORDENA_S) return;
      relogio = 0;
      var ax = pose.x - deriva[0], az = pose.z - deriva[1], cob = cobertura(), pch = chanceChuva();
      var at = U.atmosfera, chave = Math.floor(ax / (CEL * 0.5)) + ',' + Math.floor(az / (CEL * 0.5)) + ',' + cob.toFixed(2) + ',' + pch.toFixed(2) + (at ? ',' + at.conv.toFixed(2) + ',' + Math.round(at.base / 50) + ',' + at.medias.toFixed(2) : '');
      if (chave !== chaveAnt) { chaveAnt = chave; try { gera(ax, az, cob, pch); est.erro = null; } catch (e) { est.erro = String(e && e.stack || e).slice(0, 300); console.error("nuvens:", e); } }
      ordena(pose.x, pose.y, pose.z);
    },
    desenha: function () {},
    desenhaTransp: function (R, gl) {
      if (R.vis.nuvens === false || (!nB && !nC)) return;
      var esc = Math.min(1, Math.max(0, ((U.nuvens == null ? 0.3 : U.nuvens) - 0.45) / 0.55) * 0.7 + Math.min(1, (U.chuvaMmH || 0) / 4) * 0.3);
      gl.activeTexture(gl.TEXTURE2);
      if (nC) {
        R.usa(PC);
        gl.uniform2f(PC.u.uDeriva, deriva[0], deriva[1]); gl.uniform1f(PC.u.uRaioCampo, cfg.raio); gl.uniform1f(PC.u.uChao, chaoMedio);
        gl.bindVertexArray(vaoC); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nC); R.conta(6, nC);
      }
      if (nB) {
        R.usa(P);
        gl.uniform2f(P.u.uDeriva, deriva[0], deriva[1]); gl.uniform1f(P.u.uRaioCampo, cfg.raio); gl.uniform1f(P.u.uEscura, Math.min(1, esc));
        gl.bindVertexArray(vaoB); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nB); R.conta(6, nB);
      }
      if (veu > 0.01) {
        R.usa(PV); gl.disable(gl.DEPTH_TEST);
        var b = (U.brilho == null ? 1 : U.brilho) * (0.92 - 0.3 * esc);
        gl.uniform4f(PV.u.uVeu, b, b, b * 1.01, Math.min(0.93, veu * 0.95));
        gl.bindVertexArray(vaoV); gl.drawArrays(gl.TRIANGLES, 0, 6); R.conta(6, 1);
        gl.enable(gl.DEPTH_TEST);
      }
    }
  };
}

/* mapa de sombra: cobertura das bolhas vistas de cima (1 - produto das transparências), borrado uma vez; R8 na unidade 12 */
function criaMapaSombra(gl) {
  var N = SOMBRA_N, T = new Float32Array(N * N), B = new Float32Array(N * N), bytes = new Uint8Array(N * N);
  var tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UNIDADE_SOMBRA); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  return {
    /** bolhas no referencial do ar; (ax, az) = centro do mapa */
    preenche: function (bolhas, ax, az, altoMedia) {
      var i, j, k, px = SOMBRA_LADO / N;
      T.fill(1);
      for (k = 0; k < bolhas.length; k++) {
        var b = bolhas[k], rr = b[3] * 0.95, ci = (b[0] - ax) / px + N / 2, cj = (b[2] - az) / px + N / 2, rp = rr / px;
        var i0 = Math.max(0, Math.floor(ci - rp)), i1 = Math.min(N - 1, Math.ceil(ci + rp)), j0 = Math.max(0, Math.floor(cj - rp)), j1 = Math.min(N - 1, Math.ceil(cj + rp));
        var op = b[4] > altoMedia ? 0.35 : 0.75 + 0.2 * b[6]; // chuva e camada cinza: mais espessa; altocúmulo: fino
        for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
          var d = Math.hypot(i + 0.5 - ci, j + 0.5 - cj) / rp;
          if (d < 1) T[j * N + i] *= 1 - op * passo(1, 0.35, d);
        }
      }
      for (j = 0; j < N; j++) for (i = 0; i < N; i++) { // borra 3 x 3: borda de sombra macia (penumbra de ~100 m)
        var s = 0, n = 0;
        for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < N && y < N) { s += T[y * N + x]; n++; } }
        B[j * N + i] = 1 - s / n; bytes[j * N + i] = Math.round(B[j * N + i] * 255);
      }
      gl.activeTexture(gl.TEXTURE0 + UNIDADE_SOMBRA); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.UNSIGNED_BYTE, bytes);
      gl.activeTexture(gl.TEXTURE0);
    },
    /** cobertura 0..1 em (u, v) do mapa, bilinear (para a câmera) */
    le: function (u, v) {
      var x = u * N - 0.5, y = v * N - 0.5;
      if (x < 0 || y < 0 || x > N - 1 || y > N - 1) return 0;
      var i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, i1 = Math.min(N - 1, i + 1), j1 = Math.min(N - 1, j + 1);
      return (B[j * N + i] * (1 - fx) + B[j * N + i1] * fx) * (1 - fy) + (B[j1 * N + i] * (1 - fx) + B[j1 * N + i1] * fx) * fy;
    }
  };
}

/* chão médio da área (m), numa grade grossa: as bases das nuvens ficam num plano só */
function mediaChao(campo, lado) {
  var f = campo.chao || campo.altura, s = 0, n = 0, L = (lado || 4300) * 0.45;
  for (var j = -4; j <= 4; j++) for (var i = -4; i <= 4; i++) { var h = f(i * L / 4, j * L / 4); if (isFinite(h)) { s += h; n++; } }
  return n ? s / n : 0;
}
