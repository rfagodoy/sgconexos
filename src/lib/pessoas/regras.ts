/**
 * Validação de uma gravação de Pessoa pelos campos ALTERADOS (1.4.31) — puro,
 * serve ao formulário e ao servidor.
 *
 * Por que só o que muda: a carga trouxe cadastros fora das regras do
 * formulário (medido em 26/11/2026: 86 Códigos SAP com letras, 25 CPFs
 * inválidos, 1.128 CNPJs com máscara, 3.755 e-mails e 2.598 SAPs vazios, nomes
 * acima de 100 caracteres). Exigir o registro inteiro deixaria essas pessoas
 * ineditáveis — trocar um telefone esbarraria no SAP "F01001441". Conferir o
 * que muda impede gravar um valor NOVO fora da regra e deixa o antigo como
 * está.
 *
 * As regras de cada campo são as do formulário (`criarPessoaSchema`). O que
 * este arquivo acrescenta é a coerência com o tipo de cadastro:
 * - CPF só em PF brasileira, CNPJ só em PJ brasileira, número de identificação
 *   só em estrangeiro, nascimento e "participante falecido" só em PF;
 * - mandar um valor NOVO num campo de outro tipo é recusado;
 * - ao TROCAR o tipo, os campos do tipo antigo são limpos e o documento do
 *   tipo novo passa a ser exigido (mesmo que não tenha mudado).
 * Um campo de outro tipo que já estava gravado e não mudou (27 PJs com CPF na
 * carga) fica como está: o formulário nem o mostra, e apagá-lo sem ninguém ver
 * seria perder dado.
 */
import type { z } from "zod";
import { mesmoValor, validarAlterados, type FalhaDeCampo } from "@/lib/validacao/alterados";
import { criarPessoaSchema } from "./schema";
import { TIPO_CADASTRO_LABEL, type StatusPessoa, type TipoCadastro } from "./types";

export interface DadosPessoa {
  tipoCadastro: TipoCadastro;
  nome: string;
  numeroIdentificacao: string | null;
  cnpj: string | null;
  cpf: string | null;
  dataNascimento: string | null;
  participanteFalecido: string | null;
  codigoSap: string;
  email: string;
  telefonesCelular: string[];
  telefonesFixo: string[];
  status: StatusPessoa;
}

type CampoDeTipo =
  | "cpf"
  | "cnpj"
  | "numeroIdentificacao"
  | "dataNascimento"
  | "participanteFalecido";

const CAMPOS_DE_TIPO: readonly CampoDeTipo[] = [
  "cpf",
  "cnpj",
  "numeroIdentificacao",
  "dataNascimento",
  "participanteFalecido",
];

/** Os campos que cada tipo de cadastro usa (os mesmos que o formulário mostra). */
export const CAMPOS_DO_TIPO: Record<TipoCadastro, readonly CampoDeTipo[]> = {
  PF_BRASILEIRA: ["cpf", "dataNascimento", "participanteFalecido"],
  PJ_BRASILEIRA: ["cnpj"],
  PF_ESTRANGEIRA: ["numeroIdentificacao", "dataNascimento", "participanteFalecido"],
  PJ_ESTRANGEIRA: ["numeroIdentificacao"],
};

/** O documento obrigatório de cada tipo. */
export const DOCUMENTO_DO_TIPO: Record<TipoCadastro, CampoDeTipo> = {
  PF_BRASILEIRA: "cpf",
  PJ_BRASILEIRA: "cnpj",
  PF_ESTRANGEIRA: "numeroIdentificacao",
  PJ_ESTRANGEIRA: "numeroIdentificacao",
};

export const ROTULOS_PESSOA: Record<string, string> = {
  tipoCadastro: "Tipo de cadastro",
  nome: "Nome/Razão Social",
  numeroIdentificacao: "Número de identificação",
  cnpj: "CNPJ",
  cpf: "CPF",
  dataNascimento: "Data de nascimento",
  participanteFalecido: "Participante falecido",
  codigoSap: "Código SAP",
  email: "E-mail",
  telefonesCelular: "Celulares",
  telefonesFixo: "Telefones fixos",
  status: "Status",
};

const vazio = (valor: unknown) => valor === null || valor === undefined || valor === "";

