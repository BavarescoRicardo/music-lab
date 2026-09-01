# MusicLab Instrument - Especificação do Frontend

## Visão Geral

Frontend em React/Next.js do MusicLab Instrument. Responsável por: capturar áudio do microfone e detectar pitch localmente (client-side), sintetizar o metrônomo/melodia de referência que dá o tempo da prática, exibir a cifra/tablatura rolando sincronizada a esse tempo, e mostrar feedback em tempo real recebido do backend via WebSocket.

Este documento assume o backend descrito em `spec/backend-spec.md` (ou equivalente) como contrato fixo — os tipos e mensagens aqui espelham exatamente os DTOs já definidos lá, exceto onde marcado **PROPOSTO** (extensão sugerida pelo frontend, ainda sem endpoint no backend).

> Este spec é vivo — atualizar junto com o código sempre que uma decisão de arquitetura mudar (como aconteceu com a faixa de áudio, ver "Sincronização" abaixo). Documentação desalinhada do código é pior do que nenhuma.

---

## Arquitetura

### Stack Tecnológica

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Estilização**: Tailwind CSS v4
- **Estado de servidor**: TanStack Query (cache de `/api/musicas`, `/api/instrumentos`, cifra, letra)
- **Estado de sessão/áudio**: local (`useState`/`useRef` nos hooks e componentes de tela) — **não há Zustand no projeto** (não é uma dependência instalada); cada tela de execução monta seu próprio estado a partir dos hooks abaixo. Uma store global fica para evolução futura se a complexidade justificar.
- **Áudio**: Web Audio API + `AudioWorkletNode` (processamento fora da main thread) + [`pitchy`](https://www.npmjs.com/package/pitchy) (implementação do algoritmo McLeod Pitch Method, similar ao YIN, em JS/TS) para captura; osciladores nativos (`OscillatorNode`) para o clique do metrônomo e o tom de referência de cada nota
- **Comunicação tempo real**: WebSocket nativo do browser (sem biblioteca extra — o backend também é WS nativo, sem STOMP)

### Decisões Arquiteturais

**Detecção de pitch 100% no client**
Nenhum áudio bruto trafega pela rede. O microfone é processado localmente; apenas eventos (`nota`, `frequenciaHz`, `timestampMs`) são enviados ao backend. Consequência direta: o frontend é responsável por toda a lógica de captura, FFT/pitch detection e throttling de envio — o backend só compara e persiste.

**`AudioWorkletNode`, não `ScriptProcessorNode`**
`ScriptProcessorNode` é deprecated e roda na main thread, causando jank na UI durante detecção contínua. Usar `AudioWorkletNode` processa os samples em uma thread de áudio dedicada.

**Faixa separada real como fonte de tempo na tela de execução, com fallback para o metrônomo sintetizado**
O spec original previa um `<audio>`/`AudioBufferSourceNode` tocando a stem gravada do instrumento (`useFaixaPlayer.ts`). Isso não existia porque o backend guardava `Faixa.caminhoAudio` no banco sem expor nenhum controller pra servir esse arquivo — **isso mudou** (ver `instrument/spec/plano-processamento-sinais-2026-08-21.md`): o backend agora processa o áudio completo (STFT + filtro/máscara harmônica) e serve o resultado via `GET /api/musicas/{id}/faixas/{faixaId}/audio`. `useFaixaPlayer.ts` existia e era usado só na tela `/musicas/audio?id=` — **isso também mudou** (ver `spec/plano-ajustes-2026-08-24.md`, seção 4): a tela de execução (`/execucao`) agora busca `GET /api/musicas/{id}/faixas` e, quando a faixa do instrumento da sessão está `PRONTA`, usa `useFaixaPlayer` como fonte de tempo/áudio ativa (`fonteAtiva` em `ExecucaoPage`) — a prática toca a gravação real do instrumento, não mais só um clique sintetizado. Sem faixa `PRONTA` (não separada ainda, em processamento, ou com erro), cai para `useMetronomo.ts`/clique sintetizado, exatamente como antes. `useMetronomo.ts` assume o papel da faixa nesse modo de fallback: sintetiza um clique de tempo (BPM da música) e, quando recebe as `NotaEsperada`, também toca um tom de referência (`OscillatorNode` senoidal) na frequência/timestamp/duração de cada nota — dá pra praticar ouvindo a melodia mesmo sem gravação real. Com áudio real, esse papel de "melodia de referência" passa para `hooks/useNotaBlip.ts`: um bipe curto tocado a cada troca de `NotaEsperada`, por cima do áudio real (o metrônomo não é usado nesse modo — sem isso, teria duas melodias de referência tocando ao mesmo tempo, dessincronizadas entre si). O relógio único de sincronismo é sempre um getter estável (`fonteAtiva.obterTempoMs`) lido a cada `requestAnimationFrame`, nunca `setInterval` — **derivado de `audioContext.currentTime`** no modo metrônomo, ou de `audio.currentTime` do elemento `<audio>` no modo faixa real (ver "Sincronização Faixa de Áudio Real × Cifra" abaixo) — mesmo princípio do spec original, fonte física diferente conforme o modo. **Limitação atual**: o controle de velocidade de prática (50/75/100/125%) só existe no modo metrônomo — `useFaixaPlayer` não implementa `playbackRate`, então o seletor some da UI quando a faixa real está ativa (ver "Evolução Futura").

> ⚠️ Risco de falso positivo conhecido: o tom de referência sai pelo alto-falante e, como `useAudioCapture` desliga `echoCancellation` (necessário para não distorcer a leitura de pitch real), esse tom pode vazar pro microfone e ser detectado como "nota tocada" sem fone de ouvido. Mitigar isso (ex.: silenciar a captura durante a janela de cada nota de referência) fica para evolução futura — por ora, uso de fone é responsabilidade do usuário.

**Controle de velocidade de prática**
A tela de execução expõe 4 velocidades (50%/75%/100%/125%) que escalam clique e notas de referência em tempo real — como é síntese (não `playbackRate` de áudio gravado), não há efeito "esquilo" no pitch. `obterTempoMs()` sempre retorna **tempo de música** (a mesma unidade de `NotaEsperada.timestampMs`), nunca tempo de parede — a comparação de timing no backend depende disso. O seletor de velocidade fica desabilitado enquanto o metrônomo está tocando: trocar velocidade no meio de um segmento já agendado dessincronizaria clique/notas/relógio (ver comentário no topo de `useMetronomo.ts`); a mudança só é aplicada no próximo `iniciar()`, que reagenda a partir da posição pausada.

**Tempo da prática = fonte única de verdade**
A rolagem da cifra/tablatura é sincronizada ao `obterTempoMs()` do metrônomo, lido a cada `requestAnimationFrame` — nunca um `setInterval` independente. Isso evita dessincronia acumulada entre o que o usuário ouve e o que vê na tela — problema comum em players que usam timers separados.

**Throttling de envio de eventos WS**
O detector de pitch roda a cada frame de áudio (várias vezes por segundo), mas nem toda leitura deve virar uma mensagem WS. Envia-se um evento apenas quando a nota detectada estabiliza (mesma nota por N frames consecutivos, com clareza acima de um limiar) — evita flood de mensagens e leituras espúrias de transição entre notas.

**`AudioWorkletProcessor` pré-empacotado com esbuild**
O Turbopack (bundler padrão do Next.js aqui) ainda não resolve `import.meta.url` para AudioWorklets, então `workers/pitch-processor.worklet.ts` — que importa `pitchy` — não pode ser carregado via `new URL(..., import.meta.url)` direto no código. Em vez disso, `scripts/build-worklet.mjs` compila esse arquivo à parte para um bundle estático servido de `public/worklets/pitch-processor.worklet.js`, rodado automaticamente antes de `dev`/`build` (`predev`/`prebuild` no `package.json`). O código-fonte continua normal, em TypeScript.

---

## Estrutura de Pastas (Next.js App Router)

Estrutura real do repositório (raiz do projeto, sem `src/`):

```
music-lab/
├── app/
│   ├── page.tsx                            # lista de músicas
│   ├── musicas/configurar/page.tsx         # seleção de instrumento + formato, letra/acordes de referência (?id=)
│   ├── musicas/audio/page.tsx              # upload do mix + faixa separada real (?id=)
│   ├── execucao/page.tsx                   # tela de execução (metrônomo, captura, feedback) (?sessaoId=&musicaId=&instrumentoId=&formato=)
│   ├── get-query-client.ts                 # helper de TanStack Query (server/client)
│   └── providers.tsx                       # QueryClientProvider
├── components/
│   ├── musica/
│   │   ├── MusicaList.tsx
│   │   ├── MusicaCard.tsx
│   │   └── LetraViewer.tsx                 # letra+acordes em texto (ver seção "Letra")
│   ├── configuracao/
│   │   ├── InstrumentoSelector.tsx
│   │   └── FormatoSelector.tsx
│   └── execucao/
│       ├── CifraViewer.tsx                 # lista rolante de NotaEsperada (nome da nota ou posição no braço)
│       └── TabStaff.tsx                    # pauta gráfica SVG (corda × tempo), só quando corda/casa vêm preenchidos
├── hooks/
│   ├── useAudioCapture.ts                  # getUserMedia + AudioWorklet + pitchy
│   ├── useExecucaoSocket.ts                # WebSocket da sessão
│   ├── useMetronomo.ts                     # clique + melodia de referência sintetizados; fonte de tempo de fallback
│   ├── useFaixaPlayer.ts                   # <audio> da faixa separada real; fonte de tempo primária na execução quando PRONTA
│   └── useNotaBlip.ts                      # bipe curto a cada troca de NotaEsperada, por cima do áudio real (só quando useFaixaPlayer está ativo)
├── lib/
│   ├── api.ts                              # client REST tipado
│   ├── pitch.ts                            # freq -> nome de nota (com correção de oitava opcional), cálculo auxiliar
│   ├── cifraTempo.ts                       # calcularIndiceAtual — janela de tempo compartilhada por CifraViewer/TabStaff/useNotaBlip
│   ├── cifraTexto.ts                       # classificação de linha (seção/acordes/letra) para LetraViewer
│   └── types.ts                            # tipos espelhando os DTOs do backend
├── workers/
│   └── pitch-processor.worklet.ts          # AudioWorkletProcessor (fonte TS)
├── public/worklets/                        # bundle do worklet gerado por scripts/build-worklet.mjs (não editar à mão)
└── scripts/
    └── build-worklet.mjs                   # empacota workers/pitch-processor.worklet.ts com esbuild
```

**Ainda não existem** (previstos no fluxo mas não implementados): `app/sessoes/relatorio/page.tsx`, `components/relatorio/RelatorioView.tsx`, `AfinadorIndicator`/`TimingIndicator` como componentes dedicados (hoje o feedback é renderizado inline em `ExecucaoPage`), qualquer store Zustand.

---

## Rotas / Páginas

> IDs (`id`, `sessaoId`) vão em query string, nunca em segmento de rota
> (`/musicas/[id]/...`) — necessário para o build `output: 'export'` do
> GitHub Pages (ver README, seção "GitHub Pages"): rota dinâmica exige
> `generateStaticParams` enumerando todos os valores possíveis em build, o
> que não dá pra fazer com IDs que só existem no banco do backend. Em query
> string, a rota fica estática (`/musicas/configurar`, `/execucao`) e o ID é
> lido em runtime no client via `useSearchParams` — mesmo padrão já usado
> para `instrumentoId`/`formato` desde antes dessa mudança.

| Rota | Descrição | Status |
|------|-----------|--------|
| `/` | Lista de músicas (`MusicaList`), com filtro por instrumento | ✅ implementado |
| `/musicas/configurar?id=` | Seleciona instrumento e formato (cifra/tablatura); mostra letra+acordes de referência (`LetraViewer`) se disponível | ✅ implementado |
| `/musicas/audio?id=` | Upload do áudio completo (mix) e reprodução da faixa separada real de um instrumento | ✅ implementado |
| `/execucao?sessaoId=&musicaId=&instrumentoId=&formato=` | Tela principal: toca a faixa separada real do instrumento (se `PRONTA`) ou o metrônomo/melodia de referência sintetizados como fallback, cifra/tablatura rola, letra+acordes de referência (se cadastrada) acompanha o tempo, captura áudio, mostra feedback em tempo real, controle de velocidade (só no modo metrônomo) | ✅ implementado |
| `/sessoes/relatorio?sessaoId=` | Relatório de desempenho pós-execução | 🚧 não implementado — `finalizar()` em `ExecucaoPage` já navega para essa rota, mas a página ainda não existe |

---

## Tipos (espelhando os DTOs do backend)

Mantido em `lib/types.ts` — os nomes de campo devem bater exatamente com o JSON do backend (evita mapeamento manual). Cópia fiel do arquivo atual:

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
  /** Posição no braço (1 = corda mais aguda). Só vem preenchido quando a cifra foi buscada com formato=TABLATURA e o instrumento tem afinação conhecida no backend (ver TablaturaService). */
  corda?: number;
  /** Casa/traste correspondente a `corda`. Só vem preenchido junto com `corda`. */
  casa?: number;
}

