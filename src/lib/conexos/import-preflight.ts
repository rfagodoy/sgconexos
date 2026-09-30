/**
 * Conferência ANTES de aplicar a carga.
 *
 * A importação commita fase a fase, de propósito — transação única seguraria
 * lock por dezenas de minutos. O preço disso é que um erro descoberto tarde
 * custa tudo o que já entrou: numa carga de 100 mil linhas, produtos (a fase
 * mais cara) rodava inteira antes de a fase de conexos descobrir que nenhuma
 * linha podia virar conexo. Ver F6.2 da auditoria.
 *
 * Este módulo roda logo depois do STAGING — a fase barata, que só lê a planilha
 * para o banco — e responde uma pergunta: *esta carga vai produzir conexos?* Se
 * a resposta for não, para antes de criar cadastro nenhum.
 *
 * Tudo aqui é agregação sobre `conexos_import_linhas`, indexada por `import_id`.
 * Custa segundos sobre 100 mil linhas, contra os minutos que evita.
 */
import { query } from "@/db/client";
import { origemBaseDeRotulo } from "./import-xlsx";
import {
  analisarInconsistencias,
  type Analise,
  type Inconsistencia,
} from "./import-inconsistencias";

export interface Preflight {
  linhas: number;
  /** Linhas que podem virar conexo: têm produto E origem reconhecível. */
  aptas: number;
  /** Rótulos de origem que a importação não reconhece, com quantas linhas cada. */
  origensInvalidas: Array<{ rotulo: string; linhas: number }>;
  semProduto: number;
  idsRepetidos: number;
  idsNaoNumericos: number;
  /** Impede a aplicação. Vazio = pode seguir. */
  bloqueios: string[];
  /** Os itens abaixo, em frase corrida — para o terminal. */
  avisos: string[];
  /** Não impede, mas o usuário precisa ver antes de confirmar. */
  inconsistencias: Inconsistencia[];
  /** Cadastros que a carga vai criar, já com os desdobramentos. */
  novos: Analise["novos"] | null;
}

/**
 * `inconsistencias: false` pula a análise completa — é o caso da aplicação,
 * que só precisa saber se há BLOQUEIO; a análise já foi mostrada na conferência.
 */
export async function verificarAntesDeAplicar(
  importId: string,
  opcoes: { inconsistencias?: boolean } = {},
): Promise<Preflight> {
  const [tot] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas where import_id = @p0`,
    [importId],
  );
  const linhas = Number(tot?.n ?? 0);

  const [casas] = await query<{ n: number | null; exemplo: string | null }>(
    `select casas_arredondadas as n, casas_arredondadas_exemplo as exemplo
       from conexos_import where id = @p0`,
    [importId],
  );
  const casasArredondadas = Number(casas?.n ?? 0);

  // Os rótulos DISTINTOS são poucos (um punhado), então dá para avaliá-los com a
  // mesma função que a importação usa — exato, em vez de imitar a regra em SQL e
  // divergir dela na primeira mudança.
  const rotulos = await query<{ rotulo: string | null; n: number }>(
    `select origem_despesa as rotulo, count(*) as n
       from conexos_import_linhas where import_id = @p0
      group by origem_despesa`,
    [importId],
  );
  const origensInvalidas = rotulos
    .filter((r) => !origemBaseDeRotulo((r.rotulo ?? "").trim()))
    .map((r) => ({ rotulo: (r.rotulo ?? "").trim() || "(vazio)", linhas: Number(r.n) }))
    .sort((a, b) => b.linhas - a.linhas);

  const [sp] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas
      where import_id = @p0 and (produto is null or ltrim(rtrim(produto)) = '')`,
    [importId],
  );
  const semProduto = Number(sp?.n ?? 0);

  const [rep] = await query<{ n: number }>(
    `select isnull(sum(extra), 0) as n from (
       select count(*) - 1 as extra
         from conexos_import_linhas
        where import_id = @p0 and conexo_id is not null and conexo_id <> ''
        group by conexo_id having count(*) > 1) d`,
    [importId],
  );
  const idsRepetidos = Number(rep?.n ?? 0);

  const [naoNum] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas
      where import_id = @p0 and conexo_id is not null and conexo_id <> ''
        and conexo_id like '%[^0-9]%'`,
    [importId],
  );
  const idsNaoNumericos = Number(naoNum?.n ?? 0);

  // Linhas aptas: produto preenchido E origem reconhecida.
  const invalidos = origensInvalidas.map((o) => (o.rotulo === "(vazio)" ? "" : o.rotulo));
  const params: unknown[] = [importId];
  const filtroOrigem = invalidos.length
    ? ` and isnull(ltrim(rtrim(origem_despesa)), '') not in (${invalidos
        .map((v) => {
          params.push(v);
          return `@p${params.length - 1}`;
        })
        .join(", ")})`
    : "";
  const [ap] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas
      where import_id = @p0
        and produto is not null and ltrim(rtrim(produto)) <> ''${filtroOrigem}`,
    params,
  );
  const aptas = Number(ap?.n ?? 0);

  const bloqueios: string[] = [];
  const avisos: string[] = [];

  if (linhas === 0) bloqueios.push("A planilha não tem nenhuma linha de dados.");

  // O bloqueio é este: aplicar criaria pessoas, contratos e produtos e NENHUM
  // conexo. É o cenário que a auditoria pegou — trabalho caro para nada.
  if (linhas > 0 && aptas === 0) {
    bloqueios.push(
      "Nenhuma linha pode virar conexo: todas estão sem produto ou com uma Origem que o " +
        "sistema não reconhece. Aplicar criaria cadastros e nenhum conexo.",
    );
  }

  // Tudo o que não bloqueia vira ITEM de inconsistência, com o que acontece
  // ao confirmar e as linhas envolvidas (ver `import-inconsistencias.ts`).
  const analise =
    opcoes.inconsistencias === false
      ? null
      : await analisarInconsistencias(
          importId,
          { linhas, aptas, origensInvalidas, semProduto, idsRepetidos, idsNaoNumericos },
          {
            comLinhas: false,
            casasArredondadas,
            casasExemplo: casas?.exemplo ?? null,
          },
        );
  const inconsistencias = analise?.itens ?? [];
  // A versão em frase, para quem lê no terminal (`scripts/importar-planilha.ts`).
  avisos.push(...inconsistencias.map((i) => `${i.titulo}. ${i.consequencia}`));

  return {
    linhas,
    aptas,
    origensInvalidas,
    semProduto,
    idsRepetidos,
    idsNaoNumericos,
    bloqueios,
    avisos,
    inconsistencias,
    novos: analise?.novos ?? null,
  };
}
