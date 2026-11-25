/**
 * O mapa campo→coluna de `updateContratoFields` bate com a tabela?
 *
 *   npx tsx --env-file=.env scripts/verificar-mapa-contrato.ts
 *
 * `updateContratoFields` monta o UPDATE a partir de `CONTRATO_DB_COL`. Um nome
 * de coluna errado ali não quebra a compilação: o campo simplesmente não é
 * gravado, ou o UPDATE falha em runtime. Como esse mapa é a whitelist que
 * também impede o cliente escolher a coluna, ele precisa ser conferido contra o
 * schema — e é isto que este script faz.
 *
 * Confere ainda que todo campo que a tela de Conexos edita no contrato existe no
 * mapa: um campo de fora seria ignorado em silêncio.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { query, getPool } from "../src/db/client";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function main() {
  const src = readFileSync(join(process.cwd(), "src/lib/contratos/actions.ts"), "utf8");
  const bloco = src.slice(src.indexOf("const CONTRATO_DB_COL"));
  const mapa = new Map<string, string>();
  for (const achado of bloco.slice(0, bloco.indexOf("};")).matchAll(/(\w+):\s*"([\w_]+)"/g)) {
    mapa.set(achado[1], achado[2]);
  }
  console.log(`campos no mapa: ${mapa.size}\n`);

  const cols = new Set(
    (
      await query<{ nome: string }>(
        `select name as nome from sys.columns where object_id = object_id('dbo.contratos')`,
      )
    ).map((coluna) => coluna.nome.toLowerCase()),
  );

  const inexistentes = [...mapa.entries()].filter(([, col]) => !cols.has(col.toLowerCase()));
  diga(
    inexistentes.length === 0,
    "toda coluna do mapa existe em `contratos`",
    inexistentes.map(([campo, coluna]) => `${campo} → ${coluna}`).join(", "),
  );

  // Campos que a tela manda para o contrato, extraídos das chamadas a
  // `patchContrato(..., { campo: ... })`.
  const tela = readFileSync(join(process.cwd(), "src/routes/_app.conexos.tsx"), "utf8");
  const usados = new Set<string>();
  for (const chamada of tela.matchAll(/patchContrato\([^,]+,\s*\{([^}]*)\}/g)) {
    for (const achado of chamada[1].matchAll(/(\w+)\s*:/g)) usados.add(achado[1]);
  }
  console.log(`\ncampos que a tela grava no contrato: ${usados.size}`);
  const foraDoMapa = [...usados].filter((campo) => !mapa.has(campo));
  diga(
    foraDoMapa.length === 0,
    "todo campo que a tela grava está no mapa (senão seria ignorado em silêncio)",
    foraDoMapa.join(", "),
  );
  [...usados]
    .sort()
    .forEach((campo) => console.log(`    ${campo.padEnd(36)} → ${mapa.get(campo) ?? "AUSENTE"}`));

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  await getPool().then((pool) => pool.close());
  process.exit(ok ? 0 : 1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
