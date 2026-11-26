/**
 * Prova o Zerar os dados da carga (1.4.7) de ponta a ponta, num banco de TESTE:
 *
 *   SQLSERVER_DATABASE=sgconexos_teste npx tsx --env-file=.env scripts/verificar-zerar-carga.ts
 *
 * APAGA os dados da carga do banco apontado. Por isso recusa rodar se o nome do
 * banco não terminar em `_teste` — faça uma cópia do banco de desenvolvimento.
 *
 * Confere: o backup é feito; as 14 tabelas da carga ficam vazias e os cadastros
 * de apoio, intactos; um segundo clique durante a execução é recusado; a
 * importação fica travada enquanto roda; depois de concluída, não roda de novo.
 */
import { execute, getPool, queryOne } from "../src/db/client";
import { estadoZeragem, iniciarZeragem, recuperarZeragem } from "../src/lib/admin/zerar-carga";

const banco = process.env.SQLSERVER_DATABASE ?? "";
if (!banco.endsWith("_teste")) {
  console.error(`Recusado: o banco "${banco}" não termina em _teste. Este script APAGA dados.`);
  process.exit(1);
}

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const contar = async (tabela: string) =>
  Number((await queryOne<{ n: number }>(`select count(*) as n from ${tabela}`))?.n ?? 0);

// Recomeça a prova: a tarefa de uma rodada anterior não pode decidir esta.
await execute(`delete from tarefas_avulsas`);
const apoio = ["funcoes", "paises", "moedas", "orcamento", "managed_users", "visoes_sistema"];
const apoioAntes = await Promise.all(apoio.map(contar));

const usuario = { login: "verificacao", nome: "Verificação" };
const antes = await estadoZeragem();
diga(antes.status === "NUNCA", "começa sem registro de zeragem", antes.status);
diga(
  antes.contagens.some((contagem) => contagem.linhas > 0),
  "há dados da carga para apagar",
);

await iniciarZeragem(usuario);
let recusado = "";
try {
  await iniciarZeragem(usuario);
} catch (erro) {
  recusado = (erro as Error).message;
}
diga(/andamento/.test(recusado), "segundo clique durante a execução é recusado", recusado);
const travada = await queryOne<{ n: number }>(
  `select count(*) as n from tarefas_avulsas where status = N'EXECUTANDO'`,
);
diga(Number(travada?.n) === 1, "a importação vê a zeragem em andamento");

let estado = await estadoZeragem();
while (estado.status === "EXECUTANDO") {
  await new Promise((resolver) => setTimeout(resolver, 300));
  estado = await estadoZeragem();
}
diga(estado.status === "CONCLUIDA", "termina CONCLUIDA", `${estado.status} ${estado.erro ?? ""}`);
diga(
  !!estado.backup?.includes("_antes-de-zerar-carga_"),
  "registra o arquivo de backup",
  String(estado.backup),
);
const bak = await queryOne<{ n: number }>(
  `select count(*) as n from msdb.dbo.backupset
    where database_name = @p0 and is_copy_only = 1 and backup_start_date > dateadd(minute, -10, getdate())`,
  [banco],
);
diga(Number(bak?.n) >= 1, "o backup existe no histórico do SQL Server");
const restam = estado.contagens
  .filter((contagem) => contagem.linhas > 0)
  .map((contagem) => contagem.tabela);
diga(restam.length === 0, "as tabelas da carga ficam vazias", restam.join(", "));
const apoioDepois = await Promise.all(apoio.map(contar));
diga(
  apoio.every((_, i) => apoioAntes[i] === apoioDepois[i]),
  "os cadastros de apoio ficam intactos",
  apoio.map((tabela, i) => `${tabela} ${apoioAntes[i]}→${apoioDepois[i]}`).join(", "),
);

let deNovo = "";
try {
  await iniciarZeragem(usuario);
} catch (err) {
  deNovo = (err as Error).message;
}
diga(/já foram zerados/.test(deNovo), "depois de concluída, não roda de novo", deNovo);

// Servidor que morreu no meio: o próximo processo marca FALHOU e o botão volta.
await execute(
  `update tarefas_avulsas set status = N'EXECUTANDO', processo = N'processo-que-morreu'`,
);
await recuperarZeragem();
const rec = await estadoZeragem();
diga(rec.status === "FALHOU", "execução órfã de outro processo vira FALHOU", rec.status);
await iniciarZeragem(usuario);
let r2 = await estadoZeragem();
while (r2.status === "EXECUTANDO") {
  await new Promise((resolver) => setTimeout(resolver, 300));
  r2 = await estadoZeragem();
}
diga(
  r2.status === "CONCLUIDA",
  "depois de FALHOU, zerar de novo conclui",
  `${r2.status} ${r2.erro ?? ""}`,
);

await (await getPool()).close();
console.log(falhas ? `\n✗ ${falhas} falha(s).` : "\n✓ zerar os dados da carga em dia.");
process.exit(falhas ? 1 : 0);
