/**
 * Prova da 1.4.31: o servidor recusa, por CHAMADA DIRETA, o que a tela não
 * deixa fazer.
 *
 *   npx tsx --env-file=.env scripts/provar-validacao-servidor.ts [baseUrl]
 *
 * É o teste do analista (26/11/2026), repetido de propósito: um usuário com
 * acesso TOTAL de administrador, logado de verdade, chama os server functions
 * direto — com dados que a tela nunca manda. Cada caso confere duas coisas: a
 * chamada é recusada, e o banco continua exatamente como estava.
 *
 * O que um administrador PODE fazer pela tela (trocar o nome de uma moeda
 * para "Euro123", por exemplo) continua podendo por chamada direta: ele tem a
 * permissão. Para isso existe o histórico de alterações (1.4.30), que registra
 * quem, quando e o antes/depois.
 *
 * Cria e remove os próprios usuários (`prova-1431`, `prova-1431-alvo`). Não
 * altera nenhum outro registro: os casos são todos recusados — e o roteiro
 * confere isso no banco.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "prova-1431";
const LOGIN_ALVO = "prova-1431-alvo";
const SENHA = "Prova!2026#1431";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear(): Promise<{ eu: string; alvo: string }> {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const ids = { eu: nanoid(), alvo: nanoid() };
  await execute(`delete from managed_users where login in (@p0, @p1)`, [LOGIN, LOGIN_ALVO]);
  for (const [id, login, email] of [
    [ids.eu, LOGIN, "prova@exemplo.com.br"],
    // O alvo SEM e-mail: o caso das boas-vindas prova que o endereço do pedido
    // não é usado, sem enviar e-mail nenhum (o SMTP do ambiente pode ser real).
    [ids.alvo, LOGIN_ALVO, ""],
  ])
    await execute(
      `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       values (@p0, @p1, @p2, @p3, @p4, 'system-admin', 1, 0, 0, @p5, @p5)`,
      [id, `Prova 1.4.31 (${login})`, email, login, hash, new Date()],
    );
  return ids;
}

async function remover() {
  await execute(`delete from managed_users where login in (@p0, @p1)`, [LOGIN, LOGIN_ALVO]);
}

/** A linha inteira como está no banco — para conferir que nada mudou. */
async function retrato(tabela: string, id: string): Promise<string> {
  const [linha] = await query<Record<string, unknown>>(`select * from ${tabela} where id = @p0`, [
    id,
  ]);
  return JSON.stringify(linha ?? null);
}

