/**
 * Gera planilhas sintéticas de carga de conexos para teste de volume.
 *
 * Parte do molde real do cliente ("Carga - Gabarito.xlsx") e mantém o layout do
 * exportador — linha 1 = rótulos, linha 2 = ids técnicos, linhas 3+ = dados —
 * acrescentando a coluna "Tipo de obra", exigida para o importador poder CRIAR
 * os produtos que ainda não existem.
 *
 * Atributos que pertencem a uma entidade (produto, contrato, pessoa) são
 * derivados do índice dessa entidade: a mesma obra chega sempre com o mesmo
 * número de capítulos, o mesmo contrato com os mesmos percentuais. Sem isso a
 * importação passa o tempo todo atualizando o que acabou de gravar.
 *
 *   node scripts/gerar-massa-conexos.mjs <molde.xlsx> <saida.xlsx> [linhas]
 *
 * A semente é fixa: a mesma chamada gera sempre a mesma planilha.
 */
import ExcelJS from "exceljs";

const [, , MOLDE, SAIDA, N_ARG] = process.argv;
if (!MOLDE || !SAIDA) {
  console.error("uso: node scripts/gerar-massa-conexos.mjs <molde.xlsx> <saida.xlsx> [linhas]");
  process.exit(1);
}
const QUANTIDADE = Number(N_ARG || 200_000);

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
  `${OBRA_BASE[i % OBRA_BASE.length]} — Temporada ${1 + Math.floor(i / OBRA_BASE.length)}`;

const EMPRESA_SUF = [
  "Produções Artísticas Ltda",
  "Entretenimento S.A.",
  "Filmes e Cia Ltda",
  "Artes Cênicas ME",
  "Produtora Audiovisual Ltda",
];
const nomeEmpresa = (i) =>
  `${FIM[i % FIM.length].toUpperCase()} ${MEIO[Math.floor(i / FIM.length) % MEIO.length].toUpperCase()} ${EMPRESA_SUF[i % EMPRESA_SUF.length]}`;
const nomeCliente = (i) =>
  `${10000 + i} - ${FIM[i % FIM.length].toUpperCase()} DISTRIBUIDORA DE FILMES LTDA`;

// "Direção – Base elenco" entra de propósito: é o ramo
// DIRECAO_CRIACAO_BASE_ELENCO do RF007, que tem fórmula própria.
const ELENCO_F = ["Atriz", "Narradora"];
const ELENCO_M = ["Ator", "Narrador"];
const DIRECAO_F = ["Roteirista", "Autora", "Diretora", "Direção – Base elenco"];
const DIRECAO_M = ["Roteirista", "Autor", "Diretor", "Direção – Base elenco"];
const TIPOS_OBRA = ["Novela", "Série"];
const SITUACOES = ["Pago", "Em aberto", "Aguardando liberação", "Provisionado"];

// ── Cardinalidade (proporcional ao volume pedido) ────────────────────────────
const N_PRODUTOS = Math.max(1, Math.round(QUANTIDADE / 100));
const N_PESSOAS = Math.max(1, Math.round(QUANTIDADE / 5));
const N_EMPRESAS = Math.max(1, Math.round(QUANTIDADE / 67));
const N_CLIENTES = Math.max(1, Math.round(QUANTIDADE / 400));
const N_CTR_SA = Math.max(1, Math.round(QUANTIDADE / 25));

// ── Molde ────────────────────────────────────────────────────────────────────
const wbIn = new ExcelJS.Workbook();
await wbIn.xlsx.readFile(MOLDE);
const wsIn = wbIn.worksheets[0];
const rotulos = wsIn.getRow(1).values;
const ids = wsIn.getRow(2).values;
const NCOL = ids.length - 1;
const col = {};
for (let coluna = 1; coluna <= NCOL; coluna++) col[ids[coluna]] = coluna;

// Modelos: linhas 3..10 do gabarito (cobrem Venda, Reexibição e Parcial).
const modelos = [];
for (let numeroLinha = 3; numeroLinha <= 10; numeroLinha++) {
  const valores = wsIn.getRow(numeroLinha).values;
  const arr = new Array(NCOL + 1);
  for (let coluna = 1; coluna <= NCOL; coluna++) arr[coluna] = valores[coluna] ?? null;
  modelos.push(arr);
}

const COL_TIPO_OBRA = NCOL + 1;
const TOTAL_COL = NCOL + 1;

// ── Escrita em streaming ─────────────────────────────────────────────────────
const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
  filename: SAIDA,
  useSharedStrings: true,
  useStyles: false,
});
const ws = wb.addWorksheet("Conexos");