export interface Cifra {
  id: number;
  formato: FormatoCifra;
  instrumento: string;
  notas: NotaEsperada[];
}

/**
 * Letra + acordes em formato de texto (o "cifra" clássico de sites como
 * Cifra Club/Ultimate Guitar — acordes alinhados por espaço em cima da
 * linha de letra correspondente). Distinto de `Cifra` acima: `Cifra`
 * carrega a sequência de `NotaEsperada` usada no exercício de afinação
 * (pitch matching nota-a-nota); `CifraTexto` é só para leitura/acompanhamento
 * visual, não participa da comparação de pitch nem do WS de execução.
 *
 * Espelha `CifraTextoDTO` do backend (`GET /api/musicas/{id}/cifra-texto`,
 * entidade `CifraTexto` — ver seção "Letra e Acordes (texto)" abaixo).
 */
export interface CifraTexto {
  id: number;
  /** Acordes usados na música, na ordem listada pela fonte original (ex: ["Am", "D", "F", "E", "G"]). Puramente informativo/UI. */
  acordes: string[];
  conteudo: string;
}

export interface SessaoExecucao {
  id: number;
  musicaId: number;
  musicaTitulo: string;
  instrumento: string;
  /** Formato escolhido ao iniciar a sessão — ecoa o que foi enviado em POST /api/sessoes (ver CriarSessaoPayload#formato). */
  formato: FormatoCifra;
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
  /** Posição no braço da nota esperada (1 = corda mais aguda). Só vem preenchido quando a sessão foi iniciada em formato=TABLATURA e o instrumento tem afinação conhecida no backend. */
  corda?: number;
  /** Casa/traste correspondente a `corda`. Só vem preenchido junto com `corda`. */
  casa?: number;
}
```

---

## Integração com API REST

`lib/api.ts` centraliza as chamadas. Base URL vinda de `NEXT_PUBLIC_API_URL`.

| Método | Endpoint | Uso no frontend | Status |
|--------|----------|------------------|--------|
| GET | `/api/musicas?instrumentoId=` | `MusicaList` (TanStack Query) | ✅ |
| GET | `/api/musicas/{id}` | pré-carregar detalhe na tela de configuração e na tela de execução (mesma query key nas duas) | ✅ |
| GET | `/api/musicas/{id}/cifra?instrumentoId=&formato=` | `CifraViewer`/`TabStaff`, carregado antes de iniciar a sessão e de novo na execução (mesma query key) | ✅ |
| GET | `/api/instrumentos` | `InstrumentoSelector` | ✅ |
| POST | `/api/sessoes` | ao clicar "Iniciar" — retorna `sessaoId` usado para abrir o WS; `sessaoId`/`musicaId`/`instrumentoId`/`formato` são todos repassados via query string para `/execucao` porque `SessaoExecucao` não carrega `instrumentoId` (e a rota em si não tem segmento dinâmico, ver seção "Rotas / Páginas") | ✅ |
| GET | `/api/sessoes/{id}/relatorio` | tela de relatório | 🚧 chamada existe em `lib/api.ts`, tela ainda não implementada |
| GET | `/api/musicas/{id}/cifra-texto` | `LetraViewer` na tela de configuração | ✅ — `api.buscarCifraTexto`; nem toda música tem `CifraTexto` cadastrada, então a query roda com `retry: false` e falha silenciosamente (sem exibir erro) quando não existe, ver seção "Letra e Acordes" |
| POST | `/api/musicas` | `api.criarMusica` — cria música + cifra(s) de um instrumento já com as notas esperadas prontas (opcionalmente `cifraTexto` junto). Ver `instrument/spec/plano-endpoint-criacao-musica-2026-08-23.md` | ✅ endpoint e client REST implementados; 🚧 sem tela própria ainda — hoje só chamável via script (`instrument/scripts/gerar-payload-criar-musica.mjs`) ou HTTP direto, não há formulário "adicionar música" no MVP |

Estados de loading/erro tratados via `useQuery`/`useMutation` do TanStack Query — evitar `useEffect` manual para fetch.

> **`usuarioId` em `POST /api/sessoes`**: o backend exige `usuarioId` no body (`IniciarSessaoRequest`, `@NotNull`) e não há tela de login/seleção de usuário no MVP. Enquanto isso, `getUsuarioIdAtual()` em `lib/api.ts` lê `NEXT_PUBLIC_USUARIO_ID` — o id precisa existir previamente na tabela `usuarios` do backend (não há endpoint para criar usuário via API). Ver "Evolução Futura".

---

## Letra e Acordes (texto)

Além da `Cifra` (sequência de `NotaEsperada` para o exercício de pitch matching), a tela de configuração mostra opcionalmente a letra da música com os acordes posicionados por cima — o formato clássico de sites de cifra (Cifra Club, Ultimate Guitar), útil como referência de leitura antes/durante a prática. Isso é um recurso **separado** de `Cifra`: não participa da comparação de pitch nem do WS de execução, é só leitura.

- **Tipo**: `CifraTexto` (`lib/types.ts`) — `conteudo` é o bloco de texto cru (acordes + letra, alinhados por espaço), exatamente como copiado de um site de cifra; `acordes` é a lista de acordes distintos da música, puramente informativa. Não há parsing estruturado linha a linha no tipo — o alinhamento vem inteiramente das colunas de espaço do próprio texto.
- **Endpoint**: `GET /api/musicas/{id}/cifra-texto` — implementado (`MusicaController#buscarCifraTexto`, entidade `CifraTexto`/tabela `cifras_texto` + `cifra_texto_acordes`). Retorna `404` quando a música não tem `CifraTexto` cadastrada.
- **Renderização** (`components/musica/LetraViewer.tsx`): `<pre>` com fonte monoespaçada e `white-space: pre` — nunca reformatar ou colapsar espaços, senão o alinhamento acorde↔palavra quebra. `lib/cifraTexto.ts` classifica cada linha (`secao` | `acordes` | `letra` | `vazia`) só para estilização (cor/peso), por heurística de regex — não altera texto nem espaçamento.
- **Falha graciosa**: `app/musicas/configurar/page.tsx` busca com `api.buscarCifraTexto` via `useQuery({ retry: false })` e só renderiza `LetraViewer` em `isSuccess`; para músicas sem `CifraTexto` cadastrada (`404`), a seção simplesmente não aparece, sem bloquear o resto da tela nem mostrar erro.
- **Também exibida durante a execução**: `app/execucao/page.tsx` roda a mesma query (`queryKey: ["cifra-texto", musicaId]` — cache compartilhado com `/configurar`, sem refetch ao navegar entre as telas) e renderiza `LetraViewer` logo abaixo de `CifraViewer`/`TabStaff`, mesma falha graciosa. Vale para qualquer música com `CifraTexto` cadastrada, não só uma em particular — ver `spec/plano-ajustes-2026-08-24.md`, seção 2.
- **Acompanhamento sincronizado (só na execução)**: `LetraViewer` aceita `obterTempoMs`/`tocando`/`duracaoMs` opcionais; quando presentes (só a tela de execução passa isso — `/configurar` renderiza estático), agrupa linhas adjacentes de acordes+letra em "trechos" e destaca em negrito o trecho correspondente ao tempo atual, esmaecendo os já tocados, com auto-scroll — lido a cada `requestAnimationFrame` como `CifraViewer`, nunca `setInterval`. **Importante**: não existe timestamp por linha no backend (`CifraTexto.conteudo` é texto cru, sem vínculo com `NotaEsperada`); a posição de cada trecho é uma **estimativa proporcional** (trecho N em N/totalTrechos × `duracaoMs`), não sincronia exata palavra-a-palavra. `duracaoMs` usa o maior valor entre `Musica.duracaoSegundos` e o fim da última `NotaEsperada` da cifra (a cifra é a fonte de tempo real da prática). Ver `spec/plano-ajustes-2026-08-24.md`, seção 4.

