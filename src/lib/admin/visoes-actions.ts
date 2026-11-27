/**
 * Visões da grade — TODAS valem para todos os usuários.
 *
 * Começou como "visões nativas do sistema", promovidas pela Administração a
 * partir das visões pessoais (`user_preferences`, `conexos:views:v1`). Desde
 * 21/09 não existe mais visão pessoal: toda visão criada na grade já nasce
 * aqui, compartilhada, com o autor em `criado_por`. As pessoais que existiam
 * são publicadas por `migrarVisoesDoUsuario`. Ver `migrations/013`.
 *
 * `config` = `{ filters, visibleCols, colOrder, colPinned, larguras, totalizadores }`.
 *
 * ⚠️ Leitura é para QUALQUER sessão — a grade precisa das visões para desenhar
 * o menu. Criar exige `conexos.salvar_visao`; alterar e apagar, ser o
 * autor ou ter `administracao.acessar`; marcar a inicial, `administracao.acessar`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute, withTransaction } from "@/db/client";
import type { JsonValue } from "@/db/schema";
import { exigirPermissao, exigirSessao, type Sessao } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";
import { recusar, validar } from "./entrada";
import { LIMITES_VISAO, bytesDoTexto } from "./regras-administracao";

/** Grade cujas visões nativas existem hoje. */
export const GRID_CONEXOS = "conexos";

/** Só a grade que tem visões hoje. */
const gridIdSchema = z.enum([GRID_CONEXOS]);
const nomeVisaoSchema = z
  .string()
  .trim()
  .min(1, "Informe o nome da visão.")
  .max(200, "No máximo 200 caracteres.");
const ROTULOS_VISAO = {
  gridId: "Grade",
  nome: "Nome",
  filters: "Filtros",
  visibleCols: "Colunas visíveis",
  colOrder: "Ordem das colunas",
  colPinned: "Colunas fixas",
  larguras: "Larguras",
  totalizadores: "Totalizadores",
  minhaVisao: "Minha visão",
};

export type VisaoSistema = {
  id: string;
  gridId: string;
  nome: string;
  /** Mesmo formato do filtro da grade, tipado como JSON: atravessa a
   *  fronteira do server function, onde `unknown` não passa. */
  filters: Record<string, JsonValue>;
  visibleCols: Record<string, boolean>;
  /**
   * Ordem das colunas (id → posição). A ORDEM É DA VISÃO: quem está numa visão
   * do sistema vê a ordem dela, e não pode mudá-la da grade — reordenar ali
   * pede uma visão nova. Vazio = a ordem de definição das colunas.
   */
  colOrder: Record<string, number>;
  /** Colunas fixadas à esquerda (id → fixa?). Também é da visão. */
  colPinned: Record<string, boolean>;
  /** Larguras ajustadas no cabeçalho (id → px). Também é da visão. */
  larguras: Record<string, number>;
  /**
   * Totalizadores do rodapé (id da coluna → agregado). Também é da visão:
   * quem monta "Conferência do mês" escolhe somar o valor porque ESSA é a
   * conferência, e quem aplica a visão tem de ver o mesmo rodapé.
   *
   * A DENSIDADE não veio junto, de propósito — é conforto de quem olha, e na
   * visão a escolha de um apertaria a tela dos outros. Continua por usuário.
   */
  totalizadores: Record<string, string>;
  /** Aplicada a quem ainda não configurou colunas. No máximo uma por grade. */
  padrao: boolean;
  ordem: number;
  /** Login de quem criou. É quem pode alterar e apagar (além dos administradores). */
  criadoPor: string | null;
  /** Nome de quem criou, para o menu dizer de quem é a visão. */
  criadoPorNome: string | null;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
};

type LinhaVisao = {
  id: string;
  gridId: string;
  nome: string;
  config: string;
  padrao: boolean;
  ordem: number;
  criadoPor: string | null;
  criadoPorNome: string | null;
  atualizadoEm: Date | null;
  atualizadoPor: string | null;
};

