/**
 * Colunas de usuário — o SCHEMA, que é compartilhado.
 *
 * Nome técnico, tipo, rótulo, opções e tamanho máximo definem o que o dado em
 * `conexos.custom_fields` SIGNIFICA. Isso não podia continuar sendo preferência
 * de uma pessoa: o dado é global, e quem criasse a coluna seria dono do
 * dicionário que a interpreta. Ver `migrations/011-colunas-usuario.sql`.
 *
 * O que continua sendo de cada um — visibilidade, ordem, largura, rótulo
 * sobrescrito — segue em `user_preferences`, igual às colunas nativas.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, execute } from "@/db/client";
import { exigirAutenticado, exigirPermissao, ErroHttp } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";

/**
 * O nome técnico vira caminho JSON LITERAL em
 * `json_modify(custom_fields, '$.<nome>', @p)` na importação, e é a chave dentro
 * do `custom_fields`. Fora deste alfabeto, o caminho quebra — ou pior, muda de
 * sentido. Validado aqui, no servidor, e não só na tela.
 */
const NOME_TECNICO = /^[a-z0-9_]+$/;

const TIPOS = [
  "numero",
  "data",
  "hora",
  "datahora",
  "texto",
  "valor",
  "checkbox",
  "lista",
] as const;
const ENTIDADES = [
  "MANUTENCAO_CONEXOS",
  "CONTRATO",
  "PRODUTO",
  "PESSOA",
  "ELENCO",
  "LICENCIAMENTO",
  "REEXIBICAO",
] as const;

export interface ColunaUsuario {
  id: string;
  technicalName: string;
  label: string;
  type: (typeof TIPOS)[number];
  maxLength?: number;
  entidade: (typeof ENTIDADES)[number];
  opcoes?: string[];
  criadoEm: string;
  criadoPor?: string;
  atualizadoEm?: string;
  atualizadoPor?: string;
}

type Linha = {
  id: string;
  nome_tecnico: string;
  rotulo: string;
  tipo: string;
  tamanho_max: number | null;
  entidade: string;
  opcoes: string | null;
  criado_em: Date;
  criado_por: string | null;
  atualizado_em: Date | null;
  atualizado_por: string | null;
};

function mapear(linha: Linha): ColunaUsuario {
  return {
    id: linha.id,
    technicalName: linha.nome_tecnico,
    label: linha.rotulo,
    type: linha.tipo as ColunaUsuario["type"],
    maxLength: linha.tamanho_max ?? undefined,
    entidade: linha.entidade as ColunaUsuario["entidade"],
    opcoes: linha.opcoes ? (JSON.parse(linha.opcoes) as string[]) : undefined,
    criadoEm: linha.criado_em.toISOString(),
    criadoPor: linha.criado_por ?? undefined,
    atualizadoEm: linha.atualizado_em?.toISOString(),
    atualizadoPor: linha.atualizado_por ?? undefined,
  };
}

/**
 * Avisa todos os navegadores abertos que as colunas mudaram, para a grade de
 * cada um reler sem F5. Falhar aqui não desfaz a gravação, que já aconteceu.
 */
async function avisarColunasAlteradas() {
  try {
    const { publicarParaTodos, EVENTO_COLUNAS } = await import("@/lib/eventos/hub");
    publicarParaTodos(EVENTO_COLUNAS);
  } catch (erro) {
    avisar("eventos.aviso_nao_publicado", erro, { aviso: "colunas" });
  }
}

/**
 * Refaz o texto da busca global dos conexos que têm valor nesta coluna (1.3.0).
 * As colunas de texto e de lista entram na busca só enquanto têm definição:
 * criar (ou recriar, o que traz o dado antigo de volta) e remover mudam o que a
 * busca acha.
 */
async function refazerBusca(nomeTecnico: string, tipo: string) {
  const { TIPOS_USUARIO_NA_BUSCA } = await import("./columns-sql");
  if (!(TIPOS_USUARIO_NA_BUSCA as readonly string[]).includes(tipo)) return;
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "colunaUsuario", nomeTecnico });
}

const COLS = `id, nome_tecnico, rotulo, tipo, tamanho_max, entidade, opcoes,
              criado_em, criado_por, atualizado_em, atualizado_por`;

/** Todas as colunas de usuário. Basta estar autenticado: é schema, não dado. */
export const listarColunasUsuario = createServerFn({ method: "GET" }).handler(async () => {
  await exigirAutenticado();
  const linhas = await query<Linha>(
    `select ${COLS} from conexos_colunas_usuario order by criado_em, nome_tecnico`,
  );
  return linhas.map(mapear);
});

const criarSchema = z.object({
  technicalName: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(TIPOS),
  maxLength: z.number().int().positive().optional().nullable(),
  entidade: z.enum(ENTIDADES),
  opcoes: z.array(z.string()).optional().nullable(),
});

