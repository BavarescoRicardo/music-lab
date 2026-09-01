"use client";

// Upload do áudio completo (mix) de uma música e reprodução da faixa de
// instrumento separada pelo backend (STFT + filtro de banda/máscara
// harmônica — ver instrument/spec/plano-processamento-sinais-2026-08-21.md),
// acompanhando a cifra em sincronia — mesmo padrão de app/execucao/page.tsx,
// só que `useFaixaPlayer` (áudio real) entra no lugar de `useMetronomo`
// (clique sintetizado) como fonte de tempo para CifraViewer/TabStaff.
//
// `id` vem de query string (?id=), não de segmento de rota — necessário para
// `output: 'export'` (GitHub Pages): IDs de música são dados do backend, não
// enumeráveis em build via generateStaticParams. useSearchParams exige um
// Suspense boundary acima (ver AudioMusicaPage).
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Faixa, FormatoCifra } from "@/lib/types";
import { InstrumentoSelector } from "@/components/configuracao/InstrumentoSelector";
import { FormatoSelector } from "@/components/configuracao/FormatoSelector";
import { CifraViewer } from "@/components/execucao/CifraViewer";
import { TabStaff } from "@/components/execucao/TabStaff";
import { useFaixaPlayer } from "@/hooks/useFaixaPlayer";

const ROTULO_STATUS: Record<Faixa["status"], string> = {
  PENDENTE: "Na fila…",
  PROCESSANDO: "Processando…",
  PRONTA: "Pronta",
  ERRO: "Falhou",
};

function formatarTempo(ms: number): string {
  const totalSegundos = Math.floor(ms / 1000);
  const minutos = Math.floor(totalSegundos / 60);
  const segundos = totalSegundos % 60;
  return `${minutos}:${segundos.toString().padStart(2, "0")}`;
}

export default function AudioMusicaPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
          <p className="text-sm text-zinc-500">Carregando…</p>
        </main>
      }
    >
      <AudioMusicaConteudo />
    </Suspense>
  );
}

