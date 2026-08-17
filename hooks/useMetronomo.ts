"use client";

// Metrônomo sintetizado via Web Audio API — substitui a "faixa de áudio real"
// prevista no spec original (spec/spec-frontend.md, seção "Sincronização
// Faixa de Áudio × Cifra"), já que o backend não expõe nenhum endpoint para
// servir o arquivo de áudio (Faixa.caminhoAudio existe no banco, sem
// controller). O clique é o relógio único de sincronismo da tela de
// execução: nunca setInterval, sempre derivado de audioContext.currentTime
// (monotônico, sem drift) — mesmo princípio do spec ("tempo da música = fonte
// única de verdade").
import { useCallback, useEffect, useRef, useState } from "react";

/** Duração do clique sintetizado, em segundos — curto/percussivo para minimizar a chance de ser captado como nota pelo microfone (useAudioCapture desliga echoCancellation). */
const DURACAO_CLICK_SEG = 0.05;
/** Frequência do clique sintetizado, em Hz. */
const FREQUENCIA_CLICK_HZ = 1000;
/** Quão à frente do tempo atual do AudioContext os cliques são agendados — absorve variações na cadência do loop de rAF que alimenta o agendador. */
const LOOKAHEAD_SEG = 0.1;

export interface UseMetronomoResult {
  /** true enquanto o metrônomo está tocando (para UI do botão play/pause). */
  tocando: boolean;
  /** Inicia (ou retoma) o metrônomo. Precisa ser chamado a partir de um gesto do usuário (clique) — autoplay policy do browser bloqueia AudioContext sem isso. */
  iniciar: () => void;
  /** Pausa o metrônomo, preservando a posição decorrida. */
  parar: () => void;
  /**
   * Tempo decorrido desde o início da prática, em ms, relativo (não epoch) —
   * mesma unidade de NotaEsperada.timestampMs. Getter estável (refs, não
   * useState) para ser chamado a cada frame de requestAnimationFrame sem
   * causar re-render.
   */
  obterTempoMs: () => number;
}

export function useMetronomo(bpm: number): UseMetronomoResult {
  const [tocando, setTocando] = useState(false);

  // Mesmo padrão de onNotaEstabilizadaRef em useAudioCapture.ts: guarda o bpm
  // atual sem entrar nas deps de iniciar/tick, atualizado em efeito (não
  // durante o render).
  const bpmRef = useRef(bpm);
  useEffect(() => {
    bpmRef.current = bpm;
  });

  const audioContextRef = useRef<AudioContext | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Tempo decorrido acumulado de segmentos de reprodução anteriores (ms).
  const tempoAcumuladoMsRef = useRef(0);
  // audioContext.currentTime (segundos) em que o segmento de reprodução atual
  // começou; null enquanto pausado.
  const tempoInicioSegmentoRef = useRef<number | null>(null);
  // Próximo instante (audioContext.currentTime, segundos) em que um clique
  // deve ser agendado.
  const proximoClickTempoRef = useRef(0);

  const obterTempoMs = useCallback((): number => {
    const ctx = audioContextRef.current;
    if (tempoInicioSegmentoRef.current === null || !ctx) {
      return tempoAcumuladoMsRef.current;
    }
    return (
      tempoAcumuladoMsRef.current +
      (ctx.currentTime - tempoInicioSegmentoRef.current) * 1000
    );
  }, []);

  const agendarClick = useCallback((ctx: AudioContext, tempoAudio: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = FREQUENCIA_CLICK_HZ;

    gain.gain.setValueAtTime(0, tempoAudio);
    gain.gain.linearRampToValueAtTime(0.5, tempoAudio + 0.001);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      tempoAudio + DURACAO_CLICK_SEG,
    );

    osc.connect(gain).connect(ctx.destination);
    osc.start(tempoAudio);
    osc.stop(tempoAudio + DURACAO_CLICK_SEG + 0.01);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }, []);

  // A recursão do scheduler (tick reagenda a si mesmo via rAF) passa por um
  // ref em vez de referenciar a const diretamente — evita se auto-referenciar
  // antes de estar totalmente declarada e mantém a chamada recursiva sempre
  // apontando para a versão mais atual. Atribuído em efeito (não durante o
  // render, ver regra react-hooks/refs); o corpo só lê refs em tempo de
  // chamada, então basta definir uma vez (agendarClick é estável).
  const tickRef = useRef<() => void>(() => {});
  useEffect(() => {
    tickRef.current = () => {
      const ctx = audioContextRef.current;
      if (ctx && tempoInicioSegmentoRef.current !== null) {
        const intervaloBeatSeg = 60 / bpmRef.current;

        // Se a aba ficou em segundo plano e o loop de rAF foi pausado, evita
        // uma rajada de cliques "atrasados" ao voltar — pula direto para o
        // próximo beat à frente do tempo atual.
        if (
          proximoClickTempoRef.current <
          ctx.currentTime - intervaloBeatSeg
        ) {
          const beatsAtrasados = Math.floor(
            (ctx.currentTime - proximoClickTempoRef.current) /
              intervaloBeatSeg,
          );
          proximoClickTempoRef.current += beatsAtrasados * intervaloBeatSeg;
        }

        while (
          proximoClickTempoRef.current <
          ctx.currentTime + LOOKAHEAD_SEG
        ) {
          agendarClick(ctx, proximoClickTempoRef.current);
          proximoClickTempoRef.current += intervaloBeatSeg;
        }
      }

      rafIdRef.current = requestAnimationFrame(() => tickRef.current());
    };
  }, [agendarClick]);

  const iniciar = useCallback(() => {
    if (tempoInicioSegmentoRef.current !== null) return; // já tocando

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    const ctx = audioContextRef.current;
    // Precisa ser chamado de forma síncrona dentro do gesto de clique do
    // usuário para satisfazer a autoplay policy do browser.
    void ctx.resume();

    tempoInicioSegmentoRef.current = ctx.currentTime;
    proximoClickTempoRef.current = ctx.currentTime;

    rafIdRef.current = requestAnimationFrame(() => tickRef.current());
    setTocando(true);
  }, []);

  const parar = useCallback(() => {
    if (tempoInicioSegmentoRef.current === null) return; // já pausado

    tempoAcumuladoMsRef.current = obterTempoMs();
    tempoInicioSegmentoRef.current = null;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    void audioContextRef.current?.suspend();

    setTocando(false);
  }, [obterTempoMs]);

  // Garante que o AudioContext seja liberado se o componente desmontar sem
  // chamar parar() explicitamente — mesmo padrão de useAudioCapture.ts.
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (
        audioContextRef.current &&
        audioContextRef.current.state !== "closed"
      ) {
        void audioContextRef.current.close();
      }
    };
  }, []);

  return { tocando, iniciar, parar, obterTempoMs };
}
