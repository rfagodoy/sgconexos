/**
 * Conta os registros já gravados que violam as regras que a 1.4.31 passa a
 * aplicar no servidor (as mesmas do formulário). Só leitura.
 *
 *   npx tsx --env-file=.env scripts/levantar-legado-validacao.ts
 *
 * Como a 1.4.31 confere só os campos alterados na edição, um registro antigo
 * fora da regra continua editável; esta contagem diz quantos são e onde.
 */
import { query, getPool } from "../src/db/client";
import { isValidCPF } from "../src/lib/pessoas/validators";
import { cnpjIsValid, cnpjStrip } from "../src/lib/pessoas/cnpj";

const contagem = new Map<string, number>();
const exemplos = new Map<string, string[]>();
function anotar(regra: string, id: string) {
  contagem.set(regra, (contagem.get(regra) ?? 0) + 1);
  const lista = exemplos.get(regra) ?? [];
  if (lista.length < 3) lista.push(id);
  exemplos.set(regra, lista);
}
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const vazio = (valor: unknown) =>
  valor === null || valor === undefined || String(valor).trim() === "";
const temEspacoNasPontas = (valor: unknown) => typeof valor === "string" && valor !== valor.trim();

async function pessoas() {
  const linhas = await query<Record<string, string | null>>(
    `SELECT id, tipo_cadastro, nome, numero_identificacao, cnpj, cpf, data_nascimento,
            participante_falecido, codigo_sap, email, status FROM pessoas`,
  );
  for (const pessoa of linhas) {
    const id = pessoa.id!;
    const tipo = pessoa.tipo_cadastro;
    const nome = pessoa.nome ?? "";
    if (vazio(nome)) anotar("pessoa: nome vazio", id);
    if (nome.trim().length > 100) anotar("pessoa: nome > 100", id);
    if (temEspacoNasPontas(nome)) anotar("pessoa: nome com espaço nas pontas", id);
    const sap = (pessoa.codigo_sap ?? "").trim();
    if (sap === "") anotar("pessoa: SAP vazio (aceito se já estava vazio)", id);
    else if (!/^\d+$/.test(sap)) anotar("pessoa: SAP com não-dígitos", id);
    if (sap.length > 10) anotar("pessoa: SAP > 10", id);
    const email = (pessoa.email ?? "").trim();
    if (email === "") anotar("pessoa: e-mail vazio (aceito se já estava vazio)", id);
    else if (!email.includes("@")) anotar("pessoa: e-mail sem @", id);
    if (email.length > 75) anotar("pessoa: e-mail > 75", id);
    if (tipo === "PF_BRASILEIRA") {
      if (vazio(pessoa.cpf)) anotar("pessoa PF_BR: CPF vazio", id);
      else if (!isValidCPF(pessoa.cpf!)) anotar("pessoa PF_BR: CPF inválido", id);
    } else if (tipo === "PJ_BRASILEIRA") {
      if (vazio(pessoa.cnpj)) anotar("pessoa PJ_BR: CNPJ vazio", id);
      else if (cnpjStrip(pessoa.cnpj!).length !== 14 || !cnpjIsValid(cnpjStrip(pessoa.cnpj!)))
        anotar("pessoa PJ_BR: CNPJ inválido", id);
      else if (pessoa.cnpj !== cnpjStrip(pessoa.cnpj!))
        anotar("pessoa PJ_BR: CNPJ gravado com máscara", id);
    } else if (tipo === "PF_ESTRANGEIRA" || tipo === "PJ_ESTRANGEIRA") {
      if (vazio(pessoa.numero_identificacao)) anotar("pessoa estrangeira: identificação vazia", id);
      else if (pessoa.numero_identificacao!.trim().length > 15)
        anotar("pessoa estrangeira: identificação > 15", id);
    } else {
      anotar(`pessoa: tipo_cadastro desconhecido (${tipo})`, id);
    }
    if (tipo !== "PF_BRASILEIRA" && !vazio(pessoa.cpf))
      anotar("pessoa: CPF preenchido em tipo não PF_BR", id);
    if (tipo !== "PJ_BRASILEIRA" && !vazio(pessoa.cnpj))
      anotar("pessoa: CNPJ preenchido em tipo não PJ_BR", id);
    if (tipo?.startsWith("PJ") && !vazio(pessoa.data_nascimento))
      anotar("pessoa PJ: data de nascimento preenchida", id);
    if (!vazio(pessoa.data_nascimento)) {
      if (!DATA.test(pessoa.data_nascimento!))
        anotar("pessoa: data de nascimento fora de AAAA-MM-DD", id);
      else if (new Date(pessoa.data_nascimento + "T00:00:00") > new Date())
        anotar("pessoa: data de nascimento futura", id);
    }
    if ((pessoa.participante_falecido ?? "").trim().length > 50)
      anotar("pessoa: participante falecido > 50", id);
    if (pessoa.status !== "ATIVO" && pessoa.status !== "INATIVO")
      anotar(`pessoa: status ${pessoa.status}`, id);
  }
  return linhas.length;
}

