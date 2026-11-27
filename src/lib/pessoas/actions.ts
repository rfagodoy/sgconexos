import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/db/client";
import { TIPO_CADASTRO_BADGE, type Pessoa } from "./types";
import { cnpjMask } from "./cnpj";
import { ErroHttp, exigirPermissao, exigirInclusaoOuAlteracao } from "@/lib/auth/sessao";
import { exigirSoCampos, recusarSeHouverFalhas } from "@/lib/validacao/servidor";
import { comStatusHttp } from "@/lib/lookups/status-http";
import { fraseEmUso } from "@/lib/lookups/regras";
import {
  ROTULOS_PESSOA,
  soLetrasEDigitos,
  validarPessoaAlterada,
  type DadosPessoa,
} from "./regras";
import { consultaPaginaSchema, type PaginaCadastro } from "@/lib/cadastros/pagina";
import {
  consultarPagina,
  dataComoTela,
  rotuloDeCodigo,
  type DefinicaoLista,
} from "@/lib/cadastros/pagina-sql";
import { comHistorico } from "@/lib/historico/registrar";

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

// Só a FORMA do pedido, com teto em todo texto e nos telefones (1.4.31). As
// regras do formulário rodam no handler, sobre o que mudou (`regras.ts`). Os
// tetos aqui são os das colunas, e não os do formulário, de propósito: um nome
// da carga com 146 caracteres que NÃO mudou tem de continuar passando.
// `criadoEm`/`atualizadoEm` são aceitos e ignorados: as datas são do servidor.
const textoOpcional = (max: number) => z.string().max(max).optional().nullable();

const pessoaSchema = z.object({
  id: z.string().min(1).max(150),
  tipoCadastro: tipoCadastroSchema,
  nome: z.string().max(450),
  numeroIdentificacao: textoOpcional(450),
  cnpj: textoOpcional(100),
  cpf: textoOpcional(100),
  dataNascimento: textoOpcional(100),
  participanteFalecido: textoOpcional(100),
  codigoSap: z.string().max(150),
  email: z.string().max(450),
  telefonesCelular: z.array(z.string().max(100)).max(50),
  telefonesFixo: z.array(z.string().max(100)).max(50),
  status: z.enum(["ATIVO", "INATIVO"]),
  criadoEm: z.string().max(40).optional(),
  atualizadoEm: z.string().max(40).optional(),
});

const idSchema = z.object({ id: z.string().max(150) });

/** Início da recusa de Código SAP repetido. O formulário a mostra no campo. */
const PREFIXO_SAP_DUPLICADO = "Já existe um cadastro com o Código SAP";
/** Início da recusa de CPF/CNPJ repetido (1.4.19). O formulário a mostra no campo. */
const PREFIXO_CPF_DUPLICADO = "Já existe um cadastro com o CPF";
const PREFIXO_CNPJ_DUPLICADO = "Já existe um cadastro com o CNPJ";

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
// viram JSON (default '[]'). As datas são sempre do servidor (1.4.31): até a
// 1.4.30 `criado_em`/`atualizado_em` vinham da tela, e uma chamada direta
// gravava a data que quisesse.

function pessoaParams(id: string, dados: DadosPessoa, agora: Date): unknown[] {
  return [
    id, //                                @p0  id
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
    agora, //                             @p13 criado_em (só na inclusão)
    agora, //                             @p14 atualizado_em
  ];
}

/** Linha gravada → os dados que a validação compara (o "antes"). */
function dadosDaLinha(pessoa: Pessoa): DadosPessoa {
  return {
    tipoCadastro: pessoa.tipoCadastro,
    nome: pessoa.nome,
    numeroIdentificacao: pessoa.numeroIdentificacao ?? null,
    cnpj: pessoa.cnpj ?? null,
    cpf: pessoa.cpf ?? null,
    dataNascimento: pessoa.dataNascimento ?? null,
    participanteFalecido: pessoa.participanteFalecido ?? null,
    codigoSap: pessoa.codigoSap ?? "",
    email: pessoa.email ?? "",
    telefonesCelular: pessoa.telefonesCelular,
    telefonesFixo: pessoa.telefonesFixo,
    status: pessoa.status,
  };
}

/**
 * Quem usa uma pessoa (as chaves estrangeiras da base, 26/11/2026). A recusa
 * da exclusão diz "em uso por 3 conexos e 1 contrato" em vez da frase genérica
 * do erro 547. Nos conexos a pessoa entra por três colunas; conta-se o conexo
 * uma vez só.
 */