export const criarColunaUsuario = createServerFn({ method: "POST" })
  .validator(criarSchema)
  .handler(async ({ data }): Promise<ColunaUsuario> => {
    const sessao = await exigirPermissao("conexos.gerenciar_colunas");
    const nome = data.technicalName.trim().toLowerCase();
    if (!NOME_TECNICO.test(nome)) {
      throw new ErroHttp(
        400,
        `Nome técnico "${data.technicalName}" inválido. Use apenas letras minúsculas, números e _.`,
      );
    }

    const existe = await queryOne<{ id: string }>(
      `select top (1) id from conexos_colunas_usuario where nome_tecnico = @p0`,
      [nome],
    );
    if (existe) throw new ErroHttp(409, `Já existe uma coluna com o nome técnico "${nome}".`);

    const { nanoid } = await import("nanoid");
    const id = nanoid();
    await execute(
      `insert into conexos_colunas_usuario
         (id, nome_tecnico, rotulo, tipo, tamanho_max, entidade, opcoes, criado_em, criado_por)
       values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8)`,
      [
        id,
        nome,
        data.label.trim(),
        data.type,
        data.maxLength ?? null,
        data.entidade,
        data.opcoes?.length ? JSON.stringify(data.opcoes) : null,
        new Date(),
        sessao.nome || sessao.login,
      ],
    );
    const linha = await queryOne<Linha>(
      `select ${COLS} from conexos_colunas_usuario where id = @p0`,
      [id],
    );
    await refazerBusca(nome, data.type);
    await avisarColunasAlteradas();
    return mapear(linha!);
  });

/**
 * Altera rótulo, tamanho, entidade e opções.
 *
 * ⚠️ TIPO e NOME TÉCNICO são imutáveis, como já eram na tela. O nome é a chave
 * do dado já gravado em `custom_fields`; o tipo é como a importação decide
 * converter a célula. Mudar qualquer um dos dois em cima de dado existente o
 * tornaria ilegível ou torto, sem aviso. Tamanho máximo só AUMENTA.
 */
const atualizarSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  maxLength: z.number().int().positive().optional().nullable(),
  entidade: z.enum(ENTIDADES).optional(),
  opcoes: z.array(z.string()).optional().nullable(),
});

export const atualizarColunaUsuario = createServerFn({ method: "POST" })
  .validator(atualizarSchema)
  .handler(async ({ data }): Promise<ColunaUsuario> => {
    const sessao = await exigirPermissao("conexos.gerenciar_colunas");
    const atual = await queryOne<Linha>(
      `select ${COLS} from conexos_colunas_usuario where id = @p0`,
      [data.id],
    );
    if (!atual) throw new ErroHttp(404, "Coluna não encontrada.");

    const tamanho =
      data.maxLength != null
        ? Math.max(data.maxLength, atual.tamanho_max ?? 0)
        : (atual.tamanho_max ?? null);

    await execute(
      `update conexos_colunas_usuario
          set rotulo = @p1, tamanho_max = @p2, entidade = @p3, opcoes = @p4,
              atualizado_em = @p5, atualizado_por = @p6
        where id = @p0`,
      [
        data.id,
        data.label?.trim() ?? atual.rotulo,
        tamanho,
        data.entidade ?? atual.entidade,
        data.opcoes === undefined
          ? atual.opcoes
          : data.opcoes?.length
            ? JSON.stringify(data.opcoes)
            : null,
        new Date(),
        sessao.nome || sessao.login,
      ],
    );
    const linha = await queryOne<Linha>(
      `select ${COLS} from conexos_colunas_usuario where id = @p0`,
      [data.id],
    );
    await avisarColunasAlteradas();
    return mapear(linha!);
  });

/**
 * Remove a definição.
 *
 * ⚠️ O DADO em `conexos.custom_fields` NÃO é apagado, de propósito. Apagar a
 * coluna é operação de tela, um clique; apagar em silêncio o conteúdo de um
 * campo em centenas de milhares de conexos não é reversível. Recriar a coluna
 * com o mesmo nome técnico faz o dado reaparecer — o que só é possível porque a
 * chave é o nome técnico, e ele é único.
 *
 * A resposta informa quantos conexos ficam com o valor órfão, para a tela poder
 * avisar antes de confirmar.
 */
export const removerColunaUsuario = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.gerenciar_colunas");
    const atual = await queryOne<{ nome_tecnico: string; tipo: string }>(
      `select nome_tecnico, tipo from conexos_colunas_usuario where id = @p0`,
      [data.id],
    );
    if (!atual) return { ok: true, conexosComValor: 0 };

    // `json_value` com caminho literal — o nome já passou por NOME_TECNICO na
    // criação, e a coluna é a única fonte desse nome.
    const [contagem] = await query<{ n: number }>(
      `select count(*) as n from conexos
        where custom_fields is not null
          and json_value(custom_fields, '$.${atual.nome_tecnico}') is not null`,
    );
    await execute(`delete from conexos_colunas_usuario where id = @p0`, [data.id]);
    await refazerBusca(atual.nome_tecnico, atual.tipo);
    await avisarColunasAlteradas();
    return { ok: true, conexosComValor: contagem?.n ?? 0 };
  });
