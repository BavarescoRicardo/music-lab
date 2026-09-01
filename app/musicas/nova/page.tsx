"use client";

// Formulário "adicionar música" — preenche o gap registrado em
// `instrument/spec/plano-endpoint-criacao-musica-2026-08-23.md` (seção 3.2 /
// item 2 dos próximos passos): `api.criarMusica` já existia no client REST,
// mas não havia tela para chamá-lo — só script/Postman.
//
// O usuário cola o texto cru da cifra (acordes+letra, mesmo formato de sites
// como Cifra Club) e a extração de acordes -> sequência de notas esperadas
// roda no client (ver lib/cifraParaNotas.ts, porta de
// `instrument/scripts/lib/cifra-para-notas.mjs`) antes de montar o payload
// de `POST /api/musicas`.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import type { FormatoCifra } from "@/lib/types";
import { calcularNotas, extrairSequenciaDeAcordes } from "@/lib/cifraParaNotas";
import { InstrumentoSelector } from "@/components/configuracao/InstrumentoSelector";
import { FormatoSelector } from "@/components/configuracao/FormatoSelector";

const DURACAO_PADRAO_SEGUNDOS = 240; // 4min — mesmo fallback de gerar-payload-criar-musica.mjs, só usado se o campo ficar em branco

export default function NovaMusicaPage() {
  const router = useRouter();

  const [titulo, setTitulo] = useState("");
  const [artista, setArtista] = useState("");
  const [tonalidade, setTonalidade] = useState("");
  const [bpm, setBpm] = useState("");
  const [duracaoSegundos, setDuracaoSegundos] = useState("");
  const [instrumentoId, setInstrumentoId] = useState<number | undefined>(undefined);
  const [formato, setFormato] = useState<FormatoCifra | undefined>("CIFRA");
  const [textoCifra, setTextoCifra] = useState("");
  const [erroExtracao, setErroExtracao] = useState<string | null>(null);

  const criarMusica = useMutation({
    mutationFn: api.criarMusica,
    onSuccess: (musica) => {
      router.push(`/musicas/configurar?id=${musica.id}`);
    },
  });

  const podeCriar =
    titulo.trim() !== "" &&
    artista.trim() !== "" &&
    instrumentoId !== undefined &&
    formato !== undefined &&
    textoCifra.trim() !== "" &&
    !criarMusica.isPending;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErroExtracao(null);
    if (instrumentoId === undefined || formato === undefined) return;

    const duracaoMs =
      (duracaoSegundos.trim() !== "" ? Number(duracaoSegundos) : DURACAO_PADRAO_SEGUNDOS) * 1000;

    const ocorrencias = extrairSequenciaDeAcordes(textoCifra);
    if (ocorrencias.length === 0) {
      setErroExtracao(
        "Nenhuma linha de acordes reconhecida no texto colado — revise o formato (uma linha só de acordes, sem letra junto).",
      );
      return;
    }

    const notas = calcularNotas(ocorrencias, textoCifra.length, duracaoMs);

    criarMusica.mutate({
      titulo: titulo.trim(),
      artista: artista.trim(),
      bpm: bpm.trim() !== "" ? Number(bpm) : undefined,
      duracaoSegundos: duracaoMs / 1000,
      tonalidade: tonalidade.trim() !== "" ? tonalidade.trim() : undefined,
      instrumentoId,
      cifras: [
        {
          formato,
          notas: notas.map(({ nota, timestampMs, duracaoMs: dur }) => ({
            nota,
            timestampMs,
            duracaoMs: dur,
          })),
        },
      ],
      cifraTexto: {
        acordes: [...new Set(notas.map((n) => n.acordeOrigem))],
        conteudo: textoCifra,
      },
    });
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Nova música</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Cole a cifra (acordes + letra) para gerar a sequência de notas
          esperadas automaticamente.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm">
            Título
            <input
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              required
              className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            Artista
            <input
              type="text"
              value={artista}
              onChange={(e) => setArtista(e.target.value)}
              required
              className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            Tonalidade
            <input
              type="text"
              value={tonalidade}
              onChange={(e) => setTonalidade(e.target.value)}
              placeholder="ex.: C, Am"
              className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            BPM
            <input
              type="number"
              min={1}
              value={bpm}
              onChange={(e) => setBpm(e.target.value)}
              className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            Duração (segundos)
            <input
              type="number"
              min={1}
              value={duracaoSegundos}
              onChange={(e) => setDuracaoSegundos(e.target.value)}
              placeholder={`padrão: ${DURACAO_PADRAO_SEGUNDOS}`}
              className="rounded-md border border-black/[.08] bg-transparent px-3 py-1.5 text-sm dark:border-white/[.145]"
            />
            <span className="text-xs text-zinc-500">
              Usada só para distribuir os timestamps das notas proporcionalmente ao texto — ajuste depois se souber a duração real.
            </span>
          </label>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Instrumento</h2>
          <InstrumentoSelector value={instrumentoId} onChange={setInstrumentoId} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Formato da cifra</h2>
          <FormatoSelector value={formato} onChange={setFormato} />
        </section>

        <label className="flex flex-col gap-1.5 text-sm">
          Cifra (acordes + letra)
          <textarea
            value={textoCifra}
            onChange={(e) => setTextoCifra(e.target.value)}
            required
            rows={14}
            placeholder={"C            F\nCole aqui a cifra completa, com os acordes\nEm            G\nalinhados acima da letra correspondente…"}
            className="rounded-md border border-black/[.08] bg-transparent px-3 py-2 font-mono text-sm whitespace-pre dark:border-white/[.145]"
          />
          <span className="text-xs text-zinc-500">
            Uma linha só com acordes (sem letra junto) é reconhecida como troca de acorde. O texto colado também fica salvo como referência de leitura na tela da música.
          </span>
        </label>

        {erroExtracao && (
          <p className="text-sm text-red-600 dark:text-red-400">{erroExtracao}</p>
        )}

        {criarMusica.isError && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {criarMusica.error instanceof ApiError
              ? `Não foi possível criar a música (erro ${criarMusica.error.status}). Confira os dados e tente novamente.`
              : "Não foi possível criar a música. Tente novamente mais tarde."}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={!podeCriar}
            className="flex h-12 flex-1 items-center justify-center rounded-full bg-foreground px-5 text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#ccc]"
          >
            {criarMusica.isPending ? "Criando…" : "Criar música"}
          </button>
          <Link
            href="/"
            className="flex h-12 items-center justify-center rounded-full border border-black/[.08] px-5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
          >
            Cancelar
          </Link>
        </div>
      </form>
    </main>
  );
}
