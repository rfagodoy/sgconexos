/**
 * Histórico de alterações (1.4.30): o que mudou entre duas fotografias de um
 * registro. Puro, sem banco — é o que os testes conferem e o que decide o que
 * vai para `historico_alteracoes.campos`.
 *
 * Uma FOTOGRAFIA é o registro como objeto simples (coluna → valor), lido do
 * banco antes e depois da gravação. Pode trazer listas (as partes de um
 * contrato, o elenco de um produto). Numa ALTERAÇÃO, uma lista guarda só os
 * itens que saíram (`antes`) e os que entraram (`depois`), marcada com
 * `lista: true`: o elenco de um produto chega a milhares de linhas, e trocar
 * uma pessoa não pode gravar a lista inteira duas vezes.
 */

export type ValorHistorico = string | number | boolean | null;

export interface CampoAlterado {
  campo: string;
  antes: ValorHistorico;
  depois: ValorHistorico;
  /** Lista numa alteração: `antes` = itens que saíram, `depois` = que entraram. */
  lista?: true;
}

export type Fotografia = Record<string, unknown>;

export type AcaoHistorico = "inclusao" | "alteracao" | "exclusao";

/**
 * O que aparece no lugar de uma senha ou segredo. O valor nunca é gravado no
 * histórico — nem o hash: fica só a marca de que mudou.
 */
export const VALOR_SIGILOSO = "(sigiloso)";

const PADRAO_SIGILOSO = /senha|password|segredo|secret|hash|token|chave/i;

/** Nomes que casam com o padrão mas são só uma marca, não um segredo. */
const NAO_SIGILOSOS = new Set(["must_change_password", "mustChangePassword"]);

export function ehCampoSigiloso(campo: string): boolean {
  return PADRAO_SIGILOSO.test(campo) && !NAO_SIGILOSOS.has(campo);
}

/**
 * Campos que mudam a cada gravação sem dizer nada sobre o conteúdo. Ficam
 * fora do histórico: a própria linha do histórico já diz quando foi.
 */
const CAMPOS_TECNICOS = new Set([
  "atualizado_em",
  "updated_at",
  "criado_em",
  "created_at",
  "atualizadoEm",
  "criadoEm",
  "updatedAt",
  "createdAt",
  // 1.4.37: gravado a cada entrada, fora de qualquer edição do cadastro.
  "ultimo_login_em",
]);

/** O valor como o histórico guarda: texto, número, sim/não ou vazio. */
export function normalizarValor(valor: unknown): ValorHistorico {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  if (typeof valor === "string") return valor === "" ? null : valor;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor === "boolean") return valor;
  if (typeof valor === "bigint") return valor.toString();
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(valor)) return null;
  return JSON.stringify(ordenarChaves(valor));
}

/** Chaves em ordem fixa, para dois objetos iguais virarem o mesmo texto. */
function ordenarChaves(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenarChaves);
  if (valor instanceof Date) return valor.toISOString();
  if (valor && typeof valor === "object") {
    const saida: Record<string, unknown> = {};
    for (const chave of Object.keys(valor).sort()) {
      if (CAMPOS_TECNICOS.has(chave)) continue;
      saida[chave] = ordenarChaves((valor as Record<string, unknown>)[chave]);
    }
    return saida;
  }
  return valor;
}

/** Número e texto numérico iguais (o SQL Server devolve DECIMAL como texto). */
function iguais(antes: ValorHistorico, depois: ValorHistorico): boolean {
  if (antes === depois) return true;
  if (antes === null || depois === null) return false;
  if (typeof antes === "boolean" || typeof depois === "boolean") {
    const comoNumero = (valor: ValorHistorico) =>
      typeof valor === "boolean" ? (valor ? 1 : 0) : Number(valor);
    return comoNumero(antes) === comoNumero(depois);
  }
  // Só quando um dos lados É número: dois textos ("001" e "1") são diferentes.
  if (typeof antes !== "number" && typeof depois !== "number") return false;
  const numeroAntes = Number(antes);
  const numeroDepois = Number(depois);
  return (
    String(antes).trim() !== "" &&
    String(depois).trim() !== "" &&
    Number.isFinite(numeroAntes) &&
    Number.isFinite(numeroDepois) &&
    numeroAntes === numeroDepois
  );
}

