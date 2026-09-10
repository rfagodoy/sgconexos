/**
 * Confere que tudo que sabe das variáveis de ambiente está de acordo com
 * `src/config/variaveis-ambiente.ts`.
 *
 *   npm run check:env
 *
 * Duas classes de verificação:
 *
 *   GERADOS  — `.env.example`, `env.modelo` e `env-complementar.iss` têm de ser
 *              idênticos ao que `gen:env` produziria agora. Difere = alguém
 *              editou o arquivo gerado à mão, ou mexeu na fonte e esqueceu de
 *              regenerar.
 *
 *   ESCRITOS À MÃO — `CONFIG_OBRIGATORIA` no `start-server.mjs`, o
 *              `1-instalar-app.ps1` do kit manual e o `MontarEnv` do
 *              `sgconexos.iss` são código com lógica em volta; gerar dentro
 *              deles daria mais confusão do que segurança. Aqui só se confere
 *              que continuam citando as mesmas variáveis.
 *
 * Sai com código 1 quando algo diverge, para travar o CI e a publicação.
 */
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { VARIAVEIS, OBRIGATORIAS } from "../src/config/variaveis-ambiente";

const RAIZ = process.cwd();
const problemas: string[] = [];

function conferir(condicao: boolean, mensagem: string) {
  if (!condicao) problemas.push(mensagem);
}

// ─── 1. Os três arquivos gerados ─────────────────────────────────────────────
// Regenera num diretório temporário e compara, em vez de reimplementar o
// formato aqui: duas implementações do mesmo formato divergiriam com o tempo, e
// o verificador passaria a aprovar o que o gerador não produz.
function conferirGerados() {
  const alvos = [
    { caminho: join(RAIZ, ".env.example"), rotulo: ".env.example" },
    {
      caminho: join(RAIZ, "installer", "manual", "env.modelo"),
      rotulo: "installer/manual/env.modelo",
    },
    {
      caminho: join(RAIZ, "installer", "env-complementar.iss"),
      rotulo: "installer/env-complementar.iss",
    },
  ];

  const antes = alvos.map((a) => (existsSync(a.caminho) ? readFileSync(a.caminho, "utf8") : null));

  execFileSync("npx", ["tsx", join("scripts", "gerar-env.ts")], {
    cwd: RAIZ,
    stdio: "pipe",
    shell: process.platform === "win32",
  });

  alvos.forEach((a, i) => {
    const depois = existsSync(a.caminho) ? readFileSync(a.caminho, "utf8") : null;
    if (antes[i] === null) {
      problemas.push(`${a.rotulo} não existia — foi gerado agora. Confira e comite.`);
    } else if (antes[i] !== depois) {
      problemas.push(
        `${a.rotulo} estava DESATUALIZADO em relação a variaveis-ambiente.ts ` +
          `(foi regenerado agora; confira o diff e comite).`,
      );
    }
  });
}

// ─── 2. start-server.mjs: as obrigatórias ────────────────────────────────────
function conferirStartServer() {
  const arq = join(RAIZ, "start-server.mjs");
  if (!existsSync(arq)) {
    problemas.push("start-server.mjs não encontrado.");
    return;
  }
  const txt = readFileSync(arq, "utf8");
  const m = txt.match(/const\s+CONFIG_OBRIGATORIA\s*=\s*\[([^\]]*)\]/);
  if (!m) {
    problemas.push("start-server.mjs: não achei `CONFIG_OBRIGATORIA` — o formato mudou?");
    return;
  }
  const declaradas = [...m[1].matchAll(/"([^"]+)"|'([^']+)'/g)].map((x) => x[1] ?? x[2]);

  const faltando = OBRIGATORIAS.filter((n) => !declaradas.includes(n));
  const sobrando = declaradas.filter((n) => !OBRIGATORIAS.includes(n));

  for (const n of faltando)
    problemas.push(
      `start-server.mjs: ${n} está marcada como obrigatória na fonte, mas não está ` +
        `em CONFIG_OBRIGATORIA — o serviço subiria sem ela e falharia depois.`,
    );
  for (const n of sobrando)
    problemas.push(
      `start-server.mjs: CONFIG_OBRIGATORIA exige ${n}, que não está marcada como ` +
        `obrigatória na fonte. Uma das duas está errada.`,
    );
}

// ─── 3. Kit manual: PORT e HEAP_MB ───────────────────────────────────────────
// O script lê essas duas do `.env` para montar o serviço. Se alguma sumir da
// fonte, ele passa a ler uma chave que não existe mais — em silêncio.
function conferirKitManual() {
  const arq = join(RAIZ, "installer", "manual", "scripts", "1-instalar-app.ps1");
  if (!existsSync(arq)) return; // o kit pode não estar montado
  const txt = readFileSync(arq, "utf8");
  const nomes = new Set(VARIAVEIS.map((v) => v.nome));
  for (const chave of [...txt.matchAll(/\$cfg\["([A-Z_]+)"\]/g)].map((m) => m[1])) {
    conferir(
      nomes.has(chave),
      `1-instalar-app.ps1 lê ${chave} do .env, mas essa variável não existe em ` +
        `variaveis-ambiente.ts.`,
    );
  }
}

// ─── 4. sgconexos.iss: o assistente escreve o que promete ────────────────────
function conferirAssistente() {
  const arq = join(RAIZ, "installer", "sgconexos.iss");
  if (!existsSync(arq)) return;
  const txt = readFileSync(arq, "utf8");

  const inicio = txt.indexOf("function MontarEnv");
  const fim = txt.indexOf("procedure ProtegerEnv");
  if (inicio === -1 || fim === -1) {
    problemas.push("sgconexos.iss: não achei `MontarEnv` — o formato mudou?");
    return;
  }
  const corpo = txt.slice(inicio, fim);

  for (const v of VARIAVEIS.filter((x) => x.destinos.includes("assistente"))) {
    conferir(
      corpo.includes(`'${v.nome}=`),
      `sgconexos.iss / MontarEnv: ${v.nome} está marcada como escrita pelo assistente, ` +
        `mas não é gravada lá — quem instalar do zero fica sem ela.`,
    );
  }

  conferir(
    txt.includes('#include "env-complementar.iss"'),
    "sgconexos.iss não inclui env-complementar.iss — as variáveis novas não " +
      "chegariam em quem atualiza.",
  );
}

// ─── main ────────────────────────────────────────────────────────────────────
conferirGerados();
conferirStartServer();
conferirKitManual();
conferirAssistente();

if (problemas.length > 0) {
  console.error("\n✗ Variáveis de ambiente fora de sincronia:\n");
  for (const p of problemas) console.error(`  • ${p}`);
  console.error(
    `\nA fonte é src/config/variaveis-ambiente.ts. Depois de mexer nela, rode ` +
      `\`npm run gen:env\`.\n`,
  );
  process.exit(1);
}

console.log(
  `✓ variáveis de ambiente em dia (${VARIAVEIS.length} declaradas, ` +
    `${OBRIGATORIAS.length} obrigatórias).`,
);
