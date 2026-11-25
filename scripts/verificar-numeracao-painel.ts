/**
 * O painel de Numeração dos conexos (Administração, 1.1.9), pela lógica do
 * servidor (`src/lib/conexos/numeracao.ts`):
 *
 *   SQLSERVER_DATABASE=sgconexos_teste npx tsx --env-file=.env scripts/verificar-numeracao-painel.ts
 *
 * Com conexos na base:
 *   - o diagnóstico fecha a conta (próximo = piso + 1; faixas = números ausentes);
 *   - contador À FRENTE e ATRÁS são reconhecidos, e Realinhar os corrige,
 *     registrando na Auditoria;
 *   - Reiniciar é RECUSADO.
 * Com a base VAZIA (rode numa base nova, ex. criada por `installer/db-setup.mjs`):
 *   - Reiniciar apaga os excluídos e o vínculo `conexoNovo` das cargas antigas,
 *     e o próximo número volta a ser 1.
 *
 * ⚠️ Recusa rodar na base `sgconexos` (a do dia a dia). No fim devolve o
 * contador ao que era e apaga os registros que criou.
 */
import { execute, getPool, query, queryOne } from "../src/db/client";
import {
  diagnosticarNumeracao,
  realinharContador,
  reiniciarNumeracao,
} from "../src/lib/conexos/numeracao";

