/* gl/marcos_rr.js — Gerador procedural parametrico de marcos iconicos de Roraima
   Calibrado a partir do pacote destilado (marcos_param_rr.json).
   Compila todos os marcos da cidade ativa em 1 unico draw call (stride 36: pos, norm, cor)
   com LOD automatico: 'estudio' (alta fidelidade PC/RX 580) vs 'toque' (Mali-G72 <= 40% tris). */

var MARCOS_FALLBACK = [
  {
    id: 'bv_ponte_macuxis', tipo: 'ponte_estaiada_arcos', nome: 'Ponte dos Macuxis',
    lat: 2.7995, lon: -60.6715, yaw_deg: 106.0, comprimento_m: 1200.0, largura_m: 15.2,
    altura_vao_m: 16.5, n_pilares: 16,
    cor_concreto: [0.73, 0.72, 0.69], cor_pista: [0.22, 0.23, 0.25], cor_guarda: [0.85, 0.85, 0.83]
  },
  {
    id: 'bv_orla_taumanan', tipo: 'orla_taumanan', nome: 'Orla Taumanan',
    lat: 2.8194, lon: -60.6637, yaw_deg: 28.0, comprimento_m: 165.0, largura_m: 22.0,
    altura_arco_m: 14.5,
    cor_deck: [0.46, 0.34, 0.24], cor_arco: [0.91, 0.92, 0.94], cor_cobertura: [0.58, 0.30, 0.20]
  },
  {
    id: 'bv_centro_civico_garimpeiro', tipo: 'monumento_garimpeiro', nome: 'Monumento ao Garimpeiro',
    lat: 2.82046, lon: -60.67183, yaw_deg: 108.0,
    cor_muro: [0.56, 0.57, 0.59], cor_estatua: [0.24, 0.25, 0.27]
  },
  {
    id: 'bv_palacio_helio_campos', tipo: 'palacio_modernista', nome: 'Palacio Senador Helio Campos',
    lat: 2.8195, lon: -60.6713, yaw_deg: 288.0, largura_m: 68.0, profundidade_m: 26.0,
    altura_m: 18.5, n_andares: 4,
    cor_fachada: [0.87, 0.85, 0.81], cor_brise: [0.64, 0.66, 0.69], cor_espelho_agua: [0.12, 0.24, 0.29]
  },
  {
    id: 'bv_portal_milenio', tipo: 'portal_milenio', nome: 'Portal do Milenio e Praca das Aguas',
    lat: 2.8286, lon: -60.6725, yaw_deg: 18.0, vao_m: 24.0, altura_m: 16.0,
    cor_portico: [0.89, 0.88, 0.85], cor_agua: [0.15, 0.26, 0.32]
  },
  {
    id: 'tpq_cachoeira_paiva', tipo: 'paredao_cachoeira', nome: 'Paredao e Cachoeira do Paiva',
    lat: 3.7580, lon: -61.7185, yaw_deg: 140.0, largura_m: 95.0, altura_m: 46.0,
    cor_rocha: [0.56, 0.36, 0.24], cor_queda: [0.82, 0.87, 0.90], cor_poco: [0.11, 0.09, 0.07]
  },
  {
    id: 'pac_marco_bv8', tipo: 'marco_fronteira', nome: 'Marco Fronteira Pacaraima BV-8',
    lat: 4.4830, lon: -61.1450, yaw_deg: 10.0, largura_m: 18.0, altura_m: 11.0,
    cor_estrutura: [0.84, 0.81, 0.74], cor_detalhe: [0.16, 0.44, 0.24]
  },
  {
    id: 'bon_ponte_tacutu', tipo: 'ponte_estaiada_arcos', nome: 'Ponte Internacional do Rio Tacutu',
    lat: 3.3770, lon: -59.8110, yaw_deg: 62.0, comprimento_m: 230.0, largura_m: 13.0,
    altura_vao_m: 12.0, n_pilares: 5,
    cor_concreto: [0.76, 0.75, 0.72], cor_pista: [0.23, 0.24, 0.26], cor_guarda: [0.86, 0.86, 0.84]
  }
];

