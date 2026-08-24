# Plano de Ajustes — MusicLab Instrument (24/08/2026)

Comparação entre `spec/spec-frontend.md` e o código real (`music-lab` =
frontend, `instrument` = backend), a partir de dois pedidos na mesma sessão:

1. A tela de execução (`/execucao/[sessaoId]`) deveria mostrar a letra da
   música, como já acontece em `/musicas/[id]/configurar`.
2. O print da sessão "Execução #5" reapareceu (`Esperada: C4 · Tocada: C8`,
   `Desvio: 4803 cents`, `1786990792246 ms`) — decidir se é bug novo ou o
   mesmo já catalogado em `spec/plano-ajustes-2026-08-20.md`.

---

## 1. Diagnóstico

### 1.1 Timestamp gigante (`1786990792246 ms`) — não é um bug novo

Confirmado de novo em `app/execucao/[sessaoId]/page.tsx:104-112`
(`onNotaEstabilizada`): o `timestampMs` enviado ao backend já vem de
`metronomo.obterTempoMs()`, não de `Date.now()`, desde o commit `b833326`
(18/08). `1786990792246` é epoch em ms — sintoma de uma versão anterior a
esse commit. **Nenhuma ação necessária aqui**; o print citado na conversa é
antigo (o mesmo já descartado no plano de 20/08, seção 1).

### 1.2 Cifra sem rolagem — também não é um bug novo

`CifraViewer.tsx`/`TabStaff.tsx` já renderizam a lista/pauta **completa**
desde o início da prática e calculam `indiceAtual` a cada
`requestAnimationFrame` via `obterTempoMs()`, com auto-scroll seguindo a nota
atual (`scrollIntoView`/playhead SVG). Confirmado de novo nesta sessão —
comportamento correto, igual ao plano de 20/08.

### 1.3 Desvio de oitava (`C4` esperado, `C8` tocado, `4803 cents`) — bug real, causa raiz corrigida nesta sessão

Este era o único item do plano de 20/08 marcado como **"gap real ainda
pendente"** (seção 3.2 de lá) — proposto mas não implementado, porque exigia
teste com microfone real antes de aplicar às cegas. Ficou confirmado que
segue reproduzível (o relato desta sessão bate com a mesma assinatura: `4803
cents ≈ 4800 cents = 4 oitavas exatas`).

**Causa raiz**: `lib/pitch.ts#frequenciaParaNota` convertia Hz → nota/oitava
sem nenhum limite de faixa. O detector de pitch por autocorrelação
(McLeod/YIN via `pitchy`, em `workers/pitch-processor.worklet.ts`)
ocasionalmente trava num harmônico (2×, 4×) ou subharmônico (0.5×, 0.25×) da
frequência real — erro clássico desse tipo de algoritmo, não um problema de
captura ou de rede. `4800 cents` de desvio é exatamente 4 oitavas, consistente
com o worklet reportando `~4186 Hz` (harmônico de `~262 Hz`, C4) e o pipeline
nomeando isso como C8 sem questionar.

**Bug secundário encontrado durante a correção**: mesmo corrigindo só o
*nome* da nota (ex.: normalizar oitava e mostrar "C4" na UI), o
`frequenciaHz` enviado ao backend em `NotaTocadaWsMessage` continuava sendo o
valor bruto do detector (`~4186 Hz`). O backend (`ComparacaoService
#calcularDesvioCents`, `instrument/src/main/java/.../ComparacaoService.java:52`)
usa esse Hz cru, não o nome da nota, para calcular `desvioCents` — corrigir só
a exibição teria deixado a UI mostrando "C4" (nome certo) junto com "4803
cents de desvio" (herdado do Hz errado), uma inconsistência pior que a
original.

**Correção aplicada** (`music-lab`):
- `lib/pitch.ts`: `frequenciaParaNota(frequenciaHz, faixa?)` agora aceita uma
  `FaixaFrequencia` opcional (`frequenciaMinHz`/`frequenciaMaxHz`, já expostos
  pelo DTO `Instrumento` — existiam no tipo mas não eram usados no client) e
  dobra/divide a frequência por 2 (até 6 oitavas) até ela caber na faixa do
  instrumento, *antes* de nomear a nota. Retorna também
  `frequenciaHzCorrigida` na `NotaDetectada`.
- `hooks/useAudioCapture.ts`: nova opção `faixaFrequencia`; a nota
  estabilizada agora nomeia **e envia ao WS** a frequência já corrigida
  (`nota.frequenciaHzCorrigida`), não a bruta — mantém nome e desvio em cents
  consistentes entre si.
