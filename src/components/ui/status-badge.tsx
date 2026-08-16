/**
 * Marca de status de um registro (Ativo / Rascunho / Inativo).
 *
 * O arquivo carregava também um `StatusBadge` genérico com nove categorias
 * (pago, pendente, aprovado, cancelado…), a tabela de estilos delas e um
 * `inferStatusKind` que adivinhava a categoria pelo texto. Nada disso era
 * renderizado em lugar nenhum — a situação de pagamento é desenhada pela própria
 * grade. Saiu na limpeza da auditoria (F3.5).
 */
export function RecordStatus({ status }: { status: string }) {
  if (status === "ATIVO")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Ativo
      </span>
    );
  if (status === "RASCUNHO")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Rascunho
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />
      Inativo
    </span>
  );
}
