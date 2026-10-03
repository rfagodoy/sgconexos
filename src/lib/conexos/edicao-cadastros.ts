/**
 * Edição, a partir da grade de Conexos, do que NÃO é do conexo: o cadastro da
 * pessoa (participante e contratada), as partes do contrato e o tipo do
 * contrato (1.1.7).
 *
 * ── Por que um arquivo à parte, e não mais um ramo de `updateConexoFields` ──
 *
 * Nada aqui grava em `conexos`. Grava em `pessoas`, `contrato_partes` e
 * `contratos` — registros COMPARTILHADOS: a mesma pessoa é participante de
 * dezenas de conexos, o mesmo contrato serve a centenas. A célula está na
 * linha de um conexo, mas a alteração vale para todos os que usam o registro.
 * Por isso cada função devolve `conexosAfetados`: a tela precisa dizer isso ao
 * usuário, e recarregar a grade inteira, não só a linha.
 *
 * ── O alvo é resolvido no SERVIDOR ──
 *
 * A tela manda só o conexo e o que quer mudar; qual pessoa ou qual contrato
 * aquilo significa é decidido aqui, com a MESMA regra que a grade usa para
 * mostrar a célula (`PARTE_APPLY`/`PARTE_CAMPO` em `columns-sql.ts`). Se a tela
 * mandasse o id da pessoa, bastaria a grade estar defasada para gravar na
 * pessoa errada — e uma regra copiada no cliente divergiria da do SQL na
 * primeira mudança.
 *
 * ── As mensagens ──
 *
 * Toda recusa vai com `mensagemDeConflito`: o `statusCode` não atravessa o
 * server function, só a `message` (ver `conflito.ts`), e a marca é o que deixa
 * a tela mostrar a frase em vez de um "erro ao salvar" genérico. 400 para
 * valor inválido, 409 para o que esbarra no estado da base (sem contratada,
 * documento de outra pessoa).
 *
 * Este arquivo é só SERVIDOR: a lógica, sem guarda de permissão, para que
 * `scripts/verificar-edicao-cadastros.ts` a exercite sem sessão. Os server
 * functions que a tela chama, com a guarda, ficam em `edicao-cadastros-actions.ts`.
 */
import { z } from "zod";
import { execute, query, queryOne } from "@/db/client";
import { ErroHttp } from "@/lib/auth/sessao";
import {
  chaveCnpj,
  cnpjValido,
  cpfValido,
  formatarCnpj,
  formatarCpf,
  soDigitos,
} from "@/lib/documentos";
import { maskCelular, maskFixo } from "@/lib/pessoas/validators";
import { mensagemDeConflito } from "./conflito";
import {
  CAMPOS_PESSOA_EDITAVEIS,
  alterarTipoSchema,
  editarCampoPessoaSchema,
  trocarParteSchema,
  type CampoPessoaEditavel,
} from "./edicao-cadastros-entradas";

// ─── Recusas ──────────────────────────────────────────────────────────────────

/** Valor que não pode ser gravado como veio (formato, dígito verificador). */
function invalido(msg: string): never {
  throw new ErroHttp(400, mensagemDeConflito(msg));
}

/** O pedido é válido, mas o estado da base impede (sem contratada, duplicado). */
function conflito(msg: string): never {
  throw new ErroHttp(409, mensagemDeConflito(msg));
}

// ─── Resolução do alvo (mesma regra da grade) ────────────────────────────────

export type Papel = "CONTRATANTE" | "CONTRATADA" | "INTERVENIENTE";

type ParteExibida = {
  /** Contrato de serviços artísticos do conexo (`conexos.contrato_id`). */
  saId: string | null;
  /** Contrato de venda que o conexo enxerga pelo licenciamento. */
  vendaId: string | null;
  /** Linha de `contrato_partes` que a grade mostra no lado de venda. */
  vendaParteId: string | null;
  vendaPessoaId: string | null;
  saParteId: string | null;
  saPessoaId: string | null;
};

/**
 * As duas candidatas a parte de um papel, do jeito que a grade as lê.
 *
 * Espelha `PARTE_APPLY`: `top 1 … order by cp.id`, com JOIN (interno) em
 * `pessoas` — uma parte que aponta para pessoa inexistente não conta, e a grade
 * cai para o outro lado. Os contratos entram por `left join contratos`, como
 * no `CONEXO_FROM`: um `contrato_id` órfão vale como "sem contrato".
 *
 * Diferente da grade, o `papel` vai por parâmetro: lá ele é constante do
 * código, aqui vem do pedido (já filtrado pelo `z.enum` do validador).
 */
