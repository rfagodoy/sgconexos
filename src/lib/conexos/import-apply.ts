/**
 * Aplicação de uma importação a partir da área de staging.
 *
 * Cada etapa cria/atualiza uma entidade e devolve os ids para as linhas por
 * `gravarMapa` + `aplicarMapa`, de modo que a etapa seguinte já encontre tudo
 * resolvido na própria linha. Nenhuma coleção proporcional ao volume da
 * planilha fica em memória: o que circula são as CHAVES DISTINTAS (milhares),
 * não as linhas (centenas de milhares).
 *
 * Espelha a semântica do `handleImportConfirm` que rodava na tela.
 */
import { bulkInsertRows, execute, type BulkColumn } from "@/db/client";
import { dadosPessoaDeCelulas } from "./import-xlsx";
import { chavesDePessoa, gravarMapa, aplicarMapa } from "./import-resolver";

/** Ids no mesmo formato dos gerados pela tela (`genId`). */
let seq = 0;
export function novoId(prefixo: string): string {
  return `${prefixo}-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** Colunas de `pessoas` para bulk copy — mesma ordem de PESSOA_INSERT_COLS. */
const COLS_PESSOA: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_cadastro", type: "nvarchar", nullable: false },
  { name: "nome", type: "nvarchar", nullable: false },
  { name: "numero_identificacao", type: "nvarchar" },
  { name: "cnpj", type: "nvarchar" },
  { name: "cpf", type: "nvarchar" },
  { name: "data_nascimento", type: "nvarchar" },
  { name: "participante_falecido", type: "nvarchar" },
  { name: "codigo_sap", type: "nvarchar", nullable: false },
  { name: "email", type: "nvarchar", nullable: false },
  { name: "telefones_celular", type: "nvarcharmax", nullable: false },
  { name: "telefones_fixo", type: "nvarcharmax", nullable: false },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];

export interface ResultadoPessoas {
  criadas: number;
  atualizadas: number;
  linhasComParticipante: number;
  linhasComEmpresa: number;
}

/**
 * Resolve as pessoas da importação: cria as que não existem e completa (merge)
 * as que casaram, sem apagar dado bom — só campos PREENCHIDOS na planilha
 * sobrescrevem, que é a regra do `toPessoaPatch` original.
 */
export async function aplicarPessoas(importId: string): Promise<ResultadoPessoas> {
  const chaves = await chavesDePessoa(importId);
  const agora = new Date();

  const novas: unknown[][] = [];
  const mapa: Array<[string, string]> = [];
  const patches: Array<{ id: string; campos: Array<[string, unknown]> }> = [];

  for (const k of chaves) {
    const d = dadosPessoaDeCelulas(k.celulas, k.prefixo, k.nome);

    if (k.existenteId) {
      mapa.push([k.chave, k.existenteId]);
      // Patch de atualização: só os campos preenchidos.
      const campos: Array<[string, unknown]> = [];
      if (d.nome) campos.push(["nome", d.nome]);
      if (d.tipoCadastro) campos.push(["tipo_cadastro", d.tipoCadastro]);
      if (d.cnpj) campos.push(["cnpj", d.cnpj]);
      if (d.cpf) campos.push(["cpf", d.cpf]);
      if (d.numeroIdentificacao) campos.push(["numero_identificacao", d.numeroIdentificacao]);
      if (d.codigoSap) campos.push(["codigo_sap", d.codigoSap]);
      if (d.email) campos.push(["email", d.email]);
      if (d.dataNascimento) campos.push(["data_nascimento", d.dataNascimento]);
      if (d.participanteFalecido) campos.push(["participante_falecido", d.participanteFalecido]);
      if (d.telefonesCelular?.length)
        campos.push(["telefones_celular", JSON.stringify(d.telefonesCelular)]);
      if (d.telefonesFixo?.length) campos.push(["telefones_fixo", JSON.stringify(d.telefonesFixo)]);
      if (campos.length) patches.push({ id: k.existenteId, campos });
      continue;
    }

    const id = novoId("p");
    mapa.push([k.chave, id]);
    novas.push([
      id,
      // Sem tipo na planilha o cadastro nasce PJ brasileira — mesmo padrão da tela.
      d.tipoCadastro ?? "PJ_BRASILEIRA",
      d.nome,
      d.numeroIdentificacao ?? null,
      d.cnpj ?? null,
      d.cpf ?? null,
      d.dataNascimento ?? null,
      d.participanteFalecido ?? null,
      d.codigoSap ?? "",
      d.email ?? "",
      JSON.stringify(d.telefonesCelular ?? []),
      JSON.stringify(d.telefonesFixo ?? []),
      "ATIVO",
      agora,
      agora,
    ]);
  }

  for (let i = 0; i < novas.length; i += 20_000) {
    await bulkInsertRows("pessoas", COLS_PESSOA, novas.slice(i, i + 20_000));
  }

  // Atualizações: um UPDATE por pessoa que casou e trouxe campo novo. São
  // poucas em relação ao volume (só as pessoas JÁ cadastradas que a planilha
  // completa), então não compensa a complexidade de uma tabela temporária.
  for (const p of patches) {
    const params: unknown[] = [p.id];
    const sets = p.campos.map(([col, val]) => {
      params.push(val);
      return `${col} = @p${params.length - 1}`;
    });
    params.push(agora);
    sets.push(`atualizado_em = @p${params.length - 1}`);
    await execute(`update pessoas set ${sets.join(", ")} where id = @p0`, params);
  }

  await gravarMapa(importId, "pessoa", mapa);
  const linhasComParticipante = await aplicarMapa(
    importId,
    "pessoa",
    "participante_chave",
    "r_pessoa_id",
  );
  const linhasComEmpresa = await aplicarMapa(importId, "pessoa", "empresa_chave", "r_empresa_id");

  return {
    criadas: novas.length,
    atualizadas: patches.length,
    linhasComParticipante,
    linhasComEmpresa,
  };
}
