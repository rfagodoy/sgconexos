/**
 * Regras do contrato — as do formulário, que o SERVIDOR também aplica (1.4.31).
 *
 * Arquivo puro (só zod): a tela e o servidor importam daqui. Desde a 1.4.31
 * as regras estão por CAMPO (`CAMPOS_CONTRATO`) e as que envolvem mais de um
 * campo estão à parte (`REGRAS_CRUZADAS_CONTRATO`), porque a edição confere só
 * o que mudou (`validarAlterados`): a carga das planilhas trouxe 7.791
 * contratos sem vigência, 7.132 de serviços artísticos sem interveniente etc.,
 * e exigir o registro inteiro deixaria quase todos ineditáveis.
 *
 * O financeiro, aninhado no domínio (`financeiroVenda.percentualSobreVenda`),
 * aqui é PLANO — como na tabela e no patch da grade (`updateContratoFields`):
 * uma regra só serve aos dois caminhos.
 */
import { z } from "zod";
import { validarAlterados, type FalhaDeCampo, type RegraCruzada } from "@/lib/validacao/alterados";
import type { Contrato, ParteContrato, TipoContrato } from "./types";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** AAAA-MM-DD e um dia que existe (31/02 não passa). */
export function dataIsoValida(texto: string): boolean {
  if (!DATA_ISO.test(texto)) return false;
  const data = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === texto;
}

const dataObrigatoria = z
  .string({ message: "Data obrigatória" })
  .min(1, "Data obrigatória")
  .refine(dataIsoValida, "Data inválida");

const texto25 = z.string().trim().max(25, "Máximo 25 caracteres").nullish();

const percentual = z
  .number({ message: "Informe o percentual" })
  .min(0, "Mínimo 0%")
  .max(100, "Máximo 100%");

