# Arquitetura AAA — Versão Unreal Engine 5 (Guardião de Roraima)

Este documento descreve a arquitetura de referência para a edição AAA em **Unreal Engine 5.4+** do projeto *Guardião de Roraima*, espelhando os sistemas já implementados na versão executável WebGL2 (`jogo.html`).

---

## 1. Mundo Aberto e Expansão Progressiva
- **World Partition + Data Layers:** dividir Roraima em células de 1 km² com streaming assíncrono (HLODs em 3 níveis: malha densa < 150 m, impostors Nanite 150–800 m, terreno base > 800 m). A região inicial de **2 km²** ocupa um setor central com transição contínua para os setores adjacentes de Amazônia densa, lavrado e serras.
- **Large World Coordinates (LWC):** precisão dupla nativa para evitar jitter de câmera além de 4 km.
- **PCG (Procedural Content Generation):**
  - Biomas dirigidos por máscaras raster (`classes.bin` + `dossel.bin` + `umidade` HAND).
  - Estratos florestais em 5 camadas: emergentes (castanheira/faveira), dossel irregular, sub-bosque (samambaias/calatheas/cipós), serrapilheira com fungos/musgos e buritizais restritos às veredas úmidas.
  - Quebra de repetição por amostragem Poisson-Disk + variação de escala/rotação/matiz por instância.

## 2. Motor Gráfico e Materiais
- **Nanite:** malhas de árvores escaneadas, troncos caídos em decomposição, rochas de cachoeira e folhagem Nanite (Preserve Area habilitado).
- **Lumen (GI Dinâmica + Reflexos):**
  - Iluminação global em tempo real adaptada ao dossel fechado (oclusão profunda sob copas e fachos volumétricos ao atravessar clareiras).
  - Reflexos espelhados nos igarapés, lagos temporários e solo encharcado pós-chuva.
  - Fallback automático para Ray Tracing por hardware quando disponível em GPU compatível.
- **Texturas PBR 4K/8K e Virtual Texturing (RVT):**
  - Runtime Virtual Texture no terreno mesclando areia clara, solo argiloso de lavrado, serrapilheira escura e **lama deformável** (deslocamento por pegadas e rodas via render target persistente).
- **Volumetric Clouds & Exponential Height Fog:** nuvens cumulonimbus tropicais dinâmicas, névoa volumétrica e dispersão atmosférica sincronizadas com a posição solar real de Roraima (UTC-4).

## 3. Física, Vegetação Reativa e Clima (Niagara + Chaos)
- **Chaos Physics:** destruição fragmentada de barricadas, caixotes, antenas ilegais e explosão de barris com detritos físicos.
- **Vegetação Reativa:** Pivot Painter 2.0 + campo vetorial radial no jogador (`MPC_JogadorPos`) dobrando samambaias, capim-agreste e galhos baixos ao contato.
- **Niagara Fluids / Particles:**
  - Chuva tropical colidindo com copas e superfícies (splashes diferenciados em folha, terra e água).
  - Acúmulo progressivo de poças (`Material Parameter Collection` de umidade/poça), elevação do nível da água nos igarapés e evaporação em névoa após a chuva.
  - Pós-processamento de lente com gotas dinâmicas, DoF cinematográfico e arco-íris pós-tempestade.

## 4. Personagem, IA e Fauna
- **True First-Person (`Full-Body Mesh` + `IK`):** esqueleto único visível em primeira pessoa com Motion Matching / Control Rig para caminhada, corrida, agachar, escalada (*mantle*), natação e estado de tecido (parâmetros `Molhado` e `SujeiraBarro` no shader do uniforme).
- **StateTree / Behavior Tree (IA Adversária):** patrulha, percepção auditiva/visual (`AISense_Sight`, `AISense_Hearing`), cobertura tática via EQS (*Environment Query System*) e combate coordenado.
- **Mass Entity / Smart Objects (Fauna):** simulação escalável para 10 grupos de fauna (onça-pintada, capivara, tamanduá, veado, macaco-prego, arara/tucano, jacaré, sucuri, borboletas Morpho/vaga-lumes, peixes e anfíbios) com ciclos circadianos.

## 5. Áudio Espacial (MetaSounds)
- **MetaSounds + Convolution Reverb:** bancos separados para acústica de mata fechada (reflexão curta e absorção alta) × lavrado aberto × ambiente subaquático.
- **Binaural HRTF:** espacialização de passos por material físico (`Physical Material`), estalo de galhos, respiração dinâmica por estamina, chuva por cobertura de dossel e trovões atrasados pela velocidade do som.
