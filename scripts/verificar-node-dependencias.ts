/**
 * O Node que o instalador embute atende a TODAS as dependências de produção?
 *
 *   npm run check:node
 *
 * Nasceu do incidente da 1.2.0 (16/10/2026): a atualização de dependências
 * levou o `tedious` (conexão com o SQL Server) para a versão 20, que exige
 * Node 22, e o instalador ainda embutia o Node 20. Nada acusou: o CI roda os
 * testes sem conectar ao banco, e a máquina de desenvolvimento tem Node 24. No
 * cliente, o instalador parou em "Promise.withResolvers is not a function".
 *
 * Lê a versão de `installer/montar-payload.ps1` ($nodeVer) e confere o campo
 * `engines.node` de cada pacote de produção do `package-lock.json`. Falha se
 * algum pede um Node que o pacote não tem.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";

const raiz = join(import.meta.dirname, "..");
const script = readFileSync(join(raiz, "installer", "montar-payload.ps1"), "utf8");
const achado = /\$nodeVer\s*=\s*"v?(\d+\.\d+\.\d+)"/.exec(script);
if (!achado) {
  console.error("✗ não achei $nodeVer em installer/montar-payload.ps1");
  process.exit(1);
}
const nodeDoPacote = achado[1];

const lock = JSON.parse(readFileSync(join(raiz, "package-lock.json"), "utf8")) as {
  packages: Record<
    string,
    { version?: string; dev?: boolean; devOptional?: boolean; engines?: { node?: string } }
  >;
};
const pkg = JSON.parse(readFileSync(join(raiz, "package.json"), "utf8")) as {
  engines?: { node?: string };
};

const falhas: string[] = [];
let conferidos = 0;
for (const [caminho, pacote] of Object.entries(lock.packages)) {
  if (!caminho || pacote.dev) continue; // a raiz e o que só serve ao desenvolvimento
  const faixa = pacote.engines?.node;
  if (!faixa) continue;
  conferidos++;
  if (!semver.validRange(faixa)) continue; // faixa escrita fora do padrão: não decide nada
  if (!semver.satisfies(nodeDoPacote, faixa))
    falhas.push(`${caminho.replace(/^node_modules\//, "")}@${pacote.version} pede node ${faixa}`);
}

// O `engines` do próprio sistema também tem de aceitar o Node do pacote.
const proprio = pkg.engines?.node;
if (proprio && !semver.satisfies(nodeDoPacote, proprio))
  falhas.push(`package.json pede node ${proprio}`);

if (falhas.length) {
  console.error(`✗ o instalador embute o Node ${nodeDoPacote}, mas:`);
  for (const falha of falhas) console.error(`  - ${falha}`);
  console.error("Suba $nodeVer em installer/montar-payload.ps1 (e o node-version do CI).");
  process.exit(1);
}
console.log(
  `✓ Node ${nodeDoPacote} do instalador atende às ${conferidos} dependências de produção que declaram versão.`,
);
