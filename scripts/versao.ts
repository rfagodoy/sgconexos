/**
 * Versão do sistema: `package.json` é a FONTE, o resto é derivado.
 *
 *   npm run versao 1.0.2     sobe a versão em todos os lugares
 *   npm run check:versao     confere que estão iguais
 *
 * A versão vivia em três lugares independentes — `package.json`,
 * `src/lib/version.ts` e o `#define AppVersion` do `sgconexos.iss` — e ninguém
 * conferia. Já saiu errado uma vez neste projeto: o `version.ts` dizia `1.0.01`
 * enquanto o `package.json` dizia `1.0.1`, e foi preciso um commit só para
 * alinhar. Um release é exatamente onde esse tipo de coisa morde, porque cada
 * lugar é lido por um consumidor diferente:
 *
 *   package.json          o build e o `npm ci` da instalação
 *   src/lib/version.ts    o rodapé que o usuário vê na tela
 *   sgconexos.iss         o nome do setup.exe, "Adicionar ou remover programas"
 *                         e — desde a 1.0.2 — a GUARDA DE VERSÃO da atualização
 *
 * O último é o que torna a divergência cara agora: se o `.iss` disser uma versão
 * diferente da que o sistema realmente é, a comparação que impede instalar uma
 * versão antiga por cima compara o número errado.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = process.cwd();

const CAMINHOS = {
  pacote: join(RAIZ, "package.json"),
  versaoTs: join(RAIZ, "src", "lib", "version.ts"),
  iss: join(RAIZ, "installer", "sgconexos.iss"),
};

/** Só dígitos e pontos: o nome do arquivo do setup e o `AppVersion` do Inno não
 *  aceitam sufixo de pré-lançamento. */
const FORMATO = /^\d+\.\d+\.\d+$/;

export function versaoDoPacote(): string {
  return (JSON.parse(readFileSync(CAMINHOS.pacote, "utf8")) as { version: string }).version;
}

export function versaoDoVersionTs(): string | null {
  const m = readFileSync(CAMINHOS.versaoTs, "utf8").match(
    /export const APP_VERSION\s*=\s*"([^"]+)"/,
  );
  return m ? m[1] : null;
}

export function versaoDoIss(): string | null {
  const m = readFileSync(CAMINHOS.iss, "utf8").match(/#define AppVersion "([^"]+)"/);
  return m ? m[1] : null;
}

function escrever(nova: string) {
  const pacote = readFileSync(CAMINHOS.pacote, "utf8");
  writeFileSync(
    CAMINHOS.pacote,
    pacote.replace(/("version"\s*:\s*)"[^"]+"/, `$1"${nova}"`),
    "utf8",
  );

  const ts = readFileSync(CAMINHOS.versaoTs, "utf8");
  writeFileSync(
    CAMINHOS.versaoTs,
    ts.replace(/(export const APP_VERSION\s*=\s*)"[^"]+"/, `$1"${nova}"`),
    "utf8",
  );

  // ⚠️ O .iss é UTF-8 com BOM e CRLF — o Inno espera assim. Ler e escrever como
  // texto puro aqui preservaria o conteúdo mas poderia trocar as quebras de
  // linha; por isso a escrita é byte a byte a partir do buffer original.
  const issBuf = readFileSync(CAMINHOS.iss);
  const issTxt = issBuf.toString("utf8");
  const novoTxt = issTxt.replace(/(#define AppVersion ")[^"]+(")/, `$1${nova}$2`);
  writeFileSync(CAMINHOS.iss, Buffer.from(novoTxt, "utf8"));
}

function main() {
  const arg = process.argv[2];

  // ── conferir ──────────────────────────────────────────────────────────────
  if (!arg || arg === "--check") {
    const p = versaoDoPacote();
    const t = versaoDoVersionTs();
    const i = versaoDoIss();
    const problemas: string[] = [];

    if (!FORMATO.test(p)) problemas.push(`package.json: "${p}" não é MAJOR.MINOR.PATCH.`);
    if (t === null) problemas.push("src/lib/version.ts: não achei APP_VERSION.");
    else if (t !== p) problemas.push(`src/lib/version.ts diz "${t}", package.json diz "${p}".`);
    if (i === null) problemas.push("sgconexos.iss: não achei #define AppVersion.");
    else if (i !== p)
      problemas.push(
        `sgconexos.iss diz "${i}", package.json diz "${p}" — a guarda de versão da ` +
          `atualização compararia o número errado.`,
      );

    if (problemas.length) {
      console.error("\n✗ Versão fora de sincronia:\n");
      for (const x of problemas) console.error(`  • ${x}`);
      console.error(`\nPara alinhar: npm run versao ${p}\n`);
      process.exit(1);
    }
    console.log(`✓ versão ${p} igual nos três lugares.`);
    return;
  }

  // ── subir ─────────────────────────────────────────────────────────────────
  if (!FORMATO.test(arg)) {
    console.error(`✗ "${arg}" não é MAJOR.MINOR.PATCH (ex.: 1.0.2).`);
    process.exit(1);
  }
  const atual = versaoDoPacote();
  escrever(arg);
  console.log(`✓ ${atual} → ${arg}`);
  console.log("  package.json");
  console.log("  src/lib/version.ts");
  console.log("  installer/sgconexos.iss");
  console.log(
    "\nSe alguma variável de ambiente nasceu nesta versão, marque `desdeVersao` " +
      `em src/config/variaveis-ambiente.ts e rode \`npm run gen:env\`.`,
  );
}

main();