function AudioMusicaConteudo() {
  const searchParams = useSearchParams();
  const idRaw = searchParams.get("id");
  const musicaId = idRaw !== null ? Number(idRaw) : NaN;
  const idValido = Number.isFinite(musicaId);
  const queryClient = useQueryClient();

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [instrumentoId, setInstrumentoId] = useState<number | undefined>(
    undefined,
  );
  const [formato, setFormato] = useState<FormatoCifra>("CIFRA");

  // Mesma query key de app/musicas/configurar/page.tsx — cache
  // compartilhado; invalidada abaixo depois do upload (temAudioCompleto muda).
  const musicaQuery = useQuery({
    queryKey: ["musica", musicaId],
    queryFn: () => api.buscarMusica(musicaId),
    enabled: idValido,
  });

  // Poll enquanto alguma faixa está PENDENTE/PROCESSANDO — para sozinho
  // quando todas as faixas já cadastradas ficam PRONTA/ERRO.
  const faixasQuery = useQuery({
    queryKey: ["faixas", musicaId],
    queryFn: () => api.listarFaixas(musicaId),
    enabled: idValido,
    refetchInterval: (query) => {
      const faixas = query.state.data;
      const emAndamento = faixas?.some(
        (f) => f.status === "PENDENTE" || f.status === "PROCESSANDO",
      );
      return emAndamento ? 2000 : false;
    },
  });

  const enviarAudio = useMutation({
    mutationFn: () => {
      if (!arquivo) throw new Error("Selecione um arquivo .wav primeiro.");
      return api.enviarAudioCompleto(musicaId, arquivo);
    },
    onSuccess: () => {
      setArquivo(null);
      void queryClient.invalidateQueries({ queryKey: ["musica", musicaId] });
    },
  });

  const separar = useMutation({
    mutationFn: () => {
      if (instrumentoId === undefined) {
        throw new Error("Selecione um instrumento primeiro.");
      }
      return api.separarFaixa(musicaId, instrumentoId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["faixas", musicaId] });
    },
  });

  const faixaDoInstrumento = faixasQuery.data?.find(
    (f) => f.instrumentoId === instrumentoId,
  );
  const faixaPronta =
    faixaDoInstrumento?.status === "PRONTA" ? faixaDoInstrumento : undefined;

  const cifraQuery = useQuery({
    queryKey: ["cifra", musicaId, instrumentoId, formato],
    queryFn: () =>
      api.buscarCifra(musicaId, { instrumentoId: instrumentoId as number, formato }),
    enabled: faixaPronta !== undefined,
  });

  const audioUrl = faixaPronta
    ? api.urlAudioFaixa(musicaId, faixaPronta.id)
    : null;
  const faixaPlayer = useFaixaPlayer(audioUrl);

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
      <div className="flex flex-col gap-1">
        {musicaQuery.isSuccess && (
          <h1 className="text-2xl font-semibold">{musicaQuery.data.titulo}</h1>
        )}
        {musicaQuery.isPending && (
          <p className="text-sm text-zinc-500">Carregando música…</p>
        )}
        {musicaQuery.isError && (
          <p className="text-sm text-red-600 dark:text-red-400">
            Não foi possível carregar a música.
          </p>
        )}
        <Link
          href={`/musicas/configurar?id=${musicaId}`}
          className="text-sm text-zinc-500 underline"
        >
          ← Voltar para configuração
        </Link>
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <h2 className="text-sm font-medium">Áudio completo (mix)</h2>
        <p className="text-xs text-zinc-500">
          Envie o áudio completo da música (apenas <code>.wav</code> por
          enquanto) — é a partir dele que a faixa de cada instrumento é
          extraída.
        </p>

        {musicaQuery.data?.temAudioCompleto && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            Já há um áudio completo enviado para esta música.
            {arquivo === null && " Enviar outro arquivo substitui o atual."}
          </p>
        )}

        <input
          type="file"
          accept=".wav,audio/wav"
          onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          className="text-sm"
        />

        {enviarAudio.isError && (
          <p className="text-xs text-red-600 dark:text-red-400">
            {enviarAudio.error instanceof Error
              ? enviarAudio.error.message
              : "Não foi possível enviar o áudio."}
          </p>
        )}

        <button
          type="button"
          disabled={!arquivo || enviarAudio.isPending}
          onClick={() => enviarAudio.mutate()}
          className="flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
        >
          {enviarAudio.isPending ? "Enviando…" : "Enviar áudio completo"}
        </button>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Instrumento</h2>
        <InstrumentoSelector value={instrumentoId} onChange={setInstrumentoId} />
      </section>

      {instrumentoId !== undefined && (
        <section className="flex flex-col gap-3 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
          <h2 className="text-sm font-medium">Faixa separada</h2>

          {faixaDoInstrumento ? (
            <p className="text-sm">
              Status:{" "}
              <strong
                className={
                  faixaDoInstrumento.status === "ERRO"
                    ? "text-red-600 dark:text-red-400"
                    : faixaDoInstrumento.status === "PRONTA"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-foreground"
                }
              >
                {ROTULO_STATUS[faixaDoInstrumento.status]}
              </strong>
              {faixaDoInstrumento.status === "ERRO" &&
                faixaDoInstrumento.mensagemErro && (
                  <span className="block text-xs text-red-600 dark:text-red-400">
                    {faixaDoInstrumento.mensagemErro}
                  </span>
                )}
            </p>
          ) : (
            <p className="text-sm text-zinc-500">
              Nenhuma separação disparada ainda para este instrumento.
            </p>
          )}

          {separar.isError && (
            <p className="text-xs text-red-600 dark:text-red-400">
              {separar.error instanceof Error
                ? separar.error.message
                : "Não foi possível iniciar a separação."}
            </p>
          )}

          <button
            type="button"
            disabled={
              !musicaQuery.data?.temAudioCompleto ||
              separar.isPending ||
              faixaDoInstrumento?.status === "PROCESSANDO" ||
              faixaDoInstrumento?.status === "PENDENTE"
            }
            onClick={() => separar.mutate()}
            className="flex h-10 items-center justify-center rounded-full border border-black/[.08] px-5 text-sm transition-colors hover:bg-black/[.04] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[.145] dark:hover:bg-white/[.06]"
          >
            {faixaDoInstrumento
              ? "Separar novamente"
              : "Separar faixa deste instrumento"}
          </button>
          {!musicaQuery.data?.temAudioCompleto && (
            <p className="text-xs text-zinc-500">
              Envie o áudio completo acima antes de separar.
            </p>
          )}
        </section>
      )}

      {faixaPronta && (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Formato</h2>
            <FormatoSelector value={formato} onChange={setFormato} />
          </section>

          {cifraQuery.isPending && (
            <p className="text-sm text-zinc-500">Preparando cifra…</p>
          )}
          {cifraQuery.isError && (
            <p className="text-sm text-red-600 dark:text-red-400">
              Não foi possível carregar a cifra para essa combinação.
            </p>
          )}

          {faixaPlayer.erro && (
            <p className="text-sm text-red-600 dark:text-red-400">
              {faixaPlayer.erro}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (faixaPlayer.tocando) {
                  faixaPlayer.parar();
                } else {
                  faixaPlayer.iniciar();
                }
              }}
              disabled={faixaPlayer.carregando || !cifraQuery.isSuccess}
              className="flex h-12 flex-1 items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
            >
              {faixaPlayer.carregando
                ? "Carregando…"
                : faixaPlayer.tocando
                  ? "Pausar"
                  : "Tocar faixa separada"}
            </button>
            {faixaPlayer.duracaoMs > 0 && (
              <span className="shrink-0 text-sm text-zinc-500">
                {formatarTempo(faixaPlayer.duracaoMs)}
              </span>
            )}
          </div>

          {cifraQuery.isSuccess &&
            (cifraQuery.data.formato === "TABLATURA" &&
            cifraQuery.data.notas.some(
              (n) => n.corda !== undefined && n.casa !== undefined,
            ) ? (
              <TabStaff
                cifra={cifraQuery.data}
                obterTempoMs={faixaPlayer.obterTempoMs}
                tocando={faixaPlayer.tocando}
              />
            ) : (
              <CifraViewer
                cifra={cifraQuery.data}
                obterTempoMs={faixaPlayer.obterTempoMs}
                tocando={faixaPlayer.tocando}
              />
            ))}
        </>
      )}
    </main>
  );
}
