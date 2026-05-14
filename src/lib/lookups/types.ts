export type StatusLookup = "ATIVO" | "INATIVO";

export interface LookupItem {
  id: string;
  codigo: string; // 2 dígitos, sequencial, automático
  nome: string; // texto principal (50)
  status: StatusLookup;
  criadoEm: string;
  atualizadoEm: string;
  // campos extras opcionais, dependentes do cadastro
  extra?: Record<string, string>;
}

export interface ExtraField {
  key: string;
  label: string;
  type: "text" | "select";
  options?: { value: string; label: string }[];
  required?: boolean;
}
