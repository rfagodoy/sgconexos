/**
 * Quem está com a grade de Conexos aberta, e em qual célula cada um está.
 *
 * ── O que isto é, e o que NÃO é ──
 *
 * É conforto: faz a tela mostrar a borda colorida com o nome de quem está na
 * célula, e faz o `updateConexoFields` recusar a gravação de quem tentar
 * escrever numa célula ocupada por outro. Evita o encontrão.
 *
 * NÃO é a garantia de que ninguém perde trabalho. Essa é a gravação
 * condicional da migração 014: a versão da linha volta ao servidor e o UPDATE
 * só acontece se a linha ainda estiver nela. A trava daqui pode cair, expirar
 * ou sumir num restart; a versão continua correta em qualquer um desses casos.
 * Se um dia for preciso escolher entre as duas, é esta que se descarta.
 *
 * ── Por que no banco (1.4.36) ──
 *
 * Até a 1.4.35 isto era memória de processo, como as conexões do
 * `eventos/hub.ts`: o sistema rodava como UM processo atrás do nginx. O PRD
 * passou a rodar em duas máquinas no mesmo banco, e cada uma veria metade das
 * travas — a tela diria "livre" sobre célula ocupada na outra, o que é pior
 * que não ter trava, porque a pessoa confia nela. Agora o registro é a tabela
 * `presenca` (migração 058), e o `updateConexoFields` a consulta. A gravação
 * condicional continua valendo sem mudar nada.
 *
 * O custo é o que se queria evitar antes, e ficou pequeno: UMA gravação
 * (`merge`) por sinal de vida de cada tela — com ~10 pessoas na grade, ~1 por
 * segundo — e uma leitura do estado na mesma ida ao banco. A trava continua
 * sem sobreviver ao tempo: quem não dá sinal há 30 s deixa de existir para
 * todas as leituras, e a faxina (`ponte-banco.ts`) apaga a linha depois.
 *
 * O aviso às telas segue pelo `publicarParaUsuarios`, que agora também chega
 * a quem está conectado na outra máquina (pela tabela `eventos`).
 *
 * ── Prazo, e por que ele é obrigatório ──
 *
 * Toda entrada morre sozinha. Sem isso, o notebook que fechou a tampa deixaria
 * a célula travada para sempre, sem ninguém no sistema capaz de destravá-la —
 * o modo clássico de uma trava colaborativa virar suporte por telefone.
 */
import { publicarParaUsuarios, EVENTO_PRESENCA } from "@/lib/eventos/hub";
import { TOTAL_CORES_PRESENCA, type CelulaOcupada, type EstadoPresenca } from "./presenca-tipos";

/**
 * Quanto tempo uma entrada vale sem notícias. O cliente renova a cada
 * `INTERVALO_SINAL_MS`; três sinais perdidos derrubam a trava.
 *
 * Folgado de propósito: a aba em segundo plano tem os temporizadores
 * estrangulados pelo navegador, e um prazo curto derrubaria a trava de quem só
 * olhou outra janela por um instante. Contado no relógio do BANCO (1.4.36):
 * as duas máquinas precisam concordar sobre quem está vivo.
 */
const VALIDADE_MS = 30_000;
const VALIDADE_SEG = VALIDADE_MS / 1000;

/** De quanto em quanto tempo o cliente deve dar sinal de vida. */
export const INTERVALO_SINAL_MS = 10_000;

/** A tela da presença, na coluna `onde`. Hoje só a grade de Conexos tem. */
const ONDE = "conexos";

/** Cabe em `presenca.celula NVARCHAR(400)`. */
const MAXIMO_DA_CELULA = 400;

/**
 * A célula como fica gravada em `presenca.celula` (1.4.36): `["conexoId","colId"]`.
 *
 * JSON e não `chaveDaCelula`: aquela separa com o caractere nulo, que o SQL
 * Server guarda mas algumas ordenações ignoram na comparação. O JSON não tem
 * separador que um id possa conter, e a coluna compara byte a byte
 * (`Latin1_General_BIN2`), como o `Map` de antes.
 */
function chaveGravada(celula: { conexoId: string; colId: string }): string {
  return JSON.stringify([celula.conexoId, celula.colId]);
}

function lerChave(chave: string): { conexoId: string; colId: string } | null {
  try {
    const [conexoId, colId] = JSON.parse(chave) as [unknown, unknown];
    return typeof conexoId === "string" && typeof colId === "string" ? { conexoId, colId } : null;
  } catch {
    return null;
  }
}