async function contratos() {
  const linhas = await query<Record<string, string | number | null>>(
    `SELECT c.id, c.tipo_contrato, c.numero_contrato, c.instrumento_licenciamento,
            c.numero_contrato_suse_licenciamento, c.numero_contrato_suse, c.inicio_vigencia,
            c.termino_vigencia, c.data_assinatura, LEN(c.observacoes) AS obs_len, c.status,
            c.percentual_sobre_venda, c.percentual_sobre_venda_parcial,
            c.percentual_sobre_reexibicao, c.percentual_sobre_reexibicao_parcial,
            (SELECT COUNT(*) FROM contrato_partes p WHERE p.contrato_id = c.id) AS partes,
            (SELECT COUNT(*) FROM contrato_partes p WHERE p.contrato_id = c.id AND p.papel = 'INTERVENIENTE') AS intervenientes,
            (SELECT COUNT(*) FROM (SELECT pessoa_id, papel FROM contrato_partes p WHERE p.contrato_id = c.id
                                   GROUP BY pessoa_id, papel HAVING COUNT(*) > 1) d) AS partes_dup
       FROM contratos c`,
  );
  for (const contrato of linhas) {
    const id = String(contrato.id);
    const tipo = contrato.tipo_contrato;
    const venda = tipo === "VENDA";
    const sa = tipo === "SERVICOS_ARTISTICOS";
    if (!venda && !sa) anotar(`contrato: tipo desconhecido (${tipo})`, id);
    for (const campo of [
      "numero_contrato",
      "instrumento_licenciamento",
      "numero_contrato_suse_licenciamento",
      "numero_contrato_suse",
    ]) {
      if (String(contrato[campo] ?? "").trim().length > 25) anotar(`contrato: ${campo} > 25`, id);
    }
    if (sa && vazio(contrato.numero_contrato)) anotar("contrato SA: número vazio", id);
    if (venda && vazio(contrato.instrumento_licenciamento))
      anotar("contrato VENDA: instrumento vazio", id);
    if (
      venda &&
      String(contrato.numero_contrato ?? "").trim() !==
        String(contrato.instrumento_licenciamento ?? "").trim()
    )
      anotar("contrato VENDA: número ≠ instrumento", id);
    if (!venda && !vazio(contrato.instrumento_licenciamento))
      anotar("contrato SA: instrumento preenchido", id);
    if (!venda && !vazio(contrato.numero_contrato_suse_licenciamento))
      anotar("contrato SA: SUse licenciamento preenchido", id);
    if (!sa && !vazio(contrato.numero_contrato_suse))
      anotar("contrato VENDA: SUse SA preenchido", id);
    for (const campo of ["inicio_vigencia", "termino_vigencia", "data_assinatura"]) {
      if (!DATA.test(String(contrato[campo] ?? "")))
        anotar(`contrato: ${campo} fora de AAAA-MM-DD`, id);
    }
    if (
      DATA.test(String(contrato.inicio_vigencia)) &&
      DATA.test(String(contrato.termino_vigencia)) &&
      String(contrato.termino_vigencia) < String(contrato.inicio_vigencia)
    )
      anotar("contrato: término antes do início", id);
    if (Number(contrato.obs_len ?? 0) > 2000) anotar("contrato: observações > 2000", id);
    if (Number(contrato.partes) === 0) anotar("contrato: sem partes", id);
    if (sa && Number(contrato.intervenientes) === 0) anotar("contrato SA: sem interveniente", id);
    if (venda && Number(contrato.intervenientes) > 0)
      anotar("contrato VENDA: com interveniente", id);
    if (Number(contrato.partes_dup) > 0) anotar("contrato: mesma pessoa+papel repetida", id);
    const percs = venda
      ? ["percentual_sobre_venda", "percentual_sobre_venda_parcial"]
      : ["percentual_sobre_reexibicao", "percentual_sobre_reexibicao_parcial"];
    if (contrato[percs[0]] === null)
      anotar(`contrato ${venda ? "VENDA" : "SA"}: ${percs[0]} nulo`, id);
    for (const campo of [
      "percentual_sobre_venda",
      "percentual_sobre_venda_parcial",
      "percentual_sobre_reexibicao",
      "percentual_sobre_reexibicao_parcial",
    ]) {
      const valor = contrato[campo];
      if (valor !== null && (Number(valor) < 0 || Number(valor) > 100))
        anotar(`contrato: ${campo} fora de 0..100`, id);
    }
    if (contrato.status !== "ATIVO" && contrato.status !== "INATIVO")
      anotar(`contrato: status ${contrato.status}`, id);
  }
  // Referências a cadastros inativos (só informativo: os vínculos existentes continuam salvando).
  const inativos = await query<{ regra: string; n: number }>(
    `SELECT 'contrato → moeda inativa' AS regra, COUNT(*) AS n FROM contratos c JOIN moedas m ON m.id = c.moeda_id WHERE m.status <> 'ATIVO'
     UNION ALL SELECT 'contrato → país inativo', COUNT(*) FROM contratos c JOIN paises m ON m.id = c.pais_origem_id WHERE m.status <> 'ATIVO'
     UNION ALL SELECT 'contrato → índice inativo', COUNT(*) FROM contratos c JOIN indices_reajuste m ON m.id = c.indice_reajuste_id WHERE m.status <> 'ATIVO'
     UNION ALL SELECT 'contrato VENDA com índice de reajuste', COUNT(*) FROM contratos WHERE tipo_contrato = 'VENDA' AND indice_reajuste_id IS NOT NULL`,
  );
  for (const { regra, n: quantos } of inativos)
    if (quantos > 0) contagem.set(`${regra} (informativo)`, quantos);
  return linhas.length;
}