const parte = z.object({
  pessoaId: z.string().min(1, "Selecione uma pessoa"),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

/** O contrato com o financeiro plano: a forma que as regras leem. */
export interface ContratoPlano {
  tipoContrato: TipoContrato;
  numeroContrato?: string | null;
  instrumentoLicenciamento?: string | null;
  numeroContratoSUseLicenciamento?: string | null;
  numeroContratoSUse?: string | null;
  partes: ParteContrato[];
  inicioVigencia: string;
  terminoVigencia: string;
  indiceReajusteId?: string | null;
  moedaId: string;
  paisOrigemId?: string | null;
  dataAssinatura: string;
  observacoes?: string | null;
  status: "ATIVO" | "INATIVO";
  percentualSobreVenda?: number | null;
  percentualSobreVendaParcial?: number | null;
  percentualSobreReexibicao?: number | null;
  percentualSobreReexibicaoParcial?: number | null;
}

/** Regra de cada campo, isolada (a edição só confere os que mudaram). */
export const CAMPOS_CONTRATO: Record<keyof ContratoPlano, z.ZodType> = {
  tipoContrato: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
  numeroContrato: texto25,
  instrumentoLicenciamento: texto25,
  numeroContratoSUseLicenciamento: texto25,
  numeroContratoSUse: texto25,
  partes: z.array(parte).min(1, "Inclua ao menos um envolvido"),
  inicioVigencia: dataObrigatoria,
  terminoVigencia: dataObrigatoria,
  indiceReajusteId: z.string().nullish(),
  moedaId: z.string({ message: "Moeda é obrigatória" }).min(1, "Moeda é obrigatória"),
  paisOrigemId: z.string().nullish(),
  dataAssinatura: dataObrigatoria,
  observacoes: z.string().max(2000, "Máximo 2000 caracteres").nullish(),
  status: z.enum(["ATIVO", "INATIVO"]),
  percentualSobreVenda: percentual.nullish(),
  percentualSobreVendaParcial: percentual.nullish(),
  percentualSobreReexibicao: percentual.nullish(),
  percentualSobreReexibicaoParcial: percentual.nullish(),
};

const vazio = (valor: unknown) => valor === null || valor === undefined || valor === "";
const preenchido = (valor: unknown) =>
  typeof valor === "string" ? valor.trim() !== "" : !vazio(valor);
const ehVenda = (contrato: ContratoPlano) => contrato.tipoContrato === "VENDA";
const ehServicos = (contrato: ContratoPlano) => contrato.tipoContrato === "SERVICOS_ARTISTICOS";

/**
 * As regras de mais de um campo. Rodam só quando um dos campos delas muda, e
 * leem o contrato já com a mudança.
 */
export const REGRAS_CRUZADAS_CONTRATO: ReadonlyArray<RegraCruzada<ContratoPlano>> = [
  {
    campos: ["tipoContrato", "numeroContrato"],
    campo: "numeroContrato",
    conferir: (contrato) =>
      ehServicos(contrato) && !preenchido(contrato.numeroContrato)
        ? "Número do contrato é obrigatório"
        : null,
  },
  {
    // Só com as duas datas: a carga deixou as duas vazias em todos os
    // contratos, e preencher uma só não pode esbarrar na outra vazia.
    campos: ["inicioVigencia", "terminoVigencia"],
    campo: "terminoVigencia",
    conferir: (contrato) =>
      contrato.inicioVigencia &&
      contrato.terminoVigencia &&
      contrato.terminoVigencia < contrato.inicioVigencia
        ? "Término não pode ser anterior ao início"
        : null,
  },
  {
    campos: ["tipoContrato", "partes"],
    campo: "partes",
    conferir: (contrato) =>
      ehServicos(contrato) && !contrato.partes.some((item) => item.papel === "INTERVENIENTE")
        ? "Para serviços artísticos, é obrigatório informar um Interveniente"
        : null,
  },
  {
    // A tela tira o Interveniente ao trocar para Venda; a chamada direta não.
    campos: ["tipoContrato", "partes"],
    campo: "partes",
    conferir: (contrato) =>
      ehVenda(contrato) && contrato.partes.some((item) => item.papel === "INTERVENIENTE")
        ? "Contrato de venda não tem Interveniente"
        : null,
  },
  {
    campos: ["partes"],
    conferir: (contrato) => {
      const vistas = new Set<string>();
      for (const item of contrato.partes) {
        const chave = `${item.pessoaId}|${item.papel}`;
        if (vistas.has(chave)) return "A mesma pessoa está incluída duas vezes com o mesmo papel";
        vistas.add(chave);
      }
      return null;
    },
  },
  {
    campos: ["tipoContrato", "percentualSobreVenda"],
    campo: "percentualSobreVenda",
    conferir: (contrato) =>
      ehVenda(contrato) && vazio(contrato.percentualSobreVenda)
        ? "Dados financeiros obrigatórios"
        : null,
  },
  {
    campos: ["tipoContrato", "percentualSobreReexibicao"],
    campo: "percentualSobreReexibicao",
    conferir: (contrato) =>
      ehServicos(contrato) && vazio(contrato.percentualSobreReexibicao)
        ? "Dados financeiros obrigatórios"
        : null,
  },
  {
    campos: ["tipoContrato", "percentualSobreVenda", "percentualSobreVendaParcial"],
    campo: "percentualSobreVenda",
    conferir: (contrato) =>
      !ehVenda(contrato) &&
      (!vazio(contrato.percentualSobreVenda) || !vazio(contrato.percentualSobreVendaParcial))
        ? "Percentual sobre venda é exclusivo de contratos do tipo Venda"
        : null,
  },
  {
    campos: ["tipoContrato", "percentualSobreReexibicao", "percentualSobreReexibicaoParcial"],
    campo: "percentualSobreReexibicao",
    conferir: (contrato) =>
      !ehServicos(contrato) &&
      (!vazio(contrato.percentualSobreReexibicao) ||
        !vazio(contrato.percentualSobreReexibicaoParcial))
        ? "Percentual sobre reexibição é exclusivo de contratos do tipo Serviços Artísticos"
        : null,
  },
  {
    campos: ["tipoContrato", "instrumentoLicenciamento"],
    campo: "instrumentoLicenciamento",
    conferir: (contrato) =>
      ehVenda(contrato) && !preenchido(contrato.instrumentoLicenciamento)
        ? "Instrumento de licenciamento é obrigatório para contratos do tipo Venda"
        : null,
  },
  {
    campos: ["tipoContrato", "instrumentoLicenciamento"],
    campo: "instrumentoLicenciamento",
    conferir: (contrato) =>
      !ehVenda(contrato) && preenchido(contrato.instrumentoLicenciamento)
        ? "Campo exclusivo para contratos do tipo Venda"
        : null,
  },
  {
    campos: ["tipoContrato", "numeroContratoSUseLicenciamento"],
    campo: "numeroContratoSUseLicenciamento",
    conferir: (contrato) =>
      !ehVenda(contrato) && preenchido(contrato.numeroContratoSUseLicenciamento)
        ? "Campo exclusivo para contratos do tipo Venda"
        : null,
  },
  {
    campos: ["tipoContrato", "numeroContratoSUse"],
    campo: "numeroContratoSUse",
    conferir: (contrato) =>
      !ehServicos(contrato) && preenchido(contrato.numeroContratoSUse)
        ? "Campo exclusivo para contratos do tipo Serviços Artísticos"
        : null,
  },
  {
    campos: ["tipoContrato", "indiceReajusteId"],
    campo: "indiceReajusteId",
    conferir: (contrato) =>
      !ehServicos(contrato) && preenchido(contrato.indiceReajusteId)
        ? "Índice de reajuste é exclusivo de contratos do tipo Serviços Artísticos"
        : null,
  },
];

/** O que o formulário (e o `upsertContrato`) manda. */
export type ContratoEntrada = Omit<
  Contrato,
  | "id"
  | "criadoEm"
  | "atualizadoEm"
  | "instrumentoLicenciamento"
  | "numeroContratoSUseLicenciamento"
  | "numeroContratoSUse"
  | "indiceReajusteId"
  | "paisOrigemId"
  | "observacoes"
  | "financeiroVenda"
  | "financeiroServicos"
> & {
  instrumentoLicenciamento?: string | null;
  numeroContratoSUseLicenciamento?: string | null;
  numeroContratoSUse?: string | null;
  indiceReajusteId?: string | null;
  paisOrigemId?: string | null;
  observacoes?: string | null;
  financeiroVenda?: {
    percentualSobreVenda: number;
    percentualSobreVendaParcial?: number | null;
  } | null;
  financeiroServicos?: {
    percentualSobreReexibicao: number;
    percentualSobreReexibicaoParcial?: number | null;
  } | null;
};

/** Ordem fixa das partes: a mesma lista em outra ordem não é "alteração". */
function ordenarPartes(partes: ParteContrato[]): ParteContrato[] {
  return [...partes].sort((primeira, segunda) =>
    `${primeira.papel}|${primeira.pessoaId}`.localeCompare(`${segunda.papel}|${segunda.pessoaId}`),
  );
}

/**
 * Percentual vazio é `null` (1.4.31). O formulário manda `NaN` quando o campo
 * está vazio (`toNum("")`), e `mesmoValor(undefined, NaN)` dizia "mudou": o
 * contrato da carga sem percentual era recusado ("Informe o percentual") em
 * qualquer edição, até nas observações. Vazio que continua vazio não muda; o
 * vazio na inclusão (ou trocando o tipo) cai em "Dados financeiros obrigatórios".
 */
function percentualOuNulo(valor: number | null | undefined): number | null | undefined {
  return typeof valor === "number" && Number.isNaN(valor) ? null : valor;
}

export function planificarContrato(contrato: ContratoEntrada): ContratoPlano {
  return {
    tipoContrato: contrato.tipoContrato,
    numeroContrato: contrato.numeroContrato,
    instrumentoLicenciamento: contrato.instrumentoLicenciamento,
    numeroContratoSUseLicenciamento: contrato.numeroContratoSUseLicenciamento,
    numeroContratoSUse: contrato.numeroContratoSUse,
    partes: ordenarPartes(contrato.partes ?? []),
    inicioVigencia: contrato.inicioVigencia,
    terminoVigencia: contrato.terminoVigencia,
    indiceReajusteId: contrato.indiceReajusteId,
    moedaId: contrato.moedaId,
    paisOrigemId: contrato.paisOrigemId,
    dataAssinatura: contrato.dataAssinatura,
    observacoes: contrato.observacoes,
    status: contrato.status,
    percentualSobreVenda: percentualOuNulo(contrato.financeiroVenda?.percentualSobreVenda),
    percentualSobreVendaParcial: percentualOuNulo(
      contrato.financeiroVenda?.percentualSobreVendaParcial,
    ),
    percentualSobreReexibicao: percentualOuNulo(
      contrato.financeiroServicos?.percentualSobreReexibicao,
    ),
    percentualSobreReexibicaoParcial: percentualOuNulo(
      contrato.financeiroServicos?.percentualSobreReexibicaoParcial,
    ),
  };
}

/** Chave do erro no formulário (o financeiro lá é aninhado). */
const CHAVE_NO_FORMULARIO: Partial<Record<keyof ContratoPlano, string>> = {
  percentualSobreVenda: "financeiroVenda.percentualSobreVenda",
  percentualSobreVendaParcial: "financeiroVenda.percentualSobreVendaParcial",
  percentualSobreReexibicao: "financeiroServicos.percentualSobreReexibicao",
  percentualSobreReexibicaoParcial: "financeiroServicos.percentualSobreReexibicaoParcial",
};

export const ROTULOS_CONTRATO: Record<string, string> = {
  tipoContrato: "Tipo do contrato",
  numeroContrato: "Número do contrato",
  instrumentoLicenciamento: "Instrumento de licenciamento",
  numeroContratoSUseLicenciamento: "Cadastro sUse (licenciamento)",
  numeroContratoSUse: "Cadastro sUse/SAP",
  partes: "Envolvidos",
  inicioVigencia: "Início da vigência",
  terminoVigencia: "Término da vigência",
  indiceReajusteId: "Índice de reajuste",
  moedaId: "Moeda",
  paisOrigemId: "País de origem",
  dataAssinatura: "Data de assinatura",
  observacoes: "Observações",
  status: "Status",
  percentualSobreVenda: "% sobre venda",
  percentualSobreVendaParcial: "% sobre venda parcial",
  percentualSobreReexibicao: "% sobre reexibição",
  percentualSobreReexibicaoParcial: "% sobre reexibição parcial",
};

/**
 * Confere o contrato do formulário: na inclusão (`antes` nulo), tudo; na
 * edição, só os campos que mudaram e as regras cruzadas que eles tocam.
 *
 * Devolve o contrato a gravar (texto aparado nos campos alterados; na venda, o
 * número é o instrumento — a tela já fazia isso, o servidor passa a garantir)
 * e as falhas, com a chave do campo no formulário.
 */
export function validarContrato(
  antes: ContratoPlano | null,
  entrada: ContratoEntrada,
): { contrato: ContratoPlano; falhas: FalhaDeCampo[] } {
  const novo = planificarContrato(entrada);
  const { valores, falhas } = validarAlterados<ContratoPlano>(
    CAMPOS_CONTRATO,
    antes,
    novo,
    REGRAS_CRUZADAS_CONTRATO,
  );
  const contrato = { ...novo, ...valores } as ContratoPlano;
  if (contrato.tipoContrato === "VENDA") {
    // Sem instrumento (4 contratos da carga), fica o número que já estava.
    contrato.numeroContrato =
      contrato.instrumentoLicenciamento?.trim() || antes?.numeroContrato || "";
  }
  return {
    contrato,
    falhas: falhas.map((falha) => ({
      ...falha,
      campo: CHAVE_NO_FORMULARIO[falha.campo as keyof ContratoPlano] ?? falha.campo,
    })),
  };
}

/** De volta à forma do domínio (financeiro aninhado, sem `null`). */
export function aninharContrato(
  plano: ContratoPlano,
): Omit<Contrato, "id" | "criadoEm" | "atualizadoEm"> {
  const semNulo = <T>(valor: T | null | undefined): T | undefined => valor ?? undefined;
  return {
    tipoContrato: plano.tipoContrato,
    numeroContrato: plano.numeroContrato ?? "",
    instrumentoLicenciamento: semNulo(plano.instrumentoLicenciamento),
    numeroContratoSUseLicenciamento: semNulo(plano.numeroContratoSUseLicenciamento),
    numeroContratoSUse: semNulo(plano.numeroContratoSUse),
    partes: plano.partes,
    inicioVigencia: plano.inicioVigencia,
    terminoVigencia: plano.terminoVigencia,
    indiceReajusteId: semNulo(plano.indiceReajusteId),
    moedaId: plano.moedaId,
    paisOrigemId: semNulo(plano.paisOrigemId),
    dataAssinatura: plano.dataAssinatura,
    observacoes: semNulo(plano.observacoes),
    status: plano.status,
    financeiroVenda:
      vazio(plano.percentualSobreVenda) && vazio(plano.percentualSobreVendaParcial)
        ? undefined
        : {
            percentualSobreVenda: plano.percentualSobreVenda ?? 0,
            percentualSobreVendaParcial: semNulo(plano.percentualSobreVendaParcial),
          },
    financeiroServicos:
      vazio(plano.percentualSobreReexibicao) && vazio(plano.percentualSobreReexibicaoParcial)
        ? undefined
        : {
            percentualSobreReexibicao: plano.percentualSobreReexibicao ?? 0,
            percentualSobreReexibicaoParcial: semNulo(plano.percentualSobreReexibicaoParcial),
          },
  };
}
