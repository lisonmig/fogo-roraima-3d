/* ==========================================================================
   materiais.js — materiais TSL do mundo (o pacote reduzido do three r187 só traz
   MeshBasicNodeMaterial: luz, névoa e fogo são calculados aqui, à mão).

   Regras desta versão (medidas no Tab S6 Lite / Mali-G72):
     - NENHUM ruído por hash/sin no fragmento: só texturas pequenas repetíveis com mipmaps,
       amostradas com coordenada LOCAL do bloco (uv do vértice, 0..250 m);
     - o que dá para calcular por vértice (névoa, luz, uv dos mapas, estado do fogo das plantas)
       vira `varying` calculado no vértice;
     - terreno: 4 leituras no fragmento (cor, máscara, 2 de ruído); o modo "Queimando" usa outro
       material (mais 4 leituras da hora de chegada) só enquanto a linha do tempo está aberta;
     - material opaco sem discard: folhas e capim usam alphaTest com alfa em textura (mipmaps).
   criaMateriais(THREE, TSL, env) -> { U, terreno, terrenoFogo, terrenoLiso, malha, capim, cartao(def), ceu, linha, chama, fumaca }
     env = { texCor, texMask, texTempo, texRuido, texCopa, silhueta(def), lado, nTempo }
   Estado do fogo (U.fase): -1 = Antes, 0..1 = Queimando, 2 = Hoje.
   ========================================================================== */

