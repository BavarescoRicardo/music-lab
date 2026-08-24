"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { classificarLinha } from "@/lib/cifraTexto";
import type { CifraTexto } from "@/lib/types";

export interface LetraViewerProps {
  cifraTexto: CifraTexto;
  /**
   * Quando informado junto com `tocando`, ativa o acompanhamento
   * sincronizado à prática: o trecho de letra/acordes correspondente ao
   * tempo atual fica em negrito/destacado, trechos já passados ficam
   * esmaecidos, com auto-scroll — mesmo padrão de `CifraViewer`/`TabStaff`
   * (lê `obterTempoMs()` a cada `requestAnimationFrame`, nunca `setInterval`).
   * Sem esses props, renderiza estático (uso em `/musicas/[id]/configurar`).
   */
  obterTempoMs?: () => number;
  tocando?: boolean;
  /**
   * Duração de referência (ms) para distribuir os trechos de letra/acordes
   * ao longo do tempo. **Não há timestamp por linha no backend** — `CifraTexto`
   * é só texto cru, sem vínculo com `NotaEsperada`/tempo de música. A posição
   * de cada trecho é estimada proporcionalmente (trecho N em
   * N/totalTrechos * duracaoMs) — acompanha o andamento da música, não é
   * sincronia exata palavra-a-palavra. Sem valor (ou 0), acompanhamento fica
   * desativado mesmo com `obterTempoMs`/`tocando` informados.
   */
  duracaoMs?: number;
}

// Estilo de cada linha por classificação — só cor/peso, nunca espaçamento
// (o alinhamento acorde↔palavra vem das colunas de espaço do texto cru).
const ESTILO_LINHA: Record<string, string> = {
  secao: "mt-4 font-semibold text-zinc-500 dark:text-zinc-400 first:mt-0",
  acordes: "font-semibold text-emerald-700 dark:text-emerald-400",
  letra: "text-zinc-800 dark:text-zinc-200",
  vazia: "h-4",
};

interface Trecho {
  linhaInicio: number;
  linhaFim: number;
}

/**
 * Agrupa linhas em "trechos" acompanháveis: um par acorde+letra adjacente
 * vira um trecho só (lidos juntos), linha de letra/acordes isolada vira
 * trecho próprio; linhas de seção/vazias ficam de fora da linha do tempo
 * (sempre exibidas, nunca destacadas/contadas na distribuição proporcional).
 */
function agruparTrechos(linhas: string[]): Trecho[] {
  const trechos: Trecho[] = [];
  for (let i = 0; i < linhas.length; i++) {
    const tipo = classificarLinha(linhas[i]);
    if (tipo === "vazia" || tipo === "secao") continue;

    if (tipo === "acordes" && classificarLinha(linhas[i + 1] ?? "") === "letra") {
      trechos.push({ linhaInicio: i, linhaFim: i + 1 });
      i++; // já consumida como parte deste trecho
    } else {
      trechos.push({ linhaInicio: i, linhaFim: i });
    }
  }
  return trechos;
}

/**
 * Renderiza `CifraTexto.conteudo` (acordes + letra em texto cru, alinhados
 * por espaço) preservando o layout original — fonte monoespaçada e
 * `whitespace-pre` para não colapsar os espaços que posicionam cada acorde
 * em cima da palavra correspondente. Ver lib/cifraTexto.ts.
 */
export function LetraViewer({
  cifraTexto,
  obterTempoMs,
  tocando,
  duracaoMs,
}: LetraViewerProps) {
  const linhas = useMemo(() => cifraTexto.conteudo.split("\n"), [cifraTexto.conteudo]);
  const trechos = useMemo(() => agruparTrechos(linhas), [linhas]);

  // Mapa linha -> índice do trecho (-1 para linhas de seção/vazias, fora da
  // linha do tempo).
  const linhaParaTrecho = useMemo(() => {
    const mapa = new Array<number>(linhas.length).fill(-1);
    trechos.forEach((trecho, indice) => {
      for (let l = trecho.linhaInicio; l <= trecho.linhaFim; l++) mapa[l] = indice;
    });
    return mapa;
  }, [linhas.length, trechos]);

  const sincronizado =
    obterTempoMs !== undefined && tocando !== undefined && (duracaoMs ?? 0) > 0;

  const [trechoAtual, setTrechoAtual] = useState(-1);
  const trechoAtualRef = useRef(-1);
  const linhasRef = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!sincronizado) {
      if (trechoAtualRef.current !== -1) {
        trechoAtualRef.current = -1;
        setTrechoAtual(-1);
      }
      return;
    }

    let rafId: number;

    const tick = () => {
      const tempoMs = tocando ? obterTempoMs!() : 0;
      const fracao = tempoMs / duracaoMs!;
      const novoIndice =
        trechos.length > 0
          ? Math.min(trechos.length - 1, Math.max(0, Math.floor(fracao * trechos.length)))
          : -1;

      if (novoIndice !== trechoAtualRef.current) {
        trechoAtualRef.current = novoIndice;
        setTrechoAtual(novoIndice);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [sincronizado, tocando, obterTempoMs, duracaoMs, trechos]);

  useEffect(() => {
    if (trechoAtual < 0) return;
    const trecho = trechos[trechoAtual];
    if (!trecho) return;
    linhasRef.current[trecho.linhaInicio]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [trechoAtual, trechos]);

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <h2 className="text-sm font-medium text-zinc-500">Letra e acordes</h2>

      <pre
        className={`overflow-x-auto whitespace-pre font-mono text-sm leading-relaxed ${
          sincronizado ? "max-h-80 overflow-y-auto" : ""
        }`}
      >
        {linhas.map((linha, index) => {
          const trechoDaLinha = linhaParaTrecho[index];
          const emAcompanhamento = sincronizado && trechoDaLinha !== -1;
          const estadoDestaque =
            !emAcompanhamento || trechoAtual < 0
              ? "neutro"
              : trechoDaLinha < trechoAtual
                ? "passado"
                : trechoDaLinha === trechoAtual
                  ? "atual"
                  : "futuro";

          return (
            <div
              key={index}
              ref={(el) => {
                linhasRef.current[index] = el;
              }}
              className={`${ESTILO_LINHA[classificarLinha(linha)]} ${
                estadoDestaque === "atual"
                  ? "rounded bg-emerald-100 font-bold dark:bg-emerald-900/40"
                  : estadoDestaque === "passado"
                    ? "opacity-40"
                    : ""
              }`}
            >
              {linha.length > 0 ? linha : " "}
            </div>
          );
        })}
      </pre>

      {cifraTexto.acordes.length > 0 && (
        <p className="text-xs text-zinc-500 dark:text-zinc-500">
          Acordes: {cifraTexto.acordes.join(" · ")}
        </p>
      )}
    </section>
  );
}
