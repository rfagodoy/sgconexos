/**
 * Visões NATIVAS do sistema — as que valem para todo mundo.
 *
 * Visão salva sempre foi pessoal (`user_preferences`, chave
 * `conexos:views:v1`): quem montava um bom recorte da grade não tinha como
 * oferecê-lo ao resto da equipe, e cada pessoa nova encarava as 131 colunas e
 * montava a sua do zero. Ver `migrations/013-visoes-sistema.sql`.
 *
 * O `config` guardado é o MESMO JSON da visão pessoal (`{ filters, visibleCols }`)
 * de propósito: promover é copiar, e aplicar passa pelo mesmo caminho de código
 * que já aplica uma visão pessoal. Sem um segundo formato para manter em dia.
 *
 * ⚠️ Leitura é para QUALQUER sessão — a grade de Conexos precisa das visões para
 * desenhar o menu. Escrita exige `administracao.acessar`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute, withTransaction } from "@/db/client";
import type { JsonValue } from "@/db/schema";
import { exigirPermissao, exigirSessao } from "@/lib/auth/sessao";

/** Grade cujas visões nativas existem hoje. */
export const GRID_CONEXOS = "conexos";

export type VisaoSistema = {
  id: string;
  gridId: string;
  nome: string;
  /** Mesmo formato do filtro da grade, tipado como JSON: atravessa a
   *  fronteira do server function, onde `unknown` não passa. */
  filters: Record<string, JsonValue>;
  visibleCols: Record<string, boolean>;
  /** Aplicada a quem ainda não configurou colunas. No máximo uma por grade. */
  padrao: boolean;
  ordem: number;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
};

type LinhaVisao = {
  id: string;
  gridId: string;
  nome: string;
  config: string;
  padrao: boolean;
  ordem: number;
  atualizadoEm: Date | null;
  atualizadoPor: string | null;
};

const COLUNAS = `id,
                 grid_id        AS gridId,
                 nome,
                 config,
                 padrao,
                 ordem,
                 atualizado_em  AS atualizadoEm,
                 atualizado_por AS atualizadoPor`;

function paraVisao(r: LinhaVisao): VisaoSistema {
  // `config` é JSON gravado por nós, mas a linha pode ter sido editada à mão no
  // banco. Um JSON quebrado aqui derrubaria a grade INTEIRA na hora de montar o
  // menu — então a visão degrada para "vazia" em vez de estourar.
  let cfg: { filters?: Record<string, JsonValue>; visibleCols?: Record<string, boolean> } = {};
  try {
    cfg = JSON.parse(r.config) as typeof cfg;
  } catch {
    cfg = {};
  }
  return {
    id: r.id,
    gridId: r.gridId,
    nome: r.nome,
    filters: cfg.filters ?? {},
    visibleCols: cfg.visibleCols ?? {},
    padrao: r.padrao,
    ordem: r.ordem,
    atualizadoEm: r.atualizadoEm ? new Date(r.atualizadoEm).toISOString() : null,
    atualizadoPor: r.atualizadoPor,
  };
}

/**
 * Visões nativas de uma grade, na ordem em que devem aparecer no menu.
 *
 * Basta estar logado: é dado de apresentação que toda tela de grade consome.
 */
export const listVisoesSistema = createServerFn({ method: "GET" })
  .validator(z.object({ gridId: z.string().min(1) }))
  .handler(async ({ data }): Promise<VisaoSistema[]> => {
    await exigirSessao();
    const rows = await query<LinhaVisao>(
      `SELECT ${COLUNAS}
         FROM visoes_sistema
        WHERE grid_id = @p0
        ORDER BY ordem, nome`,
      [data.gridId],
    );
    return rows.map(paraVisao);
  });

const salvarSchema = z.object({
  /** Ausente = criar. Presente = sobrescrever o conteúdo daquela visão. */
  id: z.string().optional(),
  gridId: z.string().min(1),
  nome: z.string().min(1).max(200),
  filters: z.record(z.custom<JsonValue>()),
  visibleCols: z.record(z.boolean()),
});

