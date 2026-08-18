"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Cifra, NotaEsperada } from "@/lib/types";

export interface TabStaffProps {
  cifra: Cifra;
  /** Getter estável (ver useMetronomo) — lido a cada frame, não via prop reativa. */
  obterTempoMs: () => number;
  tocando: boolean;
}

const PX_POR_MS = 0.08; 
const ALTURA_ENTRE_CORDAS = 28;
const PADDING_VERTICAL = 20;
const PADDING_FINAL = 200;

const NUM_CORDAS_POR_INSTRUMENTO: Record<string, number> = {
  violao: 6,
  guitarra: 6,
  baixo: 4,
  contrabaixo: 4,
  ukulele: 4,
};

function normalizar(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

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

const NotaBadge = memo(function NotaBadge({
  nota,
  y,
  ativa,
}: {
  nota: NotaEsperada;
  y: number;
  ativa: boolean;
}) {
  const x = nota.timestampMs * PX_POR_MS;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x={-11}
        y={-11}
        width={22}
        height={22}
        rx={5}
        strokeWidth={1}
        className={
          ativa
            ? "fill-emerald-500 stroke-emerald-600 dark:stroke-emerald-400"
            : "fill-background stroke-black/20 dark:stroke-white/25"
        }
      />
      <text
        textAnchor="middle"
        dominantBaseline="central"
        className={
          ativa
            ? "fill-white text-[11px] font-semibold"
            : "fill-foreground text-[11px] font-medium"
        }
      >
        {nota.casa}
      </text>
    </g>
  );
});

export function TabStaff({ cifra, obterTempoMs, tocando }: TabStaffProps) {
  const notas = useMemo(
    () => [...cifra.notas].sort((a, b) => a.ordem - b.ordem),
    [cifra.notas],
  );

  const numCordas = Math.max(
    NUM_CORDAS_POR_INSTRUMENTO[normalizar(cifra.instrumento)] ?? 6,
    ...notas.map((n) => n.corda ?? 0),
  );

  const duracaoTotalMs = notas.reduce(
    (max, n) => Math.max(max, n.timestampMs + n.duracaoMs),
    0,
  );
  const largura = duracaoTotalMs * PX_POR_MS + PADDING_FINAL;
  const altura = PADDING_VERTICAL * 2 + (numCordas - 1) * ALTURA_ENTRE_CORDAS;
  const yDaCorda = (corda: number) =>
    PADDING_VERTICAL + (corda - 1) * ALTURA_ENTRE_CORDAS;

  const [indiceAtual, setIndiceAtual] = useState(-1);
  const indiceAtualRef = useRef(-1);
  const cursorRef = useRef(0);
  const [tempoAtualMs, setTempoAtualMs] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId: number;

    const tick = () => {
      const tempoMs = tocando ? obterTempoMs() : 0;
      setTempoAtualMs(tempoMs);

      const novoIndice = calcularIndiceAtual(notas, tempoMs, cursorRef);
      if (novoIndice !== indiceAtualRef.current) {
        indiceAtualRef.current = novoIndice;
        setIndiceAtual(novoIndice);
      }

      const container = containerRef.current;
      if (container && tocando) {
        const playheadX = tempoMs * PX_POR_MS;
        container.scrollLeft = Math.max(0, playheadX - container.clientWidth * 0.3);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [notas, tocando, obterTempoMs]);

  const playheadX = tempoAtualMs * PX_POR_MS;

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <h2 className="text-sm font-medium text-zinc-500">
        Tablatura · {cifra.instrumento}
      </h2>

      <div ref={containerRef} className="overflow-x-auto">
        <svg
          width={largura}
          height={altura}
          className="block"
          role="img"
          aria-label={`Tablatura de ${cifra.instrumento}`}
        >
          {Array.from({ length: numCordas }, (_, i) => i + 1).map((corda) => (
            <line
              key={corda}
              x1={0}
              y1={yDaCorda(corda)}
              x2={largura}
              y2={yDaCorda(corda)}
              strokeWidth={1}
              className="stroke-black/15 dark:stroke-white/20"
            />
          ))}

          <line
            x1={playheadX}
            y1={0}
            x2={playheadX}
            y2={altura}
            strokeWidth={2}
            className="stroke-emerald-500 dark:stroke-emerald-400"
          />

          {notas.map((nota, index) =>
            nota.corda !== undefined && nota.casa !== undefined ? (
              <NotaBadge
                key={`${nota.ordem}-${nota.timestampMs}`}
                nota={nota}
                y={yDaCorda(nota.corda)}
                ativa={index === indiceAtual}
              />
            ) : null,
          )}
        </svg>
      </div>
    </section>
  );
}
