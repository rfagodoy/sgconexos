import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import { negarDecimal } from "@/lib/decimal";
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

/**
 * Registra uma entrada de auditoria (memória + banco).
 *
 * Quem fez é carimbado pelo SERVIDOR, da sessão (1.1.12): a entrada daqui não
 * leva usuário. Por isso, depois de gravar, a lista é relida — senão a linha
 * que acabou de aparecer na aba Auditoria ficaria com "Quem" vazio até a
 * próxima recarga.
 */
function pushAudit(entry: ConexoAudit) {
  audit = [entry, ...audit];
  emit();
  upsertConexoAudit({ data: entry })
    .then(() => (auditInitialized ? reloadAudit() : undefined))
    .catch((err) => {
      console.error("[conexos] falha ao gravar auditoria:", err);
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
 * Troca cada campo numérico pelo seu TEXTO exato (`_exatos`), quando o número
 * ainda é o que veio do banco. As colunas são DECIMAL(28,10) e a linha NOVA
 * gravada a partir de `number` sairia arredondada no 16º dígito — a cópia de
 * 1.234.567,1234567891 viraria 1.234.567,1234567892. Campo que foi mudado
 * (estorno, rateio) já não bate com o texto e segue como número: é conta.
 */
function comValoresExatos(c: Conexo): Conexo {
  const exatos = c._exatos;
  if (!exatos) return c;
  const out: Record<string, unknown> = { ...c };
  delete out._exatos;
  for (const [campo, texto] of Object.entries(exatos)) {
    if (typeof out[campo] === "number" && Number(texto) === out[campo]) out[campo] = texto;
  }
  return out as unknown as Conexo;
}

/**
 * Campos de usuário (`custom_fields`) que a cópia NÃO leva — são do pagamento
 * da linha original, como o Número AP e a Data de Solicitação nativos.
 */
const CAMPOS_USUARIO_NAO_COPIADOS = ["id_data_de_solicitacao", "id_numero_ap"];

function semCamposNaoCopiados(cf: Conexo["customFields"]): Conexo["customFields"] {
  if (!cf) return cf;
  const out = { ...cf };
  for (const k of CAMPOS_USUARIO_NAO_COPIADOS) delete out[k];
  return out;
}

/**
 * Colar como novas linhas. Copia o conexo, MENOS o que é do pagamento e da
 * atualização da linha original (pedido do cliente): Situação (e com
 * ela o D.C. Pagos, que é calculado), Data de Solicitação, Número AP, Data
 * Base - Atualização, Variação, Venda Bruta, Deduções, Taxa de Conversão e os
 * campos de usuário ID_:Data de Solicitação e ID_:Número AP.
 */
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
    dataBaseAtualizacao: undefined,
    variacao: undefined,
    vendaBruta: undefined,
    deducoes: undefined,
    taxaConversao: undefined,
    customFields: semCamposNaoCopiados(original.customFields),
  }));
  await upsertConexosBatch({ data: novos.map(comValoresExatos) });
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
  // Estorno troca o SINAL — sem conta, sobre o texto exato quando há.
  const inv = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? -n : n);
  const exatosEstorno: Record<string, string> = { ...(original._exatos ?? {}) };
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
  // Os campos invertidos acima levam o texto exato invertido; os copiados
  // levam o texto exato como está.
  for (const campo of Object.keys(exatosEstorno)) {
    const orig = (original as unknown as Record<string, unknown>)[campo];
    const agora = (estorno as unknown as Record<string, unknown>)[campo];
    if (typeof orig === "number" && typeof agora === "number" && agora === -orig && orig !== 0) {
      exatosEstorno[campo] = negarDecimal(exatosEstorno[campo]);
    }
  }
  await upsertConexo({ data: comValoresExatos({ ...estorno, _exatos: exatosEstorno }) });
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
  await upsertConexosBatch({ data: novos.map(comValoresExatos) });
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
/**
 * Exclui conexos de um jeito que o Ctrl+Z desfaz (1.1.11): o servidor guarda a
 * linha inteira (`conexos_excluidos.dados`) e devolve o `lote` que a restaura.
 *
 * Até a 1.1.10 a exclusão também tirava do produto o item de ELENCO que ficava
 * sem conexo. Saiu: dependia do cadastro de produtos estar carregado na memória
 * da aba (na tela de Conexos quase nunca estava, e o item ficava), e a remoção
 * não tinha volta — o conexo restaurado apontaria para um elenco apagado.
 */
export async function deleteConexos(
  targets: Conexo[],
): Promise<{ lote: string; excluidos: string[] }> {
  if (!targets.length) return { lote: "", excluidos: [] };
  const ids = targets.map((t) => t.id);
  const r = await deleteConexosByIds({ data: { ids } });
  pushAudit({
    id: uid("au"),
    produtoId: targets[0].produtoId,
    origem: targets[0].origem,
    quantidade: r.excluidos.length,
    detalhes: `${r.excluidos.length} conexo(s) excluído(s). IDs: ${r.excluidos.join(", ")}`,
    criadoEm: new Date().toISOString(),
    tipo: "ATUALIZACAO",
  });
  return r;
}

/** Registra na Auditoria o que o Ctrl+Z/Ctrl+Y fez com linhas inteiras (1.1.11). */
export function auditarLinhas(
  produtoId: string,
  origem: OrigemConexo,
  ids: string[],
  o_que: string,
) {
  if (!ids.length) return;
  pushAudit({
    id: uid("au"),
    produtoId,
    origem,
    quantidade: ids.length,
    detalhes: `${o_que} — ${ids.length} conexo(s). IDs: ${ids.join(", ")}`,
    criadoEm: new Date().toISOString(),
    tipo: "ATUALIZACAO",
  });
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
