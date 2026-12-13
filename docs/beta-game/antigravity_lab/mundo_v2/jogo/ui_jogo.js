/* jogo/ui_jogo.js — Gerenciamento completo da interface em Português do Brasil:
   HUD minimalista/tática, Bússola dinâmica, Modais (Inventário, Crafting, Mapa 3D,
   Configurações Gráficas, Salvamento, Guia de Fauna e Cooperativo), Pausa e Modo Foto. */

import { MODOS_JOGO, RECEITAS_CRAFTING } from './missoes_modos.js';
import { SKINS_TATICAS } from './skins_pbr.js';

function $(id) { return document.getElementById(id); }

export function criaUIJogo(ctx) {
  ctx = ctx || {};
  var avisoTimer = 0;

  function mostraAviso(texto, dur) {
    var el = $('avisoJogo');
    if (!el) return;
    el.textContent = texto;
    el.classList.remove('oculto');
    avisoTimer = dur || 3.2;
  }

  function fechaTodosModais() {
    ['modalInventario', 'modalMapa3D', 'modalConfig', 'modalSave', 'modalFauna', 'modalCoop', 'menuPausa'].forEach(function (id) {
      var el = $(id);
      if (el) el.classList.add('oculto');
    });
  }

  function algumModalAberto() {
    var ids = ['menuInicial', 'menuPausa', 'modalInventario', 'modalMapa3D', 'modalConfig', 'modalSave', 'modalFauna', 'modalCoop'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (el && !el.classList.contains('oculto')) return ids[i];
    }
    return null;
  }

  function abreModal(id) {
    fechaTodosModais();
    var el = $(id);
    if (el) el.classList.remove('oculto');
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (e) {}
    }
  }

  function atualizaInventarioModal(missoes, jogador, corpoArmas, callbacks) {
    callbacks = callbacks || {};
    var elLista = $('listaInventario');
    var elCraft = $('listaCrafting');
    var elDesb = $('listaDesbloqueios');
    if (!elLista || !elCraft || !elDesb) return;

    var nomes = {
      kit_medico: ['Kit Médico de Campo', 'Restaura +60 de Vida imediatamente.'],
      agua_pura: ['Cantil de Água Pura', 'Restaura +55 Hidratação e +10 Energia.'],
      erva: ['Erva Medicinal Amazônica', 'Restaura +22 Vida / +15 Energia ou use para fabricar.'],
      sucata: ['Sucata Tática', 'Componente recuperado para fabricar munição.']
    };

    elLista.innerHTML = '';
    Object.keys(nomes).forEach(function (k) {
      var qtd = missoes.inventario[k] || 0;
      var card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = '<div><strong>' + nomes[k][0] + ' (' + qtd + ')</strong><small>' + nomes[k][1] + '</small></div>';
      if (k !== 'sucata') {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-peq btn-primario';
        btn.textContent = 'Usar';
        btn.disabled = qtd <= 0;
        btn.onclick = function () {
          var r = missoes.usaItem(k, jogador, corpoArmas);
          mostraAviso(r.msg, 2.5);
          if (r.ok && callbacks.aoUsarItem) callbacks.aoUsarItem(k);
          else atualizaInventarioModal(missoes, jogador, corpoArmas, callbacks);
        };
        card.appendChild(btn);
      }
      elLista.appendChild(card);
    });

    elCraft.innerHTML = '';
    RECEITAS_CRAFTING.forEach(function (rec) {
      var card = document.createElement('div');
      card.className = 'item-card';
      var custoTxt = Object.keys(rec.custo).map(function (c) { return rec.custo[c] + 'x ' + c.replace('_', ' '); }).join(' + ');
      card.innerHTML = '<div><strong>' + rec.nome + '</strong><small>' + custoTxt + ' · ' + rec.desc + '</small></div>';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-peq btn-destaque';
      btn.textContent = 'Fabricar';
      btn.onclick = function () {
        var r = missoes.fabricaReceita(rec.id, jogador, corpoArmas);
        mostraAviso(r.msg, 2.6);
        if (r.ok && rec.resultado && rec.resultado.tipo !== 'municao' && callbacks.aoUsarItem) {
          callbacks.aoUsarItem(rec.resultado.tipo === 'vida' ? 'kit_medico' : 'tonico');
        } else {
          atualizaInventarioModal(missoes, jogador, corpoArmas, callbacks);
        }
      };
      card.appendChild(btn);
      elCraft.appendChild(card);
    });

    elDesb.innerHTML = '';
    [
      ['Escopeta Onça-12 (200 XP)', missoes.desbloqueios.onca12],
      ['Colete Reforçado +30 Vida (400 XP)', missoes.desbloqueios.colete],
      ['Teleobjetiva Avançada (650 XP)', missoes.desbloqueios.lentePro]
    ].forEach(function (d) {
      var card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = '<div><strong>' + d[0] + '</strong><small>XP Atual: ' + missoes.xp() + ' · Patente: ' + missoes.patente() + '</small></div>' +
        '<span>' + (d[1] ? '✅ Desbloqueado' : '🔒 Bloqueado') + '</span>';
      elDesb.appendChild(card);
    });

    var elSkins = $('listaSkinsInv');
    if (elSkins && corpoArmas && corpoArmas.defineSkin) {
      elSkins.innerHTML = '';
      SKINS_TATICAS.forEach(function (sk) {
        var ativa = corpoArmas.skinAtual() === sk.id;
        var card = document.createElement('div');
        card.className = 'item-card';
        card.innerHTML = '<div><strong>' + sk.nome + '</strong><small>' + sk.desc + '</small></div>';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-peq ' + (ativa ? 'btn-primario' : 'btn-destaque');
        btn.textContent = ativa ? '✓ Equipada' : 'Equipar';
        btn.disabled = ativa;
        btn.onclick = function () {
          corpoArmas.defineSkin(sk.id);
          if ($('cfgSkin')) $('cfgSkin').value = sk.id;
          mostraAviso('Skin equipada: ' + sk.nome, 2.4);
          atualizaInventarioModal(missoes, jogador, corpoArmas);
        };
        card.appendChild(btn);
        elSkins.appendChild(card);
      });
    }
  }

  function atualizaFaunaModal(faunaEco) {
    var el = $('conteudoFauna');
    if (!el || !faunaEco) return;
    el.innerHTML = '';
    faunaEco.especies.forEach(function (esp) {
      var reg = faunaEco.catalogoFotos[esp.id];
      var card = document.createElement('div');
      card.className = 'fauna-card' + (reg ? ' descoberta' : '');
      var thumbHtml = reg && reg.thumb
        ? '<img class="fauna-thumb" src="' + reg.thumb + '" alt="' + esp.nome + '">'
        : '<div class="fauna-thumb">' + (reg ? '📷 Registrado (' + reg.melhorNota + ')' : 'Não fotografado ainda') + '</div>';
      card.innerHTML = thumbHtml +
        '<strong>' + esp.nome + '</strong><br>' +
        '<small style="color:#f0b95b">' + esp.sci + ' · ' + (reg ? 'Nota ' + reg.melhorNota + ' (' + reg.fotos + ' fotos)' : 'Ciclo: ' + esp.ciclo) + '</small><br>' +
        '<small style="color:#b5c3b9">' + esp.desc + '</small>';
      el.appendChild(card);
    });
  }

  function atualizaSaveModal(salvamento, aoSalvar, aoCarregar) {
    var el = $('listaSlotsSave');
    if (!el) return;
    el.innerHTML = '';
    salvamento.listaSlots().forEach(function (sl) {
      var card = document.createElement('div');
      card.className = 'item-card';
      var titulo = sl.id === 'auto' ? 'Auto-Save' : 'Espaço ' + sl.id.replace('slot', '');
      var sub = sl.vazio ? 'Vazio' : ('Região ' + sl.regiao + ' · ' + (MODOS_JOGO[sl.modo] ? MODOS_JOGO[sl.modo].nome : sl.modo) + ' · ' + sl.xp + ' XP · ' + sl.dataISO.slice(0, 16).replace('T', ' '));
      card.innerHTML = '<div><strong>' + titulo + '</strong><small>' + sub + '</small></div>';
      var acoes = document.createElement('div');
      acoes.style.display = 'flex';
      acoes.style.gap = '6px';
      if (sl.id !== 'auto' && aoSalvar) {
        var bS = document.createElement('button');
        bS.type = 'button';
        bS.className = 'btn-peq btn-primario';
        bS.textContent = 'Salvar aqui';
        bS.onclick = function () { aoSalvar(sl.id); atualizaSaveModal(salvamento, aoSalvar, aoCarregar); };
        acoes.appendChild(bS);
      }
      if (!sl.vazio && aoCarregar) {
        var bC = document.createElement('button');
        bC.type = 'button';
        bC.className = 'btn-peq btn-destaque';
        bC.textContent = 'Carregar';
        bC.onclick = function () { aoCarregar(sl.dados); };
        acoes.appendChild(bC);
      }
      card.appendChild(acoes);
      el.appendChild(card);
    });
  }

  function atualizaHUD(dt, estado) {
    if (avisoTimer > 0) {
      avisoTimer -= dt;
      if (avisoTimer <= 0 && $('avisoJogo')) $('avisoJogo').classList.add('oculto');
    }

    var j = estado.jogadorSt;
    var cl = estado.climaSt;
    var cInfo = estado.climaInfo;
    var arma = estado.armaAtual;
    var obj = estado.objetivo;

    if ($('hudRelogio')) $('hudRelogio').textContent = estado.horaTxt;
    if ($('hudClima')) $('hudClima').textContent = cInfo.icone + ' ' + cInfo.nome;
    if ($('hudTemp')) $('hudTemp').textContent = cl.tempC.toFixed(1) + '°C · ' + Math.round(cl.umidadeRel) + '% UR';
    if ($('hudBioma')) $('hudBioma').textContent = estado.biomaNome + ' · ' + Math.round(estado.altitudeM) + ' m';
    if ($('hudFps')) $('hudFps').textContent = Math.round(estado.fps || 60) + ' FPS';

    // Bússola simples orientada por yaw
    if ($('bussolaFita')) {
      var graus = ((-j.yaw * 180 / Math.PI) % 360 + 360) % 360;
      var dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
      var idx = Math.round(graus / 45) % 8;
      var alvoTxt = obj && obj.alvo ? ' · 🎯 ' + Math.round(Math.hypot(obj.alvo.x - j.x, obj.alvo.z - j.z)) + ' m' : '';
      $('bussolaFita').textContent = 'Rumo ' + Math.round(graus) + '° (' + dirs[idx] + ')' + alvoTxt;
    }

    if ($('objTitulo') && obj) $('objTitulo').textContent = obj.titulo;
    if ($('objDesc') && obj) $('objDesc').textContent = obj.desc;
    if ($('objProg') && obj) $('objProg').textContent = obj.prog;
    if ($('hudPatente')) $('hudPatente').textContent = estado.patente + ' (' + estado.xp + ' XP)';
    if ($('hudModoTag')) $('hudModoTag').textContent = MODOS_JOGO[estado.modo] ? MODOS_JOGO[estado.modo].nome : estado.modo;

    // Vitais
    if ($('barVida')) $('barVida').style.width = Math.max(0, (j.vida / j.vidaMax) * 100) + '%';
    if ($('txtVida')) $('txtVida').textContent = Math.round(j.vida);
    if ($('barEstamina')) $('barEstamina').style.width = Math.max(0, (j.estamina / j.estaminaMax) * 100) + '%';
    if ($('txtEstamina')) $('txtEstamina').textContent = Math.round(j.estamina);
    if ($('barAgua')) $('barAgua').style.width = Math.max(0, j.hidratacao) + '%';
    if ($('txtAgua')) $('txtAgua').textContent = Math.round(j.hidratacao);

    if ($('barOxWrap')) $('barOxWrap').classList.toggle('oculto', !j.mergulhando);
    if ($('barOx')) $('barOx').style.width = Math.max(0, j.oxigenio) + '%';
    if ($('txtOx')) $('txtOx').textContent = Math.round(j.oxigenio);

    if ($('tagPostura')) {
      $('tagPostura').textContent = j.cameraAerea ? 'Câmera Aérea' : j.nadando ? 'Nadando' : j.agachado ? 'Agachado' : j.correndo ? 'Correndo' : 'Em pé';
    }
    if ($('tagRoupa')) {
      var rTxt = j.molhado > 0.55 ? 'Encharcado' : j.molhado > 0.2 ? 'Úmido' : 'Seco';
      if (j.lama > 0.35) rTxt += ' · Barro';
      $('tagRoupa').textContent = rTxt;
    }
    if ($('tagLanterna')) $('tagLanterna').textContent = 'Lanterna: ' + (j.lanterna ? 'ON [F]' : 'OFF [F]');

    // Arma e slots
    if ($('armaNome') && arma) $('armaNome').textContent = arma.nome;
    if ($('armaMunicao') && arma) {
      $('armaMunicao').textContent = arma.tipo === 'camera' ? '∞ Fotos' : (estado.recarregando ? 'Recarregando…' : arma.noCarregador + ' / ' + arma.reserva);
    }
    var slotsBtns = document.querySelectorAll('#slotsBarra .slot');
    for (var s = 0; s < slotsBtns.length; s++) {
      slotsBtns[s].classList.toggle('ativo', s === estado.slotAtual);
      if (s === 1 && estado.armas && estado.armas[1]) {
        slotsBtns[1].textContent = '2 · Onça-12' + (estado.armas[1].desbloqueada ? '' : ' 🔒');
      }
    }

    if ($('mira')) $('mira').classList.toggle('mirando', !!j.mirando);
    if ($('danoDirecao')) $('danoDirecao').classList.toggle('ativo', j.danoRecente > 0);
    if ($('avisoBorda')) $('avisoBorda').classList.toggle('oculto', !j.foraDoSetor);

    if ($('promptInteracao')) {
      $('promptInteracao').classList.toggle('oculto', !estado.prompt);
      if (estado.prompt) $('promptInteracao').textContent = estado.prompt;
    }
    if ($('btnTouchInteragir')) {
      $('btnTouchInteragir').classList.toggle('interagir-ativo', !!estado.prompt);
    }
    if (estado.inventario) {
      if ($('btnRapidoCantil')) {
        var qtdC = estado.inventario.agua_pura || 0;
        $('btnRapidoCantil').textContent = (qtdC <= 0 && estado.naAguaOuChuva) ? '💧 Encher Cantil [H]' : ('💧 Cantil (' + qtdC + ') [H]');
      }
      if ($('btnRapidoKit')) {
        $('btnRapidoKit').textContent = '🩹 Kit (' + (estado.inventario.kit_medico || 0) + ') [Q]';
      }
    }
    if ($('txtEspecialFogo') && $('barEspecialFogo') && $('btnEspecialFogo')) {
      var modoEsp = estado.tecnicaFogo || 'chamas';
      $('txtEspecialFogo').textContent = modoEsp === 'chamas' ? '🔥 Contra-Fogo [G]' : '🧯 Conter Fogo [G]';
      $('btnEspecialFogo').classList.toggle('modo-conter', modoEsp === 'conter');
      $('barEspecialFogo').style.width = Math.round(estado.especialFogo || 0) + '%';
    }

    if ($('caixaDialogo')) {
      var dlg = estado.dialogo;
      $('caixaDialogo').classList.toggle('oculto', !dlg);
      if (dlg) {
        $('dlgEmissor').textContent = dlg.emissor;
        $('dlgTexto').textContent = dlg.texto;
      }
    }
  }

  return {
    mostraAviso: mostraAviso,
    abreModal: abreModal,
    fechaTodosModais: fechaTodosModais,
    algumModalAberto: algumModalAberto,
    atualizaInventarioModal: atualizaInventarioModal,
    atualizaFaunaModal: atualizaFaunaModal,
    atualizaSaveModal: atualizaSaveModal,
    atualizaHUD: atualizaHUD
  };
}
