import type { NextConfig } from "next";

// Build para o GitHub Pages: export estático servido em
// https://bavarescoricardo.github.io/music-lab/app/ (o repo é um "project
// page" do GitHub Pages, então tudo mora sob /music-lab/; a landing page
// estática ocupa a raiz e o app Next.js fica nesse subcaminho /app — ver
// .github/workflows/deploy-pages.yml). Fora desse workflow (dev/build
// local contra o backend em localhost:8080), a flag não é setada e o app
// roda normalmente, sem export estático nem basePath.
const isGithubPagesBuild = process.env.GITHUB_PAGES_BUILD === "true";
const basePath = "/music-lab/app";

const nextConfig: NextConfig = {
  // next/link, useRouter e o próprio Next já prefixam basePath sozinhos,
  // mas o caminho do AudioWorklet em hooks/useAudioCapture.ts é montado à
  // mão (addModule exige uma URL, não um import) — por isso expõe o
  // basePath como env pública, pra esse caminho poder se prefixar também.
  env: {
    NEXT_PUBLIC_BASE_PATH: isGithubPagesBuild ? basePath : "",
  },
  ...(isGithubPagesBuild
    ? {
        output: "export",
        basePath,
        assetPrefix: basePath,
        // Gera `rota/index.html` em vez de `rota.html` solto — a resolução de
        // URL sem extensão (`/rota` -> `/rota.html`) não é garantida em todo
        // servidor estático; `rota/index.html` funciona em qualquer um,
        // incluindo o servidor do GitHub Pages.
        trailingSlash: true,
      }
    : {}),
};

export default nextConfig;
