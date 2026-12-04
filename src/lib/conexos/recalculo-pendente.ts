/**
 * Recálculo pedido por migração (`recalculos_pendentes`, migração 022).
 *
 * Quando a FÓRMULA do RF007 muda, os valores gravados em `calc_*` ficam velhos,
 * e a migração não consegue refazê-los: a fórmula vive no código. Ela deixa um
 * pedido na tabela, e o servidor atende aqui, na primeira requisição depois de
 * subir: recalcula todos os conexos e apaga os pedidos que atendeu.
 *
 * Roda em segundo plano — a requisição que disparou não espera. Se falhar, o
 * pedido continua na tabela e é atendido de novo no próximo início do servidor;
 * o conserto manual é o mesmo de sempre, `scripts/recalcular-conexos.ts`.
 */
import { execute, query } from "@/db/client";
import { recalcularConexos } from "./recalculo";
import { informar } from "@/lib/aviso";

let iniciado = false;

/** Dispara o atendimento uma vez por processo. Nunca lança. */
export function atenderRecalculoPendente(): void {
  if (iniciado) return;
  iniciado = true;
  // Com duas máquinas (1.4.36) só uma atende: a outra pula, e o pedido já
  // estará apagado quando ela precisar dele.
  void atenderUmaVez().catch(async (erro) => {
    // Será tentado de novo no próximo início do serviço.
    const { registrarErro } = await import("@/lib/log");
    await registrarErro("Recálculo pendente", erro);
  });
}

async function atenderUmaVez(): Promise<void> {
  const { comTravaDoBanco } = await import("@/db/trava-do-banco");
  await comTravaDoBanco("sgconexos-recalculo-pendente", atender);
}

async function atender(): Promise<void> {
  // Banco anterior à migração 022: não há tabela, logo não há pedido.
  const [tabela] = await query<{ existe: number }>(
    `select case when object_id('dbo.recalculos_pendentes', 'U') is null then 0 else 1 end as existe`,
  );
  if (!tabela?.existe) return;

  const pedidos = await query<{ motivo: string }>(`select motivo from recalculos_pendentes`);
  if (!pedidos.length) return;

  const motivos = pedidos.map((pedido) => pedido.motivo);
  informar("recalculo_pendente.inicio", { motivos });
  const inicio = Date.now();
  const escritas = await recalcularConexos({ tipo: "todos" });
  informar("recalculo_pendente.fim", { conexos: escritas, segundos: (Date.now() - inicio) / 1000 });

  // Apaga só o que foi atendido: um pedido que entrou durante o recálculo fica
  // para o próximo início.
  const lista = motivos.map((_, i) => `@p${i}`).join(", ");
  await execute(`delete from recalculos_pendentes where motivo in (${lista})`, motivos);
}
