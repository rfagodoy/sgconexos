import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, bulkInsertRows, type BulkColumn } from "@/db/client";
import { TIPO_CADASTRO_BADGE, type Pessoa } from "./types";
import { cnpjMask } from "./cnpj";
import { ErroHttp, exigirPermissao, exigirInclusaoOuAlteracao } from "@/lib/auth/sessao";
import { consultaPaginaSchema, type PaginaCadastro } from "@/lib/cadastros/pagina";
import {
  consultarPagina,
  dataComoTela,
  rotuloDeCodigo,
  type DefinicaoLista,
} from "@/lib/cadastros/pagina-sql";
import { comHistorico, executorDireto, registrarInclusoes } from "@/lib/historico/registrar";

/** Escapa curingas do LIKE para que o termo do usuário case literalmente. */
function escapeLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (caractere) => `\\${caractere}`);
}

// ─── Schema ───────────────────────────────────────────────────────────────────

const tipoCadastroSchema = z.enum([
  "PF_BRASILEIRA",
  "PF_ESTRANGEIRA",
  "PJ_BRASILEIRA",
  "PJ_ESTRANGEIRA",
]);

const pessoaSchema = z.object({
  id: z.string(),
  tipoCadastro: tipoCadastroSchema,
  nome: z.string(),
  numeroIdentificacao: z.string().optional().nullable(),
  cnpj: z.string().optional().nullable(),
  cpf: z.string().optional().nullable(),
  dataNascimento: z.string().optional().nullable(),
  participanteFalecido: z.string().optional().nullable(),
  codigoSap: z.string(),
  email: z.string(),
  telefonesCelular: z.array(z.string()),
  telefonesFixo: z.array(z.string()),
  status: z.enum(["ATIVO", "INATIVO"]),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

/** Início da recusa de Código SAP repetido. O formulário a mostra no campo. */
const PREFIXO_SAP_DUPLICADO = "Já existe um cadastro com o Código SAP";
/** Início da recusa de CPF/CNPJ repetido (1.4.19). O formulário a mostra no campo. */
const PREFIXO_CPF_DUPLICADO = "Já existe um cadastro com o CPF";
const PREFIXO_CNPJ_DUPLICADO = "Já existe um cadastro com o CNPJ";

/** Documento sem máscara, em maiúsculas (o CNPJ pode ser alfanumérico). */
function soLetrasEDigitos(texto: string): string {
  return texto.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

// ─── Mapeamento de linha ─────────────────────────────────────────────────────
//
// O SELECT abaixo já devolve as colunas snake_case com ALIAS em camelCase. Os
// timestamps voltam como Date (DATETIMEOFFSET) e as colunas de telefone como
// NVARCHAR(MAX) contendo um array JSON.

type PessoaRow = {
  id: string;
  tipoCadastro: string;
  nome: string;
  numeroIdentificacao: string | null;
  cnpj: string | null;
  cpf: string | null;
  dataNascimento: string | null;
  participanteFalecido: string | null;
  codigoSap: string;
  email: string;
  telefonesCelular: string | null; // JSON array
  telefonesFixo: string | null; // JSON array
  status: string;
  criadoEm: Date;
  atualizadoEm: Date;
};

/** Lista de colunas (snake → camelCase) reutilizada nos SELECTs de Pessoa. */
const PESSOA_COLS = `id,
       tipo_cadastro         AS tipoCadastro,
       nome,
       numero_identificacao  AS numeroIdentificacao,
       cnpj,
       cpf,
       data_nascimento       AS dataNascimento,
       participante_falecido AS participanteFalecido,
       codigo_sap            AS codigoSap,
       email,
       telefones_celular     AS telefonesCelular,
       telefones_fixo        AS telefonesFixo,
       status,
       criado_em             AS criadoEm,
       atualizado_em         AS atualizadoEm`;

/** JSON array → string[] (null/'' → []). */
function parseTelefones(texto: string | null): string[] {
  if (!texto) return [];
  try {
    const lido = JSON.parse(texto);
    return Array.isArray(lido) ? (lido as string[]) : [];
  } catch {
    return [];
  }
}

function mapRow(row: PessoaRow): Pessoa {
  return {
    id: row.id,
    tipoCadastro: row.tipoCadastro as Pessoa["tipoCadastro"],
    nome: row.nome,
    numeroIdentificacao: row.numeroIdentificacao ?? undefined,
    cnpj: row.cnpj ?? undefined,
    cpf: row.cpf ?? undefined,
    dataNascimento: row.dataNascimento ?? undefined,
    participanteFalecido: row.participanteFalecido ?? undefined,
    codigoSap: row.codigoSap,
    email: row.email,
    telefonesCelular: parseTelefones(row.telefonesCelular),
    telefonesFixo: parseTelefones(row.telefonesFixo),
    status: row.status as "ATIVO" | "INATIVO",
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Parâmetros de escrita ───────────────────────────────────────────────────
//
// Tupla ordenada com os valores físicos de uma pessoa. Os arrays de telefone
// viram JSON (default '[]') e os timestamps viram Date. A ordem casa com a
// lista de colunas usada no UPSERT e no bulk insert.

function pessoaParams(dados: z.infer<typeof pessoaSchema>): unknown[] {
  return [
    dados.id, //                          @p0  id
    dados.tipoCadastro, //                @p1  tipo_cadastro
    dados.nome, //                        @p2  nome
    dados.numeroIdentificacao ?? null, // @p3  numero_identificacao
    dados.cnpj ?? null, //                @p4  cnpj
    dados.cpf ?? null, //                 @p5  cpf
    dados.dataNascimento ?? null, //      @p6  data_nascimento
    dados.participanteFalecido ?? null, //@p7  participante_falecido
    dados.codigoSap, //                   @p8  codigo_sap
    dados.email, //                       @p9  email
    JSON.stringify(dados.telefonesCelular ?? []), // @p10 telefones_celular
    JSON.stringify(dados.telefonesFixo ?? []), //    @p11 telefones_fixo
    dados.status, //                      @p12 status
    new Date(dados.criadoEm), //          @p13 criado_em
    new Date(dados.atualizadoEm), //      @p14 atualizado_em
  ];
}

/** Colunas físicas de pessoas, na mesma ordem de `pessoaParams`. */
const PESSOA_INSERT_COLS = [
  "id",
  "tipo_cadastro",
  "nome",
  "numero_identificacao",
  "cnpj",
  "cpf",
  "data_nascimento",
  "participante_falecido",
  "codigo_sap",
  "email",
  "telefones_celular",
  "telefones_fixo",
  "status",
  "criado_em",
  "atualizado_em",
];
// Tipos para o bulk copy (mesma ordem de PESSOA_INSERT_COLS). O flag `nullable`
// PRECISA bater com a coluna real (o bulk copy TDS rejeita NOT NULL declarado
// como nullable). JSON em NVARCHAR(MAX), timestamps em DATETIMEOFFSET.
const PESSOA_NOT_NULL = new Set([
  "id",
  "tipo_cadastro",
  "nome",
  "codigo_sap",
  "email",
  "telefones_celular",
  "telefones_fixo",
  "status",
  "criado_em",
  "atualizado_em",
]);
const PESSOA_BULK: BulkColumn[] = PESSOA_INSERT_COLS.map((name) => ({
  name,
  type:
    name === "telefones_celular" || name === "telefones_fixo"
      ? "nvarcharmax"
      : name === "criado_em" || name === "atualizado_em"
        ? "datetimeoffset"
        : "nvarchar",
  nullable: !PESSOA_NOT_NULL.has(name),
}));

// ─── Server functions ─────────────────────────────────────────────────────────

// Lista paginada no servidor (1.1.13). Substitui `listPessoas`, que devolvia a
// tabela inteira — 5,9 MB com 200 mil conexos importados, a cada visita à tela.
const LISTA_PESSOAS: DefinicaoLista = (() => {
  const documento = `(case p.tipo_cadastro
      when 'PF_BRASILEIRA' then 'CPF ' + nullif(p.cpf, '')
      when 'PJ_BRASILEIRA' then 'CNPJ ' + nullif(p.cnpj, '')
      else 'ID ' + nullif(p.numero_identificacao, '') end)`;
  const tipo = rotuloDeCodigo("p.tipo_cadastro", TIPO_CADASTRO_BADGE);
  return {
    from: "pessoas p",
    colunas: {
      nome: { sql: "p.nome", tipo: "text" },
      tipoCadastro: { sql: tipo, tipo: "enum" },
      documento: { sql: documento, tipo: "text" },
      codigoSap: { sql: "p.codigo_sap", tipo: "text" },
      email: { sql: "p.email", tipo: "text" },
      dataNascimento: { sql: "p.data_nascimento", tipo: "date" },
      status: { sql: "p.status", tipo: "enum" },
    },
    busca: [
      "p.nome",
      documento,
      "p.codigo_sap",
      "p.email",
      tipo,
      "p.status",
      dataComoTela("p.data_nascimento"),
    ],
    ordemPadrao: "p.nome",
    desempate: "p.id",
  };
})();

export const listPessoasPagina = createServerFn({ method: "POST" })
  .validator(consultaPaginaSchema)
  .handler(async ({ data }): Promise<PaginaCadastro<Pessoa>> => {
    await exigirPermissao("cadastros.pessoas.visualizar");
    const pagina = await consultarPagina<PessoaRow>(LISTA_PESSOAS, PESSOA_COLS, data);
    return { ...pagina, rows: pagina.rows.map(mapRow) };
  });

/** Uma pessoa por id — o detalhe e o formulário não precisam da tabela inteira. */
export const getPessoaById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("cadastros.pessoas.visualizar");
    const row = await queryOne<PessoaRow>(`SELECT ${PESSOA_COLS} FROM pessoas WHERE id = @p0`, [
      data.id,
    ]);
    return row ? mapRow(row) : null;
  });

// ─── Busca server-side para comboboxes (não carrega a base inteira) ────────────

/** Busca pessoas por nome (limite pequeno) → opções {value,label} para combobox. */
export const searchPessoas = createServerFn({ method: "GET" })
  .validator(
    z.object({
      term: z.string().optional(),
      limit: z.number().optional(),
      /** Só estes tipos de cadastro (1.4.13: o herdeiro é pessoa física). */
      tipos: z.array(tipoCadastroSchema).optional(),
    }),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("cadastros.pessoas.visualizar");
    const term = (data.term ?? "").trim();
    const limit = Math.min(Math.max(Math.floor(data.limit ?? 30), 1), 100);
    const params: unknown[] = [];
    const conds: string[] = [];
    if (term) {
      params.push(`%${escapeLike(term)}%`);
      conds.push(`nome LIKE @p0 ESCAPE '\\'`);
    }
    if (data.tipos?.length) {
      const inicio = params.length;
      params.push(...data.tipos);
      conds.push(`tipo_cadastro IN (${data.tipos.map((_, i) => `@p${inicio + i}`).join(", ")})`);
    }
    // TOP recebe um inteiro já validado/clampado (constante, nunca entrada crua).
    const rows = await query<{ id: string; nome: string }>(
      `SELECT TOP (${limit}) id, nome FROM pessoas
        ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
        ORDER BY nome`,
      params,
    );
    return rows.map((linha) => ({ value: linha.id, label: linha.nome }));
  });

/** Resolve rótulos de várias pessoas por id (para exibir seleções já gravadas). */
export const pessoasByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("cadastros.pessoas.visualizar");
    if (data.ids.length === 0) return [];
    const placeholders = data.ids.map((_, i) => `@p${i}`).join(", ");
    const rows = await query<{ id: string; nome: string }>(
      `SELECT id, nome FROM pessoas WHERE id IN (${placeholders})`,
      data.ids,
    );
    return rows.map((linha) => ({ value: linha.id, label: linha.nome }));
  });

