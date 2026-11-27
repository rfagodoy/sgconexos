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

/**
 * Cria e ESPERA o servidor gravar. Toda inclusão passa por aqui desde a 1.4.13:
 * o servidor pode recusar (Código SAP repetido), e a recusa precisa aparecer
 * antes de a tela seguir adiante. Falhou, a pessoa sai do cache e o erro sobe
 * para quem chamou.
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
    // O servidor devolve a pessoa como gravou (1.4.31: nome aparado, CNPJ sem
    // máscara, datas dele) — é ela que segue para a tela.
    const gravada = await upsertPessoa({ data: pessoa });
    cache.gravarLocal(gravada);
    return gravada;
  } catch (erro) {
    cache.removerLocal(pessoa.id);
    throw erro;
  } finally {
    cache.listaMudou();
  }
}

/**
 * Altera e ESPERA o servidor (1.4.31) — a tela de edição. Até a 1.4.30 o aviso
 * "Pessoa atualizada" vinha antes da resposta; agora o servidor também recusa
 * na edição (CPF/CNPJ de outra pessoa, regra de um campo alterado), e o aviso
 * de sucesso não pode aparecer antes da recusa. Na recusa, o cache volta ao
 * original e o erro sobe para a tela.
 */
export async function atualizarPessoaConfirmada(
  id: string,
  patch: Partial<Pessoa>,
): Promise<Pessoa> {
  const original = cache.obter(id);
  if (!original) throw new Error("Não foi possível salvar: recarregue a página e tente de novo.");
  const updated: Pessoa = { ...original, ...patch, id, atualizadoEm: new Date().toISOString() };
  try {
    const gravada = await upsertPessoa({ data: updated });
    cache.gravarLocal(gravada);
    return gravada;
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
    .then((gravada) => cache.gravarLocal(gravada))
    .catch((erro) => {
      console.error(`[pessoas] falha ao gravar ${id}`, erro);
      cache.gravarLocal(original);
      // A recusa do servidor tem a frase da regra (1.4.31: "Dados inválidos.
      // Código SAP: …"); sem ela, a frase de sempre.
      toast.error(
        lerRecusaSomenteConsulta(erro) ??
          (erro instanceof Error && erro.message
            ? `Não foi possível salvar a pessoa: ${erro.message}`
            : "Não foi possível salvar a pessoa. A alteração foi revertida."),
      );
    })
    .finally(cache.listaMudou);
  return updated;
}

/**
 * Exclui e ESPERA o servidor (1.4.31). Até a 1.4.30 a pessoa sumia da tela e o
 * aviso "Cadastro excluído." aparecia antes da resposta — e a exclusão de uma
 * pessoa em uso era recusada logo depois. Agora o aviso de sucesso só vem
 * depois do aceite, e a recusa diz quem usa a pessoa ("em uso por 3 conexos").
 * Devolve se excluiu; a recusa já vira aviso aqui.
 */
export async function deletePessoa(id: string): Promise<boolean> {
  try {
    await deletePessoaById({ data: { id } });
    cache.removerLocal(id);
    toast.success("Cadastro excluído.");
    return true;
  } catch (erro) {
    console.error(`[pessoas] falha ao excluir ${id}`, erro);
    toast.error(
      lerRecusaSomenteConsulta(erro) ??
        (erro instanceof Error && erro.message
          ? erro.message
          : "Não foi possível excluir a pessoa. Ela foi mantida."),
    );
    return false;
  } finally {
    cache.listaMudou();
  }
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
    .catch((erro) => {
      console.error(`[pessoas] falha ao alterar o status de ${id}`, erro);
      if (original) cache.gravarLocal(original);
      toast.error(lerRecusaSomenteConsulta(erro) ?? "Não foi possível alterar o status da pessoa.");
    })
    .finally(cache.listaMudou);
}
