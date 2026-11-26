/**
 * Recusas de validação no servidor (1.4.31). Só para código de servidor.
 *
 * A tela continua validando para dar o aviso no campo; estas funções garantem
 * que uma chamada direta ao servidor (sem a tela) é recusada pelas mesmas
 * regras. A recusa é 400 com a frase da regra, que o middleware de
 * `src/start.ts` repassa à tela.
 */
import { query } from "@/db/client";
import { ErroHttp } from "@/lib/auth/sessao";
import {
  fraseDasFalhas,
  validarAlterados,
  type FalhaDeCampo,
  type RegraCruzada,
} from "./alterados";
import type { z } from "zod";

export function recusarSeHouverFalhas(
  falhas: FalhaDeCampo[],
  rotulos: Record<string, string> = {},
): void {
  if (falhas.length) throw new ErroHttp(400, `Dados inválidos. ${fraseDasFalhas(falhas, rotulos)}`);
}

/** `validarAlterados` + recusa 400. Devolve os valores transformados. */
export function exigirAlteradosValidos<T extends object>(
  shape: Partial<Record<keyof T & string, z.ZodType>>,
  antes: Partial<T> | null,
  novo: Partial<T>,
  opcoes: { cruzadas?: ReadonlyArray<RegraCruzada<T>>; rotulos?: Record<string, string> } = {},
): { valores: Partial<T>; alterados: string[] } {
  const { valores, falhas, alterados } = validarAlterados(shape, antes, novo, opcoes.cruzadas);
  recusarSeHouverFalhas(falhas, opcoes.rotulos);
  return { valores, alterados };
}

/** Recusa 400 os campos do pedido fora da lista branca. */
export function exigirSoCampos(
  patch: object,
  permitidos: ReadonlyArray<string>,
  onde: string,
): void {
  const fora = Object.keys(patch).filter((campo) => !permitidos.includes(campo));
  if (fora.length) {
    throw new ErroHttp(400, `${onde}: campo(s) não editável(is) por aqui: ${fora.join(", ")}.`);
  }
}

/**
 * Confere que cada id referenciado existe e está ATIVO — só para vínculos NOVOS
 * (decisão de 26/11/2026: o que já aponta para um inativo continua salvando).
 * `tabela` é sempre uma constante do código, nunca vinda do pedido.
 */
export async function exigirAtivo(
  tabela: string,
  id: string | null | undefined,
  rotulo: string,
  idAnterior?: string | null,
): Promise<void> {
  if (!id) return;
  if (idAnterior !== undefined && id === idAnterior) return;
  const [linha] = await query<{ status: string }>(`SELECT status FROM ${tabela} WHERE id = @p0`, [
    id,
  ]);
  if (!linha) throw new ErroHttp(400, `${rotulo}: registro não encontrado.`);
  if (linha.status !== "ATIVO")
    throw new ErroHttp(400, `${rotulo}: registro inativo não pode ser escolhido.`);
}
