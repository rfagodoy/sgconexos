/**
 * Gravação do rastro de alterações de uma carga (`conexos_import_alteracoes`)
 * DENTRO da transação da alteração (1.4.33). Só servidor.
 *
 * O rastro é o que o desfazer lê para devolver cada campo ao valor de antes.
 * Até a 1.4.32 ele ficava na memória e ia para o banco no fim da etapa: uma
 * carga interrompida no meio (serviço reiniciado, conexão caída, tempo
 * esgotado) deixava alterações gravadas e o rastro perdido. O desfazer
 * automático achava o rastro vazio, apagava o cabeçalho e a Auditoria dizia
 * "Desfeita" com a base alterada e sem volta. A regra agora é uma só: quem
 * altera um registro por uma carga grava o rastro NA MESMA transação.
 *
 * Módulo à parte porque `import-atualizacao.ts` importa `import-apply.ts`, e os
 * dois gravam rastro.
 */

/** Uma linha de rastro, na ordem das colunas da tabela. */
export type LinhaDeRastro = [
  importId: string,
  linha: number,
  entidade: string,
  tabela: string,
  registroId: string,
  campo: string,
  /** JSON do valor anterior. */
  valorAnterior: string,
  /** JSON do valor novo. */
  valorNovo: string,
];

/**
 * @p0 = JSON das linhas, cada uma com a POSIÇÃO no lote por último: é ela que
 * ordena a gravação. O desfazer lê por `id` (IDENTITY), e o PRIMEIRO registro
 * de cada campo é o que carrega o valor original.
 */
const SQL_GRAVAR_RASTRO = `insert into conexos_import_alteracoes
    (import_id, linha, entidade, tabela, registro_id, campo, valor_anterior, valor_novo)
  select r.import_id, r.linha, r.entidade, r.tabela, r.registro_id, r.campo,
         r.valor_anterior, r.valor_novo
    from openjson(@p0) with (
           import_id      nvarchar(40)  '$[0]',
           linha          int           '$[1]',
           entidade       nvarchar(30)  '$[2]',
           tabela         nvarchar(60)  '$[3]',
           registro_id    nvarchar(150) '$[4]',
           campo          nvarchar(80)  '$[5]',
           valor_anterior nvarchar(max) '$[6]',
           valor_novo     nvarchar(max) '$[7]',
           ordem          int           '$[8]') r
   order by r.ordem`;

/** Grava as linhas pelo executor da transação em curso. Nada a gravar = nada. */
export async function gravarRastro(
  tx: { execute: (texto: string, params?: readonly unknown[]) => Promise<number> },
  linhas: ReadonlyArray<ReadonlyArray<unknown>>,
): Promise<void> {
  if (!linhas.length) return;
  await tx.execute(SQL_GRAVAR_RASTRO, [
    JSON.stringify(linhas.map((linha, ordem) => [...linha, ordem])),
  ]);
}