---

## Integração WebSocket

`hooks/useExecucaoSocket.ts`:

- Abre `ws://.../ws/execucao/{sessaoId}` assim que a sessão é criada (`POST /api/sessoes` resolve → conecta)
- Expõe `enviarNotaTocada(evento: NotaTocadaWsMessage)` e um estado `ultimoFeedback: FeedbackWsMessage | null`
- Cleanup: fecha a conexão no `useEffect` de desmontagem do componente da tela de execução — o backend limpa a sessão em memória quando a conexão cai, então isso precisa ser confiável (não depender só do timeout do browser)
- Reconexão: não é necessária no MVP — se cair inesperadamente, encerra a sessão de prática com uma mensagem de erro na UI (retomar sessão fica para evolução futura)

---

## Captura e Processamento de Áudio no Client

Fluxo em `useAudioCapture.ts`:

1. `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })` — cancelamento de eco/ruído do browser distorce a leitura de pitch, então deve ser desabilitado
2. `AudioContext` + `MediaStreamAudioSourceNode` conectado a um `AudioWorkletNode` (`workers/pitch-processor.worklet.ts`, carregado do bundle pré-empacotado em `public/worklets/pitch-processor.worklet.js`)
3. O worklet acumula samples em buffer e roda `pitchy` (McLeod Pitch Method) a cada janela (~2048 samples), retornando frequência + clareza (confidence)
4. `lib/pitch.ts` converte Hz → nome de nota + oitava (ex: `293.66` → `D4`) — quando a faixa de frequência do instrumento selecionado (`Instrumento.frequenciaMinHz/MaxHz`) está disponível, `frequenciaParaNota` primeiro corrige erro de oitava (dobra/divide por 2 até a frequência caber na faixa) antes de nomear a nota; mitiga o detector travando num harmônico (2×/4×) da frequência real — ver `spec/plano-ajustes-2026-08-24.md`, seção 1.3. A frequência já corrigida (não a bruta) é o que segue para o passo 6, tanto no nome quanto no Hz enviado ao backend, para o desvio em cents não herdar o mesmo erro de oitava
5. Lógica de estabilização: só considera a nota "tocada" se a mesma nota se repetir por N leituras consecutivas (`LEITURAS_PARA_ESTABILIZAR = 4`) com clareza acima de um limiar (`LIMIAR_CLAREZA = 0.9`) — evita ruído/harmônicos disparando notas falsas
6. Ao estabilizar uma nova nota, chama `onNotaEstabilizada` — a tela de execução usa isso para montar o `NotaTocadaWsMessage` (anexando `timestampMs` vindo de `metronomo.obterTempoMs()`, nunca `Date.now()`) e enviar via `enviarNotaTocada` do `useExecucaoSocket`

