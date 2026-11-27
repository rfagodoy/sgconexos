import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { abrirLeitorXlsx, PlanilhaGrandeDemaisAoLer } from "./leitor-xlsx";
import { conferirZip } from "./zip-conferido";

const pasta = mkdtempSync(join(tmpdir(), "leitor-xlsx-"));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

const OPCOES = {
  entries: "emit",
  sharedStrings: "cache",
  hyperlinks: "ignore",
  styles: "ignore",
  worksheets: "emit",
} as const;

/** Uma planilha de verdade, gravada pelo ExcelJS (o mesmo formato do Excel). */
async function planilha(nome: string, linhas: number): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(["id", "nome", "valor"]);
  for (let i = 1; i <= linhas; i++) ws.addRow([i, `linha ${i} ${"x".repeat(40)}`, i * 1.5]);
  const caminho = join(pasta, nome);
  writeFileSync(caminho, Buffer.from(await wb.xlsx.writeBuffer()));
  return caminho;
}

/** A mesma coisa pelo gravador em fluxo (entradas com descritor de dados). */
async function planilhaEmFluxo(nome: string, linhas: number): Promise<string> {
  const caminho = join(pasta, nome);
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: caminho, useSharedStrings: true });
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(["id", "nome"]).commit();
  for (let i = 1; i <= linhas; i++) ws.addRow([i, `linha ${i}`]).commit();
  ws.commit();
  await wb.commit();
  return caminho;
}

async function contarLinhas(caminho: string, teto?: number): Promise<number> {
  let linhas = 0;
  for await (const ws of abrirLeitorXlsx(caminho, OPCOES, teto)) for await (const _ of ws) linhas++;
  return linhas;
}

describe("abrirLeitorXlsx (1.4.31)", () => {
  it("lê uma planilha legítima inteira, e a conferência a aceita", async () => {
    const caminho = await planilha("ok.xlsx", 2000);
    expect(await conferirZip("ok.xlsx", readFileSync(caminho))).toBeNull();
    expect(await contarLinhas(caminho)).toBe(2001);
  });

  it("aceita e lê a planilha gravada em fluxo (descritor de dados)", async () => {
    const caminho = await planilhaEmFluxo("fluxo.xlsx", 500);
    expect(await conferirZip("fluxo.xlsx", readFileSync(caminho))).toBeNull();
    expect(await contarLinhas(caminho)).toBe(501);
  });

  it("para com erro quando o descompactado passa do teto, sem pendurar", async () => {
    const caminho = await planilha("grande.xlsx", 20_000);
    await expect(contarLinhas(caminho, 256 * 1024)).rejects.toBeInstanceOf(
      PlanilhaGrandeDemaisAoLer,
    );
  });

  it("para também o zip sem diretório central (o que a conferência antiga deixava passar)", async () => {
    const caminho = await planilha("sem-indice.xlsx", 20_000);
    const bytes = readFileSync(caminho);
    const inicioIndice = bytes.readUInt32LE(bytes.length - 22 + 16);
    const semIndice = join(pasta, "sem-indice-cortado.xlsx");
    writeFileSync(semIndice, bytes.subarray(0, inicioIndice));
    expect((await conferirZip("x.xlsx", readFileSync(semIndice)))?.status).toBe(400);
    await expect(contarLinhas(semIndice, 256 * 1024)).rejects.toBeInstanceOf(
      PlanilhaGrandeDemaisAoLer,
    );
  });
});
