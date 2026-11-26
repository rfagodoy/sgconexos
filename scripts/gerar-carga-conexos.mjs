/**
 * Gera planilhas sintéticas de carga de conexos para teste de volume.
 *
 * Parte de um EXPORT do próprio sistema (layout do exportador: linha 1 =
 * rótulos, linha 2 = ids técnicos) e usa apenas o CABEÇALHO dele — as linhas de
 * dados são sintetizadas aqui, então o molde pode vir de uma base vazia.
 *
 * Acrescenta duas colunas que o exportador não emite e a importação precisa:
 *   • "Tipo de obra" (tipoObra) — sem ela o importador não CRIA produtos novos.
 *   • "Função" (funcao)         — é a coluna que define funcao_id no conexo, e
 *     com ela o RF007 sabe se a linha é elenco ou direção/criação. Não confundir
 *     com "Considerar função", que o exportador já emite: essa só descreve o
 *     atributo de uma função NOVA, sendo ignorada quando a função já existe.
 *
 * Os valores de lookup (origem da despesa, função, situação, índice, moeda,
 * território) são os cadastrados no banco — assim a importação resolve tudo por
 * correspondência em vez de sair criando lookup novo.
 *
 * Colunas calculadas pelo RF007 (Valor Bruto, Perc. Calculado, D.C. *, Valor a
 * Pagar *, Valor da Variação *) ficam VAZIAS de propósito: quem as preenche é o
 * sistema, e deixá-las em branco é o que torna o teste válido.
 *
 * Atributos que pertencem a uma entidade (produto, contrato, pessoa) são
 * derivados do índice dessa entidade: a mesma obra chega sempre com o mesmo
 * número de capítulos, o mesmo contrato com os mesmos percentuais. Sem isso a
 * importação passa o tempo todo atualizando o que acabou de gravar.
 *
 *   node scripts/gerar-carga-conexos.mjs <molde.xlsx> <saida.xlsx> <linhas> [prefixo]
 *
 * `prefixo` isola o espaço de nomes do arquivo (obras, pessoas, contratos e
 * documentos). Dois arquivos com prefixos diferentes podem ser importados na
 * mesma base sem virarem atualização um do outro — é o que mantém os tempos
 * comparáveis entre as cargas.
 *
 * A semente é fixa: a mesma chamada gera sempre a mesma planilha.
 */
import ExcelJS from "exceljs";

const [, , MOLDE, SAIDA, N_ARG, PREFIXO = ""] = process.argv;
if (!MOLDE || !SAIDA || !N_ARG) {
  console.error(
    "uso: node scripts/gerar-carga-conexos.mjs <molde.xlsx> <saida.xlsx> <linhas> [prefixo]",
  );
  process.exit(1);
}
const QUANTIDADE = Number(N_ARG);
if (!Number.isFinite(QUANTIDADE) || QUANTIDADE < 1) {
  console.error(`linhas invalido: ${N_ARG}`);
  process.exit(1);
}

// Deslocamento dos documentos por prefixo: CPF/CNPJ iguais entre arquivos fariam
// a segunda carga casar com as pessoas da primeira e virar atualização.
let DESLOC = 0;
for (const ch of PREFIXO) DESLOC = (DESLOC * 31 + ch.charCodeAt(0)) % 100_000;
DESLOC *= 1000;

