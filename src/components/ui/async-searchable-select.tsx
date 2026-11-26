import * as React from "react";
import { Check, ChevronsUpDown, Search, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { SearchableOption } from "./searchable-select";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Busca opções no servidor a partir do termo (debounced internamente). */
  loadOptions: (term: string) => Promise<SearchableOption[]>;
  /** Resolve o rótulo do `value` atual quando ele não veio de uma busca
   *  (ex.: ao abrir um formulário com um id já gravado). */
  resolveLabel?: (value: string) => Promise<string | undefined>;
  /** Rótulo já conhecido para o `value` atual — evita uma ida ao servidor. */
  initialLabel?: string;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  /** Avisa o rótulo da seleção atual — escolhida na lista ou resolvida pelo id. */
  onLabelChange?: (label: string | undefined) => void;
}

/**
 * Combobox cujas opções vêm do SERVIDOR conforme o usuário digita — não carrega
 * a base inteira no cliente. Mantém o rótulo da seleção atual resolvendo por id
 * quando necessário. Use os wrappers em `entity-select.tsx` (Pessoa/Contrato/
 * Produto) em vez de instanciar direto.
 */
export function AsyncSearchableSelect({
  value,
  onChange,
  loadOptions,
  resolveLabel,
  initialLabel,
  placeholder = "Selecione",
  emptyText = "Nenhum resultado.",
  disabled,
  className,
  id,
  onLabelChange,
}: Props) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [options, setOptions] = React.useState<SearchableOption[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [label, setLabel] = React.useState<string | undefined>(initialLabel);
  // Para qual `value` o `label` atual é válido (evita re-resolver no servidor).
  const labelFor = React.useRef<string>(value && initialLabel ? value : "");
  const reqRef = React.useRef(0);

  // Pela ref: quem passa uma função nova a cada render não dispara o efeito.
  const avisarRotulo = React.useRef(onLabelChange);
  avisarRotulo.current = onLabelChange;
  React.useEffect(() => avisarRotulo.current?.(label), [label]);

  // Mantém o rótulo do valor selecionado sincronizado (resolve no servidor se
  // ainda não conhecido — caso típico de formulário aberto com id já gravado).
  React.useEffect(() => {
    if (!value) {
      setLabel(undefined);
      labelFor.current = "";
      return;
    }
    if (labelFor.current === value) return;
    if (initialLabel) {
      setLabel(initialLabel);
      labelFor.current = value;
      return;
    }
    if (!resolveLabel) return;
    let cancelled = false;
    resolveLabel(value).then((resolvedLabel) => {
      if (cancelled) return;
      setLabel(resolvedLabel ?? value);
      labelFor.current = value;
    });
    return () => {
      cancelled = true;
    };
  }, [value, initialLabel, resolveLabel]);

  // Carrega opções do servidor ao abrir / digitar (debounce de 250ms ao digitar).
  React.useEffect(() => {
    if (!open) return;
    const myReq = ++reqRef.current;
    setLoading(true);
    const timer = setTimeout(
      () => {
        loadOptions(query)
          .then((opts) => {
            if (myReq === reqRef.current) {
              setOptions(opts);
              setLoading(false);
            }
          })
          .catch(() => {
            if (myReq === reqRef.current) setLoading(false);
          });
      },
      query ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [open, query, loadOptions]);

  const choose = (option: SearchableOption) => {
    setLabel(option.label);
    labelFor.current = option.value;
    onChange(option.value);
    setOpen(false);
    setQuery("");
  };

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
          <span className={cn("truncate", !label && "text-muted-foreground")}>
            {label || placeholder}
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
          {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin opacity-50" />}
        </div>
        <div className="max-h-64 overflow-auto p-1">
          {options.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">
              {loading ? "Buscando..." : emptyText}
            </div>
          ) : (
            options.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => choose(option)}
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
        </div>
      </PopoverContent>
    </Popover>
  );
}
