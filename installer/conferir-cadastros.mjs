/**
 * Confere que os CADASTROS BÁSICOS chegaram ao banco — Node puro, para rodar
 * no servidor do cliente com o `node.exe` do pacote.
 *
 *   node conferir-cadastros.mjs
 *
 * Existe porque "serviço no ar" e "/health respondendo" NÃO provam que o
 * sistema está usável: uma base sem os cadastros sobe verde e só quebra quando
 * alguém tenta lançar um conexo. Pior, uma função sem `extra.considerar` faz o
 * RF007 calcular errado SEM dar erro — é isto que a checagem final pega.
 *
 * Sai com código 1 se algo estiver faltando, para servir em script.
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sql = require("mssql");

for (const cand of [join(aqui, ".env"), join(aqui, "..", ".env")]) {
  if (!existsSync(cand)) continue;
  for (const linha of readFileSync(cand, "utf8").split("\n")) {
    const conteudo = linha.trim();
    if (!conteudo || conteudo.startsWith("#")) continue;
    const i = conteudo.indexOf("=");
    if (i === -1) continue;
    const chave = conteudo.slice(0, i).trim();
    let valor = conteudo.slice(i + 1).trim();
    if (valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1);
    if (!(chave in process.env)) process.env[chave] = valor;
  }
  break;
}

// Quantos itens cada lista deve ter no mínimo. `orcamento` fica de fora: nasce
// vazio de propósito, porque depende do plano de contas do cliente.
const ESPERADO = {
  tipos_solicitacao: 2,
  situacoes_pagamento: 8,
  origem_despesa: 2,
  tipos_obra: 2,
  funcoes: 8,
  paises: 10,
  moedas: 4,
  indices_reajuste: 2,
};

const pool = await new sql.ConnectionPool({
  server: process.env.SQLSERVER_HOST || "localhost",
  port: process.env.SQLSERVER_PORT ? Number(process.env.SQLSERVER_PORT) : 1433,
  user: process.env.SQLSERVER_USER,
  password: process.env.SQLSERVER_PASSWORD,
  database: process.env.SQLSERVER_DATABASE,
  options: {
    encrypt: process.env.SQLSERVER_ENCRYPT ? process.env.SQLSERVER_ENCRYPT !== "false" : true,
    // 1.4.28: sem a chave, o certificado é validado (igual ao db-setup.mjs).
    trustServerCertificate:
      String(process.env.SQLSERVER_TRUST_CERT).trim().toLowerCase() === "true",
    ...(process.env.SQLSERVER_INSTANCE ? { instanceName: process.env.SQLSERVER_INSTANCE } : {}),
  },
}).connect();

let falhas = 0;
console.log("\n=== Cadastros básicos ===\n");
for (const [tabela, minimo] of Object.entries(ESPERADO)) {
  const resultado = await pool.request().query(`select count(*) as n from ${tabela}`);
  const quantidade = resultado.recordset[0].n;
  const ok = quantidade >= minimo;
  if (!ok) falhas++;
  console.log(
    `  [${ok ? "OK" : "FALHA"}] ${tabela.padEnd(20)} ${String(quantidade).padStart(3)} (mínimo ${minimo})`,
  );
}

// A checagem que realmente importa: função sem classificação de cálculo.
const semClass = await pool.request().query(
  `select nome from funcoes
    where status = 'ATIVO'
      and (extra is null or json_value(extra, '$.considerar') is null)`,
);
if (semClass.recordset.length) {
  falhas++;
  console.log(
    `\n  [FALHA] ${semClass.recordset.length} função(ões) ATIVA(s) sem classificação de cálculo:`,
  );
  for (const funcao of semClass.recordset) console.log(`            - ${funcao.nome}`);
  console.log("          Isso faz o RF007 calcular errado sem exibir erro.");
  console.log("          Corrija em Cadastros → Funções, definindo a classificação.");
} else {
  console.log("\n  [OK]    todas as funções ativas têm classificação de cálculo");
}

await pool.close();
console.log(
  falhas === 0 ? "\n=== Cadastros OK ===\n" : `\n=== ${falhas} problema(s) — ver acima ===\n`,
);
process.exit(falhas === 0 ? 0 : 1);
