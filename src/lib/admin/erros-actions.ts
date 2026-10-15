/**
 * Administração › Erros (1.2, issue #31): o que deu errado no servidor, para o
 * administrador ver sem entrar na máquina do cliente. Quem grava é
 * `registrarErro` (`src/lib/log.ts`).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";

export interface ErroSistema {
  id: string;
  quando: string;
  origem: string;
  mensagem: string;
  detalhe: string | null;
  usuario: string | null;
  contexto: string | null;
}

export const listarErrosSistema = createServerFn({ method: "POST" })
  .validator(
    z.object({
      dias: z.number().int().min(1).max(90).default(30),
      busca: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }): Promise<{ erros: ErroSistema[]; total: number }> => {
    await exigirPermissao("administracao.acessar");
    const params: unknown[] = [data.dias];
    let filtro = "";
    if (data.busca?.trim()) {
      params.push(`%${data.busca.trim()}%`);
      filtro = ` and (mensagem like @p1 or origem like @p1 or usuario like @p1)`;
    }
    const onde = `where quando >= dateadd(day, -@p0, sysdatetimeoffset())${filtro}`;
    const [linhas, [tot]] = await Promise.all([
      query<{
        id: number;
        quando: Date;
        origem: string;
        mensagem: string;
        detalhe: string | null;
        usuario: string | null;
        contexto: string | null;
      }>(
        `select top (200) id, quando, origem, mensagem, detalhe, usuario, contexto
           from erros_sistema ${onde} order by quando desc, id desc`,
        params,
      ),
      query<{ n: number }>(`select count(*) as n from erros_sistema ${onde}`, params),
    ]);
    return {
      total: Number(tot?.n ?? 0),
      erros: linhas.map((l) => ({
        ...l,
        id: String(l.id),
        quando: new Date(l.quando).toISOString(),
      })),
    };
  });
