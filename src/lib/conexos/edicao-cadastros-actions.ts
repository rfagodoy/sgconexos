/**
 * Server functions da edição de cadastros pela grade de Conexos (1.1.7). Só a
 * guarda de permissão e a validação; a lógica — e o porquê de cada regra —
 * está em `edicao-cadastros.ts`.
 *
 * Os dois ficam separados porque este arquivo vai também para o navegador (é
 * daqui que a tela importa as chamadas). O compilador tira o corpo dos
 * handlers do pacote do navegador, e com ele o import da lógica; o que fica no
 * nível do módulo — os esquemas do `.validator` — precisa ser puro, por isso
 * mora em `edicao-cadastros-entradas.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { exigirPermissao } from "@/lib/auth/sessao";
import { podeVerDocumentos } from "./colunas-documento";
import {
  alterarTipoSchema,
  corrigirNomeParticipanteSchema,
  editarCampoPessoaSchema,
  impactoNomeParticipanteSchema,
  trocarParteSchema,
} from "./edicao-cadastros-entradas";
import {
  alterarTipoContrato,
  corrigirNomeDoParticipante,
  editarCampoPessoa,
  impactoDoNomeDoParticipante,
  listarPessoas,
  trocarParte,
} from "./edicao-cadastros";

/**
 * Grava um campo do cadastro da pessoa que a célula mostra — o participante do
 * conexo ou a contratada (unificada) do contrato.
 *
 * A permissão é a do cadastro de Pessoas, e não `conexos.editar`: o que muda é
 * a PESSOA, para todos os conexos dela. Quem não pode alterar Pessoas na tela
 * de Pessoas não passa a poder pela grade.
 */
export const editarCampoPessoaDoConexo = createServerFn({ method: "POST" })
  .validator(editarCampoPessoaSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("cadastros.pessoas.alterar");
    return editarCampoPessoa(data, sessao);
  });

/**
 * Onde o nome do participante ou do contratado do conexo aparece: para a
 * confirmação da correção do nome (1.4.1). Mesma permissão de quem pode corrigir.
 */
export const impactoNomeDoParticipante = createServerFn({ method: "POST" })
  .validator(impactoNomeParticipanteSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("cadastros.pessoas.alterar");
    return impactoDoNomeDoParticipante(data.conexoId, data.alvo);
  });

/**
 * Corrige o nome do participante ou do contratado NO CADASTRO (1.4.1) — vale para
 * todos os conexos e contratos da pessoa. Não troca ninguém no conexo.
 */
export const corrigirNomeParticipanteDoConexo = createServerFn({ method: "POST" })
  .validator(corrigirNomeParticipanteSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("cadastros.pessoas.alterar");
    return corrigirNomeDoParticipante(data, sessao);
  });

/**
 * Troca (ou remove, com `pessoaId: null`) a Contratante, Contratada ou
 * Interveniente que a grade mostra para o conexo. Muda o CONTRATO — vale para
 * todos os conexos dele.
 */
export const trocarParteDoConexo = createServerFn({ method: "POST" })
  .validator(trocarParteSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("contratos.alterar");
    return trocarParte(data, sessao);
  });

/**
 * Pessoas para o seletor de parte/participante na grade.
 *
 * Só para quem pode usar o seletor: trocar a parte (`contratos.alterar`) ou o
 * participante (`conexos.editar`). Até a 1.4.27 bastava estar autenticado, e
 * qualquer login baixava as ~6 mil pessoas com CPF/CNPJ (auditoria de
 * 24/11/2026). O documento, que ajuda a distinguir homônimos, só vai para quem
 * tem `cadastros.pessoas.visualizar`.
 */
export const listarPessoasParaEscolha = createServerFn({ method: "GET" }).handler(async () => {
  const sessao = await exigirPermissao("conexos.editar", "contratos.alterar");
  const pessoas = await listarPessoas();
  return podeVerDocumentos(sessao.permissoes)
    ? pessoas
    : pessoas.map((pessoa) => ({ ...pessoa, documento: "" }));
});

/**
 * Altera o tipo (Venda / Serviços artísticos) do contrato de um dos lados do
 * conexo. Muda o CONTRATO — vale para todos os conexos dele.
 */
export const alterarTipoContratoDoConexo = createServerFn({ method: "POST" })
  .validator(alterarTipoSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("contratos.alterar");
    return alterarTipoContrato(data, sessao);
  });
