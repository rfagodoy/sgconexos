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

/** Cancelamentos que ESTE processo está terminando: a varredura não mexe neles. */
const cancelando = new Set<string>();

/** Passo 2: apaga as linhas de trabalho em lotes e, por fim, o cabeçalho. */
export async function terminarCancelamento(importId: string): Promise<void> {
  if (cancelando.has(importId)) return;
  cancelando.add(importId);
  try {
    await apagarStagingDaCarga(importId);
    // Só o que continua marcado: é a mesma guarda do passo 1, vista de cá.
    await execute(`delete from conexos_import where id = @p0 and status = 'CANCELANDO'`, [
      importId,
    ]);
  } finally {
    cancelando.delete(importId);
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
 */
export async function terminarCancelamentosPendentes(): Promise<number> {
  const pendentes = await query<{ id: string }>(
    `select id from conexos_import where status = 'CANCELANDO'`,
  );
  let cancelados = 0;
  for (const pendente of pendentes) {
    if (cancelando.has(pendente.id)) continue;
    await terminarCancelamento(pendente.id);
    cancelados++;
  }
  return cancelados;
}