function criaConstrutorMalha(vOut, iOut) {
  function pushTri(a, b, c, cor, normOverride) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = normOverride ? normOverride[0] : (uy * vz - uz * vy);
    var ny = normOverride ? normOverride[1] : (uz * vx - ux * vz);
    var nz = normOverride ? normOverride[2] : (ux * vy - uy * vx);
    var ln = Math.hypot(nx, ny, nz) || 1;
    nx /= ln; ny /= ln; nz /= ln;
    var base = (vOut.length / 9) | 0;
    vOut.push(a[0], a[1], a[2], nx, ny, nz, cor[0], cor[1], cor[2]);
    vOut.push(b[0], b[1], b[2], nx, ny, nz, cor[0], cor[1], cor[2]);
    vOut.push(c[0], c[1], c[2], nx, ny, nz, cor[0], cor[1], cor[2]);
    iOut.push(base, base + 1, base + 2);
  }
  function pushQuad(a, b, c, d, cor, normOverride) {
    pushTri(a, b, c, cor, normOverride);
    pushTri(a, c, d, cor, normOverride);
  }
  return { pushTri: pushTri, pushQuad: pushQuad };
}

function criaTransformador(cx, cz, y0, yawDeg) {
  var yaw = (yawDeg || 0) * Math.PI / 180;
  var fx = Math.sin(yaw), fz = -Math.cos(yaw);
  var rx = Math.cos(yaw), rz = Math.sin(yaw);
  return function ptMundo(lx, ly, lz, bx, bz, baseY) {
    var ox = bx !== undefined ? bx : cx;
    var oz = bz !== undefined ? bz : cz;
    var oy = baseY !== undefined ? baseY : y0;
    return [ox + rx * lx + fx * lz, oy + ly, oz + rz * lx + fz * lz];
  };
}

function pushBox(m, pt, x0, yA, z0, x1, yB, z1, cor, inclZTop) {
  var dxT = inclZTop || 0;
  var p000 = pt(x0, yA, z0), p100 = pt(x1, yA, z0);
  var p101 = pt(x1, yA, z1), p001 = pt(x0, yA, z1);
  var p010 = pt(x0, yB, z0 + dxT), p110 = pt(x1, yB, z0 + dxT);
  var p111 = pt(x1, yB, z1 + dxT), p011 = pt(x0, yB, z1 + dxT);
  m.pushQuad(p001, p101, p111, p011, cor);
  m.pushQuad(p100, p000, p010, p110, cor);
  m.pushQuad(p000, p001, p011, p010, cor);
  m.pushQuad(p101, p100, p110, p111, cor);
  m.pushQuad(p011, p111, p110, p010, cor);
  m.pushQuad(p000, p100, p101, p001, cor);
}

function pushFrustum(m, pt, wBot, wTop, dBot, dTop, yA, yB, zOffBot, zOffTop, cor) {
  var hx0 = wBot * 0.5, hx1 = wTop * 0.5, hz0 = dBot * 0.5, hz1 = dTop * 0.5;
  var p000 = pt(-hx0, yA, zOffBot - hz0), p100 = pt(hx0, yA, zOffBot - hz0);
  var p101 = pt(hx0, yA, zOffBot + hz0), p001 = pt(-hx0, yA, zOffBot + hz0);
  var p010 = pt(-hx1, yB, zOffTop - hz1), p110 = pt(hx1, yB, zOffTop - hz1);
  var p111 = pt(hx1, yB, zOffTop + hz1), p011 = pt(-hx1, yB, zOffTop + hz1);
  m.pushQuad(p001, p101, p111, p011, cor);
  m.pushQuad(p100, p000, p010, p110, cor);
  m.pushQuad(p000, p001, p011, p010, cor);
  m.pushQuad(p101, p100, p110, p111, cor);
  m.pushQuad(p011, p111, p110, p010, cor);
  m.pushQuad(p000, p100, p101, p001, cor);
}

function pushHexPrism(m, pt, cxL, czL, yA, yB, rBot, rTop, cor, caps, bx, bz, baseY) {
  var sides = 6;
  for (var s = 0; s < sides; s++) {
    var a0 = (s / sides) * Math.PI * 2;
    var a1 = ((s + 1) / sides) * Math.PI * 2;
    var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    var b0 = pt(cxL + c0 * rBot, yA, czL + s0 * rBot, bx, bz, baseY);
    var b1 = pt(cxL + c1 * rBot, yA, czL + s1 * rBot, bx, bz, baseY);
    var t1 = pt(cxL + c1 * rTop, yB, czL + s1 * rTop, bx, bz, baseY);
    var t0 = pt(cxL + c0 * rTop, yB, czL + s0 * rTop, bx, bz, baseY);
    m.pushQuad(b0, b1, t1, t0, cor);
    if (caps) {
      var tc = pt(cxL, yB, czL, bx, bz, baseY);
      m.pushTri(t0, t1, tc, cor);
    }
  }
}

