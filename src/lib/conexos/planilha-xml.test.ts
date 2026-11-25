import { describe, expect, it } from "vitest";
import { celulaXml, escaparXml, letraDaColuna, partesDaAba } from "./planilha-xml";

describe("XML das linhas da planilha (1.4.27)", () => {
  it("letra da coluna", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(letraDaColuna)).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "BA",
      "ZZ",
      "AAA",
    ]);
  });

  it("escapa o que o XML reserva e tira caractere de controle", () => {
    expect(escaparXml("A & B <c> \u0001\u000B fim\n\tok")).toBe("A &amp; B &lt;c&gt;  fim\n\tok");
  });

  it("célula: vazio, número, texto e booleano", () => {
    expect(celulaXml("A3", "5", "")).toBe('<c r="A3" s="5"/>');
    expect(celulaXml("A3", "5", null)).toBe('<c r="A3" s="5"/>');
    expect(celulaXml("B3", undefined, 12.5)).toBe('<c r="B3"><v>12.5</v></c>');
    expect(celulaXml("B3", "2", 0)).toBe('<c r="B3" s="2"><v>0</v></c>');
    expect(celulaXml("C3", "1", " João & Maria ")).toBe(
      '<c r="C3" s="1" t="inlineStr"><is><t xml:space="preserve"> João &amp; Maria </t></is></c>',
    );
    expect(celulaXml("D3", "1", true)).toBe('<c r="D3" s="1" t="b"><v>1</v></c>');
    // Número que não é número (não deveria chegar) vira texto, não XML inválido.
    expect(celulaXml("E3", "1", NaN)).toContain('t="inlineStr"');
  });

  const ABA =
    '<?xml version="1.0"?><worksheet><dimension ref="A1:B4"/><cols><col min="1" max="1"/></cols>' +
    '<sheetData><row r="1" hidden="1" spans="1:2"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
    '<row r="2" spans="1:2"><c r="A2" s="1" t="s"><v>2</v></c><c r="B2" s="1" t="s"><v>3</v></c></row>' +
    '<row r="3" ht="18" customHeight="1" spans="1:2"><c r="A3" s="2" t="s"><v>4</v></c><c r="B3" s="3"><v>1.5</v></c></row>' +
    '<row r="4" ht="18" customHeight="1" spans="1:2"><c r="A4" s="2" t="s"><v>5</v></c><c r="B4" s="3"/></row>' +
    '</sheetData><sheetProtection sheet="1"/><autoFilter ref="A2:B4"/></worksheet>';

  it("separa a aba da amostra em cabeça, estilos e cauda", () => {
    const partes = partesDaAba(ABA, 2);
    expect(partes.cabeca).not.toContain("<dimension");
    expect(partes.cabeca.endsWith('<c r="B2" s="1" t="s"><v>3</v></c></row>')).toBe(true);
    expect(partes.cabeca).toContain("<sheetData>");
    expect(partes.atributosDaLinha).toBe('ht="18" customHeight="1"');
    expect(partes.estilos).toEqual(["2", "3"]);
    expect(partes.cauda(167914)).toBe(
      '</sheetData><sheetProtection sheet="1"/><autoFilter ref="A2:B167914"/></worksheet>',
    );
  });

  it("recusa uma aba fora do formato esperado, em vez de adivinhar", () => {
    expect(() => partesDaAba(ABA, 3)).toThrow(/2 células/);
    expect(() => partesDaAba(ABA.replace(/<row r="3"[\s\S]*<\/row>/, ""), 2)).toThrow();
    expect(() => partesDaAba(ABA.replace(/<autoFilter[^>]*\/>/, ""), 2)).toThrow(/filtro/);
  });
});
