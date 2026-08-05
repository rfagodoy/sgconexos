/**
 * Mede o custo REAL de processar uma planilha de carga — usando a mesma
 * `parseAndImportXLSX` que a tela chama, não uma aproximação.
 *
 *   npx tsx scripts/medir-importacao.ts <arquivo.xlsx> [heapMB]
 *
 * Roda com o banco VAZIO do ponto de vista do parser (todas as linhas viram
 * inclusão), que é o pior caso e o cenário de uma carga inicial.
 *
 * Reporta tempo e PICO de memória. O pico é o número que decide se a operação
 * cabe num navegador: uma aba do Chrome trava perto de 4 GB.
 */
import { readFileSync } from "fs";
import { parseAndImportXLSX } from "../src/lib/conexos/import-xlsx";
import type { LookupItem } from "../src/lib/lookups/types";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx scripts/medir-importacao.ts <arquivo.xlsx>");
  process.exit(1);
}

const buf = readFileSync(arquivo);
const mb = buf.length / 1024 / 1024;

let pico = 0;
const amostra = setInterval(() => {
  const m = process.memoryUsage();
  pico = Math.max(pico, m.heapUsed + m.external);
}, 100);

let seq = 0;
const novoLookup = (nome: string): LookupItem => ({ id: `tmp-${++seq}`, nome }) as LookupItem;

const t0 = Date.now();
let resultado;
try {
  resultado = await parseAndImportXLSX(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    {
      conexos: [],
      produtos: [],
      pessoas: [],
      tiposSolicitacao: [],
      situacoes: [],
      origemDespesa: [],
      indices: [],
      tiposObra: [novoLookup("Novela"), novoLookup("Série")],
      createLookup: {
        tiposSolicitacao: novoLookup,
        situacoes: novoLookup,
        origemDespesa: novoLookup,
        indices: novoLookup,
      },
    },
  );
} catch (e) {
  clearInterval(amostra);
  console.log(
    `${arquivo.split(/[\\/]/).pop()}\t${mb.toFixed(1)} MB\tFALHOU após ${((Date.now() - t0) / 1000).toFixed(1)}s: ${(e as Error).message.slice(0, 60)}`,
  );
  process.exit(2);
}
const seg = (Date.now() - t0) / 1000;
clearInterval(amostra);
const m = process.memoryUsage();
pico = Math.max(pico, m.heapUsed + m.external);

console.log(
  [
    arquivo.split(/[\\/]/).pop(),
    `${mb.toFixed(1)} MB`,
    `${resultado.totalRows.toLocaleString("pt-BR")} linhas`,
    `${seg.toFixed(1)}s`,
    `pico ${(pico / 1024 / 1024 / 1024).toFixed(2)} GB`,
    `${resultado.toCreate.length.toLocaleString("pt-BR")} a criar`,
    `${resultado.issues.length} problema(s)`,
  ].join("\t"),
);
