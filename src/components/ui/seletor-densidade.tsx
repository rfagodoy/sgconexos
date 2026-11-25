import { cn } from "@/lib/utils";
import { DENSIDADES_EM_ORDEM, ROTULO_DENSIDADE, type Densidade } from "@/lib/densidade";

/**
 * Compacta · Média · Alta, em pílula, para a barra de ações (1.2.3). A tela
 * guarda a escolha (preferência do usuário) e a aplica com `data-densidade`.
 */
export function SeletorDensidade({
  valor,
  onChange,
  className,
}: {
  valor: Densidade;
  onChange: (d: Densidade) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Densidade da tela"
      data-seletor-densidade
      className={cn("flex h-[26px] items-center gap-0.5 rounded-full bg-muted p-0.5", className)}
    >
      {DENSIDADES_EM_ORDEM.map((densidade) => (
        <button
          key={densidade}
          type="button"
          aria-pressed={densidade === valor}
          data-densidade-opcao={densidade}
          onClick={() => onChange(densidade)}
          className={cn(
            "h-[22px] rounded-full px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
            densidade === valor && "bg-background font-semibold text-foreground shadow-sm",
          )}
        >
          {ROTULO_DENSIDADE[densidade]}
        </button>
      ))}
    </div>
  );
}
