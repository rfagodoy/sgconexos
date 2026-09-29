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
import { CASAS_DECIMAIS_MAX, parseDateISO } from "./import";
import { origemBaseDeRotulo } from "./import-xlsx";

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
  /** Não impede, mas o usuário precisa ver antes de confirmar. */
  avisos: string[];
}

/**
 * Cadastros que VÁRIAS linhas dividem, e os campos deles que a planilha traz
 * por linha.
 *
 * A planilha é uma linha por conexo, mas estes campos pertencem a um cadastro
 * compartilhado: o número de capítulos é do PRODUTO, a data de assinatura é do
 * CONTRATO. Quando as linhas de um mesmo cadastro discordam, a importação fica
 * com o valor da PRIMEIRA linha — e antes descartava os outros sem dizer nada
 * (a carga do cliente tinha 596 linhas com outro número de capítulos para o
 * mesmo produto). Agora a conferência avisa, com um exemplo.
 *
 * As chaves espelham as das etapas que criam os cadastros: produto pelo
 * título; contrato de serviços artísticos pelo número + contratada
 * (`import-contratos.ts`); contrato de venda pelo instrumento. Os percentuais
 * NÃO estão aqui: desde a 1.1.5 cada linha guarda o seu no conexo.
 */
const COMPARTILHADOS: ReadonlyArray<{
  cadastro: string;
  chave: string;
  rotulo: string;
  filtro: string;
  campos: Record<string, string>;
}> = [
  {
    cadastro: "Produto",
    chave: "lower(ltrim(rtrim(l.produto)))",
    rotulo: "l.produto",
    filtro: "",
    campos: {
      numeroCapitulos: "Número de capítulos",
      totalPagoElenco: "Total pago ao elenco",
      tipoObra: "Tipo de obra",
      dataInicioGravacao: "Início da gravação",
      dataFimGravacao: "Fim da gravação",
      dataInicioExibicao: "Início da exibição",
      dataFimExibicao: "Fim da exibição",
    },
  },
  {
    cadastro: "Contrato de serviços artísticos",
    chave:
      "lower(ltrim(rtrim(json_value(l.celulas, '$.numeroContrato')))) + '|' + " +
      "lower(ltrim(rtrim(isnull(l.empresa_contratada, ''))))",
    rotulo: "json_value(l.celulas, '$.numeroContrato')",
    // "s/n" e afins não identificam contrato: a importação separa por conteúdo.
    filtro:
      "and lower(ltrim(rtrim(isnull(json_value(l.celulas, '$.numeroContrato'), '')))) " +
      "not in ('', 's/n', 'sn', 's/nº', 's/no', 's/n.', '-')",
    campos: {
      numeroContratoSUse: "Cadastro sUse",
      dataAssinatura: "Data de assinatura",
      contratoSaInicioVigencia: "Início da vigência",
      contratoSaTerminoVigencia: "Término da vigência",
      contratoSaIndice: "Índice de reajuste",
      moeda: "Moeda",
    },
  },
  {
    cadastro: "Contrato de venda",
    chave: "lower(ltrim(rtrim(json_value(l.celulas, '$.contratoVendaInstrumento'))))",
    rotulo: "json_value(l.celulas, '$.contratoVendaInstrumento')",
    filtro: "",
    campos: {
      contratoVendaVendaBruta: "Venda bruta",
      contratoVendaTaxaConversao: "Taxa de conversão",
      contratoVendaDeducoes: "Deduções",
      contratoVendaPercVendaParcial: "% sobre venda parcial",
      contratoVendaNumeroSUse: "Cadastro sUse (licenciamento)",
      dataAssinatura: "Data de assinatura",
      moeda: "Moeda",
    },
  },
];

