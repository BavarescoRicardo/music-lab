// Cálculo do índice da NotaEsperada "atual" dado um tempo de música (ms) —
// compartilhado entre CifraViewer, TabStaff e useNotaBlip, que antes tinham
// cada um sua própria cópia idêntica desta função. Extraído nesta sessão
// (ver spec/plano-ajustes-2026-08-24.md) ao introduzir useNotaBlip, que
// precisava da mesma lógica de janela para saber quando a nota esperada
// mudou.
import type { NotaEsperada } from "./types";

/**
 * Encontra o índice da nota cuja janela [timestampMs, timestampMs+duracaoMs)
 * contém `tempoMs`, avançando um cursor monotônico (`tempoMs` só cresce
 * durante a execução, então não há necessidade de buscar pra trás). Retorna
 * -1 quando `tempoMs` cai num intervalo entre notas (nenhuma nota "ativa"
 * nesse instante).
 */
export function calcularIndiceAtual(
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
