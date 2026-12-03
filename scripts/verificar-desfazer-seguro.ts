/**
 * Importação e desfazer que não deixam a base pela metade (1.4.33).
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-seguro.ts
 *
 * Cada bloco reproduz um defeito achado na revisão de 27/11/2026 e confere a
 * correção contra o banco de verdade:
 *
 *   0. as listas de "quem usa o cadastro" do desfazer batem com as chaves
 *      estrangeiras do banco;
 *   1. atualização que FALHA NO MEIO: o que já foi gravado tem rastro, e o
 *      desfazer devolve tudo (antes o rastro se perdia com a falha);
 *   2. cadastro que a carga criou e que outro registro passou a usar FICA, e
 *      o desfazer termina (antes quebrava na chave estrangeira, no meio);
 *   3. só a carga mais recente pode ser desfeita;
 *   1b. falha ao gravar o rastro desfaz a alteração do mesmo pacote;
 *   4. aplicar e desfazer não tomam o sistema quando outra carga está viva, o
 *      desfazer segura a trava, a carga do roteiro de linha de comando não é
 *      tratada como interrompida enquanto renova a trava, e o desfazer que
 *      caiu no meio é retomado;
 *   5. recálculo que falha no fim do desfazer: cabeçalho e rastro continuam
 *      lá e repetir conclui.
 *
 * Precisa de uma base com pelo menos um conexo, um contrato e uma pessoa (a do
 * `db:seed` serve). Cria dados com o prefixo ZZSEG e os remove no fim.
 */
import { execute, getPool, query, queryOne } from "../src/db/client";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import {
  LOOKUPS,
  USOS_DE_CADASTRO,
  cargaPosterior,
  desfazerImportacaoCompleta,
  tomarDesfazer,
} from "../src/lib/conexos/import-desfazer";
import { retomarDesfazer } from "../src/lib/conexos/import-recuperacao";
import {
  lerTrava,
  reconhecerInterrompida,
  soltarAplicacao,
  tomarAplicacao,
} from "../src/lib/conexos/import-servidor";

const PREF = "ZZSEG";
/** Os conexos que este roteiro cria (cópias de um conexo existente). */
const IDS_DE_TESTE = [
  "997700001",
  "997700002",
  "997700003",
  "997700004",
  "997700005",
  "997700006",
  "997700099",
];
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** Copia uma linha da tabela com outro id (e o que mais for trocado). */
async function clonar(
  tabela: string,
  origemId: string,
  novoId: string,
  trocas: Record<string, unknown> = {},
): Promise<void> {
  const colunas = (
    await query<{ name: string }>(
      `select name from sys.columns
        where object_id = object_id(@p0) and is_computed = 0 and is_identity = 0
          and system_type_id <> 189
        order by column_id`,
      [`dbo.${tabela}`],
    )
  ).map((coluna) => coluna.name);
  const params: unknown[] = [origemId, novoId];
  const valores = colunas.map((coluna) => {
    if (coluna === "id") return "@p1";
    if (coluna in trocas) {
      params.push(trocas[coluna]);
      return `@p${params.length - 1}`;
    }
    return `[${coluna}]`;
  });
  await execute(
    `insert into ${tabela} (${colunas.map((coluna) => `[${coluna}]`).join(", ")})
     select ${valores.join(", ")} from ${tabela} where id = @p0`,
    params,
  );
}

async function cabecalho(id: string, status: string, trava: string | null = null) {
  await execute(`delete from conexos_import_alteracoes where import_id = @p0`, [id]);
  await execute(`delete from conexos_import where id = @p0`, [id]);
  await execute(
    `insert into conexos_import (id, arquivo_nome, total_linhas, status, usuario, usuario_nome, trava_ate)
     values (@p0, @p1, 0, @p2, 'zzseg', 'Teste ZZSEG',
             case when @p3 is null then null
                  when @p3 = 'viva' then dateadd(minute, 15, sysdatetimeoffset())
                  when @p3 = 'vencida' then dateadd(minute, -5, sysdatetimeoffset()) end)`,
    [id, `${id}.xlsx`, status, trava],
  );
}