---

## Sincronização Metrônomo × Cifra

`useMetronomo.ts` é a fonte de tempo da prática (ver decisão arquitetural acima) — não existe player de faixa de áudio gravada. Ele expõe `obterTempoMs()` (getter estável, via refs, chamado a cada frame sem causar re-render) e agenda via Web Audio API:

- um **clique** de tempo, no BPM da música, escalado pela velocidade escolhida;
- opcionalmente, quando `notas: NotaEsperada[]` é passado, um **tom de referência** (oscilador senoidal) por nota, na frequência/timestamp/duração esperados — dá pra ouvir a melodia mesmo sem faixa gravada.

`CifraViewer`/`TabStaff` leem `obterTempoMs()` a cada `requestAnimationFrame` e calculam a posição de rolagem/destaque com base nos `timestampMs` das `NotaEsperada` — não usam timer próprio, para não dessincronizar do metrônomo. `TabStaff` também usa esse tempo para posicionar um playhead (linha vertical) sobre a pauta SVG e faz auto-scroll horizontal.

`TabStaff` só é usado quando `formato === "TABLATURA"` **e** ao menos uma nota vem com `corda`/`casa` preenchidos (backend conhece a afinação do instrumento); caso contrário a tela cai para `CifraViewer`, que mostra o nome da nota mesmo em modo tablatura.

