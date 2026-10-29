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
function deslocar(l: Record<string, string>, de: string, ate: string, k: number) {
  const ids = LAYOUT.map(([id]) => id);
  const a = ids.indexOf(de);
  const b = ids.indexOf(ate);
  const orig = { ...l };
  const out = { ...l };
  for (let j = a; j <= b; j++) delete out[ids[j]];
  for (let j = a; j <= b; j++) {
    const destino = ids[j + k];
    if (destino) out[destino] = orig[ids[j]];
  }
  return out;
}

const N = 200;
const boas = Array.from({ length: N }, (_, i) => linhaBoa(i));
const resumo = (r: AnaliseLayout) =>
  `blocos=${JSON.stringify(r.blocos.map((b) => `${b.de}:${b.ate}${b.deslocamento > 0 ? "+" : ""}${b.deslocamento}`))} ` +
  `confira=${JSON.stringify(r.confira.map((c) => c.letra))}`;

console.log("\nPlanilha boa");
{
  const r = analisarLayout(COLUNAS, boas);
  diga(!r.bloqueia && r.confira.length === 0, "nada a acusar", resumo(r));
}

console.log("\nPlanilha exportada com as calculadas preenchidas (Dados atuais)");
{
  // "Valor líquido" é calculada e vem preenchida na exportação: não é sinal.
  const r = analisarLayout(COLUNAS, boas);
  diga(!r.bloqueia, "calculada preenchida não bloqueia", resumo(r));
}

console.log("\nO caso do cliente: Cliente→Deduções uma coluna à direita");
{
  const linhas = boas.map((l) => deslocar(l, "contratante", "contratoVendaDeducoes", 1));
  const r = analisarLayout(COLUNAS, linhas);
  diga(r.bloqueia, "BLOQUEIA", resumo(r));
  const b = r.blocos[0];
  diga(b?.deslocamento === 1, "uma coluna à direita", JSON.stringify(b));
  diga(
    b?.de === "J" && b?.ate === "N",
    "o bloco vai de J (Instrumento) a N (Valor líquido)",
    `${b?.de}:${b?.ate}`,
  );
  diga(b?.vazia === "I", "aponta I (Cliente) como a coluna que ficou vazia", String(b?.vazia));
  console.log(`    texto: ${b?.texto}`);
}

console.log("\nDeslocado para a ESQUERDA");
{
  // Números indo para uma coluna de texto livre não denunciam nada; o que
  // denuncia é o nome do cliente caindo na coluna de CPF.
  const linhas = boas.map((l) => deslocar(l, "contratante", "contratoVendaDeducoes", -1));
  const r = analisarLayout(COLUNAS, linhas);
  diga(r.bloqueia && r.blocos[0]?.deslocamento === -1, "acha o bloco à esquerda", resumo(r));
}

console.log("\nCNPJ com CPF e e-mail em 'falecido' (o que o cliente também tinha)");
{
  const linhas = boas.map((l) => ({
    ...l,
    contratadaCnpj: l.contratadaCpf,
    participanteFalecido: l.participanteEmail,
  }));
  const r = analisarLayout(COLUNAS, linhas);
  diga(!r.bloqueia, "não bloqueia", resumo(r));
  const letras = r.confira.map((c) => c.campo);
  // Desde a 1.4.2 "Participante falecido" é texto livre ("Falecida em
  // 09/12/2016"): o que vier nela não é conferido.
  diga(
    letras.includes("contratadaCnpj") && !letras.includes("participanteFalecido"),
    "o CNPJ vira 'Confira'; 'falecido', texto livre, não",
    resumo(r),
  );
  const cnpj = r.confira.find((c) => c.campo === "contratadaCnpj");
  diga(cnpj?.encontrado === "cpf", "diz que o encontrado é CPF", String(cnpj?.encontrado));
}

console.log("\n'N/A' numa coluna de valor ao lado de texto livre");
{
  const linhas = boas.map((l) => ({ ...l, contratoVendaVendaBruta: "N/A" }));
  const r = analisarLayout(COLUNAS, linhas);
  diga(!r.bloqueia, "não bloqueia (pode ser de propósito)", resumo(r));
  diga(
    r.confira.some((c) => c.campo === "contratoVendaVendaBruta"),
    "mas aparece como 'Confira'",
    resumo(r),
  );
}

console.log("\nPoucas linhas preenchidas numa coluna");
{
  const linhas = boas.map((l, i) => (i < 5 ? { ...l, variacao: "abc" } : { ...l, variacao: "" }));
  const r = analisarLayout(COLUNAS, linhas);
  diga(
    !r.bloqueia && !r.confira.some((c) => c.campo === "variacao"),
    "amostra pequena não acusa",
    resumo(r),
  );
}

console.log("\nColuna sem id técnico e coluna de usuário");
{
  const cols = [
    ...COLUNAS,
    { id: "", rotulo: "Anotação minha" },
    { id: "cf:valor_extra", rotulo: "Valor extra" },
  ];
  const linhas = boas.map((l) => ({ ...l, "cf:valor_extra": "texto qualquer" }));
  const r = analisarLayout(cols, linhas, { valor_extra: "number" });
  diga(!r.bloqueia, "não bloqueia", resumo(r));
  diga(
    r.confira.some((c) => c.campo === "cf:valor_extra"),
    "coluna de usuário numérica com texto: Confira",
    resumo(r),
  );
}

console.log(falhas === 0 ? "\n✓ assistente de layout em dia." : `\n✗ ${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
