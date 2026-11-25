/**
 * O valor que um campo do cadastro da pessoa GANHA ao ser gravado pela grade
 * de Conexos (1.1.7) — e, desde a 1.1.11, o texto que a grade passa a mostrar.
 *
 * Arquivo PURO de propósito: o servidor o usa para converter antes do UPDATE
 * (`edicao-cadastros.ts`), e a grade o usa para saber o que a célula vai
 * mostrar depois de gravar. O Ctrl+Z precisa disso: ele confere se a célula
 * ainda tem o valor que a edição deixou, e o servidor NÃO grava o que foi
 * digitado — formata o CPF ("12345678909" → "123.456.789-09"), o CNPJ e os
 * telefones, transforma "s" em "Sim", tira os espaços das pontas. Comparando
 * com o digitado, o desfazer achava que outra pessoa tinha mexido e pulava a
 * célula. A regra precisa ser UMA só para os dois lados.
 */
import { cnpjValido, cpfValido, formatarCnpj, formatarCpf, soDigitos } from "@/lib/documentos";
import { maskCelular, maskFixo } from "@/lib/pessoas/validators";
import type { CampoPessoaEditavel } from "./edicao-cadastros-entradas";

/** Código gravado ↔ rótulo da grade (o mesmo `TIPO_CADASTRO` de columns-sql.ts). */
export const TIPOS_CADASTRO: Record<string, string> = {
  PF_BRASILEIRA: "PF Brasileira",
  PJ_BRASILEIRA: "PJ Brasileira",
  PF_ESTRANGEIRA: "PF Estrangeira",
  PJ_ESTRANGEIRA: "PJ Estrangeira",
};

/** Minúsculas, sem acento e sem espaço/sublinhado — para casar rótulo com código. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

/** `null` no `valor` = gravar NULL. */
export type CampoConvertido = { ok: true; valor: string | null } | { ok: false; motivo: string };

const recusa = (motivo: string): CampoConvertido => ({ ok: false, motivo });

/**
 * Converte o texto da célula no valor da coluna.
 *
 * Os limites vêm do formulário de Pessoas quando ele é mais restrito que a
 * coluna e a base não o contradiz; quando a base já tem valores fora da regra do
 * formulário (código SAP com letra: 9 cadastros), vale só o tamanho da coluna —
 * recusar aqui travaria a edição de quem já está assim.
 *
 * `hoje` só existe para o teste da data de nascimento futura.
 */
