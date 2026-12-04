/**
 * Zerar os dados da carga (1.4.7). Só servidor.
 *
 * Apaga tudo o que a importação cria — conexos, contratos, produtos e pessoas,
 * com o que pende deles — para o cliente refazer a carga do zero. Nasceu das
 * pessoas a mais que as cargas caídas da 1.4.3/1.4.4 deixaram no cadastro:
 * conexos, contratos e elenco apontam para as pessoas, então o cadastro não
 * pode ser zerado sozinho.
 *
 * É um BOTÃO, e não migração, por decisão do Rafael (29/10/2026): migração
 * rodaria a cada instalação. Roda uma vez; `tarefas_avulsas` (migração 042)
 * guarda que já rodou, e daí em diante o botão some.
 *
 * Mantém: usuários e perfis, os cadastros de apoio (funções, países, moedas,
 * índices, orçamento, origens, situações, tipos), colunas do usuário, visões,
 * preferências e configurações.
 *
 * Ordem do que acontece:
 *   1. marca a tarefa EXECUTANDO — numa instrução só, que também confere que
 *      não há importação viva; dali em diante a importação fica travada;
 *   2. BACKUP do banco (COPY_ONLY, como o diário, sem entrar na retenção dele);
 *      se falhar, nada é apagado;
 *   3. apaga das filhas para as mães, em lotes, para não encher o log;
 *   4. reinicia a numeração dos conexos e marca a tarefa CONCLUIDA.
 * Roda em segundo plano: a tela acompanha pelo estado. Se o processo morrer no
 * meio, o próximo marca FALHOU (`recuperarZeragem`) e o botão volta — apagar
 * de novo continua de onde parou.
 */
import { execute, getPool, query, queryOne, withTransaction } from "@/db/client";
import type { CadastroHistorico } from "@/lib/historico/cadastros";
import type { Fotografia } from "@/lib/historico/diferencas";
import { avisar, informar } from "@/lib/aviso";
import { instancia, nomeInstancia } from "@/lib/instancia";
import {
  iniciarPulso,
  prazoMs,
  sqlDonoVivo,
  sqlTomarPosse,
  type Posse,
} from "@/lib/trava-com-dono";

export const CHAVE_ZERAR_CARGA = "zerar-dados-da-carga";

/** Das filhas para as mães. As filhas em CASCADE saem com a mãe. */
export const TABELAS_DA_CARGA = [
  { tabela: "conferencias", rotulo: "Conferências com o SharePoint" },
  { tabela: "conexos_import", rotulo: "Histórico de importações" },
  { tabela: "conexos_audit", rotulo: "Auditoria dos conexos" },
  { tabela: "conexos_trocas_participante", rotulo: "Trocas de participante" },
  { tabela: "regras_troca_participante", rotulo: "Regras de troca de participante" },
  { tabela: "conexos_excluidos", rotulo: "Números de conexos excluídos" },
  { tabela: "conexos", rotulo: "Conexos" },
  { tabela: "elenco_items", rotulo: "Elenco dos produtos" },
  { tabela: "licenciamentos", rotulo: "Licenciamentos" },
  { tabela: "reexibicoes", rotulo: "Reexibições" },
  { tabela: "contrato_partes", rotulo: "Partes dos contratos" },
  { tabela: "contratos", rotulo: "Contratos" },
  { tabela: "produtos", rotulo: "Produtos" },
  { tabela: "pessoas", rotulo: "Pessoas / Clientes / Fornecedores" },
] as const;

const LOTE = 20_000;

/**
 * Identifica este processo do servidor nas tarefas que ele executa (1.4.36:
 * `instancia()`, o mesmo valor de `dono`). A coluna `processo` (40 caracteres)
 * continua sendo gravada, cortada, por compatibilidade de leitura; quem
 * decide é `dono`.
 */
const PROCESSO = instancia();

/** O erro de quem parou porque a posse da zeragem não é mais deste servidor (1.4.36). */
function semPosse(): Error {
  const erro = new Error("A zeragem não é mais deste servidor.");
  erro.name = "AbortError";
  return erro;
}

