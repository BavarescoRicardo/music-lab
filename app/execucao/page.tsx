"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { FormatoCifra } from "@/lib/types";
import { useAudioCapture, type NotaEstabilizadaEvento } from "@/hooks/useAudioCapture";
import { useExecucaoSocket } from "@/hooks/useExecucaoSocket";
import { useMetronomo } from "@/hooks/useMetronomo";
import { useFaixaPlayer } from "@/hooks/useFaixaPlayer";
import { useNotaBlip } from "@/hooks/useNotaBlip";
import { CifraViewer } from "@/components/execucao/CifraViewer";
import { TabStaff } from "@/components/execucao/TabStaff";
import { LetraViewer } from "@/components/musica/LetraViewer";

export default function ExecucaoPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
          <p className="text-sm text-zinc-500">Carregando…</p>
        </main>
      }
    >
      <ExecucaoConteudo />
    </Suspense>
  );
}

function ExecucaoConteudo() {
  const router = useRouter();
  // useSearchParams exige um Suspense boundary acima (ver ExecucaoPage) —
  // sessaoId/musicaId/instrumentoId/formato vêm todos da tela de
  // configuração (app/musicas/configurar), que os repassa na URL ao
  // redirecionar para cá. `sessaoId` também vive em query string (não em
  // segmento de rota) pelo mesmo motivo dos demais: `output: 'export'`
  // (GitHub Pages) não enumera IDs de sessão em build.
  const searchParams = useSearchParams();
  const sessaoIdRaw = searchParams.get("sessaoId");
  const musicaIdRaw = searchParams.get("musicaId");
  const instrumentoIdRaw = searchParams.get("instrumentoId");
  const formatoRaw = searchParams.get("formato");

  const sessaoId = sessaoIdRaw !== null ? Number(sessaoIdRaw) : NaN;
  const musicaId = musicaIdRaw !== null ? Number(musicaIdRaw) : NaN;
  const instrumentoId =
    instrumentoIdRaw !== null ? Number(instrumentoIdRaw) : NaN;
  const formato: FormatoCifra | undefined =
    formatoRaw === "CIFRA" || formatoRaw === "TABLATURA"
      ? formatoRaw
      : undefined;

  // Não há GET /api/sessoes/{id} no backend para derivar esses valores como
  // fallback — sem eles na URL não dá pra buscar a cifra certa. A validação
  // só desabilita as queries abaixo (via `enabled`); os hooks continuam
  // sendo chamados incondicionalmente em todo render, como as regras de
  // hooks exigem — só a árvore de JSX no final se ramifica por causa disso.
  const parametrosCompletos =
    Number.isFinite(sessaoId) &&
    Number.isFinite(musicaId) &&
    Number.isFinite(instrumentoId) &&
    formato !== undefined;

  // Mesmas query keys de app/musicas/configurar/page.tsx — aproveita o
  // cache já pré-buscado ali (cache hit instantâneo na navegação normal).
  const musicaQuery = useQuery({
    queryKey: ["musica", musicaId],
    queryFn: () => api.buscarMusica(musicaId),
    enabled: parametrosCompletos,
  });
  const cifraQuery = useQuery({
    queryKey: ["cifra", musicaId, instrumentoId, formato],
    queryFn: () =>
      api.buscarCifra(musicaId, {
        instrumentoId,
        formato: formato as FormatoCifra,
      }),
    enabled: parametrosCompletos,
  });

  // Letra+acordes de referência (como em /musicas/configurar) — só leitura,
  // não participa da comparação de pitch nem do WS. Nem toda música tem
  // CifraTexto cadastrada, então falha silenciosa (retry:false + só
  // renderiza em isSuccess), igual à tela de configuração.
  const cifraTextoQuery = useQuery({
    queryKey: ["cifra-texto", musicaId],
    queryFn: () => api.buscarCifraTexto(musicaId),
    enabled: parametrosCompletos,
    retry: false,
  });

  // Mesma queryKey de InstrumentoSelector ("instrumentos") — reaproveita o
  // cache já carregado na tela de configuração. Usado só para obter a faixa
  // de frequência (frequenciaMinHz/MaxHz) do instrumento escolhido e
  // corrigir erro de oitava na detecção de pitch (ver lib/pitch.ts).
  const instrumentosQuery = useQuery({
    queryKey: ["instrumentos"],
    queryFn: () => api.listarInstrumentos(),
  });
  const instrumentoSelecionado = instrumentosQuery.data?.find(
    (i) => i.id === instrumentoId,
  );

  // Faixa separada do instrumento (áudio real, extraída pelo backend a
  // partir do mix completo — ver instrument/spec/plano-processamento-sinais-2026-08-21.md).
  // Mesma query key/polling de app/musicas/audio/page.tsx: enquanto alguma
  // faixa está PENDENTE/PROCESSANDO, repolla a cada 2s; para sozinho quando
  // todas ficam PRONTA/ERRO — cobre o caso de a separação terminar enquanto
  // o usuário já está na tela de execução.
  const faixasQuery = useQuery({
    queryKey: ["faixas", musicaId],
    queryFn: () => api.listarFaixas(musicaId),
    enabled: parametrosCompletos,
    refetchInterval: (query) => {
      const faixas = query.state.data;
      const emAndamento = faixas?.some(
        (f) => f.status === "PENDENTE" || f.status === "PROCESSANDO",
      );
      return emAndamento ? 2000 : false;
    },
  });
  const faixaDoInstrumento = faixasQuery.data?.find(
    (f) => f.instrumentoId === instrumentoId,
  );
  const faixaPronta =
    faixaDoInstrumento?.status === "PRONTA" ? faixaDoInstrumento : undefined;
  // Com a faixa separada pronta, ela vira a fonte de áudio/tempo real da
  // prática (banda real tocando), no lugar do metrônomo sintetizado — ver
  // spec/plano-ajustes-2026-08-24.md, seção 5. Sem faixa disponível, cai
  // pro comportamento anterior (clique + melodia de referência sintetizados).
  const usarAudioReal = faixaPronta !== undefined;
  const faixaPlayer = useFaixaPlayer(
    faixaPronta ? api.urlAudioFaixa(musicaId, faixaPronta.id) : null,
  );

  // Duração de referência para o acompanhamento sincronizado da letra (ver
  // LetraViewer): usa a maior entre Musica.duracaoSegundos, o fim da última
  // NotaEsperada da cifra e (com áudio real) a duração de fato do arquivo de
  // áudio da faixa — a mais precisa das três quando disponível, porque
  // duracaoSegundos pode ficar desatualizado em relação à cifra/faixa reais.
  const duracaoLetraMs = useMemo(() => {
    const porMusica = (musicaQuery.data?.duracaoSegundos ?? 0) * 1000;
    const porCifra = (cifraQuery.data?.notas ?? []).reduce(
      (max, nota) => Math.max(max, nota.timestampMs + nota.duracaoMs),
      0,
    );
    return Math.max(porMusica, porCifra, faixaPlayer.duracaoMs);
  }, [musicaQuery.data, cifraQuery.data, faixaPlayer.duracaoMs]);

  // Trocar a velocidade no meio da reprodução dessincronizaria clique/notas
  // já agendados (ver aviso no cabeçalho de useMetronomo) — por isso o
  // seletor abaixo fica desabilitado enquanto metronomo.tocando. Só se
  // aplica ao metrônomo sintetizado: sem controle de velocidade para a
  // faixa separada (áudio real) ainda — ver "Evolução Futura" no plano.
  const [velocidade, setVelocidade] = useState(1);

  // Com áudio real disponível (usarAudioReal), não repassa as notas ao
  // metrônomo — ele não chega a ser usado como fonte de tempo nesse modo
  // (iniciar() nunca é chamado nele), mas manter `notas` vazio aqui evita
  // reservar osciladores desnecessários caso algo dispare o hook incorreto.
  // A melodia de referência nesse modo vem de useNotaBlip, por cima do
  // áudio real.
  const metronomo = useMetronomo(
    musicaQuery.data?.bpm ?? 0,
    usarAudioReal ? [] : (cifraQuery.data?.notas ?? []),
    velocidade,
  );

  // Fonte de tempo/áudio ativa da prática: a faixa separada real quando
  // disponível, senão o metrônomo sintetizado — mesmo contrato
  // (tocando/iniciar/parar/obterTempoMs) nos dois, então CifraViewer/
  // TabStaff/LetraViewer não precisam saber qual dos dois está por trás.
  const fonteAtiva = usarAudioReal
    ? {
        tocando: faixaPlayer.tocando,
        obterTempoMs: faixaPlayer.obterTempoMs,
        iniciar: faixaPlayer.iniciar,
        parar: faixaPlayer.parar,
      }
    : {
        tocando: metronomo.tocando,
        obterTempoMs: metronomo.obterTempoMs,
        iniciar: metronomo.iniciar,
        parar: metronomo.parar,
      };

  // Bipe de reforço por cima do áudio real a cada troca de nota esperada —
  // só ativo com a faixa separada tocando (o metrônomo já tem sua própria
  // melodia de referência agendada, ver comentário acima). Usa as mesmas
  // NotaEsperada da cifra, sem nenhum processamento de pitch/oitava — isso
  // é só para a nota TOCADA pelo usuário (lib/pitch.ts), não para a nota
  // ESPERADA (já vem pronta do backend).
  useNotaBlip(
    cifraQuery.data?.notas ?? [],
    fonteAtiva.obterTempoMs,
    fonteAtiva.tocando,
    usarAudioReal,
  );

  const {
    conectado,
    erro: erroSocket,
    ultimoFeedback,
    enviarNotaTocada,
  } = useExecucaoSocket(sessaoId);

  // Correção do bug de desvio de timing: o timestamp enviado ao backend
  // precisa ser relativo ao início da prática (mesma unidade de
  // NotaEsperada.timestampMs), nunca Date.now() — daí vir da fonte de tempo
  // ativa (faixa real ou metrônomo), não de dentro do useAudioCapture.
  const onNotaEstabilizada = useCallback(
    (evento: NotaEstabilizadaEvento) => {
      enviarNotaTocada({
        ...evento,
        timestampMs: Math.round(fonteAtiva.obterTempoMs()),
      });
    },
    [enviarNotaTocada, fonteAtiva],
  );

  const {
    estaCapturando,
    erro: erroCaptura,
    ultimaNotaEstabilizada,
    iniciarCaptura,
    pararCaptura,
  } = useAudioCapture({
    onNotaEstabilizada,
    faixaFrequencia: instrumentoSelecionado,
  });

  const handleIniciarPratica = async () => {
    if (!estaCapturando) {
      await iniciarCaptura();
    }
    // AudioContext/elemento de áudio da fonte ativa precisa ser iniciado
    // dentro deste gesto de clique (autoplay policy do browser) — vale
    // tanto para o metrônomo (AudioContext.resume()) quanto para a faixa
    // separada (HTMLAudioElement.play()).
    fonteAtiva.iniciar();
  };

  const finalizar = () => {
    fonteAtiva.parar();
    pararCaptura();
    router.push(`/sessoes/relatorio?sessaoId=${sessaoId}`);
  };

  if (!parametrosCompletos) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-6 py-12">
        <p className="text-sm text-red-600 dark:text-red-400">
          Faltam parâmetros para carregar esta execução. Volte para a tela de
          configuração da música e clique em &quot;Iniciar&quot; novamente.
        </p>
        <Link href="/" className="text-sm underline">
          Voltar para o início
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Execução #{sessaoId}</h1>

      {musicaQuery.isSuccess && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {musicaQuery.data.titulo} · {musicaQuery.data.artista} ·{" "}
          {musicaQuery.data.bpm} BPM
        </p>
      )}

      <div className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
        <span>
          WebSocket:{" "}
          <strong className="text-foreground">
            {conectado ? "conectado" : "desconectado"}
          </strong>
        </span>
        <span>
          Microfone:{" "}
          <strong className="text-foreground">
            {estaCapturando ? "capturando" : "parado"}
          </strong>
        </span>
        <span>
          Áudio:{" "}
          <strong className="text-foreground">
            {usarAudioReal
              ? `Faixa separada · ${faixaDoInstrumento?.instrumentoNome}`
              : "Metrônomo (faixa separada indisponível)"}
          </strong>
          {!usarAudioReal &&
            (faixaDoInstrumento?.status === "PROCESSANDO" ||
              faixaDoInstrumento?.status === "PENDENTE") && (
              <> — separação em andamento…</>
            )}
        </span>
      </div>

      {erroSocket && (
        <p className="text-sm text-red-600 dark:text-red-400">{erroSocket}</p>
      )}
      {erroCaptura && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível acessar o microfone: {erroCaptura}
        </p>
      )}
      {usarAudioReal && faixaPlayer.erro && (
        <p className="text-sm text-red-600 dark:text-red-400">
          {faixaPlayer.erro}
        </p>
      )}
      {!usarAudioReal && faixaDoInstrumento?.status === "ERRO" && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          A separação da faixa deste instrumento falhou
          {faixaDoInstrumento.mensagemErro
            ? `: ${faixaDoInstrumento.mensagemErro}`
            : "."}{" "}
          Praticando com o metrônomo sintetizado.
        </p>
      )}
      {musicaQuery.isPending && (
        <p className="text-sm text-zinc-500">Carregando música…</p>
      )}
      {musicaQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar a música.
        </p>
      )}
      {cifraQuery.isPending && (
        <p className="text-sm text-zinc-500">Preparando cifra…</p>
      )}
      {cifraQuery.isError && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar a cifra para essa combinação.
        </p>
      )}

      {/* Controle de velocidade só se aplica ao clique/melodia sintetizados
          — sem efeito sobre a faixa separada (áudio real, sem playbackRate
          implementado ainda), então some nesse modo em vez de ficar
          desabilitado sem explicação. */}
      {!usarAudioReal && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-zinc-500">
            Velocidade{metronomo.tocando ? " (pausa para mudar)" : ""}
          </span>
          <div className="flex gap-1.5">
            {[0.5, 0.75, 1, 1.25].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVelocidade(v)}
                disabled={metronomo.tocando}
                aria-pressed={velocidade === v}
                className={`flex h-9 flex-1 items-center justify-center rounded-full border text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  velocidade === v
                    ? "border-foreground bg-foreground text-background"
                    : "border-black/[.08] hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
                }`}
              >
                {v === 1 ? "100%" : `${v * 100}%`}
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          if (fonteAtiva.tocando) {
            fonteAtiva.parar();
          } else {
            void handleIniciarPratica();
          }
        }}
        disabled={
          !musicaQuery.isSuccess ||
          !cifraQuery.isSuccess ||
          (usarAudioReal && faixaPlayer.carregando)
        }
        className="flex h-12 w-full items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
      >
        {usarAudioReal && faixaPlayer.carregando
          ? "Carregando faixa…"
          : fonteAtiva.tocando
            ? "Pausar"
            : "Iniciar prática"}
      </button>

      {cifraQuery.isSuccess &&
        (cifraQuery.data.formato === "TABLATURA" &&
        cifraQuery.data.notas.some(
          (n) => n.corda !== undefined && n.casa !== undefined,
        ) ? (
          // Pauta gráfica só faz sentido com posição no braço disponível —
          // sem isso (instrumento sem afinação conhecida no backend) cai pro
          // CifraViewer, que já mostra o nome da nota nesse caso.
          <TabStaff
            cifra={cifraQuery.data}
            obterTempoMs={fonteAtiva.obterTempoMs}
            tocando={fonteAtiva.tocando}
          />
        ) : (
          <CifraViewer
            cifra={cifraQuery.data}
            obterTempoMs={fonteAtiva.obterTempoMs}
            tocando={fonteAtiva.tocando}
          />
        ))}

      {cifraTextoQuery.isSuccess && (
        <LetraViewer
          cifraTexto={cifraTextoQuery.data}
          obterTempoMs={fonteAtiva.obterTempoMs}
          tocando={fonteAtiva.tocando}
          duracaoMs={duracaoLetraMs}
        />
      )}

      <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <h2 className="text-sm font-medium text-zinc-500">Nota detectada</h2>
        <p className="text-3xl font-semibold">
          {ultimaNotaEstabilizada?.nome ?? "—"}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
        <h2 className="text-sm font-medium text-zinc-500">Último feedback</h2>
        {ultimoFeedback ? (
          <div className="flex flex-col gap-1 text-sm">
            <span>
              Esperada: <strong>{ultimoFeedback.notaEsperada}</strong> ·
              Tocada: <strong>{ultimoFeedback.notaTocada}</strong>
            </span>
            {ultimoFeedback.corda !== undefined &&
              ultimoFeedback.casa !== undefined && (
                <span>
                  Posição:{" "}
                  <strong>
                    {ultimoFeedback.corda}ª corda ·{" "}
                    {ultimoFeedback.casa === 0
                      ? "solta"
                      : `casa ${ultimoFeedback.casa}`}
                  </strong>
                </span>
              )}
            <span>
              Desvio: {ultimoFeedback.desvioCents.toFixed(0)} cents ·{" "}
              {ultimoFeedback.desvioTimingMs.toFixed(0)} ms
            </span>
            <span
              className={
                ultimoFeedback.correta
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }
            >
              {ultimoFeedback.mensagem}
            </span>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Aguardando…</p>
        )}
      </section>

      <button
        type="button"
        onClick={finalizar}
        className="flex h-12 w-full items-center justify-center rounded-full border border-black/[.08] px-5 transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
      >
        Finalizar
      </button>
    </main>
  );
}
