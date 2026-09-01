"use client";

// Captura e processamento de áudio no client (spec/spec-frontend.md, seção
// "Captura e Processamento de Áudio no Client"). Detecção de pitch roda 100%
// no client via AudioWorklet — nenhum áudio bruto é enviado ao backend.
//
// Ao estabilizar uma nota, chama onNotaEstabilizada (passo 6 do spec) — a
// tela de execução passa enviarNotaTocada do useExecucaoSocket ali.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  frequenciaParaNota,
  type FaixaFrequencia,
  type NotaDetectada,
} from "@/lib/pitch";

// Prefixado com NEXT_PUBLIC_BASE_PATH (ver next.config.ts) — necessário no
// build do GitHub Pages, onde o app é servido sob /music-lab/app/ e não na
// raiz do domínio; addModule() exige uma URL literal, então não se
// beneficia do prefixo automático que next/link/useRouter aplicam.
const CAMINHO_WORKLET = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/worklets/pitch-processor.worklet.js`;
const NOME_PROCESSOR = "pitch-processor";

/** Nº de leituras consecutivas da mesma nota, acima do limiar de clareza, para considerá-la "tocada". */
const LEITURAS_PARA_ESTABILIZAR = 4;
/** Clareza mínima (0 a 1) retornada pelo pitchy para a leitura ser considerada válida. */
const LIMIAR_CLAREZA = 0.9;

interface MensagemPitchWorklet {
  frequenciaHz: number;
  clareza: number;
}

/**
 * Evento de nota estabilizada — contrato interno deste hook, não um DTO do
 * backend (por isso não vive em lib/types.ts). Não inclui timestampMs: quem
 * escuta este callback é responsável por anexar um timestamp relativo ao
 * início da prática (ex: hooks/useMetronomo.ts obterTempoMs()) antes de
 * enviar ao WebSocket — NotaEsperada.timestampMs do backend é relativo à
 * música, não um epoch absoluto como Date.now().
 */
export interface NotaEstabilizadaEvento {
  nota: string;
  frequenciaHz: number;
}

export interface UseAudioCaptureOptions {
  /** Chamado quando uma nota estabiliza (mesma nota por N leituras consecutivas com clareza suficiente). */
  onNotaEstabilizada?: (evento: NotaEstabilizadaEvento) => void;
  /**
   * Faixa de frequência do instrumento selecionado (`Instrumento.frequenciaMinHz/MaxHz`).
   * Usada para corrigir erro de oitava do detector de pitch (ver `lib/pitch.ts#normalizarOitava`)
   * — sem ela, uma leitura travada num harmônico (ex: 4x a frequência real)
   * nomeia e envia a nota errada (sintoma: "C8" no lugar de "C4").
   */
  faixaFrequencia?: FaixaFrequencia;
}

export interface UseAudioCaptureResult {
  /** Indica se a captura de áudio está ativa. */
  estaCapturando: boolean;
  /** Mensagem de erro amigável, se a captura falhar (ex: permissão de microfone negada). */
  erro: string | null;
  /** Última nota estabilizada (mesma nota repetida por N leituras consecutivas com clareza suficiente). */
  ultimaNotaEstabilizada: NotaDetectada | null;
  iniciarCaptura: () => Promise<void>;
  pararCaptura: () => void;
}

export function useAudioCapture(
  options: UseAudioCaptureOptions = {},
): UseAudioCaptureResult {
  const [estaCapturando, setEstaCapturando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimaNotaEstabilizada, setUltimaNotaEstabilizada] =
    useState<NotaDetectada | null>(null);

  // Guarda a versão mais recente do callback sem entrar nas deps de
  // iniciarCaptura — evita recriar o AudioContext/worklet a cada render só
  // porque o chamador passou uma nova closure. Atualizado em efeito (não
  // durante o render) por causa da regra react-hooks/refs.
  const onNotaEstabilizadaRef = useRef(options.onNotaEstabilizada);
  useEffect(() => {
    onNotaEstabilizadaRef.current = options.onNotaEstabilizada;
  });

  // Mesmo padrão do ref acima — evita recriar o worklet só porque o
  // instrumento selecionado mudou de referência de objeto entre renders.
  const faixaFrequenciaRef = useRef(options.faixaFrequencia);
  useEffect(() => {
    faixaFrequenciaRef.current = options.faixaFrequencia;
  });

  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);

  // Estado da lógica de estabilização — não precisa disparar re-render.
  const notaCandidataRef = useRef<string | null>(null);
  const contagemCandidataRef = useRef(0);
  const notaEstabilizadaRef = useRef<string | null>(null);

  const pararCaptura = useCallback(() => {
    workletNodeRef.current?.port.close();
    workletNodeRef.current?.disconnect();
    workletNodeRef.current = null;

    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      void audioContextRef.current.close();
    }
    audioContextRef.current = null;

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;

    notaCandidataRef.current = null;
    contagemCandidataRef.current = 0;
    notaEstabilizadaRef.current = null;

    setEstaCapturando(false);
  }, []);

  const iniciarCaptura = useCallback(async () => {
    setErro(null);

    try {
      // echoCancellation/noiseSuppression do browser distorcem a leitura de
      // pitch, então precisam ficar desligados.
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false },
      });
      mediaStreamRef.current = mediaStream;

      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      await audioContext.audioWorklet.addModule(CAMINHO_WORKLET);

      const sourceNode = audioContext.createMediaStreamSource(mediaStream);
      const workletNode = new AudioWorkletNode(audioContext, NOME_PROCESSOR);
      workletNodeRef.current = workletNode;

      workletNode.port.onmessage = (event: MessageEvent) => {
        const { frequenciaHz, clareza } = event.data as MensagemPitchWorklet;

        if (!frequenciaHz || clareza < LIMIAR_CLAREZA) {
          notaCandidataRef.current = null;
          contagemCandidataRef.current = 0;
          return;
        }

        const nota = frequenciaParaNota(frequenciaHz, faixaFrequenciaRef.current);

        if (nota.nome === notaCandidataRef.current) {
          contagemCandidataRef.current += 1;
        } else {
          notaCandidataRef.current = nota.nome;
          contagemCandidataRef.current = 1;
        }

        const estabilizou =
          contagemCandidataRef.current >= LEITURAS_PARA_ESTABILIZAR;
        const mudouDaUltimaEstabilizada =
          nota.nome !== notaEstabilizadaRef.current;

        if (estabilizou && mudouDaUltimaEstabilizada) {
          notaEstabilizadaRef.current = nota.nome;
          setUltimaNotaEstabilizada(nota);

          // Envia a frequência já corrigida de oitava (não a bruta do
          // detector) — senão o desvio em cents calculado no backend herda o
          // mesmo erro de oitava que a correção resolveu no nome da nota.
          onNotaEstabilizadaRef.current?.({
            nota: nota.nome,
            frequenciaHz: nota.frequenciaHzCorrigida,
          });
        }
      };

      sourceNode.connect(workletNode);

      setEstaCapturando(true);
    } catch (erroCaptura) {
      pararCaptura();
      setErro(
        erroCaptura instanceof Error
          ? erroCaptura.message
          : "Não foi possível acessar o microfone.",
      );
    }
  }, [pararCaptura]);

  // Garante que o microfone seja liberado se o componente desmontar sem
  // chamar pararCaptura() explicitamente.
  useEffect(() => {
    return () => {
      pararCaptura();
    };
  }, [pararCaptura]);

  return {
    estaCapturando,
    erro,
    ultimaNotaEstabilizada,
    iniciarCaptura,
    pararCaptura,
  };
}
