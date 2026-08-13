import Link from "next/link";
import type { Musica } from "@/lib/types";

function formatarDuracao(segundos: number): string {
  const min = Math.floor(segundos / 60);
  const seg = Math.round(segundos % 60)
    .toString()
    .padStart(2, "0");
  return `${min}:${seg}`;
}

export function MusicaCard({ musica }: { musica: Musica }) {
  return (
    <Link
      href={`/musicas/${musica.id}/configurar`}
      className="flex flex-col gap-1 rounded-lg border border-black/[.08] p-4 transition-colors hover:border-black/[.2] hover:bg-black/[.02] dark:border-white/[.145] dark:hover:border-white/[.3] dark:hover:bg-white/[.04]"
    >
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
  );
}