async function parteExibida(conexoId: string, papel: Papel): Promise<ParteExibida> {
  const linha = await queryOne<ParteExibida>(
    `select csa.id as saId, cv.id as vendaId,
            pv.parteId as vendaParteId, pv.pessoaId as vendaPessoaId,
            ps.parteId as saParteId, ps.pessoaId as saPessoaId
       from conexos c
       left join contratos csa on csa.id = c.contrato_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
       outer apply (select top 1 cp.id as parteId, cp.pessoa_id as pessoaId
                      from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
                     where cp.contrato_id = cv.id and cp.papel = @p1
                     order by cp.id) pv
       outer apply (select top 1 cp.id as parteId, cp.pessoa_id as pessoaId
                      from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
                     where cp.contrato_id = csa.id and cp.papel = @p1
                     order by cp.id) ps
      where c.id = @p0`,
    [conexoId, papel],
  );
  if (!linha) conflito("Este conexo não existe mais.");
  return linha;
}

/**
 * Pessoa que a célula está mostrando.
 *
 * Contratada: a do contrato de VENDA quando ele tem uma, senão a do de
 * serviços artísticos — a regra de `PARTE_CAMPO`, que decide o LADO uma vez e
 * lê todos os campos dele (não campo a campo).
 */
async function pessoaDoConexo(
  conexoId: string,
  alvo: "participante" | "contratada",
): Promise<string> {
  if (alvo === "participante") {
    const c = await queryOne<{ pessoaId: string | null }>(
      `select c.pessoa_id as pessoaId from conexos c
         join pessoas pe on pe.id = c.pessoa_id
        where c.id = @p0`,
      [conexoId],
    );
    if (!c?.pessoaId) {
      const existe = await queryOne(`select 1 as x from conexos where id = @p0`, [conexoId]);
      if (!existe) conflito("Este conexo não existe mais.");
      conflito("Este conexo não tem participante. Escolha um na coluna Participante.");
    }
    return c.pessoaId;
  }
  const p = await parteExibida(conexoId, "CONTRATADA");
  const pessoaId = p.vendaPessoaId ?? p.saPessoaId;
  if (!pessoaId) conflito("Este conexo não tem contratada. Escolha uma na coluna Contratada.");
  return pessoaId;
}

// ─── Contagem de conexos afetados ─────────────────────────────────────────────

/**
 * Quantos conexos usam um contrato — pelos DOIS caminhos, como o escopo
 * "contrato" de `recalcularConexos`: serviços artísticos direto, venda pelo
 * licenciamento. É exata.
 */
async function conexosDoContrato(contratoId: string): Promise<number> {
  const r = await queryOne<{ n: number }>(
    `select count(*) as n from conexos
      where contrato_id = @p0
         or licenciamento_id in (select id from licenciamentos where contrato_id = @p0)`,
    [contratoId],
  );
  return r?.n ?? 0;
}

/**
 * Quantos conexos a alteração de uma pessoa alcança, NO PAPEL editado.
 *
 * Participante: exata (`conexos.pessoa_id`).
 *
 * Contratada: APROXIMADA, por cima. Conta os conexos de todo contrato em que a
 * pessoa é CONTRATADA, sem aplicar a precedência venda → serviços artísticos:
 * um conexo cujo contrato de SA tem esta pessoa, mas cujo contrato de venda tem
 * outra contratada, entra na conta embora a grade mostre a outra. Aplicar a
 * regra exata custaria os dois OUTER APPLY sobre a tabela inteira; para um
 * aviso de "isto vale para N conexos", errar para MAIS é o lado seguro.
 */
async function conexosDaPessoa(
  pessoaId: string,
  alvo: "participante" | "contratada",
): Promise<number> {
  if (alvo === "participante") {
    const r = await queryOne<{ n: number }>(
      `select count(*) as n from conexos where pessoa_id = @p0`,
      [pessoaId],
    );
    return r?.n ?? 0;
  }
  const r = await queryOne<{ n: number }>(
    `select count(*) as n from conexos c
      where c.contrato_id in (select contrato_id from contrato_partes
                               where pessoa_id = @p0 and papel = 'CONTRATADA')
         or c.licenciamento_id in (
              select l.id from licenciamentos l
               where l.contrato_id in (select contrato_id from contrato_partes
                                        where pessoa_id = @p0 and papel = 'CONTRATADA'))`,
    [pessoaId],
  );
  return r?.n ?? 0;
}

// ─── 1. Campo do cadastro da pessoa ──────────────────────────────────────────

