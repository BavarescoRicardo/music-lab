import { classificarLinha } from "@/lib/cifraTexto";
import type { CifraTexto } from "@/lib/types";

export interface LetraViewerProps {
  cifraTexto: CifraTexto;
}

// Estilo de cada linha por classificação — só cor/peso, nunca espaçamento
// (o alinhamento acorde↔palavra vem das colunas de espaço do texto cru).
const ESTILO_LINHA: Record<string, string> = {
  secao: "mt-4 font-semibold text-zinc-500 dark:text-zinc-400 first:mt-0",
  acordes: "font-semibold text-emerald-700 dark:text-emerald-400",
  letra: "text-zinc-800 dark:text-zinc-200",
  vazia: "h-4",
};

/**
 * Renderiza `CifraTexto.conteudo` (acordes + letra em texto cru, alinhados
 * por espaço) preservando o layout original — fonte monoespaçada e
 * `whitespace-pre` para não colapsar os espaços que posicionam cada acorde
 * em cima da palavra correspondente. Ver lib/cifraTexto.ts.
 */
export function LetraViewer({ cifraTexto }: LetraViewerProps) {
  const linhas = cifraTexto.conteudo.split("\n");

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <h2 className="text-sm font-medium text-zinc-500">Letra e acordes</h2>

      <pre className="overflow-x-auto whitespace-pre font-mono text-sm leading-relaxed">
        {linhas.map((linha, index) => (
          <div
            key={index}
            className={ESTILO_LINHA[classificarLinha(linha)]}
          >
            {linha.length > 0 ? linha : " "}
          </div>
        ))}
      </pre>

      {cifraTexto.acordes.length > 0 && (
        <p className="text-xs text-zinc-500 dark:text-zinc-500">
          Acordes: {cifraTexto.acordes.join(" · ")}
        </p>
      )}
    </section>
  );
}
