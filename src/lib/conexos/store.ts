import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import type { Produto } from "@/lib/produtos/types";
import { getProduto, updateProduto } from "@/lib/produtos/store";
import { origemDespesaStore } from "@/lib/lookups/stores";
import {
  listConexosAudit,
  upsertConexo,
  upsertConexosBatch,
  deleteConexosByIds,
  substituirConexos,
  upsertConexoAudit,
  reserveConexoIds,
  isElencoItemStillUsed,
} from "./actions";

/**
 * Resolve o id do cadastro "Origem da despesa" cujo nome corresponde ao termo
 * (ex.: "venda", "reexib"). Usado para preencher a coluna "Origem" quando o
 * conexo é gerado a partir de um produto.
 */
function origemDespesaIdPorTermo(termo: string): string | undefined {
  const itens = origemDespesaStore.list();
  const norm = (s: string) => s.toLowerCase();
  const exato = itens.find((o) => norm(o.nome) === termo);
  if (exato) return exato.id;
  return itens.find((o) => norm(o.nome).includes(termo))?.id;
}

// ─── Estado em memória (apenas auditoria; conexos são server-side/paginados) ───

let audit: ConexoAudit[] = [];
let auditInitialized = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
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

/** Registra uma entrada de auditoria (memória + banco). */
function pushAudit(entry: ConexoAudit) {
  audit = [entry, ...audit];
  emit();
  upsertConexoAudit({ data: entry }).catch(() => {
    /* log only */
  });
}

// ─── IDs (via SEQUENCE no banco — substitui o nextConexoId em memória) ─────────

async function reserveIds(count: number): Promise<string[]> {
  if (count <= 0) return [];
  return reserveConexoIds({ data: { count } });
}

// ─── Utilitários ───────────────────────────────────────────────────────────────

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

// ─── Mutações (server-first: recebem os dados por parâmetro e persistem) ───────

/**
 * Salva a edição de um conexo. `base` é o conexo completo (vem de `row._raw`);
 * `patch` são só os campos alterados (usado para o sync de cadastros vinculados).
 */
export function updateConexo(base: Conexo, patch: Partial<Conexo>): Conexo {
  const updated: Conexo = { ...base, ...patch, id: base.id };
  syncCadastrosFromConexo(updated, patch);
  upsertConexo({ data: updated }).catch((err) => {
    console.error("[conexos] falha ao salvar conexo", base.id, err);
  });
  return updated;
}

export async function createConexoManual(
  // `origem` é obrigatória: ela decide de qual lado do produto o conexo lê e
  // entra no cálculo de venda. Antes havia um padrão ("IMPORTACAO") que cobria a
  // omissão; sem ele, o tipo é quem passa a exigir a escolha.
  partial: Partial<Conexo> & { produtoId: string; origem: OrigemConexo },
  opts?: { usuario?: string; usuarioNome?: string; viaImportacao?: boolean },
): Promise<Conexo> {
  const [id] = await reserveIds(1);
  const novo: Conexo = {
    contratoId: "",
    elencoItemId: "",
    pessoaId: "",
    funcaoId: "",
    papel: "",
    ...partial,
    id,
    criadoEm: new Date().toISOString(),
  } as Conexo;

  await upsertConexo({ data: novo });
  pushAudit({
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
  });
  return novo;
}

export async function duplicarConexos(originais: Conexo[]): Promise<Conexo[]> {
  if (!originais.length) return [];
  const now = new Date().toISOString();
  const ids = await reserveIds(originais.length);
  const novos: Conexo[] = originais.map((original, i) => ({
    ...original,
    id: ids[i],
    criadoEm: now,
    bloqueado: false,
    complementoDeId: undefined,
    motivoComplemento: undefined,
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
  }));
  await upsertConexosBatch({ data: novos });
  pushAudit({
    id: uid("au"),
    produtoId: novos[0].produtoId,
    origem: novos[0].origem,
    quantidade: novos.length,
    detalhes: `Cópia de ${novos.length} conexo(s) — novos IDs: ${novos.map((n) => n.id).join(", ")}`,
    criadoEm: now,
    tipo: "GERACAO",
  });
  return novos;
}

export async function gerarEstorno(original: Conexo, motivo?: string): Promise<Conexo> {
  const inv = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? -n : n);
  const [id] = await reserveIds(1);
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
  await upsertConexo({ data: estorno });
  pushAudit({
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: 1,
    detalhes: `Estorno gerado para conexo ${original.id} (novo ID ${id})`,
    criadoEm: now,
    tipo: "COMPLEMENTO",
  });
  return estorno;
}

