import { toast } from "@/lib/toast";
import { fraseDaRecusa } from "./recusa";
import type { Contrato } from "./types";
import {
  getContratoById,
  upsertContrato,
  deleteContratoById,
  updateContratoFields,
} from "./actions";
import { criarCacheRegistros } from "@/lib/cadastros/cache-registros";

// (1.1.13) O store deixou de ser a tabela inteira: guarda só os contratos que
// alguém abriu, cada um buscado pelo id. A lista é paginada no servidor
// (`listContratosPagina`). Ver `@/lib/cadastros/cache-registros`.
const cache = criarCacheRegistros<Contrato>("contratos", (id) => getContratoById({ data: { id } }));

/** Marca o cache como velho sem recarregar. Ver `invalidarProdutos`. */
export function invalidarContratos(): void {
  cache.invalidar();
}

/** Muda a cada gravação feita por aqui — a lista paginada recarrega com ela. */
export const useVersaoListaContratos = cache.useVersaoLista;

export function useContrato(id: string | undefined): Contrato | undefined {
  return cache.useRegistro(id);
}

/** `true` enquanto o contrato ainda não chegou do servidor (evita o "não encontrado" piscando). */
export function useContratoCarregando(id: string | undefined): boolean {
  return cache.useCarregando(id);
}

/**
 * Inclui e devolve o contrato SÓ DEPOIS de o servidor aceitar (1.4.31) — `null`
 * se recusou, já com a frase da recusa na tela. Até a 1.4.30 a tela dizia
 * "Contrato cadastrado." antes da resposta; com o servidor aplicando as regras
 * do formulário a recusa ficou comum e chegava depois, contradizendo. O aviso
 * de sucesso é de quem chama (a frase muda com "salvar e novo").
 */
export async function createContrato(
  input: Omit<Contrato, "id" | "criadoEm" | "atualizadoEm">,
): Promise<Contrato | null> {
  const now = new Date().toISOString();
  const contrato: Contrato = {
    ...input,
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  cache.gravarLocal(contrato);
  try {
    await upsertContrato({ data: contrato });
    return contrato;
  } catch (erro) {
    // Até a 1.4.30 a recusa sumia em silêncio: o contrato saía do cache e
    // ninguém dizia por quê. Agora a frase do servidor vai para a tela.
    console.error("[contratos] falha ao incluir", erro);
    cache.removerLocal(contrato.id);
    toast.error(fraseDaRecusa(erro) ?? "Não foi possível cadastrar o contrato.");
    return null;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Grava a alteração e devolve se o servidor aceitou (1.4.31), pelo mesmo
 * motivo de `createContrato`: o "Contrato atualizado." só depois da resposta.
 */
export async function updateContrato(id: string, patch: Partial<Contrato>): Promise<boolean> {
  const original = cache.obter(id);
  if (!original) {
    // O upsert precisa do objeto inteiro (com as partes). Sem o registro em
    // cache, gravar só o patch apagaria o resto — melhor avisar do que perder.
    console.error(`[contratos] ${id} não está carregado; alteração não enviada`);
    toast.error("Não foi possível salvar: recarregue a página e tente de novo.");
    return false;
  }
  const updated: Contrato = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  cache.gravarLocal(updated);
  try {
    await upsertContrato({ data: updated });
    return true;
  } catch (erro) {
    console.error(`[contratos] falha ao gravar ${id}`, erro);
    // Reverte o otimismo: sem isto o usuário via o dado "salvo" que não gravou.
    cache.gravarLocal(original);
    toast.error(
      fraseDaRecusa(erro) ?? "Não foi possível salvar o contrato. A alteração foi revertida.",
    );
    return false;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Exclui e avisa SÓ DEPOIS de o servidor aceitar (1.4.31): até a 1.4.30 a tela
 * dizia "Contrato excluído." antes da resposta, e a recusa (contrato em uso)
 * chegava depois, contradizendo. Devolve se excluiu.
 */
export async function deleteContrato(id: string): Promise<boolean> {
  const backup = cache.obter(id);
  cache.removerLocal(id);
  try {
    await deleteContratoById({ data: { id } });
    toast.success("Contrato excluído.");
    return true;
  } catch (erro) {
    console.error(`[contratos] falha ao excluir ${id}`, erro);
    if (backup) cache.gravarLocal(backup);
    toast.error(fraseDaRecusa(erro) ?? "Não foi possível excluir o contrato. Ele foi mantido.");
    return false;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Ativa/inativa. Recebe o status ATUAL porque, na lista paginada, a linha não
 * está no cache — e grava só o campo (`updateContratoFields`), sem reescrever
 * as partes. Mesma permissão do botão: `contratos.alterar`. O aviso de
 * sucesso sai daqui, depois da resposta (1.4.31).
 */
export function toggleStatusContrato(id: string, statusAtual: Contrato["status"]): void {
  const status: Contrato["status"] = statusAtual === "ATIVO" ? "INATIVO" : "ATIVO";
  const original = cache.obter(id);
  if (original) cache.gravarLocal({ ...original, status, atualizadoEm: new Date().toISOString() });
  updateContratoFields({ data: { id, patch: { status } } })
    .then(() => toast.success(status === "INATIVO" ? "Contrato inativado." : "Contrato ativado."))
    .catch((erro) => {
      console.error(`[contratos] falha ao alterar o status de ${id}`, erro);
      if (original) cache.gravarLocal(original);
      toast.error(fraseDaRecusa(erro) ?? "Não foi possível alterar o status do contrato.");
    })
    .finally(cache.listaMudou);
}
