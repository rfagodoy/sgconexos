import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit } from "./types";
import type { Produto } from "@/lib/produtos/types";
import { getProduto, updateProduto } from "@/lib/produtos/store";
import { origemDespesaStore } from "@/lib/lookups/stores";
import {
  listConexos,
  listConexosAudit,
  upsertConexo,
  upsertConexosBatch,
  deleteConexoById,
  substituirConexos,
  upsertConexoAudit,
} from "./actions";

/**
 * Resolve o id do cadastro "Origem da despesa" cujo nome corresponde ao termo
 * (ex.: "venda", "reexib"). Usado para preencher a coluna "Origem" quando o
 * conexo é gerado a partir de um produto. Retorna undefined quando o cadastro
 * não está carregado ou não há item correspondente — nesse caso a coluna ainda
 * é exibida corretamente por derivação (ver buildRow em derive.ts).
 */
function origemDespesaIdPorTermo(termo: string): string | undefined {
  const itens = origemDespesaStore.list();
  const norm = (s: string) => s.toLowerCase();
  const exato = itens.find((o) => norm(o.nome) === termo);
  if (exato) return exato.id;
  return itens.find((o) => norm(o.nome).includes(termo))?.id;
}

// ─── Estado em memória ────────────────────────────────────────────────────────

let items: Conexo[] = [];
let audit: ConexoAudit[] = [];
let usedIds: Set<string> = new Set();
let seq: number = 1;
let initialized = false;
let auditInitialized = false;
const listeners = new Set<() => void>();

// ─── Infraestrutura ───────────────────────────────────────────────────────────

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

async function initFromDB() {
  if (initialized) return;
  initialized = true;
  try {
    const dbItems = await listConexos();
    items = dbItems;
    usedIds = new Set(items.map((c) => c.id));
    const maxNumeric = items.reduce((acc, c) => {
      const n = parseInt(c.id, 10);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, 0);
    seq = maxNumeric + 1;
    emit();
  } catch (err) {
    console.error("[conexos] falha ao carregar do banco:", err);
    initialized = false;
  }
}

// Auditoria carregada sob demanda — só quando a aba Auditoria é aberta,
// evitando trazer milhares de linhas em toda abertura da tela de Conexos.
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

/** Recarrega conexos e auditoria do banco (usado após importação em massa). */
export async function reloadConexos(): Promise<void> {
  try {
    const [dbItems, dbAudit] = await Promise.all([
      listConexos(),
      listConexosAudit({ data: { limit: 1000 } }),
    ]);
    items = dbItems;
    audit = dbAudit;
    usedIds = new Set(items.map((c) => c.id));
    const maxNumeric = items.reduce((acc, c) => {
      const n = parseInt(c.id, 10);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, 0);
    seq = maxNumeric + 1;
    initialized = true;
    auditInitialized = true;
    emit();
  } catch (err) {
    console.error("[conexos] falha ao recarregar do banco:", err);
  }
}

// ─── Hooks e leituras ─────────────────────────────────────────────────────────

export function useConexos(): Conexo[] {
  if (typeof window !== "undefined") initFromDB();
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => [],
  );
}

export function useConexosAudit(): ConexoAudit[] {
  if (typeof window !== "undefined") initAuditFromDB();
  return useSyncExternalStore(
    subscribe,
    () => audit,
    () => [],
  );
}

export function useConexosByProduto(produtoId: string): Conexo[] {
  const all = useConexos();
  return all.filter((c) => c.produtoId === produtoId);
}

export function getConexosByProduto(produtoId: string): Conexo[] {
  if (typeof window !== "undefined") initFromDB();
  return items.filter((c) => c.produtoId === produtoId);
}

export function getConexo(id: string): Conexo | undefined {
  return items.find((c) => c.id === id);
}

// ─── Sequência de IDs ─────────────────────────────────────────────────────────

export function nextConexoId(): string {
  for (let safety = 0; safety < 1_000_000; safety++) {
    const candidate = String(seq);
    seq++;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  const fallback = String(Date.now());
  usedIds.add(fallback);
  return fallback;
}

// ─── Utilitário ───────────────────────────────────────────────────────────────

export function isConexoBloqueado(c: Conexo, situacoesPagasIds: string[]): boolean {
  if (c.bloqueado) return true;
  if (c.situacaoPagamentoId && situacoesPagasIds.includes(c.situacaoPagamentoId)) return true;
  return false;
}

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

// ─── Mutações ────────────────────────────────────────────────────────────────

export function updateConexo(id: string, patch: Partial<Conexo>): Conexo | undefined {
  let updated: Conexo | undefined;
  const prev = items.find((c) => c.id === id);
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, ...patch, id: c.id };
    return updated;
  });
  if (updated) syncCadastrosFromConexo(updated, patch);
  emit();
  if (updated) {
    const snapshot = updated;
    upsertConexo({ data: snapshot }).catch((err) => {
      console.error("[conexos] falha ao salvar conexo", id, err);
      // rollback
      if (prev) {
        items = items.map((c) => (c.id === id ? prev : c));
        emit();
      }
    });
  }
  return updated;
}

