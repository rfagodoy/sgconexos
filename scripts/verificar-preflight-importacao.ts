/**
 * A carga ruim para ANTES de gravar cadastro?
 *
 *   npx tsx --env-file=.env scripts/verificar-preflight-importacao.ts
 *
 * F6.2 da auditoria: as fases commitam uma a uma, então um erro descoberto tarde
 * custa tudo o que já entrou. A fase de produtos (a mais cara) rodava inteira
 * antes de a de conexos descobrir que nenhuma linha podia virar conexo.
 *
 * O teste monta uma planilha a partir do modelo em branco com a coluna Origem
 * inutilizada — nenhuma linha pode virar conexo — e confere que a importação
 * recusa sem ter criado pessoa, contrato ou produto nenhum.
 */
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { query, execute, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import {
  buildConexosWorkbook,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";

/**
 * A planilha é montada aqui, a partir do modelo em branco do próprio sistema.
 * Até a 1.1.13 ela vinha de um Gabarito no OneDrive do Rafael, e o teste
 * deixou de rodar quando o arquivo mudou de lugar.
 */
const DESTINO = join(tmpdir(), "zztest-preflight.xlsx");
const PREFIXO = "ZZTEST-preflight";
const LINHAS = 30;

const COLUNAS: ExportCol[] = [
  ["id", "ID"],
  ["produto", "Obra"],
  ["tipoObra", "Tipo de obra"],
  ["participante", "Participante"],
  ["funcao", "Função"],
  ["origemDespesa", "Origem da Despesa"],
].map(([id, header]) => ({ id, header, getValue: () => "", type: "text", editable: true }));

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function contagens() {
  const [contagem] = await query<{
    pessoas: number;
    contratos: number;
    produtos: number;
    conexos: number;
  }>(
    `select (select count(*) from pessoas) as pessoas,
            (select count(*) from contratos) as contratos,
            (select count(*) from produtos) as produtos,
            (select count(*) from conexos) as conexos`,
  );
  return contagem;
}

/** O staging não cai em cascata com a carga. */
async function apagarCarga(id: string) {
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_mapa",
    "conexos_import_pendencias",
  ]) {
    await execute(`delete from ${tabela} where import_id = @p0`, [id]);
  }
  await execute(`delete from conexos_import where id = @p0`, [id]);
}

async function montar(quebrarOrigem: boolean) {
  const wb = await buildConexosWorkbook([], COLUNAS, "modelo");
  const ws = wb.getWorksheet("Conexos")!;
  for (let i = 0; i < LINHAS; i++) {
    ws.getRow(3 + i).values = [
      "",
      `${PREFIXO} Obra ${i % 3}`,
      "Novela",
      `${PREFIXO} Pessoa ${i % 7}`,
      "Ator",
      quebrarOrigem ? "Coisa Nenhuma" : i % 2 ? "Venda" : "Reexibição",
    ];
  }
  await writeFile(DESTINO, Buffer.from(await escreverWorkbook(wb)));
}

async function main() {
  console.log("=== carga com Origem inutilizada ===\n");
  await montar(true);

  const antes = await contagens();
  const importId = `imp-teste-${Date.now().toString(36)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'zztest-preflight.xlsx', 'LENDO', 'verificacao', 'verificar-preflight-importacao')`,
    [importId],
  );

  const leitura = await lerPlanilhaParaStaging(DESTINO, importId);
  diga(!leitura.erro, "planilha foi lida para o staging", leitura.erro ?? "");

  const pf = await verificarAntesDeAplicar(importId);
  console.log(`  linhas: ${pf.linhas}   aptas a virar conexo: ${pf.aptas}`);
  pf.origensInvalidas.forEach((origem) =>
    console.log(`    origem inválida: "${origem.rotulo}" (${origem.linhas})`),
  );

  diga(pf.bloqueios.length > 0, "conferência BLOQUEOU a carga", "nenhum bloqueio");
  if (pf.bloqueios.length) console.log(`    motivo: ${pf.bloqueios[0]}`);

  const depois = await contagens();
  diga(
    depois.pessoas === antes.pessoas &&
      depois.contratos === antes.contratos &&
      depois.produtos === antes.produtos &&
      depois.conexos === antes.conexos,
    "nenhum cadastro foi criado",
    `pessoas ${antes.pessoas}→${depois.pessoas}, contratos ${antes.contratos}→${depois.contratos}, produtos ${antes.produtos}→${depois.produtos}`,
  );

  await apagarCarga(importId);

  console.log("\n=== a mesma carga, com Origem válida, NÃO é bloqueada ===\n");
  await montar(false);
  const id2 = `imp-teste-${Date.now().toString(36)}b`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'zztest-preflight.xlsx', 'LENDO', 'verificacao', 'verificar-preflight-importacao')`,
    [id2],
  );
  await lerPlanilhaParaStaging(DESTINO, id2);
  const pf2 = await verificarAntesDeAplicar(id2);
  console.log(`  linhas: ${pf2.linhas}   aptas: ${pf2.aptas}`);
  diga(pf2.bloqueios.length === 0, "carga boa passa sem bloqueio", pf2.bloqueios.join(" "));
  await apagarCarga(id2);

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  await getPool().then((pool) => pool.close());
  process.exit(ok ? 0 : 1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
