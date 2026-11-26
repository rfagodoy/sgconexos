import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterAll, describe, expect, it } from "vitest";
import { EscritorZip } from "./zip-em-fluxo";

const pasta = await mkdtemp(join(tmpdir(), "sg-zip-"));
afterAll(() => rm(pasta, { recursive: true, force: true }));

describe("escritor de zip em fluxo (1.4.27)", () => {
  it("grava entradas prontas e em fluxo que o JSZip lê de volta, na ordem", async () => {
    const caminho = join(pasta, "a.zip");
    const zip = await EscritorZip.abrir(caminho);
    await zip.arquivoPronto("[Content_Types].xml", Buffer.from("<Types/>"));
    const pedacos = Array.from(
      { length: 300 },
      (_v, i) => `<row r="${i}">ação & reação ${i}</row>`,
    );
    await zip.arquivoEmFluxo(
      "xl/worksheets/sheet1.xml",
      (async function* () {
        for (const pedaco of pedacos) yield pedaco;
        yield Buffer.from("<fim/>");
        yield "";
      })(),
    );
    await zip.arquivoPronto("xl/depois.xml", Buffer.alloc(0));
    const bytes = await zip.fechar();

    const arquivo = await readFile(caminho);
    expect(arquivo.length).toBe(bytes);
    const lido = await JSZip.loadAsync(arquivo, { checkCRC32: true });
    expect(Object.keys(lido.files)).toEqual([
      "[Content_Types].xml",
      "xl/worksheets/sheet1.xml",
      "xl/depois.xml",
    ]);
    expect(await lido.file("[Content_Types].xml")!.async("string")).toBe("<Types/>");
    expect(await lido.file("xl/worksheets/sheet1.xml")!.async("string")).toBe(
      pedacos.join("") + "<fim/>",
    );
    expect(await lido.file("xl/depois.xml")!.async("string")).toBe("");
  });

  it("o cabeçalho local da entrada em fluxo leva tamanho e CRC, sem data descriptor", async () => {
    const caminho = join(pasta, "b.zip");
    const zip = await EscritorZip.abrir(caminho);
    await zip.arquivoEmFluxo(
      "x.xml",
      (async function* () {
        yield "abc".repeat(1000);
      })(),
    );
    await zip.fechar();
    const bytes = await readFile(caminho);
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
    expect(bytes.readUInt16LE(6) & 0x0008).toBe(0); // sem data descriptor
    expect(bytes.readUInt32LE(14)).not.toBe(0); // CRC
    expect(bytes.readUInt32LE(22)).toBe(3000); // tamanho descompactado
  });

  it("erro no meio do fluxo sai para quem chamou e o arquivo pode ser fechado", async () => {
    const zip = await EscritorZip.abrir(join(pasta, "c.zip"));
    await expect(
      zip.arquivoEmFluxo(
        "x.xml",
        (async function* () {
          yield "começo";
          throw new Error("a consulta foi cancelada");
        })(),
      ),
    ).rejects.toThrow("a consulta foi cancelada");
    await zip.abandonar();
    await rm(join(pasta, "c.zip"));
  });
});
