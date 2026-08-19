"use client";

// Metrônomo sintetizado via Web Audio API — substitui a "faixa de áudio real"
// prevista no spec original (spec/spec-frontend.md, seção "Sincronização
// Faixa de Áudio × Cifra"), já que o backend não expõe nenhum endpoint para
// servir o arquivo de áudio (Faixa.caminhoAudio existe no banco, sem
// controller). O clique é o relógio único de sincronismo da tela de
// execução: nunca setInterval, sempre derivado de audioContext.currentTime
// (monotônico, sem drift) — mesmo princípio do spec ("tempo da música = fonte
// única de verdade").
//
// Quando `notas` é passado, este hook também assume o papel da própria
// "faixa de áudio" que falta: agenda um tom senoidal na frequenciaHz de cada
// NotaEsperada, no timestampMs/duracaoMs certos — dá pra praticar ouvindo a
// melodia de referência mesmo sem gravação real. Reaproveita o mesmo
// AudioContext e o mesmo referencial de tempo do clique (tempoInicioSegmentoRef),
// então sobrevive a pause/resume sem se dessincronizar.
//
// `velocidade` (1 = normal, 0.5 = metade, etc.) escala clique e notas em
// tempo real, preservando o pitch (é síntese, não playbackRate de áudio
// gravado — não tem efeito "esquilo"). obterTempoMs() continua retornando
// tempo DE MÚSICA (não tempo real decorrido): a comparação no backend usa
// NotaEsperada.timestampMs, que não muda com a velocidade de prática, então
// a posição relatada precisa ser a mesma independente da velocidade — só
// muda a rapidez com que ela avança no relógio real. Notas são reagendadas
// a cada iniciar() (não só na primeira vez), pulando o que já tocou —
// necessário pra retomar do ponto certo depois de mudar a velocidade
// enquanto pausado. Por isso o seletor de velocidade na UI deve ficar
// desabilitado durante a reprodução (ver ExecucaoPage): mudar velocidade
// no meio do segmento atual (sem pausar) deixaria osciladores já agendados
// e obterTempoMs() referenciando taxas diferentes, dessincronizando tudo.
//
// Atenção — risco de falso positivo: o tom sai pelo alto-falante e
// useAudioCapture desliga echoCancellation (necessário pra não distorcer a
// leitura de pitch real). Sem fone de ouvido, o próprio tom de referência
// pode vazar pro microfone e ser detectado como "nota tocada". Fica por
// conta do usuário usar fone durante a prática por enquanto — mitigar isso
// no código (ex: silenciar a captura durante a janela de cada nota) fica
// para evolução futura, ver conversa que motivou este hook.
import { useCallback, useEffect, useRef, useState } from "react";
import type { NotaEsperada } from "@/lib/types";

/** Duração do clique sintetizado, em segundos — curto/percussivo para minimizar a chance de ser captado como nota pelo microfone (useAudioCapture desliga echoCancellation). */
const DURACAO_CLICK_SEG = 0.05;
/** Frequência do clique sintetizado, em Hz. */
const FREQUENCIA_CLICK_HZ = 1000;
/** Quão à frente do tempo atual do AudioContext os cliques são agendados — absorve variações na cadência do loop de rAF que alimenta o agendador. */
const LOOKAHEAD_SEG = 0.1;
/** Ganho (0-1) do tom de referência de cada nota — mais baixo que o clique, pra não abafá-lo nem estourar o alto-falante em passagens com muitas notas simultâneas. */
const GANHO_NOTA = 0.18;
/** Ataque/release do tom de referência, em segundos — evita clique/pop audível na borda da nota. */
const ENVELOPE_NOTA_SEG = 0.015;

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

