"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { FormatoCifra } from "@/lib/types";
import { InstrumentoSelector } from "@/components/configuracao/InstrumentoSelector";
import { FormatoSelector } from "@/components/configuracao/FormatoSelector";

export default function ConfigurarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const musicaId = Number(id);
  const router = useRouter();

  const [instrumentoId, setInstrumentoId] = useState<number | undefined>(
    undefined,
  );
  const [formato, setFormato] = useState<FormatoCifra | undefined>(undefined);

  const musicaQuery = useQuery({
    queryKey: ["musica", musicaId],
    queryFn: () => api.buscarMusica(musicaId),
  });

  // Pré-busca a cifra correspondente assim que instrumento e formato estiverem
  // definidos, para que já esteja em cache quando a tela de execução abrir.
  const cifraQuery = useQuery({
    queryKey: ["cifra", musicaId, instrumentoId, formato],
    queryFn: () =>
      api.buscarCifra(musicaId, {
        instrumentoId: instrumentoId as number,
        formato: formato as FormatoCifra,
      }),
    enabled: instrumentoId !== undefined && formato !== undefined,
  });

  const iniciarSessao = useMutation({
    mutationFn: () =>
      api.criarSessao({
        musicaId,
        instrumentoId: instrumentoId as number,
        formato: formato as FormatoCifra,
      }),
    onSuccess: (sessao) => {
      router.push(`/execucao/${sessao.id}`);
    },
  });

  const podeIniciar = instrumentoId !== undefined && formato !== undefined;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      {musicaQuery.isPending && (
        <p className="text-sm text-zinc-500">Carregando música…</p>
      )}

      {musicaQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar a música.
        </p>
      )}

      {musicaQuery.isSuccess && (
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">
            {musicaQuery.data.titulo}
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {musicaQuery.data.artista} · {musicaQuery.data.tonalidade} ·{" "}
            {musicaQuery.data.bpm} BPM
          </p>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Instrumento</h2>
        <InstrumentoSelector
          value={instrumentoId}
          onChange={setInstrumentoId}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Formato</h2>
        <FormatoSelector value={formato} onChange={setFormato} />
      </section>

      {podeIniciar && cifraQuery.isPending && (
        <p className="text-xs text-zinc-500">Preparando cifra…</p>
      )}
      {podeIniciar && cifraQuery.isError && (
        <p className="text-xs text-red-600 dark:text-red-400">
          Não foi possível carregar a cifra para essa combinação.
        </p>
      )}

      {iniciarSessao.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível iniciar a sessão. Tente novamente.
        </p>
      )}

      <button
        type="button"
        disabled={!podeIniciar || iniciarSessao.isPending}
        onClick={() => iniciarSessao.mutate()}
        className="flex h-12 w-full items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
      >
        {iniciarSessao.isPending ? "Iniciando…" : "Iniciar"}
      </button>
    </main>
  );
}
