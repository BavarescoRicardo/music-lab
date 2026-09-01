import Link from "next/link";
import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { getQueryClient } from "./get-query-client";
import { MusicaList } from "@/components/musica/MusicaList";
import { api } from "@/lib/api";

export default async function Home() {
  const queryClient = getQueryClient();
  // Prefetch no server para o <select> de instrumento hidratar já com os
  // dados (e o mesmo estado de `disabled`) que o client vai calcular —
  // sem isso o server renderiza "pending" e o client também renderiza
  // "pending" na 1ª passada, mas os dois nunca ficam garantidamente iguais
  // (ver mismatch de hidratação em MusicaList).
  // Falha silenciosa: se o backend estiver fora do ar, deixa o client
  // buscar e cair no estado de erro que MusicaList já trata, em vez de
  // derrubar a página inteira no SSR.
  await queryClient
    .prefetchQuery({
      queryKey: ["instrumentos"],
      queryFn: () => api.listarInstrumentos(),
    })
    .catch(() => undefined);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Músicas</h1>
        <Link
          href="/musicas/nova"
          className="flex h-10 shrink-0 items-center justify-center rounded-full bg-foreground px-4 text-sm text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
        >
          + Nova música
        </Link>
      </div>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <MusicaList />
      </HydrationBoundary>
    </main>
  );
}
