/**
 * Confere a edição de cadastros pela grade de Conexos (1.1.7) contra o banco.
 *
 *   npx tsx --env-file=.env scripts/verificar-edicao-cadastros.ts
 *
 * Chama a LÓGICA das server functions de `edicao-cadastros-actions.ts`
 * (`editarCampoPessoa`, `trocarParte`, `alterarTipoContrato`, `listarPessoas`)
 * — sem sessão, como os outros `verificar-*` que exercitam actions. A guarda de
 * permissão fica de fora: quem a cobre é `verificar-autorizacao`.
 *
 * O que este script prova:
 *   1. CPF inválido é recusado e nada é gravado;
 *   2. CPF válido digitado sem máscara é gravado COM máscara e relido;
 *   3. CPF de outra pessoa é recusado, com o nome dela na mensagem;
 *   4. os outros conversores (tipo pelo rótulo, telefones, data, falecido);
 *   5. a contratada que a grade mostra é trocada, e volta;
 *   6. o tipo do contrato é alterado, e volta.
 *
 * ⚠️ Roda sobre os dados REAIS da base de dev — não semeia nada. Antes de mexer,
 * fotografa a linha da pessoa, as partes do contrato e o contrato; no fim
 * (inclusive se uma asserção falhar) devolve tudo exatamente como estava,
 * `atualizado_em` incluído, e recalcula os conexos do contrato.
 */
import { execute, query, queryOne, getPool } from "../src/db/client";
import {
  alterarTipoContrato,
  editarCampoPessoa,
  listarPessoas,
  trocarParte,
} from "../src/lib/conexos/edicao-cadastros";
import { lerConflito } from "../src/lib/conexos/conflito";
import { recalcularConexos } from "../src/lib/conexos/recalculo";
import { cpfValido, cnpjValido, formatarCpf, soDigitos } from "../src/lib/documentos";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) ok = false;
};

/** Roda e devolve a frase da recusa (ou null se não recusou). */
async function recusa(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (erro) {
    return lerConflito(erro) ?? `(erro sem marca) ${String(erro)}`;
  }
}

/** Gera um CPF válido que ninguém na base tem. */
async function cpfLivre(): Promise<string> {
  for (let tentativa = 0; tentativa < 200; tentativa++) {
    const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
    const dv = (nums: number[], peso: number) => {
      const soma = nums.reduce((acumulado, digito, i) => acumulado + digito * (peso - i), 0);
      const resto = (soma * 10) % 11;
      return resto === 10 ? 0 : resto;
    };
    const d1 = dv(base, 10);
    const d2 = dv([...base, d1], 11);
    const cpf = [...base, d1, d2].join("");
    const usado = await queryOne(
      `select 1 as x from pessoas where replace(replace(cpf, '.', ''), '-', '') = @p0`,
      [cpf],
    );
    if (!usado && cpfValido(cpf)) return cpf;
  }
  throw new Error("não achei CPF livre");
}

// ─── Escolha dos alvos (dados reais) ─────────────────────────────────────────

// Um conexo cujo participante é PF brasileira com CPF.
const alvoPart = await queryOne<{ conexoId: string; pessoaId: string }>(
  `select top 1 c.id as conexoId, c.pessoa_id as pessoaId
     from conexos c join pessoas pe on pe.id = c.pessoa_id
    where pe.cpf like '___.___.___-__' order by c.id_ordem, c.id`,
);
// Outra pessoa com CPF válido, para o duplicado.
const outros = await query<{ id: string; nome: string; cpf: string }>(
  `select top 50 id, nome, cpf from pessoas
    where cpf like '___.___.___-__' and id <> @p0 order by nome`,
  [alvoPart?.pessoaId ?? ""],
);
const dono = outros.find((outro) => cpfValido(outro.cpf));
// Um conexo com contrato de venda (licenciamento) e contratada visível.
const alvoContrato = await queryOne<{ conexoId: string }>(
  `select top 1 c.id as conexoId
     from conexos c
     join licenciamentos lic on lic.id = c.licenciamento_id
     join contratos cv on cv.id = lic.contrato_id
    where exists (select 1 from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
                   where cp.contrato_id = cv.id and cp.papel = 'CONTRATADA')
    order by c.id_ordem, c.id`,
);
if (!alvoPart || !dono || !alvoContrato) {
  console.error("Base sem dados para o teste (participante com CPF, venda com contratada).");
  process.exit(1);
}

// ─── Fotografia para a restauração ───────────────────────────────────────────