- `app/execucao/[sessaoId]/page.tsx`: busca `api.listarInstrumentos()`
  (reaproveitando a query key `["instrumentos"]` já usada por
  `InstrumentoSelector`, cache-hit vindo da tela de configuração), localiza o
  instrumento da sessão por `instrumentoId` e repassa sua faixa de frequência
  para `useAudioCapture`.
- Sem faixa disponível (instrumento ainda não resolvido, ou lista ainda
  carregando), o comportamento cai para o anterior (sem correção) — não
  quebra nada, só deixa de mitigar o erro de oitava até a query resolver.

**Por que corrigir no client, não no backend**: já era a recomendação do
plano de 20/08 (seção 3.2) — normalizar oitava no backend
(`ComparacaoService`) mascararia o problema em vez de corrigi-lo na origem; a
nota tocada real pode genuinamente estar errada, não só a oitava. A correção
faz mais sentido onde o algoritmo de pitch realmente roda (client).

**Ainda não coberto** (fora do escopo desta correção, ver "Evolução Futura"
do spec): o risco de falso positivo do tom de referência do metrônomo
vazando pro microfone (`echoCancellation: false`) continua existindo — a
correção de oitava não resolve leituras espúrias, só corrige o erro de
harmônico numa leitura já capturada.

---

## 2. Letra da música na tela de execução — implementado nesta sessão

**Pedido**: a execução da cifra, para qualquer música, deveria também exibir
a letra, como já acontece em `/musicas/[id]/configurar` (`LetraViewer`).

**Situação anterior**: `CifraTexto` (letra+acordes) só era buscado e
renderizado em `app/musicas/[id]/configurar/page.tsx`. A tela de execução
(`app/execucao/[sessaoId]/page.tsx`) não fazia essa query nem importava
`LetraViewer` — o usuário perdia a referência de letra assim que saía da
configuração e entrava na prática.

**Correção aplicada**: `app/execucao/[sessaoId]/page.tsx` ganhou uma
`cifraTextoQuery` idêntica em formato à da tela de configuração (mesma query
key `["cifra-texto", musicaId]` — cache compartilhado entre as duas telas,
sem refetch ao navegar; `retry: false` porque nem toda música tem
`CifraTexto` cadastrada, e a seção some silenciosamente quando não existe,
sem bloquear a prática). `LetraViewer` é renderizado logo abaixo de
`CifraViewer`/`TabStaff`, antes da seção de "Nota detectada" — mantém a letra
visível durante toda a execução, não só na configuração.

**Vale para qualquer música**: não há vínculo com a música #4 específica — a
condição é só ter `CifraTexto` cadastrada no backend (`cifra_texto` +
`cifra_texto_acordes`); qualquer música nessa situação passa a mostrar a
letra também na execução, automaticamente.

---

## 3. Acompanhamento sincronizado da letra na execução — implementado nesta sessão (pedido de acompanhamento ao item 2)

**Pedido**: além de aparecer, a letra/acordes deveria "percorrer" junto com a
música, destacando em negrito o trecho atual conforme o tempo passa — mesmo
espírito do destaque de nota atual em `CifraViewer`.

**Restrição real do dado disponível**: `CifraTexto.conteudo` é texto cru
(letra+acordes alinhados por espaço), sem nenhum timestamp por linha no
backend — ao contrário de `NotaEsperada`, que carrega `timestampMs`/`duracaoMs`
reais por nota. Não dá pra sincronizar palavra-a-palavra com precisão sem
mudar o modelo de dados do backend (fora de escopo desta sessão). A solução
aplicada é uma **estimativa proporcional**, deixada explícita no código e
neste plano para não passar como algo mais preciso do que é.

**Implementado** (`components/musica/LetraViewer.tsx`):
- Linhas adjacentes de acordes+letra são agrupadas em "trechos" (uma linha de
  acordes seguida da linha de letra correspondente vira um trecho só; linha
  isolada vira trecho próprio; linhas de seção/vazias ficam fora da linha do
  tempo, sempre exibidas sem destaque).
- Novos props opcionais `obterTempoMs`/`tocando`/`duracaoMs` — mesmo padrão de
  `CifraViewer`/`TabStaff` (lidos a cada `requestAnimationFrame`, nunca
  `setInterval`). Sem eles, o componente renderiza estático, exatamente como
  antes — `/musicas/[id]/configurar` não passa esses props, comportamento
  inalterado lá.