async function produtos() {
  const linhas = await query<Record<string, string | number | null>>(
    `SELECT id, tipo_obra_id, titulo, numero_capitulos, data_inicio_gravacao, data_fim_gravacao,
            data_inicio_exibicao, data_fim_exibicao, status FROM produtos`,
  );
  for (const produto of linhas) {
    const id = String(produto.id);
    const rascunho = produto.status === "RASCUNHO";
    const titulo = String(produto.titulo ?? "");
    if (vazio(titulo)) anotar("produto: título vazio", id);
    if (temEspacoNasPontas(titulo)) anotar("produto: título com espaço nas pontas", id);
    if (titulo.length > 100) anotar("produto: título > 100", id);
    if (rascunho) continue;
    if (vazio(produto.tipo_obra_id)) anotar("produto ATIVO/INATIVO: sem tipo de obra", id);
    const capitulos = Number(produto.numero_capitulos);
    if (!(capitulos > 0)) anotar("produto ATIVO/INATIVO: capítulos ≤ 0", id);
    if (capitulos > 999) anotar("produto: capítulos > 999", id);
    for (const campo of [
      "data_inicio_gravacao",
      "data_fim_gravacao",
      "data_inicio_exibicao",
      "data_fim_exibicao",
    ]) {
      if (vazio(produto[campo])) anotar(`produto ATIVO/INATIVO: ${campo} vazia`, id);
    }
    if (String(produto.data_fim_gravacao) < String(produto.data_inicio_gravacao))
      anotar("produto: fim da gravação antes do início", id);
    if (String(produto.data_fim_exibicao) < String(produto.data_inicio_exibicao))
      anotar("produto: fim da exibição antes do início", id);
  }
  const filhos = await query<{ regra: string; n: number }>(
    `SELECT 'elenco: contrato não é SA' AS regra, COUNT(*) AS n FROM elenco_items e JOIN contratos c ON c.id = e.contrato_id WHERE c.tipo_contrato <> 'SERVICOS_ARTISTICOS'
     UNION ALL SELECT 'elenco: pessoa não é parte do contrato', COUNT(*) FROM elenco_items e
        WHERE NOT EXISTS (SELECT 1 FROM contrato_partes p WHERE p.contrato_id = e.contrato_id AND p.pessoa_id = e.pessoa_id)
     UNION ALL SELECT 'elenco: pessoa PJ', COUNT(*) FROM elenco_items e JOIN pessoas p ON p.id = e.pessoa_id WHERE p.tipo_cadastro LIKE 'PJ%'
     UNION ALL SELECT 'elenco: papel vazio', COUNT(*) FROM elenco_items WHERE LTRIM(RTRIM(papel)) = ''
     UNION ALL SELECT 'elenco: papel > 50', COUNT(*) FROM elenco_items WHERE LEN(papel) > 50
     UNION ALL SELECT 'licenciamento: contrato não é VENDA', COUNT(*) FROM licenciamentos l JOIN contratos c ON c.id = l.contrato_id WHERE c.tipo_contrato <> 'VENDA'
     UNION ALL SELECT 'licenciamento: contrato sem data base', COUNT(*) FROM licenciamentos WHERE contrato_id IS NOT NULL AND (data_base IS NULL OR data_base = '')
     UNION ALL SELECT 'licenciamento: ordem > 10', COUNT(*) FROM licenciamentos WHERE LEN(ordem) > 10
     UNION ALL SELECT 'reexibição: data vazia ou inválida', COUNT(*) FROM reexibicoes WHERE TRY_CONVERT(date, data) IS NULL
     UNION ALL SELECT 'reexibição: data base vazia', COUNT(*) FROM reexibicoes WHERE data_base IS NULL OR data_base = ''
     UNION ALL SELECT 'reexibição: ordem > 10', COUNT(*) FROM reexibicoes WHERE LEN(ordem) > 10
     UNION ALL SELECT 'reexibição: canal/horário preenchidos (campo removido da tela)', COUNT(*) FROM reexibicoes WHERE ISNULL(canal,'') <> '' OR ISNULL(horario,'') <> ''`,
  );
  for (const { regra, n: quantos } of filhos) if (quantos > 0) contagem.set(regra, quantos);
  return linhas.length;
}

