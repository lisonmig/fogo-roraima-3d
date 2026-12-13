/* gl/nucleo.js — WebGL2 puro: contexto, programas, bloco de uniformes da cena (UBO) e matrizes.
   Regras de precisão (Mali-G72 recusa diferença e já travou uma página):
     - vértice: highp; fragmento: mediump, com highp só em coordenadas de textura (varyings `highp`);
     - TODO uniforme compartilhado entre as duas etapas está no bloco `Cena`, com `highp` explícito
       nos dois lados (o texto do bloco é o mesmo). Samplers e uniformes soltos existem em UMA etapa só.
   Origem da conta deslocada em passos de 64 m: o vértice subtrai uOrg (posições absolutas ficam nos buffers)
   e a matriz uVP é montada em dupla precisão já relativa a essa origem. */

export var PASSO_ORIGEM = 64;
export var UNIDADES = { uCor: 0, uMask: 1, uRuido: 2, uRuidoV: 2, uTempoT: 3, uSil: 4, uAtlasB: 9, uContorno: 10, uSolo: 11, uSombraN: 12, uSerap: 13, uCinza: 14, uFlipFx: 15, uDosselT: 16, uSombraC: 8, uCamadas: 17, uNasc: 18 }; // uSombraC: sombra das copas do alto (copas_alto.js); a 8 é religada pelo anel perto no desenho dele

export var CENA = [
  'layout(std140) uniform Cena{highp mat4 uVP;highp vec4 uCam;highp vec4 uOrg;highp vec4 uFogCor;highp vec4 uSol;highp vec4 uZen;highp vec4 uMisc;highp vec4 uR;highp vec4 uU;highp vec4 uF;highp vec4 uS;highp vec4 uS2;highp vec4 uCam2;};',
  '#define uTempo uCam.w',
  '#define uFogMeia uOrg.w',
  '#define uBrilho uFogCor.a',
  '#define uFase uSol.w',
  '#define uBanda uZen.w',
  '#define uLargFrente uMisc.x',
  '#define uLarguraLinha uMisc.y',
  '#define uVento uMisc.z',
  '#define uLado uMisc.w',
  '#define uPertoAgl uU.w', // altura da câmera sobre o chão (m): o anel perto troca a névoa de mata pela névoa do motor quando se sobe
  '#define uNuvens uF.w', // cobertura de nuvens 0..1 (céu real, ceu_real.js)
  '#define uPertoLig uR.w', // 1 = o anel perto cuida da mata dentro de ~50 m (o médio some ali)
  '#define uLuzCam uS2.x', // luz direta que sobra em cima da câmera sob sombra de nuvem (1 = sol; nuvens.js): o anel perto usa esse valor só
  '#define uExposicao uS2.y', // adaptação da pupila (1 = normal; >1 sob dossel)
  '#define uLente uS2.z', // modo de lente científica (0=Normal, 1=NIR/dNBR, 2=Rede d'Água, 3=Espinha de Peixe)
  '#define uVentoAng uS2.w', // direção do vento (rad) para ondas espaciais na vegetação
  '#define uFiltroCam uCam2.x', // bits dos filtros de camadas (camadas_gl.js; 0 = mundo igual ao de antes)
  '#define uRaioHa uCam2.y', // raio (m) já aceso pela malha de 1 ha (camadas_gl.js; 0 = apagada)
  '#define uRaioFlash uCam2.z', // largura (m) do clarão da frente da malha: ~0,6 s de avanço
  '#define uDestaque uCam2.w', // passivo destacado (passivos.js): 0 = nenhum; senão carIdx*4 + bits (1 APP, 2 RL)
  ''].join('\n');

/* só no vértice: névoa exponencial por distância (meia-distância uFogMeia) */
var VS_COMUM = 'float nevoaD(float d){return clamp(1.-exp2(-d/uFogMeia),0.,.97);}\n' +
  /* sombra das nuvens no chão (nuvens.js): textura que anda com o vento; w = posição relativa a uOrg. 1 = sol, menos = sombra */
  'uniform highp sampler2D uSombraN;\nfloat sombraN(vec3 w){if(uS.w<.005)return 1.;vec2 u=w.xz*uS.z+uS.xy;' +
  /* fora do mapa (12 km) não há sombra: sem isso a borda da textura se esticava até o horizonte em listras */
  'float b=smoothstep(0.,.06,min(min(u.x,u.y),min(1.-u.x,1.-u.y)));return 1.-textureLod(uSombraN,u,0.).r*uS.w*b;}\n';