type LinhaPessoa = Record<string, unknown>;
const COLS_PESSOA = `tipo_cadastro, cpf, cnpj, numero_identificacao, codigo_sap, email,
  data_nascimento, participante_falecido, telefones_celular, telefones_fixo,
  cast(atualizado_em as nvarchar(40)) as atualizado_em`;
// `atualizado_em` vai e volta como TEXTO: um `Date` do JavaScript tem só
// milissegundos, e a coluna guarda mais — restaurar por `Date` mudaria a versão
// da linha (e a fotografia não bateria consigo mesma).
const fotoPessoa = (await queryOne<LinhaPessoa>(
  `select ${COLS_PESSOA} from pessoas where id = @p0`,
  [alvoPart.pessoaId],
))!;

const lado = (await queryOne<{ vendaId: string; saId: string | null }>(
  `select lic.contrato_id as vendaId, c.contrato_id as saId
     from conexos c join licenciamentos lic on lic.id = c.licenciamento_id where c.id = @p0`,
  [alvoContrato.conexoId],
))!;
const contratosTocados = [lado.vendaId, lado.saId].filter(
  (contratoId): contratoId is string => !!contratoId,
);
const fotoPartes = await query<{
  id: string;
  contrato_id: string;
  pessoa_id: string;
  papel: string;
}>(
  `select id, contrato_id, pessoa_id, papel from contrato_partes
    where contrato_id in (${contratosTocados.map((_, i) => `@p${i}`).join(", ")})`,
  contratosTocados,
);
const fotoContratos = await query<{ id: string; tipo_contrato: string; atualizado_em: string }>(
  `select id, tipo_contrato, cast(atualizado_em as nvarchar(40)) as atualizado_em from contratos
    where id in (${contratosTocados.map((_, i) => `@p${i}`).join(", ")})`,
  contratosTocados,
);

async function restaurar() {
  const foto = fotoPessoa;
  await execute(
    `update pessoas set tipo_cadastro = @p1, cpf = @p2, cnpj = @p3, numero_identificacao = @p4,
       codigo_sap = @p5, email = @p6, data_nascimento = @p7, participante_falecido = @p8,
       telefones_celular = @p9, telefones_fixo = @p10,
       atualizado_em = cast(@p11 as datetimeoffset)
     where id = @p0`,
    [
      alvoPart!.pessoaId,
      foto.tipo_cadastro,
      foto.cpf,
      foto.cnpj,
      foto.numero_identificacao,
      foto.codigo_sap,
      foto.email,
      foto.data_nascimento,
      foto.participante_falecido,
      foto.telefones_celular,
      foto.telefones_fixo,
      foto.atualizado_em,
    ],
  );
  const lista = contratosTocados.map((_, i) => `@p${i}`).join(", ");
  await execute(`delete from contrato_partes where contrato_id in (${lista})`, contratosTocados);
  for (const parte of fotoPartes) {
    await execute(
      `insert into contrato_partes (id, contrato_id, pessoa_id, papel) values (@p0, @p1, @p2, @p3)`,
      [parte.id, parte.contrato_id, parte.pessoa_id, parte.papel],
    );
  }
  for (const contrato of fotoContratos) {
    await execute(
      `update contratos set tipo_contrato = @p1, atualizado_em = cast(@p2 as datetimeoffset)
        where id = @p0`,
      [contrato.id, contrato.tipo_contrato, contrato.atualizado_em],
    );
  }
  for (const id of contratosTocados) await recalcularConexos({ tipo: "contrato", contratoId: id });
}

/** A base voltou EXATAMENTE ao que era? */
async function conferirRestauracao() {
  const agora = await queryOne<LinhaPessoa>(`select ${COLS_PESSOA} from pessoas where id = @p0`, [
    alvoPart!.pessoaId,
  ]);
  diga(
    JSON.stringify(agora) === JSON.stringify(fotoPessoa),
    "pessoa restaurada idêntica (atualizado_em incluído)",
    `${JSON.stringify(agora)} ≠ ${JSON.stringify(fotoPessoa)}`,
  );
  const lista = contratosTocados.map((_, i) => `@p${i}`).join(", ");
  const partes = await query(
    `select id, contrato_id, pessoa_id, papel from contrato_partes
      where contrato_id in (${lista}) order by id`,
    contratosTocados,
  );
  const ordenar = (xs: unknown[]) =>
    JSON.stringify(
      [...xs].sort((primeiro, segundo) =>
        JSON.stringify(primeiro).localeCompare(JSON.stringify(segundo)),
      ),
    );
  diga(ordenar(partes) === ordenar(fotoPartes), "partes dos contratos restauradas idênticas");
  const contratos = await query(
    `select id, tipo_contrato, cast(atualizado_em as nvarchar(40)) as atualizado_em
       from contratos where id in (${lista})`,
    contratosTocados,
  );
  diga(ordenar(contratos) === ordenar(fotoContratos), "contratos restaurados idênticos");
}