- O trecho atual é estimado por proporção: `trecho N` fica ativo quando
  `tempoAtual/duracaoMs ≈ N/totalDeTrechos`. Trecho atual em negrito + fundo
  destacado; trechos já passados esmaecidos (`opacity-40`); auto-scroll
  mantém o trecho atual visível (`scrollIntoView`, `max-h-80 overflow-y-auto`
  só ativado em modo sincronizado, pra não estourar a altura da tela de
  execução).
- `app/execucao/[sessaoId]/page.tsx` calcula `duracaoLetraMs` como o maior
  valor entre `Musica.duracaoSegundos` e o fim (`timestampMs + duracaoMs`) da
  última `NotaEsperada` da cifra — usa a cifra como fonte de verdade quando
  `duracaoSegundos` estiver desatualizado ou ausente, e repassa junto com o
  relógio da fonte de tempo ativa (`fonteAtiva.obterTempoMs`/`.tocando` — ver
  seção 4; era `metronomo.*` direto quando este item foi implementado, antes
  da faixa separada entrar como fonte alternativa) — o mesmo relógio que já
  move `CifraViewer`/`TabStaff`, nenhum relógio novo introduzido.

**Não é exato**: se os trechos de letra não estiverem distribuídos
uniformemente ao longo da música de verdade (ex.: intro longa instrumental
antes da primeira estrofe), o destaque vai correr mais rápido ou mais devagar
que a voz real nesse trecho. Corrigir isso de verdade exigiria timestamp por
linha/trecho no backend (`CifraTexto` ganhar uma tabela associativa
trecho↔tempo, análoga a `NotaEsperada`) — não implementado, ver "Próximos
passos".

---

## 4. Áudio real na execução (faixa separada) + bipe de nota — implementado nesta sessão

**Pedido**: a execução deveria tocar a faixa separada do instrumento (áudio
real, extraído pelo backend do mix completo) em vez de só o metrônomo
sintetizado, e continuar destacando trocas de nota com um som virtual da
nota por cima disso.

**Decisões tomadas com o usuário** (pergunta feita antes de implementar, por
ser uma bifurcação real de escopo/custo):
- Tocar **só a faixa separada do instrumento** — sem endpoint novo no
  backend para o mix completo (`Musica.caminhoAudioCompleto` continua sem
  rota `GET`, só upload). Ficou de fora por decisão explícita, não por
  limitação técnica — ver "Próximos passos" se um dia fizer sentido tocar a
  banda inteira também.
- O bipe de reforço por nota toca **sempre** que há áudio real tocando (não
  só como fallback) — camada extra de "qual nota é essa" por cima da
  gravação real, que ao contrário do metrônomo não vem com melodia de
  referência embutida.
- Confirmado com o usuário: o bipe usa exatamente as mesmas `NotaEsperada`
  da cifra já carregada — nenhum processamento de pitch/oitava aplicado a
  elas (isso é exclusivo de `lib/pitch.ts`, para a nota *tocada* pelo
  usuário, não a nota *esperada* que já vem pronta do backend).

**Implementado**:
- `app/execucao/[sessaoId]/page.tsx` passou a buscar `GET /api/musicas/{id}/faixas`
  (mesma query key/polling de 2s de `/musicas/[id]/audio` enquanto alguma
  faixa está PENDENTE/PROCESSANDO — cobre o caso de a separação terminar
  com o usuário já na tela). Quando a faixa do instrumento da sessão está
  `PRONTA`, `useFaixaPlayer` (já existia, usado antes só em `/musicas/[id]/audio`)
  passa a ser a fonte de tempo/áudio ativa (`fonteAtiva`) no lugar de
  `useMetronomo` — mesmo contrato (`tocando`/`iniciar`/`parar`/`obterTempoMs`)
  nos dois, então `CifraViewer`/`TabStaff`/`LetraViewer` não mudaram nada
  internamente, só passaram a receber `fonteAtiva.*` em vez de `metronomo.*`.
- Sem faixa `PRONTA` (não separada ainda, em processamento, ou erro), cai
  para o comportamento anterior (clique + melodia sintetizados) — nada
  quebra para músicas/instrumentos sem faixa separada.
- Novo hook `hooks/useNotaBlip.ts`: toca um tom curto (senoidal, ~180ms) na
  frequência da `NotaEsperada` atual sempre que ela muda, lido a cada
  `requestAnimationFrame` (mesmo padrão de `CifraViewer`) — ativo só quando
  `usarAudioReal` é true, para não duplicar com a melodia que o metrônomo já
  agenda com precisão (lookahead) no modo sintetizado.
