// Classificação linha-a-linha de um bloco de `Letra.conteudo` (texto cru de
// cifra: acordes + letra alinhados por espaço, no mesmo formato copiado de
// sites como Cifra Club/Ultimate Guitar). Usado só para estilizar a
// renderização em LetraViewer — nunca para reformatar/mover texto, porque o
// alinhamento acorde↔palavra depende das colunas de espaço originais.

export type TipoLinhaCifra = "secao" | "acordes" | "letra" | "vazia";

// Token de acorde: fundamental (A-G) + acidente opcional + qualidade opcional
// + extensão opcional + baixo/inversão opcional (/A#), podendo encadear
// trocas rápidas tipo "Am2->Am" (comum em intros/pontes).
const ACORDE = "[A-G](?:#|b)?(?:maj|min|m|dim|aug|sus|add)?\\d{0,2}(?:/[A-G](?:#|b)?)?";
const TOKEN_ACORDE = new RegExp(`^${ACORDE}(?:->${ACORDE})*$`);

// "Intro:", "Verse 1:", "Chorus:" — rótulo curto terminado em dois-pontos.
const LINHA_SECAO = /^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 ]*:$/;

export function classificarLinha(linha: string): TipoLinhaCifra {
  const trimmed = linha.trim();
  if (trimmed === "") return "vazia";
  if (LINHA_SECAO.test(trimmed)) return "secao";

  const tokens = trimmed.split(/\s+/);
  if (tokens.every((token) => TOKEN_ACORDE.test(token))) return "acordes";

  return "letra";
}
