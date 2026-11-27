import { useSyncExternalStore } from "react";
import type { ConexoAudit, OrigemConexo } from "./types";
import type { Produto } from "@/lib/produtos/types";
import {
  listConexosAudit,
  deleteConexosByIds,
  substituirConexos,
  duplicarConexosServidor,
  gerarEstornoServidor,
  gerarRateioHerdeirosServidor,
} from "./actions";

// ─── Estado em memória (apenas auditoria; conexos são server-side/paginados) ───

let audit: ConexoAudit[] = [];
let auditInitialized = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((ouvinte) => ouvinte());
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Auditoria carregada sob demanda — só quando a aba Auditoria é aberta.
async function initAuditFromDB() {
  if (auditInitialized) return;
  auditInitialized = true;
  try {
    audit = await listConexosAudit({ data: { limit: 1000 } });
    emit();
  } catch (err) {
    console.error("[conexos] falha ao carregar auditoria:", err);
    auditInitialized = false;
  }
}

/** Recarrega só a auditoria (após importação/geração em massa). */
export async function reloadAudit(): Promise<void> {
  try {
    audit = await listConexosAudit({ data: { limit: 1000 } });
    auditInitialized = true;
    emit();
  } catch (err) {
    console.error("[conexos] falha ao recarregar auditoria:", err);
  }
}

export function useConexosAudit(): ConexoAudit[] {
  if (typeof window !== "undefined") initAuditFromDB();
  return useSyncExternalStore(
    subscribe,
    () => audit,
    () => [],
  );
}

/**
 * Relê a Auditoria depois de uma ação da grade, se a aba já foi aberta.
 *
 * Desde a 1.4.31 quem escreve o registro é o SERVIDOR, dentro da própria ação
 * (cópia, estorno, rateio, exclusão, Ctrl+Z/Ctrl+Y, geração). Até a 1.4.30 o
 * navegador montava o registro e o mandava por `upsertConexoAudit` — um server
 * function aberto que deixava qualquer um escrever na Auditoria.
 */
export function recarregarAuditoriaSeAberta(): void {
  if (auditInitialized) void reloadAudit();
}

// ─── Mutações (server-first: o servidor monta, grava e audita) ────────────────

/**
 * Colar como novas linhas. O servidor lê as linhas copiadas, monta as cópias
 * (`montarCopia` em `regras-gravacao.ts`: o que é do pagamento fica em branco),
 * reserva os números, grava e registra a Auditoria (1.4.31; antes tudo isso
 * era feito aqui, no navegador). Devolve os ids novos na ordem dos copiados.
 */
export async function duplicarConexos(ids: string[]): Promise<{
  ids: string[];
  copiados: string[];
  produtoId: string;
  origem: OrigemConexo;
}> {
  const resultado = await duplicarConexosServidor({ data: { ids } });
  recarregarAuditoriaSeAberta();
  return { ...resultado, origem: resultado.origem as OrigemConexo };
}

/** Estorno de um conexo — montado e gravado no servidor (1.4.31). */
export async function gerarEstorno(id: string, motivo?: string): Promise<{ id: string }> {
  const resultado = await gerarEstornoServidor({ data: { id, motivo } });
  recarregarAuditoriaSeAberta();
  return resultado;
}

/**
 * Rateio entre herdeiros (1.4.11). A conta e as travas (conexo pago, soma de
 * 100%, herdeiro em cada linha) ficam no servidor — ver `rateio.ts`. Devolve
 * os IDs criados, na ordem dos herdeiros.
 */
export async function gerarRateioHerdeiros(
  conexoId: string,
  herdeiros: Array<{ pessoaId: string; percentual: number }>,
): Promise<string[]> {
  const resultado = await gerarRateioHerdeirosServidor({ data: { conexoId, herdeiros } });
  recarregarAuditoriaSeAberta();
  return resultado.ids;
}

/**
 * Exclui conexos de um jeito que o Ctrl+Z desfaz (1.1.11): o servidor guarda a
 * linha inteira (`conexos_excluidos.dados`) e devolve o `lote` que a restaura.
 *
 * Até a 1.1.10 a exclusão também tirava do produto o item de ELENCO que ficava
 * sem conexo. Saiu: dependia do cadastro de produtos estar carregado na memória
 * da aba (na tela de Conexos quase nunca estava, e o item ficava), e a remoção
 * não tinha volta — o conexo restaurado apontaria para um elenco apagado.
 */
export async function deleteConexos(ids: string[]): Promise<{ lote: string; excluidos: string[] }> {
  if (!ids.length) return { lote: "", excluidos: [] };
  // A Auditoria é escrita pelo servidor, com os ids que ele de fato apagou.
  const resultado = await deleteConexosByIds({ data: { ids } });
  recarregarAuditoriaSeAberta();
  return resultado;
}

/**
 * Geração de conexos de um produto (botões "Gerar conexos"). Desde a 1.4.31 o
 * SERVIDOR monta as linhas a partir do elenco e do licenciamento / das
 * reexibições GRAVADOS (`substituirConexos`); daqui vão só os ids. Por isso
 * quem chama grava o produto e ESPERA a confirmação antes de gerar.
 */
export async function gerarConexosVenda(
  produto: Pick<Produto, "id" | "licenciamentos">,
  // Quem fez vem da sessão, no servidor; o parâmetro fica pela assinatura de quem chama.
  _meta?: { usuario?: string; usuarioNome?: string },
): Promise<{ criados: number; audit: ConexoAudit }> {
  // O ponto de partida é o primeiro licenciamento com contrato, como sempre.
  const licenciamentoId =
    produto.licenciamentos.find((licenciamento) => licenciamento.contratoId)?.id ?? null;
  const resultado = await substituirConexos({
    data: { produtoId: produto.id, origem: "VENDA", licenciamentoId },
  });
  recarregarAuditoriaSeAberta();
  return resultado;
}

export async function gerarConexosReexibicao(
  produto: Pick<Produto, "id">,
  /** Só esta reexibição; sem ela, todas as da obra. */
  reexibicaoId?: string,
  // Quem fez vem da sessão, no servidor; o parâmetro fica pela assinatura de quem chama.
  _meta?: { usuario?: string; usuarioNome?: string },
): Promise<{ criados: number; audit: ConexoAudit }> {
  const resultado = await substituirConexos({
    data: { produtoId: produto.id, origem: "REEXIBICAO", reexibicaoId: reexibicaoId ?? null },
  });
  recarregarAuditoriaSeAberta();
  return resultado;
}
