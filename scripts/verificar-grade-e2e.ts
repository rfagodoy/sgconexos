/**
 * Exercita as mutações da grade pelo caminho real (server functions com sessão).
 *
 *   npx tsx --env-file=.env scripts/verificar-grade-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama — é o que prova a rota inteira, e não só o SQL.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-grade-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 * Os conexos, cadastros e obras de teste (prefixo `e2e-`), a Auditoria e as
 * cópias de exclusão que as chamadas deixam também saem no fim.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-grade";
const SENHA = "Grade!2026#e2e";
const CONEXO_Z = "e2e-grade-z";
const FUNC_INATIVA = "e2e-func-inativa";
const ORC_INATIVO = "e2e-orc-inativo";
const PRODUTO = "e2e-grade-pr";
const PRODUTO_VAZIO = "e2e-grade-pr0";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Grade", "grade@local", LOGIN, hash, perfil.id, new Date()],
  );
}

const [{ NA_BASE }] = await query<{ NA_BASE: number }>(`select count(*) as NA_BASE from conexos`);
if (NA_BASE < 30) {
  console.error(
    `Esta verificação precisa de conexos na base (há ${NA_BASE}).
` + `Rode \`npm run db:seed\` — ou aponte para um ambiente com dados — e tente de novo.`,
  );
  await getPool().then((pool) => pool.close());
  process.exit(2);
}

// A ordenação e o filtro de texto usam o Papel. Bases recentes (as cargas do
// cliente) não têm Papel em nenhum conexo, e o teste quebrava por falta de
// dado, não por defeito: sem nenhum, dois conexos recebem Papéis temporários,
// devolvidos no fim. Dois e diferentes, porque a grade põe os vazios por último
// nos dois sentidos — com um só, asc e desc começam pela mesma linha.
const [comPapel] = await query<{ n: number }>(
  `select count(*) as n from conexos where papel is not null and papel <> ''`,
);
const cobaiasPapel =
  Number(comPapel.n) > 0
    ? []
    : await query<{ id: string; papel: string | null }>(
        `select top 2 id, papel from conexos order by len(id) desc, id desc`,
      );
for (const [i, cobaia] of cobaiasPapel.entries())
  await execute(`update conexos set papel = @p1 where id = @p0`, [
    cobaia.id,
    `ZZTEST papel ${"AB"[i]}`,
  ]);

// O PRÓXIMO número que a sequence entregaria: a geração de teste reserva
// números, e no fim a sequence volta a entregar este. `current_value` sozinho
// não diz: depois de um `restart` ele já é o próximo (`last_used_value` nulo);
// depois de usada, é o último entregue.
const [seq] = await query<{ v: number | string | null }>(
  `select case when last_used_value is null then convert(bigint, current_value)
          else convert(bigint, current_value) + convert(bigint, increment) end as v
     from sys.sequences where name = 'conexos_id_seq'`,
);
const proximoNumero = Number(seq?.v ?? NaN);

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(15_000);
  // `load`, e não `networkidle`: depois do login a página mantém o canal de
  // eventos (`/api/eventos`, SSE) aberto de propósito, e uma requisição que
  // nunca termina faz `networkidle` esperar para sempre. Quem dá o tempo de
  // assentar aqui é o `waitForTimeout` logo abaixo, como sempre foi.
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(8_000);

  /** Chama um server function do MESMO jeito que a aplicação chama. */
  /** Resposta de `listConexosPage`, ver `PaginaConexos` em pagina.ts. */
  interface Pagina {
    cols: string[];
    rows: (string | number | boolean | null)[][];
    total: number;
    totals: Record<string, number | string>;
    erro?: string;
  }

  const chamar = <T>(mod: string, fn: string, data?: unknown): Promise<T> =>
    page.evaluate(
      async ([modulo, funcao, dados]) => {
        const mm = (await import(/* @vite-ignore */ modulo as string)) as Record<
          string,
          (arg?: { data: unknown }) => Promise<unknown>
        >;
        const resultado = await mm[funcao as string](dados === null ? undefined : { data: dados });
        return JSON.parse(JSON.stringify(resultado ?? null));
      },
      [mod, fn, data ?? null] as const,
    ) as Promise<T>;

  const ACT = "/src/lib/conexos/actions.ts";

  // ── 1. Paginação, ordenação, filtro, busca e totalizadores ────────────────
  const pagina = (extra: Record<string, unknown> = {}): Promise<Pagina> =>
    chamar<Pagina>(ACT, "listConexosPage", {
      page: 0,
      pageSize: 25,
      cols: ["id", "papel", "origemUnificada", "valorPagarVendaElenco"],
      totalizadores: {},
      ...extra,
    }).catch((erro) => ({ erro: String(erro) }) as unknown as Pagina);

  const p1 = await pagina();
  diga(!p1?.erro, "listConexosPage respondeu", p1?.erro);
  diga(
    p1?.rows?.length === Math.min(25, NA_BASE),
    `1ª página traz ${Math.min(25, NA_BASE)} linha(s)`,
    String(p1?.rows?.length),
  );
  diga(
    Number(p1?.total) === NA_BASE,
    "total confere com a base",
    `tela=${p1?.total} banco=${NA_BASE}`,
  );

  const p2 = await pagina({ page: 1 });
  const iguais = JSON.stringify(p1?.rows?.[0]) === JSON.stringify(p2?.rows?.[0]);
  diga(!iguais && (p2?.rows?.length ?? 0) > 0, "2ª página traz linhas diferentes");

  const ord = await pagina({ sort: { id: "papel", dir: "desc" } });
  const ordAsc = await pagina({ sort: { id: "papel", dir: "asc" } });
  diga(
    JSON.stringify(ord?.rows?.[0]) !== JSON.stringify(ordAsc?.rows?.[0]),
    "ordenação asc e desc diferem",
  );

  const busca = await pagina({ search: "zzz-nao-existe" });
  diga(Number(busca?.total) === 0, "busca sem resultado zera o total", String(busca?.total));

  // Filtro enum: `origemUnificada` é uma FRASE montada ("Venda de <obra> para
  // <contratante>, Ctr. <nº>"), não um rótulo curto — então o valor do filtro
  // sai da própria grade, e a conferência é de coerência: tudo o que voltou tem
  // exatamente o valor pedido, e o total encolheu.
  // A linha vai como ARRAY na ordem de `ordemDaLinha(cols)` — que prefixa os
  // campos "lean". Usa-se a FUNÇÃO da aplicação para achar o índice, e não uma
  // cópia da regra aqui, que sairia de sincronia sem ninguém notar.
  // O caminho vai como VARIÁVEL: é uma URL do navegador, e como literal o `tsc`
  // tentaria resolvê-la como módulo do projeto e falharia.
  const iOrigem: number = await page.evaluate(
    async ([cols, mod]) => {
      const modulo = (await import(/* @vite-ignore */ mod as string)) as {
        ordemDaLinha: (cols: readonly string[]) => string[];
      };
      return modulo.ordemDaLinha(cols as string[]).indexOf("origemUnificada");
    },
    [p1.cols, "/src/lib/conexos/pagina.ts"] as const,
  );
  const valorOrigem = String(p1.rows[0][iOrigem] ?? "");
  const filtro = await pagina({
    filters: { origemUnificada: { kind: "enum", selected: [valorOrigem] } },
  });
  const soDoValor =
    Array.isArray(filtro?.rows) &&
    filtro.rows.length > 0 &&
    filtro.rows.every((linha) => String(linha[iOrigem] ?? "") === valorOrigem);
  diga(
    soDoValor && Number(filtro?.total) < NA_BASE,
    "filtro de coluna (enum) devolve só o valor pedido",
    `total=${filtro?.total} valor=${valorOrigem.slice(0, 50)}`,
  );

  const [amostra] = await query<{ papel: string }>(
    `select top 1 papel from conexos where papel is not null and papel <> ''`,
  );
  const fTexto = await pagina({
    filters: { papel: { kind: "text", op: "contains", value: amostra.papel.slice(0, 6) } },
  });
  const [{ nt }] = await query<{ nt: number }>(
    `select count(*) as nt from conexos where papel like @p0`,
    [`%${amostra.papel.slice(0, 6)}%`],
  );
  diga(
    Number(fTexto?.total) === Number(nt),
    "filtro de coluna (texto contém) confere com o banco",
    `tela=${fTexto?.total} banco=${nt}`,
  );

  const tot = await pagina({ totalizadores: { valorPagarVendaElenco: "soma" } });
  const [{ soma }] = await query<{ soma: number }>(
    // O valor exibido é o RF007 MATERIALIZADO (`calc_*`), não a coluna crua de
    // mesmo nome — que fica vazia. Ver CONEXO_COLUMNS em columns-sql.ts.
    `select sum(calc_venda_elenco) as soma from conexos`,
  );
  const daTela = Number(Object.values(tot?.totals ?? {})[0] ?? NaN);
  diga(
    Math.abs(daTela - Number(soma)) < 0.01,
    "totalizador SOMA confere com o banco",
    `tela=${daTela} banco=${soma}`,
  );

  // Coluna que é SUBCONSULTA (Participante original, 1.3.0): a lista de
  // valores do filtro e o totalizador quebravam no SQL Server — "Cannot use an
  // aggregate or a subquery in an expression used for the group by list" (base
  // do cliente, 21/10/2026). Corrigido na 1.4.1.
  const valores = await chamar<{ itens: { v: string | null; n: number }[] }>(
    ACT,
    "listarValoresColuna",
    { colId: "participanteOriginal", busca: "", search: "", sort: null, filters: {} },
  ).catch((erro) => ({ erro: String(erro), itens: [] }) as { erro: string; itens: [] });
  const somaValores = valores.itens.reduce((acumulado, i) => acumulado + Number(i.n), 0);
  diga(
    !("erro" in valores) && somaValores === NA_BASE,
    "lista de valores do filtro numa coluna que é subconsulta",
    "erro" in valores ? String(valores.erro) : `soma=${somaValores} base=${NA_BASE}`,
  );
  const totSub = await pagina({
    cols: ["id", "participanteOriginal"],
    totalizadores: { participanteOriginal: "vazios" },
  });
  diga(
    !totSub?.erro && Number(totSub?.totals?.participanteOriginal) > 0,
    "totalizador numa coluna que é subconsulta",
    totSub?.erro ?? JSON.stringify(totSub?.totals),
  );

  // ── 2. Edição de célula + rastro de auditoria ──────────────────────────────
  const [antes] = await query<{ id: string; papel: string }>(
    `select top 1 id, papel from conexos order by len(id), id`,
  );
  const NOVO = "PAPEL E2E " + Date.now();
  await chamar<void>(ACT, "updateConexoFields", { id: antes.id, patch: { papel: NOVO } });
  const [depois] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
    antes.id,
  ]);
  diga(depois?.papel === NOVO, "edição de célula gravou no banco", String(depois?.papel));

  // A Auditoria é escrita pelo SERVIDOR, dentro de cada ação (1.4.31): o
  // server function aberto que a recebia pronta do navegador
  // (`upsertConexoAudit`) saiu, e o `reserveConexoIds` também. O registro que
  // o servidor escreve é conferido na exclusão (seção 3) e na geração (6).
  const abertos: string[] = await page.evaluate(async (mod) => {
    const mm = (await import(/* @vite-ignore */ mod as string)) as Record<string, unknown>;
    return ["upsertConexoAudit", "reserveConexoIds"].filter((nome) => nome in mm);
  }, ACT as string);
  diga(
    abertos.length === 0,
    "não há mais server function que escreva a Auditoria ou reserve números",
    abertos.join(", "),
  );
  const aud = await chamar<unknown[]>(ACT, "listConexosAudit", { limit: 5 }).catch((erro) => [
    { erro: String(erro) },
  ]);
  diga(Array.isArray(aud), "aba Auditoria lista os registros", JSON.stringify(aud)?.slice(0, 120));

  // desfaz a edição
  await chamar<void>(ACT, "updateConexoFields", { id: antes.id, patch: { papel: antes.papel } });
  const [volta] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
    antes.id,
  ]);
  diga(volta?.papel === antes.papel, "valor original restaurado", String(volta?.papel));

  // ── 3. Exclusão ────────────────────────────────────────────────────────────
  const [modelo] = await query<{ produto_id: string; origem: string }>(
    `select top 1 produto_id, origem from conexos where produto_id is not null`,
  );
  await execute(
    `insert into conexos (id, produto_id, origem, papel) values ('e2e-del-1', @p0, @p1, 'a excluir')`,
    [modelo.produto_id, modelo.origem],
  );
  await chamar<void>(ACT, "deleteConexosByIds", { ids: ["e2e-del-1"] });
  const [{ n }] = await query<{ n: number }>(
    `select count(*) as n from conexos where id = 'e2e-del-1'`,
  );
  diga(n === 0, "exclusão removeu o registro", String(n));
  const [{ na }] = await query<{ na: number }>(
    `select count(*) as na from conexos_audit where usuario = @p0 and detalhes like @p1`,
    [LOGIN, "%e2e-del-1%"],
  );
  diga(Number(na) === 1, "exclusão registrou a Auditoria no servidor", String(na));

  // ── 4. Insumos do cálculo (RF007 na tela) ──────────────────────────────────
  const ins = await chamar<{ erro?: string }>(ACT, "getInsumosCalculo", {
    id: antes.id,
  }).catch((erro) => ({ erro: String(erro) }));
  diga(!ins?.erro, "insumos do cálculo respondem para a tela", ins?.erro);

  /** A frase da recusa, ou `null` quando o servidor aceitou. */
  const recusa = (promessa: Promise<unknown>): Promise<string | null> =>
    promessa.then(
      () => null,
      (erro: unknown) => String(erro),
    );
  const lote = (itens: unknown[]) => chamar<unknown>(ACT, "updateConexoFieldsLote", { itens });

  // ── 5. Ctrl+Z: o valor que a edição sobrescreveu volta (1.4.31) ────────────
  // Cadastro inativo e valor da carga fora da regra: a edição normal recusa; o
  // Ctrl+Z, que declara em `antes` o valor sobrescrito, põe de volta.
  const [funcAtiva] = await query<{ id: string }>(
    `select top 1 id from funcoes where status = 'ATIVO' order by id`,
  );
  await execute(
    `insert into funcoes (id, codigo, nome, status) values (@p0, 'ZZ', 'E2E função inativa', 'INATIVO')`,
    [FUNC_INATIVA],
  );
  await execute(
    `insert into conexos (id, produto_id, origem, papel, funcao_id, data_base, custom_fields, criado_em, atualizado_em)
     values (@p0, @p1, @p2, 'e2e', @p3, '31/12/2019', @p4, sysdatetimeoffset(), sysdatetimeoffset())`,
    [
      CONEXO_Z,
      modelo.produto_id,
      modelo.origem,
      FUNC_INATIVA,
      JSON.stringify({ e2e_outra: "fica" }),
    ],
  );
  const lerZ = async () =>
    (
      await query<{ funcaoId: string; dataBase: string; cf: string | null }>(
        `select funcao_id as funcaoId, data_base as [dataBase], custom_fields as cf from conexos where id = @p0`,
        [CONEXO_Z],
      )
    )[0];

  const edita = await recusa(
    lote([{ id: CONEXO_Z, patch: { funcaoId: funcAtiva.id, dataBase: "2020-01-01" } }]),
  );
  diga(edita === null, "edição troca a função inativa e a data da carga", String(edita));
  const semAntes = await recusa(
    lote([{ id: CONEXO_Z, patch: { funcaoId: FUNC_INATIVA, dataBase: "31/12/2019" } }]),
  );
  diga(
    !!semAntes?.includes("inativo") && !!semAntes?.includes("data inválida"),
    "sem `antes`, vínculo inativo e valor fora da regra são recusados",
    String(semAntes),
  );
  diga((await lerZ()).funcaoId === funcAtiva.id, "recusado, nada foi gravado");
  const comAntes = await recusa(
    lote([
      {
        id: CONEXO_Z,
        patch: { funcaoId: FUNC_INATIVA, dataBase: "31/12/2019" },
        antes: { funcaoId: FUNC_INATIVA, dataBase: "31/12/2019" },
      },
    ]),
  );
  const voltou = await lerZ();
  diga(
    comAntes === null && voltou.funcaoId === FUNC_INATIVA && voltou.dataBase === "31/12/2019",
    "Ctrl+Z (com `antes`) põe de volta a função inativa e a data da carga",
    `${comAntes} ${JSON.stringify(voltou)}`,
  );
  const antesOutro = await recusa(
    lote([{ id: CONEXO_Z, patch: { funcaoId: FUNC_INATIVA }, antes: { funcaoId: "outra" } }]),
  );
  diga(antesOutro === null, "patch igual ao gravado não é mudança", String(antesOutro));
  const declaradoDiferente = await recusa(
    lote([{ id: CONEXO_Z, patch: { dataBase: "01/01/2018" }, antes: { dataBase: "31/12/2019" } }]),
  );
  diga(
    !!declaradoDiferente?.includes("data inválida"),
    "`antes` diferente do valor pedido não libera nada",
    String(declaradoDiferente),
  );
  // Pentest de 27/11 (1.4.31): `antes` igual ao patch não desliga o piso de
  // formato e tamanho, nem deixa gravar coluna de usuário que não existe.
  const piso = {
    dataBase: "31/02/2026<b>",
    observacoes: "x".repeat(50_000),
    customFields: { e2e_coluna_que_nao_existe: "x" },
  };
  const furaPiso = await recusa(lote([{ id: CONEXO_Z, patch: piso, antes: { ...piso } }]));
  diga(
    !!furaPiso?.includes("Data base") &&
      !!furaPiso?.includes("Observações") &&
      !!furaPiso?.includes("inexistente"),
    "Ctrl+Z forjado não grava data fora de formato, texto enorme nem coluna inventada",
    String(furaPiso),
  );
  const grande = { vendaBruta: "1e40" };
  const numeroGrande = await recusa(lote([{ id: CONEXO_Z, patch: grande, antes: grande }]));
  diga(
    !!numeroGrande?.includes("fora do intervalo"),
    "1e40 é recusado (400) em vez de estourar no banco",
    String(numeroGrande),
  );
  diga((await lerZ()).dataBase === "31/12/2019", "recusado, nada foi gravado (piso)");
  const versaoRuim = await recusa(
    lote([{ id: CONEXO_Z, patch: { papel: "e2e" }, versao: "não é data" }]),
  );
  diga(
    !!versaoRuim && !versaoRuim.includes("inesperado"),
    "versão inválida é recusada (400), não erro inesperado",
    String(versaoRuim),
  );

  // Colunas de usuário no lote: vai só a chave mexida, e o servidor MESCLA —
  // a chave `e2e_outra`, que a aba não mandou, fica.
  const [colunaTexto] = await query<{ nome: string }>(
    `select top 1 nome_tecnico as nome from conexos_colunas_usuario
      where tipo not in ('numero', 'valor', 'data', 'datahora', 'hora', 'checkbox', 'lista')
      order by nome_tecnico`,
  );
  if (colunaTexto) {
    const cf = await recusa(
      lote([{ id: CONEXO_Z, patch: { customFields: { [colunaTexto.nome]: "E2E" } } }]),
    );
    const gravado = JSON.parse((await lerZ()).cf ?? "{}") as Record<string, unknown>;
    diga(
      cf === null && gravado.e2e_outra === "fica" && gravado[colunaTexto.nome] === "E2E",
      "coluna de usuário no lote: só a chave mexida, as outras ficam",
      `${cf} ${JSON.stringify(gravado)}`,
    );
  } else {
    console.log("  · sem coluna de usuário de texto na base: mescla do lote não conferida");
  }

  // ── 6. Geração de conexos de um produto, montada no servidor (1.4.31) ──────
  const [modeloElenco] = await query<{ contratoId: string; pessoaId: string; funcaoId: string }>(
    `select top 1 contrato_id as contratoId, pessoa_id as pessoaId, funcao_id as funcaoId from elenco_items`,
  );
  if (!modeloElenco) {
    console.log("  · sem elenco na base: geração não conferida");
  } else {
    for (const id of [PRODUTO, PRODUTO_VAZIO]) {
      await execute(
        `insert into produtos (id, titulo, numero_capitulos, data_inicio_gravacao, data_fim_gravacao,
           data_inicio_exibicao, data_fim_exibicao)
         values (@p0, @p1, 1, '2020-01-01', '2020-02-01', '2020-03-01', '2020-04-01')`,
        [id, `E2E geração ${id}`],
      );
    }
    for (const [i, papel] of ["Rei ", "Rainha"].entries()) {
      await execute(
        `insert into elenco_items (id, produto_id, contrato_id, pessoa_id, funcao_id, papel)
         values (@p0, @p1, @p2, @p3, @p4, @p5)`,
        [
          `e2e-el-${i + 1}`,
          PRODUTO,
          modeloElenco.contratoId,
          modeloElenco.pessoaId,
          modeloElenco.funcaoId,
          papel,
        ],
      );
    }
    await execute(
      `insert into orcamento (id, codigo, nome, status) values (@p0, 'ZZ', 'E2E orçamento inativo', 'INATIVO')`,
      [ORC_INATIVO],
    );
    await execute(
      `insert into licenciamentos (id, produto_id, ordem, observacoes) values ('e2e-lic-1', @p0, '7', @p1)`,
      [PRODUTO, "x".repeat(2500)],
    );
    await execute(
      `insert into reexibicoes (id, produto_id, data, orcamento_id) values
         ('e2e-rx-1', @p0, '2021-01-01', null), ('e2e-rx-2', @p0, '2022-01-01', @p1)`,
      [PRODUTO, ORC_INATIVO],
    );
    const gerar = (dados: Record<string, unknown>) =>
      chamar<{ criados: number }>(ACT, "substituirConexos", { produtoId: PRODUTO, ...dados });
    const doProduto = (origem: string) =>
      query<{
        id: string;
        papelBytes: number;
        obsLen: number;
        lic: string | null;
        rx: string | null;
      }>(
        `select id, datalength(papel) as papelBytes, len(observacoes) as obsLen,
                licenciamento_id as lic, reexibicao_id as rx
           from conexos where produto_id = @p0 and origem = @p1 order by id`,
        [PRODUTO, origem],
      );

    const venda = await gerar({ origem: "VENDA", licenciamentoId: "e2e-lic-1" }).catch((erro) => ({
      criados: -1,
      erro: String(erro),
    }));
    const linhasVenda = await doProduto("VENDA");
    diga(
      venda.criados === 2 && linhasVenda.length === 2,
      "geração de venda: um conexo por item do elenco GRAVADO",
      JSON.stringify(venda),
    );
    diga(
      linhasVenda.every((linha) => linha.lic === "e2e-lic-1" && Number(linha.obsLen) === 2500) &&
        linhasVenda.some((linha) => Number(linha.papelBytes) === 8),
      "papel com espaço no fim e Observação de 2500 caracteres não travam a geração",
      JSON.stringify(linhasVenda),
    );
    const deNovo = await gerar({ origem: "VENDA", licenciamentoId: "e2e-lic-1" });
    const regerados = await doProduto("VENDA");
    diga(
      deNovo.criados === 2 &&
        regerados.length === 2 &&
        regerados.every((linha) => !linhasVenda.some((antiga) => antiga.id === linha.id)),
      "gerar de novo substitui os conexos de venda",
    );
    const rx1 = await gerar({ origem: "REEXIBICAO", reexibicaoId: "e2e-rx-1" });
    diga(
      rx1.criados === 2 &&
        (await doProduto("REEXIBICAO")).every((linha) => linha.rx === "e2e-rx-1"),
      "geração de UMA reexibição",
      JSON.stringify(rx1),
    );
    const todasRx = await recusa(gerar({ origem: "REEXIBICAO" }));
    diga(
      !!todasRx?.includes("inativo") && (await doProduto("REEXIBICAO")).length === 2,
      "orçamento inativo na reexibição recusa a geração, e nada muda",
      String(todasRx),
    );
    const alheio = await recusa(gerar({ origem: "VENDA", licenciamentoId: "e2e-lic-nao-existe" }));
    diga(
      !!alheio?.includes("não é desta obra"),
      "licenciamento de outra obra é recusado",
      String(alheio),
    );
    const vazio = await chamar<{ criados: number }>(ACT, "substituirConexos", {
      produtoId: PRODUTO_VAZIO,
      origem: "VENDA",
    }).catch((erro) => ({ criados: -1, erro: String(erro) }));
    diga(
      vazio.criados === 0,
      "produto sem elenco gera 0 sem erro (reserva de 0 números)",
      JSON.stringify(vazio),
    );
    const [{ nGer }] = await query<{ nGer: number }>(
      `select count(*) as nGer from conexos_audit where produto_id = @p0 and tipo = 'GERACAO' and usuario = @p1`,
      [PRODUTO, LOGIN],
    );
    diga(Number(nGer) === 3, "cada geração registrou a Auditoria no servidor", String(nGer));
  }
} finally {
  await browser.close();
  await execute(`delete from conexos where id = 'e2e-del-1'`).catch(() => {});
  // O que as seções 5 e 6 criaram, e o rastro que as chamadas deixaram
  // (Auditoria, cópias de exclusão) — tudo do usuário de teste.
  await execute(`delete from conexos where id = @p0 or produto_id in (@p1, @p2)`, [
    CONEXO_Z,
    PRODUTO,
    PRODUTO_VAZIO,
  ]).catch((erro) => console.error("limpeza (conexos):", erro));
  await execute(`delete from produtos where id in (@p0, @p1)`, [PRODUTO, PRODUTO_VAZIO]).catch(
    (erro) => console.error("limpeza (produtos):", erro),
  );
  await execute(`delete from funcoes where id = @p0`, [FUNC_INATIVA]).catch(() => {});
  await execute(`delete from orcamento where id = @p0`, [ORC_INATIVO]).catch(() => {});
  await execute(`delete from conexos_audit where usuario = @p0`, [LOGIN]).catch(() => {});
  await execute(
    `delete from conexos_excluidos where usuario in (select id from managed_users where login = @p0)`,
    [LOGIN],
  ).catch(() => {});
  // Os números reservados pela geração de teste voltam a ficar livres: a
  // sequence volta para onde estava antes do teste (nem antes, nem depois).
  if (Number.isSafeInteger(proximoNumero) && proximoNumero > 0)
    await execute(`alter sequence conexos_id_seq restart with ${proximoNumero}`).catch((erro) =>
      console.error("limpeza (sequence):", erro),
    );
  for (const cobaia of cobaiasPapel)
    await execute(`update conexos set papel = @p1 where id = @p0`, [cobaia.id, cobaia.papel]);
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
