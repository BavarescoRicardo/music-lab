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
2. **Configuração** — escolhe o instrumento e o formato (cifra ou tablatura)
3. **Iniciar** — cria a sessão de prática e abre a tela de execução
4. **Execução** — a faixa toca, a cifra rola em sincronia, o microfone é
   capturado localmente e cada nota detectada vira um evento enviado por
   WebSocket; o backend responde em tempo real com o quão certo/errado (em
   cents e milissegundos) você tocou aquela nota
5. **Relatório** — acurácia, desvio médio de afinação/timing e o detalhe nota
   a nota da sessão

## Stack

- **[Next.js 16](https://nextjs.org)** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS v4** para estilo
- **[TanStack Query](https://tanstack.com/query)** — cache/estado de servidor (músicas, instrumentos, cifra, relatório)
- **Zustand** — estado de sessão/áudio em andamento (planejado, ver [status](#status-atual))
- **Web Audio API** (`AudioWorkletNode`) + **[`pitchy`](https://www.npmjs.com/package/pitchy)** — detecção de pitch (McLeod Pitch Method) 100% no client
- **WebSocket** nativo do browser — feedback em tempo real, sem biblioteca extra (o backend também é WS nativo, sem STOMP)

## Decisões de arquitetura que valem a pena explicar

- **Nenhum áudio bruto trafega pela rede.** Só eventos de nota
  (`nota`, `frequenciaHz`, `timestampMs`) chegam ao backend.
- **`AudioWorkletNode`, não `ScriptProcessorNode`.** O último é deprecated e
  roda na main thread — causaria jank na UI durante a detecção contínua.
- **O tempo da faixa de áudio é a fonte única de verdade** para a rolagem da
  cifra (via `requestAnimationFrame` lendo o `currentTime` do player), nunca
  um `setInterval` separado — evita dessincronia acumulada entre o que se
  ouve e o que se vê.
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

## Status atual

Frontend em construção incremental sobre o spec (`spec/spec-frontend.md`).
Já implementado:

- Fundação: `lib/types.ts` (tipos espelhando os DTOs do backend), `lib/api.ts`
  (client REST tipado), TanStack Query configurado
- `/` — lista de músicas com filtro por instrumento
- `/musicas/[id]/configurar` — seleção de instrumento e formato, com
  pré-busca da cifra
- Captura de áudio (`useAudioCapture`) + `AudioWorkletProcessor` com `pitchy`
- `useExecucaoSocket` (WebSocket da sessão) conectado à captura de áudio em
  `/execucao/[sessaoId]`

Ainda faltam: `CifraViewer`/`TablaturaViewer`, player da faixa de áudio
sincronizado, `AfinadorIndicator`/`TimingIndicator`, tela de relatório
(`/sessoes/[id]/relatorio`) e a store Zustand da sessão.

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
app/                    # rotas (App Router)
components/              # componentes de UI, organizados por tela
hooks/                   # useAudioCapture, useExecucaoSocket, ...
lib/                     # types.ts, api.ts, pitch.ts
workers/                 # AudioWorkletProcessor (fonte TS)
scripts/                 # build-worklet.mjs (empacota o worklet)
spec/                    # especificação completa do frontend
```

Veja `spec/spec-frontend.md` para a especificação completa (tipos, contratos
de API/WebSocket, decisões de arquitetura e fluxo de telas detalhado).
