/* gl/camadas_gl.js — camadas oficiais no 3D (WebGL2 puro). Ligado por mundo.js; ?camadas=0 desliga.
   - Textura uCamadas (RGBA8UI, 1000x1000, texelFetch) na unidade 17: o tingimento do chão fica em progs_terreno.js
     (tintaCamadas), só com filtro ligado (uCam2.x). Sem filtro, o mundo é o mesmo de antes.
   - "Cerca da lei": divisa de cada imóvel CAR, em parede translúcida de 3 m (opacidade 0,55 no chão, 0 no topo),
     linha clara no chão, linha fraca no topo e postes a cada 10 m. Amostra o chão a cada 15 m. Some com a distância
     (cheia até 150 m, zero a 600 m) e, vista do alto, só a linha do chão fica. Trechos com passivo: vermelho fundo
     pulsando (período 2,5 s, ±25%); os demais: âmbar com metade da opacidade.
     A malha é montada de novo só quando a câmera anda 8 m, e só com os trechos até 600 m dela.
   - Toque no chão: diz qual imóvel CAR é (código, situação, áreas; cicatriz MEDIDA; APP e RL ESTIMADAS).
   Números e regras: camadas.js. Sem nome de dono em nenhum ponto deste arquivo. */
import { calculaCamadas, consultaPonto, FILTROS, BITS_A, malhaHectares, marcaCelulasNaTextura, celulasAcesas } from '../camadas.js';
import { montaOrigem } from '../origem.js';
import { carsNoPonto } from '../car_ponto.js';
import { listaPassivos, textoPainel as textoDosPassivos, passivoId, multaDoPassivo, bordaPassivo } from '../passivos.js';
import { criaPrograma, UNIDADES } from './nucleo.js';

var N_TEX = 1000, PASSO_PAREDE_M = 15, PASSO_POSTE_M = 10, RAIO_CERCA_M = 600, ALTURA_PAREDE_M = 3, BASE_M = 0.1;
/* malha de 1 ha: a frente leva HECT_DURACAO_S do centro até a última célula; o clarão dura ~HECT_FLASH_S */
var HECT_DURACAO_S = 6, HECT_FOLGA_M = 50, HECT_FLASH_S = 0.6;
var MEIA_POSTE_M = 0.15, MEIA_TOPO_M = 0.25, DELTA_MONTAGEM_M = 8, CAP_VERTICES = 60000, BYTES_VERTICE = 32;
var ALCANCE_TOQUE_M = 4000, PASSO_TOQUE_M = 2;
/* ir até um passivo: câmera a 230 m do centro, 230 m acima do chão (~325 m, oblíqua); voo de 1,6 s com suavização */
var IR_AGL_M = 230, IR_DIST_M = 230, IR_DURACAO_S = 1.6; var ARRASTO_CANCELA_PX = 10;
/* parede de destaque: a borda do passivo sobe 45 m (acima da copa, visível do ar); some a menos de 40 m da câmera */
/* perímetro CAR: tipo 3 no sombreador; trechos de 20 m (segue o relevo sem estourar o teto de quadros) */
var TIPO_PAREDE_CAR = 3, CAR_PASSO_M = 20, CAR_FAIXA_POR_M = 0.006;
var FITA_ALT_M = 2.3, FITA_BASE_M = 0.2, COPA_FOLGA_M = 0.5, FAIXA_MEIA_M = 1.5, PAREDE_PASSO_M = 15, PAREDE_MAX_QUADS = 3000, PAREDE_RAIO_M = 900, PAREDE_DELTA_M = 25;
var DEST_VS = 'layout(location=0)in vec3 aP;layout(location=1)in float aK;layout(location=2)in float aT;\n' +
  'out highp vec3 vC;out mediump float vA;out mediump float vF;\n' +
  'void main(){vec3 w=aP-uOrg.xyz;float d=length(uCam.xyz-w);\n' +
  /* nada aparece a menos de 40 m da câmera; do alto (acima de ~700 m) a fita some e fica o contorno do chão */
  'float car=step(2.5,aT);\n' +
  /* perímetro do CAR (tipo 3): aparece inteiro, de perto (a partir de 15 m), de longe e do alto */
  'float fd=mix(smoothstep(40.,120.,d)*(1.-smoothstep(600.,1000.,d)),smoothstep(15.,40.,d),car);\n' +
  'float fa=mix(1.-smoothstep(260.,700.,uCam.y-aP.y),1.,car);\n' +
  /* linha forte na base (k=0) e no topo (k=1); corpo translúcido; respiração suave, sem brilho aditivo */
  'float borda=max(1.-smoothstep(0.,.14,aK),smoothstep(.86,1.,aK));\n' +
  'float pulso=1.+.12*sin(uTempo*2.513);\n' +
  'float a=(.22+.66*borda)*pulso*fa*fd;\n' +
  /* tipo: 1 APP (vermelho-laranja), 2 RL (âmbar), mesmas cores do chão (progs_terreno.js); 3 perímetro CAR (ciano) */
  'vC=aT<1.5?vec3(1.,.353,.212):aT<2.5?vec3(1.,.69,.125):vec3(.5,.89,1.);\n' +
  'vA=clamp(a,0.,1.);vF=nevoaD(d);gl_Position=uVP*vec4(w,1.);}';
