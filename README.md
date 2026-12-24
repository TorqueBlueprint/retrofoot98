# RetroFoot '98 — V14

Gestão de futebol à moda antiga, com o jogo em 3D, modo **um jogador** (com amigos no mesmo PC, à vez) e modo **online**.

![Jogo em 3D](capturas/jogo-3d.png)

## Como começar (Windows)

1. Instala o **Node.js 20 ou mais recente** (nodejs.org).
2. Faz duplo clique em **INICIAR_WINDOWS.bat**. O navegador abre em `http://localhost:3210`.
3. No menu principal escolhe **Um jogador** ou **Online**.

Não precisa de instalar mais nada (o jogo não tem dependências externas; o motor 3D vem incluído).

**Se já jogavas uma versão anterior:** copia o ficheiro `data/state.json` da pasta antiga para a pasta `data` desta versão. Os mundos, as contas e as épocas continuam onde estavam.

## Modos de jogo

### Um jogador
- No PC onde o jogo está instalado não precisas de conta: carregas em **Começar** e crias a carreira.
- **Amigos no mesmo PC**: ao criar a carreira, ou mais tarde em *Opções*, juntas até 7 amigos. Cada um escolhe o seu clube. Quando um acaba, carrega em **Terminar a vez** e aparece o ecrã "Passa o rato a…" para o seguinte. Quando todos terminam, a jornada começa.
- Durante a jornada, a caixa com o nome do treinador (em cima) escolhe de quem é o jogo que estás a ver.
- Escolhes o modo rápido e se o mercado tem janelas. A velocidade dos jogos muda-se durante o próprio jogo, com a barra por cima do campo (0,5x a 4x).

- **Cópia da carreira num ficheiro**: em *Um jogador* e em *Opções*, **Guardar cópia** descarrega um ficheiro `.rf98` com a carreira; em *Um jogador*, **Carregar cópia** mostra o que o ficheiro tem e pede confirmação. Serve para mudar de computador ou para recuperar a carreira se os dados do navegador forem limpos. Carregar nunca apaga nada sem perguntar: se já tens essa carreira, escolhes **Substituir** ou **Guardar as duas**. Só se guarda entre jornadas, e os golos para rever em 3D não vão na cópia.

### Online
- Cada treinador joga no seu PC e precisa de uma conta (nome e palavra-passe).
- **Mundo privado**: entras com o código de convite. **Mundo público**: qualquer pessoa entra.
- A jornada começa quando todos carregam em **Continuar** (nos mundos públicos podes definir um prazo, até 1 dia para uma liga diária).
- Para os amigos entrarem de fora de casa, usa um túnel (por exemplo Cloudflare Tunnel) para `http://localhost:3210`. Por segurança, quem entra pelo túnel nunca usa o modo sem conta.

## O jogo em 3D
- Estádio com as **medidas reais**: campo de 105 × 68 m (344 × 223 ft), balizas de 7,32 × 2,44 m (24 × 8 ft), área de 16,5 m (54 ft), círculo central de 9,15 m (30 ft).
- Os 22 jogadores usam o modelo e as animações Mixamo do estádio da Motoropolis, mais as novas: correr, sprint, conduzir a bola, passe, remate forte, cabecear, carrinho, correr de lado e de costas (os defesas não tiram os olhos da bola), cair nas faltas, lançamento lateral, defesas, mergulhos, pontapé de baliza e reposição com a mão do guarda-redes, três festejos diferentes e desânimo depois dos golos.
- Bancadas com público (que salta nos golos), placard, publicidade fictícia e torres de iluminação.
- Câmaras: **TV** (como nas transmissões), **Alto**, **Baliza** e **Perto**. O nome de quem tem a bola aparece por cima dele.
- **Barra de velocidade** por cima do campo: arrasta para os lados (0,5x a 4x). Só o criador do mundo a mexe.
- **Câmara lenta automática nos remates**: o remate, a defesa ou o golo são mostrados quase em tempo real, mesmo com o jogo rápido. A bola aparece maior quando a câmara está longe.
- Quando a bola sai, entra na baliza ou é defendida para canto, faz o trajeto completo antes da reposição.
- O público mexe-se: braços, saltos e acenos, e explode nos golos.
- Balizas com rede a sério (telhado, rede inclinada e laterais), que abana quando a bola entra.
- **Tática por cima do campo**: o botão Tática abre um painel sobre o jogo com táticas rápidas (Tudo ao ataque, Pressão alta, Equilibrado, Contra-ataque, Segurar o resultado) e todos os ajustes; o **radar** no canto mostra as posições de todos os jogadores.
- O servidor continua a mandar em tudo: o 3D desenha exatamente as posições do motor de jogo, por isso todos os treinadores veem o mesmo lance.
- **Som do jogo** (3D e 2D): o público acompanha a jogada (cresce perto da baliza, "uuh" nas ocasiões, explode num golo da casa), apito do árbitro, toques na bola, remates, luvas do guarda-redes e rede. Segue a imagem, também nas repetições. Liga-se e desliga-se no botão **Som** por baixo do campo; o volume está em *Opções*. É todo gerado pelo jogo, sem gravações.
- Em computadores mais fracos ou telemóveis podes mudar para o **campo 2D** (botão 2D no jogo ou em *Opções*).
- No fim de cada jornada aparece o **resumo do teu jogo**: marcadores (com repetição), melhor em campo, notas das duas equipas, números lado a lado, cartões e lesões, duas ou três frases tiradas dos números e o que mudou na tabela. Enter fecha. Os últimos 5 jogos ficam em **Jornada e resultados**.
- Na ficha de cada jogador vês a nota média na época e quantas vezes foi o melhor em campo.
- Depois de cada jornada, em **Jornada e resultados**, revês os golos em 3D.