export async function gerarRateioHerdeiros(
  original: Conexo,
  herdeiros: Array<{ pessoaId?: string; nome?: string; percentual: number }>,
): Promise<Conexo[]> {
  if (!herdeiros.length) return [];
  const now = new Date().toISOString();
  const ids = await reserveIds(herdeiros.length);
  const novos: Conexo[] = herdeiros.map((h, i) => {
    const f = (h.percentual ?? 0) / 100;
    const ap = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? n * f : n);
    return {
      ...original,
      id: ids[i],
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
  await upsertConexosBatch({ data: novos });
  pushAudit({
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: novos.length,
    detalhes: `Rateio para ${novos.length} herdeiro(s) a partir de ${original.id}`,
    criadoEm: now,
    tipo: "COMPLEMENTO",
  });
  return novos;
}

/**
 * Exclui um ou mais conexos (por _raw da página). Quando um elenco_item deixa de
 * ser referenciado por qualquer conexo, remove-o do produto (poda — checada no
 * servidor, sem o array completo em memória).
 */
export async function deleteConexos(
  targets: Conexo[],
): Promise<{ excluidos: number; elencoRemovidos: number }> {
  if (!targets.length) return { excluidos: 0, elencoRemovidos: 0 };
  const ids = targets.map((t) => t.id);
  await deleteConexosByIds({ data: { ids } });

  let elencoRemovidos = 0;
  for (const target of targets) {
    if (!target.elencoItemId || !target.produtoId) continue;
    const aindaUsado = await isElencoItemStillUsed({
      data: { elencoItemId: target.elencoItemId, excludingId: undefined },
    }).catch(() => true);
    if (!aindaUsado) {
      const prod = getProduto(target.produtoId);
      if (prod) {
        updateProduto(target.produtoId, {
          elenco: prod.elenco.filter((e) => e.id !== target.elencoItemId),
        });
        elencoRemovidos++;
      }
    }
  }

  pushAudit({
    id: uid("au"),
    produtoId: targets[0].produtoId,
    origem: targets[0].origem,
    quantidade: targets.length,
    detalhes: `${targets.length} conexo(s) excluído(s)${elencoRemovidos ? ` e ${elencoRemovidos} item(ns) de elenco removido(s)` : ""}. IDs: ${ids.join(", ")}`,
    criadoEm: new Date().toISOString(),
    tipo: "ATUALIZACAO",
  });
  return { excluidos: targets.length, elencoRemovidos };
}

export async function gerarComplemento(
  original: Conexo,
  diffs: Partial<Conexo>,
  motivo: string,
): Promise<Conexo> {
  const now = new Date().toISOString();
  const [id] = await reserveIds(1);
  const novo: Conexo = {
    ...original,
    ...diffs,
    id,
    bloqueado: false,
    complementoDeId: original.id,
    motivoComplemento: motivo,
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
    criadoEm: now,
  };
  await upsertConexo({ data: novo });
  pushAudit({
    id: uid("au"),
    produtoId: original.produtoId,
    origem: original.origem,
    quantidade: 1,
    detalhes: `Complemento gerado para conexo ${original.id}: ${motivo}`,
    criadoEm: now,
    tipo: "COMPLEMENTO",
  });
  return novo;
}

export async function gerarConexosVenda(
  produto: Produto,
  meta?: { usuario?: string; usuarioNome?: string },
): Promise<{ criados: number; audit: ConexoAudit }> {
  const now = new Date().toISOString();
  const primeiroLicVenda = produto.licenciamentos.find((l) => l.contratoId);
  const origemDespesaVendaId = origemDespesaIdPorTermo("venda");
  const ids = await reserveIds(produto.elenco.length);

  const novos: Conexo[] = produto.elenco.map((e, i) => ({
    id: ids[i],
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

  // Sync atômico: remove os de venda do produto e insere os novos + auditoria.
  await substituirConexos({
    data: { produtoId: produto.id, origem: "VENDA", reexibicaoId: null, novos, auditEntry: entry },
  });
  return { criados: novos.length, audit: entry };
}

export async function gerarConexosReexibicao(
  produto: Produto,
  reexibicaoId?: string,
  meta?: { usuario?: string; usuarioNome?: string },
): Promise<{ criados: number; audit: ConexoAudit }> {
  const reexibicoes = reexibicaoId
    ? produto.reexibicoes.filter((r) => r.id === reexibicaoId)
    : produto.reexibicoes;

  const now = new Date().toISOString();
  const origemDespesaReexibicaoId = origemDespesaIdPorTermo("reexib");
  const ids = await reserveIds(reexibicoes.length * produto.elenco.length);
  const novos: Conexo[] = [];
  let k = 0;
  for (const rx of reexibicoes) {
    for (const e of produto.elenco) {
      novos.push({
        id: ids[k++],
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

  await substituirConexos({
    data: {
      produtoId: produto.id,
      origem: "REEXIBICAO",
      reexibicaoId: reexibicaoId ?? null,
      novos,
      auditEntry: entry,
    },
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
