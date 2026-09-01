"use client";

// `id` vem de query string (?id=), não de segmento de rota — necessário para
// `output: 'export'` (GitHub Pages): IDs de música são dados do backend, não
// enumeráveis em build via generateStaticParams. Mesmo padrão já usado em
// app/execucao/page.tsx para musicaId/instrumentoId/formato. useSearchParams
// exige um Suspense boundary acima (ver ConfigurarPage).
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, getUsuarioIdAtual } from "@/lib/api";
import type { FormatoCifra } from "@/lib/types";
import { InstrumentoSelector } from "@/components/configuracao/InstrumentoSelector";
import { FormatoSelector } from "@/components/configuracao/FormatoSelector";
import { LetraViewer } from "@/components/musica/LetraViewer";

export default function ConfigurarPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
          <p className="text-sm text-zinc-500">Carregando…</p>
        </main>
      }
    >
      <ConfigurarConteudo />
    </Suspense>
  );
}

function ConfigurarConteudo() {
  const searchParams = useSearchParams();
  const idRaw = searchParams.get("id");
  const musicaId = idRaw !== null ? Number(idRaw) : NaN;
  const idValido = Number.isFinite(musicaId);
  const router = useRouter();

  const [instrumentoId, setInstrumentoId] = useState<number | undefined>(
    undefined,
  );
  const [formato, setFormato] = useState<FormatoCifra | undefined>(undefined);

  const musicaQuery = useQuery({
    queryKey: ["musica", musicaId],
    queryFn: () => api.buscarMusica(musicaId),
    enabled: idValido,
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
    enabled: idValido && instrumentoId !== undefined && formato !== undefined,
  });

  // Só leitura/referência visual — não bloqueia "podeIniciar" nem entra no
  // fluxo de execução. Nem toda música tem letra/acordes cadastrados, então
  // erro aqui é silencioso: a seção some, sem alarmar o usuário por um
  // recurso opcional indisponível.
  const cifraTextoQuery = useQuery({
    queryKey: ["cifra-texto", musicaId],
    queryFn: () => api.buscarCifraTexto(musicaId),
    enabled: idValido,
    retry: false,
  });

  const iniciarSessao = useMutation({
    mutationFn: () =>
      api.criarSessao({
        usuarioId: getUsuarioIdAtual(),
        musicaId,
        instrumentoId: instrumentoId as number,
        formato: formato as FormatoCifra,
      }),
    onSuccess: (sessao) => {
      // Repassa o que a tela de execução precisa para buscar a cifra
      // (musicaId/instrumentoId/formato) — a sessão criada não carrega
      // instrumentoId, só o nome do instrumento. Reaproveita a mesma
      // combinação já pré-buscada acima via cifraQuery (mesma query key).
      const query = new URLSearchParams({
        sessaoId: String(sessao.id),
        musicaId: String(musicaId),
        instrumentoId: String(instrumentoId),
        formato: formato as FormatoCifra,
      });
      router.push(`/execucao?${query.toString()}`);
    },
  });

  const podeIniciar = idValido && instrumentoId !== undefined && formato !== undefined;

  if (!idValido) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-6 py-12">
        <p className="text-sm text-red-600 dark:text-red-400">
          Falta o parâmetro &quot;id&quot; da música. Volte para a lista e
          escolha uma música novamente.
        </p>
        <Link href="/" className="text-sm underline">
          Voltar para o início
        </Link>
      </main>
    );
  }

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

      <Link
        href={`/musicas/audio?id=${musicaId}`}
        className="text-sm text-zinc-500 underline"
      >
        Áudio original e faixas separadas por instrumento →
      </Link>

      {cifraTextoQuery.isSuccess && (
        <LetraViewer cifraTexto={cifraTextoQuery.data} />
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
