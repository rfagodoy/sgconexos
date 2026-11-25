/**
 * Edição de célula na grade de Conexos: uma célula (`onCellEdit`) ou várias de
 * uma vez — colar, desfazer (`onCellsEdit`). Grava, mostra o conflito de
 * versão quando outra pessoa chegou antes, e recarrega a grade no fim.
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30, 2ª parte), sem mudar
 * comportamento. O que vai para onde está em `gravar-celula.ts`; a pilha do
 * Ctrl+Z mora na DataTable, e a presença em `use-presenca.ts`.
 */
import { toast } from "@/lib/toast";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import { updateConexoFieldsLote } from "@/lib/conexos/actions";
import { lerConflito } from "@/lib/conexos/conflito";
import type { ConexoRow } from "@/lib/conexos/derive";
import { gravarCelula, type ColetorLote, type ContextoGravacao } from "@/lib/conexos/gravar-celula";

export function useEdicaoCelula({
  rows,
  contexto,
  buscarLinhasPorId,
  scheduleRefetch,
}: {
  /** As linhas da página. */
  rows: ConexoRow[];
  contexto: ContextoGravacao;
  /** Linhas pelo ID, ignorando filtro e página. */
  buscarLinhasPorId: (ids: string[]) => Promise<ConexoRow[]>;
  /** Recarga da grade; a promessa resolve quando o valor novo já está nela. */
  scheduleRefetch: () => Promise<void>;
}) {
  /**
   * As linhas da página MAIS as que a edição precisa e já não estão nela (1.1.8).
   *
   * Uma linha some da página quando a edição a tira do filtro. O Ctrl+Z dessa
   * edição precisa dela (é dela que `gravarCelula` tira o cadastro de origem e a
   * versão), e sem ela a gravação era descartada em silêncio — o desfazer não
   * desfazia nada. As que faltam vêm do servidor pelo ID, ignorando o filtro.
   */
  const linhasParaGravar = async (ids: string[]): Promise<ConexoRow[]> => {
    const naPagina = new Set(rows.filter(Boolean).map((linha) => linha.id));
    const faltam = [...new Set(ids)].filter((id) => !naPagina.has(id));
    if (!faltam.length) return rows;
    return [...rows, ...(await buscarLinhasPorId(faltam))];
  };

  // Edição interativa na grade: persiste no cadastro correspondente e recarrega
  // a página (campos derivados/relacionados podem mudar em várias linhas).
  // Aguarda a gravação antes do refetch (debounced) para a alteração refletir.
  // Aguarda a gravação E o recarregamento. A DataTable usa esta promessa para
  // manter a célula marcada como "salvando" até o valor novo aparecer de fato —
  // antes, a marca sumiria no fim do UPDATE e a grade seguiria mostrando o valor
  // antigo por segundos.
  const onCellEdit = async (rowId: string, colId: string, value: string) => {
    try {
      await gravarCelula(contexto, rowId, colId, value, await linhasParaGravar([rowId]));
    } catch (erro) {
      // Recusa do servidor (CPF inválido, documento de outra pessoa…): a
      // frase dele vai para a tela; a recarga logo abaixo devolve o valor.
      toast.error(
        lerConflito(erro) ??
          lerRecusaSomenteConsulta(erro) ??
          "Não foi possível salvar a alteração.",
      );
    }
    await scheduleRefetch();
  };

  /**
   * Várias células de uma vez — colar, desfazer (1.1.7). Os campos do próprio
   * conexo saem numa chamada só; os de cadastro, um a um. Uma recarga só no fim.
   * Devolve quantas ficaram de fora por conflito de versão.
   */
  const onCellsEdit = async (edits: { rowId: string; colId: string; value: string }[]) => {
    const coletor: ColetorLote = new Map();
    const erros: string[] = [];
    const fonte = await linhasParaGravar(edits.map((edicao) => edicao.rowId));
    for (const edicao of edits) {
      try {
        await gravarCelula(contexto, edicao.rowId, edicao.colId, edicao.value, fonte, { coletor });
      } catch (err) {
        erros.push(lerConflito(err) ?? (err instanceof Error ? err.message : String(err)));
      }
    }
    let conflitos = 0;
    const itens = [...coletor.entries()].map(([id, campos]) => {
      // Colunas de usuário: o lote juntou só as chaves mexidas; aqui elas
      // voltam para o JSON inteiro da linha, senão as outras seriam apagadas.
      const raw = fonte.find((linha) => linha && linha.id === id)?._raw;
      const patch = campos.patch.customFields
        ? {
            ...campos.patch,
            customFields: Object.fromEntries(
              Object.entries({
                ...(raw?.customFields ?? {}),
                ...(campos.patch.customFields as Record<string, unknown>),
              }).filter(([, valor]) => valor !== undefined),
            ),
          }
        : campos.patch;
      // A trava de presença é por célula; com várias células numa linha não há
      // uma só para mandar — as ocupadas já foram puladas na tela.
      return {
        id,
        patch,
        versao: campos.versao,
        celula: campos.celulas.length === 1 ? campos.celulas[0] : undefined,
      };
    });
    for (let i = 0; i < itens.length; i += 2000) {
      try {
        const resultado = await updateConexoFieldsLote({
          data: { itens: itens.slice(i, i + 2000) },
        });
        conflitos += resultado.conflitos.length;
      } catch (err) {
        erros.push(lerConflito(err) ?? "Falha ao gravar parte das células.");
      }
    }
    if (erros.length) {
      toast.error(
        `${erros.length.toLocaleString("pt-BR")} célula(s) não foram gravadas. Primeira: ${erros[0]}`,
      );
    }
    await scheduleRefetch();
    return { conflitos };
  };

  return { onCellEdit, onCellsEdit };
}
