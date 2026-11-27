import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { EntradaGrandeDemais, lerTextoComTeto } from "./zip-teto";

async function zipCom(conteudo: string) {
  const origem = new JSZip();
  origem.file("xl/styles.xml", conteudo);
  const bytes = await origem.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return JSZip.loadAsync(bytes);
}

describe("lerTextoComTeto", () => {
  it("lê a entrada inteira, com acento, abaixo do teto", async () => {
    const zip = await zipCom("<estilos>ação</estilos>");
    expect(await lerTextoComTeto(zip.file("xl/styles.xml")!, 1024)).toBe("<estilos>ação</estilos>");
  });

  it("para no teto com erro 413 que nomeia a entrada", async () => {
    const zip = await zipCom("x".repeat(200_000));
    const leitura = lerTextoComTeto(zip.file("xl/styles.xml")!, 50_000);
    await expect(leitura).rejects.toBeInstanceOf(EntradaGrandeDemais);
    await expect(leitura).rejects.toMatchObject({ statusCode: 413 });
    await expect(leitura).rejects.toThrow("xl/styles.xml");
  });
});
