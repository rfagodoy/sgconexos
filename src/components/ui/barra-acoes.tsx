import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/**
 * A barra de ações das telas (escala compacta, 1.2.1): vidro na largura toda,
 * 34 px, controles de 26 px. É a da Consulta de Conexos, a referência; as
 * listas, a Auditoria, as Conferências e a Administração usam esta.
 *
 * Os controles entram como filhos; `<BarraAcoes.Espaco />` empurra o que vem
 * depois para a direita (a ação principal fica na ponta).
 */
function BarraAcoes({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-barra-acoes
      className={cn(
        "vidro flex shrink-0 flex-wrap items-center gap-[5px] rounded-[14px] bg-[var(--vidro-controle)] p-[3px]",
        className,
      )}
      {...props}
    />
  );
}

function Espaco() {
  return <span aria-hidden className="flex-1" />;
}

/** O campo de busca da barra: pílula com a lupa dentro. */
function Busca({
  className,
  largura = "w-52",
  ...props
}: React.ComponentProps<typeof Input> & { largura?: string }) {
  return (
    <div className={cn("relative", largura)}>
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input className={cn("rounded-full pl-7", className)} {...props} />
    </div>
  );
}

BarraAcoes.Espaco = Espaco;
BarraAcoes.Busca = Busca;

export { BarraAcoes };
