/**
 * O que a TELA recebe quando o servidor falha (1.4.23).
 *
 *   npx tsx --env-file=.env scripts/verificar-mensagens-de-erro-e2e.ts [baseUrl]
 *
 * Só no servidor de desenvolvimento (`npm run dev`): chama os server functions
 * como a aplicação chama, importando os módulos pelo Vite.
 *
 *   1. recusa que a pessoa provoca (excluir cadastro em uso): frase própria;
 *   2. erro inesperado (o banco falha ao gravar): frase genérica com
 *      referência, sem o texto do SQL Server — que fica no registro, com a
 *      mesma referência. Até a 1.4.30 a falha vinha de um nome grande demais;
 *      desde a 1.4.31 o servidor recusa esse nome antes (entrada inválida, não
 *      erro), então o teste cria por instantes uma trigger que faz o banco
 *      falhar só para o nome do teste, e a apaga logo depois;
 *   3. recusa normal (sem permissão / validação) continua com o texto dela.
 *
 * Cria e remove o próprio usuário e o que gravar.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:5173";
const LOGIN = "e2e-mensagens";
const SENHA = "Mensagens!2026#e2e";
const TRIGGER_DO_TESTE = "tr_e2e_mensagens_erro_inesperado";
const NOME_QUE_FALHA = "zz-e2e-erro-inesperado";
const FALHA_DO_BANCO = "e2e: falha provocada no banco para o teste de erro inesperado";
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const bcrypt = await import("bcryptjs");
const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
await execute(`delete from managed_users where login = @p0`, [LOGIN]);
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [
    nanoid(),
    "E2E Mensagens",
    "mensagens@local",
    LOGIN,
    await bcrypt.hash(SENHA, 12),
    perfil.id,
    new Date(),
  ],
);
const [emUso] = await query<{ id: string }>(
  `select top 1 funcao_id as id from conexos where funcao_id is not null`,
);
const inicio = new Date();

const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(12_000);

  const chamar = (fn: string, data: unknown): Promise<string> =>
    page.evaluate(
      async ([funcao, dados, mod]) => {
        const modulo = (await import(/* @vite-ignore */ mod as string)) as Record<
          string,
          (a: { data: unknown }) => Promise<unknown>
        >;
        try {
          await modulo[funcao as string]({ data: dados });
          return "ok";
        } catch (erro) {
          return "erro: " + (erro as Error).message;
        }
      },
      [fn, data, "/src/lib/lookups/actions.ts"] as const,
    );

  console.log("Recusa que a pessoa provoca");
  if (!emUso) {
    console.log("  (não há função em uso por conexos nesta base — caso não exercitado)");
  } else {
    const mensagem = await chamar("deleteFuncao", { id: emUso.id });
    diga(/está em uso/.test(mensagem), "excluir função em uso: frase própria", mensagem);
    diga(!/REFERENCE|constraint|dbo\./i.test(mensagem), "sem o texto do SQL Server", mensagem);
    const [ainda] = await query<{ n: number }>(`select count(*) as n from funcoes where id = @p0`, [
      emUso.id,
    ]);
    diga(Number(ainda.n) === 1, "a função continua lá");
  }

  console.log("\nErro inesperado");
  const agora = new Date().toISOString();
  const id = `zzteste-${nanoid(6)}`;
  await execute(`
    CREATE OR ALTER TRIGGER ${TRIGGER_DO_TESTE} ON tipos_solicitacao AFTER INSERT, UPDATE AS
    IF EXISTS (SELECT 1 FROM inserted WHERE nome = '${NOME_QUE_FALHA}')
      THROW 50000, '${FALHA_DO_BANCO}', 1;`);
  const r2 = await chamar("upsertTipoSolicitacao", {
    id,
    codigo: "ZZ",
    nome: NOME_QUE_FALHA,
    status: "ATIVO",
    criadoEm: agora,
    atualizadoEm: agora,
  }).finally(() => execute(`DROP TRIGGER IF EXISTS ${TRIGGER_DO_TESTE}`));
  const ref = /referência ([A-Z2-9]{6})/.exec(r2)?.[1];
  if (r2 === "ok") {
    console.log("  (o banco aceitou o texto grande — caso não exercitado)");
    await execute(`delete from tipos_solicitacao where id = @p0`, [id]);
  } else {
    diga(/Erro inesperado no servidor/.test(r2) && !!ref, "frase genérica, com referência", r2);
    diga(!/falha provocada|tipos_solicitacao/i.test(r2), "sem o texto do SQL Server", r2);
    const [reg] = await query<{
      mensagem: string;
      contexto: string | null;
      usuario: string | null;
    }>(
      `select top 1 mensagem, contexto, usuario from erros_sistema
        where quando >= @p0 and contexto like @p1 order by quando desc`,
      [inicio, `%${ref}%`],
    );
    diga(!!reg, "o registro tem a mesma referência", JSON.stringify(reg));
    diga(
      /falha provocada/i.test(reg?.mensagem ?? ""),
      "e guarda a mensagem original do banco",
      reg?.mensagem,
    );
    diga(reg?.usuario === LOGIN, "com quem estava usando", String(reg?.usuario));
  }

  console.log("\nRecusa normal");
  const r3 = await chamar("deleteFuncao", { id: 123 });
  diga(r3 !== "ok" && !/Erro inesperado/.test(r3), "entrada inválida: não vira erro genérico", r3);
} finally {
  await execute(`DROP TRIGGER IF EXISTS ${TRIGGER_DO_TESTE}`).catch(() => {});
  await execute(`delete from erros_sistema where usuario = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await browser.close();
  await getPool().then((pool) => pool.close());
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
