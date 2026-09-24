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
import { TRAVA_MINUTOS } from "../src/lib/conexos/import-actions";

const TRAVA_SEM_FIM = "9999-12-31T00:00:00.000Z";
const PREFIXO = "imp-teste-trava-";

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

/** A MESMA aquisição de `enviarPlanilhaImportacao` e do CLI. */
async function tomar(id: string, quem: string, minutos = TRAVA_MINUTOS): Promise<boolean> {
  const n = await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
     select @p0, 'teste.xlsx', 'LENDO', @p1, @p1,
            dateadd(minute, ${minutos}, sysdatetimeoffset())
      where not exists (
            select 1 from conexos_import with (updlock, holdlock)
             where trava_ate is not null and trava_ate > sysdatetimeoffset())`,
    [id, quem],
  );
  return n > 0;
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
  const r = await Promise.all(ids.map((id, i) => tomar(id, `Usuário ${i}`)));
  const ganhadores = r.filter(Boolean).length;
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
  await execute(
    `update conexos_import set status = 'APLICANDO', trava_ate = @p1 where id = @p0`,
    [`${PREFIXO}aplicando`, TRAVA_SEM_FIM],
  );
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
  await execute(
    `update conexos_import set status = 'APLICADA', trava_ate = null where id = @p0`,
    [`${PREFIXO}antiga`],
  );
  const passou = await tomar(`${PREFIXO}nova`, "Nova");
  diga(passou, "carga já aplicada fica no histórico e não trava");
}

await limpar();
await (await getPool()).close();

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
