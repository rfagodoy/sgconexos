/**
 * O assistente de layout acha colunas fora do lugar — e só elas? (1.1.14)
 *
 *   npm run check:layout-planilha
 *
 * Puro: monta planilhas de mentira em memória e confere o veredito de
 * `analisarLayout`. Não toca no banco, serve em CI.
 *
 * O caso que importa é o do cliente (14/10/2026): o bloco Cliente→Deduções uma
 * coluna à direita. Os outros são o lado oposto da mesma moeda — o assistente
 * BLOQUEIA a importação, então acusar planilha boa é tão grave quanto deixar
 * passar a torta.
 */
import { analisarLayout, type AnaliseLayout } from "../src/lib/conexos/layout-planilha";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** Um layout parecido com a carga de venda do cliente, na ordem da planilha. */
const LAYOUT: [string, string][] = [
  ["id", "ID"],
  ["origemDespesa", "Origem"],
  ["tipoObra", "Tipo de obra"],
  ["produto", "Título da obra"],
  ["dataInicioExibicao", "Início da exibição"],
  ["contratada", "Contratada"],
  ["contratadaCnpj", "CNPJ (Contratada)"],
  ["contratadaCpf", "CPF (Contratada)"],
  ["contratante", "Cliente"],
  ["contratoVendaInstrumento", "Instrumento de licenciamento"],
  ["contratoVendaVendaBruta", "Venda bruta"],
  ["contratoVendaTaxaConversao", "Taxa de conversão"],
  ["contratoVendaDeducoes", "Deduções"],
  ["contratoVendaValorLiquido", "Valor líquido (Repasse)"],
  ["situacao", "Situação de pagamento"],
  ["variacao", "Variação"],
  ["participante", "Participante"],
  ["participanteEmail", "E-mail (Participante)"],
  ["participanteFalecido", "Participante falecido"],
];
const COLUNAS = LAYOUT.map(([id, rotulo]) => ({ id, rotulo }));

function linhaBoa(i: number): Record<string, string> {
  return {
    id: String(1000 + i),
    origemDespesa: "Venda",
    tipoObra: "Novela",
    produto: `A História de Ester ${i % 5}`,
    dataInicioExibicao: "2024-03-15",
    contratada: `Produtora ${i % 7} Ltda`,
    contratadaCnpj: "12.345.678/0001-90",
    contratadaCpf: "123.456.789-09",
    contratante: `Rede Norte TV ${i % 3}`,
    contratoVendaInstrumento: `LIC-2024-${String(i).padStart(3, "0")}`,
    contratoVendaVendaBruta: `${12500 + i},00`,
    contratoVendaTaxaConversao: "5,1",
    contratoVendaDeducoes: "500",
    contratoVendaValorLiquido: `${12000 + i},00`,
    situacao: i % 2 ? "Pago" : "Em aberto",
    variacao: "2,32",
    participante: `Ana Prado ${i}`,
    participanteEmail: `ana${i}@exemplo.com.br`,
    participanteFalecido: "Não",
  };
}

/** Desloca os valores das colunas [de, ate] `k` posições (k > 0 = à direita). */
function deslocar(linha: Record<string, string>, de: string, ate: string, posicoes: number) {
  const ids = LAYOUT.map(([id]) => id);
  const inicio = ids.indexOf(de);
  const fim = ids.indexOf(ate);
  const orig = { ...linha };
  const out = { ...linha };
  for (let j = inicio; j <= fim; j++) delete out[ids[j]];
  for (let j = inicio; j <= fim; j++) {
    const destino = ids[j + posicoes];
    if (destino) out[destino] = orig[ids[j]];
  }
  return out;
}

const TOTAL_LINHAS = 200;
const boas = Array.from({ length: TOTAL_LINHAS }, (_, i) => linhaBoa(i));
const resumo = (analise: AnaliseLayout) =>
  `blocos=${JSON.stringify(analise.blocos.map((bloco) => `${bloco.de}:${bloco.ate}${bloco.deslocamento > 0 ? "+" : ""}${bloco.deslocamento}`))} ` +
  `confira=${JSON.stringify(analise.confira.map((aviso) => aviso.letra))}`;

console.log("\nPlanilha boa");
{
  const analise = analisarLayout(COLUNAS, boas);
  diga(!analise.bloqueia && analise.confira.length === 0, "nada a acusar", resumo(analise));
}

