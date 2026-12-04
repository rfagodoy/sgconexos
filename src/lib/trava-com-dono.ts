/**
 * Posse de tarefa com dono e pulso (1.4.36). Só do servidor.
 *
 * O PRD roda em duas máquinas com o mesmo banco. Até a 1.4.35 cada processo
 * decidia se uma tarefa longa estava abandonada olhando a PRÓPRIA memória
 * ("não está no meu Set"), e uma máquina desfazia, ou marcava como erro, a
 * tarefa que a outra ainda executava.
 *
 * Agora a posse fica no banco (migração 055): `dono` diz quem executa e
 * `vivo_ate` até quando a posse vale. A dona renova o prazo a cada minuto (o
 * pulso); a tarefa só é tida como abandonada quando o prazo vence pelo relógio
 * DO BANCO — o de cada máquina pode estar adiantado ou atrasado.
 *
 * O prazo é MAIOR que a espera pelo banco (`PACIENCIA_SEGUNDO_PLANO_MS`): com o
 * banco fora, o pulso não renova, mas a aplicação e o desfazer continuam
 * esperando até 30 min para voltar a gravar. Se a outra máquina pudesse tomar
 * a tarefa antes disso, as duas gravariam ao mesmo tempo. Por isso as duas
 * constantes moram aqui, amarradas: ninguém muda uma sem ver a outra.
 *
 * Como reforço, a dona desiste sozinha (aborta o `sinal`) se passar do prazo
 * sem conseguir renovar, contado no relógio local a partir do último pulso
 * que deu certo: assim ela nunca grava depois que a outra pode ter assumido.
 */
import { execute } from "@/db/client";
import { instancia } from "@/lib/instancia";
import { registrar, registrarAviso } from "@/lib/log";

/**
 * Quanto o trabalho em segundo plano (aplicar e desfazer carga) espera o banco
 * voltar a cada instrução (1.4.3). Morava em `import-recuperacao.ts`; veio para
 * cá na 1.4.36 para ficar ao lado do prazo, que depende dela.
 */
export const PACIENCIA_SEGUNDO_PLANO_MS = 30 * 60_000;

/** De quanto em quanto tempo a dona renova a posse. */
export const PULSO_MS = 60_000;

/** Prazo da posse: a paciência com o banco mais 5 minutos (35 min). */
const PRAZO_PADRAO_MS = PACIENCIA_SEGUNDO_PLANO_MS + 5 * 60_000;

/** Teto do `dateadd(millisecond, …)`: o número é `int` no SQL Server. */
const MAXIMO_INT = 2_147_483_647;

/**
 * Prazo da posse em ms. `SG_PRAZO_DONO_MS` existe SÓ para os roteiros e2e
 * (o caso "a máquina morreu" não pode esperar 35 min); em produção fica
 * ausente.
 */
export function prazoMs(): number {
  const valor = Number((process.env.SG_PRAZO_DONO_MS ?? "").trim());
  return Number.isInteger(valor) && valor > 0 && valor <= MAXIMO_INT ? valor : PRAZO_PADRAO_MS;
}

/**
 * Intervalo efetivo do pulso: `PULSO_MS`, ou menos se o prazo (reduzido nos
 * roteiros e2e) for curto demais para caber três pulsos dentro dele.
 */
function intervaloDoPulso(): number {
  return Math.max(1000, Math.min(PULSO_MS, Math.floor(prazoMs() / 3)));
}

/**
 * Fragmento SQL: "a tarefa tem dono vivo". `pEu` e `pNome` são os nomes dos
 * parâmetros (`"@p3"`) com `instancia()` e `nomeInstancia()`.
 *
 * O dono da MESMA máquina com outro processo não conta como vivo: é o processo
 * antigo desta máquina, que morreu e o serviço reiniciou. A tarefa é retomada
 * na hora, como antes da 1.4.36, sem esperar os 35 minutos.
 *
 * `vivo_ate is not null` explícito (1.4.36): com `dono` preenchido e
 * `vivo_ate` nulo (estado que nenhum caminho grava, mas uma linha mexida à mão
 * pode ter), a comparação daria UNKNOWN, e o `not (…)` de quem procura as
 * abandonadas também — a linha nunca seria recuperada. Assim o fragmento é
 * FALSO (sem dono vivo) e o `not (…)`, VERDADEIRO.
 */
export function sqlDonoVivo(pEu: string, pNome: string): string {
  return `(dono is not null and vivo_ate is not null and vivo_ate > sysdatetimeoffset() and (dono = ${pEu} or dono not like ${pNome} + N':%'))`;
}

/**
 * Trecho de `update … set` que toma a posse para `pEu`. A CONDIÇÃO de tomar
 * (ninguém vivo segura a tarefa) fica no `where` de quem chama, para a tomada
 * ser uma instrução só, atômica.
 */
export function sqlTomarPosse(pEu: string): string {
  return `dono = ${pEu}, vivo_ate = dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset())`;
}

