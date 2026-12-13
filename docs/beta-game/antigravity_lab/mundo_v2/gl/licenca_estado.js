/* gl/licenca_estado.js — Licenças de fogo (FEMARH) como redomas translúcidas sobre o estado inteiro.
   - Uma redoma por autorização: centro e área MEDIDOS (registro FEMARH); raio ESTIMADO a partir da área declarada.
   - Cor por classe: a verde (fogo dentro do prazo), b laranja-avermelhado (fogo fora do prazo: indício),
     c cinza-azulado (sem fogo detectado), d cinza claro (sem dado de satélite no período).
   - 1 desenho instanciado; cada redoma tem 60 triângulos. Raio visível mínimo cresce com a distância da câmera.
   - Filtro por ano do início da autorização (padrão: o ano mais recente). */
import { criaPrograma, bufferEstatico } from './nucleo.js';
import { ROTULO_CLASSE, linhasLicenca } from './licenca_logica.js';
import { PainelLegendas } from '../painel_legendas.js';

var R_TERRA = 6371000.0;
var CURVA = (1 / (2 * R_TERRA)).toExponential(6);
var SEGMENTOS = 12;
var ANEIS = [[0.0, 1.0], [0.5, 0.866], [0.866, 0.5]]; // [altura, raio] de cada anel (1 = base)
var VERT_POR_DOMO = 180; // 60 triângulos
var CAMPOS_INST = 5; // x, z, raioM, yBase, classe
var CLASSES = ['a', 'b', 'c', 'd', 'e'];
var ALTURA_MAX_DOMO = 60.0; // m: a redoma nunca vira parede
var DISTANCIA_FADE_NEAR = [120.0, 300.0]; // m: some de perto, para não cortar a tela
var PONTOS_BORDA = 12;

var VS = `
layout(location=0) in vec3 aDomo;
layout(location=1) in vec4 iInst;
layout(location=2) in float iClasse;
out mediump vec4 vCor;
out mediump float vFog;
void main() {
  vec3 w = vec3(iInst.x, iInst.w, iInst.y) - uOrg.xyz;
  vec2 rel = w.xz - uCam.xz;
  float dist = length(uCam.xyz - w);
  float rr = max(iInst.z, dist * 0.018);
  float hh = min(rr * 0.34, ${ALTURA_MAX_DOMO.toFixed(1)});
  vec3 p = w + vec3(aDomo.x * rr, aDomo.y * hh, aDomo.z * rr);
  vec2 rel2 = p.xz - uCam.xz;
  p.y -= dot(rel2, rel2) * ${CURVA};
  int k = int(iClasse + 0.5);
  vec3 cor = k == 0 ? vec3(0.30, 0.90, 0.48) : (k == 1 ? vec3(1.0, 0.40, 0.16) : (k == 2 ? vec3(0.56, 0.68, 0.84) : (k == 3 ? vec3(0.70, 0.70, 0.68) : vec3(0.55, 0.55, 0.53))));
  float alfa = k == 0 ? 0.20 : (k == 1 ? 0.22 : (k == 2 ? 0.13 : (k == 3 ? 0.06 : 0.09)));
  /* borda (base do domo) mais firme que o topo: o contorno do círculo fica legível sem pintar a área toda */
  float borda = mix(1.9, 0.5, smoothstep(0.0, 0.7, aDomo.y));
  float fade = 1.0 - smoothstep(60000.0, 220000.0, dist);
  float perto = smoothstep(${DISTANCIA_FADE_NEAR[0].toFixed(1)}, ${DISTANCIA_FADE_NEAR[1].toFixed(1)}, dist);
  vCor = vec4(cor * (0.85 + 0.20 * aDomo.y), clamp(alfa * borda, 0.0, 0.42) * fade * perto);
  vFog = nevoaD(dist) * 0.5;
  gl_Position = uVP * vec4(p, 1.0);
}`;

var FS = `
in mediump vec4 vCor;
in mediump float vFog;
void main() {
  if (vCor.a < 0.004) discard;
  o = vec4(mix(vCor.rgb, uFogCor.rgb, vFog), vCor.a);
}`;