function geraMonumentoGarimpeiro(m, altFn, pt, cfg, estudio) {
  var corDeck = [0.64, 0.63, 0.60], corBorda = [0.46, 0.45, 0.43];
  pushBox(m, pt, -5.0, -0.55, -2.5, 5.0, 0.26, 25.5, corDeck);
  pushBox(m, pt, -5.3, -0.55, -2.8, 5.3, 0.22, 25.8, corBorda);

  var corCerca = [0.10, 0.22, 0.09];
  pushBox(m, pt, -4.2, 0.25, 4.0, -3.2, 1.05, 24.0, corCerca);
  pushBox(m, pt, 3.2, 0.25, 4.0, 4.2, 1.05, 24.0, corCerca);

  var corBaseVerde = [0.18, 0.34, 0.16], corPlaca = [0.58, 0.60, 0.62];
  pushBox(m, pt, -3.9, 0.20, -2.3, 3.9, 0.70, 2.3, corBaseVerde);
  pushBox(m, pt, -3.3, 0.68, -1.8, 3.3, 2.05, 1.8, corBaseVerde);
  pushBox(m, pt, -0.62, 1.05, 1.78, 0.62, 1.65, 1.88, corPlaca);

  var corMuro = cfg.cor_muro || [0.56, 0.57, 0.59], corLaje = [0.70, 0.72, 0.74];
  pushFrustum(m, pt, 4.8, 3.6, 0.90, 0.70, 2.02, 7.45, -0.95, -1.35, corMuro);
  pushBox(m, pt, -2.2, 2.04, -0.75, 2.2, 2.36, 1.45, corLaje);

  var corEst = cfg.cor_estatua || [0.24, 0.25, 0.27];
  pushBox(m, pt, -0.68, 2.34, -0.42, 0.68, 3.55, 0.42, corEst, 0.28);
  pushBox(m, pt, -0.74, 3.48, -0.20, 0.74, 4.82, 0.76, corEst, 0.45);
  pushHexPrism(m, pt, 0, 0.62, 4.80, 5.36, 0.32, 0.28, corEst, true);
  pushHexPrism(m, pt, 0, 0.64, 5.24, 5.34, 0.72, 0.66, corEst, true);
  pushHexPrism(m, pt, 0, 0.64, 5.34, 5.60, 0.32, 0.24, corEst, true);
  pushBox(m, pt, -0.92, 3.55, 0.42, -0.56, 4.55, 1.28, corEst, 0.30);
  pushBox(m, pt, 0.56, 3.55, 0.42, 0.92, 4.55, 1.28, corEst, 0.30);
  pushHexPrism(m, pt, 0, 1.38, 3.38, 3.60, 0.95, 0.72, [0.30, 0.31, 0.33], true);

  var nPalm = estudio ? 4 : 2;
  var corEstipe = [0.58, 0.57, 0.54], corPalha = [0.13, 0.27, 0.11];
  for (var pi = 0; pi < nPalm; pi++) {
    var lzP = 5.2 + pi * (estudio ? 5.6 : 11.2);
    for (var sd = -1; sd <= 1; sd += 2) {
      var lxP = sd * 4.55;
      var pm = pt(lxP, 0, lzP);
      var yP = altFn(pm[0], pm[2]);
      var hP = 11.2 + ((pi + (sd > 0 ? 1 : 0)) % 2) * 1.1;
      pushHexPrism(m, pt, 0, 0, -0.35, hP, 0.30, 0.19, corEstipe, false, pm[0], pm[2], yP);
      var nFol = estudio ? 5 : 3;
      for (var fi = 0; fi < nFol; fi++) {
        var fa = (fi / nFol) * Math.PI * 2 + pi * 0.4;
        var ca = Math.cos(fa), sa = Math.sin(fa);
        var pxa = -sa * 0.36, pza = ca * 0.36;
        var bL = pt(pxa * 0.35, hP - 0.1, pza * 0.35, pm[0], pm[2], yP);
        var bR = pt(-pxa * 0.35, hP - 0.1, -pza * 0.35, pm[0], pm[2], yP);
        var mL = pt(ca * 1.6 + pxa, hP + 0.65, sa * 1.6 + pza, pm[0], pm[2], yP);
        var mR = pt(ca * 1.6 - pxa, hP + 0.65, sa * 1.6 - pza, pm[0], pm[2], yP);
        var tip = pt(ca * 3.1, hP - 0.85, sa * 3.1, pm[0], pm[2], yP);
        m.pushQuad(bL, bR, mR, mL, corPalha, [0, 1, 0]);
        m.pushTri(mL, mR, tip, corPalha, [0, 0.7, 0]);
      }
    }
  }
}