async function limpar() {
  await execute(`alter table conexos drop constraint if exists ck_zzseg_calc`);
  await execute(`alter table conexos_import_alteracoes drop constraint if exists ck_zzseg_rastro`);
  await execute(`delete from conexos_audit where id like '${PREF}%'`);
  await execute(`delete from conexos_import_alteracoes where import_id like '${PREF}%'`);
  await execute(`delete from conexos_import where id like '${PREF}%'`);
  // Só os conexos DESTE roteiro: pelo id exato e pelo prefixo no papel. Um
  // `like '9977%'` apagaria conexos de verdade numa base carregada.
  await execute(
    `delete from conexos where id in (${IDS_DE_TESTE.map((id) => `'${id}'`).join(", ")})
        and papel like '${PREF}%'`,
  );
  await execute(`delete from licenciamentos where id like '${PREF}%'`);
  await execute(`delete from contrato_partes where id like '${PREF}%'`);
  await execute(`delete from contrato_partes where contrato_id like '${PREF}%'`);
  await execute(`delete from contratos where id like '${PREF}%'`);
  await execute(`delete from pessoas where id like '${PREF}%'`);
}

async function main() {
  await limpar();
  // Depois da limpeza não pode sobrar nenhum destes ids: se sobrou, é conexo
  // de verdade com o mesmo número, e o roteiro não roda nesta base.
  const ocupados = await query<{ id: string }>(
    `select id from conexos where id in (${IDS_DE_TESTE.map((id) => `'${id}'`).join(", ")})`,
  );
  if (ocupados.length) {
    console.error(
      `Esta base tem conexos com os números que o roteiro usa (${ocupados.map((linha) => linha.id).join(", ")}). Nada foi alterado.`,
    );
    process.exitCode = 2;
    return;
  }
  const conexoBase = await queryOne<{ id: string }>(`select top 1 id from conexos order by id`);
  const contratoBase = await queryOne<{ id: string }>(`select top 1 id from contratos order by id`);
  const pessoaBase = await queryOne<{ id: string }>(`select top 1 id from pessoas order by id`);
  if (!conexoBase || !contratoBase || !pessoaBase) {
    console.error("A base precisa ter ao menos um conexo, um contrato e uma pessoa.");
    process.exitCode = 2;
    return;
  }

  // ── 0. Listas de uso × catálogo ────────────────────────────────────────
  console.log("0. Quem usa cada cadastro (listas do desfazer × chaves do banco)");
  const listas: Record<string, [string, string][]> = { ...LOOKUPS, ...USOS_DE_CADASTRO };
  for (const [tabela, declaradas] of Object.entries(listas)) {
    const reais = await query<{ filha: string; coluna: string }>(
      `select object_name(fk.parent_object_id) as filha,
              col_name(fkc.parent_object_id, fkc.parent_column_id) as coluna
         from sys.foreign_keys fk
         join sys.foreign_key_columns fkc on fkc.constraint_object_id = fk.object_id
        where fk.referenced_object_id = object_id(@p0) and fk.delete_referential_action = 0`,
      [`dbo.${tabela}`],
    );
    const chave = ([filha, coluna]: [string, string]) => `${filha}.${coluna}`;
    const declarado = new Set(declaradas.map(chave));
    const faltam = reais
      .map((fk) => chave([fk.filha, fk.coluna]))
      .filter((fk) => !declarado.has(fk));
    diga(faltam.length === 0, `${tabela}: toda chave estrangeira está na lista`, faltam.join(", "));
  }

  // ── 1. Atualização que falha no meio ───────────────────────────────────
  console.log("\n1. Atualização interrompida no meio");
  const IMP1 = `${PREF}-atualiza`;
  const ids = IDS_DE_TESTE.slice(0, 6);
  for (const [i, id] of ids.entries())
    await clonar("conexos", conexoBase.id, id, { papel: `${PREF} original ${i + 1}` });
  await cabecalho(IMP1, "APLICANDO");
  for (const [i, id] of ids.entries())
    await execute(
      `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
       values (@p0, @p1, @p2, null, null, @p3)`,
      [
        IMP1,
        i + 2,
        id,
        // A 5ª linha traz um texto que não cabe na coluna (150): o banco recusa,
        // e ela cai no 3º pacote. (Gatilho não serve para provocar a falha: a
        // gravação usa OUTPUT, que o SQL Server não aceita em tabela com gatilho.)
        JSON.stringify({ papel: i === 4 ? "X".repeat(200) : `${PREF} da planilha ${i + 1}` }),
      ],
    );
  let falhou = "";
  try {
    await aplicarAtualizacoes(IMP1, undefined, { instrucoesPorPacote: 2 });
  } catch (erro) {
    falhou = erro instanceof Error ? erro.message : String(erro);
  }
  diga(!!falhou, "a carga parou com a falha provocada", "terminou sem erro");
  if (falhou) console.log(`      motivo: ${falhou.slice(0, 120)}`);
  const papeis = async () =>
    new Map(
      (
        await query<{ id: string; papel: string }>(
          `select id, papel from conexos
            where id in (${ids.map((id) => `'${id}'`).join(", ")}) order by id`,
        )
      ).map((linha) => [linha.id, linha.papel]),
    );
  const noMeio = await papeis();
  const gravados = ids.filter((id) => noMeio.get(id)?.startsWith(`${PREF} da planilha`));
  diga(
    gravados.length === 4,
    "os dois pacotes anteriores ficaram gravados (4 conexos)",
    String(gravados.length),
  );
  const rastro = await query<{ registro_id: string }>(
    `select registro_id from conexos_import_alteracoes where import_id = @p0 and campo = 'papel'`,
    [IMP1],
  );
  diga(
    rastro.length === 4 &&
      gravados.every((id) => rastro.some((rastroDoCampo) => rastroDoCampo.registro_id === id)),
    "cada conexo gravado tem rastro (era aqui que o rastro se perdia)",
    `${rastro.length} linha(s) de rastro`,
  );
  await desfazerImportacaoCompleta(IMP1);
  const depois = await papeis();
  diga(
    ids.every((id, i) => depois.get(id) === `${PREF} original ${i + 1}`),
    "o desfazer devolveu o valor original aos seis conexos",
    JSON.stringify([...depois]),
  );
  diga(
    !(await queryOne(`select id from conexos_import where id = @p0`, [IMP1])),
    "cabeçalho apagado ao fim do desfazer",
  );

  console.log("\n1b. Falha ao gravar o rastro");
  const IMP1B = `${PREF}-rastro`;
  await cabecalho(IMP1B, "APLICANDO");
  await execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
     values (@p0, 2, @p1, null, null, @p2)`,
    [IMP1B, ids[0], JSON.stringify({ papel: `${PREF} sem rastro` })],
  );
  // Uma restrição que recusa o rastro desta carga: o UPDATE do conexo passa, a
  // gravação do rastro falha. Se as duas estão na mesma transação, o conexo
  // tem de voltar.
  await execute(
    `alter table conexos_import_alteracoes with nocheck add constraint ck_zzseg_rastro
       check (import_id <> '${IMP1B}')`,
  );
  let falhou1b = "";
  try {
    await aplicarAtualizacoes(IMP1B);
  } catch (erro) {
    falhou1b = erro instanceof Error ? erro.message : String(erro);
  }
  await execute(`alter table conexos_import_alteracoes drop constraint if exists ck_zzseg_rastro`);
  diga(
    falhou1b.includes("ck_zzseg_rastro"),
    "a gravação do rastro falhou",
    falhou1b || "não falhou",
  );
  diga(
    (await papeis()).get(ids[0]) === `${PREF} original 1`,
    "o conexo não ficou alterado: alteração e rastro estão na mesma transação",
    String((await papeis()).get(ids[0])),
  );
  await execute(`delete from conexos_import where id = @p0`, [IMP1B]);

  // ── 2. Cadastro em uso por outro registro fica ─────────────────────────
  console.log("\n2. Cadastro que a carga criou e outro registro passou a usar");
  const IMP2 = `${PREF}-emuso`;
  await cabecalho(IMP2, "APLICADA");
  const [P1, P2, P3] = [`${PREF}-p1`, `${PREF}-p2`, `${PREF}-p3`];
  const [C1, C2] = [`${PREF}-c1`, `${PREF}-c2`];
  for (const id of [P1, P2, P3]) await clonar("pessoas", pessoaBase.id, id, { nome: id });
  for (const id of [C1, C2]) await clonar("contratos", contratoBase.id, id);
  const parte = (id: string, contrato: string, pessoa: string) =>
    execute(
      `insert into contrato_partes (id, contrato_id, pessoa_id, papel) values (@p0, @p1, @p2, 'CONTRATADA')`,
      [id, contrato, pessoa],
    );
  await parte(`${PREF}-cp1`, C1, P1); // parte do contrato da carga, pessoa da carga
  await parte(`${PREF}-cp3`, C2, P3);
  await parte(`${PREF}-cpfora`, contratoBase.id, P2); // contrato de FORA usando pessoa da carga
  // Conexo de FORA usando o contrato C2 da carga.
  await clonar("conexos", conexoBase.id, "997700099", {
    contrato_id: C2,
    papel: `${PREF} de fora`,
  });
  const mapa = (tipo: string, id: string) =>
    execute(
      `insert into conexos_import_mapa (import_id, tipo, chave, valor) values (@p0, @p1, @p2, @p2)`,
      [IMP2, tipo, id],
    );
  for (const id of [P1, P2, P3]) await mapa("pessoaNova", id);
  for (const id of [C1, C2]) await mapa("contratoNovo", id);
  let erro2 = "";
  let r2: Awaited<ReturnType<typeof desfazerImportacaoCompleta>> | null = null;
  try {
    r2 = await desfazerImportacaoCompleta(IMP2);
  } catch (erro) {
    erro2 = erro instanceof Error ? erro.message : String(erro);
  }
  diga(!erro2, "o desfazer termina sem quebrar na chave estrangeira", erro2);
  const existe = async (tabela: string, id: string) =>
    !!(await queryOne(`select id from ${tabela} where id = @p0`, [id]));
  diga(!(await existe("contratos", C1)), "contrato só da carga: apagado");
  diga(!(await existe("pessoas", P1)), "pessoa só da carga: apagada");
  diga(await existe("pessoas", P2), "pessoa usada por contrato de fora: ficou");
  diga(await existe("contratos", C2), "contrato usado por conexo de fora: ficou");
  diga(
    !!(await queryOne(`select id from contrato_partes where id = @p0`, [`${PREF}-cp3`])),
    "o contrato que ficou manteve as partes",
  );
  diga(await existe("pessoas", P3), "pessoa que é parte do contrato que ficou: ficou");
  diga(
    r2?.mantidos.contratos === 1 && r2?.mantidos.pessoas === 2 && r2?.mantidos.produtos === 0,
    "o resultado informa o que ficou (1 contrato, 2 pessoas)",
    JSON.stringify(r2?.mantidos),
  );
  diga(
    !(await queryOne(`select id from conexos_import where id = @p0`, [IMP2])),
    "cabeçalho apagado: o desfazer concluiu",
  );

  // ── 3. Só a carga mais recente ─────────────────────────────────────────
  console.log("\n3. Ordem do desfazer");
  const [CARGA_A, CARGA_B] = [`${PREF}-ordem-a`, `${PREF}-ordem-b`];
  await cabecalho(CARGA_A, "APLICADA");
  await cabecalho(CARGA_B, "APLICADA");
  const audit = (id: string, importId: string, minutos: number) =>
    execute(
      `insert into conexos_audit (id, produto_id, origem, quantidade, usuario, usuario_nome, import_id, arquivo_nome, criado_em)
       values (@p0, '-', 'IMPORTACAO', 0, 'zzseg', 'Teste ZZSEG', @p1, @p2,
               dateadd(minute, @p3, sysdatetimeoffset()))`,
      [id, importId, `${importId}.xlsx`, minutos],
    );
  await audit(`${PREF}-au-a`, CARGA_A, -20);
  await audit(`${PREF}-au-b`, CARGA_B, -10);
  diga(
    (await cargaPosterior(CARGA_A))?.arquivo === `${CARGA_B}.xlsx`,
    "a carga antiga é barrada pela mais nova",
  );
  diga((await cargaPosterior(CARGA_B)) === null, "a carga mais recente pode ser desfeita");
  await execute(
    `update conexos_audit
        set desfeito_em = sysdatetimeoffset(), desfeito_por = 'zzseg', desfeito_por_nome = 'Teste'
      where id = @p0`,
    [`${PREF}-au-b`],
  );
  diga((await cargaPosterior(CARGA_A)) === null, "desfeita a mais nova, a antiga fica liberada");
  await execute(
    `update conexos_audit set desfeito_em = null, desfeito_por = null, desfeito_por_nome = null
      where id = @p0`,
    [`${PREF}-au-b`],
  );
  await execute(`delete from conexos_import where id = @p0`, [CARGA_B]);
  diga(
    (await cargaPosterior(CARGA_A)) === null,
    "carga posterior sem cabeçalho (sem rastro) não barra",
  );
  // Carga feita pelo roteiro de linha de comando: não tem linha na Auditoria.
  const SEM_AUDITORIA = `${PREF}-ordem-cli`;
  await cabecalho(SEM_AUDITORIA, "APLICADA");
  diga(
    (await cargaPosterior(CARGA_A))?.arquivo === `${SEM_AUDITORIA}.xlsx`,
    "carga posterior sem linha na Auditoria (roteiro) também barra",
  );
  await execute(`delete from conexos_import where id = @p0`, [SEM_AUDITORIA]);
  await execute(`delete from conexos_audit where id like '${PREF}-au-%'`);
  await execute(`delete from conexos_import where id = @p0`, [CARGA_A]);

  // ── 4. Trava: aplicar e desfazer ───────────────────────────────────────
  console.log("\n4. Trava de importação");
  const [TRAVA_X, TRAVA_Y, TRAVA_Z] = [`${PREF}-trava-x`, `${PREF}-trava-y`, `${PREF}-trava-z`];
  await cabecalho(TRAVA_X, "PRONTA", "vencida");
  await cabecalho(TRAVA_Y, "PRONTA", "viva");
  diga(
    !(await tomarAplicacao(TRAVA_X)),
    "não aplica a carga de trava vencida com outra carga viva",
  );
  await cabecalho(TRAVA_Z, "APLICADA");
  diga(!(await tomarDesfazer(TRAVA_Z, "Teste")), "não começa o desfazer com outra carga viva");
  await execute(`delete from conexos_import where id = @p0`, [TRAVA_Y]);
  const posseX = await tomarAplicacao(TRAVA_X);
  diga(!!posseX, "sem outra carga viva, aplica");
  soltarAplicacao(TRAVA_X);
  await posseX?.soltar();
  await execute(`delete from conexos_import where id = @p0`, [TRAVA_X]);
  diga(
    await tomarDesfazer(TRAVA_Z, "Fulano de Tal"),
    "sem outra carga viva, o desfazer toma a trava",
  );
  const trava = await lerTrava();
  diga(
    trava.travada && trava.status === "DESFAZENDO" && trava.semFim === true,
    "o sistema fica travado, com o status DESFAZENDO",
    JSON.stringify(trava),
  );
  diga(
    (trava.porQuem ?? "").startsWith("Fulano de Tal"),
    "a trava diz quem pediu o desfazer",
    trava.porQuem,
  );
  diga(await tomarDesfazer(TRAVA_Z, "Outro"), "o desfazer que caiu no meio pode ser retomado");
  await execute(`delete from conexos_import where id = @p0`, [TRAVA_Z]);

  const INTERROMPIDA = `${PREF}-trava-erro`;
  await cabecalho(INTERROMPIDA, "ERRO_APLICACAO");
  diga(
    await tomarDesfazer(INTERROMPIDA, "Fulano"),
    "a carga interrompida que o administrador liberou pode ser desfeita pela Auditoria",
  );
  await execute(`delete from conexos_import where id = @p0`, [INTERROMPIDA]);

  console.log("\n4b. Carga aplicada por outro processo (roteiro de linha de comando)");
  const [PULSO, OUTRA] = [`${PREF}-pulso`, `${PREF}-pulso-outra`];
  await cabecalho(PULSO, "APLICANDO", "viva");
  diga(
    (await reconhecerInterrompida(PULSO, "APLICANDO")) === "APLICANDO",
    "com a trava de prazo curto viva, não é tratada como interrompida",
  );
  await execute(
    `update conexos_import set trava_ate = dateadd(minute, -1, sysdatetimeoffset()) where id = @p0`,
    [PULSO],
  );
  await cabecalho(OUTRA, "PRONTA", "vencida");
  diga(
    !(await tomarAplicacao(OUTRA)),
    "com o prazo vencido e ainda APLICANDO, o sistema continua travado para outra carga",
  );
  diga(
    (await reconhecerInterrompida(PULSO, "APLICANDO")) === "ERRO_APLICACAO",
    "com o prazo vencido, passa a interrompida",
  );
  const depoisDoPulso = await lerTrava();
  diga(
    depoisDoPulso.travada && depoisDoPulso.importId === PULSO && depoisDoPulso.semFim === true,
    "e ganha a trava sem fim, para o desfazer automático",
    JSON.stringify(depoisDoPulso),
  );
  await execute(`delete from conexos_import where id in (@p0, @p1)`, [PULSO, OUTRA]);

  console.log("\n4c. Desfazer que caiu no meio é retomado pelo sistema");
  const RETOMA = `${PREF}-retoma`;
  await cabecalho(RETOMA, "APLICADA");
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, usuario, usuario_nome, import_id, arquivo_nome)
     values (@p0, '-', 'IMPORTACAO', 0, 'zzseg', 'Teste ZZSEG', @p1, @p2)`,
    [`${PREF}-au-retoma`, RETOMA, `${RETOMA}.xlsx`],
  );
  await tomarDesfazer(RETOMA, "Fulano de Tal");
  await retomarDesfazer(RETOMA);
  diga(
    !(await queryOne(`select id from conexos_import where id = @p0`, [RETOMA])),
    "a varredura conclui o desfazer e solta a trava",
  );
  const auRetoma = await queryOne<{ desfeito_por: string | null }>(
    `select desfeito_por from conexos_audit where id = @p0`,
    [`${PREF}-au-retoma`],
  );
  diga(
    auRetoma?.desfeito_por === "sistema",
    "a Auditoria marca a carga como desfeita pelo sistema",
    String(auRetoma?.desfeito_por),
  );

  // ── 5. Recálculo que falha no fim do desfazer ──────────────────────────
  console.log("\n5. Falha no recálculo do desfazer");
  const IMP5 = `${PREF}-recalc`;
  await cabecalho(IMP5, "APLICADA");
  const alvo = "997700001";
  await execute(
    `insert into conexos_import_alteracoes (import_id, linha, entidade, tabela, registro_id, campo, valor_anterior, valor_novo)
     values (@p0, 2, 'conexo', 'conexos', @p1, 'papel', @p2, @p2)`,
    [IMP5, alvo, JSON.stringify(`${PREF} original 1`)],
  );
  const [calc] = await query<{ name: string }>(
    `select top 1 name from sys.columns where object_id = object_id('dbo.conexos')
        and name like 'calc[_]%' order by column_id`,
  );
  // Uma restrição que só o RECÁLCULO viola: ela cita a coluna calculada, então
  // o SQL Server só a confere quando essa coluna é gravada (a restauração do
  // `papel` passa). Gatilho não serve: a restauração usa OUTPUT.
  await execute(
    `alter table conexos with nocheck add constraint ck_zzseg_calc
       check (not (id = '${alvo}' and ([${calc.name}] is null or [${calc.name}] is not null)))`,
  );
  let erro5 = "";
  try {
    await desfazerImportacaoCompleta(IMP5);
  } catch (erro) {
    erro5 = erro instanceof Error ? erro.message : String(erro);
  }
  await execute(`alter table conexos drop constraint if exists ck_zzseg_calc`);
  diga(erro5.includes("ck_zzseg_calc"), "o desfazer parou no recálculo", erro5 || "não falhou");
  const sobra = await queryOne<{ imp: number; alt: number }>(
    `select (select count(*) from conexos_import where id = @p0) as imp,
            (select count(*) from conexos_import_alteracoes where import_id = @p0) as alt`,
    [IMP5],
  );
  diga(
    sobra?.imp === 1 && sobra?.alt === 1,
    "cabeçalho e rastro continuam lá (antes saíam antes do recálculo)",
    JSON.stringify(sobra),
  );
  let erro5b = "";
  try {
    await desfazerImportacaoCompleta(IMP5);
  } catch (erro) {
    erro5b = erro instanceof Error ? erro.message : String(erro);
  }
  const fim = await queryOne<{ imp: number; alt: number }>(
    `select (select count(*) from conexos_import where id = @p0) as imp,
            (select count(*) from conexos_import_alteracoes where import_id = @p0) as alt`,
    [IMP5],
  );
  diga(!erro5b && fim?.imp === 0 && fim?.alt === 0, "repetir o desfazer conclui", erro5b);
}

try {
  await main();
} finally {
  await limpar().catch((erro) => console.error("limpeza falhou:", erro));
  await (await getPool()).close();
}
console.log(falhas ? `\n✗ ${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : (process.exitCode ?? 0));