const COLUNAS = `id,
                 grid_id        AS gridId,
                 nome,
                 config,
                 padrao,
                 ordem,
                 criado_por     AS criadoPor,
                 (SELECT TOP (1) mu.name FROM managed_users mu
                   WHERE mu.login = visoes_sistema.criado_por) AS criadoPorNome,
                 atualizado_em  AS atualizadoEm,
                 atualizado_por AS atualizadoPor`;

function paraVisao(linha: LinhaVisao): VisaoSistema {
  // `config` é JSON gravado por nós, mas a linha pode ter sido editada à mão no
  // banco. Um JSON quebrado aqui derrubaria a grade INTEIRA na hora de montar o
  // menu — então a visão degrada para "vazia" em vez de estourar.
  let cfg: {
    filters?: Record<string, JsonValue>;
    visibleCols?: Record<string, boolean>;
    colOrder?: Record<string, number>;
    colPinned?: Record<string, boolean>;
    larguras?: Record<string, number>;
    totalizadores?: Record<string, string>;
  } = {};
  try {
    cfg = JSON.parse(linha.config) as typeof cfg;
  } catch {
    cfg = {};
  }
  return {
    id: linha.id,
    gridId: linha.gridId,
    nome: linha.nome,
    filters: cfg.filters ?? {},
    visibleCols: cfg.visibleCols ?? {},
    colOrder: cfg.colOrder ?? {},
    colPinned: cfg.colPinned ?? {},
    larguras: cfg.larguras ?? {},
    // Visão anterior à 1.1.1 não tem o campo: `{}` deixa a grade cair nos
    // totalizadores padrão das colunas, que é o que ela mostrava antes.
    totalizadores: cfg.totalizadores ?? {},
    padrao: linha.padrao,
    ordem: linha.ordem,
    criadoPor: linha.criadoPor,
    criadoPorNome: linha.criadoPorNome,
    atualizadoEm: linha.atualizadoEm ? new Date(linha.atualizadoEm).toISOString() : null,
    atualizadoPor: linha.atualizadoPor,
  };
}

/**
 * Visões nativas de uma grade, na ordem em que devem aparecer no menu.
 *
 * Basta estar logado: é dado de apresentação que toda tela de grade consome.
 */
export const listVisoesSistema = createServerFn({ method: "GET" })
  .validator(validar(z.object({ gridId: gridIdSchema }), ROTULOS_VISAO))
  .handler(async ({ data }): Promise<VisaoSistema[]> => {
    await exigirSessao();
    const rows = await query<LinhaVisao>(
      `SELECT ${COLUNAS}
         FROM visoes_sistema
        WHERE grid_id = @p0
        ORDER BY ordem, nome`,
      [data.gridId],
    );
    return rows.map(paraVisao);
  });

/**
 * Marca (ou desmarca) qual visão é aplicada a quem ainda não configurou colunas.
 *
 * As duas escritas vão na MESMA transação: zerar as demais e marcar esta são
 * metades da mesma troca, e uma falha entre elas deixaria a grade sem visão
 * padrão nenhuma — silenciosamente, porque ninguém consulta isso até alguém
 * novo entrar no sistema.
 */
export const definirVisaoPadrao = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), padrao: z.boolean() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    await withTransaction(async (tx) => {
      const alvo = await tx.query<{ gridId: string }>(
        `SELECT grid_id AS gridId FROM visoes_sistema WHERE id = @p0`,
        [data.id],
      );
      if (alvo.length === 0) recusar(404, "Visão não encontrada.");
      if (data.padrao) {
        await tx.execute(`UPDATE visoes_sistema SET padrao = 0 WHERE grid_id = @p0`, [
          alvo[0].gridId,
        ]);
      }
      await tx.execute(`UPDATE visoes_sistema SET padrao = @p1 WHERE id = @p0`, [
        data.id,
        data.padrao,
      ]);
    });
    return { ok: true };
  });

