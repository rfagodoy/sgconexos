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
function normalizar(s: string): string {
  return s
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
  const v = bruto.trim();
  switch (campo) {
    case "tipoCadastro": {
      // A grade MOSTRA o rótulo ("PF Brasileira") e a planilha pode trazer o
      // código; os dois são aceitos.
      const chave = normalizar(v);
      for (const [codigo, rotulo] of Object.entries(TIPOS_CADASTRO)) {
        if (normalizar(codigo) === chave || normalizar(rotulo) === chave) {
          return { ok: true, valor: codigo };
        }
      }
      return recusa(
        `Tipo de cadastro inválido: "${v}". Use ${Object.values(TIPOS_CADASTRO).join(", ")}.`,
      );
    }
    case "cpf":
      if (!v) return { ok: true, valor: null };
      if (!cpfValido(v)) return recusa(`CPF inválido: "${v}". Confira os dígitos.`);
      return { ok: true, valor: formatarCpf(v) };
    case "cnpj":
      if (!v) return { ok: true, valor: null };
      if (!cnpjValido(v)) return recusa(`CNPJ inválido: "${v}". Confira os dígitos.`);
      return { ok: true, valor: formatarCnpj(v) };
    case "numeroIdentificacao":
      if (v.length > 450) return recusa("Número de identificação muito longo.");
      return { ok: true, valor: v || null };
    case "codigoSap":
      // Coluna NOT NULL: vazio é ''.
      if (v.length > 150) return recusa("Código SAP muito longo.");
      return { ok: true, valor: v };
    case "email":
      // NOT NULL também. A validação é a do formulário (tem `@`), um pouco mais
      // firme: algo antes e um domínio com ponto depois. Validar e-mail "de
      // verdade" por regex é uma causa perdida; isto pega o erro de digitação.
      if (!v) return { ok: true, valor: "" };
      if (v.length > 450 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        return recusa(`E-mail inválido: "${v}".`);
      }
      return { ok: true, valor: v };
    case "dataNascimento":
      return converterData(v, hoje);
    case "participanteFalecido": {
      // A coluna é TEXTO LIVRE, não booleano: a base tem "Titular falecido em
      // 2025", "Falecido em 2024"… e a grade mostra o texto como está. Então:
      // sim/true vira "Sim"; não/false/vazio LIMPA (é o que o formulário grava
      // para quem não faleceu); qualquer outro texto é gravado como veio, no
      // limite de 50 caracteres do formulário.
      const n = normalizar(v);
      if (n === "" || n === "nao" || n === "false" || n === "n") return { ok: true, valor: null };
      if (n === "sim" || n === "true" || n === "s") return { ok: true, valor: "Sim" };
      if (v.length > 50) return recusa("Participante falecido: máximo de 50 caracteres.");
      return { ok: true, valor: v };
    }
    case "telefonesCelular":
    case "telefonesFixo": {
      // Mesmo formato de `updatePessoaFields`: array JSON em NVARCHAR(MAX).
      // Número com a quantidade certa de dígitos ganha a máscara do formulário;
      // o resto (telefone do exterior, ramal) vai como foi digitado, em vez de
      // ser recusado — a pessoa pode ser estrangeira.
      const [mascara, digitos] = campo === "telefonesCelular" ? [maskCelular, 11] : [maskFixo, 10];
      const lista = v
        .split(/[,;]/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (soDigitos(t).length === digitos ? mascara(t) : t));
      return { ok: true, valor: JSON.stringify(lista) };
    }
  }
}

/** yyyy-mm-dd ou dd/mm/aaaa → yyyy-mm-dd; vazio → NULL. Recusa data impossível ou futura. */
function converterData(v: string, hoje: number): CampoConvertido {
  if (!v) return { ok: true, valor: null };
  let iso: string | null = null;
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const m2 = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (m1) iso = `${m1[1]}-${m1[2]}-${m1[3]}`;
  else if (m2) iso = `${m2[3]}-${m2[2]}-${m2[1]}`;
  // Date.UTC normaliza 31/02 para 03/03; comparar de volta é o que pega a data
  // que não existe.
  const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
  if (!iso || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
    return recusa(`Data de nascimento inválida: "${v}". Use dd/mm/aaaa.`);
  }
  if (d.getTime() > hoje) return recusa("Data de nascimento não pode ser futura.");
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
  const r = converterCampoPessoa(campo, bruto);
  if (!r.ok) return null;
  if (r.valor == null) return "";
  if (campo === "telefonesCelular" || campo === "telefonesFixo") {
    return r.valor.replace(/["[\]]/g, "").replace(/,/g, ", ");
  }
  return r.valor;
}
