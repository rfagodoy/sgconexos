/**
 * Histórico de alterações dos cadastros na IMPORTAÇÃO de planilha (1.4.30) —
 * só SERVIDOR. Ver `src/lib/historico/registrar.ts`.
 *
 * A carga cria pessoas, contratos, produtos e lookups por bulk copy (TDS), que
 * não roda numa transação nossa: o bulk só entra numa transação pelo
 * `sql.Request` dela, e a importação não é uma transação (quem desfaz é o
 * `desfazerImportacaoCompleta`). Por isso o histórico vai logo DEPOIS de cada
 * bloco gravado, pelo `executorDireto`. Uma queda entre o bloco e o histórico
 * deixa a carga interrompida — e o desfazer automático (1.4.3) apaga o bloco,
 * agora com o seu próprio rastro de exclusão.
 *
 * Desempenho (a carga de PRD foi de 15 para 5 min na 1.4.17): nada de reler
 * registro por registro. Pessoas e lookups (registros simples) são
 * fotografados da PRÓPRIA linha do bulk copy, em memória. Contratos e
 * produtos são lidos de volta pelas MESMAS funções da tela e da grade
 * (`fotografiasDeContratos`, `fotografiasDeProdutos`, em blocos de 1.000 ids)
 * para o histórico ler igual qualquer que seja o caminho que gravou. As linhas
 * do histórico vão em blocos de 200 por INSERT (`registrarVarias`).
 *
 * Os registros de CONEXO ficam de fora: eles já têm o rastro próprio da carga,
 * em `conexos_import_alteracoes`.
 */
import { query, type BulkColumn } from "@/db/client";
import type { CadastroHistorico } from "@/lib/historico/cadastros";
import type { Fotografia } from "@/lib/historico/diferencas";
import { executorDireto, registrarVarias, type Registro } from "@/lib/historico/registrar";

/** O que vai em `historico_alteracoes.origem` para tudo o que a carga grava. */
export const ORIGEM_IMPORTACAO = "importacao";

/** Quem fez a carga, como `registrarVarias` grava. `null` = o próprio sistema. */
export type AutorCarga = Registro["autor"];

/**
 * Quem enviou a planilha, lido do CABEÇALHO da carga e não da sessão: a
 * aplicação roda em segundo plano (1.4.24), depois que a requisição que a
 * disparou já terminou. `conexos_import` guarda login e nome (da sessão, no
 * envio — ver `import-servidor.ts`); o id do usuário sai do cadastro.
 */
export async function autorDaCarga(importId: string): Promise<AutorCarga> {
  const [linha] = await query<{
    usuario: string | null;
    usuario_nome: string | null;
    usuario_id: string | null;
  }>(
    `select i.usuario, i.usuario_nome,
            (select top (1) u.id from managed_users u where u.login = i.usuario) as usuario_id
       from conexos_import i where i.id = @p0`,
    [importId],
  );
  if (!linha?.usuario) return null;
  return {
    userId: linha.usuario_id,
    login: linha.usuario,
    nome: linha.usuario_nome ?? linha.usuario,
  };
}

/**
 * A linha do bulk copy como fotografia (coluna → valor). As listas vazias
 * ("[]", telefones sem número) viram vazio: na inclusão elas não dizem nada e
 * só poluiriam a lista de campos.
 */
export function fotoDaLinha(
  colunas: readonly BulkColumn[],
  linha: readonly unknown[],
  omitir: readonly string[] = [],
): Fotografia {
  const foto: Fotografia = {};
  colunas.forEach((coluna, i) => {
    if (omitir.includes(coluna.name)) return;
    const valor = linha[i];
    foto[coluna.name] = valor === "[]" ? null : valor;
  });
  return foto;
}

/** Inclusões da carga: uma linha de histórico por registro criado. */
export async function registrarInclusoesDaCarga(
  autor: AutorCarga,
  cadastro: CadastroHistorico,
  registros: Array<{ id: string; foto: Fotografia; descricao?: string | null }>,
): Promise<void> {
  await registrarVarias(
    executorDireto,
    registros.map(({ id, foto, descricao }) => ({
      autor,
      cadastro,
      registroId: id,
      antes: null,
      depois: foto,
      descricao,
      origem: ORIGEM_IMPORTACAO,
    })),
  );
}

/** Exclusões (o desfazer da carga): uma linha por registro apagado. */
export async function registrarExclusoesDaCarga(
  autor: AutorCarga,
  cadastro: CadastroHistorico,
  registros: Array<{ id: string; foto: Fotografia; descricao?: string | null }>,
): Promise<void> {
  await registrarVarias(
    executorDireto,
    registros.map(({ id, foto, descricao }) => ({
      autor,
      cadastro,
      registroId: id,
      antes: foto,
      depois: null,
      descricao,
      origem: ORIGEM_IMPORTACAO,
    })),
  );
}

/** Contrato na lista do histórico: pelo número (como `descricaoContrato`). */
export function descricaoDeContrato(foto: Fotografia): string | null {
  const numero = foto.numero_contrato;
  if (typeof numero === "string" && numero.trim()) return numero.trim();
  const instrumento = foto.instrumento_licenciamento;
  if (typeof instrumento === "string" && instrumento.trim()) return instrumento.trim();
  return "s/n";
}

/** Produto na lista do histórico: pelo título. */
export function descricaoDeProduto(foto: Fotografia): string | null {
  const titulo = foto.titulo;
  return typeof titulo === "string" && titulo.trim() ? titulo.trim() : null;
}