/** Documento sem máscara, em maiúsculas (o CNPJ pode ser alfanumérico). */
export function soLetrasEDigitos(texto: string | null | undefined): string {
  return (texto ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** O `shape` (campo → regra) do formulário para um tipo de cadastro. */
function shapeDoTipo(tipo: TipoCadastro, inclusao: boolean): Record<string, z.ZodType> {
  // SAP e e-mail vazios (1.4.13/1.4.19): na inclusão sempre podem — o
  // servidor não sabe se veio da janela do herdeiro/contratado, que os deixa
  // vazios. Na edição, vazio só passa se já era vazio: aí o campo não mudou e
  // nem é conferido (o mesmo de `pessoa-form.tsx`).
  const schema = criarPessoaSchema({ codigoSap: inclusao, email: inclusao });
  const opcao = schema.options.find((item) => item.shape.tipoCadastro.value === tipo);
  return (opcao?.shape ?? {}) as Record<string, z.ZodType>;
}

/**
 * Confere uma gravação de pessoa. `antes` nulo é inclusão (tudo é conferido).
 * Devolve o registro FINAL (o de antes com as mudanças, já transformadas pelo
 * schema: nome sem espaços nas pontas, CNPJ sem máscara…), as falhas e os
 * campos que mudaram.
 */
export function validarPessoaAlterada(
  antes: DadosPessoa | null,
  novoBruto: DadosPessoa,
): { valores: DadosPessoa; falhas: FalhaDeCampo[]; alterados: string[] } {
  const tipo = novoBruto.tipoCadastro;
  const inclusao = !antes;
  const tipoMudou = !!antes && antes.tipoCadastro !== tipo;
  const novo: DadosPessoa = { ...novoBruto };
  const falhas: FalhaDeCampo[] = [];
  const doTipo = CAMPOS_DO_TIPO[tipo] ?? [];

  // Mesmo documento com outra máscara não é mudança: a base tem CPF/CNPJ com e
  // sem máscara, e reabrir um cadastro não pode "mudar" o documento dele.
  if (antes) {
    for (const campo of ["cpf", "cnpj"] as const) {
      const valor = novo[campo];
      if (!vazio(valor) && soLetrasEDigitos(valor) === soLetrasEDigitos(antes[campo])) {
        novo[campo] = antes[campo];
      }
    }
  }

  for (const campo of CAMPOS_DE_TIPO) {
    if (doTipo.includes(campo)) continue;
    const valor = novo[campo];
    const mudou = !antes || !mesmoValor(antes[campo], valor);
    if (!vazio(valor) && mudou) {
      falhas.push({
        campo,
        mensagem: `não se aplica a ${TIPO_CADASTRO_LABEL[tipo] ?? tipo}`,
      });
    } else if (tipoMudou) {
      novo[campo] = null;
    }
  }

  // Os campos do tipo entram como texto ("" quando vazios), para que a regra
  // do formulário os confira: o documento vazio vira "CPF é obrigatório", e
  // não "esperava texto".
  const paraConferir: Record<string, unknown> = { ...novo };
  for (const campo of doTipo) paraConferir[campo] = novo[campo] ?? "";
  const antesParaConferir: Record<string, unknown> | null = antes ? { ...antes } : null;
  if (antesParaConferir) for (const campo of doTipo) antesParaConferir[campo] ??= "";

  const shape = shapeDoTipo(tipo, inclusao);
  const documento = DOCUMENTO_DO_TIPO[tipo];
  const resultado = validarAlterados<Record<string, unknown>>(
    shape,
    antesParaConferir,
    paraConferir,
    [
      {
        // Trocou o tipo: o documento do tipo novo é exigido mesmo sem ter mudado
        // (a PJ que vira PF precisa de CPF válido).
        campos: ["tipoCadastro"],
        campo: documento,
        conferir: (registro) => {
          const regra = shape[documento];
          if (!regra || inclusao) return null;
          const lido = regra.safeParse(registro[documento] ?? "");
          return lido.success ? null : (lido.error.issues[0]?.message ?? "Valor inválido");
        },
      },
    ],
  );
  falhas.push(...resultado.falhas);

  const valores = { ...(resultado.valores as unknown as DadosPessoa) };
  // Opcional vazio é gravado como NULL, como sempre foi.
  for (const campo of CAMPOS_DE_TIPO) if (vazio(valores[campo])) valores[campo] = null;

  const vistas = new Set<string>();
  const unicas = falhas.filter((falha) => {
    if (vistas.has(falha.campo)) return false;
    vistas.add(falha.campo);
    return true;
  });
  return { valores, falhas: unicas, alterados: resultado.alterados };
}
