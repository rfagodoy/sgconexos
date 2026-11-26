import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query } from "@/db/client";
import { identificadorSql } from "@/db/identificador";
import type { LookupItem, StatusLookup } from "./types";
import { exigirAutenticado, exigirPermissao, exigirInclusaoOuAlteracao } from "@/lib/auth/sessao";
import type { Permissao } from "@/lib/auth/permission-types";
import { comHistorico } from "@/lib/historico/registrar";
import type { CadastroHistorico } from "@/lib/historico/cadastros";

// ─── Schemas ─────────────────────────────────────────────────────────────────

const itemSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  nome: z.string(),
  status: z.enum(["ATIVO", "INATIVO"]),
  extra: z.record(z.string(), z.string()).optional().nullable(),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Mapeamento de linha ─────────────────────────────────────────────────────
//
// O SQL Server devolve `extra` como NVARCHAR(MAX) (JSON serializado) e os
// timestamps como Date. mapRow reconstrói o LookupItem de domínio.

type LookupRow = {
  id: string;
  codigo: string;
  nome: string;
  status: string;
  extra: string | null; // JSON
  criadoEm: Date;
  atualizadoEm: Date;
};

function mapRow(row: LookupRow): LookupItem {
  return {
    id: row.id,
    codigo: row.codigo,
    nome: row.nome,
    status: row.status as StatusLookup,
    extra: row.extra ? (JSON.parse(row.extra) as Record<string, string>) : undefined,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Autorização ─────────────────────────────────────────────────────────────
//
// A guarda mora nos TRÊS helpers abaixo, não nos 27 server functions que os
// chamam. É de propósito: espalhada, ela seria esquecida no próximo lookup que
// alguém acrescentar; aqui, um cadastro novo nasce protegido, e esquecer de
// registrar a tabela no mapa abaixo faz a operação FALHAR — nunca liberar.
//
// A separação é: LER a lista basta estar autenticado (toda tela de cadastro
// precisa dos lookups para desenhar um select, e exigir a permissão do cadastro
// quebraria a tela de quem só consulta); MEXER exige a permissão do cadastro.

const PERMISSAO_POR_TABELA: Record<string, string> = {
  tipos_solicitacao: "cadastros.tipos_solicitacao",
  situacoes_pagamento: "cadastros.situacoes_pagamento",
  origem_despesa: "cadastros.origem_despesa",
  tipos_obra: "cadastros.tipos_obra",
  funcoes: "cadastros.funcoes",
  paises: "cadastros.paises",
  moedas: "cadastros.moedas",
  indices_reajuste: "cadastros.indices",
  orcamento: "cadastros.orcamento",
};

function permissoesDe(table: string, ...acoes: Array<"incluir" | "alterar" | "excluir">) {
  const prefixo = PERMISSAO_POR_TABELA[table];
  if (!prefixo) {
    // Falha fechada: tabela não mapeada é defeito de programação, e o caminho
    // seguro é recusar, não deixar passar.
    throw new Error(`Lookup "${table}" sem permissão mapeada em PERMISSAO_POR_TABELA.`);
  }
  return acoes.map((acao) => `${prefixo}.${acao}` as Permissao);
}

/** A tabela, conferida contra a lista acima antes de entrar no SQL (issue #34). */
const tabelaSql = (table: string) => identificadorSql(table, Object.keys(PERMISSAO_POR_TABELA));

// ─── Helpers de acesso (T-SQL) ───────────────────────────────────────────────
//
// `table`/`orderCol` são identificadores CONSTANTES internos (nunca entrada do
// usuário), e mesmo assim passam por `identificadorSql` antes de entrar no
// texto. Todo operando vai por bind param @pN.

async function lookupList(table: string, orderCol: string): Promise<LookupItem[]> {
  await exigirAutenticado();
  const tabela = tabelaSql(table);
  const ordem = identificadorSql(orderCol);
  const rows = await query<LookupRow>(
    `SELECT id, codigo, nome, status, extra,
            criado_em AS criadoEm, atualizado_em AS atualizadoEm
       FROM ${tabela}
      ORDER BY ${ordem}`,
  );
  return rows.map(mapRow);
}

// Lookups cujo CONTEÚDO entra no cálculo materializado (`calc_*`): o NOME de
// `origem_despesa`/`situacoes_pagamento` é comparado na fórmula ("Venda",
// "Pago") e `funcoes.extra.considerar` decide o ramo elenco × direção. Renomear
// um deles muda o cálculo de todos os conexos que o usam — ver recalculo.ts.
// `funcoes` recalcula só quem usa aquela função; os outros dois entram na
// comparação de forma ampla, então recalculam "todos".
function escopoRecalculoLookup(
  table: string,
  id: string,
): { tipo: "todos" } | { tipo: "funcao"; funcaoId: string } | null {
  if (table === "funcoes") return { tipo: "funcao", funcaoId: id };
  if (table === "origem_despesa" || table === "situacoes_pagamento") return { tipo: "todos" };
  return null;
}

// Upsert por id: atualiza as colunas mutáveis (preserva criado_em); se nenhuma
// linha foi afetada, insere.
async function lookupUpsert(table: string, data: z.infer<typeof itemSchema>): Promise<void> {
  // Upsert cobre inclusão e alteração: a permissão cobrada depende de o item
  // já existir (1.4.28; antes qualquer uma das duas servia).
  const tabela = tabelaSql(table);
  const [permIncluir, permAlterar] = permissoesDe(table, "incluir", "alterar");
  const { sessao } = await exigirInclusaoOuAlteracao(tabela, data.id, permIncluir, permAlterar);
  const extra = data.extra ? JSON.stringify(data.extra) : null;

  // Estado anterior: se `nome`/`extra` mudou num lookup que alimenta o cálculo,
  // as colunas materializadas dos conexos que o usam ficam velhas sem recálculo.
  const escopo = escopoRecalculoLookup(table, data.id);

  // Gravação e histórico na mesma transação (1.4.30): o "antes" que o
  // histórico fotografa serve também para decidir o recálculo.
  const antes = await comHistorico(
    { autor: sessao, cadastro: table as CadastroHistorico, registroId: data.id, tabela },
    async (executor) => {
      const [anterior] = await executor.query<{ nome: string; extra: string | null }>(
        `SELECT nome, extra FROM ${tabela} WHERE id = @p0`,
        [data.id],
      );
      await executor.execute(
        `UPDATE ${tabela}
            SET codigo = @p1, nome = @p2, status = @p3, extra = @p4, atualizado_em = @p6
          WHERE id = @p0;
         IF @@ROWCOUNT = 0
           INSERT INTO ${tabela} (id, codigo, nome, status, extra, criado_em, atualizado_em)
           VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6);`,
        [
          data.id,
          data.codigo,
          data.nome,
          data.status,
          extra,
          // Datas do servidor (1.4.28): as que a tela manda não valem como registro.
          new Date(),
          new Date(),
        ],
      );
      return anterior ?? null;
    },
  );

  // Só recalcula alteração real (não inclusão nova, que nenhum conexo referencia
  // ainda) e só quando o insumo do cálculo mudou. Fora da transação: o
  // recálculo é longo e não pode segurar a trava do registro.
  if (escopo && antes && (antes.nome !== data.nome || (antes.extra ?? null) !== extra)) {
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos(escopo);
  }
}

async function lookupDelete(table: string, id: string): Promise<void> {
  const sessao = await exigirPermissao(...permissoesDe(table, "excluir"));
  const tabela = tabelaSql(table);
  await comHistorico(
    { autor: sessao, cadastro: table as CadastroHistorico, registroId: id, tabela },
    (executor) => executor.execute(`DELETE FROM ${tabela} WHERE id = @p0`, [id]),
  );
}
// ─── tipos_solicitacao ────────────────────────────────────────────────────────

export const listTiposSolicitacao = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("tipos_solicitacao", "nome"),
);

export const upsertTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("tipos_solicitacao", data);
  });

