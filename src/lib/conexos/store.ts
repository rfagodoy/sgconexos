import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit } from "./types";
import type { Produto } from "@/lib/produtos/types";

const STORAGE_KEY = "conexos:conexos:v1";
const AUDIT_KEY = "conexos:conexos-audit:v1";

let items: Conexo[] = load<Conexo>(STORAGE_KEY);
let audit: ConexoAudit[] = load<ConexoAudit>(AUDIT_KEY);
const listeners = new Set<() => void>();

function load<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.localStorage.setItem(AUDIT_KEY, JSON.stringify(audit));
  } catch {
    /* ignore */
  }
}

function emit() {
  persist();
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useConexos(): Conexo[] {
  return useSyncExternalStore(subscribe, () => items, () => items);
}

export function useConexosAudit(): ConexoAudit[] {
  return useSyncExternalStore(subscribe, () => audit, () => audit);
}

export function getConexosByProduto(produtoId: string): Conexo[] {
  return items.filter((c) => c.produtoId === produtoId);
}

export function getConexo(id: string): Conexo | undefined {
  return items.find((c) => c.id === id);
}

/**
 * Verifica se o conexo está bloqueado para recálculo automático.
 * Considera tanto a flag explícita `bloqueado` quanto a situação atual.
 */
export function isConexoBloqueado(
  c: Conexo,
  situacoesPagasIds: string[],
): boolean {
  if (c.bloqueado) return true;
  if (c.situacaoPagamentoId && situacoesPagasIds.includes(c.situacaoPagamentoId))
    return true;
  return false;
}

export function updateConexo(id: string, patch: Partial<Conexo>): Conexo | undefined {
  let updated: Conexo | undefined;
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, ...patch, id: c.id };
    return updated;
  });
  emit();
  return updated;
}

/**
 * Gera um conexo complementar (origem herdada do original) contendo APENAS
 * a diferença financeira em relação ao registro pago original.
 * O registro original NÃO é modificado.
 */
export function gerarComplemento(
  original: Conexo,
  diffs: Partial<Conexo>,
  motivo: string,
): Conexo {
  const now = new Date().toISOString();
  const novo: Conexo = {
    ...original,
    ...diffs,
    id: uid("cx"),
    bloqueado: false,
    complementoDeId: original.id,
    motivoComplemento: motivo,
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
    criadoEm: now,
  };
  items = [novo, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: 1,
    detalhes: `Complemento gerado para conexo ${original.id}: ${motivo}`,
    criadoEm: now,
  };
  audit = [entry, ...audit];

  emit();
  return novo;
}


const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Importa registros históricos em lote. Cria conexos "legados" sem
 * exigir vínculo rígido com produto/contrato/pessoa e registra auditoria
 * com usuário e arquivo de origem.
 */
export function importarConexosHistoricos(
  registros: Array<Omit<Conexo, "id" | "criadoEm">>,
  meta: {
    arquivoNome: string;
    usuario?: string;
    usuarioNome?: string;
    erros?: number;
    avisos?: number;
  },
): { criados: number; audit: ConexoAudit } {
  const now = new Date().toISOString();
  const novos: Conexo[] = registros.map((r) => ({
    ...r,
    id: uid("cx"),
    criadoEm: now,
  }));
  items = [...novos, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: "",
    origem: "IMPORTACAO",
    quantidade: novos.length,
    detalhes: `Importação histórica: ${novos.length} registros do arquivo "${meta.arquivoNome}"`,
    criadoEm: now,
    usuario: meta.usuario,
    usuarioNome: meta.usuarioNome,
    tipo: "IMPORTACAO",
    arquivoNome: meta.arquivoNome,
    erros: meta.erros,
    avisos: meta.avisos,
  };
  audit = [entry, ...audit];
  emit();
  return { criados: novos.length, audit: entry };
}

/**
 * Aplica patches de atualização em massa nos conexos correspondentes.
 * Registros bloqueados devem ter sido filtrados pela camada de validação.
 */
