/**
 * A conferência em SEGUNDO PLANO (1.1.15). Só do servidor.
 *
 *   LENDO       acha o cabeçalho e reconhece as colunas; se alguma não foi
 *               reconhecida, para em COLUNAS e espera o usuário apontar
 *   LENDO       lê as linhas do recorte para `conferencias_sp`
 *   COMPARANDO  casa com os conexos em lotes e acha o motivo de cada diferença
 *   PRONTA      grava motivos, linhas e resumo; apaga a área temporária
 *
 * Como a importação, roda fora da requisição: o botão só dispara e a tela
 * acompanha pelo `andamento`. `executarConferencia` nunca rejeita — o erro vira
 * status ERRO com a mensagem. Se nem o ERRO puder ser gravado (banco sem
 * espaço), o motivo fica em memória (`em-execucao.ts`) e a tela o mostra.
 *
 * Com dono (1.4.36): quem dispara já criou (ou retomou) a conferência com a
 * posse deste processo (`dono`/`vivo_ate`); aqui o pulso a renova. Toda
 * gravação de estado é condicional a `dono = eu`, e as gravações em lote
 * conferem o sinal antes: perdida a posse, a conferência para sem gravar mais
 * nada — nem o ERRO, nem Administração › Erros. A planilha vem do banco
 * (`conferencias_arquivo`, migração 056) para um temporário local, só
 * enquanto esta execução roda.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bulkInsertRows, execute, query, queryOne, type BulkColumn } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
import { instancia } from "@/lib/instancia";
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { iniciarPulso, type Posse } from "@/lib/trava-com-dono";
import type { CalculadosInput } from "../calculados";
import { buildApplies } from "../columns-sql";
import {
  CALC_IDS,
  FROM_INSUMOS,
  INSUMOS,
  SELECT_CALCULADAS,
  SELECT_INSUMOS,
  insumosDaLinha,
} from "../insumos-rf007";
import {
  CAMPOS_OBRIGATORIOS,
  COLUNA_DO_CAMPO,
  reconhecerColunas,
  type Campo,
  type InsumoSp,
} from "./colunas";
import { comecou, registrarParada } from "./em-execucao";
import { lerCabecalhoSp, lerLinhasSp, type LinhaSp } from "./leitura";
import {
  analisarConexo,
  descreverMotivo,
  descreverSoUmLado,
  efeitoDoConexo,
  ehCorrigivel,
  formatarInsumo,
  rotuloDoInsumo,
  type ConexoParaConferir,
  type MotivoDoConexo,
} from "./motivos";
import {
  CALCULADAS_TEXTO,
  type CalcId,
  type ExemploMotivo,
  type Motivo,
  type OndeCorrigir,
  type ResumoConferencia,
  type TotalColuna,
} from "./tipos";
import { comoNumero, formatarColuna, normalizarTexto } from "./valores";
import { avisar } from "@/lib/aviso";

export const FASES_CONFERENCIA = {
  lendo: "Lendo a planilha",
  comparando: "Comparando os valores",
  faltando: "Procurando os conexos que faltam",
  concluindo: "Concluindo",
} as const;

const LOTE = 2_000;

/** O número com todas as casas que ele tem, em pt-BR. */
const casasTodas = (valor: unknown) =>
  comoNumero(valor).toLocaleString("pt-BR", { maximumFractionDigits: 15 });

/** Insumos que vêm do próprio conexo, do produto e do contrato (para "alterado depois"). */
const DO_CONEXO: ReadonlySet<keyof CalculadosInput> = new Set([
  "variacao",
  "situacaoNome",
  "totalMediaAplicacaoPeriodo",
  "mediaUltimas12",
  "valorRetribuicaoMensal",
  "considerar",
  "origemDespesaNome",
  // Do conexo desde a 1.3.0 (migração 036); a venda bruta, desde a 1.4.6 (040).
  "totalPagoElenco",
  "vendaBruta",
  "taxaConversao",
  "deducoes",
  "capitulosReexibidos",
]);
const DO_PRODUTO: ReadonlySet<keyof CalculadosInput> = new Set(["numeroCapitulos", "obra"]);
const DO_CONTRATO: ReadonlySet<keyof CalculadosInput> = new Set([
  "percSobreReexibicao",
  "percSobreReexibicaoParcial",
  "percSobreVenda",
  "instrumentoLicenciamento",
]);