const USOS_PESSOA: Array<{ rotulo: string; sql: string }> = [
  {
    rotulo: "conexos",
    sql: `SELECT COUNT(*) AS n FROM conexos
           WHERE pessoa_id = @p0 OR favorecido_pessoa_id = @p0 OR empresa_contratada_id = @p0`,
  },
  {
    rotulo: "partes de contratos",
    sql: `SELECT COUNT(*) AS n FROM contrato_partes WHERE pessoa_id = @p0`,
  },
  {
    rotulo: "itens de elenco de contratos",
    sql: `SELECT COUNT(*) AS n FROM elenco_items WHERE pessoa_id = @p0`,
  },
];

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
      term: z.string().max(200).optional(),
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

/**
 * Teto de ids por pedido (1.4.31): cada id é um parâmetro, e o SQL Server aceita
 * até 2.100 por instrução.
 */
const LIMITE_IDS = 2000;

/** Resolve rótulos de várias pessoas por id (para exibir seleções já gravadas). */
export const pessoasByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string().max(150)).max(LIMITE_IDS) }))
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
  .validator(z.object({ ids: z.array(z.string().max(150)).max(LIMITE_IDS) }))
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

/**
 * Inclusão ou alteração de pessoa. Desde a 1.4.31 o servidor aplica as regras
 * do formulário (`regras.ts`): tudo na inclusão, só o que mudou na edição —
 * um cadastro da carga com SAP "F01001441" continua editável enquanto o SAP
 * não for mexido. Devolve a pessoa como ficou gravada (nome sem espaços nas
 * pontas, CNPJ sem máscara, datas do servidor).
 */
export const upsertPessoa = createServerFn({ method: "POST" })
  .validator(pessoaSchema)
  .handler(
    async ({ data }): Promise<Pessoa> =>
      comStatusHttp(async () => {
        const { sessao } = await exigirInclusaoOuAlteracao(
          "pessoas",
          data.id,
          "cadastros.pessoas.incluir",
          "cadastros.pessoas.alterar",
        );
        // Gravação e histórico na mesma transação (1.4.30). As conferências vão
        // junto: a recusa desfaz a transação sem deixar rastro.
        const resultado = await comHistorico(
          { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
          async (executor) => {
            const [linha] = await executor.query<PessoaRow>(
              `SELECT ${PESSOA_COLS} FROM pessoas WHERE id = @p0`,
              [data.id],
            );
            const antes = linha ? dadosDaLinha(mapRow(linha)) : null;
            const { valores, falhas, alterados } = validarPessoaAlterada(antes, {
              tipoCadastro: data.tipoCadastro,
              nome: data.nome,
              numeroIdentificacao: data.numeroIdentificacao ?? null,
              cnpj: data.cnpj ?? null,
              cpf: data.cpf ?? null,
              dataNascimento: data.dataNascimento ?? null,
              participanteFalecido: data.participanteFalecido ?? null,
              codigoSap: data.codigoSap,
              email: data.email,
              telefonesCelular: data.telefonesCelular,
              telefonesFixo: data.telefonesFixo,
              status: data.status,
            });
            recusarSeHouverFalhas(falhas, ROTULOS_PESSOA);
            const tipoMudou = !!antes && antes.tipoCadastro !== valores.tipoCadastro;

            // CPF ou CNPJ que já é de outro cadastro (1.4.19). Compara só letras e
            // dígitos: a base tem documentos com e sem máscara. Até a 1.4.30 só na
            // inclusão; desde a 1.4.31 também quando a edição MUDA o documento (ou
            // o tipo, que o põe em uso) — o duplicado antigo que não mudou não
            // impede a edição.
            const documentos: Array<[string, "cpf" | "cnpj", string | null]> = [
              [
                PREFIXO_CPF_DUPLICADO,
                "cpf",
                valores.tipoCadastro === "PF_BRASILEIRA" ? valores.cpf : null,
              ],
              [
                PREFIXO_CNPJ_DUPLICADO,
                "cnpj",
                valores.tipoCadastro === "PJ_BRASILEIRA" ? valores.cnpj : null,
              ],
            ];
            for (const [prefixo, coluna, valor] of documentos) {
              const doc = soLetrasEDigitos(valor);
              if (!doc || (antes && !tipoMudou && !alterados.includes(coluna))) continue;
              const [dono] = await executor.query<{ nome: string }>(
                `SELECT TOP (1) nome FROM pessoas
                WHERE id <> @p1 AND ${coluna} IS NOT NULL
                  AND UPPER(REPLACE(REPLACE(REPLACE(REPLACE(${coluna}, N'.', N''), N'-', N''), N'/', N''), N' ', N'')) = @p0
                ORDER BY nome`,
                [doc, data.id],
              );
              if (dono) {
                const exibido = coluna === "cnpj" ? cnpjMask(doc) : (valor ?? "");
                throw new ErroHttp(409, `${prefixo} ${exibido}: ${dono.nome}.`);
              }
            }
            // Código SAP que já é de outro cadastro (1.4.13). Só na inclusão, de
            // propósito (decisão da 1.4.13, coberta por
            // `verificar-rateio-herdeiros-e2e.ts`): a base tem duplicados antigos,
            // e a edição não é bloqueada por eles.
            const codigoSap = valores.codigoSap.trim();
            if (codigoSap && !antes) {
              const [dono] = await executor.query<{ nome: string }>(
                `SELECT TOP (1) nome FROM pessoas WHERE codigo_sap = @p0 ORDER BY nome`,
                [codigoSap],
              );
              if (dono) {
                throw new ErroHttp(409, `${PREFIXO_SAP_DUPLICADO} ${codigoSap}: ${dono.nome}.`);
              }
            }
            // Upsert por id: atualiza colunas mutáveis (preserva criado_em); se
            // nenhuma linha foi afetada, insere.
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
              pessoaParams(data.id, valores, new Date()),
            );
            const [gravada] = await executor.query<PessoaRow>(
              `SELECT ${PESSOA_COLS} FROM pessoas WHERE id = @p0`,
              [data.id],
            );
            return { nomeAntes: antes?.nome ?? null, pessoa: mapRow(gravada) };
          },
        );

        // Só recalcula alteração real de nome (não inclusão nova, que ainda não tem
        // conexos). Escopo "pessoa" cobre só os conexos dela. Fora da transação: o
        // recálculo é longo e não pode segurar a trava do registro.
        if (resultado.nomeAntes !== null && resultado.nomeAntes !== resultado.pessoa.nome) {
          const { recalcularConexos } = await import("@/lib/conexos/recalculo");
          await recalcularConexos({ tipo: "pessoa", pessoaId: data.id });
        }
        return resultado.pessoa;
      }),
  );

