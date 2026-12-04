/**
 * O leitor da ponte de avisos (1.4.36): QUAIS linhas de `eventos` pedir e o
 * que entregar. Sem banco e sem import, para o teste exercitar as lacunas
 * (ver `ponte-leitor.test.ts`); quem consulta e entrega é o `ponte-banco.ts`.
 *
 * ── Por que lacunas ──
 *
 * O banco roda com READ_COMMITTED_SNAPSHOT (migração 028): a leitura não
 * espera a gravação ainda não confirmada — ela simplesmente não a vê. O `id`
 * é IDENTITY, distribuído na hora do INSERT e não na confirmação. Então, com
 * duas gravações ao mesmo tempo (o sinal de vida da presença grava o tempo
 * todo), a ponte pode ver o id 7 antes do 6. Andar o ponto de partida para 7
 * perderia o 6 para sempre — e o aviso de coluna e o de importação não têm
 * `poll` no cliente que os recupere: a tela ficaria errada até o F5.
 *
 * Por isso o salto (7 depois de 5) vira LACUNA: o 6 fica pendente e é pedido
 * de novo, na MESMA consulta, por até `ESPERA_LACUNA_MS`. Lacuna que não
 * aparece nesse prazo é um INSERT desfeito (id gasto sem linha) e é largada.
 * Saltos grandes não são acompanhados: depois de um restart do SQL Server o
 * IDENTITY pula 1000 de uma vez (cache de valores), e não há ninguém ali.
 */

/** Por quanto tempo um id que faltou continua sendo procurado. */
export const ESPERA_LACUNA_MS = 10_000;

/** Salto maior que isto não vira lacuna (pulo do cache do IDENTITY). */
export const MAIOR_LACUNA = 50;

/** O mínimo de uma linha de `eventos` que o leitor precisa conhecer. */
export interface LinhaLida {
  id: string;
  origem: string;
}

/** Estado do leitor: o maior id visto e os ids que faltaram, com quando faltaram. */
export interface Leitor {
  ultimo: number;
  pendentes: Map<number, number>;
}

export function criarLeitor(ultimo: number): Leitor {
  return { ultimo, pendentes: new Map() };
}

/** O filtro da consulta: depois do último, ou uma das lacunas pendentes. */
export function filtroDaLeitura(leitor: Leitor): string {
  const pendentes = [...leitor.pendentes.keys()];
  // Números gerados aqui (nunca vindos de fora): vão direto no texto.
  const lacunas = pendentes.length ? ` or id in (${pendentes.join(", ")})` : "";
  return `(id > ${leitor.ultimo}${lacunas})`;
}

/**
 * Processa o que a consulta devolveu (em ordem de id) e devolve as linhas a
 * entregar: as de outra origem que ainda não tinham sido vistas. Atualiza o
 * ponto de partida e as lacunas.
 */
export function processarLidas<L extends LinhaLida>(
  leitor: Leitor,
  linhas: L[],
  eu: string,
  agora: number,
): L[] {
  const entregar: L[] = [];
  for (const linha of linhas) {
    const id = Number(linha.id);
    if (leitor.pendentes.has(id)) {
      leitor.pendentes.delete(id);
    } else if (id > leitor.ultimo) {
      const salto = id - leitor.ultimo - 1;
      if (salto > 0 && salto <= MAIOR_LACUNA)
        for (let faltou = leitor.ultimo + 1; faltou < id; faltou++)
          leitor.pendentes.set(faltou, agora);
      leitor.ultimo = id;
    } else {
      continue; // já visto
    }
    if (linha.origem !== eu) entregar.push(linha);
  }
  for (const [id, desde] of leitor.pendentes)
    if (agora - desde >= ESPERA_LACUNA_MS) leitor.pendentes.delete(id);
  return entregar;
}
