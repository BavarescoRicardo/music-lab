"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { MusicaCard } from "./MusicaCard";

const CINCO_MINUTOS_MS = 5 * 60 * 1000;

export function MusicaList() {
  const [instrumentoId, setInstrumentoId] = useState<number | undefined>(
    undefined,
  );

  const instrumentosQuery = useQuery({
    queryKey: ["instrumentos"],
    queryFn: () => api.listarInstrumentos(),
  });

  const musicasQuery = useQuery({
    queryKey: ["musicas", instrumentoId ?? null],
    queryFn: () => api.listarMusicas(instrumentoId),
    staleTime: CINCO_MINUTOS_MS,
  });

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-center gap-3">
        <label htmlFor="filtro-instrumento" className="text-sm font-medium">
          Instrumento
        </label>
        <select
          id="filtro-instrumento"
          className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
          value={instrumentoId ?? ""}
          onChange={(event) =>
            setInstrumentoId(
              event.target.value === "" ? undefined : Number(event.target.value),
            )
          }
          disabled={instrumentosQuery.isPending || instrumentosQuery.isError}
        >
          <option value="">Todos</option>
          {instrumentosQuery.data?.map((instrumento) => (
            <option key={instrumento.id} value={instrumento.id}>
              {instrumento.nome}
            </option>
          ))}
        </select>
      </div>

      {musicasQuery.isPending && (
        <p className="text-sm text-zinc-500">Carregando músicas…</p>
      )}

      {musicasQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar as músicas. Tente novamente mais tarde.
        </p>
      )}

      {musicasQuery.isSuccess && musicasQuery.data.length === 0 && (
        <p className="text-sm text-zinc-500">Nenhuma música encontrada.</p>
      )}

      {musicasQuery.isSuccess && musicasQuery.data.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {musicasQuery.data.map((musica) => (
            <MusicaCard key={musica.id} musica={musica} />
          ))}
        </div>
      )}
    </div>
  );
}