if ((process.env.SQLSERVER_DATABASE ?? "sgconexos") === "sgconexos") {
  console.error("Rode numa base de teste: SQLSERVER_DATABASE=sgconexos_teste …");
  process.exit(1);
}

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : `  → ${det}`}`);
  if (!ok) falhas++;
};
const USUARIO = { login: "e2e-numeracao", nome: "Teste do painel de numeração" };

const restartEm = (proximo: number) =>
  execute(`alter sequence conexos_id_seq restart with ${proximo}`);
const auditoriasDoTeste = () =>
  query<{ detalhes: string }>(
    `select detalhes from conexos_audit where usuario = @p0 and tipo = 'NUMERACAO' order by criado_em`,
    [USUARIO.login],
  );

async function comConexos(piso: number) {
  console.log("\nBase COM conexos");
  const diagnostico = await diagnosticarNumeracao();
  diga(
    diagnostico.proximoDaImportacao === diagnostico.piso + 1,
    `próximo da importação = piso + 1 (${diagnostico.piso} + 1)`,
  );
  const [contagem] = await query<{ n: number }>(
    `select count(distinct try_convert(bigint, id)) as n from conexos
      where try_convert(bigint, id) between 1 and @p0`,
    [diagnostico.piso],
  );
  diga(
    diagnostico.totalAusentes === diagnostico.piso - Number(contagem.n),
    `faixas somam os números ausentes (${diagnostico.totalAusentes} = ${diagnostico.piso} − ${contagem.n})`,
  );
  diga(!diagnostico.podeReiniciar, "Reiniciar não é oferecido com conexos na base");

  // Contador À FRENTE.
  await restartEm(piso + 11);
  let situacao = await diagnosticarNumeracao();
  diga(
    situacao.contador === "afrente" && situacao.podeRealinhar,
    "contador à frente é reconhecido",
    situacao.contador,
  );
  const resultado = await realinharContador(USUARIO);
  situacao = await diagnosticarNumeracao();
  diga(
    resultado.de === piso + 11 &&
      resultado.para === piso + 1 &&
      situacao.contador === "alinhado" &&
      !situacao.podeRealinhar,
    `Realinhar leva o contador de ${piso + 11} para ${piso + 1}`,
    JSON.stringify({ r: resultado, contador: situacao.contador }),
  );

  // Contador ATRÁS (só se houver espaço abaixo do piso).
  if (piso > 3) {
    await restartEm(piso - 2);
    situacao = await diagnosticarNumeracao();
    diga(
      situacao.contador === "atras" &&
        situacao.conferencias.some((conferencia) => conferencia.nivel === "erro"),
      "contador atrás vira conferência de ERRO",
      situacao.contador,
    );
    await realinharContador(USUARIO);
    situacao = await diagnosticarNumeracao();
    diga(situacao.contador === "alinhado", "Realinhar corrige o contador atrás");
  }

  const aud = await auditoriasDoTeste();
  diga(
    aud.length >= 1 &&
      aud.every((auditoria) => auditoria.detalhes.startsWith("Numeração: contador realinhado")),
    `cada Realinhar ficou na Auditoria (${aud.length})`,
    JSON.stringify(aud),
  );

  let recusou = "";
  try {
    await reiniciarNumeracao(USUARIO);
  } catch (erro) {
    recusou = erro instanceof Error ? erro.message : String(erro);
  }
  diga(/base tem conexos/.test(recusou), "Reiniciar é RECUSADO com conexos na base", recusou);
}

async function baseVazia() {
  console.log("\nBase VAZIA");
  // Um passado para apagar: dois excluídos, um vínculo de carga antiga e o
  // contador lá na frente.
  await execute(
    `insert into conexos_excluidos (id, id_numerico, usuario, motivo)
     values (N'900001', 900001, N'e2e', N'EXCLUSAO'), (N'900002', 900002, N'e2e', N'REGERACAO')`,
  );
  await execute(`insert into conexos_import (id, usuario, status, criado_em)
                 values (N'imp-e2e-numeracao', N'e2e', N'APLICADA', sysdatetimeoffset())`).catch(
    () => {},
  );
  await execute(
    `insert into conexos_import_mapa (import_id, tipo, chave, valor)
     values (N'imp-e2e-numeracao', N'conexoNovo', N'1', N'900003'),
            (N'imp-e2e-numeracao', N'produtoNovo', N'p', N'prod-e2e')`,
  );
  await restartEm(900004);
  let diagnostico = await diagnosticarNumeracao();
  diga(
    diagnostico.conexos === 0 &&
      diagnostico.podeReiniciar &&
      diagnostico.proximoDaImportacao === 900003,
    "base vazia: Reiniciar é oferecido e o próximo seria 900.003",
    JSON.stringify({
      c: diagnostico.conexos,
      p: diagnostico.podeReiniciar,
      prox: diagnostico.proximoDaImportacao,
    }),
  );

  const resultado = await reiniciarNumeracao(USUARIO);
  diagnostico = await diagnosticarNumeracao();
  const [mapa] = await query<{ conexo: number; outros: number }>(
    `select sum(case when tipo = 'conexoNovo' then 1 else 0 end) as conexo,
            sum(case when tipo <> 'conexoNovo' then 1 else 0 end) as outros
       from conexos_import_mapa where import_id = N'imp-e2e-numeracao'`,
  );
  diga(
    resultado.excluidosApagados === 2 && diagnostico.excluidos === 0,
    "os excluídos foram liberados",
    JSON.stringify(resultado),
  );
  diga(
    Number(mapa?.conexo ?? 0) === 0 && Number(mapa?.outros ?? 0) === 1,
    "o vínculo conexoNovo saiu; o de produto ficou (o Desfazer da carga continua valendo para ele)",
    JSON.stringify(mapa),
  );
  diga(
    diagnostico.proximoDaImportacao === 1 &&
      diagnostico.proximoDoContador === 1 &&
      diagnostico.contador === "alinhado",
    "o próximo número é 1, na importação e no contador",
    JSON.stringify({ i: diagnostico.proximoDaImportacao, c: diagnostico.proximoDoContador }),
  );
  const aud = await auditoriasDoTeste();
  diga(
    aud.some((auditoria) => auditoria.detalhes.startsWith("Numeração reiniciada do 1")),
    "o Reiniciar ficou na Auditoria",
  );

  await execute(`delete from conexos_import_mapa where import_id = N'imp-e2e-numeracao'`);
  await execute(`delete from conexos_import where id = N'imp-e2e-numeracao'`).catch(() => {});
}

async function main() {
  const base = await queryOne<{ n: number }>(`select count(*) as n from conexos`);
  const [seq] = await query<{ atual: unknown; usado: unknown }>(
    `select convert(bigint, current_value) as atual, convert(bigint, last_used_value) as usado
       from sys.sequences where name = 'conexos_id_seq'`,
  );
  const proximoAntes = seq.usado === null ? Number(seq.atual) : Number(seq.usado) + 1;
  console.log(
    `Base ${process.env.SQLSERVER_DATABASE}: ${Number(base?.n ?? 0)} conexos; contador em ${proximoAntes}.`,
  );
  try {
    if (Number(base?.n ?? 0) > 0) {
      const diagnostico = await diagnosticarNumeracao();
      await comConexos(diagnostico.piso);
    } else {
      await baseVazia();
    }
  } finally {
    await restartEm(proximoAntes).catch((erro) => console.log("  ! contador não devolvido", erro));
    await execute(`delete from conexos_audit where usuario = @p0 and tipo = 'NUMERACAO'`, [
      USUARIO.login,
    ]).catch(() => {});
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
