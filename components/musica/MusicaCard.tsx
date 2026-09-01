import Link from "next/link";
import type { Musica } from "@/lib/types";

function formatarDuracao(segundos: number): string {
  const min = Math.floor(segundos / 60);
  const seg = Math.round(segundos % 60)
    .toString()
    .padStart(2, "0");
  return `${min}:${seg}`;
}

// Dois links irmãos (não aninhados) dentro do mesmo card: o bloco principal
// leva pro fluxo de prática (configurar instrumento/formato); "Áudio
// original" é uma entrada direta pra /musicas/audio?id= (upload do mix +
// reprodução da faixa separada) reacessível já na home, sem precisar entrar
// em "configurar" primeiro — pedido explícito, ver spec-frontend.md.
// `id` vai em query string (não em segmento de rota) de propósito: essas
// telas usam `output: 'export'` (GitHub Pages) e IDs de música não são
// enumeráveis em build — ver spec-frontend.md, seção "Rotas".
export function MusicaCard({ musica }: { musica: Musica }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-black/[.08] p-4 transition-colors hover:border-black/[.2] hover:bg-black/[.02] dark:border-white/[.145] dark:hover:border-white/[.3] dark:hover:bg-white/[.04]">
      <Link href={`/musicas/configurar?id=${musica.id}`} className="flex flex-col gap-1">
        <span className="text-lg font-semibold">{musica.titulo}</span>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {musica.artista}
        </span>
        <div className="mt-2 flex gap-3 text-xs text-zinc-500 dark:text-zinc-500">
          <span>{musica.bpm} BPM</span>
          <span>{formatarDuracao(musica.duracaoSegundos)}</span>
          <span>{musica.tonalidade}</span>
        </div>
      </Link>
      <Link
        href={`/musicas/audio?id=${musica.id}`}
        className="mt-2 self-start text-xs text-zinc-500 underline hover:text-foreground"
      >
        Áudio original e faixas separadas →
      </Link>
    </div>
  );
}
