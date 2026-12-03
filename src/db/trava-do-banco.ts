/**
 * Rotina de execução única entre máquinas (1.4.36). Só do servidor.
 *
 * Com duas máquinas no mesmo banco, as rotinas que cada processo dispara
 * sozinho — recálculo pendente, recuperações, varredura de cargas presas,
 * faxinas, backup diário, migrações — rodariam duas vezes, ao mesmo tempo.
 * `comTravaDoBanco` as faz rodar uma vez só: pede ao SQL Server uma trava com
 * nome (`sp_getapplock`); quem não consegue, PULA — a outra máquina já está
 * fazendo.
 *
 * A trava pertence a uma transação aberta numa conexão separada do pool, que
 * só a segura: `fn` usa as funções de sempre (`query`, `execute`). Se o
 * processo morre, a conexão cai e o SQL Server solta a trava sozinho — não
 * existe trava esquecida. Termina com commit (ou rollback, se `fn` lançar), o
 * que a solta.
 *
 * O outro lado disso: se a conexão que segura a trava cair enquanto `fn` ainda
 * roda, o SQL Server solta a trava e a outra máquina pode começar a mesma
 * rotina. Aceitável para rotinas idempotentes (todas as de hoje); quem precisar
 * de exclusão estrita confere de novo sob a própria guarda (um `update`
 * condicional, a posse com dono).
 */
import { getPool, sql } from "@/db/client";

/**
 * Executa `fn` só se conseguir a trava `nome`; senão devolve `undefined` sem
 * executar. `esperaMs` (padrão 0 = não espera) é quanto aguardar a outra
 * máquina terminar — as migrações esperam, as rotinas periódicas não.
 */
export async function comTravaDoBanco<R>(
  nome: string,
  fn: () => Promise<R>,
  opcoes: { esperaMs?: number } = {},
): Promise<R | undefined> {
  const pool = await getPool();
  const transacao = new sql.Transaction(pool);
  await transacao.begin();
  try {
    const pedido = new sql.Request(transacao);
    pedido.input("nome", sql.NVarChar(255), nome);
    pedido.input("espera", sql.Int, Math.max(0, Math.floor(opcoes.esperaMs ?? 0)));
    const resultado = await pedido.query<{ r: number }>(
      `declare @r int;
       exec @r = sp_getapplock @Resource = @nome, @LockMode = 'Exclusive',
                               @LockOwner = 'Transaction', @LockTimeout = @espera;
       select @r as r`,
    );
    // 0 = concedida, 1 = concedida depois de esperar; negativo = não conseguiu.
    if ((resultado.recordset[0]?.r ?? -999) < 0) {
      await desfazer(transacao);
      return undefined;
    }
    const saida = await fn();
    await transacao.commit();
    return saida;
  } catch (erro) {
    await desfazer(transacao);
    throw erro;
  }
}

/** Rollback que não troca o erro original pelo dele (a transação pode já ter caído). */
async function desfazer(transacao: sql.Transaction): Promise<void> {
  try {
    await transacao.rollback();
  } catch {
    // Já desfeita pelo SQL Server, ou a conexão caiu: a trava foi junto.
  }
}
