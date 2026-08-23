# MusicLab Instrument

Um instrumento "inteligente" no navegador: você escolhe uma música, escolhe o
seu instrumento, e toca junto com a faixa enquanto a cifra ou tablatura rola
na tela — como um Guitar Hero de verdade, com o seu instrumento de verdade.
O microfone escuta o que você está tocando, detecta a nota em tempo real e
te dá feedback de afinação e timing enquanto a música toca.

## A ideia

Praticar um instrumento sozinho é difícil de avaliar: você não sabe se
acertou a nota, se acertou o tempo, ou onde está errando de forma consistente.
Ferramentas de afinador cobrem só metade do problema (afinação), e cifras em
PDF/site não sabem se você está acompanhando a música ou não.

A proposta aqui é juntar as duas coisas: uma cifra/tablatura que rola em
sincronia com a faixa de áudio, e um "ouvido" no navegador que sabe dizer, nota
a nota, se você tocou a nota certa, com o pitch certo e no tempo certo — sem
precisar de nenhum hardware especial, só o microfone do computador.

**Privacidade por design:** a detecção de pitch roda inteiramente no
navegador (Web Audio API + [`pitchy`](https://www.npmjs.com/package/pitchy),
implementação do McLeod Pitch Method). O áudio captado pelo microfone nunca
sai do seu computador — só a nota já identificada (nome + frequência +
timestamp) é enviada ao backend, que compara com o que era esperado e devolve
o feedback.

## Como funciona (fluxo de uso)

1. **Lista de músicas** — escolhe uma música, com filtro por instrumento
2. **Configuração** — escolhe o instrumento e o formato (cifra ou tablatura);
   se a música tiver letra cadastrada, já mostra letra + acordes como
   referência de leitura
3. **Iniciar** — cria a sessão de prática e abre a tela de execução
4. **Execução** — o metrônomo (clique + melodia de referência sintetizados)
   toca, a cifra ou tablatura rola em sincronia, dá pra ajustar a velocidade
   da prática (50%–125%), o microfone é capturado localmente e cada nota
   detectada vira um evento enviado por WebSocket; o backend responde em
   tempo real com o quão certo/errado (em cents e milissegundos) você tocou
   aquela nota
5. **Relatório** — acurácia, desvio médio de afinação/timing e o detalhe nota
   a nota da sessão *(tela ainda não implementada, ver [status](#status-atual))*

## Stack

- **[Next.js 16](https://nextjs.org)** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS v4** para estilo
- **[TanStack Query](https://tanstack.com/query)** — cache/estado de servidor (músicas, instrumentos, cifra, letra)
- **Estado de sessão/áudio** — local (`useState`/`useRef` nos hooks e na tela de execução); sem Zustand nem outra lib de estado global por enquanto
- **Web Audio API** (`AudioWorkletNode`) + **[`pitchy`](https://www.npmjs.com/package/pitchy)** — detecção de pitch (McLeod Pitch Method) 100% no client; osciladores nativos (`OscillatorNode`) sintetizam o clique do metrônomo e a melodia de referência
- **WebSocket** nativo do browser — feedback em tempo real, sem biblioteca extra (o backend também é WS nativo, sem STOMP)

## Decisões de arquitetura que valem a pena explicar

- **Nenhum áudio bruto trafega pela rede.** Só eventos de nota
  (`nota`, `frequenciaHz`, `timestampMs`) chegam ao backend.
- **`AudioWorkletNode`, não `ScriptProcessorNode`.** O último é deprecated e
  roda na main thread — causaria jank na UI durante a detecção contínua.
- **Não há player de faixa de áudio gravada — o metrônomo é sintetizado.**
  O backend guarda `Faixa.caminhoAudio` no banco mas não expõe nenhum
  endpoint para servir esse arquivo, então `useMetronomo` assume esse papel:
  agenda um clique no BPM da música e, quando recebe as notas esperadas,
  também um tom de referência por nota (osciladores Web Audio) — dá pra
  praticar ouvindo a melodia mesmo sem gravação real. **Recomendado usar
  fone de ouvido**: sem isso, o próprio tom de referência pode vazar pro
  microfone e ser lido como nota tocada (a captura desliga
  `echoCancellation` para não distorcer a leitura de pitch real).
- **O tempo da prática é a fonte única de verdade** para a rolagem da
  cifra/tablatura (via `requestAnimationFrame` lendo `audioContext.currentTime`
  do metrônomo), nunca um `setInterval` separado — evita dessincronia
  acumulada entre o que se ouve e o que se vê. A velocidade de reprodução
  (50%–125%) escala esse tempo, mas só pode ser trocada com o metrônomo
  pausado, pra não dessincronizar cliques/notas já agendados.
- **Throttling por estabilização, não por tempo.** O detector de pitch roda
  várias vezes por segundo, mas só vira um evento WS quando a mesma nota se
  repete por N leituras consecutivas com clareza suficiente — evita flood de
  mensagens e ruído/harmônicos disparando notas falsas.
- **O `AudioWorkletProcessor` é pré-empacotado com [esbuild](https://esbuild.github.io/)**
  (`scripts/build-worklet.mjs`, rodado automaticamente antes de `dev`/`build`)
  em vez de carregado via `new URL(..., import.meta.url)` direto no código.
  O Turbopack (bundler padrão do Next.js aqui) ainda não resolve
  `import.meta.url` para AudioWorklets, então o worklet — que importa
  `pitchy` — é compilado à parte para um bundle estático servido de
  `public/worklets/`. O código-fonte continua normal, em TypeScript, em
  `workers/pitch-processor.worklet.ts`.
- **Letra + acordes em texto são um recurso à parte da cifra de prática.**
  `Cifra` (nota a nota, com timestamp) alimenta o exercício de pitch
  matching; `CifraTexto` (texto cru de acorde+letra, tipo Cifra Club/Ultimate
  Guitar, servido por `GET /api/musicas/{id}/cifra-texto`) é só leitura,
  renderizada em fonte monoespaçada preservando os espaços originais — é o
  que faz o acorde ficar alinhado em cima da palavra certa. Nem toda música
  tem `CifraTexto` cadastrada; quando não tem, a seção some silenciosamente
  (`404` tratado como ausência, não como erro).

## Status atual

Frontend em construção incremental sobre o spec (`spec/spec-frontend.md`).
Já implementado:

- Fundação: `lib/types.ts` (tipos espelhando os DTOs do backend), `lib/api.ts`
  (client REST tipado), TanStack Query configurado
- `/` — lista de músicas com filtro por instrumento
- `/musicas/[id]/configurar` — seleção de instrumento e formato, com
  pré-busca da cifra e painel opcional de letra+acordes (`LetraViewer`)
- `/execucao/[sessaoId]` — metrônomo sintetizado (`useMetronomo`) com controle
  de velocidade, `CifraViewer` (lista rolante) e `TabStaff` (pauta gráfica
  SVG para tablatura com posição no braço), captura de áudio
  (`useAudioCapture`) com `AudioWorkletProcessor` + `pitchy`, WebSocket da
  sessão (`useExecucaoSocket`) com feedback em tempo real

Ainda faltam: tela de relatório (`/sessoes/[id]/relatorio` — o backend já
expõe `GET /api/sessoes/{id}/relatorio`, só falta a página consumir),
`AfinadorIndicator`/`TimingIndicator` como componentes dedicados (hoje o
feedback é texto inline), e qualquer store de estado global (Zustand ou
outra) — por ora estado local é suficiente. Ver
`spec/plano-ajustes-2026-08-20.md` para o levantamento completo do que está
verificado funcionando vs. pendente.

## Rodando localmente

Este repositório é só o frontend — o backend (`spec/backend-spec.md` ou
equivalente) precisa estar rodando em `http://localhost:8080` à parte.

```bash
npm install
cp .env.example .env.local   # ajuste as URLs se o backend não estiver em localhost:8080
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000).

> O comando `dev`/`build` já dispara automaticamente o empacotamento do
> `AudioWorkletProcessor` (script `predev`/`prebuild`) — não precisa rodar
> nada manualmente à parte.

## Estrutura

```
app/                    # rotas (App Router): /, /musicas/[id]/configurar, /execucao/[sessaoId]
components/              # componentes de UI, organizados por tela (musica/, configuracao/, execucao/)
hooks/                   # useAudioCapture, useExecucaoSocket, useMetronomo
lib/                     # types.ts, api.ts, pitch.ts, cifraTexto.ts
workers/                 # AudioWorkletProcessor (fonte TS)
scripts/                 # build-worklet.mjs (empacota o worklet)
spec/                    # especificação completa do frontend
```

Veja `spec/spec-frontend.md` para a especificação completa (tipos, contratos
de API/WebSocket, decisões de arquitetura e fluxo de telas detalhado).
