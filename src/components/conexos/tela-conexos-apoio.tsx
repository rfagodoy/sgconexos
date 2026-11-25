/**
 * Tela de Conexos — layout das colunas, visões, envio da planilha e colunas
 * de pessoa (1.4.25).
 *
 * Saiu de `src/routes/_app.conexos.tsx`. O código é o mesmo, movido sem
 * alteração.
 */

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────
import type { PessoaParaEscolha } from "@/lib/conexos/edicao-cadastros";

import { type ConexoRow } from "@/lib/conexos/derive";
import { type VisaoSistema } from "@/lib/admin/visoes-actions";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import { type Agregado, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";

// ─── EXPORT / IMPORT XLS ─────────────────────────────────────────────────────
import { migrarChavesUnificadas } from "@/lib/conexos/colunas-unificadas";
import { type ResumoImportacao } from "@/lib/conexos/import-actions";

import { CABECALHO_NOME_ARQUIVO, CAMINHO_ENVIO_PLANILHA } from "@/lib/conexos/protocolo-planilha";

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────

/**
 * Tudo o que a visão decide sobre as COLUNAS. O nome (rótulo) fica de fora de
 * propósito: é da coluna e vale para todos (`conexos_colunas_rotulo`), não do
 * layout de uma visão.
 */
export interface LayoutColunas {
  visibleCols: Record<string, boolean>;
  colOrder: Record<string, number>;
  colPinned: Record<string, boolean>;
  larguras: Record<string, number>;
  /**
   * Totalizadores do rodapé (coluna → agregado). Entrou na visão porque é
   * escolha DA CONFERÊNCIA, não de quem olha: quem monta "Conferência do mês"
   * soma o valor porque é disso que a conferência trata, e quem aplica a visão
   * precisa do mesmo rodapé. Antes ficava na preferência de grade de cada um,
   * e por isso "Descartar alterações" não o devolvia.
   *
   * A densidade ficou de fora, de propósito: essa sim é conforto de quem olha.
   */
  totalizadores: Record<string, Agregado>;
}

export const LAYOUT_VAZIO: LayoutColunas = {
  visibleCols: {},
  colOrder: {},
  colPinned: {},
  larguras: {},
  totalizadores: {},
};

/**
 * O layout que uma visão define, com as chaves das colunas unificadas já
 * migradas — a MESMA leitura em todo lugar, senão o retrato de uma visão recém
 * aplicada nasceria diferente da tela e ela abriria "(alterada)".
 */
export function layoutDaVisao(visao: {
  visibleCols?: Record<string, boolean>;
  colOrder?: Record<string, number>;
  colPinned?: Record<string, boolean>;
  larguras?: Record<string, number>;
  totalizadores?: Record<string, string>;
}): LayoutColunas {
  return {
    visibleCols: migrarChavesUnificadas(visao.visibleCols ?? {}),
    colOrder: migrarChavesUnificadas(visao.colOrder ?? {}),
    colPinned: migrarChavesUnificadas(visao.colPinned ?? {}),
    larguras: migrarChavesUnificadas(visao.larguras ?? {}),
    totalizadores: migrarChavesUnificadas((visao.totalizadores ?? {}) as Record<string, Agregado>),
  };
}

/**
 * Uma linha do menu "Visões". Toda visão é de todos (ver
 * `admin/visoes-actions.ts`); `podeAlterar` diz se ESTA pessoa pode salvar
 * alterações nela ou apagá-la — quem criou, ou um administrador. É o que decide
 * se a linha ganha lixeira.
 */
export type VisaoNoMenu = VisaoSistema & { podeAlterar: boolean };

// ─── UTILITÁRIOS ─────────────────────────────────────────────────────────────

/**
 * Retrato do que uma visão define: filtros + colunas visíveis + ordem, em texto.
 *
 * Serve só para comparar — "a tela ainda é a visão que foi aplicada?". Por isso
 * um `JSON.stringify` basta: as duas pontas montam o objeto na mesma ordem de
 * chaves (a mesma visão, o mesmo caminho), e o que importa é detectar MUDANÇA,
 * não provar igualdade estrutural.
 *
 * Fora do componente porque é pura, e porque quem a usa primeiro é o efeito da
 * visão inicial — uns novecentos linhas antes de onde as visões do usuário são
 * tratadas.
 */
export function retrato(
  filtros: Record<string, FilterValue | undefined>,
  layout: LayoutColunas,
): string {
  // Campos em ordem FIXA: o layout pode ter sido montado por caminhos
  // diferentes (visão aplicada x edição na tela) e a ordem das chaves do objeto
  // de fora não pode decidir se "mudou".
  return JSON.stringify({
    f: filtros,
    c: layout.visibleCols,
    o: layout.colOrder,
    p: layout.colPinned,
    w: layout.larguras,
    t: layout.totalizadores,
  });
}

/**
 * Envia a planilha pela rota própria (1.1.15) com `XMLHttpRequest`, que é o que
 * informa quanto do arquivo já subiu — `fetch` e o server function não dão
 * isso. O corpo é o arquivo cru; o nome vai num cabeçalho.
 */
export function enviarPlanilhaComProgresso(
  file: File,
  aoAvancar: (enviados: number) => void,
): Promise<ResumoImportacao> {
  return new Promise((ok, falha) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", CAMINHO_ENVIO_PLANILHA);
    xhr.withCredentials = true;
    xhr.setRequestHeader(CABECALHO_NOME_ARQUIVO, encodeURIComponent(file.name));
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (ev) => aoAvancar(ev.lengthComputable ? ev.loaded : 0);
    xhr.upload.onload = () => aoAvancar(file.size);
    xhr.onerror = () => falha(new Error("a conexão com o servidor caiu durante o envio"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          ok(JSON.parse(xhr.responseText) as ResumoImportacao);
        } catch {
          falha(new Error("resposta inválida do servidor"));
        }
      } else falha(new Error(xhr.responseText || `HTTP ${xhr.status}`));
    };
    xhr.send(file);
  });
}

