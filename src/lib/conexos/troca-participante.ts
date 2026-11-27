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
 * O Contratado e/ou favorecido (1.4.13) passa pelo mesmo caminho, com `alvo`:
 * grava em `conexos.favorecido_pessoa_id`, que na grade vale mais que a
 * contratada do contrato. O contrato não muda. O Contratado aceita qualquer tipo
 * de cadastro; o Participante, escolhido pela tela, só pessoa física (1.4.15).
 *
 * Só do servidor.
 */
import { execute, query, withTransaction } from "@/db/client";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { recalcularConexos } from "./recalculo";
import {
  MOTIVOS_TROCA,
  NOME_DO_ALVO,
  type AlvoTroca,
  type CanalTroca,
  type EntradaTroca,
  type MotivoTroca,
} from "./troca-participante-entradas";

type Tx = Parameters<Parameters<typeof withTransaction>[0]>[0];
type Quem = { login: string; nome: string };

/** "Pago" decide do mesmo jeito que o RF007 (`is_pago` em columns-sql.ts). */
const E_PAGO = `upper(isnull(sp.nome, N'')) = upper(N'Pago')`;

/**
 * A pessoa que a linha mostra hoje em cada alvo. No Contratado, é o favorecido e,
 * sem ele, a contratada do contrato de venda ou, sem ela, a de serviços
 * artísticos: a mesma precedência de `PARTE_CAMPO` em columns-sql.ts.
 */
const PESSOA_DO_ALVO: Record<AlvoTroca, string> = {
  PARTICIPANTE: "c.pessoa_id",
  CONTRATADO: `coalesce(c.favorecido_pessoa_id,
    (select top 1 cpv.pessoa_id from licenciamentos lv
       join contrato_partes cpv on cpv.contrato_id = lv.contrato_id and cpv.papel = 'CONTRATADA'
       join pessoas pv on pv.id = cpv.pessoa_id
      where lv.id = c.licenciamento_id order by cpv.id),
    (select top 1 cps.pessoa_id from contrato_partes cps
       join pessoas ps on ps.id = cps.pessoa_id
      where cps.contrato_id = c.contrato_id and cps.papel = 'CONTRATADA' order by cps.id))`,
};

/** A coluna gravada em cada alvo. Constante: nunca vem do cliente. */
const COLUNA_DO_ALVO: Record<AlvoTroca, string> = {
  PARTICIPANTE: "pessoa_id",
  CONTRATADO: "favorecido_pessoa_id",
};