const TRAVA_VIVA = `trava_ate is not null and trava_ate > sysdatetimeoffset()`;

export interface ContagemTabela {
  tabela: string;
  rotulo: string;
  linhas: number;
}

export interface EstadoZeragem {
  status: "NUNCA" | "EXECUTANDO" | "CONCLUIDA" | "FALHOU";
  usuarioNome?: string;
  iniciadaEm?: string;
  concluidaEm?: string;
  backup?: string;
  erro?: string;
  /** Linhas apagadas por tabela, quando concluída. */
  apagadas?: Record<string, number>;
  /** Onde a execução está (EXECUTANDO). */
  etapa?: string;
  contagens: ContagemTabela[];
  importacaoEmAndamento: boolean;
}

/** Erro com frase pronta para a tela. */
export class RecusaZeragem extends Error {}

/** Contagem rápida, pelos metadados: o `count(*)` de 167 mil conexos demora. */
async function contar(): Promise<ContagemTabela[]> {
  const rows = await query<{ tabela: string; linhas: number }>(
    `select t.name as tabela, sum(p.rows) as linhas
       from sys.tables t
       join sys.partitions p on p.object_id = t.object_id and p.index_id in (0, 1)
      where t.name in (${TABELAS_DA_CARGA.map((_, i) => `@p${i}`).join(", ")})
      group by t.name`,
    TABELAS_DA_CARGA.map((tabela) => tabela.tabela),
  );
  const por = new Map(rows.map((linha) => [linha.tabela, Number(linha.linhas)]));
  return TABELAS_DA_CARGA.map((tabela) => ({ ...tabela, linhas: por.get(tabela.tabela) ?? 0 }));
}

/** O que a última execução deixou em `resultado`. */
interface Resultado {
  etapa?: string;
  apagadas?: Record<string, number>;
}

export async function estadoZeragem(): Promise<EstadoZeragem> {
  const [tarefa, trava, contagens] = await Promise.all([
    queryOne<{
      status: EstadoZeragem["status"];
      usuario_nome: string | null;
      usuario: string;
      iniciada_em: Date;
      concluida_em: Date | null;
      arquivo_backup: string | null;
      resultado: string | null;
      erro: string | null;
    }>(`select * from tarefas_avulsas where chave = @p0`, [CHAVE_ZERAR_CARGA]),
    queryOne<{ n: number }>(`select count(*) as n from conexos_import where ${TRAVA_VIVA}`),
    contar(),
  ]);
  const importacaoEmAndamento = Number(trava?.n ?? 0) > 0;
  if (!tarefa) return { status: "NUNCA", contagens, importacaoEmAndamento };
  const resultado: Resultado = tarefa.resultado ? JSON.parse(tarefa.resultado) : {};
  return {
    status: tarefa.status,
    usuarioNome: tarefa.usuario_nome ?? tarefa.usuario,
    iniciadaEm: new Date(tarefa.iniciada_em).toISOString(),
    concluidaEm: tarefa.concluida_em ? new Date(tarefa.concluida_em).toISOString() : undefined,
    backup: tarefa.arquivo_backup ?? undefined,
    erro: tarefa.erro ?? undefined,
    apagadas: resultado.apagadas,
    etapa: resultado.etapa,
    contagens,
    importacaoEmAndamento,
  };
}

/**
 * Começa a zeragem e volta logo; o trabalho segue em segundo plano.
 *
 * A marcação EXECUTANDO e a conferência da trava de importação são UMA
 * instrução (o mesmo `updlock, holdlock` da aquisição da trava em
 * import-actions.ts): uma importação e a zeragem não começam juntas.
 */