## Menus
- **O clube**: Início, Carreira, Finanças (estádio, bilhetes, patrocínios, contratos, extrato), Staff, Formação e olheiros.
- **Adversário**: relatório do próximo jogo (classificação, forma, casa e fora, onze provável, como costumam jogar, jogadores perigosos, setor a setor, ausências e jogos anteriores) com sugestões que se aplicam e se desfazem com um botão. Usa só o que já se viu em jogos passados; quanto melhor o analista tático e os olheiros, mais certo fica. Cada clube da IA tem agora um estilo próprio.
- **A equipa**: Plantel e onze (quadro tático: tocas num titular e depois noutro jogador para trocar), Tática (instruções, bolas paradas, plano B), Treino.
- **Mercado**: Procurar jogadores, Negociações, Agentes livres, Leilões e cláusulas, Vender jogadores.
- **Competições**: Classificações, Jornada e resultados, Taças, Quadro de honra.
- **Mundo**: Notícias, Conversa (online) e Opções.
- O botão âmbar em cima à direita é sempre a ação principal: **Continuar**, **Terminar a vez** ou **Jogo ao vivo**.

## Mercado realista (novo na V14)
- **Janelas de transferências**: jornadas 1–5 e 12–15 (pode desligar-se em *Opções*). Fora das janelas só há agentes livres.
- **Valor de mercado** depende da força, da idade, do potencial (se o conheceres) e dos anos de contrato.
- **Clubes da IA**: pedem bem mais do que o valor pelos titulares e pelos 3 melhores, não vendem quem lhes deixaria a posição sem gente, não emprestam titulares e **perdem a paciência** ao fim de algumas contrapropostas baixas (fecham as negociações durante 3 jornadas).
- **Propostas da IA pelos teus jogadores**: durante as janelas chegam propostas; aceitas, recusas ou pedes mais.
- **O jogador também decide**: pede um salário para mudar (mais se subir de divisão) e recusa descer duas divisões.
- **Teto salarial**: a direção não aprova contratações que passem o limite de salários do clube.
- **Agentes livres**: quem acaba contrato (ou é rescindido) fica sem clube. Contratas a qualquer altura pagando só o prémio de assinatura (6 salários). O salário pedido baixa a cada jornada.
- **Entre treinadores**: preço mínimo de metade do valor de mercado, um jogador comprado não pode ser revendido a outro treinador durante 6 jornadas e negócios muito abaixo do valor aparecem nas notícias. Em cada venda o vendedor paga uma taxa de 5%.
- **Rescisões**: pagas metade dos salários que faltam do contrato.
- Mantém-se tudo o que já existia: leilões, cláusulas de rescisão, empréstimos com opção de compra, prestações e percentagem de venda futura.

## Tudo o resto
Tática fina com plano B, taças com penáltis, carreira com propostas e despedimentos, formação com potencial escondido, olheiros, estádio e bilheteira, patrocínios por objetivos, falência, dérbis, rivalidades, conversa, conquistas, quadro de honra e ranking global. Os nomes dos jogadores são fictícios; para usares os teus, vê **PATCH.md**.

## Para quem mexe no código
- `server/` — servidor Node.js sem dependências. O motor de jogo está em `engine.js`, a jornada em `live.js` e `round.js`, o mercado realista em `transfers.js`.
- `public/` — interface (módulos JavaScript sem compilação). O estádio 3D está em `public/js/stadium3d.js` (Three.js r169 em `public/vendor/three`).
- `npm test` corre os testes automáticos (época completa, mercado, modo um jogador, online, tempo real).
- `MATCH_SPEED` (variável de ambiente) força a velocidade de todos os jogos; sem ela cada mundo usa a sua.