/* tipos de vértice: 0 base da parede e do poste (opacidade 0,18); 1 topo (0); 2 linha clara no chão (0,9);
   3 linha fraca no topo (0,25); 4 halo escuro em volta da linha do chão (0,5) */
var K_BASE = 0, K_TOPO = 1, K_LINHA_CHAO = 2, K_LINHA_TOPO = 3, K_HALO = 4;
/* cada vértice: posição, tipo, passivo (0/1), normal horizontal (nx, nz) e lado (-1, 0 ou +1: largura da linha) */
var CERCA_VS = 'layout(location=0)in vec3 aP;layout(location=1)in float aK;layout(location=2)in float aG;layout(location=3)in vec2 aN;layout(location=4)in float aS;\n' +
  'out highp vec3 vC;out mediump float vA;out mediump float vF;\n' +
  'void main(){float h=max(uCam.y-aP.y,1.);\n' +
  /* meia largura: poste/topo 0,15 a 0,25 m; linha do chão 0,8 m em tela (~2 px); halo ~2 px a mais */
  'float hw=aK<1.5?.15:(aK<2.5?max(.4,.0018*h):(aK<3.5?.25:max(.8,.0036*h)));\n' +
  'vec3 p=aP+vec3(aN.x,0.,aN.y)*aS*hw;vec3 w=p-uOrg.xyz;float d=length(uCam.xyz-w);\n' +
  /* cheia até 150 m, some em 600 m; some a menos de 2 a 4 m da câmera (não cobre a visão) */
  'float fd=(1.-smoothstep(150.,600.,d))*smoothstep(2.,4.,d);\n' +
  /* do alto: paredes e topo somem (câmera 40 a 90 m acima); linha do chão e halo ficam */
  'float fa=1.-smoothstep(40.,90.,uCam.y-aP.y);\n' +
  'bool linhaChao=aK>1.5&&aK<2.5;bool halo=aK>3.5;\n' +
  'float a=aK<.5?.18:(aK<1.5?0.:(aK<2.5?.9:(aK<3.5?.25:.5)));\n' +
  'a*=(linhaChao||halo)?1.:fa;a*=fd;\n' +
  'if(aG>.5){a*=1.+.25*sin(uTempo*2.513);vC=halo?vec3(.04,.035,.03):(linhaChao?mix(vec3(.85,.12,.08),vec3(1.),.25):vec3(.85,.12,.08));}\n' +
  /* neutro: linha clara #FFE08A no chão, parede azul-esverdeada, halo escuro */
  'else{vC=halo?vec3(.04,.035,.03):(linhaChao?vec3(1.,.878,.541):vec3(.25,.75,.72));}\n' +
  'vA=clamp(a,0.,1.);vF=nevoaD(d);gl_Position=uVP*vec4(w,1.);}';
var CERCA_FS = 'in highp vec3 vC;in mediump float vA;in mediump float vF;\n' +
  'void main(){o=vec4(mix(vC,uFogCor.rgb,vF),clamp(vA*(1.-vF),0.,1.));}';

function criaTexCamadas(gl, rgba) {
  var t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UNIDADES.uCamadas); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, N_TEX, N_TEX, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, rgba);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  return t;
}

/* trecho sobre a borda da área (corte do recorte, não divisa de imóvel): não vira cerca */
function naBordaDaArea(a, b, meia) {
  var e = meia - 0.6, t = 0.6;
  var emX = Math.abs(a[0]) > e && Math.abs(b[0]) > e && Math.abs(a[0] - b[0]) < t && Math.sign(a[0]) === Math.sign(b[0]);
  var emZ = Math.abs(a[1]) > e && Math.abs(b[1]) > e && Math.abs(a[1] - b[1]) < t && Math.sign(a[1]) === Math.sign(b[1]);
  return emX || emZ;
}

/* pontos ao longo do anel a cada `passo` metros (cada aresta com subpassos iguais) */
function amostraAnel(anel, passo) {
  var pts = [], q = anel.length / 2, i, j;
  for (i = 0; i < q; i++) {
    var a = [anel[2 * i], anel[2 * i + 1]], b = [anel[2 * ((i + 1) % q)], anel[2 * ((i + 1) % q) + 1]];
    var s = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / passo));
    for (j = 0; j < s; j++) pts.push([a[0] + (b[0] - a[0]) * j / s, a[1] + (b[1] - a[1]) * j / s]);
  }
  return pts;
}

