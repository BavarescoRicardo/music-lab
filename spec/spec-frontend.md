# MusicLab Instrument - Especificação do Frontend

## Visão Geral

Frontend em React/Next.js do MusicLab Instrument. Responsável por: capturar áudio do microfone e detectar pitch localmente (client-side), tocar a faixa de áudio do instrumento selecionado, exibir a cifra/tablatura rolando sincronizada ao tempo da música, e mostrar feedback em tempo real recebido do backend via WebSocket.

Este documento assume o backend descrito em `spec/backend-spec.md` (ou equivalente) como contrato fixo — os tipos e mensagens aqui espelham exatamente os DTOs já definidos lá.

---

## Arquitetura

### Stack Tecnológica

- **Framework**: Next.js 15 (App Router), React 19, TypeScript
- **Estilização**: Tailwind CSS
- **Estado de servidor**: TanStack Query (cache de `/api/musicas`, `/api/instrumentos`, relatório)
- **Estado de sessão/áudio**: Zustand (estado da execução em andamento, captura ativa, último feedback)
- **Áudio**: Web Audio API + `AudioWorkletNode` (processamento fora da main thread) + [`pitchy`](https://www.npmjs.com/package/pitchy) (implementação do algoritmo McLeod Pitch Method, similar ao YIN, em JS/TS)
- **Comunicação tempo real**: WebSocket nativo do browser (sem biblioteca extra — o backend também é WS nativo, sem STOMP)

### Decisões Arquiteturais

**Detecção de pitch 100% no client**
Nenhum áudio bruto trafega pela rede. O microfone é processado localmente; apenas eventos (`nota`, `frequenciaHz`, `timestampMs`) são enviados ao backend. Consequência direta: o frontend é responsável por toda a lógica de captura, FFT/pitch detection e throttling de envio — o backend só compara e persiste.

**`AudioWorkletNode`, não `ScriptProcessorNode`**
`ScriptProcessorNode` é deprecated e roda na main thread, causando jank na UI durante detecção contínua. Usar `AudioWorkletNode` processa os samples em uma thread de áudio dedicada.

**Tempo da música = fonte única de verdade**
A rolagem da cifra/tablatura é sincronizada ao `currentTime` do elemento de áudio que toca a faixa (stem), não a um timer (`setInterval`) independente. Isso evita dessincronia acumulada entre o que o usuário ouve e o que vê na tela — problema comum em players que usam timers separados.

**Throttling de envio de eventos WS**
O detector de pitch roda a cada frame de áudio (várias vezes por segundo), mas nem toda leitura deve virar uma mensagem WS. Envia-se um evento apenas quando a nota detectada estabiliza (mesma nota por N frames consecutivos) ou muda em relação à última enviada — evita flood de mensagens e leituras espúrias de transição entre notas.

---

## Estrutura de Pastas (Next.js App Router)

```
src/
├── app/
│   ├── page.tsx                          # lista de músicas
│   ├── musicas/[id]/configurar/page.tsx  # seleção de instrumento + formato
│   ├── execucao/[sessaoId]/page.tsx      # tela de execução
│   └── sessoes/[id]/relatorio/page.tsx   # relatório pós-execução
├── components/
│   ├── musica/
│   │   ├── MusicaList.tsx
│   │   └── MusicaCard.tsx
│   ├── configuracao/
│   │   ├── InstrumentoSelector.tsx
│   │   └── FormatoSelector.tsx
│   ├── execucao/
│   │   ├── CifraViewer.tsx
│   │   ├── TablaturaViewer.tsx
│   │   ├── AfinadorIndicator.tsx          # medidor visual de desvio (cents)
│   │   └── TimingIndicator.tsx
│   └── relatorio/
│       └── RelatorioView.tsx
├── hooks/
│   ├── useAudioCapture.ts                 # getUserMedia + AudioWorklet + pitchy
│   ├── useExecucaoSocket.ts               # WebSocket da sessão
│   └── useFaixaPlayer.ts                  # controle do <audio> da stem
├── lib/
│   ├── api.ts                             # client REST tipado
│   ├── pitch.ts                           # freq -> nome de nota, cálculo auxiliar
│   └── types.ts                           # tipos espelhando os DTOs do backend
├── store/
│   └── execucaoStore.ts                   # Zustand: estado da sessão ativa
└── workers/
    └── pitch-processor.worklet.ts         # AudioWorkletProcessor
```

---

## Rotas / Páginas

| Rota | Descrição |
|------|-----------|
| `/` | Lista de músicas (`MusicaList`), com filtro por instrumento |
| `/musicas/[id]/configurar` | Seleciona instrumento e formato (cifra/tablatura) antes de iniciar |
| `/execucao/[sessaoId]` | Tela principal: toca a faixa, rola a cifra, captura áudio, mostra feedback em tempo real |
| `/sessoes/[id]/relatorio` | Relatório de desempenho pós-execução |

---

## Tipos (espelhando os DTOs do backend)

Manter em `lib/types.ts` — os nomes de campo devem bater exatamente com o JSON do backend (evita mapeamento manual).

```typescript
// Domínio (REST)
export interface Instrumento {
  id: number;
  nome: string;
  frequenciaMinHz: number;
  frequenciaMaxHz: number;
}

export interface Musica {
  id: number;
  titulo: string;
  artista: string;
  bpm: number;
  duracaoSegundos: number;
  tonalidade: string;
}

export type FormatoCifra = "CIFRA" | "TABLATURA";

export interface NotaEsperada {
  nota: string;
  frequenciaHz: number;
  timestampMs: number;
  duracaoMs: number;
  ordem: number;
}

export interface Cifra {
  id: number;
  formato: FormatoCifra;
  instrumento: string;
  notas: NotaEsperada[];
}

export interface SessaoExecucao {
  id: number;
  musicaId: number;
  musicaTitulo: string;
  instrumento: string;
  iniciadaEm: string;
  finalizadaEm: string | null;
}

export interface RelatorioDetalhe {
  notaEsperada: string;
  notaTocada: string;
  desvioCents: number;
  desvioTimingMs: number;
  correta: boolean;
}

export interface Relatorio {
  sessaoId: number;
  musica: string;
  instrumento: string;
  totalNotas: number;
  notasCorretas: number;
  acuraciaPorcentagem: number;
  desvioMedioCents: number;
  desvioMedioTimingMs: number;
  detalhes: RelatorioDetalhe[];
}

// WebSocket — nomes idênticos ao contrato do backend
export interface NotaTocadaWsMessage {
  nota: string;
  frequenciaHz: number;
  timestampMs: number;
}

export interface FeedbackWsMessage {
  notaEsperada: string;
  notaTocada: string;
  desvioCents: number;
  desvioTimingMs: number;
  correta: boolean;
  mensagem: string;
}
```

---

## Integração com API REST

`lib/api.ts` centraliza as chamadas. Base URL vinda de `NEXT_PUBLIC_API_URL`.

| Método | Endpoint | Uso no frontend |
|--------|----------|------------------|
| GET | `/api/musicas?instrumentoId=` | `MusicaList` (TanStack Query, cache 5min) |
| GET | `/api/musicas/{id}` | pré-carregar detalhe na tela de configuração |
| GET | `/api/musicas/{id}/cifra?instrumentoId=&formato=` | `CifraViewer`/`TablaturaViewer`, carregado antes de iniciar a sessão |
| GET | `/api/instrumentos` | `InstrumentoSelector` |
| POST | `/api/sessoes` | ao clicar "Iniciar" — retorna `sessaoId` usado para abrir o WS |
| GET | `/api/sessoes/{id}/relatorio` | tela de relatório |

Estados de loading/erro tratados via `useQuery`/`useMutation` do TanStack Query — evitar `useEffect` manual para fetch.

> **`usuarioId` em `POST /api/sessoes`**: o backend exige `usuarioId` no body (`IniciarSessaoRequest`, `@NotNull`) e não há tela de login/seleção de usuário no MVP. Enquanto isso, `getUsuarioIdAtual()` em `lib/api.ts` lê `NEXT_PUBLIC_USUARIO_ID` — o id precisa existir previamente na tabela `usuarios` do backend (não há endpoint para criar usuário via API). Ver "Evolução Futura".

---

## Integração WebSocket

`hooks/useExecucaoSocket.ts`:

- Abre `ws://.../ws/execucao/{sessaoId}` assim que a sessão é criada (`POST /api/sessoes` resolve → conecta)
- Expõe `enviarNotaTocada(evento: NotaTocadaWsMessage)` e um estado `ultimoFeedback: FeedbackWsMessage | null`
- Cleanup: fecha a conexão no `useEffect` de desmontagem do componente da tela de execução — o backend limpa a sessão em memória quando a conexão cai, então isso precisa ser confiável (não depender só do timeout do browser)
- Reconexão: não é necessária no MVP — se cair, encerra a sessão de prática com uma mensagem de erro na UI (retomar sessão fica para evolução futura)

---

## Captura e Processamento de Áudio no Client

Fluxo em `useAudioCapture.ts`:

1. `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })` — cancelamento de eco/ruído do browser distorce a leitura de pitch, então deve ser desabilitado
2. `AudioContext` + `MediaStreamAudioSourceNode` conectado a um `AudioWorkletNode` (`workers/pitch-processor.worklet.ts`)
3. O worklet acumula samples em buffer e roda `pitchy` (McLeod Pitch Method) a cada janela (~2048 samples), retornando frequência + clareza (confidence)
4. `lib/pitch.ts` converte Hz → nome de nota + oitava (ex: `293.66` → `D4`)
5. Lógica de estabilização: só considera a nota "tocada" se a mesma nota se repetir por N leituras consecutivas com clareza acima de um limiar — evita ruído/harmônicos disparando notas falsas
6. Ao estabilizar uma nova nota, chama `enviarNotaTocada` do hook do WebSocket

---

## Sincronização Faixa de Áudio × Cifra

`useFaixaPlayer.ts` controla um `<audio>` (ou `AudioBufferSourceNode`) tocando a stem do instrumento. O `CifraViewer`/`TablaturaViewer` lê o `currentTime` desse player a cada `requestAnimationFrame` e calcula a posição de rolagem com base nos `timestampMs` das `NotaEsperada` — não usa timer próprio, para não dessincronizar do áudio.

---

## Fluxo de Telas (MVP)

1. **`/`** — usuário vê lista de músicas, pode filtrar por instrumento
2. **`/musicas/[id]/configurar`** — seleciona instrumento e formato (cifra ou tablatura); frontend já pré-busca a cifra correspondente
3. Clique em "Iniciar":
   - `POST /api/sessoes` → recebe `sessaoId`
   - Redireciona para `/execucao/[sessaoId]`
4. **`/execucao/[sessaoId]`**:
   - Conecta WebSocket
   - Solicita permissão de microfone (se negada, mostra estado de erro claro, não trava a tela)
   - Toca a faixa de áudio
   - Cifra/tablatura rola em sincronia
   - A cada nota tocada, `AfinadorIndicator` e `TimingIndicator` atualizam com base no `FeedbackWsMessage` recebido
5. Ao fim da faixa (ou botão "Finalizar"): fecha o WebSocket, redireciona para `/sessoes/[id]/relatorio`
6. **`/sessoes/[id]/relatorio`** — `GET /api/sessoes/{id}/relatorio`, exibe acurácia, desvio médio e tabela de detalhes por nota

---

## Configuração

**`.env.local`**
```
NEXT_PUBLIC_API_URL=http://localhost:8080
NEXT_PUBLIC_WS_URL=ws://localhost:8080
```

Backend já expõe CORS liberado para `http://localhost:3000` (dev server do Next.js), conforme spec do backend.

---

## Considerações de Performance

- Processamento de pitch roda em `AudioWorklet` (thread de áudio), nunca na main thread
- Rolagem da cifra usa `requestAnimationFrame`, nunca `setInterval`
- Envio de eventos WS é throttled pela lógica de estabilização de nota (ver seção de captura), não por taxa fixa de tempo
- `TanStack Query` evita refetch desnecessário de músicas/instrumentos entre navegações

---

## Evolução Futura

- Afinador visual estilo "agulha" (ponteiro analógico) para o desvio em cents
- Modo escuro
- PWA / instalável em mobile, para uso com o instrumento físico ao lado
- Reconexão automática de WebSocket com retomada de sessão
- Suporte a múltiplos formatos de tablatura por tipo de instrumento (violão de 6 cordas vs baixo de 4 cordas)
- Autenticação/login real, substituindo o `NEXT_PUBLIC_USUARIO_ID` fixo por um usuário autenticado