// ─── Testes ──────────────────────────────────────────────────────────────────

const lerPessoa = (col: string) =>
  queryOne<{ v: string | null }>(`select ${col} as v from pessoas where id = @p0`, [
    alvoPart.pessoaId,
  ]).then((linha) => linha?.v ?? null);

try {
  console.log("\nfunções puras");
  diga(cpfValido("529.982.247-25") && cpfValido("52998224725"), "CPF válido com e sem máscara");
  diga(!cpfValido("529.982.247-24") && !cpfValido("111.111.111-11"), "CPF inválido recusado");
  diga(cnpjValido("11.222.333/0001-81") && !cnpjValido("11.222.333/0001-80"), "CNPJ valida DV");
  diga(formatarCpf("52998224725") === "529.982.247-25", "formatarCpf");
  diga(soDigitos("a1.2-3/") === "123", "soDigitos");

  console.log(`\nparticipante (conexo ${alvoPart.conexoId}, pessoa ${alvoPart.pessoaId})`);
  const cpfAntes = await lerPessoa("cpf");

  const r1 = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoPart.conexoId,
      alvo: "participante",
      campo: "cpf",
      valor: "123.456.789-00",
    }),
  );
  diga(!!r1 && r1.includes("CPF inválido"), "CPF inválido recusado", String(r1));
  diga((await lerPessoa("cpf")) === cpfAntes, "  … e nada foi gravado");

  const novo = await cpfLivre();
  const res = await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "cpf",
    valor: novo, // sem máscara
  });
  const relido = await lerPessoa("cpf");
  diga(relido === formatarCpf(novo), `CPF válido gravado com máscara (${relido})`, String(relido));
  diga(
    res.conexosAfetados >= 1 && !!res.pessoaNome,
    `retorno: ${res.pessoaNome}, ${res.conexosAfetados} conexo(s)`,
  );

  const r3 = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoPart.conexoId,
      alvo: "participante",
      campo: "cpf",
      valor: soDigitos(dono.cpf), // sem máscara: a comparação é por dígitos
    }),
  );
  diga(
    !!r3 && r3.includes(dono.nome) && r3.includes("já pertence"),
    `CPF duplicado recusado: "${r3}"`,
    String(r3),
  );
  diga((await lerPessoa("cpf")) === formatarCpf(novo), "  … e o CPF anterior ficou");

  await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "tipoCadastro",
    valor: "pf estrangeira",
  });
  diga((await lerPessoa("tipo_cadastro")) === "PF_ESTRANGEIRA", "tipo de cadastro pelo rótulo");
  const rTipo = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoPart.conexoId,
      alvo: "participante",
      campo: "tipoCadastro",
      valor: "Marciano",
    }),
  );
  diga(!!rTipo?.includes("Tipo de cadastro inválido"), "tipo de cadastro desconhecido recusado");

  await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "telefonesCelular",
    valor: "21998765432; +44 20 7946 0958",
  });
  const tel = await lerPessoa("telefones_celular");
  diga(
    tel === JSON.stringify(["(21) 99876-5432", "+44 20 7946 0958"]),
    `telefones viram array JSON (${tel})`,
    String(tel),
  );

  await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "dataNascimento",
    valor: "29/05/1973",
  });
  diga((await lerPessoa("data_nascimento")) === "1973-05-29", "data dd/mm/aaaa → yyyy-mm-dd");
  const rData = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoPart.conexoId,
      alvo: "participante",
      campo: "dataNascimento",
      valor: "31/02/1990",
    }),
  );
  diga(!!rData?.includes("inválida"), "data impossível recusada");

  await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "participanteFalecido",
    valor: "sim",
  });
  diga((await lerPessoa("participante_falecido")) === "Sim", 'falecido: sim → "Sim"');
  await editarCampoPessoa({
    conexoId: alvoPart.conexoId,
    alvo: "participante",
    campo: "participanteFalecido",
    valor: "Não",
  });
  diga((await lerPessoa("participante_falecido")) === null, "falecido: não → vazio");

  const rEmail = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoPart.conexoId,
      alvo: "participante",
      campo: "email",
      valor: "sem-arroba",
    }),
  );
  diga(!!rEmail?.includes("E-mail inválido"), "e-mail inválido recusado");

  // ── contratada ──
  console.log(`\ncontratada (conexo ${alvoContrato.conexoId}, venda ${lado.vendaId})`);
  const atual = await queryOne<{ pessoa_id: string }>(
    `select top 1 cp.pessoa_id from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
      where cp.contrato_id = @p0 and cp.papel = 'CONTRATADA' order by cp.id`,
    [lado.vendaId],
  );
  const outra = await queryOne<{ id: string }>(
    `select top 1 id from pessoas where id <> @p0 and status = 'ATIVO' order by nome`,
    [atual!.pessoa_id],
  );
  const t1 = await trocarParte({
    conexoId: alvoContrato.conexoId,
    papel: "CONTRATADA",
    pessoaId: outra!.id,
  });
  const depois = await queryOne<{ pessoa_id: string }>(
    `select top 1 cp.pessoa_id from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
      where cp.contrato_id = @p0 and cp.papel = 'CONTRATADA' order by cp.id`,
    [lado.vendaId],
  );
  diga(
    t1.contratoId === lado.vendaId && depois?.pessoa_id === outra!.id,
    `contratada trocada no contrato de venda (${t1.conexosAfetados} conexo(s) afetados)`,
    JSON.stringify({ t1, depois }),
  );
  await trocarParte({
    conexoId: alvoContrato.conexoId,
    papel: "CONTRATADA",
    pessoaId: atual!.pessoa_id,
  });
  const volta = await queryOne<{ pessoa_id: string }>(
    `select top 1 cp.pessoa_id from contrato_partes cp
      where cp.contrato_id = @p0 and cp.papel = 'CONTRATADA' order by cp.id`,
    [lado.vendaId],
  );
  diga(volta?.pessoa_id === atual!.pessoa_id, "contratada voltou à original");

  const rPessoa = await recusa(() =>
    trocarParte({ conexoId: alvoContrato.conexoId, papel: "CONTRATADA", pessoaId: "nao-existe" }),
  );
  diga(!!rPessoa?.includes("não existe"), "pessoa inexistente recusada");

  // Editar campo da CONTRATADA resolve a pessoa pela regra unificada.
  const rCda = await recusa(() =>
    editarCampoPessoa({
      conexoId: alvoContrato.conexoId,
      alvo: "contratada",
      campo: "cnpj",
      valor: "11.222.333/0001-80",
    }),
  );
  diga(!!rCda?.includes("CNPJ inválido"), "CNPJ inválido da contratada recusado");

  // ── tipo do contrato ──
  console.log("\ntipo do contrato");
  const tipoAntes = fotoContratos.find((contrato) => contrato.id === lado.vendaId)!.tipo_contrato;
  const oposto = tipoAntes === "VENDA" ? "SERVICOS_ARTISTICOS" : "VENDA";
  const t2 = await alterarTipoContrato({
    conexoId: alvoContrato.conexoId,
    lado: "venda",
    tipo: oposto,
  });
  const tipoDepois = await queryOne<{ t: string }>(
    `select tipo_contrato as t from contratos where id = @p0`,
    [lado.vendaId],
  );
  diga(
    t2.contratoId === lado.vendaId && tipoDepois?.t === oposto,
    `tipo alterado ${tipoAntes} → ${oposto} (${t2.conexosAfetados} conexo(s))`,
  );
  await alterarTipoContrato({
    conexoId: alvoContrato.conexoId,
    lado: "venda",
    tipo: tipoAntes as "VENDA" | "SERVICOS_ARTISTICOS",
  });
  const tipoVolta = await queryOne<{ t: string }>(
    `select tipo_contrato as t from contratos where id = @p0`,
    [lado.vendaId],
  );
  diga(tipoVolta?.t === tipoAntes, "tipo voltou ao original");

  const semConexo = await recusa(() =>
    alterarTipoContrato({ conexoId: "nao-existe", lado: "sa", tipo: "VENDA" }),
  );
  diga(!!semConexo?.includes("não existe"), "conexo inexistente recusado");

  // ── lista ──
  console.log("\nlista de pessoas");
  const lista = await listarPessoas();
  diga(
    lista.length > 0 && lista.every((pessoa) => typeof pessoa.documento === "string"),
    `${lista.length} pessoas ativas, com documento`,
  );
} catch (erro) {
  diga(false, "exceção inesperada", String(erro));
} finally {
  console.log("\nrestauração");
  await restaurar();
  await conferirRestauracao();
  await getPool().then((pool) => pool.close());
}

console.log(ok ? "\nOK" : "\nFALHOU");
process.exit(ok ? 0 : 1);