function geraPonteArcos(m, altFn, pt, cfg, estudio) {
  var comp = cfg.comprimento_m || 600.0;
  var larg = cfg.largura_m || 14.0;
  var altVao = cfg.altura_vao_m || 14.0;
  var nPil = estudio ? Math.min(20, cfg.n_pilares || 12) : Math.max(4, Math.floor((cfg.n_pilares || 10) * 0.5));
  var segs = estudio ? Math.max(16, nPil * 2) : Math.max(8, nPil);
  var corConc = cfg.cor_concreto || [0.73, 0.72, 0.69];
  var corPista = cfg.cor_pista || [0.22, 0.23, 0.25];
  var corGuarda = cfg.cor_guarda || [0.86, 0.86, 0.84];
  var meia = comp * 0.5, hw = larg * 0.5;

  function altTabuleiro(s01) {
    var bell = Math.sin(s01 * Math.PI);
    return 4.5 + altVao * Math.pow(bell, 1.35);
  }

  for (var i = 0; i < segs; i++) {
    var t0 = i / segs, t1 = (i + 1) / segs;
    var z0 = -meia + t0 * comp, z1 = -meia + t1 * comp;
    var y0 = altTabuleiro(t0), y1 = altTabuleiro(t1);
    var p0L = pt(-hw, y0, z0), p0R = pt(hw, y0, z0);
    var p1L = pt(-hw, y1, z1), p1R = pt(hw, y1, z1);
    m.pushQuad(p0L, p0R, p1R, p1L, corPista, [0, 1, 0]);

    // Viga lateral do tabuleiro (saia de concreto)
    var s0L = pt(-hw, y0 - 1.35, z0), s0R = pt(hw, y0 - 1.35, z0);
    var s1L = pt(-hw, y1 - 1.35, z1), s1R = pt(hw, y1 - 1.35, z1);
    m.pushQuad(s0L, p0L, p1L, s1L, corConc);
    m.pushQuad(p0R, s0R, s1R, p1R, corConc);

    if (estudio) {
      // Guarda-corpos e faixa central no modo estudio
      var g0L = pt(-hw + 0.25, y0 + 1.05, z0), g1L = pt(-hw + 0.25, y1 + 1.05, z1);
      var g0R = pt(hw - 0.25, y0 + 1.05, z0), g1R = pt(hw - 0.25, y1 + 1.05, z1);
      m.pushQuad(p0L, g0L, g1L, p1L, corGuarda);
      m.pushQuad(g0R, p0R, p1R, g1R, corGuarda);
    }
  }

  for (var p = 1; p < nPil; p++) {
    var tp = p / nPil;
    var zp = -meia + tp * comp;
    var yp = altTabuleiro(tp);
    var pmP = pt(0, 0, zp);
    var soloY = altFn(pmP[0], pmP[2]);
    var dyPil = yp - (pmP[1] - soloY) - 1.2;
    var basePil = -10.0 - Math.max(0, pmP[1] - soloY);
    pushBox(m, pt, -hw * 0.72, basePil, zp - 1.1, -hw * 0.35, yp - 1.0, zp + 1.1, corConc);
    pushBox(m, pt, hw * 0.35, basePil, zp - 1.1, hw * 0.72, yp - 1.0, zp + 1.1, corConc);
    // Travessa superior do pilar
    if (dyPil > 3.0) {
      pushBox(m, pt, -hw * 0.80, yp - 2.2, zp - 1.2, hw * 0.80, yp - 1.0, zp + 1.2, corConc);
    }
  }

  // Arcos metalicos centrais caracteristicos no vao principal
  var vaoMeio = Math.min(95.0, comp * 0.16);
  var nArc = estudio ? 12 : 6;
  for (var a = 0; a < nArc; a++) {
    var u0 = a / nArc, u1 = (a + 1) / nArc;
    var az0 = -vaoMeio + u0 * vaoMeio * 2, az1 = -vaoMeio + u1 * vaoMeio * 2;
    var ay0 = altTabuleiro(0.5 + (az0 / comp)) + Math.sin(u0 * Math.PI) * 14.0;
    var ay1 = altTabuleiro(0.5 + (az1 / comp)) + Math.sin(u1 * Math.PI) * 14.0;
    for (var sd = -1; sd <= 1; sd += 2) {
      var ax = sd * (hw - 0.5);
      m.pushQuad(
        pt(ax - 0.45, ay0, az0), pt(ax + 0.45, ay0, az0),
        pt(ax + 0.45, ay1, az1), pt(ax - 0.45, ay1, az1),
        corGuarda, [0, 1, 0]
      );
      m.pushQuad(
        pt(ax, ay0 - 1.1, az0), pt(ax, ay0 + 0.2, az0),
        pt(ax, ay1 + 0.2, az1), pt(ax, ay1 - 1.1, az1),
        corConc
      );
    }
  }
}

