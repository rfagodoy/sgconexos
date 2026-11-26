/**
 * Colunas de DOCUMENTO de pessoa na grade de Conexos (1.4.28).
 *
 * CPF, CNPJ e número de identificação (estrangeiro) da contratada e do
 * participante. Quem não tem `cadastros.pessoas.visualizar` não as recebe: o
 * servidor as tira da lista de colunas, dos filtros, da ordenação e dos
 * totalizadores (decisão de 24/11/2026, depois da auditoria de segurança). A
 * tela também as esconde do seletor de colunas, para não mostrar coluna vazia.
 *
 * Só ids constantes do catálogo (`columns-sql.ts`); sem código de servidor, a
 * tela importa este arquivo.
 */
export const COLUNAS_DE_DOCUMENTO: ReadonlySet<string> = new Set([
  "contratadaCpf",
  "contratadaCnpj",
  "contratadaNumeroIdentificacao",
  "participanteCpf",
  "participanteCnpj",
  "participanteNumeroIdentificacao",
]);

export const PERMISSAO_DOCUMENTOS = "cadastros.pessoas.visualizar";

export function podeVerDocumentos(permissoes: { has(p: string): boolean }): boolean {
  return permissoes.has(PERMISSAO_DOCUMENTOS);
}

/** A consulta da grade sem nenhuma referência a coluna de documento. */
export function consultaSemDocumentos<
  T extends {
    filters?: Record<string, unknown>;
    sort?: { id: string; dir: "asc" | "desc" } | null;
    totalizadores?: Record<string, unknown>;
  },
>(data: T): T {
  const semDoc = <V>(mapa: Record<string, V> | undefined) =>
    mapa &&
    Object.fromEntries(Object.entries(mapa).filter(([chave]) => !COLUNAS_DE_DOCUMENTO.has(chave)));
  return {
    ...data,
    filters: semDoc(data.filters),
    totalizadores: semDoc(data.totalizadores),
    sort: data.sort && COLUNAS_DE_DOCUMENTO.has(data.sort.id) ? null : data.sort,
  };
}
