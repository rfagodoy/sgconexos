/**
 * As exportações de Conexos em segundo plano (1.4.27). SÓ SERVIDOR: carregue
 * com `await import()`.
 *
 * A pessoa pede a planilha e continua usando o sistema; o servidor a gera num
 * arquivo temporário e a tela avisa quando está pronta.
 *
 *   • UMA geração por vez no servidor inteiro; as outras esperam na fila. Cada
 *     uma é uma consulta longa no banco — duas ao mesmo tempo disputariam o
 *     mesmo disco e a mesma memória do SQL Server.
 *   • Uma em andamento por pessoa.
 *   • O arquivo pronto fica guardado por duas horas, e no máximo os dois mais
 *     recentes de cada pessoa.
 *   • As tarefas vivem na memória do processo: se o serviço reinicia, somem, e
 *     os arquivos que sobraram são apagados na primeira exportação seguinte.
 *     Basta pedir de novo.
 */
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { nanoid } from "nanoid";
import { query } from "@/db/client";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import type { ExportacaoDeConexos, SituacaoDaExportacao } from "./protocolo-exportacao";
import type { ColunaPedida, ConsultaDaGrade } from "./exportacao-planilha";

const PASTA = join(pastaTemporaria(), "sgconexos-exportacoes");
const GUARDAR_POR_MS = 2 * 60 * 60 * 1000;
const PRONTAS_POR_PESSOA = 2;

interface Tarefa {
  id: string;
  userId: string;
  login: string;
  situacao: SituacaoDaExportacao;
  linhas: number;
  total: number;
  bytes: number;
  erro: string;
  baixada: boolean;
  pedidaEm: Date;
  terminadaEm: Date | null;
  arquivo: string;
  colunas: ColunaPedida[];
  consulta: ConsultaDaGrade;
  cancelar: AbortController;
}

interface Estado {
  tarefas: Map<string, Tarefa>;
  fila: Promise<void>;
  pastaLimpa: Promise<void> | null;
  faxina: ReturnType<typeof setInterval> | null;
}

// Em `globalThis` para sobreviver à recarga de módulos do ambiente de
// desenvolvimento; em produção é só um objeto do processo.
const estado: Estado = ((globalThis as { __sgExportacoes?: Estado }).__sgExportacoes ??= {
  tarefas: new Map(),
  fila: Promise.resolve(),
  pastaLimpa: null,
  faxina: null,
});

const publica = (tarefa: Tarefa): ExportacaoDeConexos => ({
  id: tarefa.id,
  situacao: tarefa.situacao,
  linhas: tarefa.linhas,
  total: tarefa.total,
  bytes: tarefa.bytes,
  erro: tarefa.erro,
  baixada: tarefa.baixada,
  pedidaEm: tarefa.pedidaEm.toISOString(),
});
const emAndamento = (tarefa: Tarefa) => tarefa.situacao === "FILA" || tarefa.situacao === "GERANDO";

async function descartar(tarefa: Tarefa): Promise<void> {
  estado.tarefas.delete(tarefa.id);
  await rm(tarefa.arquivo, { force: true }).catch(() => {});
}

/** Apaga o que venceu. Roda a cada cinco minutos enquanto houver tarefa. */
async function faxinar(): Promise<void> {
  const agora = Date.now();
  for (const tarefa of [...estado.tarefas.values()]) {
    if (tarefa.terminadaEm && agora - tarefa.terminadaEm.getTime() > GUARDAR_POR_MS)
      await descartar(tarefa);
  }
  if (estado.tarefas.size === 0 && estado.faxina) {
    clearInterval(estado.faxina);
    estado.faxina = null;
  }
}

