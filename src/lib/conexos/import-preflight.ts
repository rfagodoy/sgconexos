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
import { funcoesNovasSemConsiderar } from "./import-apply";
import { tiposDeColunasDeUsuario } from "./import-conexos";
import { analisarLayout, type AnaliseLayout } from "./layout-planilha";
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
  /** Linhas que trazem o ID de um conexo EXCLUÍDO — número que não volta (1.1.7). */
  idsExcluidos: number;
  idsNaoNumericos: number;
  /**
   * Funções novas sem "Considerar função" — TODAS. Impedem a carga (1.1.7: antes
   * só o Aplicar as descobria, e devolvia as 10 primeiras).
   */
  funcoesSemConsiderar: string[];
  /** Impede a aplicação. Vazio = pode seguir. */
  bloqueios: string[];
  /** Os itens abaixo, em frase corrida — para o terminal. */
  avisos: string[];
  /** Não impede, mas o usuário precisa ver antes de confirmar. */
  inconsistencias: Inconsistencia[];
  /** Cadastros que a carga vai criar, já com os desdobramentos. */
  novos: Analise["novos"] | null;
  /** Linhas que ficam de fora (só com a análise completa). */
  linhasRecusadas: number[];
  /**
   * O assistente de layout (1.1.14): cada coluna tem o conteúdo que deveria?
   * Bloco deslocado entra também em `bloqueios`.
   */
  layout: AnaliseLayout | null;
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
    .filter((linha) => !origemBaseDeRotulo((linha.rotulo ?? "").trim()))
    .map((linha) => ({ rotulo: (linha.rotulo ?? "").trim() || "(vazio)", linhas: Number(linha.n) }))
    .sort((origemA, origemB) => origemB.linhas - origemA.linhas);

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

  // ID de conexo EXCLUÍDO: o número não volta, nem trazido pela planilha
  // (`sequencia-ids.ts`). A aplicação recusa a linha; a conferência avisa antes.
  const [excl] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas l
      where l.import_id = @p0 and l.conexo_id is not null and l.conexo_id <> '' and exists (select 1 from conexos_excluidos x where x.id = l.conexo_id) and not exists (select 1 from conexos c where c.id = l.conexo_id)`,
    [importId],
  );
  const idsExcluidos = Number(excl?.n ?? 0);

  // Linhas aptas: produto preenchido E origem reconhecida.
  const invalidos = origensInvalidas.map((origem) =>
    origem.rotulo === "(vazio)" ? "" : origem.rotulo,
  );
  const params: unknown[] = [importId];
  const filtroOrigem = invalidos.length
    ? ` and isnull(ltrim(rtrim(origem_despesa)), '') not in (${invalidos
        .map((rotulo) => {
          params.push(rotulo);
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

  // A mesma regra de `aplicarLookups`, só que antes de gravar qualquer coisa.
  // Roda também na aplicação (`inconsistencias: false`): é o que recusa a
  // carga ANTES de travar, em vez de depois de criar lookups.
  const funcoesSemConsiderar = await funcoesNovasSemConsiderar(importId);

  const bloqueios: string[] = [];
  const avisos: string[] = [];

  // Vem PRIMEIRO de propósito: coluna fora do lugar é a causa de boa parte do
  // que a conferência acusaria depois, e é o que o usuário precisa ler antes.
  const layout = await conferirLayout(importId, linhas);
  for (const bloco of layout?.blocos ?? []) {
    bloqueios.push(
      `Layout da planilha: ${bloco.texto} Corrija a planilha (mova as colunas para o lugar) e importe de novo.`,
    );
  }

  if (linhas === 0) bloqueios.push("A planilha não tem nenhuma linha de dados.");

  // O bloqueio é este: aplicar criaria pessoas, contratos e produtos e NENHUM
  // conexo. É o cenário que a auditoria pegou — trabalho caro para nada.
  if (linhas > 0 && aptas === 0) {
    bloqueios.push(
      "Nenhuma linha pode virar conexo: todas estão sem produto ou com uma Origem que o " +
        "sistema não reconhece. Aplicar criaria cadastros e nenhum conexo.",
    );
  }

  // Bloqueio, mas não estrutural: as linhas e o resto das inconsistências
  // continuam sendo apuradas abaixo, para tudo aparecer numa passada só.
  if (funcoesSemConsiderar.length) {
    bloqueios.push(
      `${funcoesSemConsiderar.length.toLocaleString("pt-BR")} função(ões) nova(s) sem ` +
        `"Considerar função" (Elenco artístico / Direção-criação / Direção-criação – Base ` +
        `elenco): ${funcoesSemConsiderar.join(", ")}. Informe a classificação na planilha ` +
        `e importe de novo.`,
    );
  }

  // Tudo o que não bloqueia vira ITEM de inconsistência, com o que acontece
  // ao confirmar e as linhas envolvidas (ver `import-inconsistencias.ts`).
  const analise =
    opcoes.inconsistencias === false
      ? null
      : await analisarInconsistencias(
          importId,
          {
            linhas,
            aptas,
            origensInvalidas,
            semProduto,
            idsRepetidos,
            idsExcluidos,
            idsNaoNumericos,
            funcoesSemConsiderar,
          },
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
    idsExcluidos,
    idsNaoNumericos,
    funcoesSemConsiderar,
    bloqueios,
    avisos,
    inconsistencias,
    novos: analise?.novos ?? null,
    linhasRecusadas: analise?.linhasRecusadas ?? [],
    layout,
  };
}

/** Quantas linhas o assistente de layout olha. Sobra para formato; é rápido. */
const AMOSTRA_LAYOUT = 2000;

/**
 * Amostra espalhada pela planilha inteira (uma linha a cada `passo`), e não as
 * primeiras: uma carga montada colando blocos de origens diferentes pode estar
 * certa no começo e torta no fim.
 */
async function conferirLayout(importId: string, linhas: number): Promise<AnaliseLayout | null> {
  if (linhas === 0) return null;
  const [cab] = await query<{ colunas: string | null }>(
    `select colunas from conexos_import where id = @p0`,
    [importId],
  );
  let colunas: { id: string; rotulo: string }[] = [];
  try {
    colunas = JSON.parse(cab?.colunas ?? "[]");
  } catch {
    return null;
  }
  if (!colunas.length) return null;
  const passo = Math.max(1, Math.floor(linhas / AMOSTRA_LAYOUT));
  const amostra = await query<{ celulas: string }>(
    `select top (${AMOSTRA_LAYOUT}) celulas from (
       select celulas, row_number() over (order by linha) as n
         from conexos_import_linhas where import_id = @p0) t
      where (n - 1) % @p1 = 0
      order by n`,
    [importId, passo],
  );
  const linhasAmostra = amostra.map((linhaAmostra) => {
    try {
      return JSON.parse(linhaAmostra.celulas) as Record<string, string>;
    } catch {
      return {};
    }
  });
  return analisarLayout(colunas, linhasAmostra, await tiposDeColunasDeUsuario());
}
