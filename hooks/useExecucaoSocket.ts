"use client";

// WebSocket da sessão de execução (spec/spec-frontend.md, seção "Integração
// WebSocket"). Backend também é WS nativo (sem STOMP), então usamos o
// WebSocket nativo do browser.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedbackWsMessage, NotaTocadaWsMessage } from "@/lib/types";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL;

const MENSAGEM_CONFIG_AUSENTE =
  "NEXT_PUBLIC_WS_URL não está definida. Configure-a em .env.local (ver spec/spec-frontend.md).";

export interface UseExecucaoSocketResult {
  /** true assim que a conexão abre; volta a false ao fechar (por qualquer motivo). */
  conectado: boolean;
  /** Mensagem de erro amigável — conexão inicial falhou, caiu inesperadamente, ou mensagem inválida do servidor. */
  erro: string | null;
  /** Último feedback recebido do backend para uma nota tocada. */
  ultimoFeedback: FeedbackWsMessage | null;
  enviarNotaTocada: (evento: NotaTocadaWsMessage) => void;
}

/** Abre `ws://.../ws/execucao/{sessaoId}` e mantém o feedback mais recente. */
export function useExecucaoSocket(sessaoId: number): UseExecucaoSocketResult {
  const [conectado, setConectado] = useState(false);
  // NEXT_PUBLIC_WS_URL é fixa em runtime (vem de process.env, não muda entre
  // renders), então a validação entra direto no estado inicial em vez de um
  // setState síncrono dentro do efeito.
  const [erro, setErro] = useState<string | null>(
    WS_URL ? null : MENSAGEM_CONFIG_AUSENTE,
  );
  const [ultimoFeedback, setUltimoFeedback] =
    useState<FeedbackWsMessage | null>(null);

  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!WS_URL) {
      return;
    }

    // Marca se o fechamento foi disparado por nós (desmontagem do
    // componente) para não exibir um erro de "conexão caiu" nesse caso —
    // só quando a conexão cai inesperadamente.
    let fechamentoIntencional = false;

    const socket = new WebSocket(`${WS_URL}/ws/execucao/${sessaoId}`);
    socketRef.current = socket;

    socket.onopen = () => {
      setConectado(true);
      setErro(null);
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        setUltimoFeedback(JSON.parse(event.data) as FeedbackWsMessage);
      } catch {
        setErro("Mensagem inválida recebida do servidor.");
      }
    };

    socket.onerror = () => {
      setErro("Erro na conexão com o servidor.");
    };

    socket.onclose = () => {
      setConectado(false);
      if (!fechamentoIntencional) {
        // Reconexão não é necessária no MVP: se a conexão cair
        // inesperadamente, a sessão de prática é encerrada com um erro na UI.
        setErro("Conexão com o servidor foi perdida. A sessão foi encerrada.");
      }
    };

    return () => {
      // Fecha explicitamente no unmount da tela de execução — o backend
      // limpa a sessão em memória quando a conexão cai, então isso precisa
      // ser confiável (não pode depender só do timeout do browser).
      fechamentoIntencional = true;
      socket.close();
      socketRef.current = null;
    };
  }, [sessaoId]);

  const enviarNotaTocada = useCallback((evento: NotaTocadaWsMessage) => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(evento));
    }
  }, []);

  return { conectado, erro, ultimoFeedback, enviarNotaTocada };
}
