# Plano técnico — RetroFoot V12 Multiplayer

## Objetivo

Criar mundos de futebol persistentes com clubes partilhados e treinadores reais; cada treinador gere o clube durante a preparação e carrega em READY. Todos os encontros da jornada são calculados por **um servidor autoritativo**, nunca pelo navegador.

## Fase 1 — MVP jogável (incluída neste ZIP)

**Servidor:** Node.js, HTTP JSON, Server-Sent Events, autenticação por password scrypt e cookie HttpOnly, persistência atómica JSON.

**Mundos:** públicos (descobertos em lista) e privados (código de convite); Portugal e outros seis países; quatro divisões de oito clubes; 14 jogos clássicos seriam possíveis, mas o MVP usa **24 jornadas** como no modo alargado do projeto. 2–8 jogadores se começar só na 4.ª; 2–32 se permitir qualquer divisão.

**Preparação:** cada treinador escolhe um clube livre, ajusta formação/comportamento/intensidade e onze titular. Pode marcar ou retirar READY. O servidor só avança quando os treinadores com clube escolhido estão todos READY, com mínimo de dois. Mundos públicos podem optar por um prazo de READY; salas privadas aguardam todos.

**Mercado:** propostas entre clubes, compra, empréstimo, contrapropostas, aprovação, prestações, percentagem de futura venda, empréstimos com regresso e opção de compra. Verificação de propriedade, orçamento e elenco no servidor. IA para clubes sem treinador.

**Resultados:** dezasseis encontros da jornada (quatro por divisão), tabelas, eventos e época seguinte. Atualização de todos os navegadores por SSE. Nenhum cliente pode enviar golos ou dinheiro arbitrariamente.

**Compatibilidade:** o modo V11.3 solo está incluído, mas as respetivas gravações não são importadas automaticamente para mundos multiplayer.

## Fase 2 — 2D verdadeiramente sincronizado

Separar o motor 2D V11.3 em **lógica de acontecimentos** e **animação gráfica**. O servidor guarda uma sequência determinística de lances (passes, movimentos, remates, faltas, lesões, golos). Os browsers reproduzem essa sequência e recebem o mesmo relógio de jogo. O jogo passa por estados `READY → LIVE 1.ª PARTE → INTERVALO → LIVE 2.ª PARTE → RESULTADOS`. No intervalo ambos os treinadores alteram substituições e instruções com limite temporal.

## Fase 3 — Gestão completa e economia de mundo

Migrar treino, staff, lesões, moral, reputação, despedimentos, prémios e taças da V11.3. Transferências sob condições contratuais completas, AI scouting, salário/escalões e leilões. Mercados com limites e períodos de transferências.

## Fase 4 — Persistência, segurança e escalabilidade

Passar para PostgreSQL com transações ACID para todos os movimentos financeiros; identificadores duráveis; backups automáticos, migrações, logs de auditoria e ferramentas de moderação. Acrescentar recuperação de password, antispam por utilizador e IP, prazos anti-bloqueio e regras de abandono de clubes.

## Fase 5 — Mundo público na Internet

Deploy num servidor Node.js com armazenamento persistente, domínio e TLS/HTTPS. Monitorização de CPU/RAM/conexões, alerta de indisponibilidade, testes de carga e políticas de proteção dos dados. Múltiplos mundos, rankings históricos globais e convites de amigos.

## Nota de arquitetura

Uma chamada a um modelo generativo para cada jogada é cara e pouco consistente. Para decisões de futebol e mercado, **IA clássica de agentes por regras, orçamento, prioridades e probabilidade** permite respostas rápidas e reproduzíveis. Modelos de aprendizagem podem ser estudados depois, sem colocar uma dependência externa no loop de cada frame.
