/* gl/cena.js — programas, uniformes da cena e ordem de desenho (WebGL2 puro).
   Todos os programas são compilados e ligados ao abrir (criaCena) e aquecidos com um desenho vazio.
   Ordem: opacos da frente para trás (plantas de perto, terreno 0..3, cartões do médio, manchas do longe, ganchos)
   -> céu (só onde sobrou profundidade) -> transparentes (contorno, fumaça, chamas; sem escrever profundidade). */
import { criaPrograma, criaUBO, perspectiva, vistaProj, PASSO_ORIGEM } from './nucleo.js';
import { texSilhueta } from './texturas.js';
import { TERRENO_VS, TERRENO_FS, LISO_VS, LISO_FS } from './progs_terreno.js';
import { MALHA_VS, MALHA_FS, CAPIM_VS, CAPIM_FS, CARTAO_VS, CARTAO_FS, MANCHA_VS, MANCHA_FS, ATLAS_VS, ATLAS_FS } from './progs_flora.js';
import { CEU_VS, CEU_FS, LINHA_VS, LINHA_FS, CHAMA_VS, CHAMA_FS, FUMACA_VS, FUMACA_FS } from './progs_fx.js';

var FOV_BASE = 60 * Math.PI / 180, FOV = FOV_BASE, PERTO = 0.5, LONGE = 9000;