console.log("\nPlanilha exportada com as calculadas preenchidas (Dados atuais)");
{
  // "Valor líquido" é calculada e vem preenchida na exportação: não é sinal.
  const analise = analisarLayout(COLUNAS, boas);
  diga(!analise.bloqueia, "calculada preenchida não bloqueia", resumo(analise));
}

console.log("\nO caso do cliente: Cliente→Deduções uma coluna à direita");
{
  const linhas = boas.map((linha) => deslocar(linha, "contratante", "contratoVendaDeducoes", 1));
  const analise = analisarLayout(COLUNAS, linhas);
  diga(analise.bloqueia, "BLOQUEIA", resumo(analise));
  const bloco = analise.blocos[0];
  diga(bloco?.deslocamento === 1, "uma coluna à direita", JSON.stringify(bloco));
  diga(
    bloco?.de === "J" && bloco?.ate === "N",
    "o bloco vai de J (Instrumento) a N (Valor líquido)",
    `${bloco?.de}:${bloco?.ate}`,
  );
  diga(
    bloco?.vazia === "I",
    "aponta I (Cliente) como a coluna que ficou vazia",
    String(bloco?.vazia),
  );
  console.log(`    texto: ${bloco?.texto}`);
}

console.log("\nDeslocado para a ESQUERDA");
{
  // Números indo para uma coluna de texto livre não denunciam nada; o que
  // denuncia é o nome do cliente caindo na coluna de CPF.
  const linhas = boas.map((linha) => deslocar(linha, "contratante", "contratoVendaDeducoes", -1));
  const analise = analisarLayout(COLUNAS, linhas);
  diga(
    analise.bloqueia && analise.blocos[0]?.deslocamento === -1,
    "acha o bloco à esquerda",
    resumo(analise),
  );
}

console.log("\nCNPJ com CPF e e-mail em 'falecido' (o que o cliente também tinha)");
{
  const linhas = boas.map((linha) => ({
    ...linha,
    contratadaCnpj: linha.contratadaCpf,
    participanteFalecido: linha.participanteEmail,
  }));
  const analise = analisarLayout(COLUNAS, linhas);
  diga(!analise.bloqueia, "não bloqueia", resumo(analise));
  const letras = analise.confira.map((aviso) => aviso.campo);
  // Desde a 1.4.2 "Participante falecido" é texto livre ("Falecida em
  // 09/12/2016"): o que vier nela não é conferido.
  diga(
    letras.includes("contratadaCnpj") && !letras.includes("participanteFalecido"),
    "o CNPJ vira 'Confira'; 'falecido', texto livre, não",
    resumo(analise),
  );
  const cnpj = analise.confira.find((aviso) => aviso.campo === "contratadaCnpj");
  diga(cnpj?.encontrado === "cpf", "diz que o encontrado é CPF", String(cnpj?.encontrado));
}

console.log("\n'N/A' numa coluna de valor ao lado de texto livre");
{
  const linhas = boas.map((linha) => ({ ...linha, contratoVendaVendaBruta: "N/A" }));
  const analise = analisarLayout(COLUNAS, linhas);
  diga(!analise.bloqueia, "não bloqueia (pode ser de propósito)", resumo(analise));
  diga(
    analise.confira.some((aviso) => aviso.campo === "contratoVendaVendaBruta"),
    "mas aparece como 'Confira'",
    resumo(analise),
  );
}

console.log("\nPoucas linhas preenchidas numa coluna");
{
  const linhas = boas.map((linha, i) =>
    i < 5 ? { ...linha, variacao: "abc" } : { ...linha, variacao: "" },
  );
  const analise = analisarLayout(COLUNAS, linhas);
  diga(
    !analise.bloqueia && !analise.confira.some((aviso) => aviso.campo === "variacao"),
    "amostra pequena não acusa",
    resumo(analise),
  );
}

console.log("\nColuna sem id técnico e coluna de usuário");
{
  const cols = [
    ...COLUNAS,
    { id: "", rotulo: "Anotação minha" },
    { id: "cf:valor_extra", rotulo: "Valor extra" },
  ];
  const linhas = boas.map((linha) => ({ ...linha, "cf:valor_extra": "texto qualquer" }));
  const analise = analisarLayout(cols, linhas, { valor_extra: "number" });
  diga(!analise.bloqueia, "não bloqueia", resumo(analise));
  diga(
    analise.confira.some((aviso) => aviso.campo === "cf:valor_extra"),
    "coluna de usuário numérica com texto: Confira",
    resumo(analise),
  );
}

console.log(falhas === 0 ? "\n✓ assistente de layout em dia." : `\n✗ ${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