/**
 * Remove uma visão nativa.
 *
 * Não mexe em visão pessoal de ninguém: quem tinha promovido a sua continua com
 * a dela. Quem estava usando esta volta ao padrão de colunas do sistema.
 */
export const removerVisaoSistema = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    await execute(`DELETE FROM visoes_sistema WHERE id = @p0`, [data.id]);
    return { ok: true };
  });

// ─────────────────────────────────────────────────────────────────────────────
// Visões COMPARTILHADAS, criadas pela própria grade
// ─────────────────────────────────────────────────────────────────────────────
//
// Toda visão criada na grade vale para TODOS os usuários (pedido do Rafael,
// 21/09). Não existe mais visão pessoal: a tabela `visoes_sistema` guarda todas,
// com o autor em `criado_por`. As regras:
//
//   criar ........... quem tem `conexos.salvar_visao` (migração 017: saiu de
//                     dentro de `gerenciar_colunas`, que juntava riscos muito
//                     diferentes — guardar um arranjo x renomear para todos);
//   alterar/apagar .. quem criou, ou um administrador (`administracao.acessar`).
//                     Os demais usam a visão e, se mexerem nas colunas, a grade
//                     pede para salvar como visão nova — ninguém estraga a visão
//                     de outro sem querer.
//
// Cada escrita avisa os navegadores abertos (o mesmo aviso das colunas), para o
// menu de visões de todo mundo se atualizar sem F5.

/**
 * Limites da visão (1.4.31). Antes valia qualquer JSON: nome só de espaços,
 * `gridId` inventado (a visão ficava gravada para uma grade que não existe),
 * larguras negativas ou de milhões de pixels e `config` de qualquer tamanho —
 * e a config é lida por TODO usuário que abre a grade. Os tetos estão bem
 * acima do uso real (ver `LIMITES_VISAO`); a maior visão da base de
 * desenvolvimento tem 4,8 KB e ~110 colunas.
 *
 * O filtro em si segue o formato da grade (`filterValueSchema` de
 * `@/lib/conexos/actions`). Aquele schema não é exportado, então aqui se
 * confere só a casca (objeto com `kind`) e o tamanho total; quem aplica o
 * filtro (`listConexosPage`) valida o resto ao usar.
 */
const chaveDeColuna = z.string().min(1).max(LIMITES_VISAO.tamanhoChave);
const mapa = <V extends z.ZodType>(valor: V) =>
  z
    .record(chaveDeColuna, valor)
    .refine(
      (registro) => Object.keys(registro).length <= LIMITES_VISAO.chavesPorMapa,
      `No máximo ${LIMITES_VISAO.chavesPorMapa} colunas.`,
    );
/** Os agregados do rodapé — os mesmos de `Agregado` em `data-table-tipos.ts`. */
const agregadoSchema = z.enum(["soma", "media", "min", "max", "preenchidos", "vazios"]);
const filtroSchema = z.custom<JsonValue>(
  (valor) =>
    typeof valor === "object" &&
    valor !== null &&
    !Array.isArray(valor) &&
    typeof (valor as { kind?: unknown }).kind === "string",
  "Filtro em formato desconhecido.",
);

/**
 * Filtro tirado pelo × do chip fica na tela como `{coluna: undefined}` — e o
 * transporte dos server functions mantém o `undefined` (até a 1.4.30 o
 * `JSON.stringify` da gravação o descartava sem ninguém ver). Coluna sem
 * filtro não é filtro: sai antes da conferência, senão salvar a visão depois
 * de limpar um filtro era recusado com "Filtro em formato desconhecido".
 */
const semFiltrosVazios = (valor: unknown) =>
  valor && typeof valor === "object" && !Array.isArray(valor)
    ? Object.fromEntries(Object.entries(valor).filter(([, filtro]) => filtro != null))
    : valor;

