/* reporta.js — botão "Reportar problema": um toque copia, em texto, onde a pessoa está e o estado da tela
   (tela, endereço, posição, altura do chão, altura sobre o chão, fps), para colar numa conversa e reproduzir o bug.
   Não envia nada sozinho e não coleta dado pessoal: só o que está na tela. */
function linha(k, v) { return k + ': ' + v; }

export function montaRelatorio(ctx) {
  var p = ctx.pose || {}, f = function (n, d) { return isFinite(n) ? Number(n).toFixed(d == null ? 1 : d) : 'n/d'; };
  return [
    'RELATÓRIO DE PROBLEMA',
    linha('tela', ctx.tela || 'n/d'),
    linha('endereço', ctx.url || 'n/d'),
    linha('posição x,z (m)', f(p.x) + ', ' + f(p.z)),
    linha('altura da câmera y (m)', f(p.y)),
    linha('altura do chão (m)', f(ctx.chao)),
    linha('altura sobre o chão (m)', f(p.y - ctx.chao)),
    linha('olhar yaw,pitch', f(p.yaw, 2) + ', ' + f(p.pitch, 2)),
    linha('fps', ctx.fps == null ? 'n/d' : f(ctx.fps, 0)),
    linha('tela do aparelho', (ctx.larg || '?') + 'x' + (ctx.alt || '?')),
    linha('hora', ctx.hora || 'n/d')
  ].join('\n');
}

/* ctx(): { tela, pose, chao, fps } vindo da página. ancora (opcional): o botão entra na barra do topo, antes dela,
   em fluxo normal (fora da coluna de legendas). Sem ancora, fica flutuando à direita. */
export function criaBotaoReporta(ctx, ancora) {
  var bt = document.createElement('button'); bt.type = 'button'; bt.id = 'reportaBt'; bt.textContent = 'Reportar problema';
  var NA_BARRA = !!(ancora && ancora.parentNode);
  bt.style.cssText = NA_BARRA
    ? 'flex:none;min-height:28px;min-width:0;padding:2px 8px;border-radius:6px;border:1px solid #ff9a8a;background:rgba(20,20,20,.9);color:#ff9a8a;font:600 11px system-ui,sans-serif'
    : 'position:fixed;right:8px;top:304px;z-index:46;min-height:34px;padding:0 12px;border-radius:8px;border:1px solid #ff9a8a;background:rgba(20,20,20,.9);color:#ff9a8a;font:600 12px system-ui,sans-serif';
  bt.addEventListener('click', function () {
    var c = ctx(), txt = montaRelatorio({ tela: c.tela, url: location.href, pose: c.pose, chao: c.chao, fps: c.fps, larg: window.innerWidth, alt: window.innerHeight, hora: new Date().toISOString() });
    var fim = function (ok) { bt.textContent = ok ? 'Copiado! Cole na conversa' : 'Não copiou: tire print'; setTimeout(function () { bt.textContent = 'Reportar problema'; }, 2500); };
    try { navigator.clipboard.writeText(txt).then(function () { fim(true); }, function () { fim(false); }); } catch (e) { fim(false); }
  });
  if (NA_BARRA) ancora.parentNode.insertBefore(bt, ancora); else document.body.appendChild(bt);
  return bt;
}
