/**
 * Nome de tabela ou coluna que entra no SQL como TEXTO.
 *
 * Valor sempre vai como parâmetro (`@p0`), mas nome de tabela e de coluna não
 * pode ser parâmetro no SQL Server: ele entra na string. Hoje todos esses nomes
 * vêm de listas fixas no código, só que nada impedia que um dia viessem de
 * fora (issue #34). Esta função é a porta única: aceita só o formato de um
 * identificador (letras, dígitos e `_`, sem espaço, aspa ou ponto e vírgula, ou
 * seja, sem como injetar nada) e, quando a lista é dada, só os nomes dela.
 *
 * Erro aqui é sempre defeito de programação, nunca do usuário: por isso lança
 * em vez de devolver mensagem.
 */
const FORMATO = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function identificadorSql(nome: string, permitidos?: readonly string[]): string {
  if (!FORMATO.test(nome)) throw new Error(`Identificador SQL inválido: ${JSON.stringify(nome)}`);
  if (permitidos && !permitidos.includes(nome))
    throw new Error(`Identificador SQL fora da lista permitida: ${JSON.stringify(nome)}`);
  return nome;
}