/** Uma linha viva de `presenca`, como o estado a lê. */
interface LinhaPresenca {
  userId: string;
  nome: string;
  cor: number;
  celula: string | null;
  desde: Date | null;
}

/** "Visto há menos de 30 s", no relógio do banco. */
const VIVO = `visto_em > dateadd(second, -${VALIDADE_SEG}, sysdatetimeoffset())`;

/**
 * O estado como ele viaja para as telas: as linhas vivas, na ordem de chegada
 * (é nessa ordem que os avatares aparecem).
 */
function lerEstado(parametroOnde: string): string {
  return `
  select sessao_id as userId, nome, cor, celula, celula_desde as desde
    from presenca
   where onde = ${parametroOnde} and ${VIVO}
   order by chegou_em, sessao_id`;
}

function montarEstado(linhas: LinhaPresenca[]): EstadoPresenca {
  const celulas: CelulaOcupada[] = [];
  for (const linha of linhas) {
    const celula = linha.celula ? lerChave(linha.celula) : null;
    if (!celula) continue;
    celulas.push({
      ...celula,
      userId: linha.userId,
      nome: linha.nome,
      desde: linha.desde ? new Date(linha.desde).getTime() : Date.now(),
    });
  }
  return {
    celulas,
    pessoas: linhas.map((linha) => ({ userId: linha.userId, nome: linha.nome, cor: linha.cor })),
  };
}

/**
 * Manda o estado para quem está com a grade aberta — e só para eles, nas duas
 * máquinas.
 *
 * Não é `publicarParaTodos` de propósito: quem está em Contratos não tem o que
 * fazer com isso, e a carga traz nome de pessoa e o que ela está editando.
 * Mandar só a quem a tela interessa é ao mesmo tempo menos tráfego e menos
 * exposição.
 */
function anunciar(estado: EstadoPresenca) {
  publicarParaUsuarios(
    estado.pessoas.map((pessoa) => pessoa.userId),
    EVENTO_PRESENCA,
    JSON.stringify(estado),
  );
}

/**
 * Um sinal: grava a linha da pessoa e devolve o estado, numa ida só ao banco.
 * Parâmetros: @p0 = usuário, @p1 = nome, @p2 = tela (`onde`), @p3 = célula.
 *
 * A chave da linha (`sessao_id`) é o id do usuário: a presença é POR PESSOA,
 * como sempre foi — duas abas da mesma pessoa são uma presença só.
 *
 * Quem chega (sem linha viva) recebe cor e ordem de chegada novas; quem renova
 * as mantém. A cor é a primeira da paleta que nenhum vivo usa — decidida aqui,
 * e não no navegador, porque todas as telas precisam concordar. Com mais gente
 * do que cores, repete a partir da primeira.
 *
 * A célula pedida:
 *   • de outro vivo → recusada; a pessoa fica sem célula;
 *   • de alguém morto (sem sinal há 30 s) → tomada (a linha morta a perde);
 *   • a mesma que já era minha → renova e preserva `celula_desde`, que é o
 *     "há 14 segundos" da tela (reiniciá-lo a cada sinal nunca passaria de 10 s).
 * Uma célula por pessoa: a linha guarda uma só, então entrar numa nova solta a
 * anterior, e sair (`celula` nula) também.
 *
 * Duas máquinas entregando a mesma célula ao mesmo tempo: o índice único
 * `ux_presenca_celula` recusa a segunda gravação, e o `catch` a refaz sem
 * célula, como recusada.
 */