/** Dados de exibição (nome/tipo/SAP) de várias pessoas por id. */
export const pessoaCardsByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("cadastros.pessoas.visualizar");
    if (data.ids.length === 0) return [];
    const placeholders = data.ids.map((_, i) => `@p${i}`).join(", ");
    const rows = await query<{
      id: string;
      nome: string;
      tipoCadastro: string;
      codigoSap: string;
    }>(
      `SELECT id, nome, tipo_cadastro AS tipoCadastro, codigo_sap AS codigoSap
         FROM pessoas
        WHERE id IN (${placeholders})`,
      data.ids,
    );
    return rows.map((linha) => ({
      id: linha.id,
      nome: linha.nome,
      tipoCadastro: linha.tipoCadastro as Pessoa["tipoCadastro"],
      codigoSap: linha.codigoSap,
    }));
  });

export const upsertPessoa = createServerFn({ method: "POST" })
  .validator(pessoaSchema)
  .handler(async ({ data }) => {
    const { sessao } = await exigirInclusaoOuAlteracao(
      "pessoas",
      data.id,
      "cadastros.pessoas.incluir",
      "cadastros.pessoas.alterar",
    );
    const valores = pessoaParams(data);
    // Gravação e histórico na mesma transação (1.4.30). As conferências de
    // duplicidade vão junto: a recusa desfaz a transação sem deixar rastro.
    const antes = await comHistorico(
      { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
      async (executor) => {
        // Nome anterior: se mudou, `calc_busca` dos conexos da pessoa fica velho.
        const [anterior] = await executor.query<{ nome: string }>(
          `SELECT nome FROM pessoas WHERE id = @p0`,
          [data.id],
        );
        // Inclusão com CPF ou CNPJ que já é de outro cadastro (1.4.19). Compara só
        // letras e dígitos: a base tem documentos com e sem máscara. Só na
        // inclusão, pelo mesmo motivo do Código SAP abaixo.
        if (!anterior) {
          const documentos: Array<[string, "cpf" | "cnpj", string | null | undefined]> = [
            [PREFIXO_CPF_DUPLICADO, "cpf", data.tipoCadastro === "PF_BRASILEIRA" ? data.cpf : null],
            [
              PREFIXO_CNPJ_DUPLICADO,
              "cnpj",
              data.tipoCadastro === "PJ_BRASILEIRA" ? data.cnpj : null,
            ],
          ];
          for (const [prefixo, coluna, valor] of documentos) {
            const doc = soLetrasEDigitos(valor ?? "");
            if (!doc) continue;
            const [dono] = await executor.query<{ nome: string }>(
              `SELECT TOP (1) nome FROM pessoas
                WHERE ${coluna} IS NOT NULL
                  AND UPPER(REPLACE(REPLACE(REPLACE(REPLACE(${coluna}, N'.', N''), N'-', N''), N'/', N''), N' ', N'')) = @p0
                ORDER BY nome`,
              [doc],
            );
            if (dono) {
              const exibido = coluna === "cnpj" ? cnpjMask(doc) : (valor ?? "");
              throw new ErroHttp(409, `${prefixo} ${exibido}: ${dono.nome}.`);
            }
          }
        }
        // Inclusão com Código SAP que já é de outro cadastro (1.4.13). Só na
        // inclusão: a base tem duplicados antigos, e eles não podem impedir a edição.
        const codigoSap = data.codigoSap.trim();
        if (!anterior && codigoSap) {
          const [dono] = await executor.query<{ nome: string }>(
            `SELECT TOP (1) nome FROM pessoas WHERE codigo_sap = @p0 ORDER BY nome`,
            [codigoSap],
          );
          if (dono) {
            throw new ErroHttp(409, `${PREFIXO_SAP_DUPLICADO} ${codigoSap}: ${dono.nome}.`);
          }
        }
        // Upsert por id: atualiza colunas mutáveis (preserva criado_em); se nenhuma
        // linha foi afetada, insere.
        await executor.execute(
          `UPDATE pessoas
              SET tipo_cadastro = @p1, nome = @p2, numero_identificacao = @p3,
                  cnpj = @p4, cpf = @p5, data_nascimento = @p6,
                  participante_falecido = @p7, codigo_sap = @p8, email = @p9,
                  telefones_celular = @p10, telefones_fixo = @p11, status = @p12,
                  atualizado_em = @p14
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO pessoas
               (id, tipo_cadastro, nome, numero_identificacao, cnpj, cpf,
                data_nascimento, participante_falecido, codigo_sap, email,
                telefones_celular, telefones_fixo, status, criado_em, atualizado_em)
             VALUES
               (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12, @p13, @p14);`,
          valores,
        );
        return anterior ?? null;
      },
    );

    // Só recalcula alteração real de nome (não inclusão nova, que ainda não tem
    // conexos). Escopo "pessoa" cobre só os conexos dela. Fora da transação: o
    // recálculo é longo e não pode segurar a trava do registro.
    if (antes && antes.nome !== data.nome) {
      const { recalcularConexos } = await import("@/lib/conexos/recalculo");
      await recalcularConexos({ tipo: "pessoa", pessoaId: data.id });
    }
  });

export const deletePessoaById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("cadastros.pessoas.excluir");
    await comHistorico(
      { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
      (executor) => executor.execute(`DELETE FROM pessoas WHERE id = @p0`, [data.id]),
    );
  });

