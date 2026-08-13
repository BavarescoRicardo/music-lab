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

export interface NotaDetectada {
  /** Nome da nota com oitava, ex: "D4". */
  nome: string;
  /** Nome da nota sem oitava, ex: "D". */
  notaBase: string;
  oitava: number;
  /** Desvio em cents em relação ao pitch exato da nota mais próxima (-50 a +50). */
  desvioCents: number;
}

/** Converte uma frequência em Hz para a nota musical mais próxima (ex: 293.66 -> "D4"). */
export function frequenciaParaNota(frequenciaHz: number): NotaDetectada {
  const numeroMidi =
    MIDI_REFERENCIA + 12 * Math.log2(frequenciaHz / FREQUENCIA_REFERENCIA_HZ);
  const numeroMidiArredondado = Math.round(numeroMidi);

  const notaBase = NOMES_NOTAS[((numeroMidiArredondado % 12) + 12) % 12];
  const oitava = Math.floor(numeroMidiArredondado / 12) - 1;
  const desvioCents = (numeroMidi - numeroMidiArredondado) * 100;

  return {
    nome: `${notaBase}${oitava}`,
    notaBase,
    oitava,
    desvioCents,
  };
}
