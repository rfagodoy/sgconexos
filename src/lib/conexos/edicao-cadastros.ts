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
import { query, queryOne } from "@/db/client";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { historicoDoContrato } from "@/lib/contratos/historico";
import { comHistorico, type OpcoesHistorico } from "@/lib/historico/registrar";
import { chaveCnpj, soDigitos } from "@/lib/documentos";
import type { TipoCadastro } from "@/lib/pessoas/types";
import { converterCampoPessoa } from "./campo-pessoa-valor";
import { mensagemDeConflito } from "./conflito";
import {
  CAMPOS_PESSOA_EDITAVEIS,
  alterarTipoSchema,
  corrigirNomeParticipanteSchema,
  editarCampoPessoaSchema,
  trocarParteSchema,
  type CampoPessoaEditavel,
} from "./edicao-cadastros-entradas";

// ─── Histórico (1.4.30) ──────────────────────────────────────────────────────
//
// Tudo aqui é alteração de CADASTRO feita pela grade: entra no histórico da
// pessoa ou do contrato, com origem "grade", na mesma transação da gravação.
// `autor` é opcional só para os scripts de verificação, que rodam sem sessão;
// os server functions sempre passam a sessão da guarda.

function historicoDaPessoa(autor: Sessao | null, pessoaId: string): OpcoesHistorico {
  return { autor, cadastro: "pessoas", registroId: pessoaId, tabela: "pessoas", origem: "grade" };
}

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

/** Favorecido da linha (rateio entre herdeiros, 1.4.13), se ela tiver. */
async function favorecidoDoConexo(conexoId: string): Promise<string | null> {
  const conexo = await queryOne<{ pessoaId: string | null }>(
    `select favorecido_pessoa_id as pessoaId from conexos where id = @p0`,
    [conexoId],
  );
  return conexo?.pessoaId ?? null;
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
    const conexo = await queryOne<{ pessoaId: string | null }>(
      `select c.pessoa_id as pessoaId from conexos c
         join pessoas pe on pe.id = c.pessoa_id
        where c.id = @p0`,
      [conexoId],
    );
    if (!conexo?.pessoaId) {
      const existe = await queryOne(`select 1 as x from conexos where id = @p0`, [conexoId]);
      if (!existe) conflito("Este conexo não existe mais.");
      conflito("Este conexo não tem participante. Escolha um na coluna Participante.");
    }
    return conexo.pessoaId;
  }
  const favorecido = await favorecidoDoConexo(conexoId);
  if (favorecido) return favorecido;
  const parte = await parteExibida(conexoId, "CONTRATADA");
  const pessoaId = parte.vendaPessoaId ?? parte.saPessoaId;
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
  const contagem = await queryOne<{ n: number }>(
    `select count(*) as n from conexos
      where contrato_id = @p0
         or licenciamento_id in (select id from licenciamentos where contrato_id = @p0)`,
    [contratoId],
  );
  return contagem?.n ?? 0;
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
    const comoParticipante = await queryOne<{ n: number }>(
      `select count(*) as n from conexos where pessoa_id = @p0`,
      [pessoaId],
    );
    return comoParticipante?.n ?? 0;
  }
  const comoContratada = await queryOne<{ n: number }>(
    `select count(*) as n from conexos c
      where c.favorecido_pessoa_id = @p0
         or c.contrato_id in (select contrato_id from contrato_partes
                               where pessoa_id = @p0 and papel = 'CONTRATADA')
         or c.licenciamento_id in (
              select l.id from licenciamentos l
               where l.contrato_id in (select contrato_id from contrato_partes
                                        where pessoa_id = @p0 and papel = 'CONTRATADA'))`,
    [pessoaId],
  );
  return comoContratada?.n ?? 0;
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

/**
 * Converte o texto da célula no valor da coluna. `null` = gravar NULL. A regra
 * mora em `campo-pessoa-valor.ts`, PURA, porque a grade precisa da mesma para
 * saber o que a célula vai mostrar depois de gravar (o Ctrl+Z confere contra
 * isso — 1.1.11).
 */
