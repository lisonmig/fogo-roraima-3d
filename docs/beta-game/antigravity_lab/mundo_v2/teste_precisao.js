/* Precisão do ruído no fragmento — node mundo/teste_precisao.js
   Reproduz em Node (float32 por Math.fround; meia precisão por arredondamento de 11 bits) as contas que
   deram anéis e listras no Mali-G72, e mostra que a versão nova (textura + coordenada LOCAL) não depende delas.
   Os sombreadores gerados pelo three declaram `precision highp float`, então o problema NÃO era mediump:
   é a conta do hash (fract(p * 127.1) com p ~ 1e5) que estoura os 24 bits do float32. */
'use strict';
var f32 = Math.fround;
function f16(x) { // arredonda para 11 bits de mantissa (meia precisão)
  if (x === 0 || !isFinite(x)) return x;
  var e = Math.floor(Math.log2(Math.abs(x))), q = Math.pow(2, e - 10);
  return Math.round(x / q) * q;
}
function fract32(x) { return f32(x - Math.floor(x)); }
// hash antigo (h21 do imv.js, usado em materiais.js v1), tudo em float32
function h21(px, pz) {
  var ax = fract32(f32(px * f32(127.1))), az = fract32(f32(pz * f32(311.7)));
  var d = f32(f32(ax * f32(ax + 34.23)) + f32(az * f32(az + 34.23)));
  var qx = f32(ax + d), qz = f32(az + d);
  return fract32(f32(qx * qz));
}
var falhas = 0, total = 0;
function ok(c, m) { total++; if (!c) { falhas++; console.log('FALHOU: ' + m); } }
function distintos(x0, z0, escala) {
  var s = {}, i, j;
  for (j = 0; j < 40; j++) for (i = 0; i < 40; i++) s[h21(Math.floor((x0 + i * 0.5) * escala), Math.floor((z0 + j * 0.5) * escala)).toFixed(4)] = 1;
  return Object.keys(s).length;
}
var perto = distintos(3, 3, 58), longe = distintos(1500, 1500, 58), medio = distintos(1500, 1500, 0.22);
console.log('hash antigo, 1600 amostras: perto da origem ' + perto + ' valores distintos; a 1.500 m com escala 58: ' + longe + '; a 1.500 m com escala 0,22: ' + medio);
ok(perto > 300, 'perto da origem o hash antigo varia');
ok(longe < 40, 'a 1.500 m, escala alta, o hash antigo COLAPSA (' + longe + ' valores): é o padrão de listras/anéis');

// versão nova: coordenada local (0..250 m) x escala (0,4 / 0,032): erro de posição em meia precisão
var pior = 0;
for (var m = 0; m <= 250; m += 0.37) { var e = Math.abs(f16(m) - m); if (e > pior) pior = e; }
console.log('coordenada local em meia precisão: erro máximo ' + pior.toFixed(3) + ' m (a 1.500 m o erro seria ' + Math.abs(f16(1500.37) - 1500.37).toFixed(2) + ' m)');
ok(pior <= 0.13, 'local 0..250 m em fp16 erra no máximo 6 a 12 cm (a textura de ruído tem texel de ~1 cm: só perde detalhe fino, não vira lixo)');
ok(Math.abs(f16(1500.37) - 1500.37) >= 0.3, 'coordenada de mundo em fp16 a 1.500 m erra >= 0,3 m (por isso não é usada)');
// blocos de 250 m têm número inteiro de repetições: sem costura
[0.4, 0.032].forEach(function (s) { ok(Math.abs(250 * s - Math.round(250 * s)) < 1e-9, 'escala ' + s + ' fecha um número inteiro de repetições em 250 m'); });
// uv dos mapas (0..1) em meia precisão: erro em metros no mapa de 4 km
var pe = 0; for (var u = 0; u <= 1; u += 0.0007) { var er = Math.abs(f16(u) - u) * 4000; if (er > pe) pe = er; }
console.log('uv do mapa (0..1) em meia precisão: erro máximo ' + pe.toFixed(2) + ' m em 4 km (texel de 10 m)');
ok(pe <= 2.1, 'uv de mapa em fp16 erra <= 2 m (< 1 texel de 10 m)');
console.log(falhas ? falhas + ' de ' + total + ' falharam' : 'ok: ' + total + ' verificações de precisão');
process.exit(falhas ? 1 : 0);