export type TabelaComDono =
  | "conexos_import"
  | "conferencias"
  | "conferencias_cargas"
  | "tarefas_avulsas"
  | "exportacoes";

/**
 * A tabela e a coluna entram no TEXTO do SQL (não há parâmetro para nome de
 * tabela); a lista fechada garante que nada vindo de fora chegue lá.
 */
const TABELAS: ReadonlySet<string> = new Set<TabelaComDono>([
  "conexos_import",
  "conferencias",
  "conferencias_cargas",
  "tarefas_avulsas",
  "exportacoes",
]);

export interface Posse {
  /** Aborta quando a posse foi perdida: a tarefa para de gravar e não conclui. */
  readonly sinal: AbortSignal;
  perdida(): boolean;
  /** Para o pulso e devolve a tarefa (`dono` e `vivo_ate` nulos). */
  soltar(): Promise<void>;
}

/**
 * Começa a renovar a posse de uma tarefa que ESTE processo acabou de tomar
 * (com `sqlTomarPosse`). `tomadaEm` é o `Date.now()` lido ANTES do update que
 * tomou a posse: o banco gravou o prazo depois dele, então contar dali faz a
 * dona desistir antes do prazo do banco, nunca depois.
 *
 *   • A cada pulso: `vivo_ate` renovado, só se o dono ainda sou eu. Nenhuma
 *     linha alterada = outro processo tomou a tarefa (ou ela sumiu): o `sinal`
 *     aborta.
 *   • Erro do banco: só registra; tenta de novo no próximo pulso. A tarefa
 *     continua esperando o banco, como antes.
 *   • Sem renovar por `prazoMs()`: aborta — a partir daí a outra máquina já
 *     pode ter assumido.
 */
export function iniciarPulso(
  tabela: TabelaComDono,
  colunaId: "id" | "chave",
  id: string,
  tomadaEm: number = Date.now(),
): Posse {
  if (!TABELAS.has(tabela) || (colunaId !== "id" && colunaId !== "chave"))
    throw new Error(`Tabela sem dono: ${tabela}.${colunaId}`);

  const eu = instancia();
  const controle = new AbortController();
  let perdeu = false;
  let solta = false;
  let emCurso: Promise<void> | null = null;

  const perder = (motivo: string) => {
    if (controle.signal.aborted) return;
    perdeu = true;
    // Perdida não volta: nada de pulso nem de desistência daqui em diante.
    clearInterval(relogio);
    clearTimeout(desistencia);
    registrar("aviso", "posse.perdida", { tabela, id, motivo });
    controle.abort(new Error(`A tarefa ${tabela} ${id} não é mais deste servidor (${motivo}).`));
  };

  // Desistência pelo relógio local. A primeira conta começa em `tomadaEm`
  // (o `Date.now()` de ANTES do update que tomou a posse; omitido, agora);
  // depois é rearmada a cada
  // pulso que dá certo, contando do momento em que o pulso SAIU — o banco
  // gravou o novo prazo depois disso, então a dona desiste antes, nunca
  // depois, de a outra poder assumir.
  let desistencia: ReturnType<typeof setTimeout> | undefined;
  const armarDesistencia = (restanteMs: number) => {
    clearTimeout(desistencia);
    desistencia = setTimeout(() => perder("sem renovar dentro do prazo"), Math.max(0, restanteMs));
    desistencia.unref?.();
  };
  armarDesistencia(prazoMs() - (Date.now() - tomadaEm));

  const pulsar = async () => {
    const saiu = Date.now();
    try {
      const linhas = await execute(
        `update ${tabela}
            set vivo_ate = dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset())
          where ${colunaId} = @p0 and dono = @p1`,
        [id, eu],
      );
      if (solta || controle.signal.aborted) return;
      if (linhas === 0) perder("outro dono");
      else armarDesistencia(prazoMs() - (Date.now() - saiu));
    } catch (erro) {
      registrarAviso("posse.pulso-falhou", erro, { tabela, id });
    }
  };

  const relogio = setInterval(() => {
    // Um pulso preso esperando o banco não empilha outro atrás dele.
    if (emCurso || controle.signal.aborted) return;
    emCurso = pulsar().finally(() => {
      emCurso = null;
    });
  }, intervaloDoPulso());
  relogio.unref?.();

  return {
    sinal: controle.signal,
    perdida: () => perdeu,
    async soltar() {
      if (solta) return;
      solta = true;
      clearInterval(relogio);
      clearTimeout(desistencia);
      // Não espera um pulso em curso (ele pode estar esperando o banco por
      // muito tempo): se chegar depois daqui, o `dono = @p1` já não casa e
      // ele não altera nada.
      try {
        await execute(
          `update ${tabela} set dono = null, vivo_ate = null where ${colunaId} = @p0 and dono = @p1`,
          [id, eu],
        );
      } catch (erro) {
        // O prazo vence sozinho: no pior caso a tarefa fica "viva" até lá.
        registrarAviso("posse.soltar-falhou", erro, { tabela, id });
      }
    },
  };
}
