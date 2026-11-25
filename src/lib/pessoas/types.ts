export type TipoCadastro = "PF_ESTRANGEIRA" | "PF_BRASILEIRA" | "PJ_ESTRANGEIRA" | "PJ_BRASILEIRA";

export const TIPO_CADASTRO_LABEL: Record<TipoCadastro, string> = {
  PF_ESTRANGEIRA: "Pessoa Física Estrangeira",
  PF_BRASILEIRA: "Pessoa Física Brasileira",
  PJ_ESTRANGEIRA: "Pessoa Jurídica Estrangeira",
  PJ_BRASILEIRA: "Pessoa Jurídica Brasileira",
};

/** Só pessoa física: participante e herdeiro (1.4.13). */
export const TIPOS_PESSOA_FISICA: readonly TipoCadastro[] = ["PF_BRASILEIRA", "PF_ESTRANGEIRA"];

export const TIPO_CADASTRO_BADGE: Record<TipoCadastro, string> = {
  PF_ESTRANGEIRA: "PF Estrangeira",
  PF_BRASILEIRA: "PF Brasileira",
  PJ_ESTRANGEIRA: "PJ Estrangeira",
  PJ_BRASILEIRA: "PJ Brasileira",
};

export type StatusPessoa = "ATIVO" | "INATIVO";

export interface Pessoa {
  id: string;
  tipoCadastro: TipoCadastro;
  nome: string;
  numeroIdentificacao?: string; // estrangeiros
  cnpj?: string; // PJ BR
  cpf?: string; // PF BR
  dataNascimento?: string; // PF BR e PF estrangeira (ISO date: YYYY-MM-DD)
  participanteFalecido?: string; // PF BR e PF estrangeira (max 50 chars)
  codigoSap: string;
  email: string;
  telefonesCelular: string[];
  telefonesFixo: string[];
  status: StatusPessoa;
  criadoEm: string;
  atualizadoEm: string;
}

export function getDocumento(pessoa: Pessoa): string {
  switch (pessoa.tipoCadastro) {
    case "PF_BRASILEIRA":
      return pessoa.cpf ? `CPF ${pessoa.cpf}` : "—";
    case "PJ_BRASILEIRA":
      return pessoa.cnpj ? `CNPJ ${pessoa.cnpj}` : "—";
    case "PF_ESTRANGEIRA":
    case "PJ_ESTRANGEIRA":
      return pessoa.numeroIdentificacao ? `ID ${pessoa.numeroIdentificacao}` : "—";
  }
}
