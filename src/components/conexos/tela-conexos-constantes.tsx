/**
 * Tela de Conexos — chaves de preferência e constantes (1.4.25).
 *
 * Saiu de `src/routes/_app.conexos.tsx`, que tinha 4.447 linhas. O código é o
 * mesmo, movido sem alteração.
 */

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import { defaultFormatter } from "@/components/conexos/data-table";

// ─── EXPORT / IMPORT XLS ─────────────────────────────────────────────────────

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────

// ── Layout das colunas: é da VISÃO ──────────────────────────────────────────
// Visibilidade, ordem, fixação e largura eram preferências de CADA usuário nas
// chaves abaixo. Passaram a pertencer à visão (`VisaoSistema`).
// As chaves antigas só são LIDAS uma vez, para virar a "Minha visão" de quem
// já tinha configurado algo (ver `LAYOUT_MIGRADO`); depois ficam inertes.
// `conexos:cols:order:v1` (a ordem antiga) foi descartada por decisão — não
// entra na migração.
export const STORAGE_COLS = "conexos:cols:v1";
export const STORAGE_PINNED = "conexos:cols:pinned:v1";
/** As preferências da DataTable; só `larguras` interessa à migração. */
export const STORAGE_GRID = "grid:conexos:v1";
/** Marca que a configuração antiga deste usuário já virou visão. */
export const LAYOUT_MIGRADO = "conexos:layout-na-visao:v1";
/** Marca que as visões pessoais deste usuário já viraram compartilhadas. */
export const VISOES_COMPARTILHADAS = "conexos:visoes-compartilhadas:v1";
/** A última visão aplicada — é onde a grade reabre depois de recarregar. */
export const STORAGE_VISAO_ATUAL = "conexos:visao-atual:v1";
/** Lista vazia ESTÁVEL: uma `[]` nova a cada render refaria as colunas da grade. */
export const SEM_OCULTAS: string[] = [];

// Colunas calculadas (RF007) — recebem o ícone de calculadora no cabeçalho
// (mesmo indicador da coluna "Valor bruto do contrato").
export const RF007_CALC_IDS = new Set([
  "origemUnificada",
  "tipoParticipacao",
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "percCalculado",
  "valorPagarVendaElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "valorPagarReexibicaoParcial",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcEmAberto",
  "dcPagos",
]);

// ─── ROTA ────────────────────────────────────────────────────────────────────

/**
 * Célula de percentual com EXCEÇÃO do conexo: o valor efetivo com uma marca
 * âmbar, e a dica dizendo o que o contrato tem e como voltar a seguir o
 * contrato. Sem exceção, só o valor.
 */
export function marcaExcecaoPct(
  efetivo: unknown,
  excecao: unknown,
  doContrato: string | null | undefined,
) {
  const texto = defaultFormatter("percent", efetivo);
  if (excecao == null) return texto;
  const contrato = doContrato == null ? "nenhum %" : defaultFormatter("percent", doContrato);
  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={`Exceção deste conexo. O contrato tem ${contrato}. Apague a célula para voltar a seguir o contrato.`}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
      />
      {texto}
    </span>
  );
}