export function converterCampoPessoa(
  campo: CampoPessoaEditavel,
  bruto: string,
  hoje: number = Date.now(),
): CampoConvertido {
  const valor = bruto.trim();
  switch (campo) {
    case "tipoCadastro": {
      // A grade MOSTRA o rótulo ("PF Brasileira") e a planilha pode trazer o
      // código; os dois são aceitos.
      const chave = normalizar(valor);
      for (const [codigo, rotulo] of Object.entries(TIPOS_CADASTRO)) {
        if (normalizar(codigo) === chave || normalizar(rotulo) === chave) {
          return { ok: true, valor: codigo };
        }
      }
      return recusa(
        `Tipo de cadastro inválido: "${valor}". Use ${Object.values(TIPOS_CADASTRO).join(", ")}.`,
      );
    }
    case "cpf":
      if (!valor) return { ok: true, valor: null };
      if (!cpfValido(valor)) return recusa(`CPF inválido: "${valor}". Confira os dígitos.`);
      return { ok: true, valor: formatarCpf(valor) };
    case "cnpj":
      if (!valor) return { ok: true, valor: null };
      if (!cnpjValido(valor)) return recusa(`CNPJ inválido: "${valor}". Confira os dígitos.`);
      return { ok: true, valor: formatarCnpj(valor) };
    case "numeroIdentificacao":
      if (valor.length > 450) return recusa("Número de identificação muito longo.");
      return { ok: true, valor: valor || null };
    case "codigoSap":
      // Coluna NOT NULL: vazio é ''.
      if (valor.length > 150) return recusa("Código SAP muito longo.");
      return { ok: true, valor: valor };
    case "email":
      // NOT NULL também. A validação é a do formulário (tem `@`), um pouco mais
      // firme: algo antes e um domínio com ponto depois. Validar e-mail "de
      // verdade" por regex é uma causa perdida; isto pega o erro de digitação.
      if (!valor) return { ok: true, valor: "" };
      if (valor.length > 450 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) {
        return recusa(`E-mail inválido: "${valor}".`);
      }
      return { ok: true, valor: valor };
    case "dataNascimento":
      return converterData(valor, hoje);
    case "participanteFalecido": {
      // A coluna é TEXTO LIVRE, não booleano: a base tem "Titular falecido em
      // 2025", "Falecido em 2024"… e a grade mostra o texto como está. Então:
      // sim/true vira "Sim"; não/false/vazio LIMPA (é o que o formulário grava
      // para quem não faleceu); qualquer outro texto é gravado como veio, no
      // limite de 50 caracteres do formulário.
      const normalizado = normalizar(valor);
      if (
        normalizado === "" ||
        normalizado === "nao" ||
        normalizado === "false" ||
        normalizado === "n"
      )
        return { ok: true, valor: null };
      if (normalizado === "sim" || normalizado === "true" || normalizado === "s")
        return { ok: true, valor: "Sim" };
      if (valor.length > 50) return recusa("Participante falecido: máximo de 50 caracteres.");
      return { ok: true, valor: valor };
    }
    case "telefonesCelular":
    case "telefonesFixo": {
      // Mesmo formato de `updatePessoaFields`: array JSON em NVARCHAR(MAX).
      // Número com a quantidade certa de dígitos ganha a máscara do formulário;
      // o resto (telefone do exterior, ramal) vai como foi digitado, em vez de
      // ser recusado — a pessoa pode ser estrangeira.
      const [mascara, digitos] = campo === "telefonesCelular" ? [maskCelular, 11] : [maskFixo, 10];
      const lista = valor
        .split(/[,;]/)
        .map((telefone) => telefone.trim())
        .filter(Boolean)
        .map((telefone) => (soDigitos(telefone).length === digitos ? mascara(telefone) : telefone));
      return { ok: true, valor: JSON.stringify(lista) };
    }
  }
}

/** yyyy-mm-dd ou dd/mm/aaaa → yyyy-mm-dd; vazio → NULL. Recusa data impossível ou futura. */
function converterData(valor: string, hoje: number): CampoConvertido {
  if (!valor) return { ok: true, valor: null };
  let iso: string | null = null;
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  const m2 = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
  if (m1) iso = `${m1[1]}-${m1[2]}-${m1[3]}`;
  else if (m2) iso = `${m2[3]}-${m2[2]}-${m2[1]}`;
  // Date.UTC normaliza 31/02 para 03/03; comparar de volta é o que pega a data
  // que não existe.
  const data = iso ? new Date(`${iso}T00:00:00Z`) : null;
  if (!iso || !data || Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) {
    return recusa(`Data de nascimento inválida: "${valor}". Use dd/mm/aaaa.`);
  }
  if (data.getTime() > hoje) return recusa("Data de nascimento não pode ser futura.");
  return { ok: true, valor: iso };
}

/**
 * O texto que a CÉLULA mostra depois de gravar `bruto` — no formato de gravação
 * da grade (`valorDeGravacao`), que é contra o que o Ctrl+Z confere.
 *
 * Espelha a LEITURA da coluna em `columns-sql.ts`: telefones saem do JSON pelo
 * `TEL` (sem colchetes e aspas, vírgula vira ", "); o tipo de cadastro é lista,
 * e a lista grava pelo código. Valor recusado devolve `null`: o servidor não
 * grava, e o desfazer não tem o que conferir.
 */
export function textoGravadoDoCampoPessoa(
  campo: CampoPessoaEditavel,
  bruto: string,
): string | null {
  const convertido = converterCampoPessoa(campo, bruto);
  if (!convertido.ok) return null;
  if (convertido.valor == null) return "";
  if (campo === "telefonesCelular" || campo === "telefonesFixo") {
    return convertido.valor.replace(/["[\]]/g, "").replace(/,/g, ", ");
  }
  return convertido.valor;
}