export function createConexoManual(
  partial: Partial<Conexo> & { produtoId: string },
  opts?: { usuario?: string; usuarioNome?: string; viaImportacao?: boolean },
): Conexo {
  const id = nextConexoId();
  const novo: Conexo = {
    contratoId: "",
    elencoItemId: "",
    pessoaId: "",
    funcaoId: "",
    papel: "",
    origem: "IMPORTACAO",
    ...partial,
    id,
    criadoEm: new Date().toISOString(),
  } as Conexo;
  items = [novo, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: novo.produtoId,
    origem: novo.origem,
    quantidade: 1,
    detalhes: opts?.viaImportacao
      ? `Inclusão via importação de conexo ${novo.id}`
      : `Inclusão manual de conexo ${novo.id}`,
    criadoEm: new Date().toISOString(),
    usuario: opts?.usuario,
    usuarioNome: opts?.usuarioNome,
    tipo: opts?.viaImportacao ? "IMPORTACAO" : "GERACAO",
  };
  audit = [entry, ...audit];

  syncCadastrosFromConexo(novo, novo);
  emit();

  upsertConexo({ data: novo }).catch(() => {
    items = items.filter((c) => c.id !== novo.id);
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return novo;
}

export function duplicarConexos(ids: string[]): Conexo[] {
  const now = new Date().toISOString();
  const novos: Conexo[] = [];
  for (const id of ids) {
    const original = items.find((c) => c.id === id);
    if (!original) continue;
    const novoId = nextConexoId();
    novos.push({
      ...original,
      id: novoId,
      criadoEm: now,
      bloqueado: false,
      complementoDeId: undefined,
      motivoComplemento: undefined,
      situacaoPagamentoId: undefined,
      valorPago: undefined,
      numeroAP: undefined,
      dataSolicitacao: undefined,
    });
  }
  items = [...novos, ...items];
  const entry: ConexoAudit | undefined = novos.length
    ? {
        id: uid("au"),
        produtoId: novos[0].produtoId,
        origem: novos[0].origem,
        quantidade: novos.length,
        detalhes: `Cópia de ${novos.length} conexo(s) — novos IDs: ${novos.map((n) => n.id).join(", ")}`,
        criadoEm: now,
        tipo: "GERACAO",
      }
    : undefined;
  if (entry) audit = [entry, ...audit];
  emit();

  if (novos.length) {
    upsertConexosBatch({ data: novos }).catch(() => {
      const novoIds = new Set(novos.map((n) => n.id));
      items = items.filter((c) => !novoIds.has(c.id));
      emit();
    });
    if (entry)
      upsertConexoAudit({ data: entry }).catch(() => {
        /* log only */
      });
  }

  return novos;
}

export function gerarEstorno(originalId: string, motivo?: string): Conexo | undefined {
  const original = items.find((c) => c.id === originalId);
  if (!original) return undefined;
  const inv = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? -n : n);
  const id = nextConexoId();
  const now = new Date().toISOString();
  const estorno: Conexo = {
    ...original,
    id,
    criadoEm: now,
    bloqueado: false,
    complementoDeId: original.id,
    motivoComplemento: motivo ?? "Estorno por pagamento a maior",
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
    observacoes: `Estorno do conexo ${original.id}. ${motivo ?? ""}`.trim(),
    baseCalculo: inv(original.baseCalculo),
    mediaCriacaoDirecao: inv(original.mediaCriacaoDirecao),
    mediaUltimas12: inv(original.mediaUltimas12),
    valorRetribuicaoMensal: inv(original.valorRetribuicaoMensal),
    totalPagoAplicacao: inv(original.totalPagoAplicacao),
    totalPagoAplicacaoElenco: inv(original.totalPagoAplicacaoElenco),
    totalPagarReexibicao: inv(original.totalPagarReexibicao),
    totalPagarVenda: inv(original.totalPagarVenda),
    valorPagarReexibicaoDirCriacao: inv(original.valorPagarReexibicaoDirCriacao),
    valorPagarReexibicaoElenco: inv(original.valorPagarReexibicaoElenco),
    valorPagarVendaDirCriacao: inv(original.valorPagarVendaDirCriacao),
    valorPagarVendaElenco: inv(original.valorPagarVendaElenco),
    valorAtualizadoReexibicao: inv(original.valorAtualizadoReexibicao),
    valorAtualizadoReexibicaoMesCorrente: inv(original.valorAtualizadoReexibicaoMesCorrente),
    valorAtualizadoVenda: inv(original.valorAtualizadoVenda),
    valorVariacaoReexibicao: inv(original.valorVariacaoReexibicao),
    valorVariacaoVenda: inv(original.valorVariacaoVenda),
    dcBruto: inv(original.dcBruto),
    dcPagos: inv(original.dcPagos),
  };
  items = [estorno, ...items];
  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: 1,
    detalhes: `Estorno gerado para conexo ${original.id} (novo ID ${id})`,
    criadoEm: now,
    tipo: "COMPLEMENTO",
  };
  audit = [entry, ...audit];
  emit();

  upsertConexo({ data: estorno }).catch(() => {
    items = items.filter((c) => c.id !== estorno.id);
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return estorno;
}

export function gerarRateioHerdeiros(
  originalId: string,
  herdeiros: Array<{ pessoaId?: string; nome?: string; percentual: number }>,
): Conexo[] {
  const original = items.find((c) => c.id === originalId);
  if (!original || herdeiros.length === 0) return [];
  const now = new Date().toISOString();
  const novos: Conexo[] = herdeiros.map((h) => {
    const f = (h.percentual ?? 0) / 100;
    const ap = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? n * f : n);
    return {
      ...original,
      id: nextConexoId(),
      pessoaId: h.pessoaId ?? original.pessoaId,
      papel: h.nome ? `Herdeiro: ${h.nome}` : original.papel,
      criadoEm: now,
      bloqueado: false,
      complementoDeId: original.id,
      motivoComplemento: `Rateio para herdeiro (${h.percentual}%)`,
      situacaoPagamentoId: undefined,
      valorPago: undefined,
      numeroAP: undefined,
      dataSolicitacao: undefined,
      baseCalculo: ap(original.baseCalculo),
      mediaCriacaoDirecao: ap(original.mediaCriacaoDirecao),
      valorRetribuicaoMensal: ap(original.valorRetribuicaoMensal),
      totalPagoAplicacao: ap(original.totalPagoAplicacao),
      totalPagoAplicacaoElenco: ap(original.totalPagoAplicacaoElenco),
      totalPagarReexibicao: ap(original.totalPagarReexibicao),
      totalPagarVenda: ap(original.totalPagarVenda),
      valorPagarReexibicaoDirCriacao: ap(original.valorPagarReexibicaoDirCriacao),
      valorPagarReexibicaoElenco: ap(original.valorPagarReexibicaoElenco),
      valorPagarVendaDirCriacao: ap(original.valorPagarVendaDirCriacao),
      valorPagarVendaElenco: ap(original.valorPagarVendaElenco),
    } as Conexo;
  });
  items = [...novos, ...items];
  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: novos.length,
    detalhes: `Rateio para ${novos.length} herdeiro(s) a partir de ${original.id}`,
    criadoEm: now,
    tipo: "COMPLEMENTO",
  };
  audit = [entry, ...audit];
  emit();

  upsertConexosBatch({ data: novos }).catch(() => {
    const novoIds = new Set(novos.map((n) => n.id));
    items = items.filter((c) => !novoIds.has(c.id));
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return novos;
}

export function deleteConexo(
  id: string,
  opts: { syncProduto?: boolean } = { syncProduto: true },
): { excluido: boolean; elencoRemovido: boolean } {
  const target = items.find((c) => c.id === id);
  if (!target) return { excluido: false, elencoRemovido: false };
  items = items.filter((c) => c.id !== id);

  let elencoRemovido = false;
  if (opts.syncProduto && target.elencoItemId && target.produtoId) {
    const aindaUsado = items.some(
      (c) => c.elencoItemId === target.elencoItemId && c.produtoId === target.produtoId,
    );
    if (!aindaUsado) {
      const prod = getProduto(target.produtoId);
      if (prod) {
        updateProduto(target.produtoId, {
          elenco: prod.elenco.filter((e) => e.id !== target.elencoItemId),
        });
        elencoRemovido = true;
      }
    }
  }

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: target.produtoId,
    origem: target.origem,
    quantidade: 1,
    detalhes: `Conexo ${target.id} excluído${elencoRemovido ? " e elenco do produto atualizado" : ""}. ID inutilizado.`,
    criadoEm: new Date().toISOString(),
    tipo: "ATUALIZACAO",
  };
  audit = [entry, ...audit];
  emit();

  deleteConexoById({ data: { id } }).catch(() => {
    items = [target, ...items];
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return { excluido: true, elencoRemovido };
}

export function gerarComplemento(original: Conexo, diffs: Partial<Conexo>, motivo: string): Conexo {
  const now = new Date().toISOString();
  const novo: Conexo = {
    ...original,
    ...diffs,
    id: nextConexoId(),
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
    tipo: "COMPLEMENTO",
  };
  audit = [entry, ...audit];
  emit();

  upsertConexo({ data: novo }).catch(() => {
    items = items.filter((c) => c.id !== novo.id);
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return novo;
}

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
    id: nextConexoId(),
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

  upsertConexosBatch({ data: novos }).catch(() => {
    const novoIds = new Set(novos.map((n) => n.id));
    items = items.filter((c) => !novoIds.has(c.id));
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return { criados: novos.length, audit: entry };
}

export function atualizarConexosEmMassa(
  patches: Array<{
    id: string;
    changes: Partial<Conexo>;
    changedFields: Array<{ field: string; before: unknown; after: unknown }>;
  }>,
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
  const prevItems = new Map(items.filter((c) => ids.has(c.id)).map((c) => [c.id, c]));
  let atualizados = 0;
  const atualizadosList: Conexo[] = [];
  items = items.map((c) => {
    if (!ids.has(c.id)) return c;
    atualizados++;
    const updated = { ...c, ...map.get(c.id)!, id: c.id };
    atualizadosList.push(updated);
    return updated;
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

  upsertConexosBatch({ data: atualizadosList }).catch(() => {
    items = items.map((c) => prevItems.get(c.id) ?? c);
    emit();
  });
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });

  return { atualizados, audit: entry };
}

export function gerarConexosVenda(
  produto: Produto,
  meta?: { usuario?: string; usuarioNome?: string },
): { criados: number; audit: ConexoAudit } {
  items = items.filter((c) => !(c.produtoId === produto.id && c.origem === "VENDA"));

  const now = new Date().toISOString();
  const primeiroLicVenda = produto.licenciamentos.find((l) => l.contratoId);
  const origemDespesaVendaId = origemDespesaIdPorTermo("venda");

  const novos: Conexo[] = produto.elenco.map((e) => ({
    id: nextConexoId(),
    produtoId: produto.id,
    contratoId: e.contratoId,
    elencoItemId: e.id,
    pessoaId: e.pessoaId,
    funcaoId: e.funcaoId,
    papel: e.papel,
    origem: "VENDA",
    origemDespesaId: origemDespesaVendaId,
    licenciamentoId: primeiroLicVenda?.id,
    dataInicioGravacao: produto.dataInicioGravacao,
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
    tipo: "GERACAO",
    usuario: meta?.usuario,
    usuarioNome: meta?.usuarioNome,
  };
  audit = [entry, ...audit];

  emit();

  // Sync atômico: remove os de venda do produto e insere os novos
  substituirConexos({
    data: {
      produtoId: produto.id,
      origem: "VENDA",
      reexibicaoId: null,
      novos,
      auditEntry: entry,
    },
  }).catch((err) => {
    console.error("[conexos] falha ao persistir geração de venda:", err);
  });

  return { criados: novos.length, audit: entry };
}

export function gerarConexosReexibicao(
  produto: Produto,
  reexibicaoId?: string,
  meta?: { usuario?: string; usuarioNome?: string },
): { criados: number; audit: ConexoAudit } {
  const reexibicoes = reexibicaoId
    ? produto.reexibicoes.filter((r) => r.id === reexibicaoId)
    : produto.reexibicoes;

  items = items.filter((c) => {
    if (c.produtoId !== produto.id || c.origem !== "REEXIBICAO") return true;
    if (!reexibicaoId) return false;
    return c.reexibicaoId !== reexibicaoId;
  });

  const now = new Date().toISOString();
  const origemDespesaReexibicaoId = origemDespesaIdPorTermo("reexib");
  const novos: Conexo[] = [];
  for (const rx of reexibicoes) {
    for (const e of produto.elenco) {
      novos.push({
        id: nextConexoId(),
        produtoId: produto.id,
        contratoId: e.contratoId,
        elencoItemId: e.id,
        pessoaId: e.pessoaId,
        funcaoId: e.funcaoId,
        papel: e.papel,
        origem: "REEXIBICAO",
        origemDespesaId: origemDespesaReexibicaoId,
        reexibicaoId: rx.id,
        dataInicioGravacao: produto.dataInicioGravacao,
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
    tipo: "GERACAO",
    usuario: meta?.usuario,
    usuarioNome: meta?.usuarioNome,
  };
  audit = [entry, ...audit];

  emit();

  substituirConexos({
    data: {
      produtoId: produto.id,
      origem: "REEXIBICAO",
      reexibicaoId: reexibicaoId ?? null,
      novos,
      auditEntry: entry,
    },
  }).catch((err) => {
    console.error("[conexos] falha ao persistir geração de reexibição:", err);
  });

  return { criados: novos.length, audit: entry };
}

// ─── Sync interno ─────────────────────────────────────────────────────────────

function syncCadastrosFromConexo(c: Conexo, patch: Partial<Conexo>) {
  if (!c.produtoId) return;
  const prod = getProduto(c.produtoId);
  if (!prod) return;

  if (patch.ordem !== undefined && c.ordem !== undefined) {
    let changed = false;
    const licenciamentos = prod.licenciamentos.map((l) => {
      if (c.licenciamentoId && l.id === c.licenciamentoId && l.ordem !== c.ordem) {
        changed = true;
        return { ...l, ordem: c.ordem };
      }
      return l;
    });
    const reexibicoes = prod.reexibicoes.map((r) => {
      if (c.reexibicaoId && r.id === c.reexibicaoId && r.ordem !== c.ordem) {
        changed = true;
        return { ...r, ordem: c.ordem };
      }
      return r;
    });
    if (changed) updateProduto(prod.id, { licenciamentos, reexibicoes });
  }
}
