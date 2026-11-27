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
import { fraseDaRecusa } from "@/lib/contratos/recusa";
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
          fraseDaRecusa(erro) ??
          "Não foi possível salvar a alteração.",
      );
    }
    await scheduleRefetch();
  };

  /**
   * Várias células de uma vez — colar, desfazer (1.1.7). Os campos do próprio
   * conexo saem numa chamada só; os de cadastro, um a um. Uma recarga só no fim.
   * Devolve quantas ficaram de fora por conflito de versão.
   *
   * `desfazendo` (1.4.31): é o Ctrl+Z. Cada linha leva em `antes` o valor que
   * a edição tinha sobrescrito, e o servidor aceita pô-lo de volta mesmo que
   * seja um cadastro hoje inativo ou um valor da carga fora da regra. Sem
   * isso, um único desses recusava o bloco inteiro (o servidor confere o
   * pedido todo antes de gravar).
   */
  const onCellsEdit = async (
    edits: { rowId: string; colId: string; value: string }[],
    opcoes: { desfazendo?: boolean } = {},
  ) => {
    const coletor: ColetorLote = new Map();
    const erros: string[] = [];
    let naoGravadas = 0;
    const fonte = await linhasParaGravar(edits.map((edicao) => edicao.rowId));
    for (const edicao of edits) {
      try {
        await gravarCelula(contexto, edicao.rowId, edicao.colId, edicao.value, fonte, {
          coletor,
          desfazendo: opcoes.desfazendo,
        });
      } catch (err) {
        naoGravadas++;
        erros.push(
          lerConflito(err) ??
            fraseDaRecusa(err) ??
            (err instanceof Error ? err.message : String(err)),
        );
      }
    }
    let conflitos = 0;
    // Colunas de usuário: vão SÓ as chaves mexidas (1.4.31) — o servidor mescla
    // no JSON gravado, com trava. Até aqui o lote juntava o JSON inteiro da
    // linha como a aba o tinha, e uma aba velha apagava o que outra pessoa
    // pusera em outra coluna de usuário da mesma linha.
    const itens = [...coletor.entries()].map(([id, campos]) => ({
      id,
      patch: campos.patch,
      versao: campos.versao,
      // A trava de presença é por célula; com várias células numa linha não há
      // uma só para mandar — as ocupadas já foram puladas na tela.
      celula: campos.celulas.length === 1 ? campos.celulas[0] : undefined,
      antes: campos.antes,
      celulas: campos.celulas.length,
    }));
    for (let i = 0; i < itens.length; i += 2000) {
      const bloco = itens.slice(i, i + 2000);
      try {
        const resultado = await updateConexoFieldsLote({
          data: { itens: bloco.map(({ celulas: _celulas, ...item }) => item) },
        });
        conflitos += resultado.conflitos.length;
      } catch (err) {
        // O servidor confere o bloco inteiro antes de gravar: recusado, nada
        // dele foi gravado. A frase dele diz qual conexo e qual regra (1.4.31).
        naoGravadas += bloco.reduce((total, item) => total + item.celulas, 0);
        erros.push(
          lerConflito(err) ??
            lerRecusaSomenteConsulta(err) ??
            fraseDaRecusa(err) ??
            "Falha ao gravar parte das células.",
        );
      }
    }
    if (erros.length) {
      toast.error(
        `${naoGravadas.toLocaleString("pt-BR")} célula(s) não foram gravadas. Primeira: ${erros[0]}`,
      );
    }
    await scheduleRefetch();
    return { conflitos };
  };

  return { onCellEdit, onCellsEdit };
}
