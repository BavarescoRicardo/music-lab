// Texto de cifra (acordes+letra) -> sequência de notas esperadas
// (nota, timestamp, duração), pra montar `NovaCifra.notas` de
// `CriarMusicaPayload` (POST /api/musicas) direto no client, sem depender do
// script Node `instrument/scripts/gerar-payload-criar-musica.mjs`.
//
// Porta de `instrument/scripts/lib/cifra-para-notas.mjs` (mesma lógica,
// mesmo formato de entrada) — ver esse arquivo pra contexto completo e
// `instrument/spec/plano-endpoint-criacao-musica-2026-08-23.md` pro porquê.
// `frequenciaHz` fica de fora do resultado de propósito: o backend calcula
// (`NotaNomeConversor.paraFrequenciaHz`, mesma fórmula 12-TET A4=440Hz) a
// partir de `nota` quando ela vem ausente — mandar os dois só duplicaria a
// fonte de verdade (ver comentário equivalente no script original).

import type { NovaNotaEsperada } from "./types";

/** Oitava da fundamental de cada acorde maior/menor em posição aberta comum, afinação EADGBE (violão/guitarra). Ajustar/estender pra outras afinações antes de usar com baixo/ukulele. */
const OITAVA_PADRAO_VIOLAO: Record<string, number> = {
  A: 2, B: 2, C: 3, D: 3, E: 2, F: 2, G: 2,
};

const NOME_PARA_SEMITOM: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};
const NOMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/**
 * Prefixos de seção comuns em cifras (pt/en) — removidos antes de checar se
 * o resto da linha é só acordes. Aceita tanto "Refrão:" quanto "[Refrão]".
 */
const LABEL_SECAO_RE =
  /^\s*\[?\s*(Intro|Verse\s*\d*|Vers[oã]o?\s*\d*|Chorus|Refr[aã]o|Bridge|Ponte|Solo|Outro|Interl[uú]dio|Pr[ée]-refr[aã]o)\s*\]?\s*:?\s*/i;

/** Ex.: "Am2", "D", "F#m7", "G/B" -> aceita; ignora qualidade/extensão, só valida o formato geral. */
const TOKEN_ACORDE_RE = /^[A-G](#|b)?(m|maj|dim|aug|sus)?\d*(\/[A-G](#|b)?)?$/;

function acordeParaNotaBase(tokenAcorde: string): string {
  const m = /^([A-G])(#|b)?/.exec(tokenAcorde);
  if (!m) {
    throw new Error(`Token de acorde inválido: "${tokenAcorde}"`);
  }
  const [, letra, acidente] = m;
  const oitava = OITAVA_PADRAO_VIOLAO[letra];
  return `${letra}${acidente ?? ""}${oitava}`;
}

/** Desloca uma nota ("A2") em N semitons (negativo = pra baixo) e devolve o nome canônico (sustenidos) na nova altura. */
function deslocarSemitons(nota: string, semitons: number): string {
  if (semitons === 0) return nota;
  const m = /^([A-Ga-g])(#|b)?(-?\d+)$/.exec(nota.trim());
  if (!m) {
    throw new Error(`Nota inválida: "${nota}"`);
  }
  const [, letra, acidente, oitavaStr] = m;
  let semitom = NOME_PARA_SEMITOM[letra.toUpperCase()];
  if (acidente === "#") semitom += 1;
  if (acidente === "b") semitom -= 1;
  const midi = (parseInt(oitavaStr, 10) + 1) * 12 + semitom + semitons;
  const indice = ((midi % 12) + 12) % 12;
  const novaOitava = Math.floor(midi / 12) - 1;
  return `${NOMES[indice]}${novaOitava}`;
}

interface OcorrenciaAcorde {
  acorde: string;
  offset: number;
}

/**
 * Varre o texto da cifra linha a linha; uma linha "conta" se, depois de
 * remover um eventual rótulo de seção, todos os tokens restantes batem com
 * TOKEN_ACORDE_RE (ou seja, é uma linha só de acordes, não de letra). "->" é
 * tratado como separador. Retorna a sequência de acordes na ordem em que
 * aparecem, cada um com o offset de caractere (aproximado) no texto original.
 */
export function extrairSequenciaDeAcordes(conteudo: string): OcorrenciaAcorde[] {
  const linhas = conteudo.split("\n");
  const ocorrencias: OcorrenciaAcorde[] = [];
  let offsetAcumulado = 0;

  for (const linhaOriginal of linhas) {
    let linha = linhaOriginal;
    let colBase = 0;
    const label = linha.match(LABEL_SECAO_RE);
    if (label) {
      colBase = label[0].length;
      linha = linha.slice(label[0].length);
    }
    linha = linha.replace(/->/g, " ");
    // Parênteses ao redor de um trecho ("( Em7  D9 )", comum em pontes/coda)
    // não são token de acorde — sem removê-los, TOKEN_ACORDE_RE falha pro
    // "(" e ")" e a linha inteira é descartada como se fosse letra, perdendo
    // os acordes reais dentro dela. Troca por espaço (não string vazia) pra
    // preservar os offsets de caractere dos tokens seguintes na linha.
    linha = linha.replace(/[()]/g, " ");

    const tokens = [...linha.matchAll(/\S+/g)];
    if (tokens.length > 0 && tokens.every((t) => TOKEN_ACORDE_RE.test(t[0]))) {
      for (const t of tokens) {
        ocorrencias.push({
          acorde: t[0],
          offset: offsetAcumulado + colBase + (t.index ?? 0),
        });
      }
    }

    offsetAcumulado += linhaOriginal.length + 1; // +1 pelo \n removido no split
  }

  return ocorrencias;
}

const DURACAO_MINIMA_MS = 200;

export interface NotaCalculada extends NovaNotaEsperada {
  acordeOrigem: string;
}

/** Mapeia offsets de caractere -> timestamps proporcionais à duração total (ms), e calcula a duração de cada nota como o intervalo até a próxima (a última vai até o fim do áudio). */
export function calcularNotas(
  ocorrencias: OcorrenciaAcorde[],
  tamanhoTexto: number,
  duracaoTotalMs: number,
  semitons = 0,
): NotaCalculada[] {
  return ocorrencias.map((oc, i, arr) => {
    const nota = deslocarSemitons(acordeParaNotaBase(oc.acorde), semitons);
    const timestampMs = Math.round((oc.offset / tamanhoTexto) * duracaoTotalMs);
    const proximoTimestampMs =
      i + 1 < arr.length
        ? Math.round((arr[i + 1].offset / tamanhoTexto) * duracaoTotalMs)
        : duracaoTotalMs;
    const duracaoMs = Math.max(DURACAO_MINIMA_MS, proximoTimestampMs - timestampMs);
    return { acordeOrigem: oc.acorde, nota, timestampMs, duracaoMs };
  });
}
