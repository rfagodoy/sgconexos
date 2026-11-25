import { toast } from "@/lib/toast";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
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

export function createContrato(
  input: Omit<Contrato, "id" | "criadoEm" | "atualizadoEm">,
): Contrato {
  const now = new Date().toISOString();
  const contrato: Contrato = {
    ...input,
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  cache.gravarLocal(contrato);
  upsertContrato({ data: contrato })
    .catch(() => cache.removerLocal(contrato.id))
    .finally(cache.listaMudou);
  return contrato;
}

export function updateContrato(id: string, patch: Partial<Contrato>): Contrato | undefined {
  const original = cache.obter(id);
  if (!original) {
    // O upsert precisa do objeto inteiro (com as partes). Sem o registro em
    // cache, gravar só o patch apagaria o resto — melhor avisar do que perder.
    console.error(`[contratos] ${id} não está carregado; alteração não enviada`);
    toast.error("Não foi possível salvar: recarregue a página e tente de novo.");
    return undefined;
  }
  const updated: Contrato = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  cache.gravarLocal(updated);
  upsertContrato({ data: updated })
    .catch((erro) => {
      console.error(`[contratos] falha ao gravar ${id}`, erro);
      // Reverte o otimismo: sem isto o usuário via o dado "salvo" que não gravou.
      cache.gravarLocal(original);
      toast.error(
        lerRecusaSomenteConsulta(erro) ??
          "Não foi possível salvar o contrato. A alteração foi revertida.",
      );
    })
    .finally(cache.listaMudou);
  return updated;
}

export function deleteContrato(id: string): void {
  const backup = cache.obter(id);
  cache.removerLocal(id);
  deleteContratoById({ data: { id } })
    .catch((erro) => {
      console.error(`[contratos] falha ao excluir ${id}`, erro);
      if (backup) cache.gravarLocal(backup);
      toast.error(
        lerRecusaSomenteConsulta(erro) ?? "Não foi possível excluir o contrato. Ele foi mantido.",
      );
    })
    .finally(cache.listaMudou);
}

/**
 * Ativa/inativa. Recebe o status ATUAL porque, na lista paginada, a linha não
 * está no cache — e grava só o campo (`updateContratoFields`), sem reescrever
 * as partes. Mesma permissão do botão: `contratos.alterar`.
 */
export function toggleStatusContrato(id: string, statusAtual: Contrato["status"]): void {
  const status: Contrato["status"] = statusAtual === "ATIVO" ? "INATIVO" : "ATIVO";
  const original = cache.obter(id);
  if (original) cache.gravarLocal({ ...original, status, atualizadoEm: new Date().toISOString() });
  updateContratoFields({ data: { id, patch: { status } } })
    .catch((erro) => {
      console.error(`[contratos] falha ao alterar o status de ${id}`, erro);
      if (original) cache.gravarLocal(original);
      toast.error(
        lerRecusaSomenteConsulta(erro) ?? "Não foi possível alterar o status do contrato.",
      );
    })
    .finally(cache.listaMudou);
}
