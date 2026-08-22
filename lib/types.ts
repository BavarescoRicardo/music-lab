// Tipos espelhando os DTOs do backend (spec/spec-frontend.md, seção "Tipos").
// Os nomes de campo devem bater exatamente com o JSON do backend.

// ---------------------------------------------------------------------------
// Domínio (REST)
// ---------------------------------------------------------------------------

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
  /** true quando já existe um áudio completo (mix) enviado via POST /api/musicas/{id}/audio-completo — não expõe o caminho real em disco, só se pode disparar a separação. */
  temAudioCompleto: boolean;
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
 * Espelha `CifraTextoDTO` do backend (`GET /api/musicas/{id}/cifra-texto`).
 * `conteudo` é o bloco de texto cru (acordes+letra, alinhamento por espaço)
 * — igual ao que se copia direto de um site de cifra. Renderizar sempre com
 * fonte monoespaçada e `white-space: pre` (ver `LetraViewer`), nunca
 * reformatar ou colapsar espaços, senão o alinhamento acorde/palavra quebra.
 */
export interface CifraTexto {
  id: number;
  /** Lista de acordes distintos usados na música (ex.: ["G", "D", "Em", "C"]). */
  acordes: string[];
  conteudo: string;
}

export type StatusFaixa = "PENDENTE" | "PROCESSANDO" | "PRONTA" | "ERRO";

/**
 * Faixa de um instrumento extraída do áudio completo (mix) de uma música
 * via processamento de sinais no backend (STFT + filtro de banda/máscara
 * harmônica — ver instrument/spec/plano-processamento-sinais-2026-08-21.md).
 * Espelha `FaixaDTO`. `caminhoAudio` aqui é só informativo (caminho no
 * servidor); pra tocar o áudio, usar `api.urlAudioFaixa(musicaId, faixa.id)`
 * como `src` de um elemento `<audio>` — nunca o valor deste campo direto.
 */
export interface Faixa {
  id: number;
  instrumentoId: number;
  instrumentoNome: string;
  status: StatusFaixa;
  caminhoAudio: string | null;
  mensagemErro: string | null;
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

// ---------------------------------------------------------------------------
// WebSocket — nomes idênticos ao contrato do backend
// ---------------------------------------------------------------------------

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
