/**
 * Rótulo das colunas NATIVAS — compartilhado por todos os usuários.
 *
 * Renomear "Produto" para "Obra" é dar nome à coluna para a equipe, não uma
 * preferência pessoal: o rótulo vai para o cabeçalho da grade e da planilha
 * exportada. Ficava em `user_preferences` e só quem renomeou via o nome novo.
 * Ver `migrations/015-colunas-rotulo.sql`.
 *
 * Só o rótulo. O id técnico da coluna nunca muda — fórmulas, filtros e
 * exportação continuam usando ele.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "@/db/client";
import { exigirAutenticado, exigirPermissao } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";

/** Mesmo alfabeto dos ids de coluna nativa da grade (`contratoSaIndice`, …). */
const COLUNA_ID = /^[A-Za-z0-9_]+$/;

/**
 * Avisa todos os navegadores abertos que as colunas mudaram, para a grade de
 * cada um reler sem F5. Falhar aqui não desfaz a gravação, que já aconteceu: o
 * pior caso é o outro usuário ver o nome novo só ao recarregar.
 */
async function avisarColunasAlteradas() {
  try {
    const { publicarParaTodos, EVENTO_COLUNAS } = await import("@/lib/eventos/hub");
    publicarParaTodos(EVENTO_COLUNAS);
  } catch (erro) {
    avisar("eventos.aviso_nao_publicado", erro, { aviso: "colunas" });
  }
}

/** `{ colunaId: rotulo }`. Basta estar autenticado: é nome de coluna, não dado. */
export const listarRotulosColunas = createServerFn({ method: "GET" }).handler(async () => {
  await exigirAutenticado();
  const linhas = await query<{ coluna_id: string; rotulo: string }>(
    `select coluna_id, rotulo from conexos_colunas_rotulo`,
  );
  return Object.fromEntries(linhas.map((linha) => [linha.coluna_id, linha.rotulo])) as Record<
    string,
    string
  >;
});

/**
 * Define o rótulo de uma coluna nativa. Rótulo vazio (ou igual ao original)
 * volta ao nome padrão — apaga a linha em vez de gravar uma cópia do padrão, que
 * congelaria o nome antigo se o padrão mudar numa versão futura.
 */
export const definirRotuloColuna = createServerFn({ method: "POST" })
  .validator(
    z.object({
      colunaId: z.string().min(1).max(150).regex(COLUNA_ID),
      rotulo: z.string().max(450).nullable(),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.gerenciar_colunas");
    const rotulo = data.rotulo?.trim() ?? "";
    if (!rotulo) {
      await execute(`delete from conexos_colunas_rotulo where coluna_id = @p0`, [data.colunaId]);
      await avisarColunasAlteradas();
      return { ok: true };
    }
    await execute(
      `merge conexos_colunas_rotulo with (holdlock) as t
       using (select @p0 as coluna_id) as s on t.coluna_id = s.coluna_id
       when matched then update set rotulo = @p1, atualizado_em = @p2, atualizado_por = @p3
       when not matched then insert (coluna_id, rotulo, atualizado_em, atualizado_por)
                             values (@p0, @p1, @p2, @p3);`,
      [data.colunaId, rotulo, new Date(), sessao.nome || sessao.login],
    );
    await avisarColunasAlteradas();
    return { ok: true };
  });
