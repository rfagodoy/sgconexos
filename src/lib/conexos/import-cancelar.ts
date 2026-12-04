/**
 * Cancelamento de uma carga ainda não aplicada, em lotes (1.4.24).
 *
 * ⚠️ SÓ SERVIDOR, e por isso num arquivo à parte: `import-actions.ts` também é
 * lido pelo navegador (são os server functions da tela), e uma função comum
 * ali, com acesso ao banco, arrasta os módulos do servidor para o pacote da
 * tela — o build quebra. Quem chama daqui o faz por `import()` dentro do
 * handler.
 */
import { execute, query } from "@/db/client";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { registrar } from "@/lib/log";
import { iniciarPulso, sqlDonoVivo, sqlTomarPosse } from "@/lib/trava-com-dono";
import { apagarStagingDaCarga } from "./import-desfazer";

/**
 * Cancelar, passo 1 (@p0 = carga, @p1 = login): MARCA a carga como em
 * cancelamento e solta a trava, numa instrução só. Só a PRÓPRIA carga, e só
 * antes de aplicar. APLICANDO/ERRO_APLICACAO ficam de fora: soltar a trava
 * deles desprotegeria dado possivelmente parcial.
 *
 * Até a 1.4.23 o cancelamento era um DELETE do cabeçalho, e a cascata apagava
 * de uma vez as linhas de trabalho — centenas de milhares numa carga grande,
 * num comando só, segurando as tabelas e inflando o log. Agora as linhas saem
 * em lotes (`cancelarCarga`), e para isso a carga precisa de um estado em que
 * ela JÁ não pode ser aplicada nem retomada mas AINDA existe: `CANCELANDO`.
 * Aplicar e retomar exigem `PRONTA`, então quem chega aqui primeiro vence.
 */
export const SQL_MARCAR_CANCELAMENTO = `update conexos_import
    set status = 'CANCELANDO', trava_ate = null
  where id = @p0 and usuario = @p1 and status in ('LENDO', 'PRONTA', 'ERRO')`;

/**
 * Passo 2: apaga as linhas de trabalho em lotes e, por fim, o cabeçalho.
 * `false` = não fez nada: outro processo vivo está terminando este
 * cancelamento, ou ele já terminou.
 *
 * Só com a posse da carga (1.4.36). Até a 1.4.35 a guarda era um `Set` deste
 * processo, e a varredura da OUTRA máquina terminava, junto, o cancelamento
 * que esta ainda fazia — as duas apagando as mesmas linhas. A posse é tomada
 * numa instrução só, e só se ninguém vivo a segura; quem cancela pela tela a
 * toma logo depois de marcar a carga, e a varredura só pega o cancelamento
 * cuja posse venceu (o processo morreu no meio).
 */
export async function terminarCancelamento(importId: string): Promise<boolean> {
  // Lido ANTES do update: a desistência local conta daqui (ver `iniciarPulso`).
  const tomadaEm = Date.now();
  const tomou = await execute(
    `update conexos_import set ${sqlTomarPosse("@p1")}
      where id = @p0 and status = 'CANCELANDO' and not ${sqlDonoVivo("@p1", "@p2")}`,
    [importId, instancia(), nomeInstancia()],
  );
  if (!tomou) return false;
  const posse = iniciarPulso("conexos_import", "id", importId, tomadaEm);
  try {
    // Posse perdida no meio: para antes da próxima tabela, e o cabeçalho fica
    // para quem a tomou.
    await apagarStagingDaCarga(importId, posse.sinal);
    posse.sinal.throwIfAborted();
    // Só o que continua marcado e com a posse: é a mesma guarda do passo 1,
    // vista de cá.
    await execute(
      `delete from conexos_import where id = @p0 and status = 'CANCELANDO' and dono = @p1`,
      [importId, instancia()],
    );
    return true;
  } catch (erro) {
    // Parou de propósito: a carga é de quem a tomou, e esse a termina.
    if (!posse.perdida()) throw erro;
    registrar("aviso", "importacao.cancelamento_sem_posse", { importId });
    return false;
  } finally {
    await posse.soltar();
  }
}

/**
 * Cancela a carga de `login`. `false` = não havia o que cancelar (não é dele,
 * já foi aplicada ou está aplicando).
 */
export async function cancelarCarga(importId: string, login: string): Promise<boolean> {
  const marcou = await execute(SQL_MARCAR_CANCELAMENTO, [importId, login]);
  if (!marcou) return false;
  await terminarCancelamento(importId);
  return true;
}

/**
 * Cancelamentos que um processo anterior deixou pela metade (o serviço parou
 * entre o passo 1 e o fim do passo 2): termina. A carga já estava sem trava e
 * sem poder ser aplicada; sobravam as linhas de trabalho ocupando o banco.
 *
 * Só os que ninguém vivo segura (1.4.36): o que a outra máquina ainda está
 * apagando fica com ela. Devolve quantos este processo terminou.
 */
export async function terminarCancelamentosPendentes(): Promise<number> {
  const pendentes = await query<{ id: string }>(
    `select id from conexos_import
      where status = 'CANCELANDO' and not ${sqlDonoVivo("@p0", "@p1")}`,
    [instancia(), nomeInstancia()],
  );
  let cancelados = 0;
  for (const pendente of pendentes) if (await terminarCancelamento(pendente.id)) cancelados++;
  return cancelados;
}
