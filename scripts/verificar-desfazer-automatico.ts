/**
 * Prova que a carga que caiu no meio é desfeita sozinha e solta a trava (1.4.3).
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-automatico.ts
 *
 * Simula o que sobrou da carga de 29/10/2026 no cliente: status APLICANDO,
 * trava sem fim, linha da Auditoria "em andamento", um cadastro criado pela
 * carga (um país, no mapa `lookupNovo`) — e nenhum processo aplicando.
 */
import { execute, queryOne, getPool } from "../src/db/client";
import { varrerCargasPresas, DESFEITA_POR_NOME } from "../src/lib/conexos/import-recuperacao";
import { seNinguemDesfaz, estaSendoDesfeita } from "../src/lib/conexos/import-desfazer";

const SUFIXO = Date.now().toString(36);
const ID = `imp-teste-auto-${SUFIXO}`;
const AUDIT = `au-teste-auto-${SUFIXO}`;
const PAIS = `pais-teste-auto-${SUFIXO}`;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

async function esperar(cond: () => Promise<boolean>, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await cond()) return true;
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
  return false;
}

async function main() {
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
     values (@p0, 'presa.xlsx', 'APLICANDO', 'teste', 'teste', '9999-12-31T00:00:00.000Z')`,
    [ID],
  );
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, detalhes, criado_em, usuario,
       usuario_nome, tipo, arquivo_nome, erros, avisos, import_id)
     values (@p0, '', 'IMPORTACAO', 0, 'Importação em andamento — planilha "presa.xlsx"',
       sysdatetimeoffset(), 'teste', 'teste', 'IMPORTACAO', 'presa.xlsx', 0, 0, @p1)`,
    [AUDIT, ID],
  );
  await execute(`insert into paises (id, codigo, nome) values (@p0, @p0, @p0)`, [PAIS]);
  await execute(
    `insert into conexos_import_mapa (import_id, tipo, chave, valor)
     values (@p0, 'lookupNovo', @p1, 'paises')`,
    [ID, PAIS],
  );
  try {
    // A guarda: enquanto um desfazer roda, outro não entra. Desde a 1.4.36 é
    // a posse no banco (`dono`/`vivo_ate`), que vale para as duas máquinas.
    let dentro = false;
    await seNinguemDesfaz(ID, async () => {
      dentro = await estaSendoDesfeita(ID);
      const segundo = await seNinguemDesfaz(ID, async () => "entrou");
      diga(segundo === undefined, "segundo desfazer da mesma carga é recusado", String(segundo));
    });
    diga(dentro && !(await estaSendoDesfeita(ID)), "a guarda solta ao terminar");
    // A posse de outra máquina, viva, também barra; vencida, não.
    await execute(
      `update conexos_import
          set dono = N'outra-maquina:1:xxxxxx', vivo_ate = dateadd(minute, 30, sysdatetimeoffset())
        where id = @p0`,
      [ID],
    );
    const daOutra = await seNinguemDesfaz(ID, async () => "entrou");
    diga(daOutra === undefined, "com a posse viva de outra máquina, não entra", String(daOutra));
    await execute(
      `update conexos_import set vivo_ate = dateadd(second, -1, sysdatetimeoffset()) where id = @p0`,
      [ID],
    );
    const vencida = await seNinguemDesfaz(ID, async () => "entrou");
    diga(vencida === "entrou", "com a posse da outra vencida, entra", String(vencida));
    diga(
      !(await queryOne(`select 1 as x from conexos_import where id = @p0 and dono is not null`, [
        ID,
      ])),
      "e devolve a posse no fim",
    );

    varrerCargasPresas();
    // O fim do desfazer é o carimbo na Auditoria, gravado depois do cabeçalho sair.
    await esperar(
      async () =>
        !!(await queryOne(
          `select 1 as x from conexos_audit where id = @p0 and desfeito_em is not null`,
          [AUDIT],
        )),
      120_000,
    );
    const sumiu = !(await queryOne(`select 1 as x from conexos_import where id = @p0`, [ID]));
    diga(sumiu, "a varredura desfaz a carga e solta a trava (cabeçalho apagado)");
    const pais = await queryOne(`select 1 as x from paises where id = @p0`, [PAIS]);
    diga(!pais, "o cadastro criado pela carga saiu");
    const au = await queryOne<{ detalhes: string; desfeito_em: Date | null; nome: string | null }>(
      `select detalhes, desfeito_em, desfeito_por_nome as nome from conexos_audit where id = @p0`,
      [AUDIT],
    );
    diga(!!au?.desfeito_em, "Auditoria marcada como desfeita", String(au?.desfeito_em));
    diga(au?.nome === DESFEITA_POR_NOME, "desfeita por SGConexos (automático)", String(au?.nome));
    diga(
      /^Importação INTERROMPIDA: .*desfaz sozinho.* — planilha "presa.xlsx"$/.test(
        au?.detalhes ?? "",
      ),
      "Auditoria diz que o sistema desfaz sozinho",
      au?.detalhes,
    );
  } finally {
    await execute(`delete from conexos_audit where id = @p0`, [AUDIT]);
    await execute(`delete from conexos_import where id = @p0`, [ID]);
    await execute(`delete from paises where id = @p0`, [PAIS]);
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}
void main();