/* Malha de uma redoma (raio 1, base em y=0), sem índices: 60 triângulos */
export function geometriaDomo() {
  var pts = [];
  var topo = [0, 1, 0];
  function ponto(anel, seg) {
    var a = 2 * Math.PI * seg / SEGMENTOS;
    return [ANEIS[anel][1] * Math.cos(a), ANEIS[anel][0], ANEIS[anel][1] * Math.sin(a)];
  }
  for (var s = 0; s < SEGMENTOS; s++) {
    for (var j = 0; j < ANEIS.length - 1; j++) {
      var A = ponto(j, s), B = ponto(j, s + 1), C = ponto(j + 1, s), D = ponto(j + 1, s + 1);
      pts.push(A, C, B, B, C, D);
    }
    pts.push(ponto(ANEIS.length - 1, s), topo, ponto(ANEIS.length - 1, s + 1));
  }
  var v = new Float32Array(pts.length * 3);
  for (var i = 0; i < pts.length; i++) { v[i * 3] = pts[i][0]; v[i * 3 + 1] = pts[i][1]; v[i * 3 + 2] = pts[i][2]; }
  return v;
}

/* base da redoma: menor altura ao longo da borda; o lado alto do terreno fica enterrado, não flutua */
function alturaBorda(alturaFn, x, z, r) {
  var menor = Infinity;
  for (var k = 0; k < PONTOS_BORDA; k++) {
    var a = 2 * Math.PI * k / PONTOS_BORDA;
    menor = Math.min(menor, alturaFn(x + r * Math.cos(a), z + r * Math.sin(a)));
  }
  return (isFinite(menor) ? menor : alturaFn(x, z)) - 0.5;
}

function anoDe(reg) { return Number(String(reg.inicio).slice(0, 4)); }

function contagemPorClasse(lista) {
  var c = { a: 0, b: 0, c: 0, d: 0 };
  lista.forEach(function (r) { c[r.classe] = (c[r.classe] || 0) + 1; });
  return c;
}

function el(tag, texto, estilo) {
  var e = document.createElement(tag);
  if (texto != null) e.textContent = texto;
  if (estilo) e.style.cssText = estilo;
  return e;
}

function linhaClasse(classe, cor) {
  var linha = el('div', null, 'display:flex;align-items:center;gap:6px;margin:2px 0');
  var sw = el('span', null, 'width:10px;height:10px;border-radius:2px;flex:none;background:' + cor);
  var txt = el('span', classe + ' · ' + ROTULO_CLASSE[classe] + ': ', 'flex:1;min-width:0');
  var num = el('b', '0', 'color:#ffd98a;font-variant-numeric:tabular-nums');
  txt.appendChild(num);
  linha.appendChild(sw); linha.appendChild(txt);
  return { linha: linha, num: num };
}

function montaPainel(dados, anos, aoMudarAno) {
  var box = el('div', null, 'font:11px/1.35 system-ui,sans-serif;color:#f3eee6;user-select:text;-webkit-user-select:text');
  box.id = 'licencaPainel';
  var linhaAno = el('div', null, 'display:flex;align-items:center;gap:6px;margin-bottom:5px');
  linhaAno.appendChild(el('span', 'Ano da autorização:'));
  var sel = el('select', null, 'font:600 11px system-ui,sans-serif;background:#1e1a17;color:#f3eee6;border:1px solid rgba(224,166,75,.55);border-radius:6px;padding:2px 4px');
  sel.setAttribute('aria-label', 'Ano das autorizações de fogo');
  (anos || []).concat(['todos']).forEach(function (a) {
    var op = el('option', a === 'todos' ? 'todos os anos' : a);
    op.value = a;
    sel.appendChild(op);
  });
  sel.addEventListener('change', function () { aoMudarAno(sel.value); });
  linhaAno.appendChild(sel);
  box.appendChild(linhaAno);
  var cores = { a: '#38db6b', b: '#ff5c1a', c: '#7f9ec7', d: '#a9a9a3', e: '#7a7a76' };
  var linhas = {};
  CLASSES.forEach(function (c) {
    linhas[c] = linhaClasse(c, cores[c]);
    box.appendChild(linhas[c].linha);
  });
  var cob = (dados && dados.cobertura_fogo) || {};
  var rodape = el('div', null, 'margin-top:5px;color:#d5cab8');
  linhasLicenca(dados).forEach(function (t, i) { rodape.appendChild(el('div', t, i === 5 ? 'color:#ffb38a' : null)); });
  box.appendChild(rodape);
  return {
    box: box,
    selecionaAno: function (a) { sel.value = a; },
    atualiza: function (c) {
      CLASSES.forEach(function (k) { linhas[k].num.textContent = String(c[k] || 0); });
    }
  };
}

