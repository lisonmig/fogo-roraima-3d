/* gl/arvores_scan.js — árvores ESCANEADAS (Poly Haven, CC0) no lugar dos cartões do lavrado, na faixa perto-médio.
   Agora as árvores do perto do lavrado são a caimbé PROCEDURAL de ferramentas/gera_caimbe.py (ILUSTRAÇÃO, não escaneada).
   Gancho de cena (R.extras): { atualiza(dt, pose, agl), desenha(R, gl) }.
   - As posições são as MESMAS dos cartões 'cartaoLavrado' da flora (flora.porTipo): a árvore nasce onde o cartão estava,
     com o mesmo giro e a mesma escala; árvore queimada continua cartão (o cartão sabe desenhar a silhueta carbonizada).
   - A troca é exata: o cartão some (progs_flora.js, uScanR) e a árvore aparece (aqui) pela MESMA conta no sombreador,
     dH < raio - 12 * hash(posição); cada planta troca numa distância própria, sem linha de corte visível.
   - Modelos com níveis de detalhe para o médio (converte_plantas.py --fracoes=0.02,0.006,0.002 --sufixo=_medio):
     ~20-40 mil, 6-12 mil e 2-4 mil triângulos (folhas viram losangos de 2 triângulos); orçamento de triângulos
     por qualidade, de perto para longe. */
import { criaPrograma } from './nucleo.js';
import { carregaEspecie } from './sub_bosque.js';

var ESPECIES = [{ id: 'caimbe' }];
var RAIO = { 3: 170, 2: 80, 1: 60 };          // m: até onde a árvore escaneada substitui o cartão
var LOD_D = [45, 95];                          // m: troca de nível de detalhe
var ORC_TRIS = { 3: 700000, 2: 110000, 1: 60000 }; // tablet: 260 mil era demais (08/12)
var ALT_CARTAO = 5.6;                          // m: altura média das árvores do atlas do lavrado (escala 1)
var AGL_MAX = 50, REFAZ_M = 6, REFAZ_S = 0.6;
var UN_DIF = 14;                               // a mesma de sub_bosque.js (carregaEspecie liga a textura lá)
/* ILUSTRAÇÃO: a célula k do cartão lavrado (ordem de atlas.cells em plantas.js) é assada da variante 3D VARIANTE_DA_CELULA[k]
   (ferramentas/assa_caimbe_cartao.py). A árvore 3D que substitui o cartão usa a MESMA variante: a troca é a mesma árvore. */
var VARIANTE_DA_CELULA = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; // identidade: célula k = variante 3D k (a..j), a mesma escolha por hashPos do cartão (flora.js)

var VS = `
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec2 aU;
layout(location=3)in vec4 iA;layout(location=4)in vec4 iB; /* iA: x, y, z, escala do cartão; iB: giro, escala do modelo, tinta, altura (m) */
uniform float uScanR;
out highp vec2 vuv;out mediump vec3 vcor;out mediump float vF;
void main(){
 vec3 base=iA.xyz-uOrg.xyz;float dH=length(base.xz-uCam.xz);
 if(dH>=uScanR-12.*fract(sin(dot(iA.xz,vec2(41.3,27.9)))*5813.3)){gl_Position=vec4(2.,2.,2.,1.);return;} /* a mesma conta do cartão */
 float c=cos(iB.x),s=sin(iB.x);
 vec3 p=aP*iB.y;p.xz=vec2(c*p.x-s*p.z,s*p.x+c*p.z);
 vec3 n=normalize(aN);n.xz=vec2(c*n.x-s*n.z,s*n.x+c*n.z);
 float hag=max(p.y,0.),fr=clamp(hag/max(iB.w,.5),0.,1.);
 float ph=iA.x*.37+iA.z*.53,b=sin(uTempo*1.1+ph)*.5+sin(uTempo*2.3+ph*1.7)*.25;
 p.xz+=vec2(b,b*.7)*.05*fr*fr*(.4+uVento); /* só a copa balança */
 vec3 w=base+p;vec3 V=uCam.xyz-w;float d=length(V);V/=max(d,1e-3);
 if(dot(n,V)<0.)n=-n; /* folha tem dois lados */
 float sh=sombraN(w),topo=n.y*.5+.5;
 float ndl=max(dot(n,uSol.xyz),0.)*(1.-uNuvens*.85)*sh;
 float tr=pow(max(dot(-V,uSol.xyz),0.),3.)*.55*(1.-uNuvens*.7)*sh; /* contraluz: o sol passa pela folha */
 vec3 amb=mix(uFogCor.rgb*.5,uZen.rgb*.85+.12,topo)*(.5+.3*topo);
 vcor=(amb+vec3(1.05,.98,.85)*ndl*1.15+vec3(.45,.7,.18)*tr)*mix(.86,1.12,iB.z)*mix(.62,1.,smoothstep(.1,.85,fr)); /* miolo e base da copa mais escuros */
 vF=nevoaD(d);vuv=aU;
 gl_Position=uVP*vec4(w,1.);}`;
var FS = `
in highp vec2 vuv;in mediump vec3 vcor;in mediump float vF;
uniform sampler2D uDif;uniform mediump float uCorte;
void tom(vec3 c){c=max(c,0.)*1.26*uBrilho*uExposicao;float nt=1.-smoothstep(.2,.5,uBrilho);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(.62,.76,1.),nt*.85)*mix(1.,.55,nt);c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);o=vec4(sqrt(c),1.);}
void main(){vec4 t=texture(uDif,vuv);if(t.a<uCorte)discard;
 tom(t.rgb*t.rgb*vcor);o.rgb=mix(o.rgb,uFogCor.rgb,vF);}`;