export function criaCena(gl, ctx) {
  var U = ctx.U, terreno = ctx.terreno, flora = ctx.flora, fogo = ctx.fogo, B = window.MundoBlocos;
  var P = {
    terr: criaPrograma(gl, 'terreno', { vs: TERRENO_VS, fs: TERRENO_FS }),
    terrQ: criaPrograma(gl, 'terreno_queimando', { vs: TERRENO_VS, fs: TERRENO_FS, defs: '#define QUEIMANDO\n' }),
    liso: criaPrograma(gl, 'terreno_liso', { vs: LISO_VS, fs: LISO_FS }),
    malha: criaPrograma(gl, 'malha', { vs: MALHA_VS, fs: MALHA_FS }),
    capim: criaPrograma(gl, 'capim', { vs: CAPIM_VS, fs: CAPIM_FS }),
    cartao: criaPrograma(gl, 'cartao', { vs: CARTAO_VS, fs: CARTAO_FS }),
    mancha: criaPrograma(gl, 'mancha', { vs: MANCHA_VS, fs: MANCHA_FS }),
    atlas: criaPrograma(gl, 'atlas', { vs: ATLAS_VS, fs: ATLAS_FS }),
    ceu: criaPrograma(gl, 'ceu', { vs: CEU_VS, fs: CEU_FS }),
    linha: criaPrograma(gl, 'linha', { vs: LINHA_VS, fs: LINHA_FS }),
    chama: criaPrograma(gl, 'chama', { vs: CHAMA_VS, fs: CHAMA_FS }),
    fumaca: criaPrograma(gl, 'fumaca', { vs: FUMACA_VS, fs: FUMACA_FS })
  };
  var ubo = criaUBO(gl), f = ubo.f, proj = new Float32Array(16), vp = new Float64Array(16), eixos = {};
  var vao0 = gl.createVertexArray(); // céu: sem atributos
  /* sombra das copas do alto (copas_alto.js põe R.sombraC): o relevo tem um sampler de sombra, então a unidade 8 precisa de uma
     textura de PROFUNDIDADE com comparação na hora do relevo; sem as copas, esta de 1×1 */
  var sombraVazia = gl.createTexture(); gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, sombraVazia);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, 1, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.activeTexture(gl.TEXTURE0);
  function ligaSombraC() { gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, R.sombraC || sombraVazia); gl.activeTexture(gl.TEXTURE0); }
  if (ctx.atlas) { usa(P.atlas); gl.uniform4fv(P.atlas.u.uCel, ctx.atlas.cel); gl.uniform4fv(P.atlas.u.uDim, ctx.atlas.dim); gl.uniform4fv(P.atlas.u.uBox, ctx.atlas.box); }
  var silMalha = texSilhueta(gl, [0.5, 0.5, 0.5, 0.5], false, 1, true);
  flora.porTipo.forEach(function (p) { if (p.tipo === 'cartao') p.sil = texSilhueta(gl, p.def.forma, p.def.tronco, B.sorteio.semente(p.def.nome) & 0xffff, false); });
  var R = {
    programas: P, vis: { tudo: true, ceu: true, terreno: true, flora: true, fogo: true, contorno: true }, liso: false, modoQueimando: false,
    draws: 0, tris: 0, sombraC: null, extras: [], extrasTransp: [], extrasPrimeiro: [], /* extrasPrimeiro: opacos que cobrem o chão (capim), antes do relevo */ w: 1, h: 1, org: { x: 0, z: 0 }, fov: FOV, pertoLig: 0, pertoAgl: 0
  };
  var atual = null, W = 1, H = 1, asp = 1;
  function usa(p) { if (atual !== p) { gl.useProgram(p.p); atual = p; } }
  function conta(nv, n) { R.draws++; R.tris += (nv / 3) * n; }
  R.usa = usa; R.conta = conta; // para os ganchos (extras) desenharem sem desencontrar o cache de programa

  R.zoom = function (z) { var f = FOV_BASE / Math.max(0.7, z || 1); /* < 1 = grande-angular (vitrine) */ if (Math.abs(f - FOV) < 1e-5) return; FOV = f; R.fov = f; perspectiva(proj, FOV, asp, PERTO, LONGE); };
  R.redimensiona = function (w, h) { W = w; H = h; asp = w / h; R.w = w; R.h = h; perspectiva(proj, FOV, asp, PERTO, LONGE); gl.viewport(0, 0, w, h); };
  R.defQT = function (v) { usa(P.terr); gl.uniform1f(P.terr.u.uQT, v); usa(P.terrQ); gl.uniform1f(P.terrQ.u.uQT, v); };
  /* régua da ANA no chão (nivel_ana.js efeitoNoIgarape): x..y faixa do R da máscara com lâmina, z leito à mostra, w umidade das baixadas */
  R.defNivel = function (e) { [P.terr, P.terrQ].forEach(function (p) { if (!p || !p.u.uNivel) return; usa(p); gl.uniform4f(p.u.uNivel, e.limAgua, e.limAgua2, e.leitoExposto, e.chaoUmido); }); };

  function atualizaUBO(pose, tempo) {
    var ox = Math.floor(pose.x / PASSO_ORIGEM) * PASSO_ORIGEM, oz = Math.floor(pose.z / PASSO_ORIGEM) * PASSO_ORIGEM, i;
    R.org.x = ox; R.org.z = oz;
    vistaProj(vp, proj, pose.x - ox, pose.y, pose.z - oz, pose.yaw, pose.pitch, eixos);
    for (i = 0; i < 16; i++) f[i] = vp[i];
    f[16] = pose.x - ox; f[17] = pose.y; f[18] = pose.z - oz; f[19] = tempo;
    f[20] = ox; f[21] = 0; f[22] = oz; f[23] = U.fogMeia;
    f[24] = U.fogCor[0]; f[25] = U.fogCor[1]; f[26] = U.fogCor[2]; f[27] = U.brilho;
    f[28] = U.sol[0]; f[29] = U.sol[1]; f[30] = U.sol[2]; f[31] = U.fase;
    f[32] = U.zenite[0]; f[33] = U.zenite[1]; f[34] = U.zenite[2]; f[35] = U.banda;
    f[43] = R.pertoLig; f[47] = R.pertoAgl;
    f[36] = U.largFrente; f[37] = U.larguraLinha; f[38] = U.vento; f[39] = ctx.lado;
    var t = Math.tan(FOV / 2), tx = t * asp, k;
    for (k = 0; k < 3; k++) { f[40 + k] = eixos.R[k] * tx; f[44 + k] = eixos.U[k] * t; f[48 + k] = eixos.F[k]; }
    f[51] = U.nuvens == null ? 0.3 : U.nuvens;
    var sn = U.sombraN; // sombra das nuvens: centro e lado do mapa (já com vento e deslocamento do sol) e força
    if (sn && sn.forca > 0) { f[52] = (ox - sn.cx) / sn.lado + 0.5; f[53] = (oz - sn.cz) / sn.lado + 0.5; f[54] = 1 / sn.lado; f[55] = sn.forca; } else f[55] = 0;
    f[56] = U.luzCam == null ? 1 : U.luzCam;
    f[57] = U.exposicao == null ? 1 : U.exposicao;
    f[58] = U.lente || 0;
    f[59] = U.ventoAng == null ? 0.7 : U.ventoAng;
    f[60] = U.filtroCam || 0; f[61] = U.raioHa || 0; f[62] = U.raioFlash || 0; f[63] = U.destaque || 0; // uCam2: filtros de camadas, raio aceso da malha de 1 ha, clarão, passivo destacado
    ubo.sobe();
  }

  function desenhaFlora(tipo) {
    if (!R.vis.flora) return;
    var arr = flora.porTipo, i;
    for (i = 0; i < arr.length; i++) {
      var p = arr[i];
      if (p.tipo !== tipo || !p.count || !p.visivel) continue;
      var pr = P[tipo];
      usa(pr);
      if (tipo === 'malha' || tipo === 'cartao') { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tipo === 'malha' ? silMalha : p.sil); }
      if (tipo === 'cartao' || tipo === 'mancha') gl.uniform3f(pr.u.uCopa, p.def.copa[0], p.def.copa[1], p.def.copa[2]);
      if (tipo === 'mancha') gl.uniform2f(pr.u.uDim, p.dim[0], p.dim[1]);
      if (tipo === 'atlas') { var at = p.def.atlas; gl.uniform1f(pr.u.uWide, at.wide || 1); gl.uniform4f(pr.u.uTp, at.quad ? 6 : 24, at.cells.length, at.capim ? 1 : 0, at.quad ? 1 : 0); gl.uniform1fv(pr.u.uLista, p.lista); gl.uniform1fv(pr.u.uQueim, p.queim); gl.uniform1f(pr.u.uScanR, p.scanR || 0); gl.uniform1f(pr.u.uDos, at.dossel ? 1 : 0); gl.uniform1f(pr.u.uSomeAlto, at.someAlto ? 1 : 0); } // scanR: raio onde a árvore escaneada toma o lugar do cartão (arvores_scan.js)
      gl.bindVertexArray(p.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, p.nv, p.count); conta(p.nv, p.count);
    }
  }

  R.desenha = function (pose, tempo) {
    R.draws = 0; R.tris = 0; R.tempo = tempo; atualizaUBO(pose, tempo);
    gl.viewport(0, 0, W, H); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(U.fogCor[0], U.fogCor[1], U.fogCor[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var V = R.vis, i;
    if (!V.tudo) return;
    if (V.flora) for (i = 0; i < R.extrasPrimeiro.length; i++) R.extrasPrimeiro[i].desenha(R, gl);
    desenhaFlora('malha'); desenhaFlora('capim');
    if (V.terreno && !terreno.escondido) {
      if (ctx.atlas) {
        if (ctx.atlas.texSolo) { gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texSolo); }
        if (ctx.atlas.texSerap) { gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texSerap); }
        if (ctx.atlas.texCinza) { gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texCinza); }
        gl.activeTexture(gl.TEXTURE0);
      }
      ligaSombraC();
      var pt = R.liso ? P.liso : R.modoQueimando ? P.terrQ : P.terr;
      usa(pt); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      for (i = 0; i < terreno.niveis.length; i++) {
        var n = terreno.niveis[i]; if (!n.count) continue;
        gl.bindVertexArray(n.vao); gl.drawElements(gl.TRIANGLES, n.count, gl.UNSIGNED_SHORT, 0); conta(n.count, 1);
      }
      gl.disable(gl.CULL_FACE);
    }
    desenhaFlora('atlas'); desenhaFlora('cartao'); desenhaFlora('mancha');
    for (i = 0; i < R.extras.length; i++) R.extras[i].desenha(R, gl);
    if (V.ceu) { // por último entre os opacos: só onde sobrou profundidade
      usa(P.ceu); gl.uniform1f(P.ceu.u.uNuvem2D, U.nuvens2D == null ? 1 : U.nuvens2D); gl.depthMask(false); gl.activeTexture(gl.TEXTURE2);
      var va = U.ventoNuvem || [-5, 1.5], mv = Math.hypot(va[0], va[1]) || 1; // cirros e véu (generos_nuvem.js): cobertura alta e vento
      if (P.ceu.u.uAltas) gl.uniform4f(P.ceu.u.uAltas, U.nuvensAltas || 0, U.veuAlto || 0, va[0] / mv, va[1] / mv);
      gl.bindVertexArray(vao0); gl.drawArrays(gl.TRIANGLES, 0, 3); conta(3, 1);
    }
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (V.fogo && V.contorno && fogo.contorno && fogo.contorno.visivel && R.pertoAgl >= 45) { // de perto a fita amarela some (parecia fita adesiva)
      usa(P.linha); var c = fogo.contorno; gl.bindVertexArray(c.vao); gl.drawElements(gl.TRIANGLES, c.nIdx, c.tipoIdx, 0); conta(c.nIdx, 1);
    }
    if (V.fogo) {
      var m = fogo.mFumaca;
      if (m.count) {
        if (ctx.fx && ctx.fx.fumaca) { gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, ctx.fx.fumaca); gl.activeTexture(gl.TEXTURE0); }
        usa(P.fumaca); gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.nv, m.count); conta(m.nv, m.count);
      }
      m = fogo.mChamas;
      if (m.count) {
        if (ctx.fx && ctx.fx.fogo) { gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, ctx.fx.fogo); gl.activeTexture(gl.TEXTURE0); }
        usa(P.chama); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.nv, m.count); conta(m.nv, m.count);
      }
    }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (i = 0; i < R.extrasTransp.length; i++) R.extrasTransp[i].desenhaTransp(R, gl); // chuva e outros transparentes por cima de tudo
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  };

  /* aquece: um desenho sem instâncias úteis por programa (o driver compila/ligará já, não no primeiro uso) */
  R.aquece = function (pose) {
    atualizaUBO(pose, 0);
    if (ctx.atlas) {
      if (ctx.atlas.texSolo) { gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texSolo); }
      if (ctx.atlas.texSerap) { gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texSerap); }
      if (ctx.atlas.texCinza) { gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, ctx.atlas.texCinza); }
    }
    if (ctx.fx && ctx.fx.fogo) { gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, ctx.fx.fogo); }
    gl.activeTexture(gl.TEXTURE0); ligaSombraC();
    var k, ant = { c: flora.porTipo.map(function (p) { return p.count; }) };
    gl.bindVertexArray(vao0);
    ['terr', 'terrQ', 'liso', 'ceu'].forEach(function (nm) { usa(P[nm]); gl.drawArrays(gl.TRIANGLES, 0, 3); });
    flora.porTipo.forEach(function (p) { usa(P[p.tipo]); gl.bindVertexArray(p.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, p.nv, 1); });
    [fogo.mChamas, fogo.mFumaca].forEach(function (m, i) { usa(i ? P.fumaca : P.chama); gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.nv, 1); });
    var c = fogo.contorno; if (c) { usa(P.linha); gl.bindVertexArray(c.vao); gl.drawElements(gl.TRIANGLES, 3, c.tipoIdx, 0); }
    gl.bindVertexArray(null); gl.finish(); k = ant;
  };
  return R;
}