interface ColunasGravadas {
  linha: number;
  cabecalho: string[];
  exemplos: string[][];
  indices: Partial<Record<Campo, number>>;
  faltando: Campo[];
  /** Campos que o usuário disse não estarem na planilha. */
  ignorados?: Campo[];
  respondido?: boolean;
  origens?: string[];
}

/** O erro de quem parou porque a conferência não é mais deste processo (1.4.36). */
function semPosse(id: string): Error {
  const erro = new Error(`A conferência ${id} não é mais deste servidor.`);
  erro.name = "AbortError";
  return erro;
}

/**
 * Grava no cabeçalho da conferência só se ela ainda é deste processo (1.4.36).
 * `texto` é um `update conferencias set … where id = @p0` sem o fim: a guarda
 * do dono entra aqui, com o último parâmetro. Nenhuma linha = posse perdida.
 */
async function gravar(texto: string, params: unknown[]): Promise<void> {
  const linhas = await execute(`${texto} and dono = @p${params.length}`, [...params, instancia()]);
  if (!linhas) throw semPosse(String(params[0]));
}

async function andamento(id: string, progresso: { fase: string; feitas?: number; total?: number }) {
  await gravar(`update conferencias set andamento = @p1 where id = @p0`, [
    id,
    JSON.stringify(progresso),
  ]);
}

/** Grava o ERRO, se a conferência ainda é deste processo; sem a posse, nada. */
async function falhar(id: string, mensagem: string) {
  await execute(
    `update conferencias set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset()
      where id = @p0 and dono = @p2`,
    [id, mensagem.slice(0, 1000), instancia()],
  );
}

/** Apaga a área temporária e a planilha guardada (1.4.36: no banco). */
async function limparTemporarios(id: string) {
  try {
    while (
      (await execute(`delete top (20000) from conferencias_sp where conferencia_id = @p0`, [id])) >
      0
    );
  } catch (erro) {
    avisar("conferencia.area_temporaria_nao_limpa", erro, { id });
  }
  await execute(`delete from conferencias_arquivo where conferencia_id = @p0`, [id]).catch((erro) =>
    avisar("conferencia.planilha_nao_apagada", erro, { id }),
  );
}

const COLS_SP: BulkColumn[] = [
  { name: "conferencia_id", type: "nvarchar", nullable: false },
  { name: "ordem", type: "int", nullable: false },
  { name: "conexo_id", type: "nvarchar", nullable: false },
  { name: "valores", type: "nvarcharmax", nullable: false },
];
const COLS_LINHA: BulkColumn[] = [
  { name: "conferencia_id", type: "nvarchar", nullable: false },
  { name: "conexo_id", type: "nvarchar", nullable: false },
  { name: "motivo", type: "nvarchar", nullable: false },
  { name: "dados", type: "nvarcharmax", nullable: false },
];

/** Acumulador de um motivo durante a comparação. */
interface Acumulado {
  base: MotivoDoConexo | null;
  ladoUnico?: "so_sharepoint:excluido" | "so_sharepoint" | "so_sistema";
  linhas: number;
  efeito: Partial<Record<CalcId, number>>;
  textos: Set<CalcId>;
  exemplo?: ExemploMotivo & { peso: number };
}

/** O que fica gravado de cada conexo diferente, em `conferencias_linhas.dados`. */
export interface DadosLinha {
  /** Obra. */
  o: string;
  /** Colunas que diferem: [sistema, SharePoint]. */
  d: Partial<Record<CalcId, [unknown, unknown]>>;
  /** Insumos diferentes, na escala do sistema: [sistema, SharePoint]. */
  i: Partial<Record<keyof CalculadosInput, [unknown, unknown]>>;
}

/**
 * Roda a conferência `id`, que quem chama acabou de criar ou retomar com a
 * posse deste processo (1.4.36). `tomadaEm` é o `Date.now()` lido ANTES da
 * instrução que tomou a posse (ver `iniciarPulso`).
 */