export async function iniciarZeragem(usuario: {
  /** Para o histórico de alterações (1.4.30); os scripts de teste não têm. */
  userId?: string | null;
  login: string;
  nome: string;
}): Promise<void> {
  // Lido ANTES da tomada: a desistência da dona conta a partir daqui (1.4.36).
  const tomadaEm = Date.now();
  const tomou = await execute(
    `merge tarefas_avulsas with (holdlock) as t
     using (select @p0 as chave) as s on t.chave = s.chave
     when matched and t.status = N'FALHOU'
          and not exists (select 1 from conexos_import with (updlock, holdlock) where ${TRAVA_VIVA})
       then update set status = N'EXECUTANDO', processo = left(@p1, 40), usuario = @p2, usuario_nome = @p3,
                       iniciada_em = sysdatetimeoffset(), concluida_em = null, erro = null,
                       arquivo_backup = null, resultado = null, ${sqlTomarPosse("@p1")}
     when not matched
          and not exists (select 1 from conexos_import with (updlock, holdlock) where ${TRAVA_VIVA})
       then insert (chave, status, processo, usuario, usuario_nome, dono, vivo_ate)
            values (@p0, N'EXECUTANDO', left(@p1, 40), @p2, @p3, @p1,
                    dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset()));`,
    [CHAVE_ZERAR_CARGA, PROCESSO, usuario.login, usuario.nome],
  );
  if (tomou === 0) {
    const estado = await estadoZeragem();
    if (estado.status === "CONCLUIDA")
      throw new RecusaZeragem("Os dados da carga já foram zerados.");
    if (estado.status === "EXECUTANDO") throw new RecusaZeragem("A zeragem já está em andamento.");
    throw new RecusaZeragem(
      "Há uma importação em andamento. Espere ela terminar (ou libere a trava acima) e tente de novo.",
    );
  }
  // A posse (dono + pulso) vale enquanto a zeragem roda (1.4.36): a outra
  // máquina só a marca FALHOU se o prazo vencer, e esta nunca grava depois de
  // perdê-la.
  const posse = iniciarPulso("tarefas_avulsas", "chave", CHAVE_ZERAR_CARGA, tomadaEm);
  void executar(usuario, posse)
    .catch(() => {
      // `executar` já registra a falha na tarefa e em Administração › Erros.
    })
    .finally(() => posse.soltar());
}

/** Só grava se a zeragem ainda é deste processo; sem posse, aborta sem registrar erro. */
async function anotar(resultado: Resultado, extra: { backup?: string } = {}): Promise<void> {
  const gravou = await execute(
    `update tarefas_avulsas set resultado = @p1, arquivo_backup = coalesce(@p2, arquivo_backup)
      where chave = @p0 and dono = @p3`,
    [CHAVE_ZERAR_CARGA, JSON.stringify(resultado), extra.backup ?? null, PROCESSO],
  );
  if (!gravou) throw semPosse();
}

/**
 * Os cadastros que a zeragem apaga e que vão para o histórico de alterações
 * (1.4.30): uma linha de exclusão por registro, como no desfazer de uma carga.
 */
const CADASTRO_DA_TABELA: Partial<Record<string, CadastroHistorico>> = {
  contratos: "contratos",
  produtos: "produtos",
  pessoas: "pessoas",
};

/**
 * Contratos (com as partes) e produtos (com licenciamentos, reexibições e o
 * elenco pela quantidade) na forma da tela, lidos ANTES de apagar qualquer
 * coisa: as filhas saem primeiro, e depois não haveria o que fotografar.
 */
async function fotografiasAntesDeZerar(): Promise<Map<string, Fotografia>> {
  const { executorDireto } = await import("@/lib/historico/registrar");
  const { fotografiasDeContratos } = await import("@/lib/contratos/historico");
  const { fotografiasDeProdutos } = await import("@/lib/produtos/historico");
  const ids = async (tabela: string) =>
    (await query<{ id: string }>(`select id from dbo.[${tabela}]`)).map((linha) => linha.id);
  const fotos = new Map<string, Fotografia>();
  for (const [id, foto] of await fotografiasDeContratos(executorDireto, await ids("contratos")))
    fotos.set(`contratos:${id}`, foto);
  for (const [id, foto] of await fotografiasDeProdutos(
    executorDireto,
    await ids("produtos"),
    "contagem",
  ))
    fotos.set(`produtos:${id}`, foto);
  return fotos;
}