const linhaRotulos = new Array(TOTAL_COL + 1);
const linhaIds = new Array(TOTAL_COL + 1);
for (let coluna = 1; coluna <= NCOL; coluna++) {
  linhaRotulos[coluna] = rotulos[coluna] ?? null;
  linhaIds[coluna] = ids[coluna] ?? null;
}
linhaRotulos[COL_TIPO_OBRA] = "Tipo de obra";
linhaIds[COL_TIPO_OBRA] = "tipoObra";
ws.addRow(linhaRotulos.slice(1)).commit();
ws.addRow(linhaIds.slice(1)).commit();

const t0 = Date.now();
for (let i = 0; i < QUANTIDADE; i++) {
  const modelo = modelos[i % modelos.length];
  const linha = modelo.slice();
  linha.length = TOTAL_COL + 1;

  const iProd = Math.floor(i / Math.ceil(QUANTIDADE / N_PRODUTOS));
  const iPessoa = i % N_PESSOAS;
  const iEmpresa = i % N_EMPRESAS;
  const iCliente = iProd % N_CLIENTES;
  const iCtrV = iProd;
  const iCtrS = Math.floor(i / Math.ceil(QUANTIDADE / N_CTR_SA));
  const elenco = i % 3 !== 0; // ~2/3 elenco, ~1/3 direção/criação

  // Produto
  linha[col.produto] = nomeObra(iProd);
  linha[COL_TIPO_OBRA] = escolhe(TIPOS_OBRA, iProd);
  linha[col.numeroCapitulos] = 40 + (iProd % 220);
  linha[col.totalPagoElenco] = Math.round((5_000_000 + ((iProd * 37) % 20_000_000)) * 100) / 100;

  // Participante — função concorda com o gênero do nome.
  const pes = pessoa(iPessoa);
  linha[col.participante] = pes.nome;
  linha[col.participanteCpf] = cpf(iPessoa * 7919 + 104729);
  linha[col.participanteEmail] = `participante${iPessoa}@exemplo.com.br`;
  linha[col.funcao] = elenco
    ? escolhe(pes.fem ? ELENCO_F : ELENCO_M, iPessoa)
    : escolhe(pes.fem ? DIRECAO_F : DIRECAO_M, iPessoa);
  linha[col.considerarFuncao] = elenco ? "Elenco" : "Direção";

  // Empresa contratada / cliente
  linha[col.contratada] = nomeEmpresa(iEmpresa);
  linha[col.empresaContratadaCnpj] = cnpj(iEmpresa * 13 + 7);
  linha[col.contratante] = nomeCliente(iCliente);

  // Contratos
  linha[col.contratoVendaNumeroSUse] = `CCT_${1_000_000 + iCtrV}/01-R0`;
  linha[col.contratoVendaInstrumento] = `INSTR-${1000 + iCtrV}`;
  linha[col.numeroContratoSUse] = `CCT_${400_000 + iCtrS}/01-00`;
  linha[col.numeroContrato] = `${100 + (iCtrS % 900)}-${iCtrS % 10}`;

  // Financeiro do contrato (consistente por contrato: semente derivada do id)
  const semAnterior = semente;
  semente = iCtrV * 2654435761;
  linha[col.contratoVendaVendaBruta] = dinheiro(1_000_000, 150_000_000);
  linha[col.contratoVendaDeducoes] = dinheiro(0, 60_000_000);
  linha[col.contratoVendaPercVenda] = Math.round(entre(2, 20) * 100) / 100;
  linha[col.contratoVendaTaxaConversao] = 1;
  linha[col.contratoSaPercReexibicao] = Math.round(entre(0, 12) * 100) / 100;
  linha[col.contratoSaPercReexibicaoParcial] = Math.round(entre(0, 8) * 100) / 100;
  semente = semAnterior;

  // Financeiro da linha
  linha[col.totalMediaAplicacaoPeriodo] = dinheiro(1_000, 900_000);
  linha[col.mediaUltimas12] = dinheiro(0, 60_000);
  linha[col.valorRetribuicaoMensal] = dinheiro(0, 40_000);
  // Variação em PERCENTUAL (1.1.12): 20,71 = 20,71%.
  linha[col.variacao] = Math.round(entre(-10, 60) * 1e6) / 1e6;
  linha[col.situacao] = escolhe(SITUACOES, i);
  linha[col.tipoSolicitacao] = i % 2 === 0 ? "PJ" : "PF";
  if (linha[col.capitulosReexibidos] != null && linha[col.capitulosReexibidos] !== "")
    linha[col.capitulosReexibidos] = 1 + (i % 180);

  linha[col.id] = null; // ID vazio = inclusão

  ws.addRow(linha.slice(1)).commit();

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