function converterCampo(campo: CampoPessoaEditavel, bruto: string): string | null {
  const convertido = converterCampoPessoa(campo, bruto);
  if (!convertido.ok) return invalido(convertido.motivo);
  return convertido.valor;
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
  autor: Sessao | null = null,
): Promise<{ pessoaNome: string; conexosAfetados: number }> {
  const pessoaId = await pessoaDoConexo(data.conexoId, data.alvo);
  const valor = converterCampo(data.campo, data.valor);
  if ((data.campo === "cpf" || data.campo === "cnpj") && valor) {
    await recusarDocumentoDuplicado(data.campo, valor, pessoaId);
  }

  // A coluna sai da whitelist `COLUNA`, nunca do texto do pedido.
  await comHistorico(historicoDaPessoa(autor, pessoaId), (executor) =>
    executor.execute(
      `update pessoas set ${COLUNA[data.campo]} = @p1, atualizado_em = @p2 where id = @p0`,
      [pessoaId, valor, new Date()],
    ),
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

// ─── 1b. Nome do participante (1.4.1) ────────────────────────────────────────
//
// A célula "Participante" troca a pessoa SÓ do conexo (1.3.0). Corrigir a
// grafia do nome é outra coisa: muda o cadastro, e com ele o nome em todos os
// conexos e contratos da pessoa. Por isso é uma ação separada, com o impacto
// mostrado antes (`impactoDoNomeDoParticipante`).

export interface ImpactoNome {
  pessoaId: string;
  nome: string;
  /** Conexos em que a pessoa é o participante. */
  conexos: number;
  /** Obras desses conexos. */
  obras: number;
  /** Contratos em que a pessoa é parte (contratante, contratada, interveniente). */
  contratos: number;
}

/**
 * Os conexos em que o nome da pessoa aparece como contratado. A pessoa corrigida
 * pela coluna do Contratado costuma ser empresa e quase nunca é participante: a
 * conta do Participante daria zero. Inclui o participante para não dizer menos do
 * que a correção alcança: o cadastro é um só.
 */
const CONEXOS_COM_O_NOME = `(
  select c.id, c.produto_id from conexos c
   where c.pessoa_id = pe.id
      or c.favorecido_pessoa_id = pe.id
      or c.contrato_id in (select contrato_id from contrato_partes
                            where pessoa_id = pe.id and papel = 'CONTRATADA')
      or c.licenciamento_id in (
           select l.id from licenciamentos l
            where l.contrato_id in (select contrato_id from contrato_partes
                                     where pessoa_id = pe.id and papel = 'CONTRATADA')))`;

/** Quem é o participante ou o contratado do conexo e onde o nome aparece. */
export async function impactoDoNomeDoParticipante(
  conexoId: string,
  alvo: "participante" | "contratada" = "participante",
): Promise<ImpactoNome> {
  const pessoaId = await pessoaDoConexo(conexoId, alvo);
  const resumo = await queryOne<{
    nome: string;
    conexos: number;
    obras: number;
    contratos: number;
  }>(
    alvo === "participante"
      ? `select pe.nome,
            (select count(*) from conexos where pessoa_id = pe.id) as conexos,
            (select count(distinct produto_id) from conexos where pessoa_id = pe.id) as obras,
            (select count(distinct contrato_id) from contrato_partes where pessoa_id = pe.id) as contratos
       from pessoas pe where pe.id = @p0`
      : `select pe.nome,
            (select count(*) from ${CONEXOS_COM_O_NOME} x) as conexos,
            (select count(distinct x.produto_id) from ${CONEXOS_COM_O_NOME} x) as obras,
            (select count(distinct contrato_id) from contrato_partes where pessoa_id = pe.id) as contratos
       from pessoas pe where pe.id = @p0`,
    [pessoaId],
  );
  return {
    pessoaId,
    nome: resumo?.nome ?? "",
    conexos: Number(resumo?.conexos ?? 0),
    obras: Number(resumo?.obras ?? 0),
    contratos: Number(resumo?.contratos ?? 0),
  };
}

export type CorrigirNomeEntrada = z.infer<typeof corrigirNomeParticipanteSchema>;

/**
 * Grava o nome novo no cadastro do participante ou do contratado do conexo.
 *
 * Recusa o nome que já é de OUTRO cadastro: quase sempre quer dizer que o
 * conexo é dessa outra pessoa, e o caminho é trocar o participante, não deixar
 * dois cadastros com o mesmo nome (o mesmo raciocínio do CPF duplicado).
 */
export async function corrigirNomeDoParticipante(
  data: CorrigirNomeEntrada,
  autor: Sessao | null = null,
): Promise<{ pessoaNome: string; conexosAfetados: number }> {
  const pessoaId = await pessoaDoConexo(data.conexoId, data.alvo);
  const nome = data.nome.trim().replace(/\s+/g, " ");
  const atual = await queryOne<{ nome: string }>(`select nome from pessoas where id = @p0`, [
    pessoaId,
  ]);
  if (atual?.nome === nome)
    return {
      pessoaNome: nome,
      conexosAfetados: (await impactoDoNomeDoParticipante(data.conexoId, data.alvo)).conexos,
    };
  const outro = await queryOne<{ nome: string }>(
    `select top 1 nome from pessoas
      where id <> @p0 and upper(ltrim(rtrim(nome))) = upper(@p1)`,
    [pessoaId, nome],
  );
  if (outro)
    conflito(
      `Já existe outro cadastro chamado "${outro.nome}". Se este conexo é dessa pessoa, ` +
        `use "Trocar ${data.alvo === "participante" ? "participante" : "contratado"}" em vez de corrigir o nome.`,
    );

  await comHistorico(historicoDaPessoa(autor, pessoaId), (executor) =>
    executor.execute(`update pessoas set nome = @p1, atualizado_em = @p2 where id = @p0`, [
      pessoaId,
      nome,
      new Date(),
    ]),
  );
  // O nome do participante é materializado em `calc_busca` dos conexos dele
  // (o mesmo cuidado de `updatePessoaFields`); nenhuma fórmula do RF007 lê o
  // nome, então o escopo "pessoa" basta.
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "pessoa", pessoaId });
  return {
    pessoaNome: nome,
    conexosAfetados: (await impactoDoNomeDoParticipante(data.conexoId, data.alvo)).conexos,
  };
}