async function executar(
  usuario: {
    userId?: string | null;
    login: string;
    nome: string;
  },
  posse: Posse,
): Promise<void> {
  const login = usuario.login;
  const autor = { userId: usuario.userId ?? null, login: usuario.login, nome: usuario.nome };
  const resultado: Resultado = { etapa: "Fazendo o backup do banco", apagadas: {} };
  try {
    await anotar(resultado);
    const backup = await fazerBackup();
    if (posse.sinal.aborted) throw semPosse();
    resultado.etapa = "Apagando";
    await anotar(resultado, { backup });

    const { registrarVarias } = await import("@/lib/historico/registrar");
    const { descricaoContrato } = await import("@/lib/contratos/historico");
    const fotos = await fotografiasAntesDeZerar();
    for (const { tabela, rotulo } of TABELAS_DA_CARGA) {
      resultado.etapa = `Apagando: ${rotulo}`;
      await anotar(resultado);
      const cadastro = CADASTRO_DA_TABELA[tabela];
      let total = 0;
      for (;;) {
        // Perdeu a posse: para antes do próximo lote (1.4.36).
        if (posse.sinal.aborted) throw semPosse();
        // Lotes + CHECKPOINT: no modelo SIMPLE o log é reaproveitado entre um
        // lote e outro, em vez de crescer com 167 mil conexos de uma vez.
        let apagadas: number;
        if (cadastro) {
          // Cadastro: o lote apagado e o histórico dele na mesma transação.
          apagadas = await withTransaction(async (transacao) => {
            const linhas = await transacao.query<Fotografia & { id: string }>(
              `delete top (${LOTE}) from dbo.[${tabela}] output deleted.*`,
            );
            await registrarVarias(
              transacao,
              linhas.map((linha) => ({
                autor,
                cadastro,
                registroId: String(linha.id),
                antes: fotos.get(`${tabela}:${linha.id}`) ?? linha,
                depois: null,
                descricao: tabela === "contratos" ? descricaoContrato(linha) : undefined,
                origem: "zerar_carga",
              })),
            );
            return linhas.length;
          });
          await execute(`checkpoint`);
        } else {
          apagadas = await execute(`delete top (${LOTE}) from dbo.[${tabela}]; checkpoint;`);
        }
        total += apagadas;
        if (apagadas < LOTE) break;
      }
      resultado.apagadas![tabela] = total;
    }
    // A carga também alinha a sequence pelo maior ID (sequencia-ids.ts); com a
    // base vazia, recomeçar do 1 deixa o painel de Numeração coerente já agora.
    if (posse.sinal.aborted) throw semPosse();
    await execute(`alter sequence conexos_id_seq restart with 1`);

    resultado.etapa = undefined;
    // `dono = @p2`: quem perdeu a posse nunca marca a tarefa concluída.
    const concluiu = await execute(
      `update tarefas_avulsas
          set status = N'CONCLUIDA', concluida_em = sysdatetimeoffset(), resultado = @p1
        where chave = @p0 and dono = @p2`,
      [CHAVE_ZERAR_CARGA, JSON.stringify(resultado), PROCESSO],
    );
    if (!concluiu) throw semPosse();
    informar("zerar_carga.concluida", { apagadas: resultado.apagadas });
  } catch (erro) {
    // Sem a posse (1.4.36): quem tomou a tarefa a termina ou a marca FALHOU.
    // Não é defeito desta máquina: nada é gravado nem vai para Administração › Erros.
    if (posse.perdida() || (erro instanceof Error && erro.name === "AbortError")) {
      avisar("zerar_carga.sem_posse", erro);
      return;
    }
    const msg = erro instanceof Error ? erro.message : String(erro);
    await execute(
      `update tarefas_avulsas set status = N'FALHOU', erro = @p1, resultado = @p2
        where chave = @p0 and dono = @p3`,
      [
        CHAVE_ZERAR_CARGA,
        `${resultado.etapa ?? ""}: ${msg}`.slice(0, 2000),
        JSON.stringify(resultado),
        PROCESSO,
      ],
    ).catch(() => {});
    const { registrarErro } = await import("@/lib/log");
    await registrarErro("Zerar dados da carga", erro, {
      usuario: login,
      contexto: { ...resultado },
    });
    throw erro;
  }
}

