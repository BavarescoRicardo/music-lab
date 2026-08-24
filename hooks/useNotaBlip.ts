"use client";

// Bipe curto sintetizado, tocado a cada troca da nota esperada — reforço de
// "qual nota é essa" por cima do áudio real da faixa separada
// (useFaixaPlayer), que ao contrário do metrônomo sintetizado
// (useMetronomo.ts#agendarNota) não vem com nenhuma melodia de referência
// embutida (é uma gravação real, não síntese). As notas usadas são sempre
// as mesmas `NotaEsperada` da cifra já carregada — nenhum processamento de
// pitch/oitava aqui, isso é responsabilidade de lib/pitch.ts (nota TOCADA
// pelo usuário, capturada do microfone), não da nota ESPERADA (esta aqui,
// que já vem pronta do backend).
//
// Só ativado quando `ativo` é true — quando a fonte de tempo é o próprio
// useMetronomo (sem faixa separada disponível), ele já toca essa mesma
// melodia com agendamento preciso (lookahead), então ligar este hook
// também duplicaria o som (dois tons por nota, ligeiramente dessincronizados
// entre si). Ver spec/plano-ajustes-2026-08-24.md.
import { useCallback, useEffect, useRef } from "react";
import { calcularIndiceAtual } from "@/lib/cifraTempo";
import type { NotaEsperada } from "@/lib/types";

/** Ganho (0-1) do bipe — mais discreto que o áudio real por cima do qual ele toca. */
const GANHO_BLIP = 0.16;
/** Duração do bipe, em segundos — curta, só marca a troca de nota, não é a nota inteira. */
const DURACAO_BLIP_SEG = 0.18;
/** Ataque/release do bipe, em segundos — evita clique/pop audível. */
const ENVELOPE_BLIP_SEG = 0.012;

export function useNotaBlip(
  notas: NotaEsperada[],
  obterTempoMs: () => number,
  tocando: boolean,
  ativo: boolean,
) {
  const audioContextRef = useRef<AudioContext | null>(null);
  const indiceAnteriorRef = useRef(-1);
  const cursorRef = useRef(0);

  const tocarBlip = useCallback((frequenciaHz: number) => {
    if (!(frequenciaHz > 0)) return;

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    const ctx = audioContextRef.current;
    void ctx.resume();

    const agora = ctx.currentTime;
    const fim = agora + DURACAO_BLIP_SEG;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frequenciaHz;

    gain.gain.setValueAtTime(0, agora);
    gain.gain.linearRampToValueAtTime(GANHO_BLIP, agora + ENVELOPE_BLIP_SEG);
    gain.gain.setValueAtTime(GANHO_BLIP, fim - ENVELOPE_BLIP_SEG);
    gain.gain.exponentialRampToValueAtTime(0.0001, fim);

    osc.connect(gain).connect(ctx.destination);
    osc.start(agora);
    osc.stop(fim + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!ativo) {
      indiceAnteriorRef.current = -1;
      cursorRef.current = 0;
      return;
    }

    let rafId: number;

    const tick = () => {
      const tempoMs = tocando ? obterTempoMs() : 0;
      const indice = calcularIndiceAtual(notas, tempoMs, cursorRef);

      if (indice !== indiceAnteriorRef.current) {
        indiceAnteriorRef.current = indice;
        const nota = notas[indice];
        if (nota) tocarBlip(nota.frequenciaHz);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [ativo, notas, tocando, obterTempoMs, tocarBlip]);

  // Libera o AudioContext ao desmontar — mesmo padrão de useAudioCapture/useMetronomo.
  useEffect(() => {
    return () => {
      if (
        audioContextRef.current &&
        audioContextRef.current.state !== "closed"
      ) {
        void audioContextRef.current.close();
      }
    };
  }, []);
}