async function lookups() {
  const tabelas: Array<[string, number, number | null]> = [
    // [tabela, máximo do nome, tamanho do código manual (null = automático)]
    ["paises", 50, 3],
    ["moedas", 30, 3],
    ["indices_reajuste", 50, 10],
    ["tipos_obra", 50, null],
    ["funcoes", 50, null],
    ["origem_despesa", 50, null],
    ["situacoes_pagamento", 100, null],
    ["tipos_solicitacao", 50, null],
    ["territorios_exibicao", 50, null],
  ];
  for (const [tabela, maxNome, tamCodigo] of tabelas) {
    const existe = await query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM sys.tables WHERE name = @p0`,
      [tabela],
    );
    if (!existe[0]?.n) {
      contagem.set(`${tabela}: tabela não encontrada (conferir nome)`, 1);
      continue;
    }
    const linhas = await query<{
      id: string;
      codigo: string;
      nome: string;
      extra: string | null;
      status: string;
    }>(`SELECT id, codigo, nome, extra, status FROM ${tabela}`);
    const codigos = new Map<string, number>();
    for (const item of linhas) {
      if (vazio(item.nome)) anotar(`${tabela}: nome vazio`, item.id);
      if (temEspacoNasPontas(item.nome)) anotar(`${tabela}: nome com espaço nas pontas`, item.id);
      if ((item.nome ?? "").trim().length > maxNome)
        anotar(`${tabela}: nome > ${maxNome}`, item.id);
      if (tamCodigo !== null) {
        const codigo = (item.codigo ?? "").trim();
        if (codigo === "") anotar(`${tabela}: código vazio`, item.id);
        if (codigo.length > tamCodigo) anotar(`${tabela}: código > ${tamCodigo}`, item.id);
        if (codigo !== codigo.toUpperCase()) anotar(`${tabela}: código com minúsculas`, item.id);
        codigos.set(codigo.toUpperCase(), (codigos.get(codigo.toUpperCase()) ?? 0) + 1);
      }
      if (tabela === "funcoes") {
        let considerar: unknown;
        try {
          considerar = item.extra ? JSON.parse(item.extra)?.considerar : undefined;
        } catch {
          considerar = "JSON inválido";
        }
        if (vazio(considerar)) anotar("funcoes: sem 'considerar'", item.id);
        else anotar(`funcoes: considerar = ${String(considerar)} (informativo)`, item.id);
      }
      if (item.status !== "ATIVO" && item.status !== "INATIVO")
        anotar(`${tabela}: status ${item.status}`, item.id);
    }
    for (const [codigo, repeticoes] of codigos)
      if (repeticoes > 1)
        contagem.set(`${tabela}: código repetido "${codigo}" (${repeticoes}x)`, repeticoes);
  }
}

async function usuariosEPerfis() {
  const linhas = await query<{ regra: string; n: number }>(
    `SELECT 'usuários: nome vazio' AS regra, COUNT(*) AS n FROM managed_users WHERE LTRIM(RTRIM(name)) = ''
     UNION ALL SELECT 'usuários: e-mail repetido', COUNT(*) FROM (SELECT email FROM managed_users WHERE email <> '' GROUP BY email HAVING COUNT(*) > 1) d
     UNION ALL SELECT 'perfis: nome repetido', COUNT(*) FROM (SELECT name FROM access_profiles GROUP BY name HAVING COUNT(*) > 1) d
     UNION ALL SELECT 'perfis de sistema', COUNT(*) FROM access_profiles WHERE is_system = 1`,
  );
  for (const { regra, n: quantos } of linhas) if (quantos > 0) contagem.set(regra, quantos);
}

async function main() {
  const totais = {
    pessoas: await pessoas(),
    contratos: await contratos(),
    produtos: await produtos(),
  };
  await lookups();
  await usuariosEPerfis();
  console.log("Totais:", JSON.stringify(totais));
  const ordenado = [...contagem.entries()].sort((esq, dir) => esq[0].localeCompare(dir[0]));
  for (const [regra, quantos] of ordenado) {
    const ex = exemplos.get(regra);
    console.log(`${String(quantos).padStart(7)}  ${regra}${ex ? `   ex.: ${ex.join(", ")}` : ""}`);
  }
  await (await getPool()).close();
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