/**
 * Backup completo antes de apagar, como o diário (installer/backup-rotina.mjs):
 * na pasta SG_BACKUP_DIR ou na padrão da instância, com CHECKSUM, e com
 * COMPRESSION quando a edição permite. COPY_ONLY para não mexer na cadeia de
 * backups do DBA. O nome não tem o prefixo do diário: a retenção não o apaga.
 */
async function fazerBackup(): Promise<string> {
  const banco = process.env.SQLSERVER_DATABASE!;
  let pasta = process.env.SG_BACKUP_DIR || "";
  if (!pasta) {
    const linha = await queryOne<{ p: string | null }>(
      `select cast(serverproperty('InstanceDefaultBackupPath') as nvarchar(4000)) as p`,
    );
    pasta = linha?.p ?? "";
  }
  const sep = pasta.includes("/") ? "/" : "\\";
  if (pasta && !pasta.endsWith(sep)) pasta += sep;
  const agora = new Date();
  const p2 = (numero: number) => String(numero).padStart(2, "0");
  const carimbo = `${agora.getFullYear()}${p2(agora.getMonth() + 1)}${p2(agora.getDate())}_${p2(agora.getHours())}${p2(agora.getMinutes())}`;
  const destino = `${pasta}${banco}_antes-de-zerar-carga_${carimbo}.bak`;

  // Um banco grande passa dos 5 min do timeout padrão: request próprio, sem teto.
  const pool = await getPool();
  const comando = (comprimir: boolean) => {
    const req = pool.request();
    (req as unknown as { timeout: number }).timeout = 0;
    req.input("arquivo", destino);
    return req.query(
      `backup database [${banco.replace(/]/g, "]]")}] to disk = @arquivo ` +
        `with copy_only, init, checksum${comprimir ? ", compression" : ""}, ` +
        `name = N'SGConexos - antes de zerar os dados da carga'`,
    );
  };
  try {
    await comando(true);
  } catch (erro) {
    // 1844: o SQL Server Express não comprime.
    if (!/compression/i.test(String((erro as Error)?.message))) throw erro;
    await comando(false);
  }
  return destino;
}

/** De quanto em quanto tempo, no máximo, um processo confere a zeragem. */
const INTERVALO_RECUPERACAO_MS = 60_000;
let ultimaRecuperacao = 0;

/**
 * Uma zeragem EXECUTANDO sem dono vivo morreu com ele: vira FALHOU, para a
 * importação destravar e o botão voltar. Com duas máquinas (1.4.36) a decisão é
 * pelo `dono` do banco, e não pela memória deste processo: a zeragem viva da
 * outra máquina não é tocada, e a de uma máquina que morreu é marcada só
 * depois que o prazo vence (o da MESMA máquina com outro processo, na hora).
 * Como o prazo pode vencer a qualquer hora, roda de novo a cada minuto, e não
 * só uma vez por processo. A condição está no próprio `update`, atômica.
 * Nunca lança.
 */
export async function recuperarZeragem(): Promise<void> {
  const agora = Date.now();
  if (ultimaRecuperacao && agora - ultimaRecuperacao < INTERVALO_RECUPERACAO_MS) return;
  ultimaRecuperacao = agora;
  try {
    await execute(
      `if object_id('dbo.tarefas_avulsas', 'U') is not null
         update tarefas_avulsas
            set status = N'FALHOU', dono = null, vivo_ate = null,
                erro = N'O servidor foi reiniciado no meio. Zere de novo para continuar de onde parou.'
          where status = N'EXECUTANDO' and not ${sqlDonoVivo("@p0", "@p1")}`,
      [instancia(), nomeInstancia()],
    );
  } catch (erro) {
    avisar("zerar_carga.recuperacao_falhou", erro);
  }
}
