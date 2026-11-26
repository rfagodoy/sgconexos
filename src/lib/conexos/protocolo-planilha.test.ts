import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  LIMITE_DESCOMPACTADO_BYTES,
  LIMITE_ENVIO_BYTES,
  recusaPorTamanho,
  tamanhoDescompactado,
} from "./protocolo-planilha";

/** Um zip mínimo com uma entrada, declarando o tamanho descompactado pedido. */
function zipDeclarando(tamanho: number, entradas = 1): Uint8Array {
  const nome = new TextEncoder().encode("a.xml");
  const local = new Uint8Array(30 + nome.length);
  new DataView(local.buffer).setUint32(0, 0x04034b50, true);
  local.set(nome, 30);
  const central: Uint8Array[] = [];
  for (let i = 0; i < entradas; i++) {
    const registro = new Uint8Array(46 + nome.length);
    const visao = new DataView(registro.buffer);
    visao.setUint32(0, 0x02014b50, true);
    visao.setUint32(24, tamanho, true);
    visao.setUint16(28, nome.length, true);
    registro.set(nome, 46);
    central.push(registro);
  }
  const tamCentral = central.reduce((total, registro) => total + registro.length, 0);
  const fim = new Uint8Array(22);
  const vf = new DataView(fim.buffer);
  vf.setUint32(0, 0x06054b50, true);
  vf.setUint16(8, entradas, true);
  vf.setUint16(10, entradas, true);
  vf.setUint32(12, tamCentral, true);
  vf.setUint32(16, local.length, true);
  const tudo = new Uint8Array(local.length + tamCentral + 22);
  tudo.set(local, 0);
  let posicao = local.length;
  for (const registro of central) {
    tudo.set(registro, posicao);
    posicao += registro.length;
  }
  tudo.set(fim, posicao);
  return tudo;
}

describe("tamanho da planilha enviada", () => {
  it("soma o que o zip declara em cada entrada", () => {
    expect(tamanhoDescompactado(zipDeclarando(1000, 3))).toBe(3000);
  });

  it("lê o tamanho de um .xlsx de verdade", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Conexos");
    for (let i = 0; i < 200; i++)
      ws.addRow(["obra", "participante", i, "texto repetido ".repeat(5)]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const aberto = tamanhoDescompactado(bytes);
    expect(aberto).not.toBeNull();
    expect(aberto!).toBeGreaterThan(bytes.length);
    expect(recusaPorTamanho("carga.xlsx", bytes)).toBeNull();
  });

  it("recusa o zip que declara mais do que o limite depois de aberto", () => {
    // 3 entradas de ~1,9 GB: cada uma cabe em 32 bits, a soma passa de 4 GB.
    const bomba = zipDeclarando(2_000_000_000, 3);
    expect(tamanhoDescompactado(bomba)!).toBeGreaterThan(LIMITE_DESCOMPACTADO_BYTES);
    const recusa = recusaPorTamanho("bomba.xlsx", bomba);
    expect(recusa?.status).toBe(413);
    expect(recusa?.mensagem).toContain("bomba.xlsx");
  });

  it("entrada em zip64 conta como acima do limite", () => {
    expect(tamanhoDescompactado(zipDeclarando(0xffffffff))).toBe(Number.POSITIVE_INFINITY);
    expect(recusaPorTamanho("z.xlsx", zipDeclarando(0xffffffff))?.status).toBe(413);
  });

  it("sem diretório central, não opina (a leitura adiante recusa)", () => {
    expect(tamanhoDescompactado(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBeNull();
    expect(recusaPorTamanho("x.xlsx", new Uint8Array(100))).toBeNull();
  });

  it("recusa o arquivo maior que o limite de envio", () => {
    const grande = { length: LIMITE_ENVIO_BYTES + 1 } as Uint8Array;
    expect(recusaPorTamanho("grande.xlsx", grande)?.status).toBe(413);
  });
});
