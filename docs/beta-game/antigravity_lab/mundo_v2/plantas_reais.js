/* plantas_reais.js — prova: sub-bosque com plantas ESCANEADAS (Poly Haven, CC0) sob o céu real de Roraima.
   WebGL2 puro. Arraste para girar, roda/pinça para aproximar. ?hora=17:30&tempo=chuva como no mundo. */
import { posicaoSol, vetorSol, coresCeu, lerTeste, buscaTempo } from './gl/ceu_real.js';

var LAT = 2.82, LON = -60.67; // Boa Vista: só para o sol e o tempo
var MODELOS = [
  { id: 'calathea_orbifolia_01', n: 30, esc: [1.6, 2.4] },
  { id: 'anthurium_botany_01', n: 8, esc: [1.6, 2.6] },
  { id: 'fern_02', n: 60, esc: [1.8, 3.0] },
  { id: 'pachira_aquatica_01', n: 4, esc: [1.6, 2.6] }
];
var RAIO = 7; // m: canteiro de mata em volta

var VS = `#version 300 es
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec2 aU;layout(location=3)in vec4 iA;
uniform mat4 uVP;uniform float uT;
out vec3 vW;out vec3 vN;out vec2 vU;
void main(){float c=cos(iA.w),s=sin(iA.w),e=fract(iA.y)*8.+.5;vec3 p=aP*e;
 p.xz+=vec2(sin(uT*1.3+iA.x),cos(uT*1.1+iA.z))*.012*p.y*p.y; /* só as pontas mexem */
 vec3 w=vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z)+vec3(iA.x,0.,iA.z);
 vW=w;vN=vec3(c*aN.x-s*aN.z,aN.y,s*aN.x+c*aN.z);vU=aU;gl_Position=uVP*vec4(w,1.);}`;
var FS = `#version 300 es
precision mediump float;
in vec3 vW;in vec3 vN;in vec2 vU;
uniform sampler2D uD;uniform sampler2D uNo;uniform vec3 uSol;uniform vec3 uCorSol;uniform vec3 uAmb;uniform vec3 uCam;uniform float uCorte;uniform vec3 uFog;uniform float uFogD;
out vec4 o;
vec3 aces(vec3 c){return clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);}
void main(){vec4 d=texture(uD,vU);if(d.a<uCorte)discard;
 vec3 N=normalize(vN);if(!gl_FrontFacing)N=-N;
 vec3 dp1=dFdx(vW),dp2=dFdy(vW);vec2 du1=dFdx(vU),du2=dFdy(vU); /* base tangente sem atributo: cotangente por derivadas */
 vec3 T=normalize(dp1*du2.y-dp2*du1.y),B=normalize(cross(N,T));T=cross(B,N);
 vec3 tn=texture(uNo,vU).xyz*2.-1.;N=normalize(T*tn.x+B*tn.y+N*tn.z);
 vec3 alb=pow(d.rgb,vec3(2.2));vec3 V=normalize(uCam-vW);
 float ndl=max(dot(N,uSol),0.),tr=max(dot(-N,uSol),0.)*.45; /* luz atravessando a folha */
 vec3 H=normalize(uSol+V);float esp=pow(max(dot(N,H),0.),40.)*.25;
 vec3 c=alb*(uAmb*(.55+.45*N.y)+uCorSol*(ndl+tr*vec3(.8,1.,.5)))+uCorSol*esp*ndl;
 float f=1.-exp(-length(uCam-vW)/uFogD);c=mix(c,uFog,f);
 o=vec4(pow(aces(c*1.1),vec3(1./2.2)),1.);}`;
var CHAO_VS = `#version 300 es
layout(location=0)in vec2 aP;uniform mat4 uVP;out vec2 vP;
void main(){vP=aP;gl_Position=uVP*vec4(aP.x,0.,aP.y,1.);}`;
var CHAO_FS = `#version 300 es
precision mediump float;in vec2 vP;uniform sampler2D uD;uniform vec3 uCorSol;uniform vec3 uAmb;uniform vec3 uSol;uniform vec3 uCam;uniform vec3 uFog;uniform float uFogD;out vec4 o;
vec3 aces(vec3 c){return clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);}
void main(){vec3 a=pow(texture(uD,vP*.45).rgb,vec3(2.2));vec3 c=a*(uAmb+uCorSol*max(uSol.y,0.));
 float f=1.-exp(-length(uCam-vec3(vP.x,0.,vP.y))/uFogD);c=mix(c,uFog,max(f,smoothstep(${(RAIO * 0.75).toFixed(1)},${(RAIO * 1.6).toFixed(1)},length(vP))));
 o=vec4(pow(aces(c*1.1),vec3(1./2.2)),1.);}`;

