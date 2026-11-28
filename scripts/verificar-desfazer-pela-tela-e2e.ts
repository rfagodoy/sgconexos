/**
 * O "Desfazer" da Auditoria, pela MESMA ação que o botão chama (1.4.33):
 * ordem inversa, trava de importação e cadastros que ficam por estarem em uso.
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-pela-tela-e2e.ts [baseUrl]
 *
 * Roda contra o servidor de DESENVOLVIMENTO (importa o módulo das ações pelo
 * navegador), que precisa estar ligado ao MESMO banco do `.env` usado aqui.
 * `scripts/verificar-desfazer-seguro.ts` confere as mesmas regras direto nas
 * funções; este confere a ligação delas na ação (`desfazerImportacao`).
 *
 * Cria um usuário, duas cargas falsas e cadastros com o prefixo ZZTELA e os
 * remove no fim. Não toca em nenhum outro registro.
 */
import { chromium } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";

const BASE = (process.argv[2] ?? "http://localhost:3100").replace(/\/$/, "");
const PREF = "ZZTELA";
const LOGIN = "e2e-desfazer-tela";
const SENHA = "DesfazerTela!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function clonar(tabela: string, origemId: string, novoId: string, nome?: string) {
  const colunas = (
    await query<{ name: string }>(
      `select name from sys.columns
        where object_id = object_id(@p0) and is_computed = 0 and is_identity = 0
          and system_type_id <> 189 order by column_id`,
      [`dbo.${tabela}`],
    )
  ).map((coluna) => coluna.name);
  const valores = colunas.map((coluna) =>
    coluna === "id" ? "@p1" : coluna === "nome" && nome ? "@p2" : `[${coluna}]`,
  );
  await execute(
    `insert into ${tabela} (${colunas.map((coluna) => `[${coluna}]`).join(", ")})
     select ${valores.join(", ")} from ${tabela} where id = @p0`,
    [origemId, novoId, nome ?? null],
  );
}