var cacheErros = [];
function compila(gl, tipo, fonte, nome) {
  var s = gl.createShader(tipo);
  gl.shaderSource(s, fonte); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    var log = gl.getShaderInfoLog(s); cacheErros.push(nome);
    throw new Error('sombreador ' + nome + (tipo === gl.VERTEX_SHADER ? ' (vértice)' : ' (fragmento)') + ': ' + log);
  }
  return s;
}

/* src = { vs, fs, defs? }; devolve { p, u:{nome: local}, nome } */
export function criaPrograma(gl, nome, src) {
  var defs = src.defs || '', cab = '#version 300 es\n' + defs;
  var vs = cab + 'precision highp float;\nprecision highp int;\nprecision highp sampler2D;\n' + CENA + VS_COMUM + src.vs;
  var fs = cab + 'precision mediump float;\nprecision mediump int;\nprecision mediump sampler2D;\n' + CENA + 'out vec4 o;\n' + src.fs;
  var p = gl.createProgram(), v = compila(gl, gl.VERTEX_SHADER, vs, nome), f = compila(gl, gl.FRAGMENT_SHADER, fs, nome);
  gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('ligação ' + nome + ': ' + gl.getProgramInfoLog(p));
  gl.deleteShader(v); gl.deleteShader(f);
  var r = { p: p, u: {}, nome: nome }, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), i;
  gl.useProgram(p);
  for (i = 0; i < n; i++) {
    var nm = gl.getActiveUniform(p, i).name.replace('[0]', ''), loc = gl.getUniformLocation(p, nm);
    if (!loc) continue; // membro do bloco
    r.u[nm] = loc;
    if (UNIDADES[nm] !== undefined) gl.uniform1i(loc, UNIDADES[nm]);
  }
  var bi = gl.getUniformBlockIndex(p, 'Cena');
  if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
  return r;
}

export function abreGL(canvas) {
  return canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: /[?&]prova=1/.test(location.search) });
}

/* UBO da cena: 16 vec4 = 256 bytes (mat4 + 12 vec4). Ordem = bloco `Cena` */
export function criaUBO(gl) {
  var buf = gl.createBuffer(), f = new Float32Array(64);
  gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferData(gl.UNIFORM_BUFFER, f.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buf);
  return { f: f, sobe: function () { gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f); } };
}

/* ---- matrizes (coluna-maior, como o GL) ---- */
export function perspectiva(out, fovy, asp, n, f) {
  var t = 1 / Math.tan(fovy / 2), i;
  for (i = 0; i < 16; i++) out[i] = 0;
  out[0] = t / asp; out[5] = t; out[10] = (f + n) / (n - f); out[11] = -1; out[14] = 2 * f * n / (n - f);
  return out;
}
/* VP = P * V; a câmera olha por yaw/pitch (mesma convenção de navega.js: rotação 'YXZ', olha para -Z) e está em (cx,cy,cz)
   RELATIVO à origem de conta. Devolve também os eixos para o céu. */
export function vistaProj(out, P, cx, cy, cz, yaw, pitch, eixos) {
  var sy = Math.sin(yaw), cy_ = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  var R = [cy_, 0, -sy], U = [sy * sp, cp, cy_ * sp], F = [-sy * cp, sp, -cy_ * cp];
  var V = [R[0], U[0], -F[0], 0, R[1], U[1], -F[1], 0, R[2], U[2], -F[2], 0,
    -(R[0] * cx + R[1] * cy + R[2] * cz), -(U[0] * cx + U[1] * cy + U[2] * cz), F[0] * cx + F[1] * cy + F[2] * cz, 1];
  for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
    var s = 0; for (var k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k];
    out[c * 4 + r] = s;
  }
  if (eixos) { eixos.R = R; eixos.U = U; eixos.F = F; }
  return out;
}

/* ---- buffers ---- */
export function bufferEstatico(gl, alvo, dados) {
  var b = gl.createBuffer(); gl.bindBuffer(alvo, b); gl.bufferData(alvo, dados, gl.STATIC_DRAW); return b;
}
export function bufferDinamico(gl, alvo, dadosOuBytes) {
  var b = gl.createBuffer(); gl.bindBuffer(alvo, b); gl.bufferData(alvo, dadosOuBytes, gl.DYNAMIC_DRAW); return b;
}
/* atributo float: loc, n componentes, stride e deslocamento em floats, divisor opcional */
export function atributo(gl, loc, buf, n, stride, desloc, divisor) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, desloc * 4);
  if (divisor) gl.vertexAttribDivisor(loc, divisor);
}
