/**
 * A porta da presença para o navegador.
 *
 * O canal de eventos (`/api/eventos`) é de via ÚNICA — servidor para cliente.
 * Para dizer "entrei nesta célula" o navegador precisa de uma via de volta, e
 * é esta. Uma chamada só faz chegada, troca de célula, saída e sinal de vida:
 * ver o comentário de `sincronizar` em `presenca-registro.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirAutenticado, exigirTambem } from "@/lib/auth/sessao";
import { sincronizar, sair, INTERVALO_SINAL_MS } from "./presenca-registro";
import type { EstadoPresenca } from "./presenca-tipos";

/**
 * O nome que aparece na etiqueta da célula.
 *
 * Vem da SESSÃO, nunca do cliente. Deixar o navegador informar quem ele é
 * permitiria a qualquer um pintar a grade dos colegas com o nome que quisesse —
 * e, pior, travar células em nome de outra pessoa.
 */
async function eu(pedeCelula = false) {
  // `exigirAutenticado` e não `exigirPermissao("conexos.editar")`: a grade é
  // visível a quem está autenticado, e quem só CONSULTA também vê os avatares e
  // as bordas — saber que alguém está mexendo na planilha não é editar nada.
  const sessao = await exigirAutenticado();
  // OCUPAR uma célula, porém, trava a edição dela para os outros (a gravação
  // é recusada com 409 enquanto a célula for de alguém). Até a 1.4.30 isso só
  // dependia de a tela não pedir; quem chamasse direto travava células sem
  // poder editar nenhuma (1.4.31). Chegar, sinal de vida e soltar a célula
  // continuam para qualquer autenticado. `exigirTambem` e não
  // `exigirPermissao`: a trava da importação não vale aqui — a grade fica em
  // consulta, e a presença segue.
  if (pedeCelula) exigirTambem(sessao, "conexos.editar");
  return { userId: sessao.userId, nome: sessao.nome || sessao.login || "Alguém" };
}

const celulaSchema = z
  .object({ conexoId: z.string().min(1).max(150), colId: z.string().min(1).max(200) })
  .nullable();

/**
 * "Estou na grade, nesta célula (ou em nenhuma)."
 *
 * A tela chama isto ao abrir a grade, ao entrar e sair de uma célula, e a cada
 * `intervaloSinalMs` enquanto estiver lá.
 *
 * `recusada: true` quer dizer que a célula pedida já era de outra pessoa — a
 * tela não abre o editor e mostra de quem é. A resposta traz o estado inteiro,
 * então a tela se acerta mesmo tendo perdido eventos.
 */
export const sincronizarPresenca = createServerFn({ method: "POST" })
  .validator(z.object({ celula: celulaSchema }))
  .handler(
    async ({
      data,
    }): Promise<{
      estado: EstadoPresenca;
      recusada: boolean;
      intervaloSinalMs: number;
      voce: string;
    }> => {
      const { userId, nome } = await eu(data.celula !== null);
      const resultado = await sincronizar(userId, nome, data.celula);
      // O intervalo vai junto para o cliente não ter uma cópia do número: se o
      // prazo mudar aqui, a tela acompanha sem ninguém lembrar de mexer nos dois.
      // `voce` (1.1.15): o id com que EU apareço em `pessoas`, para a tela
      // marcar o próprio avatar desde a chegada — antes ela só descobria quem
      // era depois de entrar numa célula.
      return { ...resultado, intervaloSinalMs: INTERVALO_SINAL_MS, voce: userId };
    },
  );

/**
 * "Fechei a grade."
 *
 * Chamado na saída da tela. É otimização, não garantia: quem fecha o navegador
 * na marra não chama nada, e quem cobre esse caso é o prazo do registro.
 */
export const sairDaPresenca = createServerFn({ method: "POST" })
  .validator(z.object({}).optional())
  .handler(async () => {
    const { userId } = await eu();
    await sair(userId);
  });
