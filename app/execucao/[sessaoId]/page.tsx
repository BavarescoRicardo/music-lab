"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAudioCapture } from "@/hooks/useAudioCapture";
import { useExecucaoSocket } from "@/hooks/useExecucaoSocket";

export default function ExecucaoPage({
  params,
}: {
  params: Promise<{ sessaoId: string }>;
}) {
  const { sessaoId } = use(params);
  const router = useRouter();

  const {
    conectado,
    erro: erroSocket,
    ultimoFeedback,
    enviarNotaTocada,
  } = useExecucaoSocket(Number(sessaoId));

  const {
    estaCapturando,
    erro: erroCaptura,
    ultimaNotaEstabilizada,
    iniciarCaptura,
    pararCaptura,
  } = useAudioCapture({ onNotaEstabilizada: enviarNotaTocada });

  // Solicita o microfone assim que a tela abre. Se a permissão for negada,
  // erroCaptura é exibido abaixo, mas a tela não trava (spec: "não trava a
  // tela"). iniciarCaptura/pararCaptura são estáveis (useCallback com deps
  // fixas), então este efeito roda só uma vez, por montagem/desmontagem.
  useEffect(() => {
    void iniciarCaptura();
    return () => {
      pararCaptura();
    };
  }, [iniciarCaptura, pararCaptura]);

  const finalizar = () => {
    pararCaptura();
    router.push(`/sessoes/${sessaoId}/relatorio`);
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Execução #{sessaoId}</h1>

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
        className="flex h-12 w-full items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
      >
        Finalizar
      </button>
    </main>
  );
}