/** Tipos de cadastro de pessoa: o código gravado e o rótulo que a grade mostra. */
export const TIPOS_CADASTRO = [
  { value: "PF_BRASILEIRA", label: "PF Brasileira" },
  { value: "PJ_BRASILEIRA", label: "PJ Brasileira" },
  { value: "PF_ESTRANGEIRA", label: "PF Estrangeira" },
  { value: "PJ_ESTRANGEIRA", label: "PJ Estrangeira" },
];

/**
 * Colunas dos campos do cadastro de uma pessoa (participante ou empresa
 * contratada). Os valores vêm do JOIN com `pessoas` na grade.
 *
 * Eram só de leitura; desde a 1.1.7 são editáveis para quem pode alterar o
 * cadastro de pessoas — a mesma permissão que o servidor cobra. A edição grava
 * no CADASTRO, e por isso vale para todos os conexos da pessoa; a barra de
 * valor diz isso antes de a pessoa editar (`avisoEdicao`).
 */
export function pessoaColumnDefs(
  prefix: string,
  label: string,
  editavel: boolean,
): ColumnDef<ConexoRow>[] {
  const get = (suffix: string) => (linha: ConexoRow) =>
    (linha as unknown as Record<string, string>)[`${prefix}${suffix}`] ?? "";
  // 1.3.0: se quem recebe passou a ser OUTRA pessoa (cessão, herança), o
  // caminho é trocar o participante do conexo, não corrigir este cadastro.
  const aviso =
    `Altera o cadastro da pessoa (${label.toLowerCase()}) — vale para todos os conexos dela.` +
    (prefix === "participante"
      ? ' Se outra pessoa passou a receber neste conexo, use "Trocar participante…".'
      : "");
  const cols: ColumnDef<ConexoRow>[] = [
    {
      id: `${prefix}TipoCadastro`,
      header: `Tipo de cadastro (${label})`,
      type: "enum",
      accessor: get("TipoCadastro"),
      width: 160,
      editOptions: TIPOS_CADASTRO,
      editOptionsRequired: true,
    },
    {
      id: `${prefix}Cnpj`,
      header: `CNPJ (${label})`,
      type: "text",
      accessor: get("Cnpj"),
      width: 160,
    },
    {
      id: `${prefix}Cpf`,
      header: `CPF (${label})`,
      type: "text",
      accessor: get("Cpf"),
      width: 150,
    },
    {
      id: `${prefix}NumeroIdentificacao`,
      header: `Nº de identificação (${label})`,
      type: "text",
      accessor: get("NumeroIdentificacao"),
      width: 180,
    },
    {
      id: `${prefix}CodigoSap`,
      header: `Código SAP (${label})`,
      type: "text",
      accessor: get("CodigoSap"),
      width: 140,
    },
    {
      id: `${prefix}Email`,
      header: `E-mail (${label})`,
      type: "text",
      accessor: get("Email"),
      width: 220,
    },
    {
      id: `${prefix}DataNascimento`,
      header: `Data de nascimento (${label})`,
      type: "date",
      accessor: get("DataNascimento"),
      width: 170,
    },
    {
      id: `${prefix}Falecido`,
      header: `Participante falecido (${label})`,
      type: "text",
      accessor: get("Falecido"),
      width: 180,
    },
    {
      id: `${prefix}TelefoneCelular`,
      header: `Telefone celular (${label})`,
      type: "text",
      accessor: get("TelefoneCelular"),
      width: 170,
    },
    {
      id: `${prefix}TelefoneFixo`,
      header: `Telefone fixo (${label})`,
      type: "text",
      accessor: get("TelefoneFixo"),
      width: 170,
    },
  ];
  return editavel
    ? cols.map((coluna) => ({ ...coluna, editable: true, avisoEdicao: aviso }))
    : cols;
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────

/**
 * Opções de pessoa para a lista da célula. O rótulo é o NOME, que é o que a
 * célula mostra; só quando dois cadastros têm o mesmo nome o documento entra no
 * rótulo, para a escolha não ser às cegas.
 */
export function opcoesDePessoas(pessoas: readonly PessoaParaEscolha[]) {
  const vezes = new Map<string, number>();
  for (const pessoa of pessoas) vezes.set(pessoa.nome, (vezes.get(pessoa.nome) ?? 0) + 1);
  return pessoas.map((pessoa) => ({
    value: pessoa.id,
    label:
      (vezes.get(pessoa.nome) ?? 0) > 1
        ? `${pessoa.nome} · ${pessoa.documento || pessoa.id}`
        : pessoa.nome,
  }));
}