/**
 * Exclusão. Antes de apagar, conta quem usa a pessoa (1.4.31): a recusa diz
 * "em uso por 3 conexos", em vez da frase genérica do erro 547. A chave
 * estrangeira continua sendo a garantia — a contagem é só para a frase.
 */
export const deletePessoaById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) =>
    comStatusHttp(async () => {
      const sessao = await exigirPermissao("cadastros.pessoas.excluir");
      const usos = await Promise.all(
        USOS_PESSOA.map(async (uso) => {
          const linha = await queryOne<{ n: number }>(uso.sql, [data.id]);
          return { rotulo: uso.rotulo, quantidade: Number(linha?.n ?? 0) };
        }),
      );
      const emUso = fraseEmUso(usos);
      if (emUso) throw new ErroHttp(409, emUso);
      await comHistorico(
        { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
        (executor) => executor.execute(`DELETE FROM pessoas WHERE id = @p0`, [data.id]),
      );
    }),
  );

/**
 * Ativa/inativa uma pessoa sem o objeto inteiro (a lista paginada não tem a
 * pessoa no cache). Desde a 1.4.31 aceita SÓ o `status`: até a 1.4.30 era um
 * update parcial de qualquer campo, sem nenhuma regra do formulário — uma
 * chamada direta gravava CPF inválido ou SAP com letras por aqui. As outras
 * alterações passam por `upsertPessoa`, que confere o que mudou.
 */
export const updatePessoaFields = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().max(150),
      // `loose`: um campo a mais chega ao handler e é recusado com a frase de
      // `exigirSoCampos` (400), em vez de sumir calado.
      patch: z.object({ status: z.enum(["ATIVO", "INATIVO"]).optional() }).loose(),
    }),
  )
  .handler(async ({ data }) =>
    comStatusHttp(async () => {
      const sessao = await exigirPermissao("cadastros.pessoas.alterar");
      exigirSoCampos(data.patch, ["status"], "Pessoas");
      if (!data.patch.status) throw new ErroHttp(400, "Pessoas: informe o status.");
      await comHistorico(
        { autor: sessao, cadastro: "pessoas", registroId: data.id, tabela: "pessoas" },
        (executor) =>
          executor.execute(`UPDATE pessoas SET status = @p1, atualizado_em = @p2 WHERE id = @p0`, [
            data.id,
            data.patch.status,
            new Date(),
          ]),
      );
    }),
  );
