/**
 * Troca do participante de UM conexo (1.3.0) — cessão de direitos, herança,
 * correção — sem mexer no cadastro de ninguém.
 *
 * O conexo sempre guardou a própria pessoa (`conexos.pessoa_id`), separada do
 * item de elenco da obra (`elenco_items.pessoa_id`), e a grade lê o
 * participante e os campos do cadastro dele DO CONEXO. Trocar é mudar
 * `conexos.pessoa_id` e registrar o porquê em `conexos_trocas_participante`
 * (migração 037). Até a 1.2.4, editar a célula "Participante" renomeava a
 * pessoa no cadastro — e a mudança valia para todos os conexos dela.
 *
 * Os valores do RF007 não mudam: nenhuma conta usa quem é o participante. Só a
 * busca da grade (`calc_busca`) leva o nome, e é recalculada.
 *
 * Três caminhos gravam troca, todos por aqui:
 *   - a grade (`trocarParticipante`), com motivo escolhido;
 *   - a regeração dos conexos (`reaplicarTrocas`), que devolve ao conexo novo
 *     a troca que o antigo tinha, e aplica as regras de conexos futuros;
 *   - a importação, em `import-atualizacao.ts` (com `COLS_TROCA`, que mora em
 *     `troca-participante-entradas.ts`: a importação chega ao navegador por
 *     `import-inconsistencias.ts`, e este módulo importa a sessão, que é só
 *     do servidor).
 *
 * Só do servidor.
 */
import { execute, query, withTransaction } from "@/db/client";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { recalcularConexos } from "./recalculo";
import {
  MOTIVOS_TROCA,
  type CanalTroca,
  type EntradaTroca,
  type MotivoTroca,
} from "./troca-participante-entradas";

type Tx = Parameters<Parameters<typeof withTransaction>[0]>[0];
type Quem = { login: string; nome: string };

/** "Pago" decide do mesmo jeito que o RF007 (`is_pago` em columns-sql.ts). */
const E_PAGO = `upper(isnull(sp.nome, N'')) = upper(N'Pago')`;

