// Client REST tipado (spec/spec-frontend.md, seção "Integração com API REST").
// Base URL vinda de NEXT_PUBLIC_API_URL.

import type {
  Cifra,
  FormatoCifra,
  Instrumento,
  Musica,
  Relatorio,
  SessaoExecucao,
} from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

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

export interface CriarSessaoPayload {
  musicaId: number;
  instrumentoId: number;
  formato: FormatoCifra;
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

  /** POST /api/sessoes — retorna sessaoId usado para abrir o WS */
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
};