// PRNG determinístico (mulberry32).
let semente = 0x9e3779b9;
const rnd = () => {
  semente |= 0;
  semente = (semente + 0x6d2b79f5) | 0;
  let mistura = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  mistura = (mistura + Math.imul(mistura ^ (mistura >>> 7), 61 | mistura)) ^ mistura;
  return ((mistura ^ (mistura >>> 14)) >>> 0) / 4294967296;
};
const entre = (minimo, maximo) => minimo + rnd() * (maximo - minimo);
const dinheiro = (minimo, maximo) => Math.round(entre(minimo, maximo) * 100) / 100;
const escolhe = (arr, i) => arr[i % arr.length];
const iso = (ano, mes, dia) =>
  `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

// ── Documentos com dígitos verificadores corretos ────────────────────────────
function cpf(seq) {
  const digitos = String(seq % 1_000_000_000)
    .padStart(9, "0")
    .split("")
    .map(Number);
  for (let rodada = 0; rodada < 2; rodada++) {
    let soma = 0;
    for (let j = 0; j < digitos.length; j++) soma += digitos[j] * (digitos.length + 1 - j);
    const resto = (soma * 10) % 11;
    digitos.push(resto === 10 ? 0 : resto);
  }
  const texto = digitos.join("");
  return `${texto.slice(0, 3)}.${texto.slice(3, 6)}.${texto.slice(6, 9)}-${texto.slice(9)}`;
}
function cnpj(seq) {
  const digitos = (String(seq % 100_000_000).padStart(8, "0") + "0001").split("").map(Number);
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (let rodada = 0; rodada < 2; rodada++) {
    const pesosDaRodada = pesos.slice(rodada === 0 ? 1 : 0);
    let soma = 0;
    for (let j = 0; j < digitos.length; j++) soma += digitos[j] * pesosDaRodada[j];
    const resto = soma % 11;
    digitos.push(resto < 2 ? 0 : 11 - resto);
  }
  const texto = digitos.join("");
  return `${texto.slice(0, 2)}.${texto.slice(2, 5)}.${texto.slice(5, 8)}/${texto.slice(8, 12)}-${texto.slice(12)}`;
}

// ── Vocabulário ──────────────────────────────────────────────────────────────
// Nomes separados por gênero: a função artística precisa concordar com o nome.
const PRE_F = [
  "Ana",
  "Carla",
  "Elaine",
  "Gisele",
  "Isabel",
  "Karina",
  "Marina",
  "Olívia",
  "Queila",
  "Sônia",
  "Úrsula",
  "Wanda",
  "Yara",
  "Beatriz",
  "Débora",
  "Fernanda",
];
const PRE_M = [
  "Bruno",
  "Diego",
  "Fábio",
  "Heitor",
  "João",
  "Lucas",
  "Nelson",
  "Paulo",
  "Rafael",
  "Tiago",
  "Vitor",
  "Zeca",
  "Caio",
  "Eduardo",
];
const MEIO = [
  "Almeida",
  "Barbosa",
  "Cardoso",
  "Duarte",
  "Esteves",
  "Ferreira",
  "Gonçalves",
  "Henriques",
  "Ibrahim",
  "Jardim",
  "Klein",
  "Lopes",
  "Machado",
  "Nunes",
  "Oliveira",
  "Pereira",
  "Quadros",
  "Ramos",
  "Santana",
  "Teixeira",
];
const FIM = [
  "Silva",
  "Souza",
  "Costa",
  "Martins",
  "Rocha",
  "Dias",
  "Moraes",
  "Freitas",
  "Azevedo",
  "Campos",
  "Pinto",
  "Vieira",
  "Mendes",
  "Batista",
  "Correia",
];

function pessoa(i) {
  const fem = i % 2 === 0;
  const pre = fem ? PRE_F[(i >> 1) % PRE_F.length] : PRE_M[(i >> 1) % PRE_M.length];
  const base = fem ? PRE_F.length : PRE_M.length;
  const j = Math.floor(i / 2 / base);
  return {
    nome: `${pre} ${MEIO[j % MEIO.length]} ${FIM[Math.floor(j / MEIO.length) % FIM.length]}`,
    fem,
  };
}

const OBRA_BASE = [
  "Os Dez Mandamentos",
  "Gênesis",
  "A História de Davi",
  "Escrava Isaura",
  "Jesus",
  "Apocalipse",
  "O Rico e Lázaro",
  "Reis",
  "A Terra Prometida",
  "Milagres",
  "José do Egito",
  "Sansão e Dalila",
  "Rei Davi",
  "Amor e Intrigas",
  "Vidas em Jogo",
];
const nomeObra = (i) =>
  `${PREFIXO}${OBRA_BASE[i % OBRA_BASE.length]} — Temporada ${1 + Math.floor(i / OBRA_BASE.length)}`;

const EMPRESA_SUF = [
  "Produções Artísticas Ltda",
  "Entretenimento S.A.",
  "Filmes e Cia Ltda",
  "Artes Cênicas ME",
  "Produtora Audiovisual Ltda",
];
const nomeEmpresa = (i) =>
  `${PREFIXO}${FIM[i % FIM.length].toUpperCase()} ${MEIO[Math.floor(i / FIM.length) % MEIO.length].toUpperCase()} ${EMPRESA_SUF[i % EMPRESA_SUF.length]}`;
const nomeCliente = (i) =>
  `${PREFIXO}${10000 + i} - ${FIM[i % FIM.length].toUpperCase()} DISTRIBUIDORA DE FILMES LTDA`;

// ── Lookups: exatamente como estão cadastrados no banco ──────────────────────
// "Direção – Base elenco" entra de propósito: é o ramo
// DIRECAO_CRIACAO_BASE_ELENCO do RF007, que tem fórmula própria.
const ELENCO_F = ["Atriz", "Narradora"];
const ELENCO_M = ["Ator", "Narrador"];
const DIRECAO_F = ["Roteirista", "Autora", "Diretora", "Direção – Base elenco"];
const DIRECAO_M = ["Roteirista", "Autor", "Diretor", "Direção – Base elenco"];
const CONSIDERAR = {
  Ator: "Elenco artístico",
  Atriz: "Elenco artístico",
  Narrador: "Elenco artístico",
  Narradora: "Elenco artístico",
  Roteirista: "Direção/criação",
  Autor: "Direção/criação",
  Autora: "Direção/criação",
  Diretor: "Direção/criação",
  Diretora: "Direção/criação",
  "Direção – Base elenco": "Direção/criação – Base elenco",
};

// A coluna "Origem" é o cadastro Origem da despesa; dela o importador deriva a
// origem base (VENDA/REEXIBICAO) por termo. Os quatro valores cobrem os ramos
// Venda, Reexibição e as duas Reexibições Parciais.
const ORIGENS = [
  "Venda",
  "Reexibição",
  "Reexibição Parcial - Cláusula",
  "Reexibição Parcial - Obra",
];
const TIPOS_OBRA = ["Novela", "Série"];
const INDICES = ["IPCA", "IGP-M", "IPC-A (IBGE)", "INPC (IBGE)", "IGP-M (FGV)"];
const SITUACOES = ["Pago", "Em aberto", "Aguardando liberação", "Provisionado"];
const TERRITORIOS = ["Brasil", "Portugal", "Estados Unidos", "México", "Argentina", "Espanha"];
const ORCAMENTOS = ["Retidos 2017", "Grade 2024", "Vendas internacionais 2025"];

// ── Cardinalidade (proporcional ao volume pedido) ────────────────────────────
const N_PRODUTOS = Math.max(1, Math.round(QUANTIDADE / 100));
const N_PESSOAS = Math.max(1, Math.round(QUANTIDADE / 5));
const N_EMPRESAS = Math.max(1, Math.round(QUANTIDADE / 67));
const N_CLIENTES = Math.max(1, Math.round(QUANTIDADE / 400));
const N_CTR_SA = Math.max(1, Math.round(QUANTIDADE / 25));

// ── Cabeçalho vindo do molde ─────────────────────────────────────────────────
const wbIn = new ExcelJS.Workbook();
await wbIn.xlsx.readFile(MOLDE);
const wsIn = wbIn.worksheets[0];
const rotulos = wsIn.getRow(1).values;
const ids = wsIn.getRow(2).values;
let ncol = ids.length - 1;
if (ncol < 2) {
  console.error(`molde sem cabecalho reconhecivel (linha 2 vazia): ${MOLDE}`);
  process.exit(1);
}

const col = {};
for (let coluna = 1; coluna <= ncol; coluna++) if (ids[coluna]) col[ids[coluna]] = coluna;

// O cabeçalho sai igual ao do molde: nenhuma coluna é acrescentada. Campos que o
// molde não tiver simplesmente não são preenchidos (`set` ignora id desconhecido).
const linhaRotulos = new Array(ncol + 1);
const linhaIds = new Array(ncol + 1);
for (let coluna = 1; coluna <= ncol; coluna++) {
  linhaRotulos[coluna] = rotulos[coluna] ?? null;
  linhaIds[coluna] = ids[coluna] ?? null;
}
const TOTAL_COL = ncol;

// Avisa sobre colunas que mudam o resultado da importação quando ausentes.
// Nenhuma é obrigatória: o produto nasce sem tipo, o conexo nasce sem função.
for (const [id, efeito] of [
  ["funcao", "os conexos ficam sem função — o RF007 não distingue elenco de direção"],
  ["tipoObra", "os produtos criados ficam com tipo de obra NULL"],
]) {
  if (!col[id]) console.warn(`  aviso: molde sem a coluna "${id}" — ${efeito}`);
}

for (const obrigatoria of ["id", "produto", "participante", "origemDespesa"]) {
  if (!col[obrigatoria]) {
    console.error(`molde nao tem a coluna obrigatoria "${obrigatoria}"`);
    process.exit(1);
  }
}

// ── Escrita em streaming ─────────────────────────────────────────────────────
const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
  filename: SAIDA,
  useSharedStrings: true,
  useStyles: false,
});
const ws = wb.addWorksheet("Conexos");
ws.addRow(linhaRotulos.slice(1, TOTAL_COL + 1)).commit();
ws.addRow(linhaIds.slice(1, TOTAL_COL + 1)).commit();

const set = (linha, id, valor) => {
  const coluna = col[id];
  if (coluna) linha[coluna] = valor;
};

const t0 = Date.now();
for (let i = 0; i < QUANTIDADE; i++) {
  const linha = new Array(TOTAL_COL + 1).fill(null);

  const iProd = Math.floor(i / Math.ceil(QUANTIDADE / N_PRODUTOS));
  const iPessoa = i % N_PESSOAS;
  const iEmpresa = i % N_EMPRESAS;
  const iCliente = iProd % N_CLIENTES;
  const iCtrV = iProd;
  const iCtrS = Math.floor(i / Math.ceil(QUANTIDADE / N_CTR_SA));
  const elenco = i % 3 !== 0; // ~2/3 elenco, ~1/3 direção/criação

  const origem = escolhe(ORIGENS, i);
  const ehVenda = origem === "Venda";

  set(linha, "id", null); // ID vazio = inclusão

  // Produto
  set(linha, "produto", nomeObra(iProd));
  set(linha, "tipoObra", escolhe(TIPOS_OBRA, iProd));
  set(linha, "numeroCapitulos", 40 + (iProd % 220));
  set(linha, "totalPagoElenco", Math.round((5_000_000 + ((iProd * 37) % 20_000_000)) * 100) / 100);
  set(linha, "dataInicioGravacao", iso(2015 + (iProd % 8), 1 + (iProd % 12), 1 + (iProd % 28)));
  set(linha, "dataFimGravacao", iso(2016 + (iProd % 8), 1 + (iProd % 12), 1 + (iProd % 28)));
  set(linha, "dataInicioExibicao", iso(2017 + (iProd % 7), 1 + (iProd % 12), 1 + (iProd % 28)));
  set(linha, "dataFimExibicao", iso(2018 + (iProd % 7), 1 + (iProd % 12), 1 + (iProd % 28)));

  // Participante — função concorda com o gênero do nome.
  const pes = pessoa(iPessoa);
  const funcao = elenco
    ? escolhe(pes.fem ? ELENCO_F : ELENCO_M, iPessoa)
    : escolhe(pes.fem ? DIRECAO_F : DIRECAO_M, iPessoa);
  set(linha, "participante", pes.nome);
  set(linha, "participanteCpf", cpf(iPessoa * 7919 + 104729 + DESLOC));
  set(linha, "participanteEmail", `participante${DESLOC + iPessoa}@exemplo.com.br`);
  set(
    linha,
    "participanteDataNascimento",
    iso(1950 + (iPessoa % 50), 1 + (iPessoa % 12), 1 + (iPessoa % 28)),
  );
  set(linha, "funcao", funcao);
  set(linha, "considerarFuncao", CONSIDERAR[funcao]);
  set(linha, "papel", `${elenco ? "Personagem" : "Equipe"} ${1 + (iPessoa % 400)}`);

  // Empresa contratada / cliente
  set(linha, "contratada", nomeEmpresa(iEmpresa));
  set(linha, "empresaContratadaCnpj", cnpj(iEmpresa * 13 + 7 + DESLOC));
  set(linha, "empresaContratadaCodigoSap", String(500000 + iEmpresa));
  set(linha, "contratante", nomeCliente(iCliente));

  // Contratos
  set(linha, "contratoVendaNumeroSUse", `${PREFIXO}CCT_${1_000_000 + iCtrV}/01-R0`);
  set(linha, "contratoVendaInstrumento", `${PREFIXO}INSTR-${1000 + iCtrV}`);
  set(linha, "numeroContratoSUse", `${PREFIXO}CCT_${400_000 + iCtrS}/01-00`);
  set(linha, "numeroContrato", `${PREFIXO}${100 + (iCtrS % 900)}-${iCtrS % 10}`);
  // Coluna unificada: a data de assinatura é do contrato, e a leitura dá
  // precedência ao de venda — então a semente é a do contrato de venda.
  set(linha, "dataAssinatura", iso(2016 + (iCtrV % 8), 1 + (iCtrV % 12), 1 + (iCtrV % 28)));
  set(linha, "moeda", "Real");
  set(linha, "contratoSaIndice", escolhe(INDICES, iCtrS));
  set(linha, "territorioExibicao", escolhe(TERRITORIOS, iProd));

  // Financeiro do contrato (consistente por contrato: semente derivada do id)
  const semAnterior = semente;
  semente = iCtrV * 2654435761;
  set(linha, "contratoVendaVendaBruta", dinheiro(1_000_000, 150_000_000));
  set(linha, "contratoVendaDeducoes", dinheiro(0, 60_000_000));
  set(linha, "contratoVendaPercVenda", Math.round(entre(2, 20) * 100) / 100);
  set(linha, "contratoVendaTaxaConversao", 1);
  set(linha, "contratoSaPercReexibicao", Math.round(entre(0, 12) * 100) / 100);
  set(linha, "contratoSaPercReexibicaoParcial", Math.round(entre(0, 8) * 100) / 100);
  semente = semAnterior;

  // Financeiro da linha
  set(linha, "origemDespesa", origem);
  set(linha, "totalMediaAplicacaoPeriodo", dinheiro(1_000, 900_000));
  set(linha, "mediaUltimas12", dinheiro(0, 60_000));
  set(linha, "valorRetribuicaoMensal", dinheiro(0, 40_000));
  // Variação em PERCENTUAL (1.1.12): 20,71 = 20,71%.
  set(linha, "variacao", Math.round(entre(-10, 60) * 1e6) / 1e6);
  set(linha, "situacao", escolhe(SITUACOES, i));
  set(linha, "tipoSolicitacao", i % 2 === 0 ? "PJ" : "PF");
  set(linha, "aplicacaoInicio", iso(2019 + (i % 6), 1 + (i % 12), 1 + (i % 28)));
  set(linha, "aplicacaoTermino", iso(2020 + (i % 6), 1 + (i % 12), 1 + (i % 28)));

  // Colunas unificadas: uma só para os dois lados. Quem decide se isto vira
  // licenciamento ou reexibição é a coluna "Origem", já preenchida acima.
  set(linha, "orcamento", escolhe(ORCAMENTOS, iProd));
  set(linha, "ordem", 1 + (i % 50));
  set(linha, "dataBase", iso(2021 + (i % 4), 1 + (i % 12), 1 + (i % 28)));
  set(
    linha,
    "observacoes",
    ehVenda
      ? `Licenciamento gerado para teste de carga (linha ${i + 1}).`
      : `Reexibição gerada para teste de carga (linha ${i + 1}).`,
  );

  // Só a reexibição tem estes — e a Data da reexibição é obrigatória para o
  // importador criar o registro.
  if (!ehVenda) {
    set(linha, "dataReexibicao", iso(2022 + (i % 3), 1 + (i % 12), 1 + (i % 28)));
    set(linha, "capitulosReexibidos", 1 + (i % 180));
  }

  ws.addRow(linha.slice(1, TOTAL_COL + 1)).commit();

  if ((i + 1) % 25_000 === 0) {
    const segundos = (Date.now() - t0) / 1000;
    process.stdout.write(`  ${(i + 1).toLocaleString("pt-BR")} linhas (${segundos.toFixed(0)}s)\n`);
  }
}

await ws.commit();
await wb.commit();
console.log(
  `✓ ${QUANTIDADE.toLocaleString("pt-BR")} linhas × ${TOTAL_COL} colunas em ${((Date.now() - t0) / 1000).toFixed(0)}s → ${SAIDA}`,
);
