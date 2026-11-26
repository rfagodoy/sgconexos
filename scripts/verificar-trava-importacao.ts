/**
 * Prova que só UMA importação roda por vez (migração 016).
 *
 *   npx tsx --env-file=.env scripts/verificar-trava-importacao.ts
 *
 * O teste que importa é o da CORRIDA: dois envios disparados ao mesmo tempo,
 * sem esperar um pelo outro. É exatamente o caso que um "consultar e depois
 * inserir" deixaria passar, e é por isso que a aquisição é um INSERT
 * condicional numa instrução só.
 *
 * Usa o mesmo SQL da aplicação, não uma aproximação: se a instrução mudar lá e
 * não aqui, este script passa a mentir — por isso o SQL é montado a partir das
 * MESMAS constantes exportadas por `import-actions`.
 */
import { execute, query, getPool } from "../src/db/client";
import { TRAVA_MINUTOS, SQL_RETOMAR_TRAVA } from "../src/lib/conexos/import-servidor";
import { cancelarCarga, terminarCancelamentosPendentes } from "../src/lib/conexos/import-cancelar";

const TRAVA_SEM_FIM = "9999-12-31T00:00:00.000Z";
const PREFIXO = "imp-teste-trava-";

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

/** A MESMA aquisição de `enviarPlanilhaImportacao` e do CLI. */
async function tomar(id: string, quem: string, minutos = TRAVA_MINUTOS): Promise<boolean> {
  const inseridas = await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
     select @p0, 'teste.xlsx', 'LENDO', @p1, @p1,
            dateadd(minute, ${minutos}, sysdatetimeoffset())
      where not exists (
            select 1 from conexos_import with (updlock, holdlock)
             where trava_ate is not null and trava_ate > sysdatetimeoffset())`,
    [id, quem],
  );
  return inseridas > 0;
}

const quemTrava = async () =>
  (
    await query<{ id: string; usuario_nome: string; status: string }>(
      `select top (1) id, usuario_nome, status from conexos_import
        where trava_ate is not null and trava_ate > sysdatetimeoffset()
        order by criado_em desc`,
    )
  )[0];

const limpar = () => execute(`delete from conexos_import where id like '${PREFIXO}%'`);

await limpar();
const preexistente = await quemTrava();
if (preexistente) {
  console.error(
    `\nABORTADO: já há uma trava viva nesta base (${preexistente.id}, ${preexistente.status}). ` +
      `Libere antes de rodar o teste.`,
  );
  await (await getPool()).close();
  process.exit(1);
}

console.log("TRAVA DE IMPORTAÇÃO\n");

// ── 1. A corrida ────────────────────────────────────────────────────────────
{
  const ids = Array.from({ length: 8 }, (_, i) => `${PREFIXO}corrida-${i}`);
  // Sem await no meio: as oito saem juntas.
  const resultados = await Promise.all(ids.map((id, i) => tomar(id, `Usuário ${i}`)));
  const ganhadores = resultados.filter(Boolean).length;
  diga(ganhadores === 1, `8 envios simultâneos, 1 vencedor`, `${ganhadores} passaram`);

  const linhas = await query<{ n: number }>(
    `select count(*) as n from conexos_import where id like '${PREFIXO}corrida-%'`,
  );
  diga(linhas[0].n === 1, "só uma carga foi criada (as demais nem entraram)", `${linhas[0].n}`);
}

// ── 2. O segundo é recusado, e dá para dizer de quem é a trava ──────────────
{
  const dono = await quemTrava();
  diga(!!dono?.usuario_nome, "a trava diz QUEM a segura", JSON.stringify(dono));
  const passou = await tomar(`${PREFIXO}depois`, "Fulano");
  diga(!passou, "um envio posterior também é recusado");
}

// ── 3. Soltar libera ────────────────────────────────────────────────────────
{
  const dono = await quemTrava();
  await execute(`update conexos_import set trava_ate = null where id = @p0`, [dono.id]);
  const passou = await tomar(`${PREFIXO}apos-liberar`, "Beltrano");
  diga(passou, "depois de liberada, o próximo consegue importar");
}

// ── 4. O prazo expira sozinho (a aba que morreu) ────────────────────────────
{
  await limpar();
  // -1 minuto = já nasceu vencida, que é o estado de quem parou de renovar.
  await tomar(`${PREFIXO}vencida`, "Aba morta", -1);
  const dono = await quemTrava();
  diga(!dono, "trava vencida não trava ninguém");
  const passou = await tomar(`${PREFIXO}apos-vencer`, "Próximo");
  diga(passou, "e o próximo entra sem precisar de ninguém para liberar");
}

// ── 5. O prazo infinito NÃO expira (APLICANDO / ERRO_APLICACAO) ────────────
{
  await limpar();
  await tomar(`${PREFIXO}aplicando`, "Quem aplica");
  await execute(`update conexos_import set status = 'APLICANDO', trava_ate = @p1 where id = @p0`, [
    `${PREFIXO}aplicando`,
    TRAVA_SEM_FIM,
  ]);
  const passou = await tomar(`${PREFIXO}durante-aplicacao`, "Intruso");
  diga(!passou, "ninguém importa durante uma aplicação");

  await execute(`update conexos_import set status = 'ERRO_APLICACAO' where id = @p0`, [
    `${PREFIXO}aplicando`,
  ]);
  const passou2 = await tomar(`${PREFIXO}apos-erro`, "Intruso 2");
  diga(!passou2, "e nem depois de ela falhar no meio (dado parcial no banco)");

  // O administrador libera.
  await execute(`update conexos_import set trava_ate = null where id = @p0`, [
    `${PREFIXO}aplicando`,
  ]);
  const passou3 = await tomar(`${PREFIXO}apos-admin`, "Depois do admin");
  diga(passou3, "só o administrador destrava esse caso");
}

// ── 6. Carga já aplicada não trava (é o histórico) ─────────────────────────
{
  await limpar();
  await tomar(`${PREFIXO}antiga`, "Antiga");
  await execute(`update conexos_import set status = 'APLICADA', trava_ate = null where id = @p0`, [
    `${PREFIXO}antiga`,
  ]);
  const passou = await tomar(`${PREFIXO}nova`, "Nova");
  diga(passou, "carga já aplicada fica no histórico e não trava");
}

// ── 7. Cancelar: só a própria carga, e só antes de aplicar ─────────────────
// Antes, fechar a conferência não cancelava nada e o sistema ficava preso por
// até 15 minutos (homologação da 1.1.2). Agora fechar CANCELA — e por isso o
// cancelamento não pode apagar carga alheia nem soltar trava de aplicação.
{
  const pronta = async (id: string, quem: string) => {
    await tomar(id, quem);
    await execute(`update conexos_import set status = 'PRONTA' where id = @p0`, [id]);
  };
  await limpar();
  await pronta(`${PREFIXO}alheia`, "Ana");
  const n1 = await cancelarCarga(`${PREFIXO}alheia`, "Bruno");
  diga(n1 === false, "ninguém cancela a carga de outra pessoa", `${n1}`);
  // Linhas de trabalho de verdade, para o cancelamento ter o que apagar.
  await execute(
    `insert into conexos_import_linhas (import_id, linha, celulas) values (@p0, 1, '{}'), (@p0, 2, '{}')`,
    [`${PREFIXO}alheia`],
  );
  const n2 = await cancelarCarga(`${PREFIXO}alheia`, "Ana");
  diga(n2 === true && !(await quemTrava()), "a dona cancela, e a trava sai junto", `${n2}`);
  const [sobrou] = await query<{ cab: number; lin: number }>(
    `select (select count(*) from conexos_import where id = @p0) as cab,
            (select count(*) from conexos_import_linhas where import_id = @p0) as lin`,
    [`${PREFIXO}alheia`],
  );
  diga(
    sobrou.cab === 0 && sobrou.lin === 0,
    "cabeçalho e linhas de trabalho apagados",
    JSON.stringify(sobrou),
  );

  // Cancelamento deixado pela metade por um processo que parou (1.4.24).
  await pronta(`${PREFIXO}metade`, "Ana");
  await execute(
    `insert into conexos_import_linhas (import_id, linha, celulas) values (@p0, 1, '{}')`,
    [`${PREFIXO}metade`],
  );
  await execute(
    `update conexos_import set status = 'CANCELANDO', trava_ate = null where id = @p0`,
    [`${PREFIXO}metade`],
  );
  diga(!(await quemTrava()), "carga em cancelamento não segura a trava");
  const aplicou = await execute(
    `update conexos_import set status = 'APLICANDO' where id = @p0 and status = 'PRONTA'`,
    [`${PREFIXO}metade`],
  );
  diga(aplicou === 0, "carga em cancelamento não pode ser aplicada");
  const terminados = await terminarCancelamentosPendentes();
  const [resto] = await query<{ n: number }>(
    `select count(*) as n from conexos_import where id = @p0`,
    [`${PREFIXO}metade`],
  );
  diga(
    terminados >= 1 && resto.n === 0,
    "a varredura termina o cancelamento pendente",
    `${terminados} / ${resto.n}`,
  );

  await tomar(`${PREFIXO}aplicando2`, "Ana");
  await execute(`update conexos_import set status = 'APLICANDO', trava_ate = @p1 where id = @p0`, [
    `${PREFIXO}aplicando2`,
    TRAVA_SEM_FIM,
  ]);
  const n3 = await cancelarCarga(`${PREFIXO}aplicando2`, "Ana");
  diga(
    n3 === false && !!(await quemTrava()),
    "cancelar não solta a trava de uma aplicação",
    `${n3}`,
  );
}

// ── 8. Retomar a conferência ───────────────────────────────────────────────
{
  const pronta = async (id: string, quem: string, minutos = TRAVA_MINUTOS) => {
    await tomar(id, quem, minutos);
    await execute(`update conexos_import set status = 'PRONTA' where id = @p0`, [id]);
  };
  await limpar();
  await pronta(`${PREFIXO}minha`, "Ana");
  diga(
    (await execute(SQL_RETOMAR_TRAVA, [`${PREFIXO}minha`, "Bruno"])) === 0,
    "ninguém retoma a conferência de outra pessoa",
  );
  diga(
    (await execute(SQL_RETOMAR_TRAVA, [`${PREFIXO}minha`, "Ana"])) === 1,
    "a dona retoma com a trava ainda viva",
  );

  // Prazo vencido e sistema livre: a dona retoma e a trava volta a valer.
  await limpar();
  await pronta(`${PREFIXO}vencida2`, "Ana", -1);
  const retomadas = await execute(SQL_RETOMAR_TRAVA, [`${PREFIXO}vencida2`, "Ana"]);
  diga(
    retomadas === 1 && (await quemTrava())?.id === `${PREFIXO}vencida2`,
    "retoma depois do prazo, se o sistema está livre",
    `${retomadas}`,
  );

  // Prazo vencido e OUTRA pessoa já tomou o sistema: não pode retomar.
  await limpar();
  await pronta(`${PREFIXO}vencida3`, "Ana", -1);
  await tomar(`${PREFIXO}outra`, "Bruno");
  diga(
    (await execute(SQL_RETOMAR_TRAVA, [`${PREFIXO}vencida3`, "Ana"])) === 0,
    "não retoma se outra pessoa já está importando (seriam duas cargas)",
  );

  // Carga que já passou de PRONTA não volta para a conferência.
  await limpar();
  await pronta(`${PREFIXO}aplicada`, "Ana");
  await execute(`update conexos_import set status = 'APLICADA', trava_ate = null where id = @p0`, [
    `${PREFIXO}aplicada`,
  ]);
  diga(
    (await execute(SQL_RETOMAR_TRAVA, [`${PREFIXO}aplicada`, "Ana"])) === 0,
    "carga já aplicada não é retomada",
  );
}

await limpar();
await (await getPool()).close();

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