const SINAL = `
  set nocount on;
  declare @agora datetimeoffset = sysdatetimeoffset();
  declare @limite datetimeoffset = dateadd(second, -${VALIDADE_SEG}, @agora);
  declare @cor int, @chegou datetimeoffset, @anterior nvarchar(400), @desdeAnterior datetimeoffset;
  select @cor = cor, @chegou = chegou_em, @anterior = celula, @desdeAnterior = celula_desde
    from presenca where sessao_id = @p0 and visto_em > @limite;

  if @cor is null
    select @cor = coalesce(
      (select min(c.n) from (values ${Array.from({ length: TOTAL_CORES_PRESENCA }, (_, i) => `(${i})`).join(", ")}) c(n)
        where c.n not in (select cor from presenca
                           where sessao_id <> @p0 and onde = @p2 and visto_em > @limite)),
      (select count(*) from presenca
        where sessao_id <> @p0 and onde = @p2 and visto_em > @limite) % ${TOTAL_CORES_PRESENCA});

  declare @recusada bit = 0;
  declare @nova nvarchar(400) = @p3;
  if @nova is not null and exists (select 1 from presenca
       where celula = @nova and sessao_id <> @p0 and visto_em > @limite)
  begin
    set @recusada = 1;
    set @nova = null;
  end
  -- A célula pode estar presa na linha de quem parou de dar sinal: solta.
  if @nova is not null
    update presenca set celula = null, celula_desde = null
     where celula = @nova and sessao_id <> @p0 and visto_em <= @limite;
  declare @desde datetimeoffset =
    case when @nova is null then null
         when @nova = @anterior collate Latin1_General_BIN2 then @desdeAnterior
         else @agora end;

  declare @tentou bit = 0;
  while 1 = 1
  begin
    begin try
      merge presenca with (holdlock) as alvo
      using (select @p0 as sessao_id) as fonte on alvo.sessao_id = fonte.sessao_id
      when matched then update set
        user_id = @p0, nome = @p1, onde = @p2, celula = @nova, celula_desde = @desde,
        cor = @cor, chegou_em = coalesce(@chegou, @agora), visto_em = @agora
      when not matched then insert
        (sessao_id, user_id, nome, onde, celula, celula_desde, cor, chegou_em, visto_em)
        values (@p0, @p0, @p1, @p2, @nova, @desde, @cor, @agora, @agora);
      break;
    end try
    begin catch
      -- Outra máquina entregou a mesma célula agora há pouco: recusada.
      if error_number() not in (2601, 2627) or @tentou = 1 throw;
      set @tentou = 1;
      set @recusada = 1;
      set @nova = null;
      set @desde = null;
    end catch
  end

  select @recusada as recusada;
  ${lerEstado("@p2")};`;

/**
 * "Estou na grade, e (talvez) nesta célula." Renova o prazo e devolve o estado.
 *
 * É a ÚNICA porta de entrada: serve de chegada, de saída de célula (`celula`
 * nula), e de sinal de vida. Uma função só evita o descompasso entre três
 * caminhos que precisariam concordar sobre o mesmo prazo.
 *
 * Devolve `{ estado, recusada }` — `recusada` quando a célula pedida já é de
 * outra pessoa. Nesse caso a pessoa continua assistindo, mas sem célula: é o
 * que faz a tela não abrir o editor.
 */
export async function sincronizar(
  userId: string,
  nome: string,
  celula: { conexoId: string; colId: string } | null,
): Promise<{ estado: EstadoPresenca; recusada: boolean }> {
  const chave = celula ? chaveGravada(celula) : null;
  // Id absurdo (não cabe na coluna): recusada, como célula de outro.
  const grande = chave !== null && chave.length > MAXIMO_DA_CELULA;
  const { queryConjuntos } = await import("@/db/client");
  const [[resposta], linhas] = await queryConjuntos<{ recusada: boolean } & LinhaPresenca>(SINAL, [
    userId,
    nome,
    ONDE,
    grande ? null : chave,
  ]);
  const estado = montarEstado(linhas as LinhaPresenca[]);
  anunciar(estado);
  return { estado, recusada: grande || !!resposta?.recusada };
}

/** "Fechei a grade." Tira a pessoa e a célula dela. */
export async function sair(userId: string): Promise<void> {
  const { query } = await import("@/db/client");
  const linhas = await query<LinhaPresenca>(
    `set nocount on;
     delete from presenca where sessao_id = @p0;
     ${lerEstado("@p1")}`,
    [userId, ONDE],
  );
  anunciar(montarEstado(linhas));
}

/**
 * Quem está nesta célula, se houver alguém vivo e não for `exceto`.
 *
 * É o que o `updateConexoFields` consulta para recusar a gravação. Uma trava
 * vencida (sem sinal há 30 s) não barra ninguém.
 */
export async function donoDaCelula(
  conexoId: string,
  colId: string,
  exceto?: string,
): Promise<{ userId: string; nome: string } | null> {
  const { queryOne } = await import("@/db/client");
  const dono = await queryOne<{ userId: string; nome: string }>(
    `select top (1) user_id as userId, nome from presenca where celula = @p0 and ${VIVO}`,
    [chaveGravada({ conexoId, colId })],
  );
  if (!dono || dono.userId === exceto) return null;
  return dono;
}
