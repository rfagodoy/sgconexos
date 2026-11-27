import { toast } from "@/lib/toast";
import { fraseDaRecusa } from "@/lib/contratos/recusa";
import type { Produto, ReexibicaoItem } from "./types";
import {
  getProdutoById,
  upsertProduto,
  deleteProdutoById,
  updateProdutoFields,
  updateReexibicaoFields,
} from "./actions";
import { criarCacheRegistros } from "@/lib/cadastros/cache-registros";

// (1.1.13) O store deixou de ser a tabela inteira (`listProdutos`: todos os
// produtos com todos os filhos, 46 MB com 200 mil conexos). Guarda só os
// produtos que alguém abriu, cada um buscado pelo id; a lista é paginada no
// servidor (`listProdutosPagina`). Ver `@/lib/cadastros/cache-registros`.
const cache = criarCacheRegistros<Produto>("produtos", (id) => getProdutoById({ data: { id } }));

/**
 * Marca o cache como velho SEM recarregar.
 *
 * Depois de uma importação em massa, a tela de Conexos precisa que os cadastros
 * sejam relidos — mas ela não os usa, e buscá-los dali seria pagar por um cache
 * que ninguém naquela tela lê (ver F7.1). Invalidar é o que essa tela precisa:
 * quem abrir Produtos depois busca do banco, na hora em que realmente precisa.
 */
export function invalidarProdutos(): void {
  cache.invalidar();
}

/** Muda a cada gravação feita por aqui — a lista paginada recarrega com ela. */
export const useVersaoListaProdutos = cache.useVersaoLista;

export function useProduto(id: string | undefined): Produto | undefined {
  return cache.useRegistro(id);
}

/** `true` enquanto o produto ainda não chegou do servidor (evita o "não encontrado" piscando). */
export function useProdutoCarregando(id: string | undefined): boolean {
  return cache.useCarregando(id);
}

/** O produto, se já estiver em cache (não busca). */
export function getProduto(id: string): Produto | undefined {
  return cache.obter(id);
}

/**
 * Inclui e devolve o produto SÓ DEPOIS de o servidor aceitar (1.4.31) — `null`
 * se recusou, já com a frase da recusa na tela. Até a 1.4.30 a tela dizia
 * "Produto salvo." e abria o produto antes da resposta; com o servidor
 * aplicando as regras do formulário a recusa ficou comum e chegava depois.
 */