function geraOrlaTaumanan(m, pt, cfg, estudio) {
  var comp = cfg.comprimento_m || 165.0;
  var larg = cfg.largura_m || 22.0;
  var altArco = cfg.altura_arco_m || 14.5;
  var corDeck = cfg.cor_deck || [0.46, 0.34, 0.24];
  var corArco = cfg.cor_arco || [0.91, 0.92, 0.94];
  var corCob = cfg.cor_cobertura || [0.58, 0.30, 0.20];

  // Duas plataformas sobre o Rio Branco (Weikepa e Mesan)
  var platZ = [-comp * 0.26, comp * 0.24];
  for (var idx = 0; idx < platZ.length; idx++) {
    var cz = platZ[idx];
    var pz0 = cz - comp * 0.21, pz1 = cz + comp * 0.21;
    pushBox(m, pt, -larg * 0.5, 1.2, pz0, larg * 0.5, 2.4, pz1, corDeck);
    // Pilares de sustentacao dentro do rio
    var nP = estudio ? 4 : 2;
    for (var k = 0; k < nP; k++) {
      var zp = pz0 + 4.0 + (k / Math.max(1, nP - 1)) * (pz1 - pz0 - 8.0);
      pushBox(m, pt, -larg * 0.42, -6.5, zp - 0.8, -larg * 0.28, 1.2, zp + 0.8, [0.55, 0.55, 0.53]);
      pushBox(m, pt, larg * 0.28, -6.5, zp - 0.8, larg * 0.42, 1.2, zp + 0.8, [0.55, 0.55, 0.53]);
    }
    // Quiosque central com cobertura
    pushBox(m, pt, -larg * 0.24, 2.4, cz - 10.0, larg * 0.24, 6.2, cz + 10.0, [0.82, 0.80, 0.76]);
    pushFrustum(m, pt, larg * 0.62, 2.5, 24.0, 4.0, 6.2, 8.8, cz, cz, corCob);

    // Arco metalico branco caracteristico sobre a plataforma
    var segArc = estudio ? 10 : 5;
    for (var s = 0; s < segArc; s++) {
      var a0 = (s / segArc) * Math.PI, a1 = ((s + 1) / segArc) * Math.PI;
      var y0 = 2.4 + Math.sin(a0) * altArco, y1 = 2.4 + Math.sin(a1) * altArco;
      var zA0 = cz - Math.cos(a0) * (comp * 0.19), zA1 = cz - Math.cos(a1) * (comp * 0.19);
      m.pushQuad(
        pt(-0.6, y0, zA0), pt(0.6, y0, zA0),
        pt(0.6, y1, zA1), pt(-0.6, y1, zA1),
        corArco, [0, 1, 0]
      );
      m.pushQuad(
        pt(-0.5, y0 - 1.2, zA0), pt(-0.5, y0, zA0),
        pt(-0.5, y1, zA1), pt(-0.5, y1 - 1.2, zA1),
        corArco
      );
    }
  }
  // Passarela ligando as duas plataformas e a orla
  pushBox(m, pt, -larg * 0.65, 1.4, -comp * 0.48, -larg * 0.35, 2.3, comp * 0.48, corDeck);
}