---

## Sincronização Faixa de Áudio Real × Cifra

Tela `/musicas/audio?id=` (`app/musicas/audio/page.tsx`): upload do áudio completo da música e reprodução da faixa de um instrumento já separada pelo backend, acompanhando a cifra — mesmo mecanismo de sincronização da tela de execução, com `useFaixaPlayer.ts` no lugar de `useMetronomo.ts` como fonte de tempo.

1. `POST /api/musicas/{id}/audio-completo` (multipart, só `.wav`) — envia o mix completo; `Musica.temAudioCompleto` (DTO) reflete se já existe um enviado, sem expor o caminho real em disco
2. `POST /api/musicas/{id}/instrumentos/{instrumentoId}/separar` — dispara a extração em background (backend responde 202, `Faixa` fica `PROCESSANDO`); `GET /api/musicas/{id}/faixas` é *polled* (intervalo de 2s via `refetchInterval` do TanStack Query) enquanto alguma faixa está `PENDENTE`/`PROCESSANDO`, parando sozinho quando todas ficam `PRONTA`/`ERRO`
3. Com a faixa `PRONTA`, `useFaixaPlayer(api.urlAudioFaixa(musicaId, faixaId))` cria um `<audio>` apontando pro endpoint que serve os bytes (`GET .../faixas/{faixaId}/audio`) e expõe **o mesmo formato de retorno de `useMetronomo`** (`tocando`/`iniciar`/`parar`/`obterTempoMs`) — por isso `CifraViewer`/`TabStaff` são reaproveitados sem nenhuma mudança neles, só trocando qual hook alimenta `obterTempoMs`/`tocando`
4. `obterTempoMs()` aqui lê `audio.currentTime * 1000` diretamente (relógio nativo do elemento `<audio>`, monotônico enquanto toca) em vez de derivar de `audioContext.currentTime` como o metrônomo — mesmo princípio de fonte única de tempo via getter estável, fonte diferente