const novoLote = () => `tp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Registra e aplica a troca de `ids` para `pessoaNovaId`, numa transação que
 * já está aberta. O registro sai ANTES do UPDATE, para ler a pessoa anterior
 * da própria linha.
 */
async function gravarTroca(
  tx: Tx,
  ids: readonly string[],
  pessoaNovaId: string,
  motivo: MotivoTroca,
  descricao: string | null,
  canal: CanalTroca,
  lote: string,
  quem: Quem,
): Promise<void> {
  for (let i = 0; i < ids.length; i += 5_000) {
    const lista = JSON.stringify(ids.slice(i, i + 5_000));
    await tx.execute(
      `insert into conexos_trocas_participante
         (conexo_id, pessoa_anterior_id, pessoa_nova_id, motivo, descricao, canal, lote, usuario, usuario_nome)
       select c.id, c.pessoa_id, @p1, @p2, @p3, @p4, @p5, @p6, @p7
         from conexos c
        where c.id in (select value from openjson(@p0))`,
      [lista, pessoaNovaId, motivo, descricao, canal, lote, quem.login, quem.nome],
    );
    await tx.execute(
      `update conexos set pessoa_id = @p1, atualizado_em = sysdatetimeoffset()
        where id in (select value from openjson(@p0))`,
      [lista, pessoaNovaId],
    );
  }
}

// ── Grade ─────────────────────────────────────────────────────────────────

export interface LinhaPrevia {
  id: string;
  obra: string;
  origem: string;
  dataReexibicao: string | null;
  participante: string;
  pessoaId: string | null;
  pago: boolean;
}

/** As linhas que uma troca alcançaria, para o diálogo mostrar antes de gravar. */
export async function previaTroca(conexoIds: readonly string[]): Promise<LinhaPrevia[]> {
  const linhas = await query<{
    id: string;
    obra: string | null;
    origem: string;
    dataReexibicao: string | null;
    participante: string | null;
    pessoaId: string | null;
    pago: number;
  }>(
    `select c.id, p.titulo as obra, c.origem, rx.data as dataReexibicao,
            pe.nome as participante, c.pessoa_id as pessoaId,
            case when ${E_PAGO} then 1 else 0 end as pago
       from conexos c
       join produtos p on p.id = c.produto_id
       left join reexibicoes rx on rx.id = c.reexibicao_id
       left join pessoas pe on pe.id = c.pessoa_id
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where c.id in (select value from openjson(@p0))
      order by c.id_ordem, c.id`,
    [JSON.stringify(conexoIds)],
  );
  return linhas.map((l) => ({
    id: l.id,
    obra: l.obra ?? "",
    origem: l.origem,
    dataReexibicao: l.dataReexibicao,
    participante: l.participante ?? "",
    pessoaId: l.pessoaId,
    pago: !!l.pago,
  }));
}

export interface ResultadoTroca {
  trocados: number;
  /** Ficaram fora por estarem como "Pago" (sem `incluirPagos`). */
  pagosFora: number;
  /** Já estavam com a pessoa escolhida. */
  jaEram: number;
  regras: number;
}

export async function trocarParticipante(e: EntradaTroca, sessao: Sessao): Promise<ResultadoTroca> {
  const [nova] = await query<{ id: string; nome: string }>(
    `select id, nome from pessoas where id = @p0`,
    [e.pessoaId],
  );
  if (!nova) throw new ErroHttp(400, "A pessoa escolhida não existe no Cadastro de Pessoas.");
  const quem: Quem = { login: sessao.login, nome: sessao.nome || sessao.login };
  const descricao = e.motivo === "OUTRO" ? (e.descricao ?? null) : null;
  const lote = novoLote();

  const r = await withTransaction(async (tx) => {
    const alvos = await tx.query<{
      id: string;
      pessoa_id: string | null;
      produto_id: string;
      origem: string;
      pago: number;
    }>(
      `select c.id, c.pessoa_id, c.produto_id, c.origem,
              case when ${E_PAGO} then 1 else 0 end as pago
         from conexos c
         left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
        where c.id in (select value from openjson(@p0))`,
      [JSON.stringify(e.conexoIds)],
    );
    const pagosFora = e.incluirPagos ? 0 : alvos.filter((a) => a.pago).length;
    const candidatos = alvos.filter((a) => e.incluirPagos || !a.pago);
    const trocar = candidatos.filter((a) => a.pessoa_id !== nova.id);
    const jaEram = candidatos.length - trocar.length;
    if (!trocar.length) return { trocados: 0, pagosFora, jaEram, regras: 0, ids: [] as string[] };

    const ids = trocar.map((a) => a.id);
    await gravarTroca(tx, ids, nova.id, e.motivo, descricao, "GRADE", lote, quem);

    // Conexos futuros: uma regra por obra e pessoa de antes. A regra que já
    // existia para o mesmo par é encerrada — vale a mais nova.
    let regras = 0;
    if (e.conexosFuturos) {
      const pares = new Map<string, { produto: string; original: string }>();
      for (const a of trocar)
        if (a.pessoa_id)
          pares.set(`${a.produto_id}\u0000${a.pessoa_id}`, {
            produto: a.produto_id,
            original: a.pessoa_id,
          });
      for (const { produto, original } of pares.values()) {
        await tx.execute(
          `update regras_troca_participante
              set encerrada_em = sysdatetimeoffset(), encerrada_por = @p2
            where produto_id = @p0 and pessoa_original_id = @p1 and encerrada_em is null`,
          [produto, original, quem.login],
        );
        await tx.execute(
          `insert into regras_troca_participante
             (id, produto_id, pessoa_original_id, pessoa_nova_id, motivo, descricao, criado_por, criado_por_nome)
           values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7)`,
          [novoLote(), produto, original, nova.id, e.motivo, descricao, quem.login, quem.nome],
        );
        regras++;
      }
    }

    const mostrados = ids.slice(0, 200).join(", ") + (ids.length > 200 ? ", …" : "");
    await tx.execute(
      `insert into conexos_audit (id, produto_id, origem, quantidade, detalhes, usuario, usuario_nome, tipo)
       values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, 'ATUALIZACAO')`,
      [
        `au-${novoLote()}`,
        trocar[0].produto_id,
        trocar[0].origem,
        ids.length,
        `Participante trocado em ${ids.length} conexo(s) para ${nova.nome} — motivo: ` +
          `${MOTIVOS_TROCA[e.motivo]}${descricao ? ` (${descricao})` : ""}` +
          `${regras ? `; vale também para conexos futuros` : ""}. IDs: ${mostrados}`,
        quem.login,
        quem.nome,
      ],
    );
    return { trocados: ids.length, pagosFora, jaEram, regras, ids };
  });

  // A busca da grade leva o nome do participante.
  if (r.ids.length) await recalcularConexos({ tipo: "conexos", ids: r.ids });
  return { trocados: r.trocados, pagosFora: r.pagosFora, jaEram: r.jaEram, regras: r.regras };
}

// ── Histórico ─────────────────────────────────────────────────────────────

export interface ItemHistoricoTroca {
  id: number;
  quando: string;
  quem: string;
  de: string;
  para: string;
  motivo: string;
  descricao: string | null;
  canal: string;
}

export interface RegraTroca {
  id: string;
  quando: string;
  quem: string;
  de: string;
  para: string;
  motivo: string;
}

export interface HistoricoTroca {
  participante: string;
  /** A pessoa do item de elenco da obra — a de antes de qualquer troca. */
  original: string;
  obra: string;
  trocas: ItemHistoricoTroca[];
  regras: RegraTroca[];
}

const rotuloMotivo = (m: string) => MOTIVOS_TROCA[m as MotivoTroca] ?? m;

export async function historicoTroca(conexoId: string): Promise<HistoricoTroca | null> {
  const [c] = await query<{
    produto_id: string;
    pessoa_id: string | null;
    atual: string | null;
    original_id: string | null;
    original: string | null;
    obra: string | null;
  }>(
    // Original: a pessoa do item de elenco; sem elenco, a de antes da primeira
    // troca; sem troca nenhuma, a de hoje.
    `select c.produto_id, c.pessoa_id, pe.nome as atual,
            coalesce(ei.pessoa_id,
                     (select top 1 t.pessoa_anterior_id from conexos_trocas_participante t
                       where t.conexo_id = c.id order by t.id),
                     c.pessoa_id) as original_id,
            po.nome as original, p.titulo as obra
       from conexos c
       join produtos p on p.id = c.produto_id
       left join pessoas pe on pe.id = c.pessoa_id
       left join elenco_items ei on ei.id = c.elenco_item_id
       left join pessoas po on po.id = ei.pessoa_id
      where c.id = @p0`,
    [conexoId],
  );
  if (!c) return null;

  const trocas = await query<{
    id: number;
    quando: string;
    quem: string | null;
    de: string | null;
    para: string | null;
    motivo: string;
    descricao: string | null;
    canal: string;
  }>(
    `select t.id, convert(varchar(33), t.criado_em, 127) as quando,
            coalesce(t.usuario_nome, t.usuario) as quem,
            pa.nome as de, pn.nome as para, t.motivo, t.descricao, t.canal
       from conexos_trocas_participante t
       left join pessoas pa on pa.id = t.pessoa_anterior_id
       left join pessoas pn on pn.id = t.pessoa_nova_id
      where t.conexo_id = @p0
      order by t.id desc`,
    [conexoId],
  );

  const regras = await query<{
    id: string;
    quando: string;
    quem: string | null;
    de: string | null;
    para: string | null;
    motivo: string;
  }>(
    `select r.id, convert(varchar(33), r.criado_em, 127) as quando,
            coalesce(r.criado_por_nome, r.criado_por) as quem,
            po.nome as de, pn.nome as para, r.motivo
       from regras_troca_participante r
       left join pessoas po on po.id = r.pessoa_original_id
       left join pessoas pn on pn.id = r.pessoa_nova_id
      where r.produto_id = @p0 and r.encerrada_em is null and r.pessoa_original_id = @p1
      order by r.criado_em desc`,
    // Só as regras do participante ORIGINAL deste conexo: a de outro
    // participante da mesma obra, trocado para a mesma pessoa, não é desta linha.
    [c.produto_id, c.original_id ?? ""],
  );

  return {
    participante: c.atual ?? "",
    original: trocas.length ? (c.original ?? trocas[trocas.length - 1].de ?? "") : "",
    obra: c.obra ?? "",
    trocas: trocas.map((t) => ({
      id: Number(t.id),
      quando: t.quando,
      quem: t.quem ?? "",
      de: t.de ?? "—",
      para: t.para ?? "—",
      motivo: rotuloMotivo(t.motivo),
      descricao: t.descricao,
      canal: t.canal,
    })),
    regras: regras.map((r) => ({
      id: r.id,
      quando: r.quando,
      quem: r.quem ?? "",
      de: r.de ?? "—",
      para: r.para ?? "—",
      motivo: rotuloMotivo(r.motivo),
    })),
  };
}

/** Encerra a regra de conexos futuros. As trocas que ela fez continuam. */
export async function encerrarRegra(regraId: string, sessao: Sessao): Promise<boolean> {
  const n = await execute(
    `update regras_troca_participante
        set encerrada_em = sysdatetimeoffset(), encerrada_por = @p1
      where id = @p0 and encerrada_em is null`,
    [regraId, sessao.login],
  );
  return n > 0;
}

// ── Regeração ─────────────────────────────────────────────────────────────
//
// Regerar apaga os conexos de um lado do produto e cria outros, com a pessoa
// do item de elenco. Sem isto, a troca se perderia em silêncio.

/** A chave que liga o conexo antigo ao novo: o mesmo elenco, lado e reexibição. */
export const chaveRegeracao = (
  elencoItemId: string | null,
  origem: string,
  reexibicaoId: string | null,
) => `${elencoItemId ?? ""}\u0000${origem}\u0000${reexibicaoId ?? ""}`;

/** Os atributos próprios do conexo que a regeração não pode perder (1.4.13). */
export interface AtributosDoConexo {
  observacoes: string | null;
  ordem: string | null;
  dataBase: string | null;
  orcamentoId: string | null;
}

/** ANTES de apagar: os atributos de cada conexo que a regeração substitui. */
export async function atributosEmVigor(
  tx: Tx,
  produtoId: string,
  origem: string,
  reexibicaoId: string | null,
): Promise<Map<string, AtributosDoConexo>> {
  const linhas = await tx.query<
    AtributosDoConexo & {
      elenco_item_id: string | null;
      origem: string;
      reexibicao_id: string | null;
    }
  >(
    `select c.elenco_item_id, c.origem, c.reexibicao_id, c.observacoes, c.ordem,
            c.data_base as dataBase, c.orcamento_id as orcamentoId
       from conexos c
      where c.produto_id = @p0 and c.origem = @p1
        and (@p2 is null or c.reexibicao_id = @p2)`,
    [produtoId, origem, reexibicaoId],
  );
  return new Map(
    linhas.map((l) => [
      chaveRegeracao(l.elenco_item_id, l.origem, l.reexibicao_id),
      {
        observacoes: l.observacoes,
        ordem: l.ordem,
        dataBase: l.dataBase,
        orcamentoId: l.orcamentoId,
      },
    ]),
  );
}

export interface TrocaEmVigor {
  pessoaId: string;
  motivo: MotivoTroca;
  descricao: string | null;
}

/** ANTES de apagar: a troca em vigor de cada conexo que a regeração substitui. */
export async function trocasEmVigor(
  tx: Tx,
  produtoId: string,
  origem: string,
  reexibicaoId: string | null,
): Promise<Map<string, TrocaEmVigor>> {
  const linhas = await tx.query<{
    elenco_item_id: string | null;
    origem: string;
    reexibicao_id: string | null;
    pessoa_id: string;
    motivo: string;
    descricao: string | null;
  }>(
    `select c.elenco_item_id, c.origem, c.reexibicao_id, c.pessoa_id, t.motivo, t.descricao
       from conexos c
      cross apply (select top 1 motivo, descricao from conexos_trocas_participante t
                    where t.conexo_id = c.id order by t.id desc) t
      where c.produto_id = @p0 and c.origem = @p1
        and (@p2 is null or c.reexibicao_id = @p2) and c.pessoa_id is not null`,
    [produtoId, origem, reexibicaoId],
  );
  const out = new Map<string, TrocaEmVigor>();
  for (const l of linhas)
    out.set(chaveRegeracao(l.elenco_item_id, l.origem, l.reexibicao_id), {
      pessoaId: l.pessoa_id,
      motivo: l.motivo as MotivoTroca,
      descricao: l.descricao,
    });
  return out;
}

/**
 * DEPOIS de inserir os conexos novos: devolve a cada um a troca que o antigo
 * equivalente tinha e, nos que sobram, aplica as regras de conexos futuros da
 * obra. Devolve os ids trocados (para o recálculo da busca).
 */
export async function reaplicarTrocas(
  tx: Tx,
  produtoId: string,
  novos: ReadonlyArray<{
    id: string;
    elencoItemId?: string | null;
    origem: string;
    reexibicaoId?: string | null;
    pessoaId?: string | null;
  }>,
  antigas: ReadonlyMap<string, TrocaEmVigor>,
  quem: Quem,
): Promise<string[]> {
  const lote = novoLote();
  const trocados: string[] = [];
  const restantes: Array<(typeof novos)[number]> = [];
  // Agrupa por (pessoa nova, motivo, descrição): um INSERT/UPDATE por grupo.
  const grupos = new Map<string, { t: TrocaEmVigor; ids: string[] }>();
  for (const n of novos) {
    const t = antigas.get(chaveRegeracao(n.elencoItemId ?? null, n.origem, n.reexibicaoId ?? null));
    if (!t || t.pessoaId === n.pessoaId) {
      if (!t) restantes.push(n);
      continue;
    }
    const k = `${t.pessoaId}\u0000${t.motivo}\u0000${t.descricao ?? ""}`;
    const g = grupos.get(k) ?? { t, ids: [] };
    g.ids.push(n.id);
    grupos.set(k, g);
  }
  for (const { t, ids } of grupos.values()) {
    await gravarTroca(tx, ids, t.pessoaId, t.motivo, t.descricao, "REGERACAO", lote, quem);
    trocados.push(...ids);
  }

  const regras = await tx.query<{
    pessoa_original_id: string;
    pessoa_nova_id: string;
    motivo: string;
    descricao: string | null;
  }>(
    `select pessoa_original_id, pessoa_nova_id, motivo, descricao
       from regras_troca_participante
      where produto_id = @p0 and encerrada_em is null`,
    [produtoId],
  );
  for (const r of regras) {
    const ids = restantes.filter((n) => n.pessoaId === r.pessoa_original_id).map((n) => n.id);
    if (!ids.length) continue;
    await gravarTroca(
      tx,
      ids,
      r.pessoa_nova_id,
      r.motivo as MotivoTroca,
      r.descricao,
      "REGRA",
      lote,
      quem,
    );
    trocados.push(...ids);
  }
  return trocados;
}