function compila(gl, vs, fs) {
  var p = gl.createProgram();
  [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) {
    var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  });
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
  return { p: p, u: u };
}
async function textura(gl, url) {
  var img = await createImageBitmap(await (await fetch(url)).blob());
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}
function sorteio(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

async function carregaModelo(gl, def, rnd) {
  var base = 'plantas_reais/' + def.id + '/';
  var info = await (await fetch(base + 'modelo.json')).json(), buf = await (await fetch(base + 'modelo_l0.bin')).arrayBuffer(), L0 = info.lods[0];
  var nv = L0.nVert, o = 0;
  var pos = new Float32Array(buf, o, nv * 3); o += nv * 12;
  var nor = new Int8Array(buf, o, nv * 4); o += nv * 4;
  var uv = new Float32Array(buf, o, nv * 2); o += nv * 8;
  var idx = new Uint32Array(buf, o, L0.nIdx);
  var mats = {};
  for (var nm in info.materiais) {
    var m = info.materiais[nm];
    mats[nm] = { d: await textura(gl, base + m.diff), n: await textura(gl, base + m.nor), corte: m.alfa === 'MASK' ? m.corte : 0.02 };
  }
  // uma lista de instâncias por variante: (x, escala codificada em fract(y), z, giro)
  var nVar = L0.variantes.length, porVar = L0.variantes.map(function () { return []; });
  for (var k = 0; k < def.n; k++) {
    var a = rnd() * 6.283, r = Math.sqrt(rnd()) * RAIO, e = def.esc[0] + (def.esc[1] - def.esc[0]) * rnd();
    porVar[Math.floor(rnd() * nVar)].push(Math.cos(a) * r, (e - 0.5) / 8, Math.sin(a) * r, rnd() * 6.283);
  }
  var partes = L0.variantes.map(function (v, i) {
    var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    [[pos, 3, gl.FLOAT, false], [nor, 4, gl.BYTE, true], [uv, 2, gl.FLOAT, false]].forEach(function (x, l) {
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, x[0], gl.STATIC_DRAW);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, l === 1 ? 3 : x[1], x[2], x[3], l === 1 ? 4 : 0, 0);
    });
    var bi = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bi); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(porVar[i]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(3, 1);
    var be = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, be); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao: vao, faixas: v.faixas, count: porVar[i].length / 4 };
  });
  return { info: info, partes: partes, mats: mats };
}

function mat4VP(out, olho, alvo, asp) {
  var f = 1 / Math.tan(55 * Math.PI / 360), n = 0.05, fa = 200;
  var z = norm([olho[0] - alvo[0], olho[1] - alvo[1], olho[2] - alvo[2]]), x = norm(cruz([0, 1, 0], z)), y = cruz(z, x);
  var V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, olho), -dot(y, olho), -dot(z, olho), 1];
  var P = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0];
  for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k]; out[c * 4 + r] = s; }
  return out;
}
function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