- Extraído `lib/cifraTempo.ts#calcularIndiceAtual` (antes duplicada
  identicamente em `CifraViewer.tsx` e `TabStaff.tsx`) — reaproveitado por
  `useNotaBlip` também, uma única implementação da janela "qual nota está
  ativa em `tempoMs`".
- Seletor de velocidade (50/75/100/125%) some da UI quando `usarAudioReal` —
  ele só escala o clique/melodia sintetizados, sem efeito sobre a faixa real
  (sem `playbackRate` implementado ainda); manter visível e desabilitado
  sem explicação seria confuso.
- Nova linha de status "Áudio: Faixa separada · {instrumento} / Metrônomo
  (faixa separada indisponível)" na tela, com mensagens de erro/andamento da
  separação quando aplicável (`faixaPlayer.erro`, faixa `ERRO` com
  `mensagemErro`, faixa `PENDENTE`/`PROCESSANDO`).

**Verificado ao vivo**: `GET /api/musicas/5/faixas` (backend rodando) já
retorna a faixa do Violão (instrumentoId 1) da música #5 como `PRONTA` —
exatamente o cenário do exemplo `/execucao/69?musicaId=5&instrumentoId=1&formato=CIFRA`
citado na conversa, então essa sessão específica já exercita o novo caminho
de áudio real assim que carregada.

---

## 5. Verificação

- `npx tsc --noEmit` e `npx eslint` limpos após as três mudanças (o lint
  pegou um `react-hooks/set-state-in-effect` real no primeiro rascunho do
  acompanhamento de letra — `setTrechoAtual` sendo chamado incondicionalmente
  no corpo do efeito; corrigido guardando a chamada atrás de uma comparação
  com o valor já armazenado no ref).
- Não foi possível validar com microfone real nesta sessão (ambiente sem
  áudio) — a correção de oitava foi verificada por leitura de código e pela
  aritmética do sintoma relatado (4800 cents = 4 oitavas, dentro do range de
  correção de 6 oitavas implementado). **Recomenda-se validar em bancada**
  (microfone real, instrumento com faixa conhecida no backend) antes de
  considerar 1.3 definitivamente fechado — se a leitura bruta vier de um
  harmônico não-inteiro (raro, mas possível com ruído/múltiplos instrumentos
  tocando juntos), a correção por potências de 2 não resolve.

---

## 6. Próximos passos sugeridos (ordem de prioridade)

1. Validar em bancada com microfone real (e caixa de som/fone) para os três
   itens implementados nesta sessão: (a) que "C8 esperado C4" não se repete
   mais para o instrumento configurado corretamente; (b) que a letra aparece
   e acompanha na execução para a música #4/#5 (já têm `CifraTexto`) e não
   aparece (sem erro visível) para músicas sem letra cadastrada — avaliar se
   a estimativa proporcional soa "no ritmo certo" o suficiente, ou se vale
   investir em timestamp por trecho no backend; (c) que a faixa separada
   toca corretamente na execução (música #5/instrumento Violão, que já tem
   faixa `PRONTA`) e que o bipe de nota soa bem por cima dela, sem
   volume/fase estranhos.
2. Se fizer sentido tocar o mix completo também (banda inteira, não só o
   instrumento isolado) — decisão explicitamente adiada nesta sessão (ver
   seção 4) — criar `GET /api/musicas/{id}/audio-completo` no backend
   (mesmo padrão de `FaixaController#audio`, servindo `Musica.caminhoAudioCompleto`)
   e decidir como tocar os dois áudios juntos sem duplicar o instrumento
   isolado de forma estranha (ex.: mix em volume mais baixo, faixa isolada
   em destaque).
3. Suporte a velocidade de prática (50/75/100/125%) também com áudio real —
   hoje o seletor some nesse modo porque `useFaixaPlayer` não implementa
   `playbackRate`.
4. Itens já represados nos planos anteriores, ainda pendentes:
   - Tela de relatório (`/sessoes/[id]/relatorio`) — backend pronto, frontend
     ainda 404 ao clicar "Finalizar" (`spec/plano-ajustes-2026-08-20.md`,
     seção 3.1).
   - Mitigar falso positivo do tom de referência (metrônomo ou bipe de nota)
     vazando pro microfone sem fone de ouvido.
   - Reconexão automática de WebSocket.
