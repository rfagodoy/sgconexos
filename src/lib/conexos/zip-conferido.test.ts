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
    const compactado = deflateRawSync(dados);
    const nomeBytes = Buffer.from(nome);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(nomeBytes.length, 26);
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc32(dados) >>> 0, 4);
    dd.writeUInt32LE(compactado.length, 8);
    dd.writeUInt32LE(dados.length, 12);
    const lixo = Buffer.alloc(lixoEntre);
    partes.push(lh, nomeBytes, compactado, dd, lixo);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(dados) >>> 0, 16);
    ch.writeUInt32LE(compactado.length, 20);
    ch.writeUInt32LE(declarar ?? dados.length, 24);
    ch.writeUInt16LE(nomeBytes.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, nomeBytes);
    off += 30 + nomeBytes.length + compactado.length + 16 + lixoEntre;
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
    const arquivo = zip([
      ["[Content_Types].xml", Buffer.from("<x/>")],
      ["xl/worksheets/sheet1.xml", Buffer.alloc(MB, 65)],
    ]);
    expect(await conferirZip("ok.xlsx", arquivo, 4 * MB)).toBeNull();
  });

  it("recusa (413) o que passa do limite ao descompactar", async () => {
    const arquivo = zip([["xl/worksheets/sheet1.xml", Buffer.alloc(8 * MB)]]);
    expect((await conferirZip("grande.xlsx", arquivo, 4 * MB))?.status).toBe(413);
  });

  it("recusa a bomba cujo índice declara um tamanho falso, que a guarda antiga deixava passar", async () => {
    const arquivo = zip([["xl/worksheets/sheet1.xml", Buffer.alloc(8 * MB)]], 1000);
    expect(tamanhoDescompactado(arquivo)).toBe(1000);
    expect((await conferirZip("bomba.xlsx", arquivo, 4 * MB))?.status).toBe(413);
    // Mesmo abaixo do limite, tamanho real ≠ declarado é zip adulterado.
    expect((await conferirZip("bomba.xlsx", arquivo, 100 * MB))?.status).toBe(400);
  });

  it("recusa bytes escondidos entre as entradas", async () => {
    const arquivo = zip(
      [
        ["a.xml", Buffer.from("aaa")],
        ["b.xml", Buffer.from("bbb")],
      ],
      undefined,
      64,
    );
    expect((await conferirZip("x.xlsx", arquivo, MB))?.status).toBe(400);
  });

  it("recusa o que não tem índice legível (1.4.31)", async () => {
    expect((await conferirZip("x.xlsx", new Uint8Array(100)))?.status).toBe(400);
  });

  it("recusa o zip sem diretório central, que o leitor em fluxo abriria assim mesmo (1.4.31)", async () => {
    const arquivo = zip([["xl/worksheets/sheet1.xml", Buffer.alloc(8 * MB)]]);
    // Só as entradas locais: corta no começo do índice.
    const fimLocais = arquivo.readUInt32LE(arquivo.length - 22 + 16);
    const semIndice = arquivo.subarray(0, fimLocais);
    expect(tamanhoDescompactado(semIndice)).toBeNull();
    expect((await conferirZip("bomba.xlsx", semIndice, 4 * MB))?.status).toBe(400);
  });

  it("recusa o cabeçalho local que diz outro método que o índice (1.4.31)", async () => {
    const arquivo = Buffer.from(zip([["a.xml", Buffer.from("aaa")]]));
    arquivo.writeUInt16LE(0, 8); // local: "armazenado"; índice: deflate
    expect((await conferirZip("x.xlsx", arquivo, MB))?.status).toBe(400);
  });

  it("recusa o cabeçalho local que diz outro tamanho compactado que o índice (1.4.31)", async () => {
    const arquivo = Buffer.from(zip([["a.xml", Buffer.from("aaa")]]));
    arquivo.writeUInt16LE(0, 6); // sem o bit 3: o leitor usaria o tamanho do local
    arquivo.writeUInt32LE(9999, 18);
    expect((await conferirZip("x.xlsx", arquivo, MB))?.status).toBe(400);
  });

  it("recusa a assinatura de descritor antes do fim que o índice declara (1.4.31)", async () => {
    // Entrada "armazenada" cujo conteúdo traz PK\x07\x08 no meio: o leitor em
    // fluxo cortaria a entrada ali e leria o resto como outra coisa.
    const conteudo = Buffer.concat([
      Buffer.from("abc"),
      Buffer.from([0x50, 0x4b, 0x07, 0x08]),
      Buffer.alloc(20),
    ]);
    const nome = Buffer.from("a.xml");
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(nome.length, 26);
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(conteudo.length, 8);
    dd.writeUInt32LE(conteudo.length, 12);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(conteudo.length, 20);
    ch.writeUInt32LE(conteudo.length, 24);
    ch.writeUInt16LE(nome.length, 28);
    const locais = Buffer.concat([lh, nome, conteudo, dd]);
    const cd = Buffer.concat([ch, nome]);
    const fim = Buffer.alloc(22);
    fim.writeUInt32LE(0x06054b50, 0);
    fim.writeUInt16LE(1, 8);
    fim.writeUInt16LE(1, 10);
    fim.writeUInt32LE(cd.length, 12);
    fim.writeUInt32LE(locais.length, 16);
    const arquivo = Buffer.concat([locais, cd, fim]);
    expect((await conferirZip("x.xlsx", arquivo, MB))?.status).toBe(400);
  });
});