/** Avisos de campos de cadastro compartilhado com valores diferentes entre linhas. */
async function conflitosEmCadastrosCompartilhados(importId: string): Promise<string[]> {
  const avisos: string[] = [];
  for (const g of COMPARTILHADOS) {
    const valores = Object.keys(g.campos)
      .map((campo) => `('${campo}', json_value(l.celulas, '$.${campo}'))`)
      .join(", ");
    // Uma leitura da carga por cadastro: os campos viram linhas (CROSS APPLY
    // VALUES) e cada valor é comparado com o da primeira linha do cadastro.
    const linhas = await query<{
      campo: string;
      cadastros: number;
      linhas: number;
      ex_rotulo: string | null;
      ex_linha: number | null;
      ex_valor: string | null;
      ex_primeiro: string | null;
    }>(
      `with v as (
         select ${g.chave} as k, ${g.rotulo} as r, l.linha, x.campo,
                nullif(ltrim(rtrim(x.valor)), '') as valor
           from conexos_import_linhas l
          cross apply (values ${valores}) x(campo, valor)
          where l.import_id = @p0 ${g.filtro}
       ),
       p as (
         select *, row_number() over (partition by k, campo order by linha) as rn
           from v where k is not null and k <> '' and k <> '|' and valor is not null
       ),
       f as (select k, campo, valor from p where rn = 1),
       d as (
         select p.k, p.r, p.campo, p.valor, p.linha, f.valor as primeiro,
                row_number() over (partition by p.campo order by p.linha) as ex
           from p join f on f.k = p.k and f.campo = p.campo
          where p.valor <> f.valor
       )
       select campo, count(distinct k) as cadastros, count(*) as linhas,
              max(case when ex = 1 then r end) as ex_rotulo,
              max(case when ex = 1 then linha end) as ex_linha,
              max(case when ex = 1 then valor end) as ex_valor,
              max(case when ex = 1 then primeiro end) as ex_primeiro
         from d group by campo`,
      [importId],
    );
    // A célula de data chega como número de série do Excel ("44105"); no aviso
    // ela aparece como data.
    const mostrar = (campo: string, v: string | null) => {
      if (v == null) return "";
      if (!/^data|Vigencia$/.test(campo)) return v;
      const iso = parseDateISO(v);
      return iso ? iso.split("-").reverse().join("/") : v;
    };
    for (const c of linhas) {
      const n = Number(c.linhas);
      avisos.push(
        `${g.cadastro}: "${g.campos[c.campo]}" vem com valores diferentes em ` +
          `${n.toLocaleString("pt-BR")} linha(s) de ${Number(c.cadastros).toLocaleString("pt-BR")} ` +
          `cadastro(s), e o cadastro guarda um só — fica o da primeira linha. ` +
          `Exemplo: "${c.ex_rotulo ?? ""}", linha ${c.ex_linha} traz ` +
          `"${mostrar(c.campo, c.ex_valor)}" e ficou "${mostrar(c.campo, c.ex_primeiro)}".`,
      );
    }
  }
  return avisos;
}

export async function verificarAntesDeAplicar(importId: string): Promise<Preflight> {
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

  if (origensInvalidas.length && aptas > 0) {
    const amostra = origensInvalidas
      .slice(0, 3)
      .map((o) => `"${o.rotulo}" (${o.linhas.toLocaleString("pt-BR")})`)
      .join(", ");
    avisos.push(
      `Origem não reconhecida em ${(linhas - aptas).toLocaleString("pt-BR")} linha(s): ${amostra}. ` +
        `A Origem decide de qual lado do produto o conexo lê, então essas linhas serão recusadas.`,
    );
  }
  if (semProduto > 0 && aptas > 0) {
    avisos.push(
      `${semProduto.toLocaleString("pt-BR")} linha(s) sem título de obra — não viram conexo.`,
    );
  }
  if (idsRepetidos > 0) {
    avisos.push(
      `${idsRepetidos.toLocaleString("pt-BR")} linha(s) repetem um ID já usado na própria ` +
        `planilha; só a primeira de cada número entra.`,
    );
  }
  if (idsNaoNumericos > 0) {
    avisos.push(
      `${idsNaoNumericos.toLocaleString("pt-BR")} linha(s) têm ID não numérico e serão recusadas.`,
    );
  }

  avisos.push(...(await conflitosEmCadastrosCompartilhados(importId)));

  // Variação é FRAÇÃO na planilha desde a 1.1.5 (0,49015 = 49,015%). Uma
  // planilha exportada pela 1.1.4 traz o percentual (49,015), que agora seria
  // lido como 4.901,5%. Acima de 1.000% (fração > 10) é quase certamente isso
  // — variação real acima de 100% existe (a carga do cliente tem 109%), acima
  // de 1.000% não. O aviso diz como corrigir antes de gravar.
  const [variacao] = await query<{ n: number; exemplo: string | null; linha: number | null }>(
    `select count(*) as n, min(v) as exemplo, min(linha) as linha from (
       select l.linha, json_value(l.celulas, '$.variacao') as v
         from conexos_import_linhas l where l.import_id = @p0
     ) x
      where abs(try_cast(replace(replace(v, '.', ''), ',', '.') as float)) > 10`,
    [importId],
  );
  if (Number(variacao?.n ?? 0) > 0) {
    avisos.push(
      `${Number(variacao.n).toLocaleString("pt-BR")} linha(s) com "Variação" acima de 1.000% ` +
        `(exemplo: linha ${variacao.linha}, "${variacao.exemplo}"). A coluna é FRAÇÃO: ` +
        `0,49 = 49%. Se a planilha foi exportada por uma versão anterior, ela traz o ` +
        `percentual (49) — divida a coluna por 100 antes de importar.`,
    );
  }

  if (casasArredondadas > 0) {
    avisos.push(
      `${casasArredondadas.toLocaleString("pt-BR")} célula(s) com mais de ${CASAS_DECIMAIS_MAX} ` +
        `casas decimais serão arredondadas para ${CASAS_DECIMAIS_MAX}` +
        (casas?.exemplo ? `. Exemplo: ${casas.exemplo}.` : "."),
    );
  }

  return {
    linhas,
    aptas,
    origensInvalidas,
    semProduto,
    idsRepetidos,
    idsNaoNumericos,
    bloqueios,
    avisos,
  };
}
