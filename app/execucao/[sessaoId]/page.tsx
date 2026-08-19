"use client";

import { Suspense, use, useCallback, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { FormatoCifra } from "@/lib/types";
import { useAudioCapture, type NotaEstabilizadaEvento } from "@/hooks/useAudioCapture";
import { useExecucaoSocket } from "@/hooks/useExecucaoSocket";
import { useMetronomo } from "@/hooks/useMetronomo";
import { CifraViewer } from "@/components/execucao/CifraViewer";
import { TabStaff } from "@/components/execucao/TabStaff";

export default function ExecucaoPage({
  params,
}: {
  params: Promise<{ sessaoId: string }>;
}) {
  const { sessaoId } = use(params);

  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
          <p className="text-sm text-zinc-500">Carregando…</p>
        </main>
      }
    >
      <ExecucaoConteudo sessaoId={sessaoId} />
    </Suspense>
  );
}

function ExecucaoConteudo({ sessaoId }: { sessaoId: string }) {
  const router = useRouter();
  // useSearchParams exige um Suspense boundary acima (ver ExecucaoPage) —
  // musicaId/instrumentoId/formato vêm da tela de configuração, que os
  // repassa na URL ao redirecionar para cá (app/musicas/[id]/configurar).
  const searchParams = useSearchParams();
  const musicaIdRaw = searchParams.get("musicaId");
  const instrumentoIdRaw = searchParams.get("instrumentoId");
  const formatoRaw = searchParams.get("formato");

  const musicaId = musicaIdRaw !== null ? Number(musicaIdRaw) : NaN;
  const instrumentoId =
    instrumentoIdRaw !== null ? Number(instrumentoIdRaw) : NaN;
  const formato: FormatoCifra | undefined =
    formatoRaw === "CIFRA" || formatoRaw === "TABLATURA"
      ? formatoRaw
      : undefined;

  // Não há GET /api/sessoes/{id} no backend para derivar esses valores como
  // fallback — sem eles na URL não dá pra buscar a cifra certa. A validação
  // só desabilita as queries abaixo (via `enabled`); os hooks continuam
  // sendo chamados incondicionalmente em todo render, como as regras de
  // hooks exigem — só a árvore de JSX no final se ramifica por causa disso.
  const parametrosCompletos =
    Number.isFinite(musicaId) &&
    Number.isFinite(instrumentoId) &&
    formato !== undefined;

  // Mesmas query keys de app/musicas/[id]/configurar/page.tsx — aproveita o
  // cache já pré-buscado ali (cache hit instantâneo na navegação normal).
  const musicaQuery = useQuery({
    queryKey: ["musica", musicaId],
    queryFn: () => api.buscarMusica(musicaId),
    enabled: parametrosCompletos,
  });
  const cifraQuery = useQuery({
    queryKey: ["cifra", musicaId, instrumentoId, formato],
    queryFn: () =>
      api.buscarCifra(musicaId, {
        instrumentoId,
        formato: formato as FormatoCifra,
      }),
    enabled: parametrosCompletos,
  });

  // Trocar a velocidade no meio da reprodução dessincronizaria clique/notas
  // já agendados (ver aviso no cabeçalho de useMetronomo) — por isso o
  // seletor abaixo fica desabilitado enquanto metronomo.tocando.
  const [velocidade, setVelocidade] = useState(1);

  // Passar as notas aqui é o que faz o metrônomo também tocar a melodia de
  // referência (ver useMetronomo) — sem isso, só o clique de tempo soa.
  const metronomo = useMetronomo(
    musicaQuery.data?.bpm ?? 0,
    cifraQuery.data?.notas ?? [],
    velocidade,
  );

  const {
    conectado,
    erro: erroSocket,
    ultimoFeedback,
    enviarNotaTocada,
  } = useExecucaoSocket(Number(sessaoId));

  // Correção do bug de desvio de timing: o timestamp enviado ao backend
  // precisa ser relativo ao início da prática (mesma unidade de
  // NotaEsperada.timestampMs), nunca Date.now() — daí vir do metrônomo, não
  // de dentro do useAudioCapture.
  const onNotaEstabilizada = useCallback(
    (evento: NotaEstabilizadaEvento) => {
      enviarNotaTocada({
        ...evento,
        timestampMs: Math.round(metronomo.obterTempoMs()),
      });
    },
    [enviarNotaTocada, metronomo],
  );

  const {
    estaCapturando,
    erro: erroCaptura,
    ultimaNotaEstabilizada,
    iniciarCaptura,
    pararCaptura,
  } = useAudioCapture({ onNotaEstabilizada });

  const handleIniciarPratica = async () => {
    if (!estaCapturando) {
      await iniciarCaptura();
    }
    // AudioContext do metrônomo precisa ser iniciado dentro deste gesto de
    // clique (autoplay policy do browser).
    metronomo.iniciar();
  };

  const finalizar = () => {
    metronomo.parar();
    pararCaptura();
    router.push(`/sessoes/${sessaoId}/relatorio`);
  };

  if (!parametrosCompletos) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-6 py-12">
        <p className="text-sm text-red-600 dark:text-red-400">
          Faltam parâmetros para carregar esta execução. Volte para a tela de
          configuração da música e clique em &quot;Iniciar&quot; novamente.
        </p>
        <Link href="/" className="text-sm underline">
          Voltar para o início
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Execução #{sessaoId}</h1>

      {musicaQuery.isSuccess && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {musicaQuery.data.titulo} · {musicaQuery.data.artista} ·{" "}
          {musicaQuery.data.bpm} BPM
        </p>
      )}

      <div className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
        <span>
          WebSocket:{" "}
          <strong className="text-foreground">
            {conectado ? "conectado" : "desconectado"}
          </strong>
        </span>
        <span>
          Microfone:{" "}
          <strong className="text-foreground">
            {estaCapturando ? "capturando" : "parado"}
          </strong>
        </span>
      </div>

      {erroSocket && (
        <p className="text-sm text-red-600 dark:text-red-400">{erroSocket}</p>
      )}
      {erroCaptura && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível acessar o microfone: {erroCaptura}
        </p>
      )}
      {musicaQuery.isPending && (
        <p className="text-sm text-zinc-500">Carregando música…</p>
      )}
      {musicaQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar a música.
        </p>
      )}
      {cifraQuery.isPending && (
        <p className="text-sm text-zinc-500">Preparando cifra…</p>
      )}
      {cifraQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar a cifra para essa combinação.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-zinc-500">
          Velocidade{metronomo.tocando ? " (pausa para mudar)" : ""}
        </span>
        <div className="flex gap-1.5">
          {[0.5, 0.75, 1, 1.25].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVelocidade(v)}
              disabled={metronomo.tocando}
              aria-pressed={velocidade === v}
              className={`flex h-9 flex-1 items-center justify-center rounded-full border text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                velocidade === v
                  ? "border-foreground bg-foreground text-background"
                  : "border-black/[.08] hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
              }`}
            >
              {v === 1 ? "100%" : `${v * 100}%`}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          if (metronomo.tocando) {
            metronomo.parar();
          } else {
            void handleIniciarPratica();
          }
        }}
        disabled={!musicaQuery.isSuccess || !cifraQuery.isSuccess}
        className="flex h-12 w-full items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
      >
        {metronomo.tocando ? "Pausar" : "Iniciar prática"}
      </button>

      {cifraQuery.isSuccess &&
        (cifraQuery.data.formato === "TABLATURA" &&
        cifraQuery.data.notas.some(
          (n) => n.corda !== undefined && n.casa !== undefined,
        ) ? (
          // Pauta gráfica só faz sentido com posição no braço disponível —
          // sem isso (instrumento sem afinação conhecida no backend) cai pro
          // CifraViewer, que já mostra o nome da nota nesse caso.
          <TabStaff
            cifra={cifraQuery.data}
            obterTempoMs={metronomo.obterTempoMs}
            tocando={metronomo.tocando}
          />
        ) : (
          <CifraViewer
            cifra={cifraQuery.data}
            obterTempoMs={metronomo.obterTempoMs}
            tocando={metronomo.tocando}
          />
        ))}

      <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <h2 className="text-sm font-medium text-zinc-500">Nota detectada</h2>
        <p className="text-3xl font-semibold">
          {ultimaNotaEstabilizada?.nome ?? "—"}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <h2 className="text-sm font-medium text-zinc-500">Último feedback</h2>
        {ultimoFeedback ? (
          <div className="flex flex-col gap-1 text-sm">
            <span>
              Esperada: <strong>{ultimoFeedback.notaEsperada}</strong> ·
              Tocada: <strong>{ultimoFeedback.notaTocada}</strong>
            </span>
            {ultimoFeedback.corda !== undefined &&
              ultimoFeedback.casa !== undefined && (
                <span>
                  Posição:{" "}
                  <strong>
                    {ultimoFeedback.corda}ª corda ·{" "}
                    {ultimoFeedback.casa === 0
                      ? "solta"
                      : `casa ${ultimoFeedback.casa}`}
                  </strong>
                </span>
              )}
            <span>
              Desvio: {ultimoFeedback.desvioCents.toFixed(0)} cents ·{" "}
              {ultimoFeedback.desvioTimingMs.toFixed(0)} ms
            </span>
            <span
              className={
                ultimoFeedback.correta
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }
            >
              {ultimoFeedback.mensagem}
            </span>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Aguardando…</p>
        )}
      </section>

      <button
        type="button"
        onClick={finalizar}
        className="flex h-12 w-full items-center justify-center rounded-full border border-black/[.08] px-5 transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
      >
        Finalizar
      </button>
    </main>
  );
}