export function acaoDe(antes: Fotografia | null, depois: Fotografia | null): AcaoHistorico | null {
  if (!antes && !depois) return null;
  if (!antes) return "inclusao";
  if (!depois) return "exclusao";
  return "alteracao";
}

/**
 * Os campos que mudaram, na ordem em que aparecem no registro.
 *
 * Inclusão lista os campos preenchidos (antes = vazio); exclusão, os que o
 * registro tinha (depois = vazio). Senha e segredo entram só como
 * `VALOR_SIGILOSO`, e só se mudaram.
 */
export function diferencas(antes: Fotografia | null, depois: Fotografia | null): CampoAlterado[] {
  const campos: string[] = [];
  for (const campo of [...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])
    // `id` já é a própria `registro_id` da linha do histórico.
    if (!campos.includes(campo) && !CAMPOS_TECNICOS.has(campo) && campo !== "id")
      campos.push(campo);

  const saida: CampoAlterado[] = [];
  for (const campo of campos) {
    const listaAntes = antes?.[campo];
    const listaDepois = depois?.[campo];
    if (Array.isArray(listaAntes) && Array.isArray(listaDepois)) {
      const mudanca = mudancaDeLista(listaAntes, listaDepois);
      if (mudanca) saida.push({ campo, ...mudanca, lista: true });
      continue;
    }
    const valorAntes = antes ? normalizarValor(antes[campo]) : null;
    const valorDepois = depois ? normalizarValor(depois[campo]) : null;
    if (iguais(valorAntes, valorDepois)) continue;
    if (ehCampoSigiloso(campo)) {
      saida.push({
        campo,
        antes: valorAntes === null ? null : VALOR_SIGILOSO,
        depois: valorDepois === null ? null : VALOR_SIGILOSO,
      });
      continue;
    }
    saida.push({ campo, antes: valorAntes, depois: valorDepois });
  }
  return saida;
}

/**
 * Os itens que saíram e os que entraram, comparando cada item inteiro. Um item
 * modificado aparece nos dois lados (a versão velha saiu, a nova entrou).
 * Itens repetidos contam: tirar uma de duas linhas iguais é uma saída.
 */
function mudancaDeLista(
  antes: unknown[],
  depois: unknown[],
): { antes: ValorHistorico; depois: ValorHistorico } | null {
  const comoTexto = (item: unknown) => JSON.stringify(ordenarChaves(item));
  const restantes = new Map<string, number>();
  for (const item of depois) {
    const chave = comoTexto(item);
    restantes.set(chave, (restantes.get(chave) ?? 0) + 1);
  }
  const sairam: unknown[] = [];
  for (const item of antes) {
    const chave = comoTexto(item);
    const quantos = restantes.get(chave) ?? 0;
    if (quantos > 0) restantes.set(chave, quantos - 1);
    else sairam.push(item);
  }
  const entraram = depois.filter((item) => {
    const chave = comoTexto(item);
    const quantos = restantes.get(chave) ?? 0;
    if (quantos === 0) return false;
    restantes.set(chave, quantos - 1);
    return true;
  });
  if (sairam.length === 0 && entraram.length === 0) return null;
  const emTexto = (itens: unknown[]) =>
    itens.length ? JSON.stringify(ordenarChaves(itens)) : null;
  return { antes: emTexto(sairam), depois: emTexto(entraram) };
}

/** Como o registro se chama, para a lista do histórico. */
export function descreverRegistro(foto: Fotografia | null): string | null {
  if (!foto) return null;
  const nome = foto.nome ?? foto.name ?? foto.titulo ?? foto.login;
  const codigo = foto.codigo ?? foto.numero;
  const partes = [codigo, nome]
    .map((valor) => normalizarValor(valor))
    .filter((valor): valor is string | number => valor !== null && typeof valor !== "boolean")
    .map(String);
  return partes.length ? partes.join(" — ").slice(0, 500) : null;
}