export async function executarConferencia(id: string, tomadaEm: number): Promise<void> {
  comecou(id);
  const posse: Posse = iniciarPulso("conferencias", "id", id, tomadaEm);
  let pasta: string | null = null;
  let semAPosse = false;
  try {
    const cab = await queryOne<{
      alcance: string;
      import_id: string | null;
      colunas: string | null;
    }>(`select alcance, import_id, colunas from conferencias where id = @p0`, [id]);
    const guardada = await queryOne<{ conteudo: Buffer }>(
      `select conteudo from conferencias_arquivo where conferencia_id = @p0`,
      [id],
    );
    if (!cab || !guardada?.conteudo)
      return void (await falhar(
        id,
        "O arquivo da conferência não está mais disponível. Envie a planilha de novo.",
      ));
    // A leitura é em fluxo, de um arquivo: a planilha guardada vai para um
    // temporário DESTA máquina, apagado no fim desta execução.
    pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-conferencia-"));
    const arquivo = join(pasta, "sharepoint.xlsx");
    await writeFile(arquivo, guardada.conteudo);
    await gravar(`update conferencias set status = 'LENDO' where id = @p0`, [id]);
    await andamento(id, { fase: FASES_CONFERENCIA.lendo });

    // ── 1. Cabeçalho e colunas ─────────────────────────────────────────────
    const anterior: ColunasGravadas | null = cab.colunas ? JSON.parse(cab.colunas) : null;
    const cabecalho = await lerCabecalhoSp(arquivo);
    if (!cabecalho)
      return void (await falhar(
        id,
        "Não encontramos o cabeçalho da planilha do SharePoint nas primeiras 20 linhas. Confira se é a planilha exportada do SharePoint.",
      ));
    const escolhidas = Object.fromEntries(
      (
        await query<{ campo: string; cabecalho: string }>(
          `select campo, cabecalho from conferencias_colunas`,
        )
      ).map((linha) => [linha.campo, linha.cabecalho]),
    ) as Partial<Record<Campo, string>>;
    const rec = reconhecerColunas(cabecalho.cabecalho, escolhidas);
    const ignorados = new Set<Campo>(anterior?.ignorados ?? []);
    const faltando = rec.faltando.filter((campo) => !ignorados.has(campo));
    const gravadas: ColunasGravadas = {
      linha: cabecalho.linha,
      cabecalho: cabecalho.cabecalho,
      exemplos: cabecalho.exemplos,
      indices: rec.indices,
      faltando,
      ignorados: [...ignorados],
      respondido: anterior?.respondido,
    };
    if (faltando.length && !anterior?.respondido) {
      await gravar(
        `update conferencias set status = 'COLUNAS', colunas = @p1, andamento = null where id = @p0`,
        [id, JSON.stringify(gravadas)],
      );
      return; // a tela pergunta; `responderColunas` dispara de novo
    }
    const semObrigatorio = CAMPOS_OBRIGATORIOS.filter((campo) => rec.indices[campo] === undefined);
    if (semObrigatorio.length)
      return void (await falhar(
        id,
        `A planilha não tem ${semObrigatorio.map((campo) => `“${COLUNA_DO_CAMPO.get(campo)?.rotulo}”`).join(" nem ")}, sem ${semObrigatorio.length === 1 ? "a qual" : "as quais"} não há como conferir.`,
      ));
    const colunas = CALC_IDS.filter((coluna) => rec.indices[coluna] !== undefined);
    if (!colunas.length)
      return void (await falhar(
        id,
        "A planilha não tem nenhuma das 19 colunas calculadas para comparar.",
      ));

    // ── 2. Recorte ─────────────────────────────────────────────────────────
    let idsDaCarga: Set<string> | null = null;
    let fimDaCarga: Date | null = null;
    let origens: string[] = [];
    if (cab.alcance === "CARGA" && cab.import_id) {
      const ids = await query<{ id: string }>(
        `select valor as id from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'
         union
         select registro_id from conexos_import_alteracoes where import_id = @p0 and entidade = 'conexo'`,
        [cab.import_id],
      );
      idsDaCarga = new Set(ids.map((linha) => String(linha.id)));
      const au = await queryOne<{ criado_em: Date; duracao_ms: number | null }>(
        `select top 1 criado_em, duracao_ms from conexos_audit where import_id = @p0 order by criado_em desc`,
        [cab.import_id],
      );
      // Uma folga de 2 minutos: as últimas gravações da carga acontecem um
      // pouco depois do que a duração registra.
      if (au)
        fimDaCarga = new Date(new Date(au.criado_em).getTime() + (au.duracao_ms ?? 0) + 120_000);
    } else {
      const os = await query<{ nome: string }>(
        `select distinct ${INSUMOS.origemDespesaNome} as nome ${FROM_INSUMOS}`,
      );
      origens = os.map((origem) => origem.nome).filter(Boolean);
    }
    const origensNorm = new Set(origens.map(normalizarTexto));
    gravadas.origens = origens;
    await gravar(`update conferencias set colunas = @p1 where id = @p0`, [
      id,
      JSON.stringify(gravadas),
    ]);

    // ── 3. Linhas do SharePoint ────────────────────────────────────────────
    const vistos = new Set<string>();
    let ordem = 0;
    let repetidos = 0;
    const filtro = (linha: LinhaSp) => {
      if (idsDaCarga) {
        if (!idsDaCarga.has(linha.id)) return false;
      } else if (!origensNorm.has(normalizarTexto(linha.valores.origemDespesaNome))) return false;
      if (vistos.has(linha.id)) {
        repetidos++;
        return false;
      }
      vistos.add(linha.id);
      return true;
    };
    const indicesUsados = Object.fromEntries(
      Object.entries(rec.indices).filter(([campo]) => !ignorados.has(campo as Campo)),
    ) as Partial<Record<Campo, number>>;
    await lerLinhasSp(arquivo, cabecalho.linha, indicesUsados, filtro, async (linhas, lidas) => {
      posse.sinal.throwIfAborted();
      await bulkInsertRows(
        "conferencias_sp",
        COLS_SP,
        linhas.map((linha) => [id, ++ordem, linha.id, JSON.stringify(linha.valores)]),
      );
      await andamento(id, { fase: FASES_CONFERENCIA.lendo, feitas: lidas });
    });

    // ── 4. Comparação em lotes ─────────────────────────────────────────────
    await gravar(`update conferencias set status = 'COMPARANDO' where id = @p0`, [id]);
    const total = ordem;
    const funcoes = new Map(
      (
        await query<{ nome: string; considerar: string | null }>(
          `select nome, JSON_VALUE(extra, '$.considerar') as considerar from funcoes`,
        )
      ).map((funcao) => [normalizarTexto(funcao.nome), funcao.considerar]),
    );
    const applies = buildApplies([...CALC_IDS, "contratante"]);
    const insumosSp = (Object.keys(INSUMOS) as (keyof CalculadosInput)[]).filter(
      (insumo) => insumo !== "considerar" && indicesUsados[insumo as InsumoSp] !== undefined,
    );
    const temFuncao = indicesUsados.funcao !== undefined;

    const totais: Partial<Record<CalcId, TotalColuna>> = {};
    for (const coluna of colunas)
      if (!CALCULADAS_TEXTO.has(coluna))
        totais[coluna] = { sistema: 0, sharepoint: 0, diferenca: 0, conexos: 0 };
    const motivos = new Map<string, Acumulado>();
    const acumular = (
      chave: string,
      base: MotivoDoConexo | null,
      efeito: Partial<Record<CalcId, number>>,
      textos: CalcId[],
      exemplo: ExemploMotivo,
      ladoUnico?: Acumulado["ladoUnico"],
    ) => {
      const acumulado = motivos.get(chave) ?? {
        base,
        ladoUnico,
        linhas: 0,
        efeito: {},
        textos: new Set(),
      };
      acumulado.linhas++;
      let peso = 0;
      for (const [coluna, valor] of Object.entries(efeito) as [CalcId, number][]) {
        acumulado.efeito[coluna] = (acumulado.efeito[coluna] ?? 0) + valor;
        peso += Math.abs(valor);
      }
      for (const texto of textos) acumulado.textos.add(texto);
      if (!acumulado.exemplo || peso > acumulado.exemplo.peso)
        acumulado.exemplo = { ...exemplo, peso };
      motivos.set(chave, acumulado);
    };
    let casadas = 0;
    let comDiferenca = 0;
    let soNoSharepoint = 0;

    for (let de = 1; de <= total; de += LOTE) {
      const ate = de + LOTE - 1;
      const sp = await query<{ conexo_id: string; valores: string }>(
        `select conexo_id, valores from conferencias_sp
          where conferencia_id = @p0 and ordem between @p1 and @p2`,
        [id, de, ate],
      );
      const sis = await query<Record<string, unknown>>(
        `select c.id as [_id], p.titulo as [_obra], c.atualizado_em as [_c_at], p.atualizado_em as [_p_at],
                coalesce(cv.atualizado_em, csa.atualizado_em) as [_ct_at],
                ${SELECT_INSUMOS}, ${SELECT_CALCULADAS}
           ${FROM_INSUMOS}${applies}
          where c.id in (select conexo_id from conferencias_sp
                          where conferencia_id = @p0 and ordem between @p1 and @p2)`,
        [id, de, ate],
      );
      const porId = new Map(sis.map((linhaSistema) => [String(linhaSistema._id), linhaSistema]));
      const linhasLote: unknown[][] = [];
      const faltam: { id: string; valores: LinhaSp["valores"] }[] = [];

      for (const linhaSp of sp) {
        const valores = JSON.parse(linhaSp.valores) as LinhaSp["valores"];
        const linhaSistema = porId.get(linhaSp.conexo_id);
        if (!linhaSistema) {
          faltam.push({ id: linhaSp.conexo_id, valores });
          continue;
        }
        casadas++;
        const insumosSistema = insumosDaLinha(linhaSistema);
        const calcSistema = Object.fromEntries(
          CALC_IDS.map((coluna) => [coluna, linhaSistema[`sql_${coluna}`]]),
        ) as Partial<Record<CalcId, unknown>>;
        const calcSp = Object.fromEntries(
          colunas.map((coluna) => [coluna, valores[coluna] ?? null]),
        ) as Partial<Record<CalcId, unknown>>;
        const insumosSpConexo: Partial<CalculadosInput> = {};
        for (const insumo of insumosSp)
          (insumosSpConexo as Record<string, unknown>)[insumo] =
            valores[insumo as InsumoSp] ?? null;
        if (temFuncao) {
          const considerar = funcoes.get(normalizarTexto(valores.funcao));
          if (considerar !== undefined) insumosSpConexo.considerar = considerar ?? undefined;
        }
        for (const coluna of colunas) {
          const totalDaColuna = totais[coluna];
          if (!totalDaColuna) continue;
          totalDaColuna.sistema += comoNumero(calcSistema[coluna]);
          totalDaColuna.sharepoint += comoNumero(calcSp[coluna]);
        }
        const conexo: ConexoParaConferir = {
          id: linhaSp.conexo_id,
          obra: String(linhaSistema._obra ?? ""),
          sistema: { insumos: insumosSistema, calc: calcSistema },
          sharepoint: {
            insumos: insumosSpConexo,
            calc: calcSp,
            situacaoGerencial: (valores.situacaoGerencial as string | null) ?? null,
            funcao: temFuncao ? ((valores.funcao as string | null) ?? null) : null,
          },
          colunas,
          origemDoInsumo: fimDaCarga
            ? (insumo) => {
                const at = DO_CONEXO.has(insumo)
                  ? linhaSistema._c_at
                  : DO_PRODUTO.has(insumo)
                    ? linhaSistema._p_at
                    : DO_CONTRATO.has(insumo)
                      ? linhaSistema._ct_at
                      : null;
                if (!at) return undefined;
                return new Date(at as string) > fimDaCarga! ? "sistema" : "planilha";
              }
            : undefined,
        };
        const { difere, motivo } = analisarConexo(conexo);
        if (!difere.length || !motivo) continue;
        comDiferenca++;
        for (const coluna of difere) if (totais[coluna]) totais[coluna]!.conexos++;
        const efeito = efeitoDoConexo(conexo, difere);
        const textos = difere.filter((coluna) => CALCULADAS_TEXTO.has(coluna));
        // O exemplo mostra o insumo que explica a diferença; numa regra do
        // SharePoint, que não tem insumo diferente, mostra a coluna mais afetada.
        const k0 = motivo.insumos[0];
        const [c0] =
          (Object.entries(efeito) as [CalcId, number][]).sort(
            (entradaA, entradaB) => Math.abs(entradaB[1]) - Math.abs(entradaA[1]),
          )[0] ?? [];
        acumular(motivo.chave, motivo, efeito, textos, {
          conexoId: linhaSp.conexo_id,
          obra: conexo.obra,
          ...(k0 && motivo.tipo !== "regra"
            ? {
                insumo: rotuloDoInsumo(k0),
                // "Mais casas": com 4 casas os dois lados pareceriam iguais.
                sistema:
                  motivo.padrao === "mais_casas"
                    ? casasTodas(insumosSistema[k0])
                    : formatarInsumo(k0, insumosSistema[k0]),
                sharepoint:
                  motivo.padrao === "mais_casas"
                    ? casasTodas(insumosSpConexo[k0])
                    : formatarInsumo(k0, insumosSpConexo[k0]),
              }
            : c0
              ? {
                  insumo: COLUNA_DO_CAMPO.get(c0)?.rotulo ?? c0,
                  sistema: formatarColuna(c0, calcSistema[c0]),
                  sharepoint: formatarColuna(c0, calcSp[c0]),
                }
              : {}),
        });
        const dados: DadosLinha = {
          o: conexo.obra,
          d: Object.fromEntries(
            difere.map((coluna) => [coluna, [calcSistema[coluna] ?? null, calcSp[coluna] ?? null]]),
          ),
          i: Object.fromEntries(
            motivo.insumos.map((insumo) => [
              insumo,
              [insumosSistema[insumo] ?? null, insumosSpConexo[insumo] ?? null],
            ]),
          ),
        };
        linhasLote.push([id, linhaSp.conexo_id, motivo.chave, JSON.stringify(dados)]);
      }

      // Só no SharePoint: excluído no sistema, ou nunca existiu.
      if (faltam.length) {
        const excluidos = new Set(
          (
            await query<{ id: string }>(
              `select id from conexos_excluidos where id in (select value from openjson(@p0))`,
              [JSON.stringify(faltam.map((falta) => falta.id))],
            )
          ).map((excluido) => String(excluido.id)),
        );
        for (const falta of faltam) {
          soNoSharepoint++;
          const chave = excluidos.has(falta.id) ? "so_sharepoint:excluido" : "so_sharepoint";
          const efeito: Partial<Record<CalcId, number>> = {};
          for (const coluna of colunas) {
            if (CALCULADAS_TEXTO.has(coluna)) continue;
            const valor = comoNumero(falta.valores[coluna]);
            if (valor === 0) continue;
            efeito[coluna] = -valor;
            totais[coluna]!.sharepoint += valor;
          }
          const obra = String(falta.valores.obra ?? "");
          acumular(chave, null, efeito, [], { conexoId: falta.id, obra }, chave);
          linhasLote.push([
            id,
            falta.id,
            chave,
            JSON.stringify({
              o: obra,
              d: Object.fromEntries(
                Object.keys(efeito).map((coluna) => [
                  coluna,
                  [null, falta.valores[coluna as CalcId]],
                ]),
              ),
              i: {},
            } satisfies DadosLinha),
          ]);
        }
      }
      posse.sinal.throwIfAborted();
      await bulkInsertRows("conferencias_linhas", COLS_LINHA, linhasLote);
      await andamento(id, {
        fase: FASES_CONFERENCIA.comparando,
        feitas: Math.min(ate, total),
        total,
      });
    }

    // ── 5. Só no sistema ───────────────────────────────────────────────────
    await andamento(id, { fase: FASES_CONFERENCIA.faltando });
    // 1.4.0: primeiro os IDS que faltam (consulta leve), depois as calculadas
    // só deles. Numa consulta só, o banco montava as 19 calculadas de todos os
    // conexos da carga antes de filtrar os poucos que faltam, e numa carga de
    // 168 mil linhas passava dos 5 minutos de limite.
    const idsSoSis = (
      await query<{ id: string }>(
        idsDaCarga
          ? `select x.id from (
               select valor as id from conexos_import_mapa where import_id = @p1 and tipo = 'conexoNovo'
               union select registro_id from conexos_import_alteracoes where import_id = @p1 and entidade = 'conexo'
             ) x
             where exists (select 1 from conexos c where c.id = x.id)
               and not exists (select 1 from conferencias_sp s where s.conferencia_id = @p0 and s.conexo_id = x.id)`
          : `select c.id ${FROM_INSUMOS}
              where ${INSUMOS.origemDespesaNome} in (select value from openjson(@p2))
                and not exists (select 1 from conferencias_sp s where s.conferencia_id = @p0 and s.conexo_id = c.id)`,
        [id, cab.import_id ?? "", JSON.stringify(origens)],
      )
    ).map((linha) => String(linha.id));
    const soSis: Record<string, unknown>[] = [];
    for (let i = 0; i < idsSoSis.length; i += LOTE)
      soSis.push(
        ...(await query<Record<string, unknown>>(
          `select c.id as [_id], p.titulo as [_obra], ${SELECT_CALCULADAS}
             ${FROM_INSUMOS}${applies}
            where c.id in (select value from openjson(@p0))`,
          [JSON.stringify(idsSoSis.slice(i, i + LOTE))],
        )),
      );
    let soNoSistema = 0;
    const linhasSoSis: unknown[][] = [];
    for (const linhaSistema of soSis) {
      soNoSistema++;
      const efeito: Partial<Record<CalcId, number>> = {};
      for (const coluna of colunas) {
        if (CALCULADAS_TEXTO.has(coluna)) continue;
        const valor = comoNumero(linhaSistema[`sql_${coluna}`]);
        if (valor === 0) continue;
        efeito[coluna] = valor;
        totais[coluna]!.sistema += valor;
      }
      const conexoId = String(linhaSistema._id);
      acumular(
        "so_sistema",
        null,
        efeito,
        [],
        { conexoId, obra: String(linhaSistema._obra ?? "") },
        "so_sistema",
      );
      linhasSoSis.push([
        id,
        conexoId,
        "so_sistema",
        JSON.stringify({
          o: String(linhaSistema._obra ?? ""),
          d: Object.fromEntries(
            Object.keys(efeito).map((coluna) => [coluna, [linhaSistema[`sql_${coluna}`], null]]),
          ),
          i: {},
        } satisfies DadosLinha),
      ]);
      if (linhasSoSis.length >= LOTE) {
        posse.sinal.throwIfAborted();
        await bulkInsertRows("conferencias_linhas", COLS_LINHA, linhasSoSis.splice(0));
      }
    }
    posse.sinal.throwIfAborted();
    await bulkInsertRows("conferencias_linhas", COLS_LINHA, linhasSoSis);

    // ── 6. Motivos, resumo e comparação com a anterior ─────────────────────
    await andamento(id, { fase: FASES_CONFERENCIA.concluindo });
    for (const totalDaColuna of Object.values(totais))
      if (totalDaColuna) totalDaColuna.diferenca = totalDaColuna.sistema - totalDaColuna.sharepoint;
    const peso = (acumulado: Acumulado) =>
      Object.values(acumulado.efeito).reduce((soma, valor) => soma + Math.abs(valor ?? 0), 0);
    const ordenados = [...motivos.entries()].sort((entradaA, entradaB) => {
      // Primeiro o que pede correção, do maior efeito para o menor; depois a
      // precisão (menos de um centavo); por fim os conexos de um lado só.
      const grupo = (acumulado: Acumulado) =>
        acumulado.ladoUnico ? 2 : acumulado.base?.onde === "precisao" ? 1 : 0;
      const la = grupo(entradaA[1]);
      const lb = grupo(entradaB[1]);
      return (
        la - lb || peso(entradaB[1]) - peso(entradaA[1]) || entradaB[1].linhas - entradaA[1].linhas
      );
    });
    const linhasMotivo: unknown[][] = [];
    ordenados.forEach(([chave, acumulado], i) => {
      const texto = acumulado.ladoUnico
        ? descreverSoUmLado(acumulado.ladoUnico, acumulado.linhas)
        : descreverMotivo(acumulado.base!, acumulado.linhas);
      const onde: OndeCorrigir = acumulado.ladoUnico ? "dados" : acumulado.base!.onde;
      const { peso: _p, ...exemplo } = acumulado.exemplo ?? { peso: 0, conexoId: "", obra: "" };
      void _p;
      const motivo: Motivo = {
        chave,
        titulo: texto.titulo,
        explicacao: texto.explicacao,
        comoCorrigir: texto.comoCorrigir,
        onde,
        linhas: acumulado.linhas,
        efeito: acumulado.efeito,
        textos: [...acumulado.textos],
        exemplo: exemplo.conexoId ? exemplo : undefined,
        insumos: acumulado.base?.insumos,
        corrigivel: acumulado.base ? ehCorrigivel(acumulado.base) : false,
      };
      linhasMotivo.push([id, chave, i, acumulado.linhas, JSON.stringify(motivo)]);
    });
    posse.sinal.throwIfAborted();
    await bulkInsertRows(
      "conferencias_motivos",
      [
        { name: "conferencia_id", type: "nvarchar", nullable: false },
        { name: "chave", type: "nvarchar", nullable: false },
        { name: "ordem", type: "int", nullable: false },
        { name: "linhas", type: "int", nullable: false },
        { name: "dados", type: "nvarcharmax", nullable: false },
      ],
      linhasMotivo,
    );

    const ant = await queryOne<{ id: string; criado_em: Date }>(
      `select top 1 id, criado_em from conferencias
        where id <> @p0 and status = 'PRONTA' and alcance = @p1 and isnull(import_id, '') = @p2
        order by criado_em desc`,
      [id, cab.alcance, cab.import_id ?? ""],
    );
    let anteriorResumo: ResumoConferencia["anterior"];
    if (ant) {
      const chavesAnt = new Set(
        (
          await query<{ chave: string }>(
            // Os conexos de um lado só não são "motivo": ficam fora da conta,
            // como no histórico.
            `select chave from conferencias_motivos where conferencia_id = @p0 and chave not like 'so[_]%'`,
            [ant.id],
          )
        ).map((linha) => linha.chave),
      );
      const atuais = new Set([...motivos.keys()].filter((chave) => !chave.startsWith("so_")));
      anteriorResumo = {
        id: ant.id,
        criadoEm: new Date(ant.criado_em).toISOString(),
        motivos: chavesAnt.size,
        resolvidos: [...chavesAnt].filter((chave) => !atuais.has(chave)),
        novos: [...atuais].filter((chave) => !chavesAnt.has(chave)),
      };
    }

    const resumo: ResumoConferencia & { repetidos: number } = {
      casadas,
      soNoSharepoint,
      soNoSistema,
      comDiferenca,
      origens,
      colunas,
      totais,
      anterior: anteriorResumo,
      repetidos,
    };
    await gravar(
      `update conferencias set status = 'PRONTA', resumo = @p1, andamento = null, mensagem = null,
              concluida_em = sysdatetimeoffset()
        where id = @p0`,
      [id, JSON.stringify(resumo)],
    );
  } catch (erro) {
    // (1.4.36) Parou porque a conferência não é mais deste processo: quem a
    // tomou (a recuperação da outra máquina, depois do prazo) cuida dela.
    // Nada de ERRO nem de Administração › Erros.
    if (posse.perdida() || (erro instanceof Error && erro.name === "AbortError")) {
      semAPosse = true;
      const { registrar } = await import("@/lib/log");
      registrar("aviso", "conferencia.sem_posse", { conferencia: id });
      return;
    }
    // Roda em segundo plano, sem ninguém olhando o console: o erro vai para
    // Administração › Erros (1.2), com quem enviou a planilha.
    const { registrarErro } = await import("@/lib/log");
    const dono = await queryOne<{ usuario: string | null }>(
      `select usuario from conferencias where id = @p0`,
      [id],
    ).catch(() => null);
    await registrarErro("Conferência com o SharePoint", erro, {
      usuario: dono?.usuario ?? null,
      contexto: { conferencia: id },
    });
    const prefixo = "A conferência parou com um erro: ";
    await falhar(id, `${prefixo}${mensagemDoErro(erro)}`).catch(() =>
      // Nem o ERRO entrou (o banco recusa gravar): a tela lê o motivo daqui.
      registrarParada(id, erro, prefixo),
    );
  } finally {
    const st = await queryOne<{ status: string }>(
      `select status from conferencias where id = @p0`,
      [id],
    ).catch(() => null);
    // Parada em COLUNAS, a planilha guardada continua: a conferência retoma
    // dela, em qualquer máquina. Sem a posse, só limpa se quem a tomou já a
    // encerrou (a área temporária desta execução não serve a ninguém); se
    // ainda roda, ela é de lá.
    const encerrada = st && !["LENDO", "COMPARANDO", "COLUNAS"].includes(st.status);
    if (semAPosse || posse.perdida() ? encerrada : st?.status !== "COLUNAS")
      await limparTemporarios(id);
    // Devolve a posse (só se ainda é deste processo): parada em COLUNAS,
    // `responderColunas` a toma de novo, de qualquer máquina.
    await posse.soltar();
    if (pasta) await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}