export async function criaLicencaEstado(gl, opc) {
  var P = criaPrograma(gl, 'licenca_estado', { vs: VS, fs: FS });
  var alturaFn = opc.alturaFn;
  var visivel = opc.visivel !== false;
  var url = opc.url || 'dados_destilados/licenca_fogo.json';
  var dados = null;
  try {
    var r = await fetch(url, { cache: 'no-cache' });
    if (r.ok) dados = await r.json();
  } catch (e) {
    console.warn('licenca_estado:', e);
  }
  var regs = dados && Array.isArray(dados.autorizacoes) ? dados.autorizacoes : [];
  var anos = Array.from(new Set(regs.map(anoDe))).sort();
  var anoAtual = anos.length ? anos[anos.length - 1] : null;
  var posicoes = regs.map(function (reg) {
    var pt = opc.relevo.paraMetros(reg.lon, reg.lat);
    return { reg: reg, x: pt[0], z: pt[1], raio: reg.raio_m, classeNum: CLASSES.indexOf(reg.classe), ano: anoDe(reg) };
  });
  var vao = gl.createVertexArray();
  var vboDomo = gl.createBuffer();
  var vboInst = gl.createBuffer();
  var instArr = new Float32Array(Math.max(1, posicoes.length) * CAMPOS_INST);
  var nVis = 0;

  gl.bindVertexArray(vao);
  bufferEstatico(gl, gl.ARRAY_BUFFER, geometriaDomo());
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, vboInst);
  gl.bufferData(gl.ARRAY_BUFFER, instArr.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, CAMPOS_INST * 4, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, CAMPOS_INST * 4, 16); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);

  var painel = montaPainel(dados, anos, function (a) { defineAno(a); });
  // seção "Licenças de fogo" do painel de legendas: o bloco é montado uma vez e só é reanexado
  function aplicaSecao() {
    if (visivel) PainelLegendas.registra('licenca', { titulo: 'Licenças de fogo (FEMARH)', ordem: 40, cor: '#38db6b', selos: ['MEDIDO', 'ESTIMADO'], conteudo: function (corpo) { corpo.appendChild(painel.box); } });
    else PainelLegendas.remove('licenca');
  }
  aplicaSecao();

  function defineAno(a) {
    anoFiltro = a === 'todos' ? 'todos' : String(a);
    preencheInstancias();
    painel.atualiza(contagem());
  }

  function contagem() {
    var lista = posicoes.filter(function (p) { return anoFiltro === 'todos' || p.ano === Number(anoFiltro); }).map(function (p) { return p.reg; });
    return contagemPorClasse(lista);
  }

  function preencheInstancias() {
    nVis = 0;
    posicoes.forEach(function (p) {
      if (anoFiltro !== 'todos' && p.ano !== Number(anoFiltro)) return;
      var o = nVis * CAMPOS_INST;
      instArr[o] = p.x; instArr[o + 1] = p.z; instArr[o + 2] = p.raio;
      instArr[o + 3] = alturaBorda(alturaFn, p.x, p.z, p.raio); instArr[o + 4] = p.classeNum;
      nVis++;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, vboInst);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instArr, 0, nVis * CAMPOS_INST);
  }
  var anoFiltro = anoAtual !== null ? String(anoAtual) : 'todos';
  preencheInstancias();
  painel.selecionaAno(anoFiltro);
  painel.atualiza(contagem());

  return {
    estado: {
      pronto: regs.length > 0,
      instancias: posicoes.length,
      get visiveis() { return nVis; },
      get tris() { return 60 * nVis; }
    },
    dados: dados,
    anos: anos,
    anoAtual: anoAtual,
    ano: function () { return anoFiltro; },
    defineAno: defineAno,
    contagem: contagem,
    defineVisivel: function (v) { visivel = !!v; aplicaSecao(); },
    visivel: function () { return visivel; },
    reancora: function () { preencheInstancias(); },
    desenhaTransp: function (R, gl2) {
      if (!visivel || !nVis) return;
      R.usa(P);
      gl2.bindVertexArray(vao);
      gl2.drawArraysInstanced(gl2.TRIANGLES, 0, VERT_POR_DOMO, nVis);
      R.conta(VERT_POR_DOMO, nVis);
      gl2.bindVertexArray(null);
    }
  };
}

export { ROTULO_CLASSE, CLASSES };
