"use client";

// Mostra a cifra/tablatura COMPLETA (lista ordenada de NotaEsperada) rolando
// em sincronia com o tempo decorrido (fornecido pelo metrônomo, ver
// hooks/useMetronomo.ts) — resolve o pedido de "mostrar cifra ou tablatura
// completa e ir acompanhando conforme decorrer a música" em vez de só
// exibir a última nota tocada.
//
// TABLATURA mostra posição no braço (corda/casa), calculada no backend
// (TablaturaService) a partir da frequência da nota + afinação do
// instrumento — vem em nota.corda/nota.casa. Instrumento sem afinação
// conhecida no backend não recebe corda/casa; nesse caso cai no fallback
// abaixo e mostra o nome da nota mesmo em modo tablatura, em vez de quebrar.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Cifra, FormatoCifra, NotaEsperada } from "@/lib/types";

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

/** TABLATURA com corda/casa calculados (backend) mostra posição no braço; sem eles (instrumento sem afinação conhecida) cai pro nome da nota, igual CIFRA. */
function formatarNota(nota: NotaEsperada, formato: FormatoCifra): string {
  if (formato === "TABLATURA" && nota.corda !== undefined && nota.casa !== undefined) {
    return nota.casa === 0
      ? `${nota.corda}ª corda · solta`
      : `${nota.corda}ª corda · casa ${nota.casa}`;
  }
  return nota.nota;
}

const NotaRow = memo(function NotaRow({
  nota,
  formato,
  estado,
  linhaRef,
}: {
  nota: NotaEsperada;
  formato: FormatoCifra;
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
      <span>{formatarNota(nota, formato)}</span>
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
            formato={cifra.formato}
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