// Mapa camelCase → coluna física, para o update parcial.
const PESSOA_DB_COL: Record<string, string> = {
  nome: "nome",
  tipoCadastro: "tipo_cadastro",
  numeroIdentificacao: "numero_identificacao",
  cnpj: "cnpj",
  cpf: "cpf",
  dataNascimento: "data_nascimento",
  participanteFalecido: "participante_falecido",
  codigoSap: "codigo_sap",
  email: "email",
  telefonesCelular: "telefones_celular",
  telefonesFixo: "telefones_fixo",
  status: "status",
};

/**
 * Atualização PARCIAL de pessoa: aplica só os campos informados (merge),
 * preservando os demais. Telefones vão como JSON. Usado na importação para
 * atualizar uma pessoa já existente sem apagar dados não informados.
 */
export const updatePessoaFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: pessoaSchema.partial() }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("cadastros.pessoas.alterar");
    const params: unknown[] = [data.id];
    const sets: string[] = [];
    for (const [campo, valor] of Object.entries(data.patch)) {
      if (campo === "id" || valor === undefined) continue;
      const col = PESSOA_DB_COL[campo];
      if (!col) continue;
      params.push(
        campo === "telefonesCelular" || campo === "telefonesFixo"
          ? JSON.stringify(valor ?? [])
          : valor,
      );
      sets.push(`${col} = @p${params.length - 1}`);
    }
    if (sets.length === 0) return;
    params.push(new Date());
    sets.push(`atualizado_em = @p${params.length - 1}`);
    await comHistorico(
      { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
      (executor) =>
        executor.execute(`UPDATE pessoas SET ${sets.join(", ")} WHERE id = @p0`, params),
    );

    // O nome da pessoa é materializado em `calc_busca` dos conexos dela; sem
    // recálculo, buscar pelo nome novo não encontra esses conexos. Só a BUSCA
    // depende do nome — nenhuma fórmula do RF007 —, e o escopo "pessoa" cobre
    // exatamente os conexos afetados.
    if (Object.prototype.hasOwnProperty.call(data.patch, "nome")) {
      const { recalcularConexos } = await import("@/lib/conexos/recalculo");
      await recalcularConexos({ tipo: "pessoa", pessoaId: data.id });
    }
  });

/** Inserção em massa (importação). Ignora conflitos de id (registros novos). */
export const bulkInsertPessoas = createServerFn({ method: "POST" })
  .validator(z.array(pessoaSchema))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    const rows = data.map(pessoaParams);
    await bulkInsertRows("pessoas", PESSOA_BULK, rows);
    // Histórico logo DEPOIS do bulk, fora de transação (1.4.30): o bulk copy só
    // entra numa transação pelo `sql.Request` dela, que `withTransaction` não
    // expõe. A fotografia é a própria linha gravada (mesma ordem de colunas),
    // sem reler 1 a 1 o que acabou de entrar.
    await registrarInclusoes(
      executorDireto,
      sessao,
      "pessoas",
      rows.map((valores) => ({
        id: String(valores[0]),
        foto: Object.fromEntries(PESSOA_INSERT_COLS.map((coluna, i) => [coluna, valores[i]])),
      })),
      "lote",
    );
  });