function geraPalacioModernista(m, pt, cfg, estudio) {
  var larg = cfg.largura_m || 68.0;
  var prof = cfg.profundidade_m || 26.0;
  var alt = cfg.altura_m || 18.5;
  var corFach = cfg.cor_fachada || [0.87, 0.85, 0.81];
  var corBrise = cfg.cor_brise || [0.64, 0.66, 0.69];
  var corAgua = cfg.cor_espelho_agua || [0.12, 0.24, 0.29];

  // Embasamento e rampa nobre
  pushBox(m, pt, -larg * 0.56, -0.8, -prof * 0.65, larg * 0.56, 1.8, prof * 0.85, [0.70, 0.69, 0.66]);
  // Espelho d'agua frontal
  pushBox(m, pt, -larg * 0.46, 1.81, prof * 0.25, larg * 0.46, 1.92, prof * 0.78, corAgua);
  // Corpo principal elevado em pilotis
  pushBox(m, pt, -larg * 0.48, 4.4, -prof * 0.46, larg * 0.48, alt, prof * 0.22, corFach);
  // Cobertura em laje saliente
  pushBox(m, pt, -larg * 0.53, alt, -prof * 0.52, larg * 0.53, alt + 1.4, prof * 0.30, corBrise);

  // Pilotis frontais
  var nCol = estudio ? 8 : 4;
  for (var c = 0; c < nCol; c++) {
    var cx = -larg * 0.44 + (c / (nCol - 1)) * (larg * 0.88);
    pushBox(m, pt, cx - 0.55, 1.8, prof * 0.12, cx + 0.55, 4.5, prof * 0.22, corFach);
  }
  // Brises horizontais caracteristicos da fachada
  if (estudio) {
    var nBr = Math.max(3, Math.min(6, cfg.n_andares || 4));
    for (var b = 0; b < nBr; b++) {
      var yb = 5.4 + b * ((alt - 6.0) / nBr);
      pushBox(m, pt, -larg * 0.49, yb, prof * 0.20, larg * 0.49, yb + 0.38, prof * 0.28, corBrise);
    }
  }
}

function geraPortalMilenio(m, pt, cfg, estudio) {
  var vao = cfg.vao_m || 24.0;
  var alt = cfg.altura_m || 16.0;
  var corPort = cfg.cor_portico || [0.89, 0.88, 0.85];
  var corAgua = cfg.cor_agua || [0.15, 0.26, 0.32];

  // Praca circular estilizada + espelho d'agua
  pushHexPrism(m, pt, 0, 0, -0.4, 0.25, vao * 0.95, vao * 0.92, [0.76, 0.74, 0.70], true);
  pushHexPrism(m, pt, 0, 0, 0.26, 0.35, vao * 0.62, vao * 0.60, corAgua, true);

  // Pilares inclinados e arco de coroamento
  var segs = estudio ? 10 : 5;
  for (var s = 0; s < segs; s++) {
    var t0 = s / segs, t1 = (s + 1) / segs;
    var a0 = t0 * Math.PI, a1 = t1 * Math.PI;
    var x0 = -Math.cos(a0) * (vao * 0.5), x1 = -Math.cos(a1) * (vao * 0.5);
    var y0 = Math.sin(a0) * alt, y1 = Math.sin(a1) * alt;
    m.pushQuad(pt(x0, y0, -1.6), pt(x0, y0, 1.6), pt(x1, y1, 1.6), pt(x1, y1, -1.6), corPort, [0, 1, 0]);
    m.pushQuad(pt(x0, y0 - 1.5, 1.6), pt(x0, y0, 1.6), pt(x1, y1, 1.6), pt(x1, y1 - 1.5, 1.6), corPort);
    m.pushQuad(pt(x0, y0, -1.6), pt(x0, y0 - 1.5, -1.6), pt(x1, y1 - 1.5, -1.6), pt(x1, y1, -1.6), corPort);
  }
}

