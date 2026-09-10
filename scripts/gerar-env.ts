/**
 * Gera os arquivos derivados de `src/config/variaveis-ambiente.ts`.
 *
 *   npm run gen:env
 *
 * Produz três arquivos, todos marcados como GERADOS:
 *
 *   .env.example                     referência do repositório
 *   installer/manual/env.modelo      modelo do kit de instalação manual
 *   installer/env-complementar.iss   lista que o setup.exe acrescenta ao
 *                                    atualizar (incluída pelo sgconexos.iss)
 *
 * Os outros dois lugares que conhecem variáveis — `CONFIG_OBRIGATORIA` no
 * `start-server.mjs` e o `1-instalar-app.ps1` do kit manual — NÃO são gerados:
 * são código com lógica em volta, e gerar dentro deles daria mais confusão do
 * que segurança. O `check:env` confere que continuam de acordo com esta lista.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GRUPOS,
  VARIAVEIS,
  COMPLEMENTARES,
  variaveisDoGrupo,
  type GrupoVariavel,
  type VariavelAmbiente,
  type DestinoVariavel,
} from "../src/config/variaveis-ambiente";

const RAIZ = process.cwd();

export const CAMINHOS = {
  exemplo: join(RAIZ, ".env.example"),
  modelo: join(RAIZ, "installer", "manual", "env.modelo"),
  complementar: join(RAIZ, "installer", "env-complementar.iss"),
};

const AVISO = [
  "⚠️ ARQUIVO GERADO. Não edite à mão.",
  "   Fonte:    src/config/variaveis-ambiente.ts",
  "   Gerar:    npm run gen:env",
  "   Conferir: npm run check:env",
];

/** Uma variável como linhas de arquivo `.env`. */
function linhasDaVariavel(v: VariavelAmbiente, destino: DestinoVariavel | "exemplo"): string[] {
  if (destino !== "exemplo" && !v.destinos.includes(destino)) return [];

  const out: string[] = [];
  out.push(`# ${v.descricao}`);
  for (const d of v.detalhe ?? []) out.push(`# ${d}`);

  const valor = v.padrao ?? v.exemplo ?? "";
  const linha = `${v.nome}=${valor}`;
  out.push(v.comentada ? `# ${linha}` : linha);
  return out;
}

function montarArquivoEnv(cabecalho: string[], destino: DestinoVariavel | "exemplo"): string {
  const out: string[] = [];
  const regua = "─".repeat(76);

  out.push(`# ${regua}`);
  for (const l of cabecalho) out.push(`# ${l}`);
  out.push("#");
  for (const l of AVISO) out.push(`# ${l}`);
  out.push(`# ${regua}`);

  for (const g of Object.keys(GRUPOS) as GrupoVariavel[]) {
    const doGrupo = variaveisDoGrupo(g).filter(
      (v) => destino === "exemplo" || v.destinos.includes(destino),
    );
    if (doGrupo.length === 0) continue;

    out.push("");
    out.push(`# ─── ${GRUPOS[g]} ${"─".repeat(Math.max(3, 72 - GRUPOS[g].length))}`);
    for (const v of doGrupo) {
      out.push(...linhasDaVariavel(v, destino));
    }
  }
  out.push("");
  return out.join("\n");
}

/**
 * Lista que o instalador acrescenta ao `.env` existente numa atualização.
 *
 * Sai como `.iss` incluído em vez de ser digitada no `sgconexos.iss`: era
 * justamente essa lista que dependia de alguém lembrar de editá-la, e ela é a
 * única coisa que faz a variável chegar em quem ATUALIZA (quem instala do zero
 * recebe tudo pelo assistente).
 */
function montarComplementarIss(): string {
  const out: string[] = [];
  out.push("{ " + "=".repeat(74));
  for (const l of AVISO) out.push("  " + l);
  out.push("");
  out.push("  Chaves que o instalador ACRESCENTA ao .env existente quando faltarem.");
  out.push("  Chave que já está no arquivo nunca é tocada, nem para corrigir o valor:");
  out.push("  se está diferente do padrão, alguém quis assim.");
  out.push("  " + "=".repeat(74) + " }");
  out.push("");
  out.push("procedure ChavesNovasDoEnv(var Novas: String);");
  out.push("begin");
  if (COMPLEMENTARES.length === 0) {
    out.push("  { Nenhuma variável nova nesta versão. }");
  }
  for (const v of COMPLEMENTARES) {
    const valor = v.padrao ?? v.exemplo ?? "";
    out.push(`  { ${v.nome} — desde a versão ${v.desdeVersao}. ${v.descricao} }`);
    out.push(`  if not EnvTemChave('${v.nome}') then`);
    out.push(`    Novas := Novas + '${v.nome}=${valor}' + #13#10;`);
  }
  out.push("end;");
  out.push("");
  return out.join("\r\n");
}

function main() {
  writeFileSync(
    CAMINHOS.exemplo,
    montarArquivoEnv(
      [
        "SGConexos — variáveis de ambiente (referência de desenvolvimento)",
        "",
        "Copie para `.env` e ajuste. Este arquivo lista TODAS as variáveis, inclusive",
        "as de ajuste fino que não aparecem nos modelos de instalação.",
      ],
      "exemplo",
    ),
    "utf8",
  );

  writeFileSync(
    CAMINHOS.modelo,
    montarArquivoEnv(
      [
        "SGConexos — configuração da instalação",
        "",
        "Renomeie este arquivo para  .env  (com o ponto na frente, sem extensão) e",
        "coloque-o na pasta da aplicação, ao lado de start-server.mjs.",
        "",
        "⚠️ Este arquivo contém a SENHA do banco. Restrinja o acesso à pasta a",
        "   Administradores e à conta que roda o serviço; não o versione nem o",
        "   envie por e-mail.",
        "",
        "O serviço RECUSA subir se faltar SQLSERVER_DATABASE, SQLSERVER_USER ou",
        "SQLSERVER_PASSWORD — a mensagem aparece em logs\\servico-err.log.",
      ],
      "modelo-manual",
    ),
    "utf8",
  );

  writeFileSync(CAMINHOS.complementar, montarComplementarIss(), "utf8");

  console.log(`✓ .env.example                    (${VARIAVEIS.length} variáveis)`);
  console.log(
    `✓ installer/manual/env.modelo     (${VARIAVEIS.filter((v) => v.destinos.includes("modelo-manual")).length} variáveis)`,
  );
  console.log(
    `✓ installer/env-complementar.iss  (${COMPLEMENTARES.length} acrescentada(s) na atualização)`,
  );
}

main();