/** Campo da tela → coluna física. É a whitelist: a coluna nunca vem do cliente. */
const COLUNA: Record<CampoPessoaEditavel, string> = {
  tipoCadastro: "tipo_cadastro",
  cnpj: "cnpj",
  cpf: "cpf",
  numeroIdentificacao: "numero_identificacao",
  codigoSap: "codigo_sap",
  email: "email",
  dataNascimento: "data_nascimento",
  participanteFalecido: "participante_falecido",
  telefonesCelular: "telefones_celular",
  telefonesFixo: "telefones_fixo",
};

/** Código gravado ↔ rótulo da grade (o mesmo `TIPO_CADASTRO` de columns-sql.ts). */
const TIPOS_CADASTRO: Record<string, string> = {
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

/**
 * Converte o texto da célula no valor da coluna. `null` = gravar NULL.
 *
 * Os limites vêm do formulário de Pessoas quando ele é mais restrito que a
 * coluna e a base não o contradiz; quando a base já tem valores fora da regra do
 * formulário (código SAP com letra: 9 cadastros), vale só o tamanho da coluna —
 * recusar aqui travaria a edição de quem já está assim.
 */
function converterCampo(campo: CampoPessoaEditavel, bruto: string): string | null {
  const v = bruto.trim();
  switch (campo) {
    case "tipoCadastro": {
      // A grade MOSTRA o rótulo ("PF Brasileira") e a planilha pode trazer o
      // código; os dois são aceitos.
      const chave = normalizar(v);
      for (const [codigo, rotulo] of Object.entries(TIPOS_CADASTRO)) {
        if (normalizar(codigo) === chave || normalizar(rotulo) === chave) return codigo;
      }
      return invalido(
        `Tipo de cadastro inválido: "${v}". Use ${Object.values(TIPOS_CADASTRO).join(", ")}.`,
      );
    }
    case "cpf":
      if (!v) return null;
      if (!cpfValido(v)) return invalido(`CPF inválido: "${v}". Confira os dígitos.`);
      return formatarCpf(v);
    case "cnpj":
      if (!v) return null;
      if (!cnpjValido(v)) return invalido(`CNPJ inválido: "${v}". Confira os dígitos.`);
      return formatarCnpj(v);
    case "numeroIdentificacao":
      if (v.length > 450) return invalido("Número de identificação muito longo.");
      return v || null;
    case "codigoSap":
      // Coluna NOT NULL: vazio é ''.
      if (v.length > 150) return invalido("Código SAP muito longo.");
      return v;
    case "email":
      // NOT NULL também. A validação é a do formulário (tem `@`), um pouco mais
      // firme: algo antes e um domínio com ponto depois. Validar e-mail "de
      // verdade" por regex é uma causa perdida; isto pega o erro de digitação.
      if (!v) return "";
      if (v.length > 450 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        return invalido(`E-mail inválido: "${v}".`);
      }
      return v;
    case "dataNascimento":
      return converterData(v);
    case "participanteFalecido": {
      // A coluna é TEXTO LIVRE, não booleano: a base tem "Titular falecido em
      // 2025", "Falecido em 2024"… e a grade mostra o texto como está. Então:
      // sim/true vira "Sim"; não/false/vazio LIMPA (é o que o formulário grava
      // para quem não faleceu); qualquer outro texto é gravado como veio, no
      // limite de 50 caracteres do formulário.
      const n = normalizar(v);
      if (n === "" || n === "nao" || n === "false" || n === "n") return null;
      if (n === "sim" || n === "true" || n === "s") return "Sim";
      if (v.length > 50) return invalido("Participante falecido: máximo de 50 caracteres.");
      return v;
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
      return JSON.stringify(lista);
    }
  }
}

/** yyyy-mm-dd ou dd/mm/aaaa → yyyy-mm-dd; vazio → NULL. Recusa data impossível ou futura. */
function converterData(v: string): string | null {
  if (!v) return null;
  let iso: string | null = null;
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const m2 = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (m1) iso = `${m1[1]}-${m1[2]}-${m1[3]}`;
  else if (m2) iso = `${m2[3]}-${m2[2]}-${m2[1]}`;
  // Date.UTC normaliza 31/02 para 03/03; comparar de volta é o que pega a data
  // que não existe.
  const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
  if (!iso || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
    return invalido(`Data de nascimento inválida: "${v}". Use dd/mm/aaaa.`);
  }
  if (d.getTime() > Date.now()) return invalido("Data de nascimento não pode ser futura.");
  return iso;
}

/**
 * Recusa documento que já pertence a OUTRA pessoa.
 *
 * Compara sem máscara: a base tem os dois formatos (e até "02.920.4439-92"),
 * então comparar o texto cru deixaria passar o mesmo CPF escrito diferente. O
 * `replace` no SQL tira os separadores que aparecem na base; o CNPJ também sobe
 * para maiúsculas por causa do formato alfanumérico.
 *
 * Por que recusar em vez de gravar: dois cadastros com o mesmo CPF são quase
 * sempre a MESMA pessoa duplicada, e o certo é apontar o conexo para o cadastro
 * que já existe. A mensagem diz isso.
 *
 * ⚠️ Não há índice único que garanta isto: duas gravações simultâneas do mesmo
 * documento em pessoas diferentes passariam as duas. É uma conferência de
 * conforto, como a do formulário — criar o índice exigiria antes limpar as
 * duplicatas que a base já tem (cpf "0", por exemplo).
 */
async function recusarDocumentoDuplicado(
  campo: "cpf" | "cnpj",
  valor: string,
  pessoaId: string,
): Promise<void> {
  const chave = campo === "cpf" ? soDigitos(valor) : chaveCnpj(valor);
  const sem = `upper(replace(replace(replace(replace(${campo}, '.', ''), '-', ''), '/', ''), ' ', ''))`;
  const outro = await queryOne<{ nome: string }>(
    `select top 1 nome from pessoas
      where id <> @p0 and ${campo} is not null and ${sem} = @p1
      order by nome`,
    [pessoaId, chave],
  );
  if (outro) {
    const rotulo = campo === "cpf" ? "CPF" : "CNPJ";
    conflito(
      `O ${rotulo} ${valor} já pertence a ${outro.nome}. ` +
        `Para usar essa pessoa neste conexo, troque o participante/contratada.`,
    );
  }
}

export type EditarCampoPessoaEntrada = z.infer<typeof editarCampoPessoaSchema>;

/** Lógica de `editarCampoPessoaDoConexo`, sem a guarda de permissão. */
export async function editarCampoPessoa(
  data: EditarCampoPessoaEntrada,
): Promise<{ pessoaNome: string; conexosAfetados: number }> {
  const pessoaId = await pessoaDoConexo(data.conexoId, data.alvo);
  const valor = converterCampo(data.campo, data.valor);
  if ((data.campo === "cpf" || data.campo === "cnpj") && valor) {
    await recusarDocumentoDuplicado(data.campo, valor, pessoaId);
  }

  // A coluna sai da whitelist `COLUNA`, nunca do texto do pedido.
  await execute(
    `update pessoas set ${COLUNA[data.campo]} = @p1, atualizado_em = @p2 where id = @p0`,
    [pessoaId, valor, new Date()],
  );

  // Sem recálculo, de propósito. Os campos editáveis aqui não são insumo de
  // nenhuma `calc_*` (o RF007 não lê o cadastro da pessoa) nem de `calc_busca`
  // (`COLUNAS_DE_BUSCA` só tem o NOME do participante, que não está nesta
  // lista). A grade lê esses campos ao vivo, pelos JOINs/APPLYs.

  const pessoa = await queryOne<{ nome: string }>(`select nome from pessoas where id = @p0`, [
    pessoaId,
  ]);
  return {
    pessoaNome: pessoa?.nome ?? "",
    conexosAfetados: await conexosDaPessoa(pessoaId, data.alvo),
  };
}

// ─── 2. Parte do contrato ─────────────────────────────────────────────────────

export type TrocarParteEntrada = z.infer<typeof trocarParteSchema>;

/**
 * Id novo de `contrato_partes`. O padrão da casa é `cp-<contrato>-<índice>`
 * (ver `upsertContrato`), mas o índice só é único porque lá as partes são
 * apagadas e regravadas juntas; aqui a linha entra sozinha ao lado das que já
 * existem, então o sufixo é tempo + acaso.
 */
function novoIdParte(contratoId: string): string {
  const sufixo = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `cp-${contratoId}-${sufixo}`.slice(0, 150);
}

/** Lógica de `trocarParteDoConexo`, sem a guarda de permissão. */
export async function trocarParte(
  data: TrocarParteEntrada,
): Promise<{ contratoId: string; conexosAfetados: number }> {
  const p = await parteExibida(data.conexoId, data.papel);

  // O contrato alvo é o que a grade está MOSTRANDO para o papel: venda se ele
  // tem parte com o papel, senão serviços artísticos. Se nenhum tem, a parte
  // entra no de venda quando existe — é o lado que tem precedência, então é lá
  // que a célula passará a ler.
  let contratoId: string | null;
  let parteId: string | null;
  if (p.vendaParteId) [contratoId, parteId] = [p.vendaId, p.vendaParteId];
  else if (p.saParteId) [contratoId, parteId] = [p.saId, p.saParteId];
  else [contratoId, parteId] = [p.vendaId ?? p.saId, null];
  if (!contratoId) {
    conflito("Este conexo não tem contrato. Vincule um contrato antes de escolher as partes.");
  }

  if (data.pessoaId) {
    const pessoa = await queryOne(`select 1 as x from pessoas where id = @p0`, [data.pessoaId]);
    if (!pessoa)
      conflito("A pessoa escolhida não existe mais. Recarregue a lista e tente de novo.");
  }

  // Substitui a LINHA que a grade lê (top 1 por id), não todas as do papel: o
  // contrato pode ter mais de uma parte com o mesmo papel (na base de hoje
  // nenhum tem), e as outras não estavam na tela.
  if (data.pessoaId === null) {
    // ⚠️ Remover a parte de venda faz a célula cair para a do contrato de
    // serviços artísticos, se houver — é a regra da coluna unificada.
    if (parteId) await execute(`delete from contrato_partes where id = @p0`, [parteId]);
  } else if (parteId) {
    await execute(`update contrato_partes set pessoa_id = @p1 where id = @p0`, [
      parteId,
      data.pessoaId,
    ]);
  } else {
    await execute(
      `insert into contrato_partes (id, contrato_id, pessoa_id, papel) values (@p0, @p1, @p2, @p3)`,
      [novoIdParte(contratoId), contratoId, data.pessoaId, data.papel],
    );
  }
  // A versão do contrato acompanha a mudança das partes, como no `upsertContrato`.
  await execute(`update contratos set atualizado_em = @p1 where id = @p0`, [
    contratoId,
    new Date(),
  ]);

  // As partes não entram em nenhuma fórmula hoje; o recálculo é a regra da
  // casa para "mexeu no contrato" (o mesmo escopo de `upsertContrato`) e
  // custa só os conexos deste contrato.
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "contrato", contratoId });
  return { contratoId, conexosAfetados: await conexosDoContrato(contratoId) };
}

