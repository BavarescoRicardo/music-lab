// Client REST tipado (spec/spec-frontend.md, seção "Integração com API REST").
// Base URL vinda de NEXT_PUBLIC_API_URL.

import type {
  Cifra,
  CifraTexto,
  CriarMusicaPayload,
  Faixa,
  FormatoCifra,
  Instrumento,
  Musica,
  Relatorio,
  SessaoExecucao,
} from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

/**
 * Não existe tela de login/seleção de usuário no MVP, mas o backend exige
 * usuarioId em POST /api/sessoes (e não há endpoint para criar usuário —
 * precisa existir previamente na tabela `usuarios`). Enquanto não há auth,
 * o id vem fixo de NEXT_PUBLIC_USUARIO_ID.
 */
export function getUsuarioIdAtual(): number {
  const raw = process.env.NEXT_PUBLIC_USUARIO_ID;
  const id = Number(raw);
  if (!raw || Number.isNaN(id)) {
    throw new Error(
      "NEXT_PUBLIC_USUARIO_ID não está definida ou não é um número. Configure-a em .env.local com o id de um usuário existente no banco.",
    );
  }
  return id;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly url: string,
  ) {
    super(`Erro ${status} (${statusText}) ao chamar ${url}`);
    this.name = "ApiError";
  }
}

function baseUrl(): string {
  if (!API_URL) {
    throw new Error(
      "NEXT_PUBLIC_API_URL não está definida. Configure-a em .env.local (ver spec/spec-frontend.md).",
    );
  }
  return API_URL;
}

function buildQuery(
  params: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `?${qs}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${baseUrl()}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });

  if (!response.ok) {
    throw new ApiError(response.status, response.statusText, url);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

/**
 * Envio multipart (upload de arquivo) — não reaproveita `request()` porque
 * esta sempre força `Content-Type: application/json`; multipart precisa do
 * boundary que o próprio browser gera a partir do `FormData`, então o header
 * de Content-Type não pode ser setado manualmente aqui.
 */
async function requestMultipart(path: string, formData: FormData): Promise<void> {
  const url = `${baseUrl()}${path}`;
  const response = await fetch(url, { method: "POST", body: formData });
  if (!response.ok) {
    throw new ApiError(response.status, response.statusText, url);
  }
}

export interface CriarSessaoPayload {
  usuarioId: number;
  musicaId: number;
  instrumentoId: number;
  /** Opcional no backend (default CIFRA se ausente), mas sempre mandado pela tela de configuração — é o que faz a escolha de formato ter efeito de fato na sessão (ver IniciarSessaoRequest#formato). */
  formato?: FormatoCifra;
}

export const api = {
  /** GET /api/musicas?instrumentoId= — MusicaList (TanStack Query, cache 5min) */
  listarMusicas(instrumentoId?: number): Promise<Musica[]> {
    return request<Musica[]>(`/api/musicas${buildQuery({ instrumentoId })}`);
  },

  /** GET /api/musicas/{id} — pré-carregar detalhe na tela de configuração */
  buscarMusica(id: number): Promise<Musica> {
    return request<Musica>(`/api/musicas/${id}`);
  },

  /** GET /api/musicas/{id}/cifra?instrumentoId=&formato= */
  buscarCifra(
    musicaId: number,
    params: { instrumentoId: number; formato: FormatoCifra },
  ): Promise<Cifra> {
    return request<Cifra>(
      `/api/musicas/${musicaId}/cifra${buildQuery(params)}`,
    );
  },

  /** GET /api/instrumentos — InstrumentoSelector */
  listarInstrumentos(): Promise<Instrumento[]> {
    return request<Instrumento[]>("/api/instrumentos");
  },

  /**
   * POST /api/musicas — cria uma música nova com a(s) cifra(s) de um
   * instrumento já prontas (notas esperadas derivadas da cifra/acordes,
   * calculadas do lado de quem monta o payload — ver
   * `instrument/spec/plano-endpoint-criacao-musica-2026-08-23.md`). Sem tela
   * própria no MVP ainda; usado hoje via script/chamada direta pra popular o
   * catálogo sem precisar rodar SQL manual.
   */
  criarMusica(payload: CriarMusicaPayload): Promise<Musica> {
    return request<Musica>("/api/musicas", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * GET /api/musicas/{id}/cifra-texto — letra+acordes em texto, só para
   * leitura (LetraViewer). Não confundir com buscarCifra, que alimenta o
   * exercício de pitch matching (sequência de NotaEsperada).
   */
  buscarCifraTexto(musicaId: number): Promise<CifraTexto> {
    return request<CifraTexto>(`/api/musicas/${musicaId}/cifra-texto`);
  },

  /**
   * POST /api/sessoes — retorna sessaoId usado para abrir o WS.
   * Backend exige usuarioId (IniciarSessaoRequest#usuarioId, @NotNull); não
   * há tela de login/usuário no MVP, então vem de NEXT_PUBLIC_USUARIO_ID
   * (ver getUsuarioIdAtual() nesse arquivo).
   */
  criarSessao(payload: CriarSessaoPayload): Promise<SessaoExecucao> {
    return request<SessaoExecucao>("/api/sessoes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** GET /api/sessoes/{id}/relatorio */
  buscarRelatorio(sessaoId: number): Promise<Relatorio> {
    return request<Relatorio>(`/api/sessoes/${sessaoId}/relatorio`);
  },

  /**
   * POST /api/musicas/{id}/audio-completo — upload do áudio completo (mix)
   * da música, origem da separação de faixas. Backend só aceita `.wav` por
   * enquanto (ver instrument/spec/plano-processamento-sinais-2026-08-21.md).
   */
  enviarAudioCompleto(musicaId: number, arquivo: File): Promise<void> {
    const formData = new FormData();
    formData.set("arquivo", arquivo);
    return requestMultipart(`/api/musicas/${musicaId}/audio-completo`, formData);
  },

  /**
   * POST /api/musicas/{id}/instrumentos/{instrumentoId}/separar — dispara a
   * extração em background (backend responde 202 com a Faixa em
   * PROCESSANDO). Consultar o resultado via `listarFaixas` (polling).
   */
  separarFaixa(musicaId: number, instrumentoId: number): Promise<Faixa> {
    return request<Faixa>(
      `/api/musicas/${musicaId}/instrumentos/${instrumentoId}/separar`,
      { method: "POST" },
    );
  },

  /** GET /api/musicas/{id}/faixas — status de cada faixa (uma por instrumento já separado). */
  listarFaixas(musicaId: number): Promise<Faixa[]> {
    return request<Faixa[]>(`/api/musicas/${musicaId}/faixas`);
  },

  /**
   * URL dos bytes de áudio de uma faixa PRONTA — usar direto como `src` de
   * um elemento `<audio>` (ver hooks/useFaixaPlayer.ts). Não é uma chamada
   * `fetch`: carregamento de mídia via elemento HTML não passa pelo mesmo
   * CORS de XHR/fetch, então não precisa (nem deve) passar por `request()`.
   */
  urlAudioFaixa(musicaId: number, faixaId: number): string {
    return `${baseUrl()}/api/musicas/${musicaId}/faixas/${faixaId}/audio`;
  },
};