// ─── 2. Parte do contrato ─────────────────────────────────────────────────────

/**
 * O papel aqui é qualquer um: `verificar-edicao-cadastros.ts` exercita a regra
 * da contratada direto nesta função. Quem RECUSA a contratada é a porta
 * (`trocarParteSchema`, 1.4.31) — pela tela ela só muda pela troca no conexo.
 */
export type TrocarParteEntrada = Omit<z.infer<typeof trocarParteSchema>, "papel"> & {
  papel: Papel;
};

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
  autor: Sessao | null = null,
): Promise<{ contratoId: string; conexosAfetados: number }> {
  const parte = await parteExibida(data.conexoId, data.papel);

  // O contrato alvo é o que a grade está MOSTRANDO para o papel: venda se ele
  // tem parte com o papel, senão serviços artísticos. Se nenhum tem, a parte
  // entra no de venda quando existe — é o lado que tem precedência, então é lá
  // que a célula passará a ler.
  let contratoId: string | null;
  let parteId: string | null;
  if (parte.vendaParteId) [contratoId, parteId] = [parte.vendaId, parte.vendaParteId];
  else if (parte.saParteId) [contratoId, parteId] = [parte.saId, parte.saParteId];
  else [contratoId, parteId] = [parte.vendaId ?? parte.saId, null];
  if (!contratoId) {
    conflito("Este conexo não tem contrato. Vincule um contrato antes de escolher as partes.");
  }

  if (data.pessoaId) {
    const pessoa = await queryOne<{ status: string }>(`select status from pessoas where id = @p0`, [
      data.pessoaId,
    ]);
    if (!pessoa)
      conflito("A pessoa escolhida não existe mais. Recarregue a lista e tente de novo.");
    // Vínculo NOVO só com pessoa ativa (1.4.31) — a lista da tela já só traz
    // as ativas (`listarPessoas`). A parte que já era de uma pessoa inativada
    // continua podendo ser regravada com ela.
    const atual = parteId === parte.vendaParteId ? parte.vendaPessoaId : parte.saPessoaId;
    if (pessoa.status !== "ATIVO" && data.pessoaId !== atual) {
      invalido("Pessoa inativa não pode ser escolhida como parte do contrato.");
    }
  }

  // Substitui a LINHA que a grade lê (top 1 por id), não todas as do papel: o
  // contrato pode ter mais de uma parte com o mesmo papel (na base de hoje
  // nenhum tem), e as outras não estavam na tela.
  // Partes e versão do contrato numa transação só, com o histórico do
  // contrato (1.4.30): a fotografia dele traz as partes, então a troca aparece
  // como "quem saiu, quem entrou". Antes eram comandos soltos.
  const alvoContrato = contratoId;
  await comHistorico(historicoDoContrato(autor, alvoContrato, "grade"), async (executor) => {
    if (data.pessoaId === null) {
      // ⚠️ Remover a parte de venda faz a célula cair para a do contrato de
      // serviços artísticos, se houver — é a regra da coluna unificada.
      if (parteId) await executor.execute(`delete from contrato_partes where id = @p0`, [parteId]);
    } else if (parteId) {
      await executor.execute(`update contrato_partes set pessoa_id = @p1 where id = @p0`, [
        parteId,
        data.pessoaId,
      ]);
    } else {
      await executor.execute(
        `insert into contrato_partes (id, contrato_id, pessoa_id, papel) values (@p0, @p1, @p2, @p3)`,
        [novoIdParte(alvoContrato), alvoContrato, data.pessoaId, data.papel],
      );
    }
    // A versão do contrato acompanha a mudança das partes, como no `upsertContrato`.
    await executor.execute(`update contratos set atualizado_em = @p1 where id = @p0`, [
      alvoContrato,
      new Date(),
    ]);
  });

  // As partes não entram em nenhuma fórmula hoje; o recálculo é a regra da
  // casa para "mexeu no contrato" (o mesmo escopo de `upsertContrato`) e
  // custa só os conexos deste contrato.
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "contrato", contratoId });
  return { contratoId, conexosAfetados: await conexosDoContrato(contratoId) };
}

