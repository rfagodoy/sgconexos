/**
 * Validação dos campos ALTERADOS (1.4.31) — puro, serve à tela e ao servidor.
 *
 * O servidor passa a aplicar as mesmas regras do formulário, mas só aos campos
 * que a gravação muda. A carga das planilhas trouxe cadastros que não seguem as
 * regras do formulário (contratos sem vigência, elenco sem papel, SAP com
 * letras…; contagem em `scripts/levantar-legado-validacao.ts`). Exigir o
 * registro inteiro tornaria quase tudo ineditável; conferir só o que muda deixa
 * o registro antigo editável e impede gravar um valor novo fora da regra.
 *
 * Regras que envolvem mais de um campo (término ≥ início, financeiro do tipo…)
 * entram como `RegraCruzada`: só rodam quando ao menos um dos campos dela muda,
 * e avaliam o registro já com as mudanças aplicadas.
 */
import type { z } from "zod";

export interface FalhaDeCampo {
  campo: string;
  mensagem: string;
}

export interface RegraCruzada<T> {
  /** Os campos que a regra lê. Ela só roda se algum deles mudou. */
  campos: ReadonlyArray<keyof T & string>;
  /** `null` quando está certo; a frase da recusa quando não. */
  conferir: (registro: T) => string | null;
  /** Campo a que a falha é atribuída (padrão: o primeiro de `campos`). */
  campo?: keyof T & string;
}

/** Comparação de valor para decidir se o campo mudou (JSON para arrays/objetos). */
export function mesmoValor(antes: unknown, depois: unknown): boolean {
  if (antes === depois) return true;
  const vazioA = antes === null || antes === undefined || antes === "";
  const vazioD = depois === null || depois === undefined || depois === "";
  if (vazioA && vazioD) return true;
  if (typeof antes === "number" || typeof depois === "number") {
    return Number(antes) === Number(depois) && !vazioA && !vazioD;
  }
  if (typeof antes === "object" || typeof depois === "object") {
    return JSON.stringify(antes ?? null) === JSON.stringify(depois ?? null);
  }
  return false;
}

/** Os campos de `novo` que diferem de `antes` (inclusão: `antes` nulo ⇒ todos). */
export function camposAlterados<T extends object>(
  antes: Partial<T> | null,
  novo: Partial<T>,
): string[] {
  return Object.keys(novo).filter(
    (campo) =>
      !antes ||
      !mesmoValor(
        (antes as Record<string, unknown>)[campo],
        (novo as Record<string, unknown>)[campo],
      ),
  );
}

/**
 * Confere os campos alterados contra o `shape` do schema do formulário e as
 * regras cruzadas tocadas. Devolve os valores já transformados pelo schema
 * (trim, CNPJ sem máscara…) para os campos alterados, e as falhas.
 *
 * Campos de `novo` sem regra no `shape` passam como vieram: quem chama decide
 * se eles são aceitos (lista branca) — esta função não é a lista branca.
 */
export function validarAlterados<T extends object>(
  shape: Partial<Record<keyof T & string, z.ZodType>>,
  antes: Partial<T> | null,
  novo: Partial<T>,
  cruzadas: ReadonlyArray<RegraCruzada<T>> = [],
): { valores: Partial<T>; falhas: FalhaDeCampo[]; alterados: string[] } {
  const alterados = camposAlterados(antes, novo);
  const valores: Record<string, unknown> = { ...novo };
  const falhas: FalhaDeCampo[] = [];
  for (const campo of alterados) {
    const regra = (shape as Record<string, z.ZodType | undefined>)[campo];
    if (!regra) continue;
    const resultado = regra.safeParse((novo as Record<string, unknown>)[campo]);
    if (resultado.success) valores[campo] = resultado.data;
    else falhas.push({ campo, mensagem: resultado.error.issues[0]?.message ?? "Valor inválido" });
  }
  if (cruzadas.length) {
    const registro = { ...(antes ?? {}), ...valores } as T;
    for (const regra of cruzadas) {
      if (!regra.campos.some((campo) => alterados.includes(campo))) continue;
      const mensagem = regra.conferir(registro);
      if (mensagem) falhas.push({ campo: regra.campo ?? regra.campos[0], mensagem });
    }
  }
  return { valores: valores as Partial<T>, falhas, alterados };
}

/** Frase única para a tela a partir das falhas (rótulo opcional por campo). */
export function fraseDasFalhas(
  falhas: FalhaDeCampo[],
  rotulos: Record<string, string> = {},
): string {
  return falhas
    .map((falha) => `${rotulos[falha.campo] ?? falha.campo}: ${falha.mensagem}`)
    .join("; ");
}
