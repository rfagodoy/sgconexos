/**
 * Administração › Histórico (1.4.30): quem incluiu, alterou ou excluiu cada
 * cadastro, quando, e os valores antes e depois. Quem grava é
 * `src/lib/historico/registrar.ts`; ver migrations/053.
 *
 * Exige `administracao.historico`. CPF/CNPJ seguem a regra da grade (1.4.28):
 * quem não pode ver pessoas recebe o valor oculto — e a busca, para essa
 * pessoa, não olha dentro dos valores, senão bastaria buscar um CPF para
 * descobrir de quem é.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";
import {
  CADASTROS_HISTORICO,
  CAMPOS_DOCUMENTO,
  CAMPOS_REFERENCIA,
} from "@/lib/historico/cadastros";
import type { AcaoHistorico, CampoAlterado } from "@/lib/historico/diferencas";

export interface LinhaHistorico {
  id: string;
  quando: string;
  usuarioLogin: string | null;
  usuarioNome: string | null;
  cadastro: string;
  registroId: string;
  descricao: string | null;
  acao: AcaoHistorico;
  origem: string | null;
  campos: CampoAlterado[];
}

export interface PaginaHistorico {
  linhas: LinhaHistorico[];
  /** Há linhas mais antigas: pedir de novo com `antesDe` = id da última. */
  temMais: boolean;
}

const POR_PAGINA = 200;
const VALOR_OCULTO = "(oculto)";

const chavesCadastro = Object.keys(CADASTROS_HISTORICO) as [string, ...string[]];

const filtroSchema = z.object({
  /** 0 = todo o histórico. */
  dias: z.number().int().min(0).max(36_500).default(30),
  cadastro: z.enum(chavesCadastro).optional(),
  acao: z.enum(["inclusao", "alteracao", "exclusao"]).optional(),
  busca: z.string().max(200).optional(),
  /** id da última linha já mostrada (paginação para trás). */
  // Até 15 dígitos (1.4.31): cabe num número exato do JavaScript; um texto de
  // mil dígitos virava `Infinity` e dava "erro inesperado" em vez de 400.
  antesDe: z
    .string()
    .regex(/^\d{1,15}$/)
    .optional(),
});

type Linha = {
  id: string | number;
  quando: Date;
  usuario_login: string | null;
  usuario_nome: string | null;
  cadastro: string;
  registro_id: string;
  registro_descricao: string | null;
  acao: AcaoHistorico;
  origem: string | null;
  campos: string;
};

function ocultarDocumentos(campos: CampoAlterado[]): CampoAlterado[] {
  return campos.map((campo) =>
    CAMPOS_DOCUMENTO.test(campo.campo)
      ? {
          ...campo,
          antes: campo.antes === null ? null : VALOR_OCULTO,
          depois: campo.depois === null ? null : VALOR_OCULTO,
        }
      : campo,
  );
}

function lerCampos(texto: string): CampoAlterado[] {
  try {
    const valor: unknown = JSON.parse(texto);
    return Array.isArray(valor) ? (valor as CampoAlterado[]) : [];
  } catch {
    return [];
  }
}

/**
 * Troca o id de outro cadastro pelo nome dele (tipo de obra, moeda, perfil…),
 * com uma consulta por tabela para a página inteira. Id que não existe mais
 * (cadastro excluído) fica como está.
 */
async function nomearReferencias(linhas: LinhaHistorico[]): Promise<void> {
  const idsPorCampo = new Map<string, Set<string>>();
  for (const linha of linhas)
    for (const campo of linha.campos) {
      if (!CAMPOS_REFERENCIA[campo.campo]) continue;
      const ids = idsPorCampo.get(campo.campo) ?? new Set<string>();
      for (const valor of [campo.antes, campo.depois])
        if (typeof valor === "string") ids.add(valor);
      idsPorCampo.set(campo.campo, ids);
    }
  for (const [nomeCampo, ids] of idsPorCampo) {
    if (ids.size === 0) continue;
    const { tabela, coluna } = CAMPOS_REFERENCIA[nomeCampo];
    const nomes = new Map(
      (
        await query<{ id: string; nome: string }>(
          `select id, ${coluna} as nome from ${tabela}
            where id in (select [value] from openjson(@p0))`,
          [JSON.stringify([...ids])],
        )
      ).map((linha) => [linha.id, linha.nome]),
    );
    for (const linha of linhas)
      for (const campo of linha.campos)
        if (campo.campo === nomeCampo) {
          if (typeof campo.antes === "string") campo.antes = nomes.get(campo.antes) ?? campo.antes;
          if (typeof campo.depois === "string")
            campo.depois = nomes.get(campo.depois) ?? campo.depois;
        }
  }
}

export const listarHistorico = createServerFn({ method: "POST" })
  .validator(filtroSchema)
  .handler(async ({ data }): Promise<PaginaHistorico> => {
    const sessao = await exigirPermissao("administracao.historico");
    const veDocumentos = sessao.permissoes.has("cadastros.pessoas.visualizar");

    const condicoes: string[] = [];
    const params: unknown[] = [];
    const parametro = (valor: unknown) => {
      params.push(valor);
      return `@p${params.length - 1}`;
    };

    if (data.dias > 0)
      condicoes.push(`quando >= dateadd(day, -${parametro(data.dias)}, sysdatetimeoffset())`);
    if (data.cadastro) condicoes.push(`cadastro = ${parametro(data.cadastro)}`);
    if (data.acao) condicoes.push(`acao = ${parametro(data.acao)}`);
    if (data.antesDe) condicoes.push(`id < ${parametro(Number(data.antesDe))}`);
    const busca = data.busca?.trim();
    if (busca) {
      const termo = parametro(`%${busca.replace(/[[%_]/g, "[$&]")}%`);
      const onde = [
        `registro_descricao like ${termo}`,
        `registro_id like ${termo}`,
        `usuario_login like ${termo}`,
        `usuario_nome like ${termo}`,
      ];
      if (veDocumentos) onde.push(`campos like ${termo}`);
      condicoes.push(`(${onde.join(" or ")})`);
    }

    const linhas = await query<Linha>(
      `select top (${POR_PAGINA + 1})
              id, quando, usuario_login, usuario_nome, cadastro, registro_id,
              registro_descricao, acao, origem, campos
         from historico_alteracoes
        ${condicoes.length ? `where ${condicoes.join(" and ")}` : ""}
        order by id desc`,
      params,
    );

    const temMais = linhas.length > POR_PAGINA;
    const pagina: LinhaHistorico[] = linhas.slice(0, POR_PAGINA).map((linha) => {
      const campos = lerCampos(linha.campos);
      return {
        id: String(linha.id),
        quando: new Date(linha.quando).toISOString(),
        usuarioLogin: linha.usuario_login,
        usuarioNome: linha.usuario_nome,
        cadastro: linha.cadastro,
        registroId: linha.registro_id,
        descricao: linha.registro_descricao,
        acao: linha.acao,
        origem: linha.origem,
        campos: veDocumentos ? campos : ocultarDocumentos(campos),
      };
    });
    await nomearReferencias(pagina);
    return { temMais, linhas: pagina };
  });
