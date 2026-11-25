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
 *              regenerar. Nada é reescrito aqui: o check só lê.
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
import { join, relative } from "node:path";
import { VARIAVEIS, OBRIGATORIAS } from "../src/config/variaveis-ambiente";
import { montarTudo } from "./gerar-env";

const RAIZ = process.cwd();
const problemas: string[] = [];

function conferir(condicao: boolean, mensagem: string) {
  if (!condicao) problemas.push(mensagem);
}

/**
 * Compara ignorando quebra de linha.
 *
 * ⚠️ Com `core.autocrlf=true` — o padrão no Windows — o git deixa CRLF no disco,
 * e o gerador escreve LF. Comparar byte a byte acusaria os três arquivos como
 * desatualizados logo depois de um checkout limpo, e o aviso perderia o valor
 * por ser sempre falso.
 */
function mesmoConteudo(textoA: string, textoB: string): boolean {
  const lf = (texto: string) => texto.split("\r\n").join("\n");
  return lf(textoA) === lf(textoB);
}

// ─── 1. Os três arquivos gerados ─────────────────────────────────────────────
// Usa a MESMA função do gerador, sem escrever nada: reimplementar o formato aqui
// criaria uma segunda versão que divergiria com o tempo, e o verificador
// passaria a aprovar o que o gerador não produz. E um `check` que reescreve
// arquivos como efeito colateral confunde diff, CI e quem está olhando o
// repositório.
function conferirGerados() {
  for (const [caminho, esperado] of Object.entries(montarTudo())) {
    const rotulo = relative(RAIZ, caminho).split("\\").join("/");
    if (!existsSync(caminho)) {
      problemas.push(`${rotulo} não existe. Rode \`npm run gen:env\`.`);
      continue;
    }
    if (!mesmoConteudo(readFileSync(caminho, "utf8"), esperado)) {
      problemas.push(
        `${rotulo} está DESATUALIZADO em relação a variaveis-ambiente.ts. ` +
          `Rode \`npm run gen:env\` e comite.`,
      );
    }
  }
}

// ─── 2. start-server.mjs: as obrigatórias ────────────────────────────────────
function conferirStartServer() {
  const arq = join(RAIZ, "start-server.mjs");
  if (!existsSync(arq)) {
    problemas.push("start-server.mjs não encontrado.");
    return;
  }
  const txt = readFileSync(arq, "utf8");
  const declaracao = txt.match(/const\s+CONFIG_OBRIGATORIA\s*=\s*\[([^\]]*)\]/);
  if (!declaracao) {
    problemas.push("start-server.mjs: não achei `CONFIG_OBRIGATORIA` — o formato mudou?");
    return;
  }
  const declaradas = [...declaracao[1].matchAll(/"([^"]+)"|'([^']+)'/g)].map(
    (achado) => achado[1] ?? achado[2],
  );

  const faltando = OBRIGATORIAS.filter((nome) => !declaradas.includes(nome));
  const sobrando = declaradas.filter((nome) => !OBRIGATORIAS.includes(nome));

  for (const nome of faltando)
    problemas.push(
      `start-server.mjs: ${nome} está marcada como obrigatória na fonte, mas não está ` +
        `em CONFIG_OBRIGATORIA — o serviço subiria sem ela e falharia depois.`,
    );
  for (const nome of sobrando)
    problemas.push(
      `start-server.mjs: CONFIG_OBRIGATORIA exige ${nome}, que não está marcada como ` +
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
  const nomes = new Set(VARIAVEIS.map((variavel) => variavel.nome));
  for (const chave of [...txt.matchAll(/\$cfg\["([A-Z_]+)"\]/g)].map((achado) => achado[1])) {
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
  // Fim da função: o primeiro `end;` no começo de linha depois dela.
  const fim = inicio === -1 ? -1 : txt.indexOf("\nend;", inicio);
  if (inicio === -1 || fim === -1) {
    problemas.push("sgconexos.iss: não achei `MontarEnv` — o formato mudou?");
    return;
  }
  const corpo = txt.slice(inicio, fim);

  for (const variavel of VARIAVEIS.filter((candidata) =>
    candidata.destinos.includes("assistente"),
  )) {
    conferir(
      corpo.includes(`'${variavel.nome}=`),
      `sgconexos.iss / MontarEnv: ${variavel.nome} está marcada como escrita pelo assistente, ` +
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
  for (const problema of problemas) console.error(`  • ${problema}`);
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