async function carga(id: string, minutos: number) {
  await execute(
    `insert into conexos_import (id, arquivo_nome, total_linhas, status, usuario, usuario_nome)
     values (@p0, @p1, 0, 'APLICADA', @p2, 'E2E desfazer pela tela')`,
    [id, `${id}.xlsx`, LOGIN],
  );
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, usuario, usuario_nome, import_id, arquivo_nome, criado_em)
     values (@p0, '-', 'IMPORTACAO', 0, @p1, 'E2E desfazer pela tela', @p2, @p3,
             dateadd(minute, @p4, sysdatetimeoffset()))`,
    [`${id}-au`, LOGIN, id, `${id}.xlsx`, minutos],
  );
}

async function limpar() {
  await execute(`delete from conexos_audit where id like '${PREF}%'`);
  await execute(`delete from conexos_import_alteracoes where import_id like '${PREF}%'`);
  await execute(`delete from conexos_import where id like '${PREF}%'`);
  await execute(`delete from contrato_partes where id like '${PREF}%'`);
  await execute(`delete from pessoas where id like '${PREF}%'`);
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN],
  ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
}

async function main() {
  console.log(`base: ${BASE}\n`);
  await limpar();
  const pessoaBase = await queryOne<{ id: string }>(`select top 1 id from pessoas order by id`);
  const contratoBase = await queryOne<{ id: string }>(`select top 1 id from contratos order by id`);
  if (!pessoaBase || !contratoBase) {
    console.error("A base precisa ter ao menos uma pessoa e um contrato.");
    process.exitCode = 2;
    return;
  }
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  // Base recém-criada ainda não tem o perfil de sistema (ele nasce no primeiro
  // acesso): garante, pela mesma função que o sistema usa.
  await (await import("../src/lib/admin/perfil-padrao")).ensureDefaultProfile();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E desfazer pela tela', '', @p1, @p2, 'system-admin', 1, 0, 0, @p3, @p3)`,
    [nanoid(), LOGIN, await bcrypt.hash(SENHA, 12), new Date()],
  );

  // Carga ANTIGA (sem nada a apagar) e carga NOVA, que criou duas pessoas: uma
  // só dela e uma que um contrato de fora passou a usar.
  const [ANTIGA, NOVA] = [`${PREF}-antiga`, `${PREF}-nova`];
  await carga(ANTIGA, -30);
  await carga(NOVA, -10);
  const [SO_DA_CARGA, EM_USO] = [`${PREF}-p1`, `${PREF}-p2`];
  await clonar("pessoas", pessoaBase.id, SO_DA_CARGA, SO_DA_CARGA);
  await clonar("pessoas", pessoaBase.id, EM_USO, EM_USO);
  for (const id of [SO_DA_CARGA, EM_USO])
    await execute(
      `insert into conexos_import_mapa (import_id, tipo, chave, valor) values (@p0, 'pessoaNova', @p1, @p1)`,
      [NOVA, id],
    );
  await execute(
    `insert into contrato_partes (id, contrato_id, pessoa_id, papel) values (@p0, @p1, @p2, 'CONTRATADA')`,
    [`${PREF}-cp`, contratoBase.id, EM_USO],
  );

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });

    type Resposta = {
      ok: boolean;
      recusa?: string;
      pessoas: number;
      mantidos?: { produtos: number; contratos: number; pessoas: number };
    };
    const desfazer = (auditId: string): Promise<Resposta> =>
      page.evaluate(async (id) => {
        const modulo = (await import(
          /* @vite-ignore */ "/src/lib/conexos/import-actions.ts" as string
        )) as { desfazerImportacao: (arg: { data: { auditId: string } }) => Promise<unknown> };
        return (await modulo.desfazerImportacao({ data: { auditId: id } })) as never;
      }, auditId);

    console.log("1. Ordem inversa");
    const r1 = await desfazer(`${ANTIGA}-au`);
    diga(
      !r1.ok && (r1.recusa ?? "").startsWith("Só a carga mais recente pode ser desfeita"),
      "a carga antiga é recusada enquanto a mais nova não for desfeita",
      JSON.stringify(r1),
    );
    if (r1.recusa) console.log(`      recusa: ${r1.recusa}`);

    console.log("\n2. Outra importação em andamento");
    await execute(
      `insert into conexos_import (id, arquivo_nome, total_linhas, status, usuario, usuario_nome, trava_ate)
       values (@p0, 'outra.xlsx', 0, 'PRONTA', 'outro', 'Outra pessoa',
               dateadd(minute, 15, sysdatetimeoffset()))`,
      [`${PREF}-viva`],
    );
    const r2 = await desfazer(`${NOVA}-au`);
    diga(
      !r2.ok && (r2.recusa ?? "").includes("outra importação em andamento"),
      "o desfazer não começa com outra carga segurando o sistema",
      JSON.stringify(r2),
    );
    diga(
      !!(await queryOne(`select id from pessoas where id = @p0`, [SO_DA_CARGA])),
      "e nada foi apagado",
    );
    await execute(`delete from conexos_import where id = @p0`, [`${PREF}-viva`]);

    console.log("\n3. Desfazer a carga mais recente");
    const r3 = await desfazer(`${NOVA}-au`);
    diga(r3.ok, "o desfazer conclui", JSON.stringify(r3));
    diga(r3.pessoas === 1, "apagou a pessoa que era só da carga", String(r3.pessoas));
    diga(
      r3.mantidos?.pessoas === 1,
      "informa a pessoa que ficou por estar em uso",
      JSON.stringify(r3.mantidos),
    );
    diga(
      !!(await queryOne(`select id from pessoas where id = @p0`, [EM_USO])),
      "a pessoa em uso continua no cadastro",
    );
    const au = await queryOne<{ desfeito_em: Date | null; detalhes: string | null }>(
      `select desfeito_em, detalhes from conexos_audit where id = @p0`,
      [`${NOVA}-au`],
    );
    diga(!!au?.desfeito_em, "a Auditoria marca a carga como desfeita");
    diga(
      (au?.detalhes ?? "").includes("ficaram 1 pessoa(s)"),
      "e registra o que ficou",
      au?.detalhes ?? "",
    );
    diga(
      !(await queryOne(
        `select id from conexos_import where trava_ate is not null and trava_ate > sysdatetimeoffset()`,
      )),
      "a trava foi solta ao terminar",
    );

    console.log("\n4. Agora a antiga");
    const r4 = await desfazer(`${ANTIGA}-au`);
    diga(r4.ok, "desfeita a mais nova, a antiga pode ser desfeita", JSON.stringify(r4));
  } finally {
    await browser.close();
  }
}

try {
  await main();
} finally {
  await limpar().catch((erro) => console.error("limpeza falhou:", erro));
  await (await getPool()).close();
}
console.log(falhas ? `\n✗ ${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : (process.exitCode ?? 0));