// ─── 3. Lista para o seletor de pessoa ───────────────────────────────────────

export type PessoaParaEscolha = {
  id: string;
  nome: string;
  documento: string;
  tipoCadastro: TipoCadastro;
};

/** Lógica de `listarPessoasParaEscolha`, sem a guarda. */
export async function listarPessoas(): Promise<PessoaParaEscolha[]> {
  // Só ativas: uma pessoa inativada não deve ser escolhida para um contrato
  // novo. As que já estão em contratos continuam lá — isto é só a lista.
  // O documento ajuda a distinguir homônimos, que a base tem.
  return query<PessoaParaEscolha>(
    `select id, nome,
            coalesce(nullif(cpf, ''), nullif(cnpj, ''), nullif(numero_identificacao, ''), '')
              as documento,
            tipo_cadastro as tipoCadastro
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
  autor: Sessao | null = null,
): Promise<{ contratoId: string; conexosAfetados: number }> {
  // Os contratos de cada lado, como no `CONEXO_FROM`: SA direto, venda pelo
  // licenciamento; `left join contratos` para que um id órfão não conte.
  const conexo = await queryOne<{ saId: string | null; vendaId: string | null }>(
    `select csa.id as saId, cv.id as vendaId
       from conexos c
       left join contratos csa on csa.id = c.contrato_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
      where c.id = @p0`,
    [data.conexoId],
  );
  if (!conexo) conflito("Este conexo não existe mais.");
  const contratoId = data.lado === "sa" ? conexo.saId : conexo.vendaId;
  if (!contratoId) {
    conflito(
      data.lado === "sa"
        ? "Este conexo não tem contrato de serviços artísticos."
        : "Este conexo não tem contrato de venda (nenhum licenciamento com contrato).",
    );
  }

  const alvoContrato = contratoId;
  await comHistorico(historicoDoContrato(autor, alvoContrato, "grade"), (executor) =>
    executor.execute(
      `update contratos set tipo_contrato = @p1, atualizado_em = @p2 where id = @p0`,
      [alvoContrato, data.tipo, new Date()],
    ),
  );

  // Mesma regra de `upsertContrato`: mexeu no contrato, recalcula os conexos
  // dele pelos dois caminhos.
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "contrato", contratoId });
  return { contratoId, conexosAfetados: await conexosDoContrato(contratoId) };
}
