import * as React from "react";
import { AsyncSearchableSelect } from "./async-searchable-select";
import { searchPessoas, pessoasByIds } from "@/lib/pessoas/actions";
import type { TipoCadastro } from "@/lib/pessoas/types";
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
  /** Avisa o rótulo da seleção (ver `AsyncSearchableSelect`). */
  onLabelChange?: (label: string | undefined) => void;
}

// Combobox de PESSOA com busca server-side (não carrega as ~20k pessoas).
export function PessoaSelect({
  tipos,
  ...props
}: BaseProps & {
  /** Só estes tipos de cadastro. Passe uma constante: a identidade é dependência. */
  tipos?: readonly TipoCadastro[];
}) {
  const loadOptions = React.useCallback(
    (term: string) =>
      searchPessoas({ data: { term, limit: 30, tipos: tipos ? [...tipos] : undefined } }),
    [tipos],
  );
  const resolveLabel = React.useCallback(async (id: string) => {
    const resultado = await pessoasByIds({ data: { ids: [id] } });
    return resultado[0]?.label;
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
    const resultado = await contratosByIds({ data: { ids: [id] } });
    return resultado[0]?.label;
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
    const resultado = await produtosByIds({ data: { ids: [id] } });
    return resultado[0]?.label;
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
