import { toast } from "@/lib/toast";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import type { Pessoa } from "./types";
import { getPessoaById, upsertPessoa, deletePessoaById, updatePessoaFields } from "./actions";
import { criarCacheRegistros } from "@/lib/cadastros/cache-registros";

// (1.1.13) O store deixou de ser a tabela inteira: guarda só as pessoas que
// alguém abriu, cada uma buscada pelo id. A lista é paginada no servidor
// (`listPessoasPagina`). Ver `@/lib/cadastros/cache-registros`.
const cache = criarCacheRegistros<Pessoa>("pessoas", (id) => getPessoaById({ data: { id } }));

/** Marca o cache como velho sem recarregar. Ver `invalidarProdutos`. */
export function invalidarPessoas(): void {
  cache.invalidar();
}

/** Muda a cada gravação feita por aqui — a lista paginada recarrega com ela. */
export const useVersaoListaPessoas = cache.useVersaoLista;

export function usePessoa(id: string | undefined): Pessoa | undefined {
  return cache.useRegistro(id);
}

/** `true` enquanto a pessoa ainda não chegou do servidor (evita o "não encontrado" piscando). */
export function usePessoaCarregando(id: string | undefined): boolean {
  return cache.useCarregando(id);
}

export function createPessoa(input: Omit<Pessoa, "id" | "criadoEm" | "atualizadoEm">): Pessoa {
  const now = new Date().toISOString();
  const pessoa: Pessoa = {
    ...input,
    id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  cache.gravarLocal(pessoa);
  upsertPessoa({ data: pessoa })
    .catch((e) => {
      console.error(`[pessoas] falha ao criar ${pessoa.id}`, e);
      cache.removerLocal(pessoa.id);
      toast.error(
        lerRecusaSomenteConsulta(e) ?? "Não foi possível criar a pessoa. O cadastro foi desfeito.",
      );
    })
    .finally(cache.listaMudou);
  return pessoa;
}

/**
 * Cria e ESPERA o servidor gravar (1.4.0): a inclusão pela grade de Conexos
 * usa a pessoa logo em seguida, na troca de participante, que precisa dela no
 * banco. Falhou, a pessoa sai do cache e o erro sobe para quem chamou.
 */
export async function criarPessoaConfirmada(
  input: Omit<Pessoa, "id" | "criadoEm" | "atualizadoEm">,
): Promise<Pessoa> {
  const now = new Date().toISOString();
  const pessoa: Pessoa = {
    ...input,
    id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  cache.gravarLocal(pessoa);
  try {
    await upsertPessoa({ data: pessoa });
    return pessoa;
  } catch (e) {
    cache.removerLocal(pessoa.id);
    throw e;
  } finally {
    cache.listaMudou();
  }
}

export function updatePessoa(id: string, patch: Partial<Pessoa>): Pessoa | undefined {
  const original = cache.obter(id);
  if (!original) {
    // O upsert precisa do objeto inteiro. Sem o registro em cache, gravar só o
    // patch apagaria os outros campos — melhor avisar do que perder dado.
    console.error(`[pessoas] ${id} não está carregada; alteração não enviada`);
    toast.error("Não foi possível salvar: recarregue a página e tente de novo.");
    return undefined;
  }
  const updated: Pessoa = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  cache.gravarLocal(updated);
  upsertPessoa({ data: updated })
    .catch((e) => {
      console.error(`[pessoas] falha ao gravar ${id}`, e);
      cache.gravarLocal(original);
      toast.error(
        lerRecusaSomenteConsulta(e) ??
          "Não foi possível salvar a pessoa. A alteração foi revertida.",
      );
    })
    .finally(cache.listaMudou);
  return updated;
}

export function deletePessoa(id: string): void {
  const backup = cache.obter(id);
  cache.removerLocal(id);
  deletePessoaById({ data: { id } })
    .catch((e) => {
      console.error(`[pessoas] falha ao excluir ${id}`, e);
      if (backup) cache.gravarLocal(backup);
      toast.error(
        lerRecusaSomenteConsulta(e) ?? "Não foi possível excluir a pessoa. Ela foi mantida.",
      );
    })
    .finally(cache.listaMudou);
}

/**
 * Ativa/inativa. Recebe o status ATUAL porque, na lista paginada, a linha não
 * está no cache — e grava só o campo (`updatePessoaFields`), sem precisar do
 * objeto inteiro. Mesma permissão do botão: `cadastros.pessoas.alterar`.
 */
export function toggleStatus(id: string, statusAtual: Pessoa["status"]): void {
  const status: Pessoa["status"] = statusAtual === "ATIVO" ? "INATIVO" : "ATIVO";
  const original = cache.obter(id);
  if (original) cache.gravarLocal({ ...original, status, atualizadoEm: new Date().toISOString() });
  updatePessoaFields({ data: { id, patch: { status } } })
    .catch((e) => {
      console.error(`[pessoas] falha ao alterar o status de ${id}`, e);
      if (original) cache.gravarLocal(original);
      toast.error(lerRecusaSomenteConsulta(e) ?? "Não foi possível alterar o status da pessoa.");
    })
    .finally(cache.listaMudou);
}
