"use client";

// Mostra a cifra/tablatura COMPLETA (lista ordenada de NotaEsperada) rolando
// em sincronia com o tempo decorrido (fornecido pelo metrônomo, ver
// hooks/useMetronomo.ts) — resolve o pedido de "mostrar cifra ou tablatura
// completa e ir acompanhando conforme decorrer a música" em vez de só
// exibir a última nota tocada.
//
// CIFRA e TABLATURA renderizam a mesma lista de notas (o backend só guarda
// o nome da nota, sem casa/corda) — só o rótulo do cabeçalho muda.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Cifra, NotaEsperada } from "@/lib/types";

export interface CifraViewerProps {
  cifra: Cifra;
  /** Getter estável (ver useMetronomo) — lido a cada frame, não via prop reativa. */
  obterTempoMs: () => number;
  tocando: boolean;
}

type EstadoNota = "past" | "current" | "upcoming";

function formatarTempo(ms: number): string {
  const totalSegundos = Math.floor(ms / 1000);
  const minutos = Math.floor(totalSegundos / 60);
  const segundos = totalSegundos % 60;
  return `${minutos}:${segundos.toString().padStart(2, "0")}`;
}

/** Encontra o índice da nota cuja janela [timestampMs, timestampMs+duracaoMs) contém tempoMs, avançando um cursor monotônico (tempoMs só cresce durante a execução). */
function calcularIndiceAtual(
  notas: NotaEsperada[],
  tempoMs: number,
  cursorRef: React.RefObject<number>,
): number {
  let i = cursorRef.current;
  while (i < notas.length - 1 && notas[i + 1].timestampMs <= tempoMs) {
    i++;
  }
  cursorRef.current = i;

  const nota = notas[i];
  const dentroDaJanela =
    nota !== undefined &&
    tempoMs >= nota.timestampMs &&
    tempoMs < nota.timestampMs + nota.duracaoMs;

  return dentroDaJanela ? i : -1;
}

const NotaRow = memo(function NotaRow({
  nota,
  estado,
  linhaRef,
}: {
  nota: NotaEsperada;
  estado: EstadoNota;
  linhaRef: (el: HTMLLIElement | null) => void;
}) {
  const estiloEstado =
    estado === "past"
      ? "text-zinc-400 line-through dark:text-zinc-600"
      : estado === "current"
        ? "bg-emerald-100 font-semibold ring-1 ring-emerald-400 dark:bg-emerald-900/40 dark:ring-emerald-500"
        : "text-zinc-700 dark:text-zinc-300";

  return (
    <li
      ref={linhaRef}
      className={`flex items-center justify-between rounded px-3 py-1.5 text-sm transition-colors ${estiloEstado}`}
    >
      <span>{nota.nota}</span>
      <span className="text-xs text-zinc-500 dark:text-zinc-500">
        {formatarTempo(nota.timestampMs)}
      </span>
    </li>
  );
});

export function CifraViewer({ cifra, obterTempoMs, tocando }: CifraViewerProps) {
  // Defensivo: o backend já garante a ordem, mas não custa não confiar cegamente.
  const notas = useMemo(
    () => [...cifra.notas].sort((a, b) => a.ordem - b.ordem),
    [cifra.notas],
  );

  const [indiceAtual, setIndiceAtual] = useState(-1);
  const indiceAtualRef = useRef(-1);
  const cursorRef = useRef(0);

  const containerRef = useRef<HTMLUListElement>(null);
  const linhasRef = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    let rafId: number;

    const tick = () => {
      const tempoMs = tocando ? obterTempoMs() : 0;
      const novoIndice = calcularIndiceAtual(notas, tempoMs, cursorRef);
      if (novoIndice !== indiceAtualRef.current) {
        indiceAtualRef.current = novoIndice;
        setIndiceAtual(novoIndice);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [notas, tocando, obterTempoMs]);

  useEffect(() => {
    if (indiceAtual < 0) return;
    linhasRef.current[indiceAtual]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [indiceAtual]);

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <h2 className="text-sm font-medium text-zinc-500">
        {cifra.formato === "TABLATURA" ? "Tablatura" : "Cifra"} ·{" "}
        {cifra.instrumento}
      </h2>

      <ul
        ref={containerRef}
        className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto"
      >
        {notas.map((nota, index) => (
          <NotaRow
            key={`${nota.ordem}-${nota.timestampMs}`}
            nota={nota}
            estado={
              index < indiceAtual
                ? "past"
                : index === indiceAtual
                  ? "current"
                  : "upcoming"
            }
            linhaRef={(el) => {
              linhasRef.current[index] = el;
            }}
          />
        ))}
      </ul>
    </section>
  );
}
