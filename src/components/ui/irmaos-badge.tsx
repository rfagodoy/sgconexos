/**
 * Indicador "1 de N" para cadastros com o mesmo nome (1.1.6).
 *
 * Desde a 1.1.6 a importação cria outra obra (ou outro contrato) com o MESMO
 * nome quando as linhas da planilha trazem valores diferentes — "A Bíblia" com
 * seis números de capítulos vira seis obras. Na lista, o nome sozinho não as
 * distingue; o indicador diz quantas são e, ao clicar, lista as irmãs com o que
 * muda entre elas.
 */
import { Link } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function IrmaosBadge<T extends { id: string }>({
  atual,
  irmaos,
  rota,
  singular,
  descrever,
}: {
  /** Só o id importa. Desde a 1.1.13 a linha da lista e o irmão têm tipos diferentes. */
  atual: { id: string };
  irmaos: T[] | undefined;
  rota: "/produtos/$id" | "/contratos/$id";
  /** "obra", "contrato"… */
  singular: string;
  /** O que diferencia um irmão do outro (capítulos, data de assinatura…). */
  descrever: (t: T) => string;
}) {
  if (!irmaos) return null;
  const pos = irmaos.findIndex((t) => t.id === atual.id) + 1;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className="ml-1.5 inline-flex shrink-0 items-center rounded-full bg-sky-100 px-1.5 py-0 font-sans text-[10.5px] font-semibold tabular-nums text-sky-800 hover:bg-sky-200 dark:bg-sky-950/60 dark:text-sky-300"
          title={`Há ${irmaos.length} cadastros com este nome`}
          data-irmaos={irmaos.length}
        >
          {pos} de {irmaos.length}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3" onClick={(e) => e.stopPropagation()}>
        <p className="mb-2 text-xs text-muted-foreground">
          {irmaos.length} cadastros com este nome. A importação cria {singular} separad
          {singular === "obra" ? "a" : "o"} quando as linhas da planilha trazem valores diferentes.
        </p>
        <ul className="space-y-1">
          {irmaos.map((t, i) => (
            <li key={t.id} className="flex gap-2 text-xs">
              <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{i + 1}</span>
              {t.id === atual.id ? (
                <span className="font-semibold">{descrever(t)} (este)</span>
              ) : (
                <Link to={rota} params={{ id: t.id }} className="hover:underline">
                  {descrever(t)}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
