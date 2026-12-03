/**
 * Prova que a carga que ACABOU de virar APLICANDO não é tomada por órfã (1.4.4).
 *
 *   npx tsx --env-file=.env scripts/verificar-janela-aplicando.ts
 *
 * Na 1.4.3 a carga só entrava em `aplicacoesEmCurso` DEPOIS de virar
 * APLICANDO, gravar a linha da Auditoria e copiar a planilha (38,8 MB) para
 * ela. Uma requisição qualquer nesses segundos disparava a varredura, que via
 * APLICANDO sem processo, marcava ERRO_APLICACAO e desfazia a carga antes de
 * ela começar — foi a "importação interrompida" de 29/10/2026, 08:5x.
 */
import { execute, queryOne, getPool } from "../src/db/client";
import {
  reconhecerInterrompida,
  tomarAplicacao,
  soltarAplicacao,
} from "../src/lib/conexos/import-servidor";

const ID = `imp-teste-janela-${Date.now()}`;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

async function main() {
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
     values (@p0, 'janela.xlsx', 'PRONTA', 'teste', 'teste',
             dateadd(minute, 15, sysdatetimeoffset()))`,
    [ID],
  );
  try {
    const posse = await tomarAplicacao(ID);
    diga(!!posse, "toma a carga PRONTA");
    // O que a varredura faria numa requisição logo depois do clique.
    const st = await reconhecerInterrompida(ID, "APLICANDO");
    diga(st === "APLICANDO", "a varredura não a toma por órfã", st);
    const imp = await queryOne<{ status: string }>(
      `select status from conexos_import where id = @p0`,
      [ID],
    );
    diga(imp?.status === "APLICANDO", "status continua APLICANDO no banco", imp?.status);

    diga(!(await tomarAplicacao(ID)), "não toma de novo a mesma carga");
    diga(
      (await reconhecerInterrompida(ID, "APLICANDO")) === "APLICANDO",
      "a segunda tomada recusada não solta a primeira",
    );

    // Fora do Set mas com a posse viva no banco (1.4.36): é o caso da carga
    // que a OUTRA máquina aplica. Não é órfã.
    soltarAplicacao(ID);
    diga(
      (await reconhecerInterrompida(ID, "APLICANDO")) === "APLICANDO",
      "fora da memória mas com dono vivo no banco, não é órfã",
    );

    // O processo larga a carga (terminou, ou caiu antes de começar): aí sim é órfã.
    await posse?.soltar();
    diga(
      (await reconhecerInterrompida(ID, "APLICANDO")) === "ERRO_APLICACAO",
      "solta, a carga APLICANDO volta a ser reconhecida como órfã",
    );
  } finally {
    await execute(`delete from conexos_import where id = @p0`, [ID]);
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}
void main();
