/**
 * Cobra que COPIAR E COLAR funcione em todo campo de cadastro.
 *
 *   npx tsx --env-file=.env scripts/verificar-colar-e2e.ts [baseUrl]
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-colar-e2e.ts http://localhost:5173`.
 *
 * Existe por causa de um defeito real: o `<input type="date">` do Chrome NÃO
 * aceita Ctrl+V — ele é um controle de três casas (dia/mês/ano), não uma caixa
 * de texto, e a colagem é ignorada em silêncio. O usuário tentou copiar o
 * início da vigência para o término, no cadastro de contrato, e não conseguiu.
 * O conserto vive no `Input` compartilhado (`src/components/ui/input.tsx`), que
 * lê o evento `paste` e escreve o valor à mão.
 *
 * ⚠️ O script NÃO tem rótulo nem id de campo escrito nele, e é de propósito:
 * ele descobre os campos da tela e decide o que colar pela CARA de cada um
 * (tipo, placeholder, maxlength). Os `verificar-*` deste projeto já falharam
 * por id renomeado sem que houvesse defeito nenhum no produto — aqui, renomear
 * um campo não quebra nada, e campo NOVO passa a ser testado sozinho.
 *
 * Cria e remove o próprio usuário — não depende de credencial de ninguém.
 */
import { chromium, type Page, type Locator } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { lerDataFlexivel } from "../src/lib/data-hora";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-colar";
const VISAO_TESTE = "vs-e2e-colar";
const SENHA = "Colar!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Colar", "colar@local", LOGIN, hash, perfil.id, new Date()],
  );
  // Sem visão aplicada a grade mostra só o ID; o teste precisa de uma coluna de
  // DATA para abrir o filtro. Uma visão temporária com ela, já aplicada.
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO_TESTE]);
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', @p1, @p2, 0, 9999, @p3)`,
    [
      VISAO_TESTE,
      "e2e colar (temporária)",
      JSON.stringify({ filters: {}, visibleCols: { id: true, dataInicioGravacao: true } }),
      LOGIN,
    ],
  );
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]);
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at)
     values (@p0, @p1, 'conexos:visao-atual:v1', @p2, sysdatetimeoffset())`,
    [`${LOGIN}:conexos:visao-atual:v1`, LOGIN, JSON.stringify(VISAO_TESTE)],
  );
}

// ─── 1. O leitor de data, sem navegador ──────────────────────────────────────

/**
 * A regra que faz a colagem funcionar é pura, então é conferida aqui mesmo —
 * barato, e falha apontando para a função em vez de para a tela.
 */
function conferirLeitorDeData() {
  console.log("\nLeitura da data colada");
  const casos: Array<[string, string | null]> = [
    ["15/01/2026", "2026-01-15"], // o que o próprio Chrome copia de um campo de data
    ["15/01/2026\r\n", "2026-01-15"], // …e ele vem com quebra de linha no fim
    ["2026-01-15", "2026-01-15"], // banco, URL, sistema externo
    ["2026-01-15T10:30:00Z", "2026-01-15"],
    ["1/2/2026", "2026-02-01"], // dia primeiro, sempre: 1º de fevereiro
    ["15-01-2026", "2026-01-15"],
    ["15.01.2026", "2026-01-15"],
    ["15/01/26", "2026-01-15"],
    ["15/01/99", "1999-01-15"],
    ["15012026", "2026-01-15"], // planilha sem formatação
    ["29/02/2024", "2024-02-29"], // ano bissexto existe
    ["29/02/2026", null], // …e 2026 não é
    ["31/02/2026", null],
    ["15/13/2026", null],
    ["abacaxi", null],
    ["R$ 1.234,56", null], // dinheiro não é data
    ["", null],
  ];
  for (const [entrada, esperado] of casos) {
    const veio = lerDataFlexivel(entrada);
    diga(
      veio === esperado,
      `${JSON.stringify(entrada).padEnd(24)} → ${veio}`,
      `esperava ${esperado}`,
    );
  }
}

// ─── 2. Varredura das telas ──────────────────────────────────────────────────

type Campo = {
  tipo: string;
  rotulo: string;
  placeholder: string;
  maxlen: number;
  step: string;
  bloqueado: boolean;
};

/**
 * Escolhe o que colar conforme a CARA do campo, e a regra para julgar o que
 * voltou.
 *
 * A pergunta que este script faz é "a colagem CHEGOU no campo?", não "o campo
 * guardou o texto letra por letra". Campo tem direito de normalizar o que
 * recebe, e isso não é defeito de colagem:
 *
 *   - truncar no `maxlength` (Código SAP corta em 10);
 *   - baixar a caixa (o login de rede é sempre minúsculo);
 *   - recusar o que não é do tipo dele (letras num campo de dinheiro).
 *
 * Por isso cada família devolve o seu próprio `confere`, em vez de um texto
 * para comparar com `===`. Um teste permanente que acusa falha no que está
 * certo é pior que teste nenhum: ninguém olha o relatório na segunda semana.
 */
function amostra(
  campo: Campo,
): { cola: string; descricao: string; confere: (v: string) => boolean } | null {
  const ph = campo.placeholder;
  const exato = (cola: string, descricao = cola) => ({
    cola,
    descricao,
    confere: (valor: string) => valor === cola,
  });

  if (campo.tipo === "date")
    return {
      cola: "15/01/2026",
      descricao: "2026-01-15",
      confere: (valor) => valor === "2026-01-15",
    };
  if (campo.tipo === "email") return exato("teste@exemplo.com");

  /**
   * ⚠️ O tipo vem ANTES do placeholder. Os percentuais e a taxa de conversão do
   * contrato são `type="number"` com placeholder "0,00" — cara de dinheiro,
   * comportamento de número. Colar "1.234,56" neles devolve 1.23456, mas
   * DIGITAR devolve o mesmo: é o separador de milhar num campo numérico, e não
   * um defeito de colagem.
   */
  if (campo.tipo === "number") {
    // `step` inteiro (ou ausente) = campo que não aceita decimal, como número
    // de capítulos. Colar "123.45" nele devolveria "123" — verdade sobre o
    // campo, mentira sobre a colagem.
    const inteiro = !campo.step || campo.step === "1" || campo.step === "any";
    return exato(inteiro ? "123" : "123.45");
  }

  if (/^0,0+$/.test(ph)) return exato("1.234,56"); // dinheiro (esse é text + máscara)
  if (/CDE\.FGH|\/IJKL/.test(ph)) return exato("12.345.678/0001-90"); // CNPJ
  if (/^\(XX\)/.test(ph)) return exato(ph.includes("XXXXX") ? "(11) 98765-4321" : "(11) 3456-7890");
  if (/Somente n[uú]meros/i.test(ph))
    return exato("1234567890123456".slice(0, campo.maxlen > 0 ? campo.maxlen : 11));

  const txt = "TEXTO-COLADO";
  const esperado = campo.maxlen > 0 ? txt.slice(0, campo.maxlen) : txt;
  return {
    cola: txt,
    descricao: `${esperado} (a caixa pode mudar)`,
    // Caixa comparada sem distinção de propósito: ver o comentário do bloco.
    confere: (valor) => valor.toLowerCase() === esperado.toLowerCase(),
  };
}

const IGNORAR = ["checkbox", "radio", "file", "hidden", "submit", "button", "search"];

async function colarEm(page: Page, el: Locator, cola: string): Promise<string> {
  await page.evaluate((texto) => navigator.clipboard.writeText(texto), cola);
  await el.scrollIntoViewIfNeeded({ timeout: 4000 });
  await el.click({ timeout: 4000 });
  await page.keyboard.press("Control+A"); // o gesto de quem vai SUBSTITUIR
  await page.keyboard.press("Control+V");
  await page.waitForTimeout(200);
  return (await el.inputValue()).trim();
}

/** Cola em cada campo visível e editável da tela em que a página estiver. */
async function varrer(page: Page, tela: string, pularBuscaGlobal = false) {
  const campos = page.locator("input:visible, textarea:visible");
  const quantidade = await campos.count();
  let testados = 0;
  for (let i = 0; i < quantidade; i++) {
    const el = campos.nth(i);
    let campo: Campo;
    try {
      campo = await el.evaluate((elemento: HTMLInputElement) => {
        // O rótulo é só para o relatório ser legível — "campo #4" não diz a
        // ninguém onde olhar. Os formulários daqui usam o componente `Field`,
        // que põe o <label> num ancestral e NÃO o liga por `for`, então a
        // busca sobe alguns níveis antes de desistir.
        let rotulo =
          (elemento.id && document.querySelector(`label[for="${elemento.id}"]`)?.textContent) ||
          elemento.getAttribute("aria-label") ||
          "";
        let no: HTMLElement | null = elemento;
        for (let salto = 0; salto < 4 && !rotulo && no; salto++) {
          no = no.parentElement;
          rotulo = no?.querySelector("label")?.textContent ?? "";
        }
        return {
          tipo: elemento.type || elemento.tagName.toLowerCase(),
          rotulo: rotulo || elemento.name || elemento.placeholder || "",
          placeholder: elemento.placeholder ?? "",
          maxlen: elemento.maxLength ?? -1,
          step: elemento.getAttribute("step") ?? "",
          bloqueado: elemento.readOnly || elemento.disabled,
        };
      });
    } catch {
      continue; // sumiu da tela entre a contagem e a leitura
    }
    if (IGNORAR.includes(campo.tipo) || campo.bloqueado) continue;
    if (pularBuscaGlobal && /Busca global/i.test(campo.placeholder)) continue;

    const amostraDoCampo = amostra(campo);
    if (!amostraDoCampo) continue;
    const nome = (campo.rotulo || `campo #${i}`).trim().replace(/\s+/g, " ").slice(0, 30);
    testados++;
    try {
      const colado = await colarEm(page, el, amostraDoCampo.cola);
      diga(
        amostraDoCampo.confere(colado),
        `${tela.padEnd(26)} [${campo.tipo.padEnd(8)}] ${nome}`,
        `colei "${amostraDoCampo.cola}" · esperava "${amostraDoCampo.descricao}" · ficou "${colado}"`,
      );
    } catch (erro) {
      diga(
        false,
        `${tela.padEnd(26)} [${campo.tipo.padEnd(8)}] ${nome}`,
        `inacessível: ${String(erro).split("\n")[0].slice(0, 70)}`,
      );
    }
  }
  if (testados === 0) {
    diga(false, `${tela.padEnd(26)} nenhum campo editável encontrado`, "a tela mudou de forma?");
  }
}

