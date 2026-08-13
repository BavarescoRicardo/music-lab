// AudioWorkletProcessor: acumula samples em buffer e roda pitchy (McLeod
// Pitch Method) a cada janela (~2048 samples), postando frequência + clareza
// de volta para a thread principal (spec/spec-frontend.md, seção "Captura e
// Processamento de Áudio no Client", passo 3).
//
// Roda na AudioWorkletGlobalScope, isolada da main thread — nunca usar
// ScriptProcessorNode (deprecated, roda na main thread e causa jank).
//
// Este arquivo é compilado separadamente (ver scripts/build-worklet.mjs) para
// um bundle estático em public/worklets/, já que o bundler do Next.js
// (Turbopack) ainda não resolve `import.meta.url` para AudioWorklets.
import { PitchDetector } from "pitchy";

// Tipos mínimos da AudioWorkletGlobalScope (não incluídos em lib.dom.d.ts).
// Declarados localmente (sem `declare global`) para não vazar para o resto
// do app — este arquivo é compilado isoladamente, então isso é só para o
// editor/type-check reconhecerem o código.
declare const sampleRate: number;

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new (
    options?: AudioWorkletNodeOptions,
  ) => AudioWorkletProcessor,
): void;

const TAMANHO_JANELA = 2048;

class PitchProcessor extends AudioWorkletProcessor {
  private readonly buffer = new Float32Array(TAMANHO_JANELA);
  private readonly detector = PitchDetector.forFloat32Array(TAMANHO_JANELA);
  private tamanhoPreenchido = 0;

  process(inputs: Float32Array[][]): boolean {
    const canalEntrada = inputs[0]?.[0];
    if (!canalEntrada) {
      // Sem sinal de entrada ainda (ex: microfone não conectado) — mantém o
      // processor vivo e aguarda o próximo bloco.
      return true;
    }

    for (let i = 0; i < canalEntrada.length; i++) {
      this.buffer[this.tamanhoPreenchido] = canalEntrada[i];
      this.tamanhoPreenchido++;

      if (this.tamanhoPreenchido === TAMANHO_JANELA) {
        const [frequenciaHz, clareza] = this.detector.findPitch(
          this.buffer,
          sampleRate,
        );
        this.port.postMessage({ frequenciaHz, clareza });
        this.tamanhoPreenchido = 0;
      }
    }

    return true;
  }
}

registerProcessor("pitch-processor", PitchProcessor);
