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
 */
import { unlink } from "node:fs/promises";
import { bulkInsertRows, execute, query, queryOne, type BulkColumn } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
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
import { comecou, registrarParada, terminou } from "./em-execucao";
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
const casasTodas = (v: unknown) =>
  comoNumero(v).toLocaleString("pt-BR", { maximumFractionDigits: 15 });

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

async function andamento(id: string, a: { fase: string; feitas?: number; total?: number }) {
  await execute(`update conferencias set andamento = @p1 where id = @p0`, [id, JSON.stringify(a)]);
}

async function falhar(id: string, mensagem: string) {
  await execute(
    `update conferencias set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset()
      where id = @p0`,
    [id, mensagem.slice(0, 1000)],
  );
}

async function limparTemporarios(id: string, arquivo: string | null) {
  try {
    while (
      (await execute(`delete top (20000) from conferencias_sp where conferencia_id = @p0`, [id])) >
      0
    );
  } catch (e) {
    avisar("conferencia.area_temporaria_nao_limpa", e, { id });
  }
  if (arquivo) await unlink(arquivo).catch(() => {});
  await execute(`update conferencias set arquivo_tmp = null where id = @p0`, [id]).catch(() => {});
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

export async function executarConferencia(id: string): Promise<void> {
  // Antes do primeiro await: quem disparou já vê a conferência como rodando.
  comecou(id);
  let arquivo: string | null = null;
  try {
    const cab = await queryOne<{
      arquivo_tmp: string | null;
      alcance: string;
      import_id: string | null;
      colunas: string | null;
    }>(`select arquivo_tmp, alcance, import_id, colunas from conferencias where id = @p0`, [id]);
    if (!cab?.arquivo_tmp)
      return falhar(
        id,
        "O arquivo da conferência não está mais disponível. Envie a planilha de novo.",
      );
    arquivo = cab.arquivo_tmp;
    await execute(`update conferencias set status = 'LENDO' where id = @p0`, [id]);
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
      ).map((r) => [r.campo, r.cabecalho]),
    ) as Partial<Record<Campo, string>>;
    const rec = reconhecerColunas(cabecalho.cabecalho, escolhidas);
    const ignorados = new Set<Campo>(anterior?.ignorados ?? []);
    const faltando = rec.faltando.filter((c) => !ignorados.has(c));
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
      await execute(
        `update conferencias set status = 'COLUNAS', colunas = @p1, andamento = null where id = @p0`,
        [id, JSON.stringify(gravadas)],
      );
      return; // a tela pergunta; `responderColunas` dispara de novo
    }
    const semObrigatorio = CAMPOS_OBRIGATORIOS.filter((c) => rec.indices[c] === undefined);
    if (semObrigatorio.length)
      return void (await falhar(
        id,
        `A planilha não tem ${semObrigatorio.map((c) => `“${COLUNA_DO_CAMPO.get(c)?.rotulo}”`).join(" nem ")}, sem ${semObrigatorio.length === 1 ? "a qual" : "as quais"} não há como conferir.`,
      ));
    const colunas = CALC_IDS.filter((c) => rec.indices[c] !== undefined);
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
      idsDaCarga = new Set(ids.map((r) => String(r.id)));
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
      origens = os.map((o) => o.nome).filter(Boolean);
    }
    const origensNorm = new Set(origens.map(normalizarTexto));
    gravadas.origens = origens;
    await execute(`update conferencias set colunas = @p1 where id = @p0`, [
      id,
      JSON.stringify(gravadas),
    ]);

    // ── 3. Linhas do SharePoint ────────────────────────────────────────────
    const vistos = new Set<string>();
    let ordem = 0;
    let repetidos = 0;
    const filtro = (l: LinhaSp) => {
      if (idsDaCarga) {
        if (!idsDaCarga.has(l.id)) return false;
      } else if (!origensNorm.has(normalizarTexto(l.valores.origemDespesaNome))) return false;
      if (vistos.has(l.id)) {
        repetidos++;
        return false;
      }
      vistos.add(l.id);
      return true;
    };
    const indicesUsados = Object.fromEntries(
      Object.entries(rec.indices).filter(([c]) => !ignorados.has(c as Campo)),
    ) as Partial<Record<Campo, number>>;
    await lerLinhasSp(arquivo, cabecalho.linha, indicesUsados, filtro, async (linhas, lidas) => {
      await bulkInsertRows(
        "conferencias_sp",
        COLS_SP,
        linhas.map((l) => [id, ++ordem, l.id, JSON.stringify(l.valores)]),
      );
      await andamento(id, { fase: FASES_CONFERENCIA.lendo, feitas: lidas });
    });

    // ── 4. Comparação em lotes ─────────────────────────────────────────────
    await execute(`update conferencias set status = 'COMPARANDO' where id = @p0`, [id]);
    const total = ordem;
    const funcoes = new Map(
      (
        await query<{ nome: string; considerar: string | null }>(
          `select nome, JSON_VALUE(extra, '$.considerar') as considerar from funcoes`,
        )
      ).map((f) => [normalizarTexto(f.nome), f.considerar]),
    );
    const applies = buildApplies([...CALC_IDS, "contratante"]);
    const insumosSp = (Object.keys(INSUMOS) as (keyof CalculadosInput)[]).filter(
      (k) => k !== "considerar" && indicesUsados[k as InsumoSp] !== undefined,
    );
    const temFuncao = indicesUsados.funcao !== undefined;

    const totais: Partial<Record<CalcId, TotalColuna>> = {};
    for (const c of colunas)
      if (!CALCULADAS_TEXTO.has(c))
        totais[c] = { sistema: 0, sharepoint: 0, diferenca: 0, conexos: 0 };
    const motivos = new Map<string, Acumulado>();
    const acumular = (
      chave: string,
      base: MotivoDoConexo | null,
      efeito: Partial<Record<CalcId, number>>,
      textos: CalcId[],
      exemplo: ExemploMotivo,
      ladoUnico?: Acumulado["ladoUnico"],
    ) => {
      const a = motivos.get(chave) ?? { base, ladoUnico, linhas: 0, efeito: {}, textos: new Set() };
      a.linhas++;
      let peso = 0;
      for (const [c, v] of Object.entries(efeito) as [CalcId, number][]) {
        a.efeito[c] = (a.efeito[c] ?? 0) + v;
        peso += Math.abs(v);
      }
      for (const t of textos) a.textos.add(t);
      if (!a.exemplo || peso > a.exemplo.peso) a.exemplo = { ...exemplo, peso };
      motivos.set(chave, a);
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
      const porId = new Map(sis.map((r) => [String(r._id), r]));
      const linhasLote: unknown[][] = [];
      const faltam: { id: string; valores: LinhaSp["valores"] }[] = [];

      for (const s of sp) {
        const valores = JSON.parse(s.valores) as LinhaSp["valores"];
        const r = porId.get(s.conexo_id);
        if (!r) {
          faltam.push({ id: s.conexo_id, valores });
          continue;
        }
        casadas++;
        const insumosSistema = insumosDaLinha(r);
        const calcSistema = Object.fromEntries(CALC_IDS.map((c) => [c, r[`sql_${c}`]])) as Partial<
          Record<CalcId, unknown>
        >;
        const calcSp = Object.fromEntries(colunas.map((c) => [c, valores[c] ?? null])) as Partial<
          Record<CalcId, unknown>
        >;
        const insumosSpConexo: Partial<CalculadosInput> = {};
        for (const k of insumosSp)
          (insumosSpConexo as Record<string, unknown>)[k] = valores[k as InsumoSp] ?? null;
        if (temFuncao) {
          const f = funcoes.get(normalizarTexto(valores.funcao));
          if (f !== undefined) insumosSpConexo.considerar = f ?? undefined;
        }
        for (const c of colunas) {
          const t = totais[c];
          if (!t) continue;
          t.sistema += comoNumero(calcSistema[c]);
          t.sharepoint += comoNumero(calcSp[c]);
        }
        const conexo: ConexoParaConferir = {
          id: s.conexo_id,
          obra: String(r._obra ?? ""),
          sistema: { insumos: insumosSistema, calc: calcSistema },
          sharepoint: {
            insumos: insumosSpConexo,
            calc: calcSp,
            situacaoGerencial: (valores.situacaoGerencial as string | null) ?? null,
            funcao: temFuncao ? ((valores.funcao as string | null) ?? null) : null,
          },
          colunas,
          origemDoInsumo: fimDaCarga
            ? (k) => {
                const at = DO_CONEXO.has(k)
                  ? r._c_at
                  : DO_PRODUTO.has(k)
                    ? r._p_at
                    : DO_CONTRATO.has(k)
                      ? r._ct_at
                      : null;
                if (!at) return undefined;
                return new Date(at as string) > fimDaCarga! ? "sistema" : "planilha";
              }
            : undefined,
        };
        const { difere, motivo } = analisarConexo(conexo);
        if (!difere.length || !motivo) continue;
        comDiferenca++;
        for (const c of difere) if (totais[c]) totais[c]!.conexos++;
        const efeito = efeitoDoConexo(conexo, difere);
        const textos = difere.filter((c) => CALCULADAS_TEXTO.has(c));
        // O exemplo mostra o insumo que explica a diferença; numa regra do
        // SharePoint, que não tem insumo diferente, mostra a coluna mais afetada.
        const k0 = motivo.insumos[0];
        const [c0] =
          (Object.entries(efeito) as [CalcId, number][]).sort(
            (a, b) => Math.abs(b[1]) - Math.abs(a[1]),
          )[0] ?? [];
        acumular(motivo.chave, motivo, efeito, textos, {
          conexoId: s.conexo_id,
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
            difere.map((c) => [c, [calcSistema[c] ?? null, calcSp[c] ?? null]]),
          ),
          i: Object.fromEntries(
            motivo.insumos.map((k) => [k, [insumosSistema[k] ?? null, insumosSpConexo[k] ?? null]]),
          ),
        };
        linhasLote.push([id, s.conexo_id, motivo.chave, JSON.stringify(dados)]);
      }

      // Só no SharePoint: excluído no sistema, ou nunca existiu.
      if (faltam.length) {
        const excluidos = new Set(
          (
            await query<{ id: string }>(
              `select id from conexos_excluidos where id in (select value from openjson(@p0))`,
              [JSON.stringify(faltam.map((f) => f.id))],
            )
          ).map((x) => String(x.id)),
        );
        for (const f of faltam) {
          soNoSharepoint++;
          const chave = excluidos.has(f.id) ? "so_sharepoint:excluido" : "so_sharepoint";
          const efeito: Partial<Record<CalcId, number>> = {};
          for (const c of colunas) {
            if (CALCULADAS_TEXTO.has(c)) continue;
            const v = comoNumero(f.valores[c]);
            if (v === 0) continue;
            efeito[c] = -v;
            totais[c]!.sharepoint += v;
          }
          const obra = String(f.valores.obra ?? "");
          acumular(chave, null, efeito, [], { conexoId: f.id, obra }, chave);
          linhasLote.push([
            id,
            f.id,
            chave,
            JSON.stringify({
              o: obra,
              d: Object.fromEntries(
                Object.keys(efeito).map((c) => [c, [null, f.valores[c as CalcId]]]),
              ),
              i: {},
            } satisfies DadosLinha),
          ]);
        }
      }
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
    ).map((r) => String(r.id));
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
    for (const r of soSis) {
      soNoSistema++;
      const efeito: Partial<Record<CalcId, number>> = {};
      for (const c of colunas) {
        if (CALCULADAS_TEXTO.has(c)) continue;
        const v = comoNumero(r[`sql_${c}`]);
        if (v === 0) continue;
        efeito[c] = v;
        totais[c]!.sistema += v;
      }
      const conexoId = String(r._id);
      acumular(
        "so_sistema",
        null,
        efeito,
        [],
        { conexoId, obra: String(r._obra ?? "") },
        "so_sistema",
      );
      linhasSoSis.push([
        id,
        conexoId,
        "so_sistema",
        JSON.stringify({
          o: String(r._obra ?? ""),
          d: Object.fromEntries(Object.keys(efeito).map((c) => [c, [r[`sql_${c}`], null]])),
          i: {},
        } satisfies DadosLinha),
      ]);
      if (linhasSoSis.length >= LOTE) {
        await bulkInsertRows("conferencias_linhas", COLS_LINHA, linhasSoSis.splice(0));
      }
    }
    await bulkInsertRows("conferencias_linhas", COLS_LINHA, linhasSoSis);

    // ── 6. Motivos, resumo e comparação com a anterior ─────────────────────
    await andamento(id, { fase: FASES_CONFERENCIA.concluindo });
    for (const t of Object.values(totais)) if (t) t.diferenca = t.sistema - t.sharepoint;
    const peso = (a: Acumulado) =>
      Object.values(a.efeito).reduce((s, v) => s + Math.abs(v ?? 0), 0);
    const ordenados = [...motivos.entries()].sort((a, b) => {
      // Primeiro o que pede correção, do maior efeito para o menor; depois a
      // precisão (menos de um centavo); por fim os conexos de um lado só.
      const grupo = (x: Acumulado) => (x.ladoUnico ? 2 : x.base?.onde === "precisao" ? 1 : 0);
      const la = grupo(a[1]);
      const lb = grupo(b[1]);
      return la - lb || peso(b[1]) - peso(a[1]) || b[1].linhas - a[1].linhas;
    });
    const linhasMotivo: unknown[][] = [];
    ordenados.forEach(([chave, a], i) => {
      const texto = a.ladoUnico
        ? descreverSoUmLado(a.ladoUnico, a.linhas)
        : descreverMotivo(a.base!, a.linhas);
      const onde: OndeCorrigir = a.ladoUnico ? "dados" : a.base!.onde;
      const { peso: _p, ...exemplo } = a.exemplo ?? { peso: 0, conexoId: "", obra: "" };
      void _p;
      const m: Motivo = {
        chave,
        titulo: texto.titulo,
        explicacao: texto.explicacao,
        comoCorrigir: texto.comoCorrigir,
        onde,
        linhas: a.linhas,
        efeito: a.efeito,
        textos: [...a.textos],
        exemplo: exemplo.conexoId ? exemplo : undefined,
        insumos: a.base?.insumos,
        corrigivel: a.base ? ehCorrigivel(a.base) : false,
      };
      linhasMotivo.push([id, chave, i, a.linhas, JSON.stringify(m)]);
    });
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
        ).map((r) => r.chave),
      );
      const atuais = new Set([...motivos.keys()].filter((c) => !c.startsWith("so_")));
      anteriorResumo = {
        id: ant.id,
        criadoEm: new Date(ant.criado_em).toISOString(),
        motivos: chavesAnt.size,
        resolvidos: [...chavesAnt].filter((c) => !atuais.has(c)),
        novos: [...atuais].filter((c) => !chavesAnt.has(c)),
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
    await execute(
      `update conferencias set status = 'PRONTA', resumo = @p1, andamento = null, mensagem = null,
              concluida_em = sysdatetimeoffset()
        where id = @p0`,
      [id, JSON.stringify(resumo)],
    );
  } catch (e) {
    // Roda em segundo plano, sem ninguém olhando o console: o erro vai para
    // Administração › Erros (1.2), com quem enviou a planilha.
    const { registrarErro } = await import("@/lib/log");
    const dono = await queryOne<{ usuario: string | null }>(
      `select usuario from conferencias where id = @p0`,
      [id],
    ).catch(() => null);
    await registrarErro("Conferência com o SharePoint", e, {
      usuario: dono?.usuario ?? null,
      contexto: { conferencia: id },
    });
    const prefixo = "A conferência parou com um erro: ";
    await falhar(id, `${prefixo}${mensagemDoErro(e)}`).catch(() =>
      // Nem o ERRO entrou (o banco recusa gravar): a tela lê o motivo daqui.
      registrarParada(id, e, prefixo),
    );
  } finally {
    terminou(id);
    const st = await queryOne<{ status: string }>(
      `select status from conferencias where id = @p0`,
      [id],
    ).catch(() => null);
    // Parada em COLUNAS, o arquivo continua: a conferência retoma dele.
    if (st?.status !== "COLUNAS") await limparTemporarios(id, arquivo);
  }
}
