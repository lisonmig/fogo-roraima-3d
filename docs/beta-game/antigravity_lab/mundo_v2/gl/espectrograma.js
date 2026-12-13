/* gl/espectrograma.js — Espectrograma Bioacústico Vivo ("Ouvir o Silêncio").
   Lê AnalyserNode de audio_ambiente.js e desenha cascata de frequências em tempo real.
   Custo zero quando oculto. Separa explicitamente MEDIDO (sinal Web Audio) x ESTIMADO (biofonia por bioma/cicatriz). */

export function criaEspectrograma(opts) {
  var audioAmb = opts.audioAmb;
  var boxEl = opts.boxEl;
  var canvas = opts.canvasEl;
  var statusEl = opts.statusEl;
  var visivel = false;
  var ctx2d = canvas ? canvas.getContext('2d') : null;
  var bins = null;
  var accT = 0;

  function corMagma(v) {
    // 0..255 -> paleta gravador de campo (preto -> verde-floresta -> ouro -> coral)
    if (v < 64) return [12 + (v >> 2), 20 + (v >> 1), 18 + (v >> 2)];
    if (v < 140) return [24 + ((v - 64) * 1.1) | 0, 70 + ((v - 64) * 1.9) | 0, 50];
    if (v < 205) return [110 + ((v - 140) * 2.1) | 0, 210, 65];
    return [248, 220 - ((v - 205) * 1.8) | 0, 90];
  }

  return {
    visivel: function () { return visivel; },
    defineVisivel: function (v) {
      visivel = !!v;
      if (boxEl) boxEl.classList.toggle('on', visivel);
      if (visivel && ctx2d) {
        ctx2d.fillStyle = '#0b100d';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        ctx2d.strokeStyle = 'rgba(74,214,135,0.16)';
        ctx2d.lineWidth = 1;
        [0.25, 0.5, 0.75].forEach(function (f) {
          var y = Math.round(canvas.height * f) + 0.5;
          ctx2d.beginPath(); ctx2d.moveTo(0, y); ctx2d.lineTo(canvas.width, y); ctx2d.stroke();
        });
        ctx2d.fillStyle = 'rgba(183,200,190,0.6)';
        ctx2d.font = '600 9px ui-monospace, Consolas, monospace';
        ctx2d.fillText('Agudos (Cigarras)', 4, 11);
        ctx2d.fillText('Médios (Aves)', 4, Math.round(canvas.height * 0.52));
        ctx2d.fillText('Graves (Vento/Fogo)', 4, canvas.height - 4);
      }
    },
    atualiza: function (dt) {
      if (!visivel || !ctx2d) return;
      accT += dt;
      if (accT < 0.045) return; // ~22 Hz cascata suave, custo mínimo
      accT = 0;

      var analyser = audioAmb.getAnalyser ? audioAmb.getAnalyser() : null;
      var bio = audioAmb.estadoBiofonia ? audioAmb.estadoBiofonia() : { periodo: 'dia', biofonia: 1, queimado: false, chao: 'lavrado' };
      var W = canvas.width, H = canvas.height;

      // Desloca cascata 2 px para a esquerda
      ctx2d.drawImage(canvas, 2, 0, W - 2, H, 0, 0, W - 2, H);

      if (analyser && audioAmb.ativo()) {
        if (!bins || bins.length !== analyser.frequencyBinCount) bins = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(bins);
      } else {
        if (!bins) bins = new Uint8Array(64);
        bins.fill(0);
      }

      var nBins = Math.min(bins.length, 64);
      for (var y = 0; y < H; y++) {
        var bIdx = Math.min(nBins - 1, Math.floor((1 - y / H) * nBins));
        var val = bins[bIdx] || 0;
        var c = corMagma(val);
        ctx2d.fillStyle = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
        ctx2d.fillRect(W - 2, y, 2, 1);
      }

      if (statusEl) {
        var txtBio = bio.queimado
          ? 'Cicatriz pós-fogo · silêncio bioacústico (ESTIMADO)'
          : (bio.biofonia > 0.35
            ? 'Mata intacta (' + bio.periodo + ') · biofonia ativa (ESTIMADO)'
            : 'Campo aberto / água (' + bio.chao + ')');
        statusEl.textContent = (audioAmb.ativo() ? '🎙️ Gravador ativo · ' : '🔇 Ligue o som · ') + txtBio;
      }
    }
  };
}