// ─── 3. Lista para o seletor de pessoa ───────────────────────────────────────

export type PessoaParaEscolha = { id: string; nome: string; documento: string };

/** Lógica de `listarPessoasParaEscolha`, sem a guarda. */
export async function listarPessoas(): Promise<PessoaParaEscolha[]> {
  // Só ativas: uma pessoa inativada não deve ser escolhida para um contrato
  // novo. As que já estão em contratos continuam lá — isto é só a lista.
  // O documento ajuda a distinguir homônimos, que a base tem.
  return query<PessoaParaEscolha>(
    `select id, nome,
            coalesce(nullif(cpf, ''), nullif(cnpj, ''), nullif(numero_identificacao, ''), '')
              as documento
       from pessoas
      where status = 'ATIVO'
      order by nome`,
  );
}

// ─── 4. Tipo do contrato ──────────────────────────────────────────────────────

export type AlterarTipoContratoEntrada = z.infer<typeof alterarTipoSchema>;

/** Lógica de `alterarTipoContratoDoConexo`, sem a guarda de permissão. */
export async function alterarTipoContrato(
  data: AlterarTipoContratoEntrada,
): Promise<{ contratoId: string; conexosAfetados: number }> {
  // Os contratos de cada lado, como no `CONEXO_FROM`: SA direto, venda pelo
  // licenciamento; `left join contratos` para que um id órfão não conte.
  const c = await queryOne<{ saId: string | null; vendaId: string | null }>(
    `select csa.id as saId, cv.id as vendaId
       from conexos c
       left join contratos csa on csa.id = c.contrato_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
      where c.id = @p0`,
    [data.conexoId],
  );
  if (!c) conflito("Este conexo não existe mais.");
  const contratoId = data.lado === "sa" ? c.saId : c.vendaId;
  if (!contratoId) {
    conflito(
      data.lado === "sa"
        ? "Este conexo não tem contrato de serviços artísticos."
        : "Este conexo não tem contrato de venda (nenhum licenciamento com contrato).",
    );
  }

  await execute(`update contratos set tipo_contrato = @p1, atualizado_em = @p2 where id = @p0`, [
    contratoId,
    data.tipo,
    new Date(),
  ]);

  // Mesma regra de `upsertContrato`: mexeu no contrato, recalcula os conexos
  // dele pelos dois caminhos.
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "contrato", contratoId });
  return { contratoId, conexosAfetados: await conexosDoContrato(contratoId) };
}
