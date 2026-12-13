/* gl/vitrine.js — MODO VITRINE: uma planta sozinha numa clareira, para ver (e fotografar) um indivíduo inteiro.
   ?vitrine=N (N = espécie da copa3d: 0 ingá … 7 apuí, 8 inajá, 9 buriti) &x=…&z=… (onde fica a planta; sem x,z usa a pose de entrada).
   Cada camada (perto, sub-bosque, touceiras, copa3d) recebe o mesmo objeto e:
     - não põe nada dentro do raio da clareira;
     - a camada dona da espécie põe o espécime no centro.
   A câmera nasce de frente para a planta, a 1,70 m do chão, com a planta inteira no quadro.
   Genérico: serve para qualquer "peça de museu" do motor (árvore, palmeira, touceira, depois bichos ou objetos). */

/* forma de cada espécime: altura h (m), DAP (m), raio da copa (m), fundura da copa (fração de h), tinta do tronco
   (0 = cinza claro … 0,98 = marrom; mesma escala do anel perto), tipo de dono; galhos = esqueleto de arvore.js (tronco, galhos, folhas nas pontas) */
export var ESPECIMES = [
  { nome: 'ingá', h: 14, dap: 0.5, copa: 8.5, prof: 0.55, tinta: 0.55, dono: 'arvore', galhos: true },
  { nome: 'castanheira', h: 42, dap: 1.6, copa: 18, prof: 0.35, tinta: 0.3, dono: 'arvore', galhos: true },
  { nome: 'embaúba', h: 18, dap: 0.25, copa: 5, prof: 0.3, tinta: 0, dono: 'arvore', galhos: true },
  { nome: 'faveira', h: 30, dap: 0.8, copa: 15, prof: 0.28, tinta: 0.1, dono: 'arvore', galhos: true },
  { nome: 'taboca', h: 17, dap: 0, copa: 5, prof: 0.5, dono: 'touceira' },
  { nome: 'açaí-solteiro', h: 18, dap: 0, copa: 3, prof: 0.2, dono: 'touceira' },
  { nome: 'louro', h: 26, dap: 0.55, copa: 11.5, prof: 0.5, tinta: 0.8, dono: 'arvore', galhos: true },
  { nome: 'apuí', h: 28, dap: 0.9, copa: 14, prof: 0.45, tinta: 0.4, dono: 'arvore', galhos: true },
  { nome: 'inajá', h: 14, dap: 0, copa: 7, prof: 0.4, dono: 'touceira' },
  { nome: 'buriti', h: 20, dap: 0, copa: 6, prof: 0.3, dono: 'touceira' }
];
var OLHO = 1.7, FOLGA_QUADRO = 1.1, FOLGA_CLAREIRA = 12;
/* lente um pouco aberta (76° na vertical, como uma grande-angular de celular): a castanheira de 42 m cabe a ~33 m,
   dentro do alcance em que o anel perto desenha tronco e copa (48 m) */
var FOV_BASE_GRAUS = 60, FOV_VIT_GRAUS = 76, TAN_MEIA = Math.tan(FOV_VIT_GRAUS * Math.PI / 360);

/**
 * Lê a vitrine da URL. Devolve null fora do modo.
 * @param {string} search location.search
 * @param {{x:number,z:number}|null} pose pose de entrada (centro padrão)
 * @returns {null|{esp:number,x:number,z:number,raio:number,dist:number,e:Object,camera:function}}
 */
export function leVitrine(search, pose) {
  var q = new URLSearchParams(search), s = q.get('vitrine');
  if (s === null || s === '') return null;
  var esp = Math.floor(+s);
  if (!(esp >= 0 && esp < ESPECIMES.length)) return null;
  var e = ESPECIMES[esp], x = +(q.get('x') ?? (pose ? pose.x : 0)), z = +(q.get('z') ?? (pose ? pose.z : 0));
  /* distância para caber a planta inteira no quadro: metade da altura / tan(meio campo), ou a largura da copa */
  var dist = Math.max(e.h * 0.5 / TAN_MEIA, e.copa * 1.8) * FOLGA_QUADRO + 3;
  var v = { esp: esp, e: e, x: x, z: z, dist: dist, raio: dist + FOLGA_CLAREIRA, zoom: FOV_BASE_GRAUS / FOV_VIT_GRAUS };
  /** pose da câmera: lado = ângulo em volta da planta (0 = olhando para o norte); modo 'inteira' | 'baixo' | 'copa'.
      chao(x, z) opcional: desconta o desnível entre o pé da planta e o chão da câmera (em ladeira a copa saía torta no quadro) */
  v.camera = function (lado, modo, chao) {
    var a = lado || 0, d = modo === 'baixo' ? Math.max(1.5, e.copa * 0.25) : modo === 'copa' ? e.copa + 6 : dist;
    var cx = x + Math.sin(a) * d, cz = z + Math.cos(a) * d, dy = chao ? chao(x, z) - chao(cx, cz) : 0;
    var mc = v.meioCopa || e.h * (1 - e.prof * 0.5); // meioCopa: posto por mundo.js quando a planta tem esqueleto
    var alt = modo === 'copa' ? Math.max(OLHO, mc + dy) : OLHO;
    var alvoY = (modo === 'baixo' ? e.h : modo === 'copa' ? mc : e.h * 0.5) + dy;
    return { x: cx, z: cz, alt: alt, yaw: a, pitch: Math.atan2(alvoY - alt, d) };
  };
  return v;
}

/** está dentro da clareira? (k encolhe/estica o raio) */
export function naClareira(v, x, z, k) {
  if (!v) return false;
  var r = v.raio * (k || 1), dx = x - v.x, dz = z - v.z;
  return dx * dx + dz * dz < r * r;
}
