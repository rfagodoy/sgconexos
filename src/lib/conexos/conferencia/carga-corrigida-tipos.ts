/**
 * Tipos da CARGA CORRIGIDA (1.4.0) compartilhados entre tela e servidor. Sem
 * dependência de servidor.
 */
import type { CorCorrecao } from "./carga-corrigida-xml";

/** Uma correção que a carga corrigida sabe aplicar: um motivo da conferência. */
export interface ItemCarga {
  chave: string;
  /** Número do cartão na tela (a ordem dos motivos). */
  numero: number;
  titulo: string;
  /** Detalhe curto (a obra, o cliente…), quando há. */
  detalhe?: string;
  linhas: number;
  tipo: "insumo" | "funcao" | "contrato";
  cor: CorCorrecao;
  /** As colunas da planilha que mudam, com a letra quando se sabe. */
  colunas: string[];
  antes: string;
  depois: string;
  /** O que a pessoa pode escolher na tela. */
  editavel?:
    | { tipo: "funcao"; opcoes: string[]; padrao: string }
    | { tipo: "texto"; padrao: string };
}

/** Um motivo que fica de fora, e por quê. */
export interface PendenteCarga {
  chave: string;
  numero: number;
  titulo: string;
  linhas: number;
  porque: string;
}

export interface PlanoCarga {
  disponivel: boolean;
  /** Por que não dá para gerar (sem planilha guardada, conferência da base…). */
  porqueNao?: string;
  /** A planilha da carga, na Auditoria. */
  arquivoNome?: string;
  cargaEm?: string;
  itens: ItemCarga[];
  pendentes: PendenteCarga[];
  /** A última geração desta conferência. */
  ultima: GeracaoCarga | null;
}

/** O que a tela manda: os motivos marcados e, quando há, o valor escolhido. */
export interface EscolhaCarga {
  chave: string;
  valor?: string;
}

export interface ResultadoCarga {
  /** Células trocadas na aba Conexos. */
  celulas: number;
  /** Linhas da planilha com alguma célula trocada. */
  linhas: number;
  /** Conexos listados como pendentes na aba Correções. */
  pendentes: number;
  /** Conexos da conferência que não foram achados na planilha. */
  naoAchados: number;
  porMotivo: { chave: string; titulo: string; celulas: number }[];
  tamanho: number;
  teste: {
    linhasLidas: number;
    bloqueios: string[];
    /** Células conferidas na leitura de volta, e as que não bateram. */
    conferidas: number;
    divergentes: string[];
  };
  /** Tempo de cada etapa, em segundos. */
  tempos: Record<string, number>;
}

export interface GeracaoCarga {
  id: string;
  status: "GERANDO" | "PRONTA" | "ERRO";
  criadoEm: string;
  usuarioNome: string;
  andamento: { fase: string; feitas?: number; total?: number } | null;
  mensagem: string | null;
  arquivoNome: string | null;
  resultado: ResultadoCarga | null;
}

export const FASES_CARGA = {
  preparando: "Preparando as correções",
  copiando: "Aplicando as correções na planilha",
  testando: "Testando a importação, sem gravar nada",
  guardando: "Guardando a planilha",
} as const;
