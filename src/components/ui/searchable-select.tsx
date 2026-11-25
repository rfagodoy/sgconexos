import * as React from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface SearchableOption {
  value: string;
  label: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Classe do gatilho (trigger). */
  className?: string;
  id?: string;
  /** Máximo de itens renderizados por vez (proteção de performance). */
  maxResults?: number;
}

/**
 * Combobox com busca que renderiza no máximo `maxResults` itens por vez.
 * Diferente do <Select> (que monta todas as opções), suporta listas com
 * milhares de registros sem travar a interface.
 */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Selecione",
  emptyText = "Nenhum resultado.",
  disabled,
  className,
  id,
  maxResults = 100,
}: Props) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const selected = React.useMemo(
    () => options.find((option) => option.value === value),
    [options, value],
  );

  const { items, total } = React.useMemo(() => {
    const termo = query.trim().toLowerCase();
    const out: SearchableOption[] = [];
    let count = 0;
    for (const option of options) {
      if (!termo || option.label.toLowerCase().includes(termo)) {
        count++;
        if (out.length < maxResults) out.push(option);
      }
    }
    return { items: out, total: count };
  }, [options, query, maxResults]);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-[26px] w-full items-center justify-between rounded-[7px] border border-input bg-background/85 px-2 py-0.5 text-[12.5px] ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <div className="flex items-center border-b px-2">
          <Search className="h-4 w-4 shrink-0 opacity-50" />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar..."
            className="h-[26px] border-0 shadow-none focus-visible:ring-0"
          />
        </div>
        <div className="max-h-64 overflow-auto p-1">
          {items.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">{emptyText}</div>
          ) : (
            items.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  setQuery("");
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent",
                  option.value === value && "bg-accent",
                )}
              >
                <Check
                  className={cn(
                    "h-4 w-4 shrink-0",
                    option.value === value ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className="truncate">{option.label}</span>
              </button>
            ))
          )}
          {total > items.length && (
            <div className="px-2 py-1.5 text-center text-[11px] text-muted-foreground">
              Exibindo {items.length} de {total.toLocaleString("pt-BR")} — refine a busca
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
