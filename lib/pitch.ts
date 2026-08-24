// Conversão de frequência (Hz) para nota musical, e cálculo auxiliar de
// desvio em cents (spec/spec-frontend.md, seção "Captura e Processamento de
// Áudio no Client", passo 4). Usado por useAudioCapture e, futuramente, pelo
// AfinadorIndicator.

const NOMES_NOTAS = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const FREQUENCIA_REFERENCIA_HZ = 440; // A4
const MIDI_REFERENCIA = 69; // número MIDI de A4

export interface FaixaFrequencia {
  frequenciaMinHz: number;
  frequenciaMaxHz: number;
}

/** Nº máximo de oitavas a dobrar/dividir ao normalizar — cobre com folga o erro de harmônico mais comum do McLeod/YIN (2x, 4x a frequência real), sem risco de loop longo em faixas mal configuradas. */
const MAX_OITAVAS_NORMALIZACAO = 6;

export interface NotaDetectada {
  /** Nome da nota com oitava, ex: "D4". */
  nome: string;
  /** Nome da nota sem oitava, ex: "D". */
  notaBase: string;
  oitava: number;
  /** Desvio em cents em relação ao pitch exato da nota mais próxima (-50 a +50). */
  desvioCents: number;
  /**
   * Frequência efetivamente usada para nomear a nota — igual a
   * `frequenciaHz` de entrada quando nenhuma `faixa` é informada, ou já
   * dobrada/dividida por 2 (correção de oitava) quando informada. Repassar
   * este valor (não o Hz cru do detector) para o backend, senão o desvio em
   * cents reportado herda o mesmo erro de oitava que a correção resolveu no
   * nome da nota (ver spec/plano-ajustes-2026-08-24.md).
   */
  frequenciaHzCorrigida: number;
}

/**
 * Corrige o erro de oitava clássico de detectores de pitch por autocorrelação
 * (McLeod/YIN, usados via `pitchy` no worklet): eles ocasionalmente travam
 * num harmônico (2x, 4x) ou subharmônico (0.5x, 0.25x) da frequência real,
 * gerando leituras como "C8" quando o instrumentista tocou "C4" — sintoma
 * batido no print de bug (desvio de 4800 cents = 4 oitavas). Dobra/divide a
 * frequência por 2 até ela caber na faixa conhecida do instrumento
 * (`Instrumento.frequenciaMinHz/MaxHz`, já expostos pelo backend). Sem faixa
 * informada, retorna a frequência como veio (comportamento anterior).
 */
function normalizarOitava(
  frequenciaHz: number,
  faixa?: FaixaFrequencia,
): number {
  if (!faixa) return frequenciaHz;

  let f = frequenciaHz;
  for (let i = 0; f > faixa.frequenciaMaxHz && i < MAX_OITAVAS_NORMALIZACAO; i++) {
    f /= 2;
  }
  for (let i = 0; f < faixa.frequenciaMinHz && i < MAX_OITAVAS_NORMALIZACAO; i++) {
    f *= 2;
  }
  return f;
}

/**
 * Converte uma frequência em Hz para a nota musical mais próxima (ex: 293.66
 * -> "D4"). `faixa` é opcional (ex: instrumento ainda não selecionado) — sem
 * ela, nenhuma correção de oitava é aplicada.
 */
export function frequenciaParaNota(
  frequenciaHz: number,
  faixa?: FaixaFrequencia,
): NotaDetectada {
  const frequenciaHzCorrigida = normalizarOitava(frequenciaHz, faixa);

  const numeroMidi =
    MIDI_REFERENCIA +
    12 * Math.log2(frequenciaHzCorrigida / FREQUENCIA_REFERENCIA_HZ);
  const numeroMidiArredondado = Math.round(numeroMidi);

  const notaBase = NOMES_NOTAS[((numeroMidiArredondado % 12) + 12) % 12];
  const oitava = Math.floor(numeroMidiArredondado / 12) - 1;
  const desvioCents = (numeroMidi - numeroMidiArredondado) * 100;

  return {
    nome: `${notaBase}${oitava}`,
    notaBase,
    oitava,
    desvioCents,
    frequenciaHzCorrigida,
  };
}
