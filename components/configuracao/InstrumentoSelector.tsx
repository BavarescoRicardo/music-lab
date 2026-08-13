"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface InstrumentoSelectorProps {
  value: number | undefined;
  onChange: (instrumentoId: number) => void;
}

export function InstrumentoSelector({
  value,
  onChange,
}: InstrumentoSelectorProps) {
  const instrumentosQuery = useQuery({
    queryKey: ["instrumentos"],
    queryFn: () => api.listarInstrumentos(),
  });

  if (instrumentosQuery.isPending) {
    return <p className="text-sm text-zinc-500">Carregando instrumentos…</p>;
  }

  if (instrumentosQuery.isError) {
    return (
      <p className="text-sm text-red-600 dark:text-red-400">
        Não foi possível carregar os instrumentos.
      </p>
    );
  }

  if (instrumentosQuery.data.length === 0) {
    return (
      <p className="text-sm text-zinc-500">Nenhum instrumento disponível.</p>
    );
  }

  return (
    <div role="radiogroup" aria-label="Instrumento" className="flex flex-wrap gap-2">
      {instrumentosQuery.data.map((instrumento) => {
        const selecionado = instrumento.id === value;
        return (
          <button
            key={instrumento.id}
            type="button"
            role="radio"
            aria-checked={selecionado}
            onClick={() => onChange(instrumento.id)}
            className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${
              selecionado
                ? "border-transparent bg-foreground text-background"
                : "border-black/[.08] hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
            }`}
          >
            {instrumento.nome}
          </button>
        );
      })}
    </div>
  );
}
