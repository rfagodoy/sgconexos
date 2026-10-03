/**
 * As regras puras da grade em modo planilha (1.1.7), sem navegador:
 *
 *   npx tsx scripts/verificar-grade-planilha.ts
 *
 * É aqui que mora "o que o Excel copia, a grade cola" — um erro nestas funções
 * grava valor errado em centenas de células de uma vez, então cada formato que
 * o Excel produz tem um caso.
 */
import {
  converterColado,
  dataDoTexto,
  escreverTsv,
  lerTsv,
  mesmoValor,
  textoParaCopiar,
  valorDeGravacao,
  type ColunaPlanilha,
} from "../src/components/conexos/grade-planilha";

let falhas = 0;
const igual = (obtido: unknown, esperado: unknown, txt: string) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : `  → ${JSON.stringify(obtido)}`}`);
  if (!ok) falhas++;
};

console.log("TSV (área de transferência)");
igual(
  lerTsv("a\tb\r\nc\td\r\n"),
  [
    ["a", "b"],
    ["c", "d"],
  ],
  "bloco 2×2 do Excel, com a quebra final",
);
igual(lerTsv("12,5"), [["12,5"]], "um valor só");
igual(
  lerTsv('"linha 1\nlinha 2"\tx\n'),
  [["linha 1\nlinha 2", "x"]],
  "célula com quebra, entre aspas",
);
igual(lerTsv('"tem ""aspas"""\n'), [['tem "aspas"']], "aspas dobradas");
igual(lerTsv("a\t\tc\n"), [["a", "", "c"]], "célula vazia no meio");
igual(
  lerTsv(
    escreverTsv([
      ["x\ty", 'z"'],
      ["", "w"],
    ]),
  ),
  [
    ["x\ty", 'z"'],
    ["", "w"],
  ],
  "ida e volta",
);

console.log("\nCopiar");
igual(
  textoParaCopiar("money", "1234567.125"),
  "1234567,125",
  "dinheiro sem milhar e com todas as casas",
);
igual(textoParaCopiar("percent", "20.5"), "20,5", "percentual SEM o %");
igual(textoParaCopiar("date", "2024-03-05"), "05/03/2024", "data DD/MM/AAAA");
igual(textoParaCopiar("text", null), "", "vazio");

console.log("\nColar");
const num: ColunaPlanilha = { type: "money" };
const data: ColunaPlanilha = { type: "date" };
const lista: ColunaPlanilha = {
  type: "enum",
  editOptions: [
    { value: "t1", label: "Novela" },
    { value: "t2", label: "Série" },
  ],
  editOptionsRequired: true,
};
igual(converterColado(num, "1.234,56"), { ok: true, valor: "1234.56" }, "número com milhar");
igual(converterColado(num, "R$ 10,5"), { ok: true, valor: "10.5" }, "número com R$");
igual(converterColado(num, "abc").ok, false, "texto em número é recusado");
igual(converterColado(num, ""), { ok: true, valor: "" }, "vazio limpa o número");
igual(converterColado(data, "5/3/24"), { ok: true, valor: "2024-03-05" }, "data curta");
igual(converterColado(data, "31/02/2024").ok, false, "31/02 é recusado");
igual(converterColado(lista, "serie"), { ok: true, valor: "t2" }, "lista pelo rótulo, sem acento");
igual(converterColado(lista, "").ok, false, "lista obrigatória não aceita vazio");
igual(converterColado(lista, "Filme").ok, false, "valor fora da lista é recusado");
igual(dataDoTexto("2024-12-01"), "2024-12-01", "data ISO");

console.log("\nDesfazer");
igual(valorDeGravacao(lista, "Série"), "t2", "lista volta ao value pelo rótulo");
igual(valorDeGravacao(num, 12.5), "12.5", "número da grade em decimal canônico");
igual(mesmoValor(num, "12.50", "12.5"), true, "12,50 e 12,5 são o mesmo número");
igual(mesmoValor(num, "", "0"), false, "vazio não é zero");

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