Carregar o áudio via elemento `<audio>` (não `fetch`) não precisa de CORS especial — CORS só se aplica a leitura de resposta via XHR/fetch/Web Audio API `decodeAudioData`, não a `src` de mídia.

---

## Fluxo de Telas (MVP)

1. **`/`** — usuário vê lista de músicas, pode filtrar por instrumento. Cada `MusicaCard` tem dois links irmãos (não aninhados): o bloco principal (título/artista/BPM) leva pra `/musicas/configurar?id=`; um segundo link, "Áudio original e faixas separadas →", leva direto pra **`/musicas/audio?id=`** — acessível já na home, **antes** de escolher instrumento/formato, sem precisar entrar em "configurar" primeiro (pedido explícito: upload/separação de faixa é um fluxo independente da prática, não devia ficar enterrado dentro dela)
2. **`/musicas/configurar?id=`** — seleciona instrumento e formato (cifra ou tablatura); frontend já pré-busca a cifra correspondente; se a música tiver `CifraTexto` cadastrada (`GET /api/musicas/{id}/cifra-texto`), mostra letra+acordes de referência. Também linka pra `/musicas/audio?id=` (redundante com o link da home, mantido por conveniência de quem já está nessa tela)
3. Clique em "Iniciar":
   - `POST /api/sessoes` → recebe `sessaoId`
   - Redireciona para `/execucao?sessaoId=&musicaId=&instrumentoId=&formato=` (todos em query string — `/execucao` não tem segmento dinâmico, ver seção "Rotas / Páginas" — e `musicaId`/`instrumentoId`/`formato` são necessários para refazer as mesmas queries de música/cifra, já em cache, nessa tela)