async function main() {
  console.log(`base: ${BASE}\n`);
  const ids = await semear();

  const [conexo] = await query<{ id: string }>(`select top 1 id from conexos order by id`);
  const [pessoa] = await query<{ id: string }>(`select top 1 id from pessoas order by id`);
  const [contrato] = await query<{ id: string }>(
    `select top 1 id from contratos where tipo_contrato = 'SERVICOS_ARTISTICOS' order by id`,
  );
  const [moeda] = await query<{ id: string; codigo: string; nome: string; status: string }>(
    `select top 1 id, codigo, nome, status from moedas order by id`,
  );
  const [funcao] = await query<{ id: string; codigo: string; nome: string; status: string }>(
    `select top 1 id, codigo, nome, status from funcoes order by id`,
  );
  if (!conexo || !pessoa || !contrato || !moeda || !funcao) {
    console.error(
      "A base precisa ter conexo, pessoa, contrato de serviços artísticos, moeda e função.",
    );
    process.exitCode = 2;
    return;
  }

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
    // `load`, não `networkidle`: o canal de eventos (SSE) fica aberto.
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });

    /** Chama o server function direto e devolve a recusa (ou `null` se aceitou). */
    const tentar = (mod: string, fn: string, data: unknown): Promise<string | null> =>
      page.evaluate(
        async ([modulo, funcao, dados]) => {
          const mm = (await import(/* @vite-ignore */ modulo as string)) as Record<
            string,
            (arg: { data: unknown }) => Promise<unknown>
          >;
          try {
            await mm[funcao as string]({ data: dados });
            return null;
          } catch (erro) {
            return erro instanceof Error ? erro.message : String(erro);
          }
        },
        [mod, fn, data] as const,
      );
    const exporta = (mod: string, fn: string): Promise<boolean> =>
      page.evaluate(
        async ([modulo, funcao]) =>
          typeof ((await import(/* @vite-ignore */ modulo as string)) as Record<string, unknown>)[
            funcao as string
          ] === "function",
        [mod, fn] as const,
      );

    /** Um caso: a chamada é recusada E a linha do banco não muda. */
    const caso = async (
      titulo: string,
      tabela: string,
      id: string,
      mod: string,
      fn: string,
      data: unknown,
    ) => {
      const antes = await retrato(tabela, id);
      const recusa = await tentar(mod, fn, data);
      const depois = await retrato(tabela, id);
      diga(recusa !== null, `${titulo} — recusado`, "o servidor ACEITOU");
      if (recusa) console.log(`      motivo: ${recusa.slice(0, 160)}`);
      diga(antes === depois, `${titulo} — banco intacto`, "a linha mudou");
    };

    const CONEXOS = "/src/lib/conexos/actions.ts";
    console.log("Grade de conexos");
    await caso(
      "trocar o participante pela gravação de célula (coluna fora da grade)",
      "conexos",
      conexo.id,
      CONEXOS,
      "updateConexoFields",
      { id: conexo.id, patch: { pessoaId: pessoa.id } },
    );
    await caso(
      "reescrever a data de criação do conexo",
      "conexos",
      conexo.id,
      CONEXOS,
      "updateConexoFields",
      { id: conexo.id, patch: { criadoEm: "2000-01-01T00:00:00.000Z" } },
    );
    await caso(
      "campo inventado na gravação em lote",
      "conexos",
      conexo.id,
      CONEXOS,
      "updateConexoFieldsLote",
      { itens: [{ id: conexo.id, patch: { valorPagoInventado: 999999 } }] },
    );

    console.log("\nPessoas");
    await caso(
      "mudar o nome pela troca de status",
      "pessoas",
      pessoa.id,
      "/src/lib/pessoas/actions.ts",
      "updatePessoaFields",
      { id: pessoa.id, patch: { nome: "Alterado por chamada direta" } },
    );

    console.log("\nContratos");
    const CONTRATOS = "/src/lib/contratos/actions.ts";
    await caso(
      "trocar o tipo do contrato pela gravação de campo",
      "contratos",
      contrato.id,
      CONTRATOS,
      "updateContratoFields",
      { id: contrato.id, patch: { tipoContrato: "VENDA" } },
    );
    await caso("percentual de 5000%", "contratos", contrato.id, CONTRATOS, "updateContratoFields", {
      id: contrato.id,
      patch: { percentualSobreReexibicao: 5000 },
    });
    await caso(
      "campo que não existe no contrato",
      "contratos",
      contrato.id,
      CONTRATOS,
      "updateContratoFields",
      { id: contrato.id, patch: { campoInventado: "x" } },
    );

    console.log("\nCadastros auxiliares");
    const LOOKUPS = "/src/lib/lookups/actions.ts";
    await caso(
      "nome de moeda acima do tamanho da tela (30)",
      "moedas",
      moeda.id,
      LOOKUPS,
      "upsertMoeda",
      { ...moeda, nome: "M".repeat(200), extra: null },
    );
    await caso(
      'função com "considerar" fora das três opções',
      "funcoes",
      funcao.id,
      LOOKUPS,
      "upsertFuncao",
      { ...funcao, extra: { considerar: "QUALQUER_COISA" } },
    );

    console.log("\nAdministração");
    const PERFIS = "/src/lib/admin/profile-actions.ts";
    await caso(
      "alterar o perfil de sistema (Administrador)",
      "access_profiles",
      "system-admin",
      PERFIS,
      "updateProfileAction",
      { id: "system-admin", name: "Administrador", description: "", permissions: [] },
    );
    await caso(
      "excluir o perfil de sistema",
      "access_profiles",
      "system-admin",
      PERFIS,
      "deleteProfileAction",
      { id: "system-admin" },
    );
    await caso(
      "inativar a si mesmo",
      "managed_users",
      ids.eu,
      "/src/lib/admin/user-actions.ts",
      "updateUserAction",
      {
        id: ids.eu,
        name: `Prova 1.4.31 (${LOGIN})`,
        email: "prova@exemplo.com.br",
        login: LOGIN,
        profileId: "system-admin",
        active: false,
        motivoStatus: "chamada direta",
      },
    );

    // Boas-vindas: o destinatário vem do CADASTRO. O alvo não tem e-mail
    // cadastrado e o pedido leva um endereço: se o servidor usasse o do pedido,
    // enviaria; ele recusa por falta de e-mail no cadastro — e nada é enviado.
    const antesDoAlvo = await retrato("managed_users", ids.alvo);
    const boasVindas = await page.evaluate(
      async ([alvo, modulo]) => {
        const mm = (await import(/* @vite-ignore */ modulo as string)) as Record<
          string,
          (arg: { data: unknown }) => Promise<{ email?: string } | null>
        >;
        try {
          const resposta = await mm.sendWelcomeEmail({
            data: { userId: alvo, email: "atacante@exemplo.com", texto: "Sua senha é 123" },
          });
          return { email: resposta?.email ?? null, erro: null };
        } catch (erro) {
          return { email: null, erro: erro instanceof Error ? erro.message : String(erro) };
        }
      },
      [ids.alvo, "/src/lib/admin/email-actions.ts"] as const,
    );
    diga(
      !boasVindas.email && /não tem e-mail cadastrado/.test(boasVindas.erro ?? ""),
      "e-mail de boas-vindas ignora o endereço do pedido (usa só o do cadastro)",
      JSON.stringify(boasVindas),
    );
    if (boasVindas.erro) console.log(`      motivo: ${boasVindas.erro.slice(0, 160)}`);
    diga(
      antesDoAlvo === (await retrato("managed_users", ids.alvo)),
      "e-mail de boas-vindas — senha do alvo intacta",
      "a linha mudou",
    );

    console.log("\nEndpoints que não existem mais");
    for (const [mod, fn] of [
      ["/src/lib/pessoas/actions.ts", "bulkInsertPessoas"],
      [CONTRATOS, "bulkInsertContratos"],
      ["/src/lib/produtos/actions.ts", "bulkInsertProdutos"],
      ["/src/lib/produtos/actions.ts", "updateLicenciamentoFields"],
      [CONEXOS, "bulkInsertConexos"],
      [CONEXOS, "bulkInsertAudit"],
      [CONEXOS, "upsertConexoAudit"],
      [CONEXOS, "upsertConexo"],
      [CONEXOS, "upsertConexosBatch"],
      [CONEXOS, "reserveConexoIds"],
    ] as const)
      diga(!(await exporta(mod, fn)), `${fn} não existe`);
  } finally {
    await browser.close();
    await remover();
    await getPool().then((pool) => pool.close());
  }

  console.log(falhas ? `\n✗ ${falhas} falha(s).` : "\nTudo certo.");
  process.exitCode = falhas ? 1 : 0;
}

await main();
