# Guardião de Roraima — Manual e Arquitetura do Jogo 3D

**Guardião de Roraima** é um jogo FPS 3D de mundo aberto, sobrevivência e ação ambientado em um território fictício inspirado na Amazônia brasileira e nos lavrados (savanas) de Roraima, construído diretamente sobre os mapas reais e o motor WebGL2 de `antigravity_lab/mundo_v2/`.

---

## 1. Como Executar

### Opção A — Dentro do repositório atual
Suba um servidor HTTP local na raiz do projeto:
```powershell
python -m http.server 8765 --directory "e:\copia do deepseek- imersivo"
```
Depois abra no navegador:
- `http://127.0.0.1:8765/antigravity_lab/mundo_v2/jogo.html` (Setor padrão: `1013596` — Transição Amazônia/Lavrado/Igarapés)
- Regiões disponíveis via parâmetro `?id=`:
  - `1013596` — Transição Amazônia · Lavrado · Igarapés
  - `1001120` — Floresta Amazônica Densa
  - `996608` — Lavrado & Veredas de Buriti
  - `989572` — Fronteira Norte & Serras

### Opção B — Pelo Pacote ZIP Completo (`roraima_fps_jogo_completo.zip`)
1. Extraia `roraima_fps_jogo_completo.zip` para qualquer pasta.
2. No Windows, dê duplo clique em **`INICIAR_JOGO.bat`** (ou execute `python iniciar_jogo.py` em qualquer sistema).
3. O navegador abrirá automaticamente no Menu Inicial do jogo.

---

## 2. Controles (Teclado e Mouse)

| Tecla / Botão | Ação |
|---|---|
| `W A S D` / Setas | Mover personagem (ou câmera aérea/foto) |
| `Mouse` | Olhar e mirar (Pointer Lock ao clicar no mundo; ou arraste) |
| `Botão Esquerdo` | Disparar arma / Escanear / Fotografar fauna |
| `Botão Direito` | Mira de precisão (ADS) / Zoom da teleobjetiva |
| `Shift` | Correr (consome estamina) / Acelerar câmera aérea |
| `C` / `Ctrl` | Agachar / Mergulhar na água |
| `Espaço` | Pular / Escalar degraus e obstáculos baixos / Subir na água |
| `R` | Recarregar arma |
| `1` `2` `3` `4` | Trocar equipamento (*Curupira-X7*, *Onça-12*, *Tupã-Bio*, *Arara-Pro*) |
| `E` | Interagir (coletar suprimentos e resgatar equipe) |
| `F` | Ligar/desligar lanterna tática |
| `I` / `Tab` | Abrir Mochila (Inventário, Fabricação e Desbloqueios) |
| `M` | Abrir Mapa Tático 3D rotacionável |
| `P` | Alternar Modo Foto Cinematográfico |
| `V` | Alternar Câmera Aérea Livre |
| `Esc` | Menu de Pausa |

---

## 3. Arquitetura Modular (`antigravity_lab/mundo_v2/jogo/`)

| Arquivo | Responsabilidade |
|---|---|
| `jogo.html` / `jogo/jogo.css` | Estrutura completa da UI em Português do Brasil (Carregamento, Menu Inicial, HUD, Modais). |
| `jogo/motor_jogo.js` | Integrador principal: conecta o terreno/flora/céu/nuvens/água WebGL2 de `gl/` aos módulos de jogo. |
| `jogo/clima_dinamico.js` | Ciclo 24h, estados climáticos tropicais, raios/trovões, acúmulo/alagamento/evaporação, temperatura/umidade, gotas na lente e arco-íris. |
| `jogo/jogador_fps.js` | Física 3D em 1ª pessoa, natação, mergulho, escalada, lama deformável, fadiga, colisões com troncos/objetos e reação com vegetação. |
| `jogo/corpo_armas_3d.js` | Corpo completo visível (tronco/pernas/botas/braços), roupas que ficam molhadas e sujas de barro e 4 equipamentos 3D procedurais. |
| `jogo/combate_ia.js` | Balística, traçantes, partículas/fragmentos, barris explosivos, caixotes/antenas destrutíveis e FSM dos adversários *Sombra-Roraima*. |
| `jogo/fauna_ecossistema.js` | 10 grupos de fauna articulada com ciclos diurno/crepuscular/noturno e sistema de fotografia com notas (Ouro/Prata/Bronze). |
| `jogo/audio_jogo.js` | Áudio espacial 3D binaural (Web Audio API): respiração dinâmica, passos por superfície, galhos, disparos, trovões e fauna. |
| `jogo/missoes_modos.js` | 8 modos jogáveis + Modo Foto + Câmera Aérea, Campanha em 5 atos, Inventário, Fabricação, XP/Patentes e Cooperativo (`BroadcastChannel` + IA). |
| `jogo/mapa_3d.js` | Mapa Tático 3D isométrico rotacionável por mouse + mini-radar da HUD + viagem rápida e troca de setor. |
| `jogo/salvamento.js` | 3 slots locais + auto-save (`localStorage`) + Exportação/Importação `.json`. |
| `jogo/skins_pbr.js` | Carregador glTF 2.0 PBR, gerador de 4 skins táticas selecionáveis (Selva, Lavrado, Noturno, Clássico), Atlas PBR da fauna e formas orgânicas com UV. |
| `jogo/assets_pbr/` | Modelos 3D fotogramétricos e texturas PBR 100% CC0 do Poly Haven (`bolt_action_rifle_7_62`, `service_pistol`, `Camera_01`, `barrel_03`, `wooden_crate_01`, `ammo_box`, `brown_leather`, `fabric_leather_02`, `rusty_painted_metal`). |
| `jogo/teste_jogo.mjs` | Suíte automatizada de testes unitários em Node.js. |
| `jogo/ARQUITETURA_UE5_AAA.md` | Blueprint técnico para produção AAA em Unreal Engine 5 (Nanite, Lumen, Niagara, Chaos, MetaSounds, World Partition, PCG). |

---

## 4. Como Expandir Progressivamente Além dos 2 km²
O setor inicial jogável cobre **2 km²** (`RAIO_SETOR_2KM2 = 707 m`), inserido dentro de blocos de **4×4 km** (`lado_m = 4000`). Para expandir continuamente:
1. Aumente `RAIO_SETOR_2KM2` em `jogo/jogador_fps.js` até `1900 m` para liberar os 16 km² completos do bloco carregado.
2. Adicione novos IDs de setores de Roraima gerados por `ferramentas/area_mundo.py` em `mundo/dados/<id>/` e registre-os no seletor `#selRegiaoInicio` de `jogo.html` e na rotação de troca de setor em `jogo/motor_jogo.js`.
