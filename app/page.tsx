import { MusicaList } from "@/components/musica/MusicaList";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Músicas</h1>
      <MusicaList />
    </main>
  );
}
