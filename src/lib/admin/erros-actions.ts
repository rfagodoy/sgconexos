/**
 * Administração › Erros (1.2, issue #31): o que deu errado no servidor, para o
 * administrador ver sem entrar na máquina do cliente. Quem grava é
 * `registrarErro` (`src/lib/log.ts`) e a rotina do backup diário.
 *
 * 1.2.2: há ALERTAS além de erros (migração 033), e a tela mostra as
 * ocorrências iguais AGRUPADAS: mesmo nível, mesma origem e mesma mensagem no
 * período viram uma linha com "N vezes". Sem isso, um alerta que se repete
 * toda noite (backup sem conferência) enchia a tela com 90 linhas iguais e
 * escondia o que fosse novo.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";

export type NivelErro = "erro" | "alerta";

/** Um grupo de ocorrências iguais; os detalhes são os da mais recente. */
export interface GrupoErros {
  /** id da ocorrência mais recente (a que tem pilha e contexto mostrados). */
  id: string;
  nivel: NivelErro;
  origem: string;
  mensagem: string;
  vezes: number;
  primeira: string;
  ultima: string;
  /** Quem estava usando na mais recente; `usuarios` diz se houve outros. */
  usuario: string | null;
  usuarios: number;
  /** Máquina que registrou a mais recente (1.4.36); `null` nas linhas antigas. */
  servidor: string | null;
  /** Quantas máquinas distintas registraram o grupo. */
  servidores: number;
  detalhe: string | null;
  contexto: string | null;
}

export interface ContagemNivel {
  ocorrencias: number;
  grupos: number;
}

export interface OcorrenciaErro {
  id: string;
  quando: string;
  usuario: string | null;
  servidor: string | null;
  contexto: string | null;
}

const LIMITE_GRUPOS = 200;
const LIMITE_OCORRENCIAS = 100;

const periodo = z.number().int().min(1).max(90).default(30);
const nivel = z.enum(["erro", "alerta"]);

/** O `where` do período e da busca; o nível entra à parte. */
function filtroBase(dias: number, busca?: string) {
  const params: unknown[] = [dias];
  let onde = `quando >= dateadd(day, -@p0, sysdatetimeoffset())`;
  if (busca?.trim()) {
    params.push(`%${busca.trim()}%`);
    onde += ` and (mensagem like @p1 or origem like @p1 or usuario like @p1)`;
  }
  return { onde, params };
}

export const listarErrosSistema = createServerFn({ method: "POST" })
  .validator(
    z.object({
      dias: periodo,
      busca: z.string().max(200).optional(),
      nivel: nivel.optional(),
    }),
  )
  .handler(
    async ({
      data,
    }): Promise<{ grupos: GrupoErros[]; contagem: Record<NivelErro, ContagemNivel> }> => {
      await exigirPermissao("administracao.acessar");
      const { onde, params } = filtroBase(data.dias, data.busca);
      let ondeNivel = onde;
      if (data.nivel) {
        params.push(data.nivel);
        ondeNivel += ` and nivel = @p${params.length - 1}`;
      }
      const [linhas, contagens] = await Promise.all([
        query<{
          id: number;
          nivel: NivelErro;
          origem: string;
          mensagem: string;
          vezes: number;
          primeira: Date;
          ultima: Date;
          usuario: string | null;
          usuarios: number;
          servidor: string | null;
          servidores: number;
          detalhe: string | null;
          contexto: string | null;
        }>(
          `with f as (select * from erros_sistema where ${ondeNivel}),
                g as (select nivel, origem, mensagem, count(*) as vezes,
                             min(quando) as primeira, max(quando) as ultima,
                             count(distinct usuario) as usuarios,
                             count(distinct servidor) as servidores
                        from f group by nivel, origem, mensagem),
                r as (select id, nivel, origem, mensagem, usuario, servidor, detalhe, contexto,
                             row_number() over (partition by nivel, origem, mensagem
                                                order by quando desc, id desc) as rn
                        from f)
           select top (${LIMITE_GRUPOS}) r.id, g.nivel, g.origem, g.mensagem, g.vezes,
                  g.primeira, g.ultima, r.usuario, g.usuarios, r.servidor, g.servidores,
                  r.detalhe, r.contexto
             from g
             join r on r.nivel = g.nivel and r.origem = g.origem
                   and r.mensagem = g.mensagem and r.rn = 1
            order by g.ultima desc, r.id desc`,
          params,
        ),
        // As contagens ignoram o filtro de nível: são os números dos botões.
        query<{ nivel: NivelErro; ocorrencias: number; grupos: number }>(
          `select nivel, sum(n) as ocorrencias, count(*) as grupos
             from (select nivel, count(*) as n from erros_sistema
                    where ${onde} group by nivel, origem, mensagem) x
            group by nivel`,
          params.slice(0, data.busca?.trim() ? 2 : 1),
        ),
      ]);
      const contagem: Record<NivelErro, ContagemNivel> = {
        erro: { ocorrencias: 0, grupos: 0 },
        alerta: { ocorrencias: 0, grupos: 0 },
      };
      for (const linha of contagens)
        contagem[linha.nivel] = {
          ocorrencias: Number(linha.ocorrencias),
          grupos: Number(linha.grupos),
        };
      return {
        contagem,
        grupos: linhas.map((linha) => ({
          ...linha,
          id: String(linha.id),
          vezes: Number(linha.vezes),
          usuarios: Number(linha.usuarios),
          servidores: Number(linha.servidores),
          primeira: new Date(linha.primeira).toISOString(),
          ultima: new Date(linha.ultima).toISOString(),
        })),
      };
    },
  );

/** As ocorrências de um grupo, da mais recente para a mais antiga. */
export const listarOcorrenciasErro = createServerFn({ method: "POST" })
  .validator(
    z.object({
      dias: periodo,
      nivel,
      origem: z.string().max(200),
      mensagem: z.string().max(2000),
    }),
  )
  .handler(async ({ data }): Promise<OcorrenciaErro[]> => {
    await exigirPermissao("administracao.acessar");
    const linhas = await query<{
      id: number;
      quando: Date;
      usuario: string | null;
      servidor: string | null;
      contexto: string | null;
    }>(
      `select top (${LIMITE_OCORRENCIAS}) id, quando, usuario, servidor, contexto
         from erros_sistema
        where quando >= dateadd(day, -@p0, sysdatetimeoffset())
          and nivel = @p1 and origem = @p2 and mensagem = @p3
        order by quando desc, id desc`,
      [data.dias, data.nivel, data.origem, data.mensagem],
    );
    return linhas.map((linha) => ({
      ...linha,
      id: String(linha.id),
      quando: new Date(linha.quando).toISOString(),
    }));
  });