export function criaMateriais(THREE, TSL, env) {
  var T = TSL, DS = THREE.DoubleSide, FS = THREE.FrontSide;
  var U = {
    fogCor: T.uniform(new THREE.Color(0.70, 0.79, 0.86)), fogMeia: T.uniform(1800.0), tempo: T.uniform(0.0),
    fase: T.uniform(2.0), banda: T.uniform(0.02), largFrente: T.uniform(14.0), larguraLinha: T.uniform(1.6), sol: T.uniform(new THREE.Vector3(0.42, 0.78, 0.46).normalize()),
    zenite: T.uniform(new THREE.Color(0.26, 0.5, 0.84)), vento: T.uniform(0.6), brilho: T.uniform(1.0), queimaTotal: T.uniform(1.0)
  };
  var half = env.lado / 2, NT = env.nTempo, TEXEL_M = env.lado / env.nTempo;
  var CARVAO = T.vec3(0.035, 0.03, 0.027), RU = env.texRuido;

  function amostraRuido(uv) { return T.texture(RU, uv); }
  function mapaUV(xz) { return T.clamp(xz.add(half).div(env.lado), 0.0, 1.0); }
  /* névoa exponencial por distância, calculada no vértice */
  function fatorNevoa(pw) {
    var d = T.length(pw.sub(T.cameraPosition));
    return T.varying(T.clamp(T.float(1.0).sub(T.pow(T.float(0.5), d.div(U.fogMeia))), 0.0, 0.97));
  }
  function horaTexel(uvv) { var c = T.texture(env.texTempo, uvv); return c.r.add(c.b.div(255.0)); }
  /* estado do fogo barato, no VÉRTICE (plantas): vec3(queimado, brilho, cicatriz) */
  function estadoVertice(pw) {
    var uv = mapaUV(pw.xz), cic = T.texture(env.texMask, uv).b, ta = horaTexel(uv), q = cic.mul(T.step(ta, U.fase));
    return T.varying(T.vec3(q, q.mul(T.float(1.0).sub(T.smoothstep(0.0, U.banda, U.fase.sub(ta)))).mul(T.step(U.fase, 1.5)), cic));
  }

  // ---------------------------------------------------------------- terreno
  /* modo: 0 = estático (Antes/Hoje: cicatriz x U.queimaTotal), 1 = Queimando (hora de chegada, bilinear à mão) */
  function criaTerrenoMat(modo) {
    var m = new THREE.MeshBasicNodeMaterial({ fog: false, side: FS });
    m.colorNode = T.Fn(function () {
      var pw = T.positionWorld, loc = T.uv(), uvM = T.varying(mapaUV(pw.xz));
      var dist = T.length(pw.sub(T.cameraPosition)), fogv = fatorNevoa(pw);
      var perto = T.varying(T.float(1.0).sub(T.smoothstep(40.0, 320.0, dist))), perto2 = T.varying(T.float(1.0).sub(T.smoothstep(25.0, 220.0, dist)));
      var ndl = T.dot(T.normalize(T.normalLocal), U.sol);
      var luz = T.varying(T.mix(0.5, 1.0, T.clamp(ndl.mul(1.15).add(0.12), 0.0, 1.0)).mul(U.brilho));
      var vy = T.varying(T.normalize(T.cameraPosition.sub(pw)).y);
      // fragmento: 4 leituras (cor, máscara, ruído fino local, ruído grosso local)
      var base = T.texture(env.texCor, uvM).rgb, mk = T.texture(env.texMask, uvM);
      var rf = amostraRuido(loc.mul(0.4)), rl = amostraRuido(loc.mul(0.032));
      var cic = T.smoothstep(0.25, 0.75, mk.b), queimado = cic.mul(U.queimaTotal), brilho = T.float(0.0);
      if (modo === 1) {
        var p = uvM.mul(NT).sub(0.5), i = T.floor(p), f = T.fract(p);
        var tv = function (dx, dz) { return horaTexel(T.clamp(i.add(T.vec2(dx + 0.5, dz + 0.5)).div(NT), 0.0, 1.0)); };
        var a = tv(0.0, 0.0), b = tv(1.0, 0.0), c = tv(0.0, 1.0), d = tv(1.0, 1.0);
        var ta0 = T.mix(T.mix(a, b, f.x), T.mix(c, d, f.x), f.y);
        var gx = b.sub(a).add(d.sub(c)).mul(0.5), gz = c.sub(a).add(d.sub(b)).mul(0.5);
        var banda = T.clamp(T.length(T.vec2(gx, gz)).div(TEXEL_M).mul(U.largFrente), 0.002, 0.08);
        var ta = ta0.add(rf.g.sub(0.5).mul(banda).mul(0.9)); // quebra a borda reta da grade de 20 m
        queimado = cic.mul(T.step(ta, U.fase));
        brilho = queimado.mul(T.float(1.0).sub(T.smoothstep(0.0, banda, U.fase.sub(ta)))).mul(T.step(U.fase, 1.5));
      }
      var lum = T.dot(base, T.vec3(0.3, 0.55, 0.15));
      var detalhe = T.mix(1.0, T.mix(0.84, 1.16, T.mix(0.5, rl.g, perto)).mul(T.mix(0.9, 1.1, rf.r)), perto);
      var fios = T.mix(0.74, 1.24, rf.g).mul(T.mix(0.82, 1.18, rf.b)); // textura de capim no chão
      var carvao = T.mix(T.vec3(0.075, 0.063, 0.055), T.vec3(0.28, 0.25, 0.22), T.mix(0.45, rl.b, perto).mul(0.9)).mul(T.mix(0.7, 1.5, lum.mul(2.0))).mul(T.mix(0.6, 1.25, T.mix(1.0, rf.r, perto2)));
      var solo = T.mix(base, T.mix(base, carvao, queimado), cic).mul(detalhe).mul(T.mix(1.0, fios, perto2.mul(T.float(1.0).sub(queimado))));
      var umido = T.smoothstep(0.07, 0.18, mk.r).mul(T.float(1.0).sub(T.smoothstep(0.26, 0.34, mk.r))); // leito de drenagem (inferido): úmido, não é rio
      solo = T.mix(solo, solo.mul(T.vec3(0.72, 0.7, 0.58)), umido.mul(0.5));
      var col = solo.mul(luz);
      if (modo === 1) {
        var fag = T.smoothstep(0.62, 0.8, amostraRuido(loc.mul(0.8)).r.mul(0.55).add(rf.b.mul(0.45)));
        var calor = T.clamp(brilho, 0.0, 1.0).mul(cic);
        col = T.mix(col, col.mul(T.vec3(1.5, 0.8, 0.6)).add(T.vec3(0.07, 0.015, 0.0)), calor.mul(0.7));
        col = col.add(T.vec3(1.5, 0.52, 0.08).mul(fag).mul(calor));
      }
      var agua = T.smoothstep(0.34, 0.66, T.max(mk.r, mk.g)), fres = T.pow(T.float(1.0).sub(T.clamp(vy, 0.0, 1.0)), 3.0);
      var profundo = T.smoothstep(0.34, 1.0, T.max(mk.r, mk.g));
      var corAgua = T.mix(T.vec3(0.10, 0.20, 0.17), T.vec3(0.04, 0.12, 0.17), profundo).mul(T.mix(0.85, 1.15, rl.g));
      corAgua = T.mix(corAgua, U.fogCor.mul(0.8).add(T.vec3(0.04, 0.08, 0.10)), fres.mul(0.75)).mul(U.brilho);
      col = T.mix(col, corAgua, agua);
      return T.mix(col, U.fogCor, fogv);
    })();
    return m;
  }
  var terreno = criaTerrenoMat(0), terrenoFogo = criaTerrenoMat(1);
  /* diagnóstico (?medir=2): terreno sem nenhuma textura */
  var terrenoLiso = new THREE.MeshBasicNodeMaterial({ fog: false, side: FS });
  terrenoLiso.colorNode = T.vec3(0.5, 0.45, 0.3);

  // ---------------------------------------------------------------- plantas
  function alfa(m) { m.alphaTest = 0.5; m.transparent = false; }
  /* árvore/palmeira: tronco com casca em vértice + cartões de folhagem (alfa em textura) */
  var malha = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS, vertexColors: true });
  malha.colorNode = T.Fn(function () {
    var pw = T.positionWorld, ef = estadoVertice(pw), fogv = fatorNevoa(pw), queimou = T.varying(T.step(0.5, ef.x));
    var vc = T.vertexColor().mul(T.instanceColor).mul(U.brilho).mul(1.4);
    var col = T.mix(vc, CARVAO, queimou).add(T.vec3(1.2, 0.35, 0.05).mul(ef.y).mul(0.4));
    return T.mix(col, U.fogCor, fogv);
  })();
  malha.opacityNode = T.Fn(function () {
    var uvv = T.uv(), fol = T.step(0.0, uvv.x), a = T.texture(env.texCopa, T.max(uvv, 0.0)).a;
    var queimou = T.varying(T.step(0.5, estadoVertice(T.positionWorld).x));
    return T.mix(1.0, a.mul(T.float(1.0).sub(queimou)), fol);
  })();
  alfa(malha);
  /* capim: some com a distância (ruído de textura no VÉRTICE, sem corte seco) e na cicatriz queimada */
  var capim = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS, vertexColors: true });
  capim.colorNode = T.Fn(function () {
    var pw = T.positionWorld, fogv = fatorNevoa(pw);
    var col = T.vertexColor().mul(T.instanceColor).mul(U.brilho).mul(1.35);
    return T.mix(col, U.fogCor, fogv);
  })();
  capim.opacityNode = T.Fn(function () {
    var pw = T.positionWorld, dist = T.length(pw.sub(T.cameraPosition)), q = estadoVertice(pw).x;
    var r = T.texture(RU, T.fract(T.floor(pw.xz.mul(0.7)).mul(0.0371))).g; // 1 leitura no vértice
    var vis = T.step(r, T.float(1.0).sub(T.smoothstep(22.0, 46.0, dist))).mul(T.float(1.0).sub(T.step(0.5, q)));
    return T.varying(vis);
  })();
  alfa(capim);

  /* cartões cruzados (árvore média e mancha de copa): silhueta e tronco vêm de UMA textura (R=0 tronco, A=forma) */
  var cartoes = {};
  function cartao(def) {
    if (cartoes[def.nome]) return cartoes[def.nome];
    var m = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS }), tex = env.silhueta(def), copa = def.copa;
    m.colorNode = T.Fn(function () {
      var pw = T.positionWorld, uv = T.uv(), fogv = fatorNevoa(pw), s = T.texture(tex, uv), queimou = T.varying(T.step(0.5, estadoVertice(pw).x));
      var cc = T.vec3(copa[0], copa[1], copa[2]).mul(T.mix(0.7, 1.3, uv.y)).mul(T.instanceColor).mul(1.25);
      var col = T.mix(T.vec3(0.24, 0.18, 0.12), cc, s.r).mul(U.brilho);
      col = T.mix(col, CARVAO, queimou);
      return T.mix(col, U.fogCor, fogv);
    })();
    m.opacityNode = T.Fn(function () {
      var s = T.texture(tex, T.uv()), queimou = T.varying(T.step(0.5, estadoVertice(T.positionWorld).x));
      return s.a.mul(T.float(1.0).sub(queimou.mul(s.r)));
    })();
    alfa(m);
    cartoes[def.nome] = m; return m;
  }

  // ---------------------------------------------------------------- céu (desenhado por último, só onde sobrou profundidade)
  var ceu = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.BackSide, depthWrite: false });
  ceu.colorNode = T.Fn(function () {
    var d = T.varying(T.normalize(T.positionWorld.sub(T.cameraPosition))), y = d.y;
    var grad = T.varying(T.mix(T.mix(U.fogCor.mul(1.04), U.zenite, T.pow(T.clamp(y, 0.0, 1.0), 0.55)), U.fogCor, T.smoothstep(0.0, -0.12, y)));
    var cuv = T.varying(d.xz.div(y.add(0.25)).mul(0.5));
    var cos = T.dot(T.normalize(d), U.sol), sol = T.pow(T.clamp(cos, 0.0, 1.0), 220.0), halo = T.pow(T.clamp(cos, 0.0, 1.0), 12.0);
    var nu = T.smoothstep(0.5, 0.78, T.texture(RU, cuv.add(U.tempo.mul(0.0015))).b).mul(T.smoothstep(0.02, 0.25, y)).mul(0.75);
    var col = grad.add(T.vec3(1.0, 0.92, 0.7).mul(sol.mul(1.2).add(halo.mul(0.16))));
    return T.mix(col, T.vec3(0.98, 0.98, 0.97), nu).mul(U.brilho);
  })();

  // ---------------------------------------------------------------- linha do contorno (fita no chão)
  var linha = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS, transparent: true, depthWrite: false });
  linha.positionNode = T.Fn(function () {
    var p = T.positionGeometry, lado = T.normalLocal, d = T.length(p.sub(T.cameraPosition));
    return p.add(lado.mul(U.larguraLinha.mul(T.clamp(d.mul(0.0007), 0.4, 3.0)))).add(T.vec3(0.0, 0.25, 0.0).add(T.vec3(0.0, d.mul(0.0012), 0.0)));
  })();
  linha.colorNode = T.Fn(function () { return T.mix(T.vec3(1.0, 0.84, 0.2), U.fogCor, fatorNevoa(T.positionWorld)); })();
  linha.opacityNode = T.float(0.85);

  // ---------------------------------------------------------------- chamas e fumaça (cartões cruzados, transparentes)
  var chama = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  chama.positionNode = T.Fn(function () {
    var p = T.positionLocal, ph = T.positionWorld.x.mul(0.9).add(T.positionWorld.z.mul(0.7)), v = T.uv().y, bal = T.sin(U.tempo.mul(9.0).add(ph)).mul(0.35).mul(v);
    return p.add(T.vec3(bal, T.sin(U.tempo.mul(13.0).add(ph.mul(2.0))).mul(0.18).mul(v), bal.mul(0.7)));
  })();
  var calcChama = T.Fn(function () {
    var uv = T.uv(), pw = T.positionWorld, ph = T.varying(T.fract(pw.x.mul(0.013).add(pw.z.mul(0.017)))), v = uv.y, t = U.tempo;
    var n1 = T.texture(RU, T.vec2(uv.x.mul(0.5).add(ph), v.mul(0.35).sub(t.mul(0.35)))).g, n3 = T.texture(RU, T.vec2(uv.x.mul(1.1).sub(ph), v.mul(0.8).sub(t.mul(0.7)))).r;
    var turb = n1.mul(0.65).add(n3.mul(0.35)), larg = T.mix(0.5, 0.0, T.pow(v, 0.7)).mul(T.mix(0.55, 1.35, turb));
    var dx = T.abs(uv.x.sub(0.5).add(turb.sub(0.5).mul(0.22).mul(v)));
    var a = T.smoothstep(larg, larg.mul(0.45), dx).mul(T.smoothstep(1.0, 0.75, v.add(turb.sub(0.5).mul(0.25)))).mul(T.smoothstep(0.0, 0.05, v));
    T.Discard(a.lessThan(0.05));
    var cor = T.mix(T.mix(T.vec3(1.0, 0.95, 0.6), T.vec3(1.0, 0.5, 0.08), T.smoothstep(0.0, 0.45, v)), T.vec3(0.8, 0.12, 0.02), T.smoothstep(0.45, 1.0, v));
    return T.vec4(T.mix(cor.mul(1.15), U.fogCor, fatorNevoa(pw)).mul(a), a.mul(0.92));
  })();
  chama.colorNode = calcChama.rgb; chama.opacityNode = calcChama.a;

  var fumaca = new THREE.MeshBasicNodeMaterial({ fog: false, side: DS, transparent: true, depthWrite: false });
  fumaca.positionNode = T.Fn(function () {
    var p = T.positionLocal, v = T.uv().y, ph = T.positionWorld.x.mul(0.013).add(T.positionWorld.z.mul(0.011));
    return p.add(T.vec3(T.sin(U.tempo.mul(0.5).add(ph.mul(40.0))).mul(12.0).mul(v).add(v.mul(v).mul(U.vento).mul(60.0)), 0.0, T.cos(U.tempo.mul(0.4).add(ph.mul(31.0))).mul(10.0).mul(v)));
  })();
  var calcFum = T.Fn(function () {
    var uv = T.uv(), pw = T.positionWorld, n = T.texture(RU, T.vec2(uv.x.mul(0.4), uv.y.mul(0.5).sub(U.tempo.mul(0.03))).add(pw.x.mul(0.0007))).b;
    var larg = T.mix(0.18, 0.5, uv.y), dx = T.abs(uv.x.sub(0.5)), a = T.smoothstep(larg.add(n.mul(0.22)), larg.sub(0.2), dx).mul(T.smoothstep(1.0, 0.6, uv.y)).mul(T.smoothstep(0.0, 0.1, uv.y)).mul(0.62);
    T.Discard(a.lessThan(0.02));
    return T.vec4(T.mix(T.mix(T.vec3(0.22, 0.2, 0.19), T.vec3(0.55, 0.5, 0.47), uv.y.mul(0.8)), U.fogCor, fatorNevoa(pw)), a);
  })();
  fumaca.colorNode = calcFum.rgb; fumaca.opacityNode = calcFum.a;

  return { U: U, terreno: terreno, terrenoFogo: terrenoFogo, terrenoLiso: terrenoLiso, malha: malha, capim: capim, cartao: cartao, ceu: ceu, linha: linha, chama: chama, fumaca: fumaca };
}