export const deleteTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("tipos_solicitacao", data.id);
  });

// ─── situacoes_pagamento ──────────────────────────────────────────────────────

export const listSituacoesPagamento = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("situacoes_pagamento", "nome"),
);

export const upsertSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("situacoes_pagamento", data);
  });

export const deleteSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("situacoes_pagamento", data.id);
  });

// ─── origem_despesa ───────────────────────────────────────────────────────────

export const listOrigemDespesa = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("origem_despesa", "nome"),
);

export const upsertOrigemDespesa = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("origem_despesa", data);
  });

export const deleteOrigemDespesa = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("origem_despesa", data.id);
  });

// ─── tipos_obra ───────────────────────────────────────────────────────────────

export const listTiposObra = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("tipos_obra", "nome"),
);

export const upsertTipoObra = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("tipos_obra", data);
  });

export const deleteTipoObra = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("tipos_obra", data.id);
  });

// ─── funcoes ──────────────────────────────────────────────────────────────────

export const listFuncoes = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("funcoes", "nome"),
);

export const upsertFuncao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("funcoes", data);
  });

export const deleteFuncao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("funcoes", data.id);
  });

// ─── paises ───────────────────────────────────────────────────────────────────

export const listPaises = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("paises", "codigo"),
);

export const upsertPais = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("paises", data);
  });

export const deletePais = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("paises", data.id);
  });

// ─── moedas ───────────────────────────────────────────────────────────────────

export const listMoedas = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("moedas", "nome"),
);

export const upsertMoeda = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("moedas", data);
  });

export const deleteMoeda = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("moedas", data.id);
  });

// ─── indices_reajuste ─────────────────────────────────────────────────────────

export const listIndicesReajuste = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("indices_reajuste", "nome"),
);

export const upsertIndiceReajuste = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("indices_reajuste", data);
  });

export const deleteIndiceReajuste = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("indices_reajuste", data.id);
  });

// ─── orcamento ────────────────────────────────────────────────────────────────

export const listOrcamento = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("orcamento", "nome"),
);

export const upsertOrcamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("orcamento", data);
  });

export const deleteOrcamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("orcamento", data.id);
  });

// ─── Tipos exportados para o store ───────────────────────────────────────────

export interface LookupTableActions {
  listAll: () => Promise<LookupItem[]>;
  upsert: (opts: { data: LookupItem }) => Promise<void>;
  delete: (opts: { data: { id: string } }) => Promise<void>;
}
