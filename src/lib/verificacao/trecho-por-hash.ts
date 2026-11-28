/**
 * Procura um texto conhecido só pelo SHA-256 (1.4.34).
 *
 * Serve às verificações que precisam reprovar a presença de um valor que não
 * pode ficar escrito no repositório — a senha inicial do administrador, em
 * `scripts/verificar-pacote-da-tela.ts`. Em vez do valor, guarda-se o tamanho
 * e o SHA-256 dele em minúsculas; aqui cada trecho desse tamanho é resumido e
 * comparado.
 *
 * A comparação ignora maiúsculas e minúsculas. Devolve a posição do primeiro
 * trecho que confere, ou -1.
 *
 * Só para scripts de verificação: a tela e o servidor não importam este módulo.
 */
import { createHash } from "node:crypto";

export function posicaoDoTrechoComHash(texto: string, tamanho: number, sha256: string): number {
  if (!Number.isInteger(tamanho) || tamanho < 1) return -1;
  const alvo = sha256.toLowerCase();
  const minusculas = texto.toLowerCase();
  for (let i = 0; i + tamanho <= minusculas.length; i++) {
    const trecho = minusculas.slice(i, i + tamanho);
    if (createHash("sha256").update(trecho).digest("hex") === alvo) return i;
  }
  return -1;
}
