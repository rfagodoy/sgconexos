import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Seletor em pílula (o mesmo desenho do período). */
export function Pilulas<T extends string | number>({
  rotulo,
  valor,
  opcoes,
  onChange,
}: {
  rotulo: string;
  valor: T;
  opcoes: readonly (readonly [T, ReactNode])[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="inline-flex rounded-full bg-[oklch(0.45_0.06_258_/_0.08)] p-[2px]"
      role="group"
      aria-label={rotulo}
    >
      {opcoes.map(([opcao, texto]) => (
        <button
          key={String(opcao)}
          type="button"
          onClick={() => onChange(opcao)}
          aria-pressed={valor === opcao}
          className={cn(
            "inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 text-xs",
            valor === opcao
              ? "bg-background font-semibold text-foreground shadow-sm"
              : "text-muted-foreground hover:bg-muted",
          )}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}
