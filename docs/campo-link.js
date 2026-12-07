/* ==========================================================================
   campo-link.js — injeta o botão "📷 Campo RR 3D" na barra lateral (.tools)
   de fogororaima.com.br, logo abaixo de "◎ Onde estou", sem cobrir o painel
   inferior no celular nem no PC.
   ========================================================================== */
(function () {
  'use strict';

  function montar() {
    if (document.getElementById('btnCampoRR3D')) return;

    var b = document.createElement('a');
    b.id = 'btnCampoRR3D';
    b.href = 'https://campo.fogororaima.com.br/';
    b.textContent = '📷 Campo RR 3D';
    b.title = 'Enviar fotos de campo de Roraima (GPS + bússola) para melhorar o simulador 3D';
    b.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:5px',
      'background:rgba(16,46,30,.90)',
      'color:#e8fff2',
      'border:1px solid rgba(74,214,135,.75)',
      'border-radius:999px',
      'padding:7px 12px',
      'font:700 12px/1.1 system-ui,-apple-system,Segoe UI,sans-serif',
      'text-decoration:none',
      'white-space:nowrap',
      'box-shadow:0 3px 10px rgba(0,0,0,.35)',
      'backdrop-filter:blur(6px)'
    ].join(';');
    b.onmouseenter = function () { b.style.background = 'rgba(28,88,55,.96)'; };
    b.onmouseleave = function () { b.style.background = 'rgba(16,46,30,.90)'; };

    var tools = document.querySelector('.tools');
    if (tools) {
      tools.appendChild(b);
    } else {
      b.style.position = 'fixed';
      b.style.right = '12px';
      b.style.top = '112px';
      b.style.zIndex = '900';
      document.body.appendChild(b);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', montar);
  } else {
    montar();
  }
})();