4. **`/execucao?sessaoId=...`**:
   - Conecta WebSocket
   - Usuário escolhe a velocidade de prática (50/75/100/125%), só habilitado enquanto pausado
   - Ao clicar "Iniciar prática": solicita permissão de microfone (se negada, mostra estado de erro claro, não trava a tela) e inicia o metrônomo/melodia de referência dentro do mesmo gesto de clique (autoplay policy)
   - Cifra/tablatura rola em sincronia com `obterTempoMs()` do metrônomo
   - A cada nota tocada estabilizada, o evento é enviado por WS e o `FeedbackWsMessage` recebido é exibido inline (desvio em cents/ms, posição no braço se aplicável)
5. Botão "Finalizar": pausa o metrônomo, para a captura, fecha o WebSocket (no unmount) e redireciona para `/sessoes/relatorio?sessaoId=`
6. **`/sessoes/relatorio?sessaoId=`** — 🚧 ainda não implementado. Quando existir: `GET /api/sessoes/{id}/relatorio`, exibindo acurácia, desvio médio e tabela de detalhes por nota

---

## Configuração

**`.env.local`**
```
NEXT_PUBLIC_API_URL=http://localhost:8080
NEXT_PUBLIC_WS_URL=ws://localhost:8080
NEXT_PUBLIC_USUARIO_ID=1
```

