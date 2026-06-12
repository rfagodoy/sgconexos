import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit } from "./types";
import type { Produto } from "@/lib/produtos/types";
import { getProduto, updateProduto } from "@/lib/produtos/store";

const STORAGE_KEY = "conexos:conexos:v1";
const AUDIT_KEY = "conexos:conexos-audit:v1";
/**
 * IDs já emitidos para Conexos. Funciona como "tombstone": IDs aqui não
 * podem ser reutilizados, mesmo após exclusão de um registro.
 */
const USED_IDS_KEY = "conexos:conexos-used-ids:v1";
/** Próximo número sequencial a ser tentado para novos conexos manuais. */
const SEQ_KEY = "conexos:conexos-seq:v1";

let items: Conexo[] = load<Conexo>(STORAGE_KEY);
let audit: ConexoAudit[] = load<ConexoAudit>(AUDIT_KEY);
let usedIds: Set<string> = loadSet(USED_IDS_KEY, items.map((c) => c.id));
let seq: number = loadSeq();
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

function loadSet(key: string, seed: string[]): Set<string> {
  if (typeof window === "undefined") return new Set(seed);
  try {
    const raw = window.localStorage.getItem(key);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set([...arr, ...seed]);
  } catch {
    return new Set(seed);
  }
}

function loadSeq(): number {
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(SEQ_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* ignore */
  }
  // Inicializa a partir do maior ID numérico já emitido.
  let max = 0;
  for (const id of usedIds) {
    const n = Number(id);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max + 1;
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.localStorage.setItem(AUDIT_KEY, JSON.stringify(audit));
    window.localStorage.setItem(USED_IDS_KEY, JSON.stringify([...usedIds]));
    window.localStorage.setItem(SEQ_KEY, String(seq));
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
 * Gera o próximo ID sequencial de conexo (número puro, ex.: 1, 2, 3…),
 * respeitando a sequência atual e pulando IDs já emitidos/excluídos (tombstones).
 */
export function nextConexoId(): string {
  for (let safety = 0; safety < 1_000_000; safety++) {
    const candidate = String(seq);
    seq++;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  // fallback improvável
  const fallback = String(Date.now());
  usedIds.add(fallback);
  return fallback;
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
  // Sincroniza alterações relevantes nos cadastros vinculados (sem duplicar).
  if (updated) syncCadastrosFromConexo(updated, patch);
  emit();
  return updated;
}

/**
 * Cria um novo conexo manualmente. Gera novo ID sequencial automaticamente
 * (sem reutilizar IDs excluídos). Campos calculados não são persistidos.
 */
export function createConexoManual(
  partial: Partial<Conexo> & { produtoId: string },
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
    detalhes: `Inclusão manual de conexo ${novo.id}`,
    criadoEm: new Date().toISOString(),
    tipo: "GERACAO",
  };
  audit = [entry, ...audit];

  syncCadastrosFromConexo(novo, novo);
  emit();
  return novo;
}

/**
 * Duplica (copia/cola) uma lista de conexos como NOVAS linhas, cada uma
 * recebendo novo ID sequencial. Bloqueio/complemento não são herdados.
 */
export function duplicarConexos(ids: string[]): Conexo[] {
  const now = new Date().toISOString();
  const novos: Conexo[] = [];
  for (const id of ids) {
    const original = items.find((c) => c.id === id);
    if (!original) continue;
    const novoId = nextConexoId();
    const copia: Conexo = {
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
    };
    novos.push(copia);
  }
  items = [...novos, ...items];
  if (novos.length) {
    const entry: ConexoAudit = {
      id: uid("au"),
      produtoId: novos[0].produtoId,
      origem: novos[0].origem,
      quantidade: novos.length,
      detalhes: `Cópia de ${novos.length} conexo(s) — novos IDs: ${novos.map((n) => n.id).join(", ")}`,
      criadoEm: now,
      tipo: "GERACAO",
    };
    audit = [entry, ...audit];
  }
  emit();
  return novos;
}

/**
 * Gera um registro de ajuste/estorno (pagamento a maior) copiando os dados do
 * original e invertendo o sinal dos valores monetários aplicáveis.
 */
export function gerarEstorno(originalId: string, motivo?: string): Conexo | undefined {
  const original = items.find((c) => c.id === originalId);
  if (!original) return undefined;
  const inv = (n: number | undefined) =>
    typeof n === "number" && Number.isFinite(n) ? -n : n;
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
    // Inverte valores monetários aplicáveis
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
  audit = [
    {
      id: uid("au"),
      produtoId: original.produtoId,
      origem: original.origem,
      quantidade: 1,
      detalhes: `Estorno gerado para conexo ${original.id} (novo ID ${id})`,
      criadoEm: now,
      tipo: "COMPLEMENTO",
    },
    ...audit,
  ];
  emit();
  return estorno;
}

/**
 * Cria N novas linhas a partir de um conexo existente, distribuindo o valor
 * entre herdeiros conforme percentuais informados (0–100). Os campos
 * monetários aplicáveis são rateados proporcionalmente; campos calculados
 * pela tela ficam livres para edição posterior.
 */
export function gerarRateioHerdeiros(
  originalId: string,
  herdeiros: Array<{ pessoaId?: string; nome?: string; percentual: number }>,
): Conexo[] {
  const original = items.find((c) => c.id === originalId);
  if (!original || herdeiros.length === 0) return [];
  const now = new Date().toISOString();
  const novos: Conexo[] = herdeiros.map((h) => {
    const f = (h.percentual ?? 0) / 100;
    const ap = (n: number | undefined) =>
      typeof n === "number" && Number.isFinite(n) ? n * f : n;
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
  audit = [
    {
      id: uid("au"),
      produtoId: original.produtoId,
      origem: original.origem,
      quantidade: novos.length,
      detalhes: `Rateio para ${novos.length} herdeiro(s) a partir de ${original.id}`,
      criadoEm: now,
      tipo: "COMPLEMENTO",
    },
    ...audit,
  ];
  emit();
  return novos;
}

/**
 * Exclui um conexo. O ID é mantido na lista de tombstones e NÃO pode ser
 * reutilizado. Se `syncProduto = true`, remove o item correspondente do
 * elenco do produto vinculado (somente quando o conexo é o único do produto
 * para aquele item de elenco, evitando perda involuntária).
 */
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

  audit = [
    {
      id: uid("au"),
      produtoId: target.produtoId,
      origem: target.origem,
      quantidade: 1,
      detalhes: `Conexo ${target.id} excluído${elencoRemovido ? " e elenco do produto atualizado" : ""}. ID inutilizado.`,
      criadoEm: new Date().toISOString(),
      tipo: "ATUALIZACAO",
    },
    ...audit,
  ];
  emit();
  return { excluido: true, elencoRemovido };
}

/**
 * Sincroniza cadastros vinculados a partir de uma alteração no conexo,
 * evitando duplicidades. Estratégia conservadora: apenas propaga campos
 * "de superfície" do produto (ex.: ordem) — alterações em cadastros
 * fortes (Contrato/Pessoa/Lookups) seguem feitas em suas próprias telas.
 */
function syncCadastrosFromConexo(c: Conexo, patch: Partial<Conexo>) {
  if (!c.produtoId) return;
  const prod = getProduto(c.produtoId);
  if (!prod) return;

  // Ordem: propaga para o licenciamento ou reexibição vinculado, se houver.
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

export function gerarComplemento(
  original: Conexo,
  diffs: Partial<Conexo>,
  motivo: string,
): Conexo {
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
  return novo;
}

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Importa registros históricos em lote. Cada novo registro recebe um ID
 * sequencial numérico puro e o ID é marcado como utilizado.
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
export function gerarConexosVenda(
  produto: Produto,
  meta?: { usuario?: string; usuarioNome?: string },
): { criados: number; audit: ConexoAudit } {
  // Remove conexos de venda anteriores do produto (regeração idempotente).
  items = items.filter(
    (c) => !(c.produtoId === produto.id && c.origem === "VENDA"),
  );

  const now = new Date().toISOString();
  const primeiroLicVenda = produto.licenciamentos.find((l) => l.contratoId);

  const novos: Conexo[] = produto.elenco.map((e) => ({
    id: nextConexoId(),
    produtoId: produto.id,
    contratoId: e.contratoId,
    elencoItemId: e.id,
    pessoaId: e.pessoaId,
    funcaoId: e.funcaoId,
    papel: e.papel,
    origem: "VENDA",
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
  meta?: { usuario?: string; usuarioNome?: string },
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
        id: nextConexoId(),
        produtoId: produto.id,
        contratoId: e.contratoId,
        elencoItemId: e.id,
        pessoaId: e.pessoaId,
        funcaoId: e.funcaoId,
        papel: e.papel,
        origem: "REEXIBICAO",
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
  return { criados: novos.length, audit: entry };
}