const layoutSchema = {
  filters: z.preprocess(semFiltrosVazios, mapa(filtroSchema)),
  visibleCols: mapa(z.boolean()),
  colOrder: mapa(
    z.number().int().min(-LIMITES_VISAO.posicaoMax).max(LIMITES_VISAO.posicaoMax),
  ).optional(),
  colPinned: mapa(z.boolean()).optional(),
  larguras: mapa(
    z
      .number()
      .min(LIMITES_VISAO.larguraMin, `Largura mínima: ${LIMITES_VISAO.larguraMin} px.`)
      .max(LIMITES_VISAO.larguraMax, `Largura máxima: ${LIMITES_VISAO.larguraMax} px.`),
  ).optional(),
  totalizadores: mapa(agregadoSchema).optional(),
};

type LayoutEntrada = {
  filters: Record<string, JsonValue>;
  visibleCols: Record<string, boolean>;
  colOrder?: Record<string, number>;
  colPinned?: Record<string, boolean>;
  larguras?: Record<string, number>;
  totalizadores?: Record<string, string>;
};

function configDe(layout: LayoutEntrada): string {
  const config = JSON.stringify({
    filters: layout.filters,
    visibleCols: layout.visibleCols,
    colOrder: layout.colOrder ?? {},
    colPinned: layout.colPinned ?? {},
    larguras: layout.larguras ?? {},
    totalizadores: layout.totalizadores ?? {},
  });
  // Teto do todo (1.4.31): cada mapa tem limite, mas o filtro de lista de
  // valores pode carregar milhares de itens.
  if (bytesDoTexto(config) > LIMITES_VISAO.configBytes)
    recusar(
      400,
      `Dados inválidos. A visão passou de ${LIMITES_VISAO.configBytes / 1024} KB; ` +
        "reduza os filtros de lista de valores.",
    );
  return config;
}

/** Quem criou, ou um administrador. */
function podeMexer(sessao: Sessao, criadoPor: string | null): boolean {
  return criadoPor === sessao.login || sessao.permissoes.has("administracao.acessar");
}

async function avisarVisoesAlteradas() {
  try {
    const { publicarParaTodos, EVENTO_COLUNAS } = await import("@/lib/eventos/hub");
    publicarParaTodos(EVENTO_COLUNAS);
  } catch (erro) {
    avisar("eventos.aviso_nao_publicado", erro, { aviso: "visões" });
  }
}

async function proximaOrdem(gridId: string): Promise<number> {
  const [linha] = await query<{ proxima: number }>(
    `SELECT ISNULL(MAX(ordem), -1) + 1 AS proxima FROM visoes_sistema WHERE grid_id = @p0`,
    [gridId],
  );
  return linha.proxima;
}

async function buscarVisao(id: string): Promise<VisaoSistema | null> {
  const rows = await query<LinhaVisao>(`SELECT ${COLUNAS} FROM visoes_sistema WHERE id = @p0`, [
    id,
  ]);
  return rows[0] ? paraVisao(rows[0]) : null;
}

/** Cria uma visão — que já nasce valendo para todos. */
export const criarVisao = createServerFn({ method: "POST" })
  .validator(
    // `trim` antes do mínimo (1.4.31): " " passava e virava visão sem nome.
    validar(
      z.object({ gridId: gridIdSchema, nome: nomeVisaoSchema, ...layoutSchema }),
      ROTULOS_VISAO,
    ),
  )
  .handler(async ({ data }): Promise<VisaoSistema> => {
    // Permissão PRÓPRIA, e não mais a de gerenciar colunas. As duas viviam
    // juntas, e isso deixava sem saída quem podia ajustar a tela mas não
    // renomear coluna: o ajuste dele morria ao trocar de visão. São riscos
    // diferentes — guardar um arranjo é rotina; renomear muda o rótulo para
    // todos —, então são caixinhas diferentes no perfil. A migração 017 dá a
    // nova a quem já tinha a antiga, para ninguém perder o que já fazia.
    const sessao = await exigirPermissao("conexos.salvar_visao");
    const nome = data.nome;
    const conflito = await query<{ id: string }>(
      `SELECT TOP (1) id FROM visoes_sistema WHERE grid_id = @p0 AND nome = @p1`,
      [data.gridId, nome],
    );
    if (conflito.length > 0) {
      recusar(409, `Já existe uma visão chamada "${nome}". Escolha outro nome.`);
    }
    const { nanoid } = await import("nanoid");
    const id = `vs-${nanoid(12)}`;
    await execute(
      `INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
       VALUES (@p0, @p1, @p2, @p3, 0, @p4, @p5)`,
      [id, data.gridId, nome, configDe(data), await proximaOrdem(data.gridId), sessao.login],
    );
    await avisarVisoesAlteradas();
    return (await buscarVisao(id))!;
  });

