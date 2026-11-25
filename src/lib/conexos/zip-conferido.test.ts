import { describe, expect, it } from "vitest";
import { crc32, deflateRawSync } from "node:zlib";
import { conferirZip } from "./zip-conferido";
import { tamanhoDescompactado } from "./protocolo-planilha";

/** Zip com descritor de dados; `declarar` substitui o tamanho aberto no índice. */
function zip(entradas: Array<[string, Buffer]>, declarar?: number, lixoEntre = 0): Buffer {
  const partes: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [nome, dados] of entradas) {
    const c = deflateRawSync(dados);
    const n = Buffer.from(nome);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(n.length, 26);
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc32(dados) >>> 0, 4);
    dd.writeUInt32LE(c.length, 8);
    dd.writeUInt32LE(dados.length, 12);
    const lixo = Buffer.alloc(lixoEntre);
    partes.push(lh, n, c, dd, lixo);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(dados) >>> 0, 16);
    ch.writeUInt32LE(c.length, 20);
    ch.writeUInt32LE(declarar ?? dados.length, 24);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, n);
    off += 30 + n.length + c.length + 16 + lixoEntre;
  }
  const cd = Buffer.concat(central);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(cd.length, 12);
  fim.writeUInt32LE(off, 16);
  return Buffer.concat([...partes, cd, fim]);
}

const MB = 1024 * 1024;

describe("conferirZip (1.4.28)", () => {
  it("aceita um zip honesto abaixo do limite", async () => {
    const z = zip([
      ["[Content_Types].xml", Buffer.from("<x/>")],
      ["xl/worksheets/sheet1.xml", Buffer.alloc(MB, 65)],
    ]);
    expect(await conferirZip("ok.xlsx", z, 4 * MB)).toBeNull();
  });

  it("recusa (413) o que passa do limite ao descompactar", async () => {
    const z = zip([["xl/worksheets/sheet1.xml", Buffer.alloc(8 * MB)]]);
    expect((await conferirZip("grande.xlsx", z, 4 * MB))?.status).toBe(413);
  });

  it("recusa a bomba cujo índice declara um tamanho falso, que a guarda antiga deixava passar", async () => {
    const z = zip([["xl/worksheets/sheet1.xml", Buffer.alloc(8 * MB)]], 1000);
    expect(tamanhoDescompactado(z)).toBe(1000);
    expect((await conferirZip("bomba.xlsx", z, 4 * MB))?.status).toBe(413);
    // Mesmo abaixo do limite, tamanho real ≠ declarado é zip adulterado.
    expect((await conferirZip("bomba.xlsx", z, 100 * MB))?.status).toBe(400);
  });

  it("recusa bytes escondidos entre as entradas", async () => {
    const z = zip(
      [
        ["a.xml", Buffer.from("aaa")],
        ["b.xml", Buffer.from("bbb")],
      ],
      undefined,
      64,
    );
    expect((await conferirZip("x.xlsx", z, MB))?.status).toBe(400);
  });

  it("deixa passar o que nem é zip (a leitura adiante recusa com a frase de sempre)", async () => {
    expect(await conferirZip("x.xlsx", new Uint8Array(100))).toBeNull();
  });
});
