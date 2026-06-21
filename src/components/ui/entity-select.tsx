import * as React from "react";
import { AsyncSearchableSelect } from "./async-searchable-select";
import { searchPessoas, pessoasByIds } from "@/lib/pessoas/actions";
import { searchContratos, contratosByIds } from "@/lib/contratos/actions";
import { searchProdutos, produtosByIds } from "@/lib/produtos/actions";

interface BaseProps {
  value: string;
  onChange: (value: string) => void;
  /** Rótulo já conhecido do `value` (evita ida ao servidor ao montar). */
  initialLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}

// Combobox de PESSOA com busca server-side (não carrega as ~20k pessoas).
export function PessoaSelect(props: BaseProps) {
  const loadOptions = React.useCallback(
    (term: string) => searchPessoas({ data: { term, limit: 30 } }),
    [],
  );
  const resolveLabel = React.useCallback(async (id: string) => {
    const r = await pessoasByIds({ data: { ids: [id] } });
    return r[0]?.label;
  }, []);
  return (
    <AsyncSearchableSelect
      {...props}
      loadOptions={loadOptions}
      resolveLabel={resolveLabel}
      placeholder={props.placeholder ?? "Selecione a pessoa"}
      emptyText="Nenhuma pessoa."
    />
  );
}

// Combobox de CONTRATO com busca server-side (filtra por tipo, se informado).
export function ContratoSelect({
  tipo,
  ...props
}: BaseProps & { tipo?: "VENDA" | "SERVICOS_ARTISTICOS" }) {
  const loadOptions = React.useCallback(
    (term: string) => searchContratos({ data: { term, tipo, limit: 30 } }),
    [tipo],
  );
  const resolveLabel = React.useCallback(async (id: string) => {
    const r = await contratosByIds({ data: { ids: [id] } });
    return r[0]?.label;
  }, []);
  return (
    <AsyncSearchableSelect
      {...props}
      loadOptions={loadOptions}
      resolveLabel={resolveLabel}
      placeholder={props.placeholder ?? "Selecione o contrato"}
      emptyText="Nenhum contrato."
    />
  );
}

// Combobox de PRODUTO com busca server-side.
export function ProdutoSelect(props: BaseProps) {
  const loadOptions = React.useCallback(
    (term: string) => searchProdutos({ data: { term, limit: 30 } }),
    [],
  );
  const resolveLabel = React.useCallback(async (id: string) => {
    const r = await produtosByIds({ data: { ids: [id] } });
    return r[0]?.label;
  }, []);
  return (
    <AsyncSearchableSelect
      {...props}
      loadOptions={loadOptions}
      resolveLabel={resolveLabel}
      placeholder={props.placeholder ?? "Selecione o produto"}
      emptyText="Nenhum produto."
    />
  );
}

/** Resolve rótulos de várias pessoas de uma vez (para listas com muitos itens). */
export async function resolvePessoaLabels(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (uniq.length === 0) return new Map();
  const rows = await pessoasByIds({ data: { ids: uniq } });
  return new Map(rows.map((r) => [r.value, r.label]));
}

/** Resolve rótulos de vários contratos de uma vez. */
export async function resolveContratoLabels(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (uniq.length === 0) return new Map();
  const rows = await contratosByIds({ data: { ids: uniq } });
  return new Map(rows.map((r) => [r.value, r.label]));
}