/* tangente unitária em cada ponto (vizinhos do anel) */
function tangentes(pts) {
  var n = pts.length, out = [];
  for (var i = 0; i < n; i++) {
    var a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    out.push([tx / l, tz / l]);
  }
  return out;
}

/* prepara UM anel uma vez: parede (a cada 15 m, com chão, passivo e borda) e postes (a cada 10 m) */
function preparaAnel(anel, altura, passivoEm, meia) {
  var p15 = amostraAnel(anel, PASSO_PAREDE_M), t15 = tangentes(p15), n15 = p15.length;
  var parede = new Float32Array(n15 * 7), i, o;
  for (i = 0; i < n15; i++) {
    var p = p15[i], q = p15[(i + 1) % n15], x = p[0], z = p[1];
    o = i * 7;
    parede[o] = x; parede[o + 1] = z; parede[o + 2] = altura(x, z);
    parede[o + 3] = t15[i][0]; parede[o + 4] = t15[i][1];
    parede[o + 5] = passivoEm(x, z) || passivoEm((x + q[0]) / 2, (z + q[1]) / 2) ? 1 : 0;
    parede[o + 6] = naBordaDaArea(p, q, meia) ? 1 : 0;
  }
  var p10 = amostraAnel(anel, PASSO_POSTE_M), t10 = tangentes(p10), n10 = p10.length;
  var poste = new Float32Array(n10 * 6);
  for (i = 0; i < n10; i++) {
    o = i * 6;
    poste[o] = p10[i][0]; poste[o + 1] = p10[i][1]; poste[o + 2] = altura(p10[i][0], p10[i][1]);
    poste[o + 3] = t10[i][0]; poste[o + 4] = t10[i][1]; poste[o + 5] = passivoEm(p10[i][0], p10[i][1]) ? 1 : 0;
  }
  var minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (i = 0; i < n15; i++) { minX = Math.min(minX, parede[i * 7]); maxX = Math.max(maxX, parede[i * 7]); minZ = Math.min(minZ, parede[i * 7 + 1]); maxZ = Math.max(maxZ, parede[i * 7 + 1]); }
  return { parede: parede, nParede: n15, poste: poste, nPoste: n10, caixa: [minX, minZ, maxX, maxZ] };
}

/* distância da câmera à caixa do anel (0 se dentro) */
function distCaixa(c, cx, cz) {
  var dx = Math.max(c[0] - cx, 0, cx - c[2]), dz = Math.max(c[1] - cz, 0, cz - c[3]);
  return Math.hypot(dx, dz);
}

