/**
 * Migração das preferências das colunas que viraram UMA só.
 *
 * Quatro conceitos existiam em dobro na grade — um id do lado do licenciamento
 * (venda) e outro do lado da reexibição. Agora existe uma coluna por conceito,
 * resolvida pela origem do conexo. Tudo o que o usuário já tinha gravado
 * (ordem, visibilidade, rótulo renomeado, tamanho máximo) continua falando dos
 * ids antigos.
 *
 * Este módulo renomeia essas chaves. É usado por todas as preferências que
 * indexam por id de coluna, para que a migração seja a MESMA em todas:
 *
 *   • `conexos:cols:order:v1`      — posição
 *   • `conexos:cols:v1`            — visibilidade
 *   • `conexos:columns-config:v1`  — rótulo, visibilidade e tamanho (overrides)
 *
 * ⚠️ Só o lado da VENDA é promovido. Os dois ids descreviam o mesmo conceito e
 * há uma posição/rótulo só para herdar; ficar com os dois faria o vencedor
 * depender da ordem de iteração do objeto, que é detalhe de implementação e não
 * decisão de ninguém. As chaves da reexibição são descartadas.
 */

/** Id antigo (lado venda) → id novo unificado. */
export const UNIFICADAS_ANTIGAS: Record<string, string> = {
  // Moeda: atributo do contrato. A leitura dá precedência ao contrato de
  // venda, então a preferência do lado da venda é a que se promove.
  contratoVendaMoeda: "moeda",
  // Data de assinatura: idem — atributo do contrato, leitura com precedência
  // do de venda, então é a preferência do lado da venda que se promove.
  contratoVendaDataAssinatura: "dataAssinatura",
  licenciamentoOrcamento: "orcamento",
  licenciamentoOrdem: "ordem",
  licenciamentoDataBase: "dataBase",
  licenciamentoObservacoes: "observacoes",

  // "Empresa contratada" e "Contratada" eram a MESMA empresa por dois caminhos:
  // `conexos.empresa_contratada_id` e a parte CONTRATADA do contrato. Nos dados
  // nunca divergiram, e a primeira só existia em 8 conexos de 125.008 — os
  // documentos ficavam inalcançáveis no resto da base. Agora há uma coluna só,
  // com o cadastro pendurado nela.
  //
  // O NOME não tem par a herdar: "contratada" já existia como coluna própria,
  // com posição e visibilidade próprias, e `migrarChavesUnificadas` mantém a
  // preferência que já estava lá. Os DETALHES, sim, se mudam de prefixo.
  empresaContratada: "contratada",
  empresaContratadaTipoCadastro: "contratadaTipoCadastro",
  empresaContratadaCnpj: "contratadaCnpj",
  empresaContratadaCpf: "contratadaCpf",
  empresaContratadaNumeroIdentificacao: "contratadaNumeroIdentificacao",
  empresaContratadaCodigoSap: "contratadaCodigoSap",
  empresaContratadaEmail: "contratadaEmail",
  empresaContratadaDataNascimento: "contratadaDataNascimento",
  empresaContratadaFalecido: "contratadaFalecido",
  empresaContratadaTelefoneCelular: "contratadaTelefoneCelular",
  empresaContratadaTelefoneFixo: "contratadaTelefoneFixo",
};

/** Ids antigos do lado da reexibição: sem par para herdar, são removidos. */
export const UNIFICADAS_DESCARTADAS = new Set([
  "contratoSaMoeda",
  "contratoSaDataAssinatura",
  "reexibicaoOrcamento",
  "reexibicaoOrdem",
  "reexibicaoDataBase",
  "reexibicaoObservacoes",
]);

/**
 * Renomeia as chaves de um mapa indexado por id de coluna.
 *
 * Devolve o MESMO objeto quando não há nada a migrar — quem chama usa essa
 * identidade para não disparar gravação nem re-render à toa.
 */
export function migrarChavesUnificadas<T>(pref: Record<string, T>): Record<string, T> {
  let mudou = false;
  const saida: Record<string, T> = {};
  for (const [chave, valor] of Object.entries(pref)) {
    if (UNIFICADAS_DESCARTADAS.has(chave)) {
      mudou = true;
      continue;
    }
    const novo = UNIFICADAS_ANTIGAS[chave];
    if (novo) {
      mudou = true;
      // Preferência já gravada com o id NOVO tem precedência sobre a herdada:
      // o usuário mexeu na coluna unificada depois da migração.
      if (!(novo in pref)) saida[novo] = valor;
    } else {
      saida[chave] = valor;
    }
  }
  return mudou ? saida : pref;
}