/** Grava o estado da tela numa visão existente ("Salvar alterações"). */
export const atualizarVisao = createServerFn({ method: "POST" })
  .validator(validar(z.object({ id: z.string().min(1).max(40), ...layoutSchema }), ROTULOS_VISAO))
  .handler(async ({ data }): Promise<VisaoSistema> => {
    const sessao = await exigirSessao();
    const atual = await buscarVisao(data.id);
    if (!atual) recusar(404, "Esta visão não existe mais.");
    if (!podeMexer(sessao, atual.criadoPor)) {
      recusar(
        403,
        `Só quem criou a visão "${atual.nome}" (ou um administrador) pode alterá-la. Salve como uma visão nova.`,
      );
    }
    await execute(
      `UPDATE visoes_sistema SET config = @p1, atualizado_em = @p2, atualizado_por = @p3 WHERE id = @p0`,
      [data.id, configDe(data), new Date(), sessao.login],
    );
    await avisarVisoesAlteradas();
    return (await buscarVisao(data.id))!;
  });

/** Apaga uma visão. Quem a estava usando volta ao layout sem visão. */
export const removerVisao = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const sessao = await exigirSessao();
    const atual = await buscarVisao(data.id);
    if (!atual) return { ok: true };
    if (!podeMexer(sessao, atual.criadoPor)) {
      recusar(403, `Só quem criou a visão "${atual.nome}" (ou um administrador) pode apagá-la.`);
    }
    await execute(`DELETE FROM visoes_sistema WHERE id = @p0`, [data.id]);
    await avisarVisoesAlteradas();
    return { ok: true };
  });

// ── Migração: visões PESSOAIS viram compartilhadas ─────────────────────────
//
// Roda uma vez por usuário, na primeira abertura da grade depois desta versão.
// Lê as visões pessoais DO BANCO (preferência `conexos:views:v1` de quem está
// logado) — não aceita lista vinda do navegador, senão isto viraria uma porta
// para criar visão sem a permissão de gerenciar colunas.
//
// A única coisa que o navegador manda é a "Minha visão": o layout montado a
// partir da configuração ANTIGA de colunas (visíveis, fixadas, larguras), que
// só a tela sabe completar. Ela só é aceita se aquela configuração ainda não
// tiver sido migrada (marca `conexos:layout-na-visao:v1`).
//
// Nome repetido ganha o login do autor entre parênteses: "Minha visão (rfgodoy)".

const PREF_VISOES = "conexos:views:v1";
const PREF_VISAO_ATUAL = "conexos:visao-atual:v1";
const PREF_LAYOUT_MIGRADO = "conexos:layout-na-visao:v1";
const PREF_VISOES_COMPARTILHADAS = "conexos:visoes-compartilhadas:v1";

async function lerPref<T>(login: string, chave: string): Promise<T | undefined> {
  const [linha] = await query<{ value: string }>(
    `SELECT value FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`,
    [login, chave],
  );
  if (!linha) return undefined;
  try {
    return JSON.parse(linha.value) as T;
  } catch {
    return undefined;
  }
}

async function gravarPref(login: string, chave: string, valor: unknown) {
  await execute(
    `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
     IF @@ROWCOUNT = 0
       INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
       VALUES (@p0, @p3, @p4, @p1, @p2);`,
    [`${login}:${chave}`, JSON.stringify(valor), new Date(), login, chave],
  );
}