const novoLote = () => `tp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Registra e aplica a troca de `ids` para `pessoaNovaId`, numa transação que
 * já está aberta. O registro sai ANTES do UPDATE, para ler a pessoa anterior
 * da própria linha.
 */
async function gravarTroca(
  tx: Tx,
  alvo: AlvoTroca,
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
         (conexo_id, pessoa_anterior_id, pessoa_nova_id, motivo, descricao, canal, lote, usuario, usuario_nome, alvo)
       select c.id, ${PESSOA_DO_ALVO[alvo]}, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8
         from conexos c
        where c.id in (select value from openjson(@p0))`,
      [lista, pessoaNovaId, motivo, descricao, canal, lote, quem.login, quem.nome, alvo],
    );
    await tx.execute(
      `update conexos set ${COLUNA_DO_ALVO[alvo]} = @p1, atualizado_em = sysdatetimeoffset()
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
export async function previaTroca(
  conexoIds: readonly string[],
  alvo: AlvoTroca = "PARTICIPANTE",
): Promise<LinhaPrevia[]> {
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
            pe.nome as participante, a.pessoa_id as pessoaId,
            case when ${E_PAGO} then 1 else 0 end as pago
       from conexos c
       cross apply (select ${PESSOA_DO_ALVO[alvo]} as pessoa_id) a
       join produtos p on p.id = c.produto_id
       left join reexibicoes rx on rx.id = c.reexibicao_id
       left join pessoas pe on pe.id = a.pessoa_id
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where c.id in (select value from openjson(@p0))
      order by c.id_ordem, c.id`,
    [JSON.stringify(conexoIds)],
  );
  return linhas.map((linha) => ({
    id: linha.id,
    obra: linha.obra ?? "",
    origem: linha.origem,
    dataReexibicao: linha.dataReexibicao,
    participante: linha.participante ?? "",
    pessoaId: linha.pessoaId,
    pago: !!linha.pago,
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

export async function trocarParticipante(
  entrada: EntradaTroca,
  sessao: Sessao,
): Promise<ResultadoTroca> {
  const [nova] = await query<{ id: string; nome: string; tipo: string; status: string }>(
    `select id, nome, tipo_cadastro as tipo, status from pessoas where id = @p0`,
    [entrada.pessoaId],
  );
  if (!nova) throw new ErroHttp(400, "A pessoa escolhida não existe no Cadastro de Pessoas.");
  // A tela só oferece pessoa física; quem decide é o servidor, como no rateio.
  if (entrada.alvo === "PARTICIPANTE" && nova.tipo.startsWith("PJ_")) {
    throw new ErroHttp(400, "O participante precisa ser pessoa física.");
  }
  const quem: Quem = { login: sessao.login, nome: sessao.nome || sessao.login };
  const alvo = entrada.alvo;
  const descricao = entrada.motivo === "OUTRO" ? (entrada.descricao ?? null) : null;
  const lote = novoLote();

  const resultado = await withTransaction(async (tx) => {
    const alvos = await tx.query<{
      id: string;
      pessoa_id: string | null;
      produto_id: string;
      origem: string;
      pago: number;
    }>(
      `select c.id, ${PESSOA_DO_ALVO[alvo]} as pessoa_id, c.produto_id, c.origem,
              case when ${E_PAGO} then 1 else 0 end as pago
         from conexos c
         left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
        where c.id in (select value from openjson(@p0))`,
      [JSON.stringify(entrada.conexoIds)],
    );
    const pagosFora = entrada.incluirPagos
      ? 0
      : alvos.filter((conexoAlvo) => conexoAlvo.pago).length;
    const candidatos = alvos.filter((conexoAlvo) => entrada.incluirPagos || !conexoAlvo.pago);
    const trocar = candidatos.filter((conexoAlvo) => conexoAlvo.pessoa_id !== nova.id);
    const jaEram = candidatos.length - trocar.length;
    if (!trocar.length) return { trocados: 0, pagosFora, jaEram, regras: 0, ids: [] as string[] };
    // Vínculo NOVO só com pessoa ativa (1.4.31), como em `trocarParteDoConexo`:
    // a lista da tela só traz as ativas, e a chamada direta gravava uma
    // inativada. O conexo que já era dela fica como está (cai em `jaEram`).
    if (nova.status !== "ATIVO") {
      throw new ErroHttp(
        400,
        `Pessoa inativa não pode ser escolhida como ${NOME_DO_ALVO[alvo].toLowerCase()}.`,
      );
    }

    const ids = trocar.map((conexoAlvo) => conexoAlvo.id);
    await gravarTroca(tx, alvo, ids, nova.id, entrada.motivo, descricao, "GRADE", lote, quem);

    // Conexos futuros: uma regra por obra e pessoa de antes. A regra que já
    // existia para o mesmo par é encerrada — vale a mais nova.
    let regras = 0;
    if (entrada.conexosFuturos) {
      const pares = new Map<string, { produto: string; original: string }>();
      for (const conexoAlvo of trocar)
        if (conexoAlvo.pessoa_id)
          pares.set(`${conexoAlvo.produto_id}\u0000${conexoAlvo.pessoa_id}`, {
            produto: conexoAlvo.produto_id,
            original: conexoAlvo.pessoa_id,
          });
      for (const { produto, original } of pares.values()) {
        await tx.execute(
          `update regras_troca_participante
              set encerrada_em = sysdatetimeoffset(), encerrada_por = @p2
            where produto_id = @p0 and pessoa_original_id = @p1 and alvo = @p3
              and encerrada_em is null`,
          [produto, original, quem.login, alvo],
        );
        await tx.execute(
          `insert into regras_troca_participante
             (id, produto_id, pessoa_original_id, pessoa_nova_id, motivo, descricao, criado_por, criado_por_nome, alvo)
           values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8)`,
          [
            novoLote(),
            produto,
            original,
            nova.id,
            entrada.motivo,
            descricao,
            quem.login,
            quem.nome,
            alvo,
          ],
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
        `${NOME_DO_ALVO[alvo]} trocado em ${ids.length} conexo(s) para ${nova.nome} — motivo: ` +
          `${MOTIVOS_TROCA[entrada.motivo]}${descricao ? ` (${descricao})` : ""}` +
          `${regras ? `; vale também para conexos futuros` : ""}. IDs: ${mostrados}`,
        quem.login,
        quem.nome,
      ],
    );
    return { trocados: ids.length, pagosFora, jaEram, regras, ids };
  });

  // A busca da grade leva o nome do participante; o do contratado, não.
  if (resultado.ids.length && alvo === "PARTICIPANTE") {
    await recalcularConexos({ tipo: "conexos", ids: resultado.ids });
  }
  return {
    trocados: resultado.trocados,
    pagosFora: resultado.pagosFora,
    jaEram: resultado.jaEram,
    regras: resultado.regras,
  };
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

const rotuloMotivo = (motivo: string) => MOTIVOS_TROCA[motivo as MotivoTroca] ?? motivo;

export async function historicoTroca(
  conexoId: string,
  alvo: AlvoTroca = "PARTICIPANTE",
): Promise<HistoricoTroca | null> {
  const [contagem] = await query<{
    produto_id: string;
    pessoa_id: string | null;
    atual: string | null;
    original_id: string | null;
    original: string | null;
    obra: string | null;
  }>(
    // Original: a pessoa do item de elenco; sem elenco, a de antes da primeira
    // troca; sem troca nenhuma, a de hoje.
    // No Contratado, o item de elenco não diz nada: vale a de antes da primeira
    // troca e, sem troca, a de hoje.
    `select c.produto_id, a.pessoa_id, pe.nome as atual, o.original_id,
            po.nome as original, p.titulo as obra
       from conexos c
       cross apply (select ${PESSOA_DO_ALVO[alvo]} as pessoa_id) a
       join produtos p on p.id = c.produto_id
       left join pessoas pe on pe.id = a.pessoa_id
       left join elenco_items ei on ei.id = c.elenco_item_id
       cross apply (select coalesce(
                     case when @p1 = 'PARTICIPANTE' then ei.pessoa_id end,
                     (select top 1 t.pessoa_anterior_id from conexos_trocas_participante t
                       where t.conexo_id = c.id and t.alvo = @p1 order by t.id),
                     a.pessoa_id) as original_id) o
       left join pessoas po on po.id = o.original_id
      where c.id = @p0`,
    [conexoId, alvo],
  );
  if (!contagem) return null;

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
      where t.conexo_id = @p0 and t.alvo = @p1
      order by t.id desc`,
    [conexoId, alvo],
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
        and r.alvo = @p2
      order by r.criado_em desc`,
    // Só as regras do participante ORIGINAL deste conexo: a de outro
    // participante da mesma obra, trocado para a mesma pessoa, não é desta linha.
    [contagem.produto_id, contagem.original_id ?? "", alvo],
  );

  return {
    participante: contagem.atual ?? "",
    original: trocas.length ? (contagem.original ?? trocas[trocas.length - 1].de ?? "") : "",
    obra: contagem.obra ?? "",
    trocas: trocas.map((troca) => ({
      id: Number(troca.id),
      quando: troca.quando,
      quem: troca.quem ?? "",
      de: troca.de ?? "—",
      para: troca.para ?? "—",
      motivo: rotuloMotivo(troca.motivo),
      descricao: troca.descricao,
      canal: troca.canal,
    })),
    regras: regras.map((regra) => ({
      id: regra.id,
      quando: regra.quando,
      quem: regra.quem ?? "",
      de: regra.de ?? "—",
      para: regra.para ?? "—",
      motivo: rotuloMotivo(regra.motivo),
    })),
  };
}

/** Encerra a regra de conexos futuros. As trocas que ela fez continuam. */
export async function encerrarRegra(regraId: string, sessao: Sessao): Promise<boolean> {
  const alteradas = await execute(
    `update regras_troca_participante
        set encerrada_em = sysdatetimeoffset(), encerrada_por = @p1
      where id = @p0 and encerrada_em is null`,
    [regraId, sessao.login],
  );
  return alteradas > 0;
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

/**
 * ANTES de apagar: os atributos de cada conexo que a regeração substitui.
 *
 * `[dataBase]` entre colchetes (1.4.31): DATABASE é palavra reservada do T-SQL,
 * e `as dataBase` sem eles fazia toda geração cair com "Incorrect syntax near
 * the keyword 'dataBase'" — desde a 1.4.13, quando a consulta entrou.
 */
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
            c.data_base as [dataBase], c.orcamento_id as orcamentoId
       from conexos c
      where c.produto_id = @p0 and c.origem = @p1
        and (@p2 is null or c.reexibicao_id = @p2)`,
    [produtoId, origem, reexibicaoId],
  );
  return new Map(
    linhas.map((linha) => [
      chaveRegeracao(linha.elenco_item_id, linha.origem, linha.reexibicao_id),
      {
        observacoes: linha.observacoes,
        ordem: linha.ordem,
        dataBase: linha.dataBase,
        orcamentoId: linha.orcamentoId,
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
  alvo: AlvoTroca = "PARTICIPANTE",
): Promise<Map<string, TrocaEmVigor>> {
  const linhas = await tx.query<{
    elenco_item_id: string | null;
    origem: string;
    reexibicao_id: string | null;
    pessoa_id: string;
    motivo: string;
    descricao: string | null;
  }>(
    `select c.elenco_item_id, c.origem, c.reexibicao_id,
            c.${COLUNA_DO_ALVO[alvo]} as pessoa_id, t.motivo, t.descricao
       from conexos c
      cross apply (select top 1 motivo, descricao from conexos_trocas_participante t
                    where t.conexo_id = c.id and t.alvo = @p3 order by t.id desc) t
      where c.produto_id = @p0 and c.origem = @p1
        and (@p2 is null or c.reexibicao_id = @p2) and c.${COLUNA_DO_ALVO[alvo]} is not null`,
    [produtoId, origem, reexibicaoId, alvo],
  );
  const out = new Map<string, TrocaEmVigor>();
  for (const linha of linhas)
    out.set(chaveRegeracao(linha.elenco_item_id, linha.origem, linha.reexibicao_id), {
      pessoaId: linha.pessoa_id,
      motivo: linha.motivo as MotivoTroca,
      descricao: linha.descricao,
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
  alvo: AlvoTroca = "PARTICIPANTE",
): Promise<string[]> {
  const lote = novoLote();
  // A pessoa que cada conexo novo mostra: no Contratado, vem do contrato.
  const pessoaDe = new Map<string, string | null>();
  if (alvo === "PARTICIPANTE")
    for (const novo of novos) pessoaDe.set(novo.id, novo.pessoaId ?? null);
  else {
    for (let i = 0; i < novos.length; i += 5_000) {
      const atuais = await tx.query<{ id: string; pessoa_id: string | null }>(
        `select c.id, ${PESSOA_DO_ALVO[alvo]} as pessoa_id from conexos c
          where c.id in (select value from openjson(@p0))`,
        [JSON.stringify(novos.slice(i, i + 5_000).map((novo) => novo.id))],
      );
      for (const atual of atuais) pessoaDe.set(atual.id, atual.pessoa_id);
    }
  }
  const trocados: string[] = [];
  const restantes: Array<(typeof novos)[number]> = [];
  // Agrupa por (pessoa nova, motivo, descrição): um INSERT/UPDATE por grupo.
  const grupos = new Map<string, { t: TrocaEmVigor; ids: string[] }>();
  for (const novo of novos) {
    const troca = antigas.get(
      chaveRegeracao(novo.elencoItemId ?? null, novo.origem, novo.reexibicaoId ?? null),
    );
    if (!troca || troca.pessoaId === pessoaDe.get(novo.id)) {
      if (!troca) restantes.push(novo);
      continue;
    }
    const chave = `${troca.pessoaId}\u0000${troca.motivo}\u0000${troca.descricao ?? ""}`;
    const grupo = grupos.get(chave) ?? { t: troca, ids: [] };
    grupo.ids.push(novo.id);
    grupos.set(chave, grupo);
  }
  for (const { t, ids } of grupos.values()) {
    await gravarTroca(tx, alvo, ids, t.pessoaId, t.motivo, t.descricao, "REGERACAO", lote, quem);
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
      where produto_id = @p0 and encerrada_em is null and alvo = @p1`,
    [produtoId, alvo],
  );
  for (const regra of regras) {
    const ids = restantes
      .filter((novo) => pessoaDe.get(novo.id) === regra.pessoa_original_id)
      .map((novo) => novo.id);
    if (!ids.length) continue;
    await gravarTroca(
      tx,
      alvo,
      ids,
      regra.pessoa_nova_id,
      regra.motivo as MotivoTroca,
      regra.descricao,
      "REGRA",
      lote,
      quem,
    );
    trocados.push(...ids);
  }
  return trocados;
}