/* a mesma conta de zr() e tn() do sombreador de flora (progs_flora.js): tira o bit de luz de borda e o de mata */
function tintaDoCartao(z) {
  var r = z - 4 * Math.floor(z * 0.25);
  return r - 2 * (r >= 1.5 ? 1 : 0);
}


/**
 * @param {WebGL2RenderingContext} gl
 * @param {{flora:object, nivel:number}} ctx
 */
export function criaArvoresScan(gl, ctx) {
  var nivel = ctx.nivel || 2, raio = RAIO[nivel] || RAIO[2], orc = ORC_TRIS[nivel] || ORC_TRIS[2];
  var lodMin = nivel <= 2 ? 1 : 0; // tablet: nem baixa o nível mais pesado (2 MB por árvore)
  var alvo = ctx.flora.porTipo.filter(function (p) { return p.def.nome === 'cartaoLavrado'; })[0];
  var estado = { arvores: 0, tris: 0, erro: null, ligado: !!alvo, raio: raio };
  var especies = [], pronto = false, P = null, antX = 1e9, antZ = 1e9, relogio = 0, lista = [];
  try {
    P = criaPrograma(gl, 'arvores_scan', { vs: VS, fs: FS });
    gl.useProgram(P.p); gl.uniform1i(P.u.uDif, UN_DIF);
  } catch (e) { estado.erro = e.message; console.error('árvores escaneadas:', e); }
  if (P && alvo) Promise.all(ESPECIES.map(function (e) { return carregaEspecie(gl, e, { semNormal: true, lodMin: lodMin }); })) // o sombreador daqui não lê relevo
    .then(function (l) {
      especies = l; pronto = true; antX = 1e9;
      especies.forEach(function (s) { s.alt = s.lods[0].variantes.map(function (v) { return [v.max[1] - v.min[1], v.min[1]]; }); });
    })
    .catch(function (e) { estado.erro = e.message; console.error('árvores escaneadas:', e); });

  function monta(pose) {
    especies.forEach(function (s) { s.lods.forEach(function (l) { l.inst.forEach(function (a) { a.length = 0; }); }); });
    lista.length = 0;
    var m = alvo.mat, n = alvo.count, i;
    for (i = 0; i < n; i++) {
      var o = i * 8, esc = m[o + 3];
      if (!(esc > 0) || m[o + 7] >= 0.5) continue; // vazio, ou queimado (fica o cartão)
      var x = m[o], z = m[o + 2], d = Math.hypot(x - pose.x, z - pose.z);
      if (d > raio + REFAZ_M + 2) continue;
      var tn = tintaDoCartao(m[o + 6]);
      lista.push({ d: d, o: o, x: x, z: z, tn: tn, k: Math.min(alvo.def.atlas.cells.length - 1, Math.floor(tn * alvo.def.atlas.cells.length)) });
    }
    lista.sort(function (a, b) { return a.d - b.d; });
    var tris = 0, cont = 0;
    for (i = 0; i < lista.length; i++) {
      var it = lista[i];
      var s = especies[0], v = VARIANTE_DA_CELULA[it.k];
      var lv = Math.max(lodMin, it.d < LOD_D[0] ? 0 : it.d < LOD_D[1] ? 1 : 2), L = s.lods[lv], t = L.tris[v];
      if (tris + t > orc) { lv = 2; L = s.lods[2]; t = L.tris[v]; if (tris + t > orc) continue; }
      tris += t; cont++;
      var o2 = it.o, altM = s.alt[v][0], escM = ALT_CARTAO * m[o2 + 3] / Math.max(altM, 0.5); // a mesma altura do cartão: sem sorteio de tamanho
      L.inst[v].push(it.x, m[o2 + 1] - s.alt[v][1] * escM, it.z, m[o2 + 3], Math.atan2(m[o2 + 5], m[o2 + 4]), escM, it.tn, altM * escM);
    }
    especies.forEach(function (sp) {
      sp.lods.forEach(function (L) {
        if (!L.bi) return;
        var tot = 0; L.inst.forEach(function (a) { tot += a.length; });
        var arr = new Float32Array(tot), q = 0;
        L.inst.forEach(function (a, vv) { L.ini[vv] = q / 8; L.n[vv] = a.length / 8; arr.set(a, q); q += a.length; });
        gl.bindBuffer(gl.ARRAY_BUFFER, L.bi); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      });
    });
    estado.arvores = cont; estado.tris = Math.round(tris);
  }

  return {
    estado: estado,
    atualiza: function (dt, pose, agl) {
      if (!pronto || !estado.ligado) { if (alvo) alvo.scanR = 0; return; }
      if (agl > AGL_MAX) { alvo.scanR = 0; estado.arvores = 0; antX = 1e9; return; }
      alvo.scanR = raio;
      relogio += dt;
      if (Math.hypot(pose.x - antX, pose.z - antZ) > REFAZ_M || relogio > REFAZ_S) { relogio = 0; antX = pose.x; antZ = pose.z; monta(pose); } // a flora chega aos poucos: refaz a cada 0,6 s
    },
    desenha: function (R, gl) {
      if (!pronto || !estado.ligado || !estado.arvores || !R.vis.flora) return;
      R.usa(P); gl.uniform1f(P.u.uScanR, raio); gl.disable(gl.CULL_FACE);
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
              gl.activeTexture(gl.TEXTURE0 + UN_DIF); gl.bindTexture(gl.TEXTURE_2D, mt.d);
              gl.uniform1f(P.u.uCorte, mt.corte);
              gl.drawElementsInstanced(gl.TRIANGLES, fx[f].n, gl.UNSIGNED_INT, fx[f].ini * 4, n);
              R.conta(fx[f].n, n);
            }
          }
        }
      }
      gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
    }
  };
}
