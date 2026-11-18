/**
 * Prova que uma carga APLICANDO sem processo vira interrompida (1.4.2).
 *
 *   npx tsx --env-file=.env scripts/verificar-aplicacao-orfa.ts
 *
 * Simula o que sobrou da carga de 26/10/2026 no cliente: status APLICANDO,
 * trava sem fim e a linha da Auditoria ainda "em andamento" — e nenhum
 * processo aplicando.
 */
import { execute, queryOne, getPool } from "../src/db/client";
import { reconhecerInterrompida } from "../src/lib/conexos/import-servidor";

const ID = `imp-teste-orfa-${Date.now()}`;
const AUDIT = `au-teste-orfa-${Date.now()}`;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

async function main() {
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
     values (@p0, 'orfa.xlsx', 'APLICANDO', 'teste', 'teste', '9999-12-31T00:00:00.000Z')`,
    [ID],
  );
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, detalhes, criado_em, usuario,
       usuario_nome, tipo, arquivo_nome, erros, avisos, import_id)
     values (@p0, '', 'IMPORTACAO', 0, 'Importação em andamento — planilha "orfa.xlsx"',
       sysdatetimeoffset(), 'teste', 'teste', 'IMPORTACAO', 'orfa.xlsx', 0, 0, @p1)`,
    [AUDIT, ID],
  );
  try {
    const st = await reconhecerInterrompida(ID, "APLICANDO");
    diga(st === "ERRO_APLICACAO", "devolve ERRO_APLICACAO", st);
    const imp = await queryOne<{ status: string; mensagem: string; trava_ate: Date }>(
      `select status, mensagem, trava_ate from conexos_import where id = @p0`,
      [ID],
    );
    diga(imp?.status === "ERRO_APLICACAO", "status gravado no banco", imp?.status);
    diga(!!imp?.mensagem, "mensagem gravada", String(imp?.mensagem));
    diga(
      new Date(imp!.trava_ate).getFullYear() === 9999,
      "trava continua sem fim (dado parcial protegido)",
      String(imp?.trava_ate),
    );
    const au = await queryOne<{ detalhes: string }>(
      `select detalhes from conexos_audit where id = @p0`,
      [AUDIT],
    );
    diga(
      /^Importação INTERROMPIDA: .*desfaz sozinho.* — planilha "orfa.xlsx"$/.test(
        au?.detalhes ?? "",
      ),
      "Auditoria deixa de dizer 'em andamento'",
      au?.detalhes,
    );
    diga(
      (await reconhecerInterrompida(ID, "ERRO_APLICACAO")) === "ERRO_APLICACAO",
      "não mexe em quem não está APLICANDO",
    );
  } finally {
    await execute(`delete from conexos_audit where id = @p0`, [AUDIT]);
    await execute(`delete from conexos_import where id = @p0`, [ID]);
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}
void main();
