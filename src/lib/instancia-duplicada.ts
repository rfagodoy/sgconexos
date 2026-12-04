/**
 * Dois processos com o mesmo `SG_NOME_INSTANCIA` (1.4.36). Só do servidor.
 *
 * A regra de `sqlDonoVivo` diz: dono com o MEU nome e outro pid é o processo
 * antigo desta máquina, que morreu — a tarefa dele é retomada na hora. Isso só
 * é verdade se nenhum outro processo vivo usar o mesmo nome. Dois serviços na
 * mesma máquina (ou duas máquinas com o mesmo nome do Windows) sem
 * `SG_NOME_INSTANCIA` diferente em cada `.env` tomariam e desfariam o trabalho
 * vivo um do outro. A regra continua; aqui o erro de configuração é AVISADO.
 *
 * Como se reconhece: uma posse com o meu nome e outro pid cujo `vivo_ate` foi
 * RENOVADO há menos de 2 minutos E depois que este processo começou a olhar.
 * Morto não renova: o processo antigo desta máquina, que caiu um instante antes
 * deste subir, deixou o último pulso ANTES da primeira olhada — por isso a
 * primeira passada só anota o relógio do banco, e não acusa nada.
 *
 * Barato: uma consulta por minuto, no máximo, disparada pelas requisições;
 * para de olhar depois de avisar. O alerta em Administração › Erros vale um por
 * dia, como os outros alertas do sistema.
 *
 * Premissa: o `prazoMs()` é o mesmo em todos os processos. `SG_PRAZO_DONO_MS` é
 * só de teste; com valores diferentes entre os processos o aviso fica cego
 * (a janela de "renovado há pouco" não bate com o ritmo do outro), então um
 * e2e que passa em silêncio não prova que a configuração está certa.
 */
import { execute, query } from "@/db/client";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { registrar } from "@/lib/log";
import { prazoMs } from "@/lib/trava-com-dono";

const INTERVALO_MS = 60_000;
/** "Renovado há pouco": um processo vivo pulsa a cada minuto. */
const RECENTE_MS = 2 * 60_000;
const ORIGEM = "Instância";

/** As tabelas com `dono` (migração 055). Texto fixo, nada vem de fora. */
const TABELAS = [
  "conexos_import",
  "conferencias",
  "conferencias_cargas",
  "tarefas_avulsas",
  "exportacoes",
] as const;

let ultima = 0;
let avisou = false;
/** Relógio do banco na primeira olhada (texto ISO, com fuso). */
let desde: string | null = null;

/** Dispara a conferência, no máximo uma vez por minuto. Nunca lança. */
export function conferirNomeDuplicado(): void {
  const agora = Date.now();
  if (avisou || (ultima && agora - ultima < INTERVALO_MS)) return;
  ultima = agora;
  void procurarNomeDuplicado().catch(() => {
    // Banco fora, ou migração 055 ainda não aplicada: tenta na próxima.
  });
}

/**
 * Uma passada: devolve o dono vivo que usa o meu nome (e avisa), ou `null`.
 * Exportada para os testes e o roteiro e2e.
 */
export async function procurarNomeDuplicado(): Promise<string | null> {
  if (avisou) return null;
  const nome = nomeInstancia();
  const meuPid = `${nome}:${process.pid}`;
  if (desde === null) {
    const [linha] = await query<{ agora: string }>(
      `select convert(nvarchar(40), sysdatetimeoffset(), 127) as agora`,
    );
    desde = linha?.agora ?? null;
    return null;
  }
  // `vivo_ate` = último pulso + prazo: o pulso foi depois de `@p2`, há menos
  // de 2 minutos e não no futuro (um prazo maior que o deste processo não
  // veio de um pulso; a folga de 5 s cobre o arredondamento). O nome só tem letras, números, ponto e hífen (`instancia.ts`):
  // nada de curinga no `like`.
  const uniao = TABELAS.map(
    (tabela) =>
      `select N'${tabela}' as tabela, dono, vivo_ate from ${tabela}
        where dono like @p0 + N':%' and dono not like @p1 + N':%'`,
  ).join("\n union all\n");
  const [achado] = await query<{ tabela: string; dono: string }>(
    `select top 1 tabela, dono from (${uniao}) t
      where vivo_ate is not null
        and dateadd(millisecond, -${prazoMs()}, vivo_ate) > cast(@p2 as datetimeoffset)
        and dateadd(millisecond, -${prazoMs()}, vivo_ate)
            > dateadd(millisecond, -${RECENTE_MS}, sysdatetimeoffset())
        and dateadd(millisecond, -${prazoMs()}, vivo_ate)
            <= dateadd(second, 5, sysdatetimeoffset())`,
    [nome, meuPid, desde],
  );
  if (!achado) return null;
  avisou = true;
  const mensagem =
    `Dois processos do SGConexos usam o mesmo nome "${nome}" (SG_NOME_INSTANCIA): ` +
    `este (${instancia()}) e ${achado.dono}. Um toma e desfaz o trabalho do outro. ` +
    `Dê a cada serviço um SG_NOME_INSTANCIA diferente no .env e reinicie-os.`;
  registrar("erro", "instancia.nome_duplicado", {
    nome,
    eu: instancia(),
    outro: achado.dono,
    tabela: achado.tabela,
  });
  // Um alerta por dia, e não um a cada reinício do serviço.
  await execute(
    `if not exists (select 1 from erros_sistema
                     where origem = @p0 and quando > dateadd(day, -1, sysdatetimeoffset()))
     begin
       if col_length('dbo.erros_sistema','servidor') is not null
         insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel, servidor)
         values (@p0, @p1, @p2, N'(sistema)', 'alerta', @p3)
       else
         insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel)
         values (@p0, @p1, @p2, N'(sistema)', 'alerta')
     end`,
    [ORIGEM, mensagem, `${achado.tabela}: ${achado.dono}`, nome],
  );
  return achado.dono;
}

/** Só para os testes: volta ao estado de um processo que acabou de subir. */
export function reiniciarParaTestes(): void {
  ultima = 0;
  avisou = false;
  desde = null;
}