/* monta os vértices visíveis a partir de cx,cz em `buf` (8 floats por vértice). Devolve o nº de vértices */
function montaCerca(aneis, buf, cx, cz) {
  var k = 0, nv = 0, truncou = false;
  function vert(x, y, z, tipo, pas, nx, nz, lado) {
    if (nv >= CAP_VERTICES) { truncou = true; return; }
    buf[k++] = x; buf[k++] = y; buf[k++] = z; buf[k++] = tipo; buf[k++] = pas; buf[k++] = nx; buf[k++] = nz; buf[k++] = lado; nv++;
  }
  /* uma faixa (dois triângulos) entre os pontos i e j, com largura nos dois lados da linha */
  function faixa(xi, yi, zi, xj, yj, zj, nxi, nzi, nxj, nzj, tipo, pas) {
    vert(xi, yi, zi, tipo, pas, nxi, nzi, 1); vert(xi, yi, zi, tipo, pas, nxi, nzi, -1); vert(xj, yj, zj, tipo, pas, nxj, nzj, 1);
    vert(xj, yj, zj, tipo, pas, nxj, nzj, 1); vert(xi, yi, zi, tipo, pas, nxi, nzi, -1); vert(xj, yj, zj, tipo, pas, nxj, nzj, -1);
  }
  function raio(x, z) { return Math.hypot(x - cx, z - cz); }
  aneis.forEach(function (r) {
    if (distCaixa(r.caixa, cx, cz) > RAIO_CERCA_M) return;
    var P = r.parede, n = r.nParede, i, j;
    for (i = 0; i < n; i++) {
      j = (i + 1) % n;
      var oi = i * 7, oj = j * 7, xi = P[oi], zi = P[oi + 1], xj = P[oj], zj = P[oj + 1];
      if (P[oi + 6] || raio(xi, zi) > RAIO_CERCA_M || raio(xj, zj) > RAIO_CERCA_M) continue;
      var pas = (P[oi + 5] || P[oj + 5]) ? 1 : 0;
      var nxi = -P[oi + 4], nzi = P[oi + 3], nxj = -P[oj + 4], nzj = P[oj + 3];
      var yi = P[oi + 2], yj = P[oj + 2], yc = 0.05;
      // parede: base (opacidade 0,18) e topo (0) nos extremos do trecho, 3 m de altura
      vert(xi, yi + BASE_M, zi, K_BASE, pas, 0, 0, 0); vert(xi, yi + ALTURA_PAREDE_M, zi, K_TOPO, pas, 0, 0, 0); vert(xj, yj + BASE_M, zj, K_BASE, pas, 0, 0, 0);
      vert(xj, yj + BASE_M, zj, K_BASE, pas, 0, 0, 0); vert(xi, yi + ALTURA_PAREDE_M, zi, K_TOPO, pas, 0, 0, 0); vert(xj, yj + ALTURA_PAREDE_M, zj, K_TOPO, pas, 0, 0, 0);
      // halo escuro, linha clara e linha fraca do topo (faixas com largura dada no shader)
      faixa(xi, yi + yc, zi, xj, yj + yc, zj, nxi, nzi, nxj, nzj, K_HALO, pas);
      faixa(xi, yi + yc, zi, xj, yj + yc, zj, nxi, nzi, nxj, nzj, K_LINHA_CHAO, pas);
      faixa(xi, yi + ALTURA_PAREDE_M, zi, xj, yj + ALTURA_PAREDE_M, zj, nxi, nzi, nxj, nzj, K_LINHA_TOPO, pas);
    }
    var Q = r.poste, m = r.nPoste;
    for (i = 0; i < m; i++) {
      var o = i * 6, x = Q[o], z = Q[o + 1];
      if (raio(x, z) > RAIO_CERCA_M) continue;
      var y = Q[o + 2], px = Q[o + 3], pz = Q[o + 4], pp = Q[o + 5], nx = -pz, nz = px;
      // poste: faixa vertical de 0,3 m, da base ao topo; o sombreador abre a largura pelo lado (-1 / +1)
      vert(x, y + BASE_M, z, K_BASE, pp, nx, nz, -1); vert(x, y + BASE_M, z, K_BASE, pp, nx, nz, 1); vert(x, y + ALTURA_PAREDE_M, z, K_TOPO, pp, nx, nz, 1);
      vert(x, y + BASE_M, z, K_BASE, pp, nx, nz, -1); vert(x, y + ALTURA_PAREDE_M, z, K_TOPO, pp, nx, nz, 1); vert(x, y + ALTURA_PAREDE_M, z, K_TOPO, pp, nx, nz, -1);
    }
  });
  return { n: nv, truncou: truncou };
}

function textoDoToque(saida, x, z) {
  var q = consultaPonto(saida, x, z);
  if (!q) return 'fora da área';
  if (!q.car) return 'nenhum imóvel do CAR aqui (ponto sem registro no SICAR)';
  var c = q.car;
  return 'Imóvel CAR ' + c.cod + ' (MEDIDO, registro do SICAR; situação autodeclarada)\n' +
    'Situação: ' + c.situacao + '\n' +
    'Área do imóvel: ' + c.areaHa + ' ha (MEDIDO, SICAR)\n' +
    'Cicatriz: ' + c.cicatrizHa + ' ha (MEDIDO, INPE)\n' +
    'Em APP estimada: ' + c.appHa + ' ha (ESTIMADO: APP por drenagem do relevo + Lei 12.651 art. 4º)\n' +
    'Possível déficit de reserva legal: ' + c.rlHa + ' ha (ESTIMADO pela regra; sem o mapa de RL do SICAR)';
}

function pontoNoChao(pose, dir, altura) {
  var ox = pose.x, oy = pose.y, oz = pose.z, prev = 0, t;
  for (t = PASSO_TOQUE_M; t <= ALCANCE_TOQUE_M; t += PASSO_TOQUE_M) {
    var x = ox + dir[0] * t, y = oy + dir[1] * t, z = oz + dir[2] * t;
    if (y <= altura(x, z)) {
      var a = prev, b = t;
      for (var k = 0; k < 12; k++) {
        var mdt = (a + b) / 2, mx = ox + dir[0] * mdt, my = oy + dir[1] * mdt, mz = oz + dir[2] * mdt;
        if (my <= altura(mx, mz)) b = mdt; else a = mdt;
      }
      return { x: ox + dir[0] * b, z: oz + dir[2] * b };
    }
    prev = t;
  }
  return null;
}
/* raio da câmera no pixel (px, py) da tela: mesma convenção de vistaProj (cena) */
function raioDoToque(pose, fov, w, h, px, py) {
  var sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw), sp = Math.sin(pose.pitch), cp = Math.cos(pose.pitch);
  var Rv = [cy, 0, -sy], Uv = [sy * sp, cp, cy * sp], Fv = [-sy * cp, sp, -cy * cp];
  var t = Math.tan(fov / 2), nx = (px / w) * 2 - 1, ny = 1 - (py / h) * 2;
  return [0, 1, 2].map(function (k) { return Fv[k] + nx * t * (w / h) * Rv[k] + ny * t * Uv[k]; });
}