export function useMetronomo(
  bpm: number,
  notas: NotaEsperada[] = [],
  velocidade = 1,
): UseMetronomoResult {
  const [tocando, setTocando] = useState(false);

  // Mesmo padrão de onNotaEstabilizadaRef em useAudioCapture.ts: guarda o bpm
  // atual sem entrar nas deps de iniciar/tick, atualizado em efeito (não
  // durante o render).
  const bpmRef = useRef(bpm);
  useEffect(() => {
    bpmRef.current = bpm;
  });

  // Lido apenas no início de cada segmento (iniciar()), nunca no meio de um
  // já em andamento — ver aviso no cabeçalho do arquivo sobre por que trocar
  // velocidade durante a reprodução dessincronizaria clique/notas/relógio.
  const velocidadeRef = useRef(velocidade);
  useEffect(() => {
    velocidadeRef.current = velocidade;
  });

  const notasRef = useRef(notas);
  useEffect(() => {
    notasRef.current = notas;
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
    // Tempo real decorrido no segmento atual, escalado pela velocidade —
    // retorna tempo DE MÚSICA (ver aviso no cabeçalho do arquivo), não
    // tempo de parede.
    return (
      tempoAcumuladoMsRef.current +
      (ctx.currentTime - tempoInicioSegmentoRef.current) *
        1000 *
        velocidadeRef.current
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

  /** Agenda um tom senoidal com ataque/release suaves, iniciando em `tempoAudioInicio` (audioContext.currentTime, segundos) e durando `duracaoSeg` (já escalado pela velocidade — ver chamador). */
  const agendarNota = useCallback(
    (
      ctx: AudioContext,
      frequenciaHz: number,
      tempoAudioInicio: number,
      duracaoSeg: number,
    ) => {
      if (!(frequenciaHz > 0) || !(duracaoSeg > 0)) return;

      const fimSeg = tempoAudioInicio + duracaoSeg;
      const inicioRelease = Math.max(
        tempoAudioInicio + ENVELOPE_NOTA_SEG,
        fimSeg - ENVELOPE_NOTA_SEG,
      );

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequenciaHz;

      gain.gain.setValueAtTime(0, tempoAudioInicio);
      gain.gain.linearRampToValueAtTime(
        GANHO_NOTA,
        tempoAudioInicio + ENVELOPE_NOTA_SEG,
      );
      gain.gain.setValueAtTime(GANHO_NOTA, inicioRelease);
      gain.gain.exponentialRampToValueAtTime(0.0001, fimSeg);

      osc.connect(gain).connect(ctx.destination);
      osc.start(tempoAudioInicio);
      osc.stop(fimSeg + 0.02);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    },
    [],
  );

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
        // Dividir por velocidade: mais lento (< 1) espaça os cliques mais no
        // tempo real, mantendo o mesmo intervalo em tempo DE MÚSICA.
        const intervaloBeatSeg = 60 / bpmRef.current / velocidadeRef.current;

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

    // Reagenda as notas que ainda não terminaram (tempo DE MÚSICA), toda vez
    // que este segmento começa — inclui o primeiro play e cada resume após
    // pause. Necessário (não dá pra agendar só uma vez, no início) porque a
    // velocidade pode ter mudado enquanto pausado, e porque retomar de um
    // ponto no meio da música não deve re-tocar notas já ouvidas antes da
    // pause. A velocidade usada é travada aqui, no início do segmento — ver
    // aviso no cabeçalho do arquivo sobre por que ela não pode mudar
    // enquanto este segmento já está tocando.
    const velocidadeSegmento = velocidadeRef.current;
    const tempoJaTocadoMs = tempoAcumuladoMsRef.current;
    for (const nota of notasRef.current) {
      const fimNotaMs = nota.timestampMs + nota.duracaoMs;
      if (fimNotaMs <= tempoJaTocadoMs) continue; // já passou por completo

      // max() cobre o caso de pausa no meio de uma nota: retoma só o
      // restante dela a partir de agora, em vez de tocá-la de novo do início.
      const inicioAudivelMs = Math.max(nota.timestampMs, tempoJaTocadoMs);
      const faltaMs = inicioAudivelMs - tempoJaTocadoMs;
      const duracaoRestanteMs = fimNotaMs - inicioAudivelMs;

      const inicioReal =
        tempoInicioSegmentoRef.current + faltaMs / velocidadeSegmento / 1000;
      const duracaoSeg = duracaoRestanteMs / velocidadeSegmento / 1000;
      agendarNota(ctx, nota.frequenciaHz, inicioReal, duracaoSeg);
    }

    rafIdRef.current = requestAnimationFrame(() => tickRef.current());
    setTocando(true);
  }, [agendarNota]);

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