function geraParedaoCachoeira(m, pt, cfg, estudio) {
  var larg = cfg.largura_m || 95.0;
  var alt = cfg.altura_m || 46.0;
  var corRocha = cfg.cor_rocha || [0.56, 0.36, 0.24];
  var corRochaEsc = [corRocha[0] * 0.72, corRocha[1] * 0.72, corRocha[2] * 0.74];
  var corQueda = cfg.cor_queda || [0.82, 0.87, 0.90];
  var corPoco = cfg.cor_poco || [0.11, 0.09, 0.07];

  // Degraus tabulares de arenito (estratos caracteristicos do Tepequem)
  var nEstratos = estudio ? 5 : 3;
  for (var e = 0; e < nEstratos; e++) {
    var y0 = -6.0 + e * (alt / nEstratos);
    var y1 = -6.0 + (e + 1) * (alt / nEstratos);
    var recuo = -e * 3.5;
    var cor = (e % 2 === 0) ? corRocha : corRochaEsc;
    pushBox(m, pt, -larg * 0.5 + e * 3.0, y0, -18.0 + recuo, larg * 0.5 - e * 3.0, y1, -4.0 + recuo, cor);
  }
  // Queda d'agua em degrau e poco escuro de tanino
  pushBox(m, pt, -7.5, -2.0, -3.5, 7.5, alt * 0.82, -1.2, corQueda);
  pushHexPrism(m, pt, 0, 14.0, -3.8, -3.1, 24.0, 22.0, corPoco, true);
}

function geraMarcoFronteira(m, pt, cfg) {
  var larg = cfg.largura_m || 18.0;
  var alt = cfg.altura_m || 11.0;
  var corEst = cfg.cor_estrutura || [0.84, 0.81, 0.74];
  var corDet = cfg.cor_detalhe || [0.16, 0.44, 0.24];
  pushBox(m, pt, -larg * 0.5, -0.5, -2.2, -larg * 0.38, alt * 0.75, 2.2, corEst);
  pushBox(m, pt, larg * 0.38, -0.5, -2.2, larg * 0.5, alt * 0.75, 2.2, corEst);
  pushBox(m, pt, -larg * 0.54, alt * 0.72, -2.6, larg * 0.54, alt, 2.6, corDet);
  pushFrustum(m, pt, 2.6, 0.4, 2.6, 0.4, 0.0, alt * 0.85, 8.0, 8.0, corEst);
}

export function constroiMarcosRR(altFn, paraMetrosFn, opc) {
  if (!altFn || !paraMetrosFn) return null;
  var op = opc || {};
  var lista = (op.marcosParam && Array.isArray(op.marcosParam.marcos) && op.marcosParam.marcos.length)
    ? op.marcosParam.marcos
    : MARCOS_FALLBACK;
  var estudio = op.qualidade !== 'toque';
  var ox = op.ox || 0, oz = op.oz || 0;
  var raioCidade = op.raioM || 24000;

  var vOut = [], iOut = [];
  var m = criaConstrutorMalha(vOut, iOut);
  var totalConstruidos = 0;

  for (var i = 0; i < lista.length; i++) {
    var cfg = lista[i];
    if (cfg.lat == null || cfg.lon == null) continue;
    var xy = paraMetrosFn(cfg.lon, cfg.lat);
    if (op.filtraPorCentro && Math.hypot(xy[0] - ox, xy[1] - oz) > raioCidade) continue;

    var y0 = altFn(xy[0], xy[1]);
    var pt = criaTransformador(xy[0], xy[1], y0, cfg.yaw_deg || 0);

    if (cfg.tipo === 'monumento_garimpeiro') {
      geraMonumentoGarimpeiro(m, altFn, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'ponte_estaiada_arcos') {
      geraPonteArcos(m, altFn, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'orla_taumanan') {
      geraOrlaTaumanan(m, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'palacio_modernista') {
      geraPalacioModernista(m, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'portal_milenio') {
      geraPortalMilenio(m, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'paredao_cachoeira') {
      geraParedaoCachoeira(m, pt, cfg, estudio);
      totalConstruidos++;
    } else if (cfg.tipo === 'marco_fronteira') {
      geraMarcoFronteira(m, pt, cfg);
      totalConstruidos++;
    }
  }

  if (!totalConstruidos || !vOut.length) return null;
  return {
    verts: new Float32Array(vOut),
    idx: new Uint32Array(iOut),
    totalMarcos: totalConstruidos
  };
}
