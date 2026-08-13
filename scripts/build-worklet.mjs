// Empacota workers/pitch-processor.worklet.ts (+ pitchy e suas deps) num
// único bundle ESM estático em public/worklets/, para ser carregado via
// audioContext.audioWorklet.addModule('/worklets/pitch-processor.worklet.js').
//
// Necessário porque o Turbopack (bundler padrão do Next.js neste projeto)
// ainda não resolve `import.meta.url` para AudioWorklets, e a alternativa
// (webpack + parser.worker) exigiria abrir mão do Turbopack no projeto
// inteiro só por causa deste único arquivo.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dirAtual = path.dirname(fileURLToPath(import.meta.url));
const raizProjeto = path.resolve(dirAtual, "..");

await build({
  entryPoints: [path.join(raizProjeto, "workers/pitch-processor.worklet.ts")],
  outfile: path.join(
    raizProjeto,
    "public/worklets/pitch-processor.worklet.js",
  ),
  bundle: true,
  format: "esm",
  target: "es2020",
  logLevel: "info",
});