`NEXT_PUBLIC_USUARIO_ID` precisa ser o id de um usuário já existente na tabela `usuarios` do backend (sem tela de login no MVP, ver `getUsuarioIdAtual()` em `lib/api.ts`).

Backend já expõe CORS liberado para `http://localhost:3000` (dev server do Next.js), conforme spec do backend.

---

## Considerações de Performance

- Processamento de pitch roda em `AudioWorklet` (thread de áudio), nunca na main thread
- Rolagem da cifra/tablatura usa `requestAnimationFrame`, nunca `setInterval`
- Envio de eventos WS é throttled pela lógica de estabilização de nota (ver seção de captura), não por taxa fixa de tempo
- `TanStack Query` evita refetch desnecessário de músicas/instrumentos/cifra entre navegações (mesmas query keys reaproveitadas entre `/configurar` e `/execucao`)

---

## Evolução Futura

- Formulário/tela pra `POST /api/musicas` (`api.criarMusica`) — endpoint e tipos já existem (`lib/api.ts`/`lib/types.ts`), mas cadastro de música nova hoje só é possível via script (`instrument/scripts/gerar-payload-criar-musica.mjs`) ou chamada HTTP direta, não há UI
- Tela de relatório (`/sessoes/relatorio?sessaoId=`) e `RelatorioView`
- `AfinadorIndicator`/`TimingIndicator` como componentes dedicados (estilo "agulha"/ponteiro analógico), hoje o feedback é só texto inline
- ~~Endpoint real de faixa de áudio no backend~~ — feito (`/musicas/audio?id=` + `useFaixaPlayer.ts`, ver seção "Sincronização Faixa de Áudio Real × Cifra"). ~~Usar isso dentro da tela de execução~~ — feito nesta sessão (ver `spec/plano-ajustes-2026-08-24.md`, seção 4): `/execucao` usa a faixa separada quando `PRONTA`, com fallback pro metrônomo. Ainda em aberto: tocar o **mix completo** (banda inteira, não só o instrumento isolado) — decisão explicitamente adiada, exigiria um novo endpoint `GET /api/musicas/{id}/audio-completo` no backend (hoje só há `POST` de upload, sem rota pra servir os bytes de volta)
- ~~Publicar em GitHub Pages~~ — feito (ver README, seção "GitHub Pages"): landing estática na raiz + export estático do app em `/app`, com rotas convertidas de segmento dinâmico pra query string pra viabilizar `output: 'export'`. Em aberto: apontar `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_WS_URL` do build de produção pra um backend `instrument` de fato hospedado publicamente (hoje só roda local)
- Controle de velocidade de prática (50/75/100/125%) no modo áudio real — hoje só funciona com o metrônomo sintetizado; `useFaixaPlayer` não implementa `playbackRate`
- Mitigar o falso positivo de pitch causado pelo próprio tom de referência do metrônomo vazando pro microfone sem fone de ouvido
- Modo escuro (parcialmente coberto via classes `dark:` do Tailwind, não é um toggle explícito de UI ainda)
- PWA / instalável em mobile, para uso com o instrumento físico ao lado
- Reconexão automática de WebSocket com retomada de sessão
- Suporte a múltiplos formatos de tablatura por tipo de instrumento (violão de 6 cordas vs baixo de 4 cordas) — `TabStaff` já lê um mapa `NUM_CORDAS_POR_INSTRUMENTO` como fallback quando o backend não manda `corda`/`casa`
- Autenticação/login real, substituindo o `NEXT_PUBLIC_USUARIO_ID` fixo por um usuário autenticado
- Store Zustand para estado de sessão, se a complexidade local (hooks + refs) deixar de ser suficiente