export async function createProduto(
  input: Omit<Produto, "id" | "criadoEm" | "atualizadoEm">,
): Promise<Produto | null> {
  const now = new Date().toISOString();
  const produto: Produto = {
    ...input,
    id: `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  cache.gravarLocal(produto);
  try {
    await upsertProduto({ data: produto });
    return produto;
  } catch (err) {
    console.error("[produtos] falha ao salvar no banco:", err);
    toast.error(fraseDaRecusa(err) ?? "Falha ao salvar o produto no banco de dados.");
    cache.removerLocal(produto.id);
    return null;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Como `updateProduto`, mas espera o servidor e devolve se ele aceitou
 * (1.4.31): o formulário só diz "Produto salvo." depois da resposta.
 */
export async function salvarProduto(id: string, patch: Partial<Produto>): Promise<boolean> {
  const original = cache.obter(id);
  if (!original) {
    console.error(`[produtos] ${id} não está carregado; alteração não enviada`);
    toast.error("Não foi possível salvar: recarregue a página e tente de novo.");
    return false;
  }
  const updated: Produto = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  cache.gravarLocal(updated);
  try {
    await upsertProduto({ data: updated });
    return true;
  } catch (erro) {
    console.error(`[produtos] falha ao gravar ${id}`, erro);
    cache.gravarLocal(original);
    toast.error(
      fraseDaRecusa(erro) ?? "Não foi possível salvar o produto. A alteração foi revertida.",
    );
    return false;
  } finally {
    cache.listaMudou();
  }
}

export function updateProduto(id: string, patch: Partial<Produto>): Produto | undefined {
  const original = cache.obter(id);
  if (!original) {
    // O upsert precisa do objeto inteiro (com os filhos). Sem o registro em
    // cache, gravar só o patch apagaria o resto — melhor avisar do que perder.
    console.error(`[produtos] ${id} não está carregado; alteração não enviada`);
    toast.error("Não foi possível salvar: recarregue a página e tente de novo.");
    return undefined;
  }
  const updated: Produto = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  cache.gravarLocal(updated);
  upsertProduto({ data: updated })
    .catch((erro) => {
      console.error(`[produtos] falha ao gravar ${id}`, erro);
      cache.gravarLocal(original);
      toast.error(
        fraseDaRecusa(erro) ?? "Não foi possível salvar o produto. A alteração foi revertida.",
      );
    })
    .finally(cache.listaMudou);
  return updated;
}

// ── Edição inline (grid de Conexos): patch parcial otimista + persistência ────
// por id, SEM reescrever os filhos (evita a violação de FK do upsert completo).
// Retornam a promise da gravação para o chamador poder aguardar antes do refetch.
// O cache só é atualizado se o produto estiver nele: a gravação não depende dele.

export function patchProdutoFields(id: string, patch: Partial<Produto>): Promise<unknown> {
  const produto = cache.obter(id);
  if (produto)
    cache.gravarLocal({ ...produto, ...patch, id, atualizadoEm: new Date().toISOString() });
  return updateProdutoFields({ data: { id, patch } })
    .catch((err) => {
      console.error(`[produtos] falha ao gravar campos de ${id}`, err);
      // A frase do servidor (1.4.31): a grade passa a recusar o que o
      // formulário recusa, e a pessoa precisa saber qual regra foi.
      toast.error(fraseDaRecusa(err) ?? "Não foi possível salvar a alteração no produto.");
    })
    .finally(cache.listaMudou);
}

export function patchReexibicaoFields(
  produtoId: string,
  rxId: string,
  patch: Partial<ReexibicaoItem>,
): Promise<unknown> {
  const produto = cache.obter(produtoId);
  if (produto)
    cache.gravarLocal({
      ...produto,
      reexibicoes: produto.reexibicoes.map((reexibicao) =>
        reexibicao.id === rxId ? { ...reexibicao, ...patch } : reexibicao,
      ),
    });
  return updateReexibicaoFields({ data: { id: rxId, patch } }).catch((err) => {
    console.error(`[produtos] falha ao gravar reexibição ${rxId}`, err);
    toast.error(fraseDaRecusa(err) ?? "Não foi possível salvar a alteração na reexibição.");
  });
}

/**
 * Exclui e avisa SÓ DEPOIS de o servidor aceitar (1.4.31): até a 1.4.30 a tela
 * dizia "Produto excluído." antes da resposta, e a recusa (produto em uso)
 * chegava depois, contradizendo. Devolve se excluiu.
 */
export async function deleteProduto(id: string): Promise<boolean> {
  const backup = cache.obter(id);
  cache.removerLocal(id);
  try {
    await deleteProdutoById({ data: { id } });
    toast.success("Produto excluído.");
    return true;
  } catch (erro) {
    console.error(`[produtos] falha ao excluir ${id}`, erro);
    if (backup) cache.gravarLocal(backup);
    toast.error(fraseDaRecusa(erro) ?? "Não foi possível excluir o produto. Ele foi mantido.");
    return false;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Ativa/inativa. Recebe o status ATUAL porque, na lista paginada, a linha não
 * está no cache — e grava só o campo (`updateProdutoFields`), sem reescrever
 * os filhos. Mesma permissão do botão: `produtos.alterar`. O aviso de sucesso
 * sai daqui, depois da resposta (1.4.31).
 */
export function toggleStatusProduto(id: string, statusAtual: Produto["status"]): void {
  if (statusAtual === "RASCUNHO") return;
  const status: Produto["status"] = statusAtual === "ATIVO" ? "INATIVO" : "ATIVO";
  const original = cache.obter(id);
  if (original) cache.gravarLocal({ ...original, status, atualizadoEm: new Date().toISOString() });
  updateProdutoFields({ data: { id, patch: { status } } })
    .then(() => toast.success(status === "INATIVO" ? "Produto inativado." : "Produto ativado."))
    .catch((erro) => {
      console.error(`[produtos] falha ao alterar o status de ${id}`, erro);
      if (original) cache.gravarLocal(original);
      toast.error(fraseDaRecusa(erro) ?? "Não foi possível alterar o status do produto.");
    })
    .finally(cache.listaMudou);
}
