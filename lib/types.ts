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
 * (pitch matching nota-a-nota); `Letra` é só para leitura/acompanhamento
 * visual, não participa da comparação de pitch nem do WS de execução.
 *
 * PROPOSTO — ainda não existe no contrato do backend (sem endpoint hoje).
 * Endpoint sugerido: `GET /api/musicas/{id}/letra`. `conteudo` é o bloco
 * de texto cru (chord+letra, alinhamento por espaço) — igual ao que se
 * copia direto de um site de cifra. Renderizar sempre com fonte
 * monoespaçada e `white-space: pre` (ver `LetraViewer`), nunca reformatar
 * ou colapsar espaços, senão o alinhamento acorde/palavra quebra.
 */
export interface Letra {
  id: number;
  musicaId: number;
  conteudo: string;
  /** Créditos/origem da transcrição (ex.: "Ultimate Guitar — deafeNiNg_Mr.M"), opcional. */
  fonte: string | null;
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