async function gerar(tarefa: Tarefa): Promise<void> {
  if (tarefa.situacao !== "FILA") return; // cancelada enquanto esperava
  tarefa.situacao = "GERANDO";
  try {
    const { gravarPlanilhaConexos, sqlDaExportacao } = await import("./exportacao-planilha");
    const sql = await sqlDaExportacao(tarefa.colunas, tarefa.consulta);
    const [conta] = await query<{ n: number }>(sql.contagem, sql.params);
    tarefa.total = Number(conta?.n ?? 0);
    const resultado = await gravarPlanilhaConexos({
      destino: tarefa.arquivo,
      colunas: tarefa.colunas,
      consulta: tarefa.consulta,
      sinal: tarefa.cancelar.signal,
      aoProgredir: (linhasGravadas) => {
        tarefa.linhas = linhasGravadas;
      },
    });
    tarefa.linhas = resultado.linhas;
    // O total era uma contagem feita antes; o que vale é o que foi gravado.
    tarefa.total = resultado.linhas;
    tarefa.bytes = resultado.bytes;
    tarefa.situacao = "PRONTA";
  } catch (erro) {
    await rm(tarefa.arquivo, { force: true }).catch(() => {});
    if (tarefa.cancelar.signal.aborted) {
      tarefa.situacao = "CANCELADA";
    } else {
      tarefa.situacao = "ERRO";
      // Mensagem escrita para a pessoa (o limite de linhas do Excel) passa
      // como está; o resto vira o aviso genérico, com o detalhe no registro.
      const paraAPessoa = erro instanceof Error && /Aplique um filtro|4 GB/.test(erro.message);
      tarefa.erro = paraAPessoa
        ? (erro as Error).message
        : "Não foi possível gerar a planilha. O erro foi registrado em Administração › Erros.";
      if (!paraAPessoa) {
        const { registrarErro } = await import("@/lib/log");
        await registrarErro("Exportação de conexos", erro).catch(() => {});
      }
    }
  } finally {
    tarefa.terminadaEm = new Date();
  }
}

export async function iniciarExportacao(
  sessao: Sessao,
  pedido: { colunas: ColunaPedida[] } & ConsultaDaGrade,
): Promise<ExportacaoDeConexos> {
  const minhas = [...estado.tarefas.values()].filter(
    (existente) => existente.userId === sessao.userId,
  );
  if (minhas.some(emAndamento))
    throw new ErroHttp(409, "Você já tem uma exportação em andamento. Aguarde ela terminar.");

  // Sobras de um processo anterior: ninguém mais as alcança.
  estado.pastaLimpa ??= rm(PASTA, { recursive: true, force: true })
    .catch(() => {})
    .then(() => mkdir(PASTA, { recursive: true }))
    .then(() => {});
  await estado.pastaLimpa;

  // Ficam as mais recentes; a que entra agora ocupa uma vaga.
  const terminadas = minhas
    .filter((existente) => !emAndamento(existente))
    .sort((primeira, segunda) => segunda.pedidaEm.getTime() - primeira.pedidaEm.getTime());
  for (const velha of terminadas.slice(PRONTAS_POR_PESSOA - 1)) await descartar(velha);

  const id = nanoid();
  const { colunas, ...consulta } = pedido;
  const tarefa: Tarefa = {
    id,
    userId: sessao.userId,
    login: sessao.login,
    situacao: "FILA",
    linhas: 0,
    total: 0,
    bytes: 0,
    erro: "",
    baixada: false,
    pedidaEm: new Date(),
    terminadaEm: null,
    arquivo: join(PASTA, `${id}.xlsx`),
    colunas,
    consulta,
    cancelar: new AbortController(),
  };
  estado.tarefas.set(id, tarefa);
  estado.fila = estado.fila.then(() => gerar(tarefa)).catch(() => {});
  estado.faxina ??= setInterval(() => void faxinar(), 5 * 60 * 1000);
  estado.faxina.unref?.();
  return publica(tarefa);
}

/** As exportações da pessoa, da mais recente para a mais antiga. */
export function listarExportacoes(userId: string): ExportacaoDeConexos[] {
  return [...estado.tarefas.values()]
    .filter((tarefa) => tarefa.userId === userId)
    .sort((primeira, segunda) => segunda.pedidaEm.getTime() - primeira.pedidaEm.getTime())
    .map(publica);
}

export function cancelarExportacao(userId: string, id: string): void {
  const tarefa = estado.tarefas.get(id);
  if (!tarefa || tarefa.userId !== userId || !emAndamento(tarefa)) return;
  if (tarefa.situacao === "FILA") {
    tarefa.situacao = "CANCELADA";
    tarefa.terminadaEm = new Date();
  }
  tarefa.cancelar.abort();
}

/** O arquivo pronto, para o download. `null` se não existe ou não é da pessoa. */
export function arquivoDaExportacao(
  userId: string,
  id: string,
): { caminho: string; bytes: number; marcarBaixada: () => void } | null {
  const tarefa = estado.tarefas.get(id);
  if (!tarefa || tarefa.userId !== userId || tarefa.situacao !== "PRONTA") return null;
  return {
    caminho: tarefa.arquivo,
    bytes: tarefa.bytes,
    marcarBaixada: () => {
      tarefa.baixada = true;
    },
  };
}