/* ativa as camadas da área. Devolve null se o camadas.json não existe (o mundo segue igual). */
export async function ativaCamadas(o) {
  var gl = o.gl, R = o.R, U = o.U, campo = o.campo;
  var altura = campo.chao || campo.altura;
  var resp = await fetch('../../mundo/dados/' + encodeURIComponent(o.id) + '/camadas.json', { cache: 'no-cache' }).catch(function () { return null; });
  if (!resp || !resp.ok) return null;
  var dadosCam = await resp.json(), t0 = performance.now();
  var saida = calculaCamadas({ camadas: dadosCam, area: o.area, mascara: o.mascara, classe: campo.classe });
  var t1 = performance.now();
  var meia = saida.lado / 2, n = saida.n, m = saida.lado / n;
  function passivoEm(x, z) {
    var i = Math.floor((x + meia) / m), j = Math.floor((z + meia) / m);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    return (saida.rgba[(j * n + i) * 4 + 3] & 3) ? 1 : 0;
  }
  // cada anel de cada CAR é preparado à parte (um imóvel pode ter várias partes; não se liga uma à outra)
  var aneis = [];
  dadosCam.car.forEach(function (c) { (c.aneis || []).forEach(function (r) { if (r.length >= 6) aneis.push(preparaAnel(r, altura, passivoEm, meia)); }); });
  var t2 = performance.now();
  var malha = malhaHectares(saida); marcaCelulasNaTextura(saida, malha); // bits 7 e 6 do canal B (células com passivo)
  var tex = criaTexCamadas(gl, saida.rgba);
  var prog = criaPrograma(gl, 'camadas_cerca', { vs: CERCA_VS, fs: CERCA_FS });
  var buf = new Float32Array(CAP_VERTICES * 8), vbo = gl.createBuffer(), vao = gl.createVertexArray(), nVerts = 0, ultimo = null;
  var progDest = criaPrograma(gl, 'destaque_parede', { vs: DEST_VS, fs: CERCA_FS });
  var bufDest = new Float32Array(PAREDE_MAX_QUADS * 6 * 5), vboDest = gl.createBuffer(), vaoDest = gl.createVertexArray(), nVertsDest = 0, bordas = new Map();
  var parede = null, paredeCam = null, paredeCortada = false;
  gl.bindVertexArray(vaoDest);
  gl.bindBuffer(gl.ARRAY_BUFFER, vboDest); gl.bufferData(gl.ARRAY_BUFFER, bufDest.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
  gl.bindVertexArray(null);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, BYTES_VERTICE, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, BYTES_VERTICE, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, BYTES_VERTICE, 16);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, BYTES_VERTICE, 20);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, BYTES_VERTICE, 28);
  gl.bindVertexArray(null);
  var bits = 0, hect = { t: 1, ativo: false }; // t: avanço da frente da malha de 1 ha (0 a 1)
  /* passivos: lista, filtro de tipo ('todos', 'APP' ou 'RL'), destaque de um item e voo até ele */
  var lista = listaPassivos(saida), porId = {}, tipoFiltro = 'todos', destacado = null, escutas = [], voo = null;
  lista.forEach(function (it) { porId[it.id] = it; });
  function avisa() { escutas.forEach(function (f) { f(); }); }
  var escutasVoo = [];
  function avisaVoo() { escutasVoo.forEach(function (f) { f(); }); }
  /* qualquer movimento da pessoa cancela o voo: arrastar, teclas de movimento, joystick e setas */
  function cancelaVoo() { voo = null; }
  /* parede da borda do passivo destacado: só os trechos perto da câmera (os mais próximos primeiro), até o teto de
     quadros; cada trecho é cortado a cada 15 m e sobe do chão a 45 m (DEST_VS). Montada de novo quando a câmera anda. */
  function montaParede(p) {
    var ordem = [], k = 0, quads = 0, cortou = false, tipo = 0;
    /* perímetro CAR visto do alto: a faixa engrossa com a altura da câmera para não sumir (1,5 m no chão, ~8 m a 1.400 m) */
    var meiaCar = Math.max(FAIXA_MEIA_M, (p.y - altura(p.x, p.z)) * CAR_FAIXA_POR_M);
    parede.grupos.forEach(function (gr) {
      gr.segs.forEach(function (sg) {
        var d = Math.hypot((sg[0] + sg[2]) / 2 - p.x, (sg[1] + sg[3]) / 2 - p.z);
        if (d <= gr.raio) ordem.push({ sg: sg, d: d, tipo: gr.tipo, passo: gr.passo });
      });
    });
    ordem.sort(function (u, v) { return u.d - v.d; });
    function vert(x, y, z, kk) { bufDest[k++] = x; bufDest[k++] = y; bufDest[k++] = z; bufDest[k++] = kk; bufDest[k++] = tipo; }
    /* faixa horizontal (vista de cima): ± meia largura em volta do trecho, na altura y; as bordas (k=0 e k=1) saem nítidas */
    function faixaH(ax, az, bx, bz, yA, yB, meia) {
      var comp = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / comp * meia, nz = (bx - ax) / comp * meia;
      vert(ax - nx, yA, az - nz, 0); vert(ax + nx, yA, az + nz, 1); vert(bx - nx, yB, bz - nz, 0);
      vert(bx - nx, yB, bz - nz, 0); vert(ax + nx, yA, az + nz, 1); vert(bx + nx, yB, bz + nz, 1);
    }
    /* uma fita de altura h a partir de y0 (chão ou topo da copa): base em k=0, topo em k=1 */
    function fita(ax, az, bx, bz, y0A, y0B, h) {
      vert(ax, y0A, az, 0); vert(ax, y0A + h, az, 1); vert(bx, y0B, bz, 0);
      vert(bx, y0B, bz, 0); vert(ax, y0A + h, az, 1); vert(bx, y0B + h, bz, 1);
    }
    for (var n = 0; n < ordem.length && !cortou; n++) {
      var sg = ordem[n].sg, comp = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]), passos = Math.max(1, Math.ceil(comp / ordem[n].passo));
      tipo = ordem[n].tipo;
      for (var s = 0; s < passos; s++) {
        if (quads + 2 > PAREDE_MAX_QUADS) { cortou = true; break; }
        var t0 = s / passos, t1 = (s + 1) / passos;
        var ax = sg[0] + (sg[2] - sg[0]) * t0, az = sg[1] + (sg[3] - sg[1]) * t0, bx = sg[0] + (sg[2] - sg[0]) * t1, bz = sg[1] + (sg[3] - sg[1]) * t1;
        var gA = altura(ax, az), gB = altura(bx, bz), cA = campo.dossel ? campo.dossel(ax, az) : 0, cB = campo.dossel ? campo.dossel(bx, bz) : 0;
        fita(ax, az, bx, bz, gA + FITA_BASE_M, gB + FITA_BASE_M, FITA_ALT_M);
        faixaH(ax, az, bx, bz, gA + cA + COPA_FOLGA_M, gB + cB + COPA_FOLGA_M, tipo === TIPO_PAREDE_CAR ? meiaCar : FAIXA_MEIA_M);
        quads += 2;
      }
    }
    nVertsDest = k / 5;
    if (nVertsDest) { gl.bindBuffer(gl.ARRAY_BUFFER, vboDest); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bufDest, 0, k); }
    if (cortou && !paredeCortada) { paredeCortada = true; saida.avisos.push('destaque: fita só nos trechos perto da câmera (limite de desenho)'); }
  }
  /* uma só máscara (uCam2.x) para filtros, tipo e destaque; uCam2.w = carIdx*4 + bits do tipo destacado (sombreador, progs_terreno.js) */
  function aplicaBits() {
    var eff = bits;
    if (tipoFiltro !== 'todos') eff |= FILTROS.PASSIVO | (tipoFiltro === 'APP' ? FILTROS.PASS_APP : FILTROS.PASS_RL);
    if (destacado) eff |= FILTROS.DESTAQUE;
    U.filtroCam = eff ? (eff | ((bits || tipoFiltro !== 'todos') ? FILTROS.MALHA : 0)) : 0;
    U.destaque = destacado ? destacado.valor : 0;
  }
  function valorDestaque(id) { var m = /^(\d+)-(APP|RL)$/.exec(id || ''); return m && porId[id] ? (+m[1]) * 4 + (m[2] === 'APP' ? 1 : 2) : 0; }
  /* o passivo fica destacado; o voo (irAte) é só o movimento da câmera */
  function destaca(id) {
    var v = valorDestaque(id); destacado = v ? { id: id, valor: v } : null;
    if (v && !bordas.has(id)) bordas.set(id, bordaPassivo(saida, porId[id], Infinity));
    refazParede(); aplicaBits(); avisa();
  }
  /* perímetros declarados dos imóveis CAR tocados (car_ponto.js): todos os sobrepostos, no tamanho real */
  var carsDestacados = [];
  function destacaCars(cars) { carsDestacados = cars || []; refazParede(); }
  /* a parede junta o passivo destacado e os perímetros CAR; é montada no próximo quadro, perto da câmera */
  function refazParede() {
    var grupos = [];
    if (destacado) grupos.push({ segs: bordas.get(destacado.id).segs, tipo: destacado.valor % 4, raio: PAREDE_RAIO_M, passo: PAREDE_PASSO_M });
    carsDestacados.forEach(function (c) { grupos.push({ segs: c.segs, tipo: TIPO_PAREDE_CAR, raio: Infinity, passo: CAR_PASSO_M }); });
    if (grupos.length) { parede = { grupos: grupos }; paredeCam = null; } else { parede = null; nVertsDest = 0; }
  }
  /* ponto de vista oblíquo: fica do lado de onde a câmera já vem (ou do sul, se estiver em cima do alvo) */
  function alvoIr(it, p) {
    var bx = p.x - it.centro.x, bz = p.z - it.centro.z;
    if (Math.hypot(bx, bz) < 1) { bx = 0; bz = 1; }
    var l = Math.hypot(bx, bz);
    var x = it.centro.x + bx / l * IR_DIST_M, z = it.centro.z + bz / l * IR_DIST_M;
    return { x: x, z: z, agl: IR_AGL_M, yaw: Math.atan2(-(it.centro.x - x), -(it.centro.z - z)), pitch: -Math.atan2(IR_AGL_M, IR_DIST_M) };
  }
  function ang(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
  /* voo: a cada quadro (depois de nav.atualiza), a pose anda de 'de' até 'para' com suavização */
  function avancaVoo(dt) {
    if (!voo || !o.poe) return;
    voo.t = Math.min(1, voo.t + dt / IR_DURACAO_S);
    var e = voo.t * voo.t * (3 - 2 * voo.t), de = voo.de, pa = voo.para;
    o.poe(de.x + (pa.x - de.x) * e, de.z + (pa.z - de.z) * e, de.agl + (pa.agl - de.agl) * e,
      de.yaw + ang(pa.yaw - de.yaw) * e, de.pitch + (pa.pitch - de.pitch) * e);
    if (voo.t >= 1) voo = null;
  }
  /* arrastar (mouse ou dedo) durante o voo cancela o voo: a pessoa volta a mandar na câmera */
  var ponteiro = null;
  document.addEventListener('pointerdown', function (e) { ponteiro = { x: e.clientX, y: e.clientY }; }, true);
  document.addEventListener('pointermove', function (e) {
    if (!voo || !ponteiro || (e.buttons & 1) === 0) return;
    if (Math.hypot(e.clientX - ponteiro.x, e.clientY - ponteiro.y) > ARRASTO_CANCELA_PX) cancelaVoo();
  }, true);
  document.addEventListener('pointerup', function () { ponteiro = null; }, true);
  var TECLAS_MOVE = { w: 1, a: 1, s: 1, d: 1, q: 1, e: 1, shift: 1, arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1 };
  document.addEventListener('keydown', function (e) { if (TECLAS_MOVE[String(e.key).toLowerCase()]) cancelaVoo(); }, true);
  document.addEventListener('pointerdown', function (e) { if (e.target && e.target.closest && e.target.closest('#joy, #botoes')) cancelaVoo(); }, true);
  /* passivos sob o toque: APP (com ou sem CAR) e RL (só com CAR); ids em passivos.js */
  function passivosNoPonto(q) {
    if (!q) return [];
    var out = [], id0 = q.car ? q.car.id : 0;
    if ((q.a & BITS_A.APP_CIC) && porId[passivoId(id0, 'APP')]) out.push(porId[passivoId(id0, 'APP')]);
    if ((q.a & BITS_A.RL_CIC) && q.car && porId[passivoId(id0, 'RL')]) out.push(porId[passivoId(id0, 'RL')]);
    return out;
  }
  function raioAceso() { return hect.t * (malha.raioMax + HECT_FOLGA_M); }
  /* roda antes do desenho do quadro (extra de R.extras): o raio entra no UBO deste quadro */
  function avancaHectares(dt) {
    if (hect.ativo && hect.t < 1) hect.t = Math.min(1, hect.t + dt / HECT_DURACAO_S);
    U.raioHa = hect.ativo ? raioAceso() : 0;
    /* clarão só durante a frente: ao terminar (t = 1) zera, para não ficar brilho permanente nas células */
    U.raioFlash = hect.ativo && hect.t < 1 ? Math.max(1, (malha.raioMax + HECT_FOLGA_M) / HECT_DURACAO_S * HECT_FLASH_S) : 0;
  }
  R.extras.push({ atualiza: function (dt) { avancaHectares(dt); avancaVoo(dt); }, desenha: function () {} });
  /* monta a cerca de novo quando a câmera andou o bastante (ou na primeira vez) */
  function desenhaCerca(Rr, glr) {
    var p = o.pose();
    if (!ultimo || Math.hypot(p.x - ultimo.x, p.z - ultimo.z) > DELTA_MONTAGEM_M) {
      var r = montaCerca(aneis, buf, p.x, p.z); nVerts = r.n; ultimo = { x: p.x, z: p.z };
      if (r.truncou && !C.truncou) { C.truncou = true; saida.avisos.push('cerca: trechos demais perto da câmera; alguns não aparecem'); }
      glr.bindBuffer(glr.ARRAY_BUFFER, vbo); glr.bufferSubData(glr.ARRAY_BUFFER, 0, buf, 0, nVerts * 8);
    }
    if (!nVerts) return;
    Rr.usa(prog); glr.bindVertexArray(vao); glr.drawArrays(glr.TRIANGLES, 0, nVerts);
    Rr.conta(nVerts, 1); glr.bindVertexArray(null);
  }
  var C = {
    saida: saida, tex: tex, aneis: aneis, malha: malha, avisos: saida.avisos, tempos: { calcMs: Math.round(t1 - t0), prepMs: Math.round(t2 - t1), texMs: 0 },
    filtros: function () { return bits; },
    /* bits de FILTROS; a malha da grade acende sozinha quando há algum filtro. Ligar a malha de 1 ha recomeça a frente */
    defineFiltros: function (b) {
      var eraHect = (bits & FILTROS.HECTARES) !== 0;
      bits = b | 0;
      if (!eraHect && (bits & FILTROS.HECTARES)) hect.t = 0;
      hect.ativo = (bits & FILTROS.HECTARES) !== 0;
      aplicaBits();
    },
    /* passivos (passivos.js): lista, filtro de tipo, destaque, voo e texto para o painel. Nada aparece na tela sem o painel */
    passivos: lista,
    filtrarTipo: function (t) { tipoFiltro = t === 'APP' || t === 'RL' ? t : 'todos'; aplicaBits(); avisa(); return tipoFiltro; },
    destacar: function (id) { destaca(id || null); },
    destacarCars: function (cars) { destacaCars(cars); },
    irAte: function (id) {
      var it = porId[id]; if (!it || !o.poe) return false;
      avisaVoo(); destaca(id); var p = o.pose(), agl = p.y - altura(p.x, p.z), a = alvoIr(it, p);
      voo = { t: 0, de: { x: p.x, z: p.z, agl: agl, yaw: p.yaw, pitch: p.pitch }, para: a };
      return true;
    },
    aoMudar: function (f) { escutas.push(f); },
    aoIrAte: function (f) { escutasVoo.push(f); },
    destacado: function () { return destacado ? destacado.id : null; },
    textoPainel: function () { return textoDosPassivos(lista, saida.totais, tipoFiltro); },
    /* números da malha no instante: quantas células estão acesas e o que elas somam (para o painel) */
    estadoHectares: function () {
      var raio = hect.ativo ? raioAceso() : 0, c = celulasAcesas(malha, raio);
      return { ativo: hect.ativo, progresso: hect.t, raio: raio, acesas: c.n, total: c.total, appHa: c.appHa, rlHa: c.rlHa, passHa: c.passHa };
    },
    /* cerca (o desenho de cima) e parede de destaque: no mesmo passo transparente, 1 draw a mais só com destaque */
    desenhaTransp: function (Rr, glr) {
      if (bits & FILTROS.CAR) desenhaCerca(Rr, glr);
      if (parede) {
        var pc = o.pose();
        if (!paredeCam || Math.hypot(pc.x - paredeCam.x, pc.z - paredeCam.z) > PAREDE_DELTA_M || Math.abs(pc.y - paredeCam.y) > PAREDE_DELTA_M) { paredeCam = { x: pc.x, y: pc.y, z: pc.z }; montaParede(pc); }
      }
      if (nVertsDest) { Rr.usa(progDest); glr.bindVertexArray(vaoDest); glr.drawArrays(glr.TRIANGLES, 0, nVertsDest); Rr.conta(nVertsDest, 1); glr.bindVertexArray(null); }
    },
    /* toque no chão: { ok, x, z, texto (versão curta, como antes), origem (linhas do cartão, origem.js) } */
    toque: function (px, py) {
      var p = o.pose(), dir = raioDoToque(p, R.fov, R.w, R.h, px, py), hit = pontoNoChao(p, dir, altura);
      if (!hit) return { ok: false, texto: 'toque fora do chão', origem: null, passivoIds: [], cars: [] };
      var q = consultaPonto(saida, hit.x, hit.z), pas = passivosNoPonto(q).sort(function (u, v) { return v.ha - u.ha; });
      var cars = carsNoPonto(dadosCam.car, hit.x, hit.z);
      return {
        ok: true, x: hit.x, z: hit.z, texto: textoDoToque(saida, hit.x, hit.z), passivoIds: pas.map(function (it) { return it.id; }), cars: cars,
        origem: montaOrigem({ consulta: q, classe: campo.classe(hit.x, hit.z), x: hit.x, z: hit.z, cars: cars,
          area: o.area, camadasJson: dadosCam, malha: malha,
          passivos: pas.map(function (it, i) { return { item: it, multa: multaDoPassivo(it), maior: pas.length > 1 && i === 0 }; }) })
      };
    }
  };
  R.extrasTransp.push({ desenhaTransp: C.desenhaTransp });
  return C;
}

export { textoDoToque };
