/**
 * As peças de XML da carga corrigida (1.4.0): estilo clonado, célula trocada,
 * comentários e o desenho deles.
 */
import { describe, expect, it } from "vitest";
import {
  abaXml,
  acrescentarComentarios,
  acrescentarVml,
  blocosVml,
  celulasDaLinha,
  EstilosCorrecao,
  inserirLegacyDrawing,
  letraColuna,
  lerStringsCompartilhadas,
  numeroColuna,
  reescreverLinha,
  textoDaCelula,
} from "./carga-corrigida-xml";

const ESTILOS =
  '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts>' +
  '<fonts count="1"><font><sz val="11"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="right"/></xf></cellXfs>' +
  "</styleSheet>";

describe("colunas", () => {
  it("letra e número", () => {
    expect(letraColuna(24)).toBe("X");
    expect(letraColuna(44)).toBe("AR");
    expect(numeroColuna("AR")).toBe(44);
  });
});

describe("estilos", () => {
  it("a célula corrigida mantém o formato do original e ganha a cor", () => {
    const estilos = new EstilosCorrecao(ESTILOS);
    const i = estilos.estilo(1, "funcao");
    expect(estilos.estilo(1, "funcao")).toBe(i);
    const xml = estilos.paraXml();
    const xfs = [...xml.matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(
      (encontrado) => encontrado[0],
    );
    expect(xml).toMatch(new RegExp(`<cellXfs count="${xfs.length}"`));
    const clone = xfs[i];
    expect(clone).toContain('numFmtId="164"');
    expect(clone).toContain('applyFill="1"');
    expect(clone).toContain('<alignment horizontal="right"/>');
    const fill = Number(/fillId="(\d+)"/.exec(clone)![1]);
    const fills = [...xml.matchAll(/<fill>[\s\S]*?<\/fill>/g)].map((encontrado) => encontrado[0]);
    expect(fills[fill]).toContain("FFFFE699");
  });
});

describe("linha", () => {
  const ss = lerStringsCompartilhadas(
    "<sst><si><t>Diretor</t></si><si><r><t>Os Dez </t></r><r><t>Mandamentos</t></r></si></sst>",
  );

  it("troca a célula de texto compartilhado por texto inline, com o estilo colorido", () => {
    const estilos = new EstilosCorrecao(ESTILOS);
    const linha =
      '<row r="5" spans="1:44"><c r="A5"><v>47295</v></c><c r="D5" t="s"><v>1</v></c><c r="X5" s="1" t="s"><v>0</v></c></row>';
    const { xml, antes } = reescreverLinha(
      linha,
      5,
      [{ coluna: 24, valor: "Direção - Base Elenco", cor: "funcao" }],
      estilos,
    );
    expect(textoDaCelula(antes.get(24), ss)).toBe("Diretor");
    const celula = celulasDaLinha(xml).find((celula) => celula.coluna === 24)!;
    expect(celula.atributos).toContain('t="inlineStr"');
    expect(textoDaCelula(celula, ss)).toBe("Direção - Base Elenco");
    expect(
      textoDaCelula(
        celulasDaLinha(xml).find((celula) => celula.coluna === 4),
        ss,
      ),
    ).toBe("Os Dez Mandamentos");
  });

  it("cria a célula vazia na posição certa", () => {
    const estilos = new EstilosCorrecao(ESTILOS);
    const linha = '<row r="7"><c r="A7"><v>1</v></c><c r="AW7"><v>9473.76</v></c></row>';
    const { xml } = reescreverLinha(
      linha,
      7,
      [{ coluna: 44, valor: "s/n", cor: "contrato" }],
      estilos,
    );
    expect(celulasDaLinha(xml).map((celula) => letraColuna(celula.coluna))).toEqual([
      "A",
      "AR",
      "AW",
    ]);
  });

  it("número entra como número", () => {
    const estilos = new EstilosCorrecao(ESTILOS);
    const { xml } = reescreverLinha(
      '<row r="3"><c r="B3"><v>1</v></c></row>',
      3,
      [{ coluna: 2, valor: 2.5, cor: "insumo" }],
      estilos,
    );
    expect(xml).toMatch(/<c r="B3" s="\d+"><v>2.5<\/v><\/c>/);
  });

  it("no cabeçalho só pinta, sem mudar o conteúdo", () => {
    const estilos = new EstilosCorrecao(ESTILOS);
    const { xml } = reescreverLinha(
      '<row r="2"><c r="X2" s="1" t="s"><v>0</v></c></row>',
      2,
      [{ coluna: 24, valor: null, cor: "funcao" }],
      estilos,
    );
    expect(xml).toMatch(/<c r="X2" t="s" s="\d+"><v>0<\/v><\/c>/);
  });
});

describe("comentários", () => {
  it("acrescenta o autor e o comentário", () => {
    const xml =
      '<comments><authors><author>Autor</author></authors><commentList><comment ref="A2" authorId="0"><text><t>x</t></text></comment></commentList></comments>';
    const out = acrescentarComentarios(xml, [{ linha: 5, coluna: 24, texto: "Era: Diretor" }]);
    expect(out).toContain("<author>SGConexos</author>");
    expect(out).toContain('<comment ref="X5" authorId="1">');
    expect(out).toContain("Era: Diretor");
  });

  it("o desenho declara os blocos de formas que usa", () => {
    expect(blocosVml(1100)).toBe("1");
    expect(blocosVml(3100)).toBe("1,2,3");
    const vml =
      '<xml><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout><v:shapetype id="_x0000_t202"/><v:shape id="_x0000_s1025"/></xml>';
    const novos = Array.from({ length: 2000 }, (_, i) => ({ linha: i + 3, coluna: 2, texto: "x" }));
    const out = acrescentarVml(vml, novos, 1026);
    // 1.026 + 2.000 − 1 = 3.025: blocos 1 (1.024–2.047) e 2 (2.048–3.071).
    expect(out.includes('data="1,2"')).toBe(true);
    expect(out.includes("_x0000_s3025")).toBe(true);
    expect(out.trim().endsWith("</xml>")).toBe(true);
  });

  it("legacyDrawing entra antes de tableParts e extLst", () => {
    expect(
      inserirLegacyDrawing("</sheetData><pageMargins/><tableParts/></worksheet>", "rId9"),
    ).toBe('</sheetData><pageMargins/><legacyDrawing r:id="rId9"/><tableParts/></worksheet>');
    expect(inserirLegacyDrawing("</sheetData></worksheet>", "rId9")).toBe(
      '</sheetData><legacyDrawing r:id="rId9"/></worksheet>',
    );
  });
});

describe("abaXml", () => {
  // A aba Correções lista um conexo por linha: 167.850 pendentes na carga de
  // 28/10/2026 estouraram a pilha ("Maximum call stack size exceeded").
  it("monta a aba com a base inteira de pendentes", () => {
    const linhas = Array.from({ length: 200_000 }, (_, i) => [{ v: i }, { v: "pendente" }]);
    const xml = abaXml(linhas, { larguras: [6, 9] });
    expect(xml).toContain('<dimension ref="A1:B200000"/>');
  });
});