/** "Minha visão" → "Minha visão (rfgodoy)" → "Minha visão (rfgodoy) 2"… */
async function nomeLivre(gridId: string, nome: string, login: string): Promise<string> {
  const usados = new Set(
    (
      await query<{ nome: string }>(`SELECT nome FROM visoes_sistema WHERE grid_id = @p0`, [gridId])
    ).map((linha) => linha.nome),
  );
  if (!usados.has(nome)) return nome;
  const base = `${nome} (${login})`;
  if (!usados.has(base)) return base;
  for (let i = 2; ; i++) if (!usados.has(`${base} ${i}`)) return `${base} ${i}`;
}

export const migrarVisoesDoUsuario = createServerFn({ method: "POST" })
  .validator(
    validar(
      z.object({
        gridId: gridIdSchema,
        minhaVisao: z.object(layoutSchema).nullable(),
      }),
      ROTULOS_VISAO,
    ),
  )
  .handler(async ({ data }): Promise<{ visaoAtual: string | null }> => {
    const sessao = await exigirSessao();
    const atualAntes = (await lerPref<string | null>(sessao.login, PREF_VISAO_ATUAL)) ?? null;
    if (await lerPref<boolean>(sessao.login, PREF_VISOES_COMPARTILHADAS)) {
      return { visaoAtual: atualAntes };
    }
    // Sem `conexos.salvar_visao` (1.4.28) nada vira visão compartilhada: só a
    // marca de migração é gravada. Antes qualquer login publicava visões aqui.
    if (!sessao.permissoes.has("conexos.salvar_visao")) {
      await gravarPref(sessao.login, PREF_LAYOUT_MIGRADO, true);
      await gravarPref(sessao.login, PREF_VISOES_COMPARTILHADAS, true);
      return { visaoAtual: atualAntes };
    }

    type Pessoal = LayoutEntrada & { id: string; nome: string };
    const pessoais = (await lerPref<Pessoal[]>(sessao.login, PREF_VISOES)) ?? [];
    const aMigrar: Pessoal[] = [...pessoais];
    const layoutJaMigrado = (await lerPref<boolean>(sessao.login, PREF_LAYOUT_MIGRADO)) === true;
    const idMinha = "__minha_visao__";
    if (data.minhaVisao && !layoutJaMigrado) {
      aMigrar.push({ id: idMinha, nome: "Minha visão", ...data.minhaVisao });
    }

    const novoId = new Map<string, string>();
    const { nanoid } = await import("nanoid");
    for (const visao of aMigrar) {
      const id = `vs-${nanoid(12)}`;
      const nome = await nomeLivre(
        data.gridId,
        (visao.nome ?? "").trim().slice(0, 150) || "Visão",
        sessao.login,
      );
      await execute(
        `INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
         VALUES (@p0, @p1, @p2, @p3, 0, @p4, @p5)`,
        [
          id,
          data.gridId,
          nome,
          configDe({
            ...visao,
            filters: visao.filters ?? {},
            visibleCols: visao.visibleCols ?? {},
          }),
          await proximaOrdem(data.gridId),
          sessao.login,
        ],
      );
      novoId.set(visao.id, id);
    }

    // A visão em uso passa a apontar para a cópia compartilhada; a "Minha
    // visão" recém-criada é aplicada, como já era antes.
    const visaoAtual =
      novoId.get(idMinha) ?? (atualAntes ? novoId.get(atualAntes) : undefined) ?? atualAntes;
    await gravarPref(sessao.login, PREF_VISAO_ATUAL, visaoAtual);
    await gravarPref(sessao.login, PREF_VISOES, []);
    await gravarPref(sessao.login, PREF_LAYOUT_MIGRADO, true);
    await gravarPref(sessao.login, PREF_VISOES_COMPARTILHADAS, true);
    if (aMigrar.length > 0) await avisarVisoesAlteradas();
    return { visaoAtual };
  });