export function atualizarConexosEmMassa(
  patches: Array<{ id: string; changes: Partial<Conexo>; changedFields: Array<{ field: string; before: unknown; after: unknown }> }>,
  meta: {
    arquivoNome: string;
    usuario?: string;
    usuarioNome?: string;
    avisos?: number;
    erros?: number;
  },
): { atualizados: number; audit: ConexoAudit } {
  const now = new Date().toISOString();
  const ids = new Set(patches.map((p) => p.id));
  const map = new Map(patches.map((p) => [p.id, p.changes] as const));
  let atualizados = 0;
  items = items.map((c) => {
    if (!ids.has(c.id)) return c;
    atualizados++;
    return { ...c, ...map.get(c.id)!, id: c.id };
  });
  const detalhes = patches
    .slice(0, 5)
    .map((p) => `${p.id}: ${p.changedFields.map((f) => f.field).join(", ")}`)
    .join(" | ");
  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: "",
    origem: "IMPORTACAO",
    quantidade: atualizados,
    detalhes: `Atualização em massa: ${atualizados} registros do arquivo "${meta.arquivoNome}"${detalhes ? ` — ${detalhes}${patches.length > 5 ? "…" : ""}` : ""}`,
    criadoEm: now,
    usuario: meta.usuario,
    usuarioNome: meta.usuarioNome,
    tipo: "ATUALIZACAO",
    arquivoNome: meta.arquivoNome,
    erros: meta.erros,
    avisos: meta.avisos,
  };
  audit = [entry, ...audit];
  emit();
  return { atualizados, audit: entry };
}



/**
 * Gera um registro de conexo (origem = VENDA) para cada membro do elenco do produto.
 * Substitui conexos de venda anteriores do mesmo produto para evitar duplicidade.
 */
export function gerarConexosVenda(produto: Produto): {
  criados: number;
  audit: ConexoAudit;
} {
  // Remove conexos de venda anteriores do produto (regeração idempotente).
  items = items.filter(
    (c) => !(c.produtoId === produto.id && c.origem === "VENDA"),
  );

  const now = new Date().toISOString();
  const primeiroLicVenda = produto.licenciamentos.find((l) => l.contratoId);

  const novos: Conexo[] = produto.elenco.map((e) => ({
    id: uid("cx"),
    produtoId: produto.id,
    contratoId: e.contratoId,
    elencoItemId: e.id,
    pessoaId: e.pessoaId,
    funcaoId: e.funcaoId,
    papel: e.papel,
    origem: "VENDA",
    licenciamentoId: primeiroLicVenda?.id,
    criadoEm: now,
  }));

  items = [...novos, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: produto.id,
    origem: "VENDA",
    quantidade: novos.length,
    detalhes: `Gerados ${novos.length} conexos de venda para "${produto.titulo}"`,
    criadoEm: now,
  };
  audit = [entry, ...audit];

  emit();
  return { criados: novos.length, audit: entry };
  emit();
  return { criados: novos.length, audit: entry };
}

/**
 * Gera um registro de conexo (origem = REEXIBICAO) para cada combinação
 * de reexibição × integrante do elenco. Substitui gerações anteriores de
 * reexibição do mesmo produto (idempotente).
 */
export function gerarConexosReexibicao(
  produto: Produto,
  reexibicaoId?: string,
): { criados: number; audit: ConexoAudit } {
  const reexibicoes = reexibicaoId
    ? produto.reexibicoes.filter((r) => r.id === reexibicaoId)
    : produto.reexibicoes;

  // Remove conexos de reexibição anteriores do escopo solicitado.
  items = items.filter((c) => {
    if (c.produtoId !== produto.id || c.origem !== "REEXIBICAO") return true;
    if (!reexibicaoId) return false;
    return c.reexibicaoId !== reexibicaoId;
  });

  const now = new Date().toISOString();
  const novos: Conexo[] = [];
  for (const rx of reexibicoes) {
    for (const e of produto.elenco) {
      novos.push({
        id: uid("cx"),
        produtoId: produto.id,
        contratoId: e.contratoId,
        elencoItemId: e.id,
        pessoaId: e.pessoaId,
        funcaoId: e.funcaoId,
        papel: e.papel,
        origem: "REEXIBICAO",
        reexibicaoId: rx.id,
        criadoEm: now,
      });
    }
  }

  items = [...novos, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: produto.id,
    origem: "REEXIBICAO",
    quantidade: novos.length,
    detalhes: reexibicaoId
      ? `Gerados ${novos.length} conexos de reexibição (1 reexibição) para "${produto.titulo}"`
      : `Gerados ${novos.length} conexos de reexibição (${reexibicoes.length} reexibições) para "${produto.titulo}"`,
    criadoEm: now,
  };
  audit = [entry, ...audit];

  emit();
  return { criados: novos.length, audit: entry };
}
