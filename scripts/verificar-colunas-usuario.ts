/**
 * Confere a promoção das colunas de usuário de preferência para schema.
 *
 *   npx tsx --env-file=.env scripts/verificar-colunas-usuario.ts
 *
 * O que importa checar: nenhuma definição se perdeu na migração, o nome técnico
 * ficou único, e os dados já gravados em `conexos.custom_fields` continuam
 * casando com alguma coluna — se um nome não casar, existe dado no banco que
 * ninguém consegue mais ler.
 */
import { query, getPool } from "../src/db/client";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function main() {
  console.log("=== colunas na tabela (schema compartilhado) ===");
  const cols = await query<{
    nome_tecnico: string;
    rotulo: string;
    tipo: string;
    entidade: string;
    criado_por: string | null;
  }>(
    `select nome_tecnico, rotulo, tipo, entidade, criado_por
       from conexos_colunas_usuario order by nome_tecnico`,
  );
  cols.forEach((coluna) =>
    console.log(`  ${coluna.nome_tecnico.padEnd(56)} ${coluna.tipo.padEnd(9)} ${coluna.rotulo}`),
  );

  console.log("\n=== conferências ===");

  // Toda definição que existia em alguma preferência tem de existir na tabela.
  const naPref = await query<{ nome: string }>(
    `select distinct j.technicalName as nome
       from user_preferences up
       cross apply openjson(up.value, '$.custom') with (technicalName nvarchar(150) '$.technicalName') j
      where up.[key] = 'conexos:columns-config:v1'
        and isjson(up.value) = 1
        and j.technicalName is not null and j.technicalName <> ''`,
  );
  const naTabela = new Set(cols.map((coluna) => coluna.nome_tecnico.toLowerCase()));
  const perdidas = naPref.filter((preferencia) => !naTabela.has(preferencia.nome.toLowerCase()));
  diga(
    perdidas.length === 0,
    `todas as ${naPref.length} definições das preferências estão na tabela`,
    perdidas.map((preferencia) => preferencia.nome).join(", "),
  );

  const [dup] = await query<{ n: number }>(
    `select count(*) as n from (
       select nome_tecnico from conexos_colunas_usuario
        group by nome_tecnico having count(*) > 1) d`,
  );
  diga(dup.n === 0, "nome técnico é único", `${dup.n} repetidos`);

  const invalidos = cols.filter((coluna) => !/^[a-z0-9_]+$/i.test(coluna.nome_tecnico));
  diga(
    invalidos.length === 0,
    "todo nome técnico casa ^[a-z0-9_]+$ (vira caminho JSON literal)",
    invalidos.map((coluna) => coluna.nome_tecnico).join(", "),
  );

  // Dado gravado sem coluna que o explique = dado ilegível.
  const chaves = await query<{ chave: string; n: number }>(
    `select j.[key] as chave, count(*) as n
       from conexos c
       cross apply openjson(c.custom_fields) j
      where c.custom_fields is not null and c.custom_fields <> '{}' and isjson(c.custom_fields) = 1
      group by j.[key]`,
  );
  console.log(`\n  chaves presentes em conexos.custom_fields: ${chaves.length}`);
  chaves.forEach((ocorrencia) =>
    console.log(`    ${ocorrencia.chave.padEnd(56)} ${ocorrencia.n} conexo(s)`),
  );
  const orfas = chaves.filter((ocorrencia) => !naTabela.has(ocorrencia.chave.toLowerCase()));
  diga(
    orfas.length === 0,
    "toda chave gravada tem coluna que a explique",
    orfas.map((orfa) => `${orfa.chave} (${orfa.n} conexos)`).join(", "),
  );

  // A importação lê o tipo por aqui. Se voltar vazio, toda célula `cf:` cai no
  // tratamento de texto e a data volta a ser gravada como serial do Excel.
  const { tiposDeColunasDeUsuario } = await import("../src/lib/conexos/import-conexos");
  const tipos = await tiposDeColunasDeUsuario();
  console.log(`\n  tipos que a importação enxerga: ${Object.keys(tipos).length}`);
  for (const [nome, tipo] of Object.entries(tipos)) console.log(`    ${nome.padEnd(56)} ${tipo}`);
  diga(
    Object.keys(tipos).length === cols.length,
    "a importação enxerga todas as colunas da tabela",
    `${Object.keys(tipos).length} de ${cols.length}`,
  );
  const data = cols.find((coluna) => coluna.tipo === "data");
  if (data) {
    diga(
      tipos[data.nome_tecnico] === "data",
      `coluna de DATA chega como data à importação (${data.nome_tecnico})`,
      String(tipos[data.nome_tecnico]),
    );
  }

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  await getPool().then((pool) => pool.close());
  process.exit(ok ? 0 : 1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
