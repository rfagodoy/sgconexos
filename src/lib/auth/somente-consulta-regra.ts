/**
 * Sistema SÓ PARA CONSULTA enquanto há uma importação em andamento (1.4.7).
 *
 * Em 29/10/2026 os usuários editaram conexos enquanto a carga estava sendo
 * conferida. A análise da carga compara a planilha com o banco NAQUELE momento:
 * uma edição feita depois some sob a carga sem ninguém ver, e o Desfazer da
 * carga, que restaura o estado de antes, apagaria a edição junto. Decisão do
 * usuário: durante TODA a trava (do envio até aplicar, cancelar ou desfazer,
 * revisão incluída) ninguém grava dados — nem quem está importando.
 *
 * A regra é a PERMISSÃO pedida: toda gravação de dados (conexos, contratos,
 * produtos, pessoas e cadastros de apoio) já exige uma permissão de incluir,
 * alterar, excluir, editar conexos ou gerenciar colunas. Assim ela vale no
 * servidor (`exigirPermissao`) e na tela (`usePermissions`) a partir do mesmo
 * lugar, e uma tela nova fica coberta sem ninguém lembrar dela. A
 * Administração (usuários, perfis, configurações) e a própria importação
 * (`conexos.importar`) ficam de fora.
 *
 * Arquivo SEM import de valor, porque os dois lados dependem dele.
 */
import type { Permissao } from "./permission-types";

/** A permissão autoriza gravar dados que a carga também grava ou lê? */
export function ehPermissaoDeGravacao(permissao: Permissao): boolean {
  return (
    permissao.endsWith(".incluir") ||
    permissao.endsWith(".alterar") ||
    permissao.endsWith(".excluir") ||
    permissao === "conexos.editar" ||
    permissao === "conexos.gerenciar_colunas"
  );
}

/** Quem segura a trava, do jeito que a frase precisa. */
export interface ImportacaoEmAndamento {
  porQuem: string;
  /** ISO. */
  desde: string;
}

/**
 * Começo fixo da recusa do servidor. A tela o usa para reconhecer a recusa e
 * mostrar a frase do servidor em vez do "não foi possível salvar" genérico —
 * do servidor só a `message` atravessa (ver `conexos/conflito.ts`).
 */
const INICIO_RECUSA = "Importação em andamento";

function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** A frase da faixa no topo das telas. */
export function textoFaixaSomenteConsulta(trava: ImportacaoEmAndamento): string {
  return `${INICIO_RECUSA} por ${trava.porQuem} desde ${hora(trava.desde)} — sistema disponível só para consulta`;
}

/** A frase com que o servidor recusa a gravação. */
export function textoRecusaSomenteConsulta(trava: ImportacaoEmAndamento): string {
  return (
    `${INICIO_RECUSA} por ${trava.porQuem} desde ${hora(trava.desde)}. Enquanto ela não terminar, ` +
    `o sistema fica só para consulta e a alteração não foi gravada.`
  );
}

/** O erro é a recusa por importação em andamento? Devolve a frase, ou `null`. */
export function lerRecusaSomenteConsulta(erro: unknown): string | null {
  const msg =
    typeof erro === "object" && erro !== null && "message" in erro
      ? String((erro as { message?: unknown }).message ?? "")
      : "";
  return msg.startsWith(INICIO_RECUSA) ? msg : null;
}
