/**
 * Confere, no BUILD, que o registro das cargas em aplicação é um só (1.4.5).
 *
 *   npm run build && npm run check:registro-aplicacao
 *
 * O TanStack Start gera duas cópias de `import-actions` (server function e
 * SSR). Com o Set declarado lá dentro, a varredura via o Set da cópia errada,
 * sempre vazio, e desfazia toda carga em andamento — 29/10/2026. Os testes com
 * `tsx` não pegam isso: lá o arquivo é carregado uma vez só. Por isso a
 * checagem é sobre `dist/server`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ASSETS = join(process.cwd(), "dist", "server", "assets");

let falhas = 0;
const diga = (passou: boolean, texto: string) => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}`);
  if (!passou) falhas++;
};

// 1.4.30: o empacotador deixou de gerar um chunk com o nome do módulo (ele
// passou a ir embutido em `import-servidor-*.js`), e a checagem antiga, que
// procurava `aplicacoes-em-curso-*.js`, reprovava um build correto. O que
// importa é o que está abaixo: o Set é criado num só lugar, guardado em
// `globalThis` pela chave fixa, e as cópias de import-actions que o usam
// carregam esse lugar.
const CHAVE = "sgconexos.aplicacoesEmCurso";
const arquivos = readdirSync(ASSETS).filter((arquivo) => arquivo.endsWith(".js"));
const ler = (arquivo: string) => readFileSync(join(ASSETS, arquivo), "utf8");
const comRegistro = arquivos.filter((arquivo) => ler(arquivo).includes(CHAVE));
const copias = arquivos.filter((arquivo) => /^import-actions-.*\.js$/.test(arquivo));

diga(comRegistro.length === 1, `o registro é criado num chunk só (achou ${comRegistro.length})`);
for (const arquivo of comRegistro)
  diga(ler(arquivo).includes("globalThis"), `${arquivo} guarda o registro em globalThis`);
diga(copias.length > 0, `há cópias de import-actions no build (achou ${copias.length})`);
const usamRegistro = copias.filter(
  (copia) =>
    /aplicacoesEmCurso|registrarAplicacao/.test(ler(copia)) ||
    comRegistro.some((arquivo) => ler(copia).includes(arquivo)),
);
diga(
  usamRegistro.length > 0,
  `alguma cópia de import-actions usa o registro (achou ${usamRegistro.length})`,
);
for (const copia of usamRegistro)
  diga(
    comRegistro.length === 1 && (copia === comRegistro[0] || ler(copia).includes(comRegistro[0])),
    `${copia} carrega o chunk do registro`,
  );
const recuperacao = arquivos.filter((arquivo) => /^import-recuperacao-.*\.js$/.test(arquivo));
for (const arquivo of recuperacao)
  diga(
    comRegistro.length === 1 && ler(arquivo).includes(comRegistro[0]),
    `${arquivo} (varredura de órfãs) carrega o mesmo chunk`,
  );

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