/**
 * Cria ou sobrescreve uma visão nativa.
 *
 * O caso de uso é promover: o administrador monta o recorte na própria grade,
 * salva como visão dele, e promove aqui. Editar 131 colunas dentro da tela de
 * Administração seria uma segunda interface para o mesmo trabalho — e a que
 * ninguém usaria.
 */
export const salvarVisaoSistema = createServerFn({ method: "POST" })
  .validator(salvarSchema)
  .handler(async ({ data }): Promise<VisaoSistema> => {
    const s = await exigirPermissao("administracao.acessar");
    const nome = data.nome.trim();
    const config = JSON.stringify({ filters: data.filters, visibleCols: data.visibleCols });
    const agora = new Date();

    // O nome é único por grade (é a identidade visível no menu). Conferido aqui
    // para o usuário receber a explicação em vez do erro cru do índice.
    const conflito = await query<{ id: string }>(
      `SELECT TOP (1) id FROM visoes_sistema WHERE grid_id = @p0 AND nome = @p1`,
      [data.gridId, nome],
    );
    const idExistente = data.id ?? conflito[0]?.id;
    if (!data.id && conflito.length > 0) {
      throw new Error(`Já existe uma visão do sistema chamada "${nome}".`);
    }
    if (data.id && conflito.length > 0 && conflito[0].id !== data.id) {
      throw new Error(`Já existe outra visão do sistema chamada "${nome}".`);
    }

    if (idExistente) {
      await execute(
        `UPDATE visoes_sistema
            SET nome = @p1, config = @p2, atualizado_em = @p3, atualizado_por = @p4
          WHERE id = @p0`,
        [idExistente, nome, config, agora, s.login],
      );
    } else {
      const { nanoid } = await import("nanoid");
      await execute(
        `INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
         VALUES (@p0, @p1, @p2, @p3, 0, @p4, @p5)`,
        [
          `vs-${nanoid(12)}`,
          data.gridId,
          nome,
          config,
          // Entra no fim do menu; a ordem é ajustável depois.
          (
            await query<{ proxima: number }>(
              `SELECT ISNULL(MAX(ordem), -1) + 1 AS proxima FROM visoes_sistema WHERE grid_id = @p0`,
              [data.gridId],
            )
          )[0].proxima,
          s.login,
        ],
      );
    }

    const rows = await query<LinhaVisao>(
      `SELECT ${COLUNAS} FROM visoes_sistema WHERE grid_id = @p0 AND nome = @p1`,
      [data.gridId, nome],
    );
    return paraVisao(rows[0]);
  });

/**
 * Marca (ou desmarca) qual visão é aplicada a quem ainda não configurou colunas.
 *
 * As duas escritas vão na MESMA transação: zerar as demais e marcar esta são
 * metades da mesma troca, e uma falha entre elas deixaria a grade sem visão
 * padrão nenhuma — silenciosamente, porque ninguém consulta isso até alguém
 * novo entrar no sistema.
 */
export const definirVisaoPadrao = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), padrao: z.boolean() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    await withTransaction(async (tx) => {
      const alvo = await tx.query<{ gridId: string }>(
        `SELECT grid_id AS gridId FROM visoes_sistema WHERE id = @p0`,
        [data.id],
      );
      if (alvo.length === 0) throw new Error("Visão não encontrada.");
      if (data.padrao) {
        await tx.execute(`UPDATE visoes_sistema SET padrao = 0 WHERE grid_id = @p0`, [
          alvo[0].gridId,
        ]);
      }
      await tx.execute(`UPDATE visoes_sistema SET padrao = @p1 WHERE id = @p0`, [
        data.id,
        data.padrao,
      ]);
    });
    return { ok: true };
  });

/**
 * Remove uma visão nativa.
 *
 * Não mexe em visão pessoal de ninguém: quem tinha promovido a sua continua com
 * a dela. Quem estava usando esta volta ao padrão de colunas do sistema.
 */
export const removerVisaoSistema = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    await execute(`DELETE FROM visoes_sistema WHERE id = @p0`, [data.id]);
    return { ok: true };
  });