// ─── 3. Execução ─────────────────────────────────────────────────────────────

conferirLeitorDeData();

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  // `locale` pt-BR porque é como o cliente roda, e o campo numérico decide pela
  // língua do navegador se aceita vírgula decimal.
  const ctx = await browser.newContext({
    locale: "pt-BR",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForTimeout(15_000);
  console.log("");
  diga(!!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"), "login");

  // ── O caso que originou tudo ──
  console.log("\nO caso relatado: copiar o início da vigência para o término");
  await page.goto(`${BASE}/contratos/novo`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(4500);
  const datas = page.locator('input[type="date"]');
  if ((await datas.count()) < 2) {
    diga(false, "a tela de contrato tem dois campos de data", `achei ${await datas.count()}`);
  } else {
    const inicio = datas.nth(0);
    const termino = datas.nth(1);
    await inicio.fill("2026-03-10");

    /**
     * ⚠️ Não basta conferir o que ficou na área de transferência.
     *
     * O Chrome NÃO copia um campo de data sozinho: com o campo focado, a
     * seleção está vazia e o Ctrl+C leva "" — e com Ctrl+A antes, ele
     * seleciona a PÁGINA e copia "Início OPERACIONAL Cadastros…". Medido no
     * Chrome 153; quem escreve o valor certo é o `onCopy` do `Input`.
     *
     * Só que no Chromium headless que este script usa a seleção do Ctrl+A cai
     * apenas sobre o campo, e a área de transferência acaba com a data mesmo
     * SEM o conserto. Esta conferência já passou verde com o defeito presente.
     *
     * Por isso o que se cobra aqui é que o evento `copy` tenha sido IMPEDIDO —
     * é a assinatura de que o nosso código escreveu o conteúdo, e é o que deixa
     * de acontecer se alguém remover o handler.
     */
    await page.evaluate(() => {
      (window as unknown as { __copiaImpedida?: boolean }).__copiaImpedida = undefined;
      document.addEventListener(
        "copy",
        (evento) => {
          (window as unknown as { __copiaImpedida?: boolean }).__copiaImpedida =
            evento.defaultPrevented;
        },
        false,
      );
    });
    await inicio.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Control+C");
    await page.waitForTimeout(300);
    const area = (await page.evaluate(() => navigator.clipboard.readText().catch(() => ""))).trim();
    const nosso = await page.evaluate(
      () => (window as unknown as { __copiaImpedida?: boolean }).__copiaImpedida,
    );
    diga(area === "10/03/2026", `Ctrl+C no início da vigência copia ("${area}")`);
    diga(
      nosso === true,
      "quem escreveu a área de transferência foi o onCopy do Input",
      `defaultPrevented=${nosso}`,
    );

    await termino.click();
    await page.keyboard.press("Control+V");
    await page.waitForTimeout(400);
    diga(
      (await termino.inputValue()) === "2026-03-10",
      "Ctrl+V cola no término da vigência",
      `ficou "${await termino.inputValue()}"`,
    );

    diga(
      (await colarEm(page, termino, "25/12/2027")) === "2027-12-25",
      "substitui um valor já preenchido",
    );

    // Colar lixo não pode APAGAR o que já estava no campo.
    await colarEm(page, termino, "abacaxi").catch(() => "");
    diga(
      (await termino.inputValue()) === "2027-12-25",
      "colar texto inválido não apaga o valor",
      `ficou "${await termino.inputValue()}"`,
    );
  }

  // ── Formulários completos ──
  console.log("\nFormulários");
  for (const [nome, rota] of [
    ["Contrato · novo", "/contratos/novo"],
    ["Produto · novo", "/produtos/novo"],
    ["Pessoa · nova", "/cadastros/pessoas/novo"],
  ] as Array<[string, string]>) {
    await page.goto(`${BASE}${rota}`, { waitUntil: "load", timeout: 90_000 });
    await page.waitForTimeout(4000);
    await varrer(page, nome);
  }

  // ── Cadastros simples: o formulário vive num diálogo, atrás do botão "Novo" ──
  console.log("\nCadastros simples");
  for (const [nome, rota] of [
    ["Funções", "/cadastros/funcoes"],
    ["Moedas", "/cadastros/moedas"],
    ["Países", "/cadastros/paises"],
    ["Índices", "/cadastros/indices"],
    ["Orçamento", "/cadastros/orcamento"],
    ["Tipos de obra", "/cadastros/tipos-obra"],
    ["Tipos de solicitação", "/cadastros/tipos-solicitacao"],
    ["Situações de pagamento", "/cadastros/situacoes-pagamento"],
  ] as Array<[string, string]>) {
    await page.goto(`${BASE}${rota}`, { waitUntil: "load", timeout: 90_000 });
    await page.waitForTimeout(2500);
    const botao = page.getByRole("button", { name: /^(Nov[oa]|Adicionar|Incluir)/i }).first();
    if (await botao.count()) {
      await botao.click().catch(() => {});
      await page.waitForTimeout(1200);
    }
    // Com o diálogo aberto, a busca da tela fica atrás do overlay: testá-la
    // daria "inacessível" sem haver defeito.
    await varrer(page, `${nome} · diálogo`, true);
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(400);
  }

  // ── Administração ──
  // ⚠️ A tela abre na aba "Perfis": sem trocar de aba, o botão de novo usuário
  // simplesmente não existe no DOM.
  console.log("\nAdministração");
  await page.goto(`${BASE}/administracao`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(4000);
  for (const [aba, botao, nome] of [
    [/Usu.rios/i, /Nov[oa] usu/i, "Usuário · novo"],
    [/Perfis/i, /Nov[oa] perfil/i, "Perfil · novo"],
  ] as Array<[RegExp, RegExp, string]>) {
    const guia = page.getByRole("tab", { name: aba }).first();
    if (await guia.count()) {
      await guia.click().catch(() => {});
      await page.waitForTimeout(2000);
    }
    const botaoCriar = page.getByRole("button", { name: botao }).first();
    if (!(await botaoCriar.count())) {
      diga(false, `${nome.padEnd(26)} botão de criar não encontrado`, "a tela mudou de forma?");
      continue;
    }
    await botaoCriar.click().catch(() => {});
    await page.waitForTimeout(1500);
    await varrer(page, nome, true);
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(600);
  }

  // ── Grade de Conexos ──
  //
  // O filtro de data da grade é o caminho MAIS FRÁGIL, e o único que precisa da
  // rede de segurança do `Input`: ali o Ctrl+A joga a seleção para o documento e
  // o evento `paste` chega num <img> qualquer, não no campo. Se alguém remover o
  // ouvinte de documento do `Input`, é aqui que aparece.
  console.log("\nGrade de Conexos");
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(9000);
  const busca = page.locator('input[placeholder*="usca"]:visible').first();
  if (await busca.count()) {
    diga((await colarEm(page, busca, "TEXTO-COLADO")) === "TEXTO-COLADO", "busca da grade");
  }
  // Pelo id técnico, não pelo rótulo: o nome da coluna é editável (e vale para
  // todos), o id não muda.
  const colData = page.locator('th[data-col-id="dataInicioGravacao"]').first();
  if (await colData.count()) {
    await colData.hover();
    await page.waitForTimeout(400);
    const gatilho = colData.getByLabel("Filtrar").first();
    await gatilho.click({ force: true, timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1200);
    // Desde a 1.1.7 o filtro abre na LISTA de valores; o campo de data fica
    // em "Filtros de data".
    const expressoes = page.getByText("Filtros de data");
    if (await expressoes.count()) {
      await expressoes.first().click();
      await page.waitForTimeout(400);
    }
    const campo = page.locator('input[type="date"]:visible').first();
    if (await campo.count()) {
      diga((await colarEm(page, campo, "15/01/2026")) === "2026-01-15", "filtro de data da coluna");
    } else {
      diga(
        false,
        "o filtro da coluna de data expõe um campo de data",
        "não achei input[type=date]",
      );
    }
  } else {
    diga(false, "coluna de data na grade", "não achei a coluna para abrir o filtro");
  }
} finally {
  await browser.close();
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO_TESTE]).catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