async function inicia() {
  var cv = document.getElementById('tela'), gl = cv.getContext('webgl2', { antialias: true });
  if (!gl) throw new Error('WebGL2 indisponível');
  var P = compila(gl, VS, FS), PC = compila(gl, CHAO_VS, CHAO_FS), rnd = sorteio(7);
  var chaoT = await textura(gl, '../floresta-amazonia/img/chao.webp');
  var vaoC = gl.createVertexArray(); gl.bindVertexArray(vaoC);
  var bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bc); var L = RAIO * 2;
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-L, -L, L, -L, L, L, -L, -L, L, L, -L, L]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  var modelos = [];
  for (var d of MODELOS) modelos.push(await carregaModelo(gl, d, rnd));
  var tris = modelos.reduce(function (s, m) { return s + m.partes.reduce(function (t, p) { return t + p.faixas.reduce(function (u, f) { return u + f.n / 3; }, 0) * p.count; }, 0); }, 0);

  var teste = lerTeste(location.search), tempo = teste.tempo || { nuvens: 0.3, chuva: 0 };
  if (!teste.tempo) buscaTempo(LAT, LON).then(function (t) { if (t) tempo = t; });
  var cam = { yaw: 0.6, pitch: 0.28, dist: 3.2 }, arr = null, vp = new Float32Array(16), t0 = performance.now(), fpsN = 0, fpsT = 0;
  cv.addEventListener('pointerdown', function (e) { arr = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', function (e) { if (!arr) return; cam.yaw -= (e.clientX - arr[0]) * 0.006; cam.pitch = Math.max(0.03, Math.min(1.3, cam.pitch + (e.clientY - arr[1]) * 0.004)); arr = [e.clientX, e.clientY]; });
  cv.addEventListener('pointerup', function () { arr = null; });
  cv.addEventListener('wheel', function (e) { cam.dist = Math.max(0.6, Math.min(12, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9))); e.preventDefault(); }, { passive: false });
  window.__plantas = { cam: cam, tris: tris };

  function quadro(agora) {
    requestAnimationFrame(quadro);
    var w = Math.round(innerWidth * Math.min(devicePixelRatio, 1.5)), h = Math.round(innerHeight * Math.min(devicePixelRatio, 1.5));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var s = posicaoSol(teste.data || new Date(), LAT, LON), c = coresCeu(s.elev, tempo);
    var sol = vetorSol(Math.max(s.elev, 3), s.azim), luz = Math.max(0, Math.min(1, (s.elev + 2) / 12)) * (1 - c.nuvens * 0.85) * (1 - Math.min(1, (tempo.chuva || 0) / 4) * 0.3);
    var corSol = [1.7 * luz, (s.elev < 10 ? 1.2 : 1.6) * luz, (s.elev < 10 ? 0.8 : 1.3) * luz];
    var amb = [c.zenite[0] * 0.45 + 0.05, c.zenite[1] * 0.5 + 0.07, c.zenite[2] * 0.35 + 0.04].map(function (x) { return x * c.brilho; });
    var olho = [Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist, 0.25 + Math.sin(cam.pitch) * cam.dist, Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist];
    mat4VP(vp, olho, [0, 0.3, 0], w / h);
    gl.viewport(0, 0, w, h); gl.enable(gl.DEPTH_TEST); gl.clearColor(c.fogCor[0] * c.brilho, c.fogCor[1] * c.brilho, c.fogCor[2] * c.brilho, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var fog = c.fogCor.map(function (x, i) { return x * c.brilho * [0.45, 0.55, 0.5][i]; }), fogD = 22 * c.fogFator; // névoa de mata: escura e esverdeada
    gl.useProgram(PC.p); gl.uniformMatrix4fv(PC.u.uVP, false, vp); gl.uniform3fv(PC.u.uCorSol, corSol); gl.uniform3fv(PC.u.uAmb, amb); gl.uniform3fv(PC.u.uSol, sol);
    gl.uniform3fv(PC.u.uCam, olho); gl.uniform3fv(PC.u.uFog, fog); gl.uniform1f(PC.u.uFogD, fogD);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, chaoT); gl.uniform1i(PC.u.uD, 0);
    gl.bindVertexArray(vaoC); gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, vp); gl.uniform1f(P.u.uT, (agora - t0) / 1000);
    gl.uniform3fv(P.u.uSol, sol); gl.uniform3fv(P.u.uCorSol, corSol); gl.uniform3fv(P.u.uAmb, amb); gl.uniform3fv(P.u.uCam, olho);
    gl.uniform3fv(P.u.uFog, fog); gl.uniform1f(P.u.uFogD, fogD); gl.uniform1i(P.u.uD, 0); gl.uniform1i(P.u.uNo, 1);
    modelos.forEach(function (m) {
      m.partes.forEach(function (p) {
        if (!p.count) return; gl.bindVertexArray(p.vao);
        p.faixas.forEach(function (f) {
          var mt = m.mats[f.material];
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mt.d); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mt.n);
          gl.uniform1f(P.u.uCorte, mt.corte); gl.drawElementsInstanced(gl.TRIANGLES, f.n, gl.UNSIGNED_INT, f.ini * 4, p.count);
        });
      });
    });
    fpsN++; if (agora - fpsT > 1000) {
      document.getElementById('info').textContent = Math.round(fpsN * 1000 / (agora - fpsT)) + ' fps · ' + Math.round(tris / 1000) + ' mil triângulos · sol ' + s.elev.toFixed(0) + '° · nuvens ' + Math.round(c.nuvens * 100) + '%' + (tempo.chuva ? ' · chuva ' + tempo.chuva + ' mm/h' : '');
      fpsN = 0; fpsT = agora;
    }
  }
  requestAnimationFrame(quadro);
}
inicia().catch(function (e) { document.getElementById('info').textContent = 'Erro: ' + e.message; console.error(e); });
