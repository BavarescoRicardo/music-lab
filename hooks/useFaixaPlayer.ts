"use client";

// Player da faixa de áudio real separada pelo backend (ver
// instrument/spec/plano-processamento-sinais-2026-08-21.md) — o
// `useFaixaPlayer.ts` que o spec original previa e que `useMetronomo.ts`
// teve que substituir por síntese porque o backend não expunha o áudio (ver
// spec/spec-frontend.md, seção "Sincronização Faixa de Áudio × Cifra"). Isso
// mudou: `GET /api/musicas/{id}/faixas/{faixaId}/audio` agora serve os bytes
// da faixa já separada.
//
// Expõe exatamente o mesmo formato de `UseMetronomoResult`
// (`tocando`/`iniciar`/`parar`/`obterTempoMs`) de propósito — é o contrato
// que `CifraViewer`/`TabStaff` esperam, então este hook entra no lugar do
// metrônomo sem mudar nada nesses componentes. `obterTempoMs` aqui lê
// `audio.currentTime` (relógio nativo do elemento, monotônico enquanto
// toca), o mesmo princípio de "uma única fonte de tempo" do metrônomo, só
// que a fonte agora é a própria reprodução do áudio em vez do
// `AudioContext` sintetizado.
import { useCallback, useEffect, useRef, useState } from "react";

export interface UseFaixaPlayerResult {
  /** true enquanto o áudio está tocando (para UI do botão play/pause e para os componentes de cifra saberem se devem avançar). */
  tocando: boolean;
  /** true enquanto os metadados do áudio (duração etc.) ainda não carregaram. */
  carregando: boolean;
  erro: string | null;
  /** Duração total do áudio, em ms — 0 enquanto carregando. */
  duracaoMs: number;
  /** Inicia/retoma a reprodução. Precisa ser chamado a partir de um gesto do usuário (autoplay policy do browser), igual useMetronomo. */
  iniciar: () => void;
  /** Pausa a reprodução, preservando a posição. */
  parar: () => void;
  /** Pula para uma posição (ms). */
  buscarParaMs: (ms: number) => void;
  /**
   * Tempo decorrido, em ms — mesmo formato de `useMetronomo.obterTempoMs`
   * (getter estável via ref, chamado a cada frame sem causar re-render).
   */
  obterTempoMs: () => number;
}

/** @param audioUrl null enquanto a faixa não está PRONTA (ver Faixa.status) — o hook fica inerte nesse caso. */
export function useFaixaPlayer(audioUrl: string | null): UseFaixaPlayerResult {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tocando, setTocando] = useState(false);
  const [carregando, setCarregando] = useState(audioUrl !== null);
  const [erro, setErro] = useState<string | null>(null);
  const [duracaoMs, setDuracaoMs] = useState(0);

  // Reseta o estado exposto quando audioUrl muda, sem passar por um efeito:
  // setState síncrono dentro de um efeito dispara um render em cascata
  // (regra react-hooks/set-state-in-effect) — este é o padrão que o próprio
  // React recomenda pra "ajustar estado quando uma prop muda" (setState
  // direto no corpo do render, condicionado à comparação com um espelho da
  // prop em state; React descarta o render intermediário sem committar).
  const [urlRastreada, setUrlRastreada] = useState(audioUrl);
  if (audioUrl !== urlRastreada) {
    setUrlRastreada(audioUrl);
    setTocando(false);
    setDuracaoMs(0);
    setErro(null);
    setCarregando(audioUrl !== null);
  }

  useEffect(() => {
    audioRef.current = null;
    if (!audioUrl) {
      return;
    }

    const audio = new Audio(audioUrl);
    audioRef.current = audio;

    const onLoadedMetadata = () => {
      setDuracaoMs(audio.duration * 1000);
      setCarregando(false);
    };
    const onError = () => {
      setErro("Não foi possível carregar o áudio da faixa.");
      setCarregando(false);
    };
    // Cobre tanto o fim natural quanto uma pausa disparada fora de parar()
    // (ex.: controles nativos do browser, se algum dia expostos).
    const onPlay = () => setTocando(true);
    const onPauseOuFim = () => setTocando(false);

    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("error", onError);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPauseOuFim);
    audio.addEventListener("ended", onPauseOuFim);

    return () => {
      audio.pause();
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPauseOuFim);
      audio.removeEventListener("ended", onPauseOuFim);
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
    };
  }, [audioUrl]);

  const iniciar = useCallback(() => {
    void audioRef.current?.play();
  }, []);

  const parar = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const buscarParaMs = useCallback((ms: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = ms / 1000;
    }
  }, []);

  const obterTempoMs = useCallback((): number => {
    return (audioRef.current?.currentTime ?? 0) * 1000;
  }, []);

  return { tocando, carregando, erro, duracaoMs, iniciar, parar, buscarParaMs, obterTempoMs };
}
