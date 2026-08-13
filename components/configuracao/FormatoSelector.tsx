"use client";

import type { FormatoCifra } from "@/lib/types";

interface FormatoSelectorProps {
  value: FormatoCifra | undefined;
  onChange: (formato: FormatoCifra) => void;
}

const OPCOES: { valor: FormatoCifra; rotulo: string }[] = [
  { valor: "CIFRA", rotulo: "Cifra" },
  { valor: "TABLATURA", rotulo: "Tablatura" },
];

export function FormatoSelector({ value, onChange }: FormatoSelectorProps) {
  return (
    <div role="radiogroup" aria-label="Formato" className="flex gap-2">
      {OPCOES.map((opcao) => {
        const selecionado = opcao.valor === value;
        return (
          <button
            key={opcao.valor}
            type="button"
            role="radio"
            aria-checked={selecionado}
            onClick={() => onChange(opcao.valor)}
            className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${
              selecionado
                ? "border-transparent bg-foreground text-background"
                : "border-black/[.08] hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-white/[.06]"
            }`}
          >
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}
