# Padrão de desenvolvimento

> Extraído do Sistema de Gestão de Conexos, versão 1.4.34 (novembro de 2026), depois de varredura de vulnerabilidades, três rodadas de teste de invasão e uma revisão dirigida.
> Serve de referência para projetos novos.

## Como ler este documento

- Cada prática tem três partes: **a regra**, escrita para valer em qualquer sistema; **o porquê**; e **um exemplo** tirado do código real, com o caminho do arquivo.
- Os caminhos são relativos à raiz do repositório do sistema de referência. Os exemplos estão em TypeScript, Node.js e SQL Server, que é a stack dele; a regra vale para outras.
- Trechos de código foram encurtados. Onde algo foi cortado há `// …`.
- Cada capítulo termina com **Recomendações de melhoria**: o que o sistema de referência **não** faz, ou faz pela metade. Tudo o que está fora desse bloco existe no código.
- Nenhuma senha, chave, hash ou endereço de conexão aparece aqui. Onde o exemplo toca num segredo, só o local é citado.

Os outros dois documentos desta pasta derivam deste: `CHECKLIST-DE-QUALIDADE.md` (para conferir um sistema antes da produção) e `CLAUDE-MODELO.md` (regras para o Claude Code em projetos novos).

## Sumário

1. Arquitetura e organização
2. Segurança
3. Banco de dados
4. Logs, auditoria e monitoramento
5. Qualidade de código
6. Testes
7. Dependências
8. Configuração e deploy
9. Front-end e experiência de uso
10. LGPD e privacidade
11. Desempenho
12. Documentação

---

## 1. Arquitetura e organização

### 1.1 Organizar por domínio, não por tipo técnico

**Regra.** As pastas seguem os assuntos do negócio. Dentro de cada assunto ficam as funções do servidor, as regras, os tipos e os testes daquele assunto.

**Por quê.** Quem vai mexer num cadastro encontra tudo no mesmo lugar, e uma mudança num assunto não espalha alterações pelo projeto.

**Exemplo.** Estrutura de `src/`:

```
src/
  routes/        uma rota por arquivo; `_app.*` é a área autenticada
  components/
    ui/          componentes genéricos (botão, diálogo, tabela)
    <domínio>/   telas e formulários de cada assunto
  lib/
    auth/        sessão, permissões, login
    admin/       usuários, perfis, configurações
    <domínio>/   actions, regras, schema e testes de cada assunto
    validacao/   validação compartilhada entre tela e servidor
    historico/   trilha de auditoria
  db/            cliente do banco, init.sql, migrations/
  config/        fonte única das variáveis de ambiente
scripts/         verificações, geradores e roteiros de teste
installer/       instalador, rotina de backup, verificação pós-instalação
docs/            guia de instalação, notas de versão, evidências
```

### 1.2 Separar o código de servidor do código da tela, e conferir no build

**Regra.** Código que fala com o banco, lê segredo ou contém texto de consulta fica em módulo só de servidor. O arquivo que a tela importa para chamar o servidor carrega esse módulo de forma tardia, dentro da função. Uma verificação automática reprova o build se algo de servidor aparecer no pacote do navegador.

**Por quê.** Em frameworks que compartilham arquivos entre os dois lados, tudo o que está fora de uma função de servidor vai para o navegador: consultas, nomes de tabela, lógica interna. É fácil reintroduzir o problema sem perceber, por isso a conferência é automática.

**Exemplo.** Convenção de sufixos: `*-actions.ts` é a ponte (lido pelos dois lados) e `*-servidor.ts` é só de servidor.

```ts
// src/lib/conexos/import-actions.ts — dentro do handler
const { receberPlanilha } = await import("./import-servidor");
```

O aviso fica escrito no topo do módulo de servidor (`src/lib/conexos/import-servidor.ts`):

```ts
/**
 * ⚠️ Não importe este arquivo de um componente nem do topo de um
 * `*-actions.ts`: é o que o faria voltar para o pacote da tela.
 */
```

A conferência é `scripts/verificar-pacote-da-tela.ts` (`npm run build && npm run check:pacote`, no CI): lê `dist/client` e reprova se achar texto de SQL, o nome do driver do banco, nomes de variáveis de segredo ou o formato de um hash de senha.

### 1.3 Regra de negócio em módulo puro, usada pela tela e pelo servidor

**Regra.** Validações e cálculos ficam em funções puras, sem banco e sem tela, com o teste no arquivo ao lado. O formulário e o servidor importam a mesma função.

**Por quê.** Duas implementações da mesma regra divergem com o tempo, e a diferença vira falha de segurança: a tela recusa, o servidor aceita. Função pura também é a mais barata de testar.

**Exemplo.** `src/lib/pessoas/regras.ts` com `src/lib/pessoas/regras.test.ts`; o formulário (`src/components/pessoas/pessoa-form.tsx`) e a gravação no servidor usam a mesma regra. O cabeçalho do arquivo declara a intenção:

```ts
/**
 * Validação de uma gravação de Pessoa pelos campos ALTERADOS (1.4.31) — puro,
 * serve ao formulário e ao servidor.
 */
```

### 1.4 Fonte única para o que aparece em mais de um lugar

**Regra.** Quando o mesmo dado precisa existir em vários arquivos (versão, variáveis de ambiente, cadastros padrão), um arquivo é a fonte, os outros são gerados, e um verificador reprova a entrega se algum sair de sincronia.

**Por quê.** Lugares mantidos à mão divergem, e o sintoma aparece longe da causa: na instalação de um cliente, numa atualização, numa tela pouco usada.

**Exemplo.** A versão tem uma fonte (`package.json`) e dois derivados, com um comando para subir e outro para conferir (`scripts/versao.ts`):

```
npm run versao 1.0.2     sobe a versão em todos os lugares
npm run check:versao     confere que estão iguais
```

O mesmo desenho vale para as variáveis de ambiente: `src/config/variaveis-ambiente.ts` é a fonte, `npm run gen:env` gera o `.env.example` e os modelos do instalador, e `npm run check:env` confere no CI.

### 1.5 Uma porta única para cada preocupação transversal

**Regra.** Acesso ao banco, conferência de permissão, registro de erros e avisos na tela passam cada um por um único módulo. Onde for possível, o lint proíbe o atalho.

**Por quê.** Com uma porta só, a regra é aplicada em todo lugar e pode ser corrigida num ponto. Com várias, sempre sobra um caminho esquecido.

**Exemplo.**

| Preocupação | Porta única |
|---|---|
| Consultas ao banco | `src/db/client.ts` (`query`, `execute`, `withTransaction`) |
| Nome de tabela ou coluna no texto do SQL | `src/db/identificador.ts` |
| Permissão | `src/lib/auth/sessao.ts` (`exigirPermissao` e variantes) |
| Registro de erro inesperado | middleware em `src/start.ts` |
| Aviso na tela | `src/lib/toast.ts` (o ESLint recusa importar a biblioteca direto) |

### 1.6 Convenções de nomes escritas e aplicadas

**Regra.** Sufixos de arquivo dizem o papel do módulo; objetos do banco têm prefixo por tipo; identificadores têm nome legível.

**Por quê.** O nome passa a carregar informação que hoje só existe na cabeça de quem escreveu, e a conferência automática fica possível.

**Exemplo.**

- Arquivos: `-actions` (funções de servidor), `-servidor` (só servidor), `-tipos`, `.test.ts`, `regras.ts`, `schema.ts`.
- Banco: `pk_`, `fk_`, `df_`, `ck_`, `uq_` nas restrições; tabelas e colunas em `snake_case`.
- Código: identificador com pelo menos duas letras (`eslint.config.js`):

```js
"id-length": ["error", { min: 2, exceptions: ["i", "j", "_"], properties: "never" }],
```

### Recomendações de melhoria (arquitetura)

- **Proibir por lint a importação de módulo de servidor a partir de componente.** Hoje a proteção é o comentário e a conferência do build.
- **Um idioma só para os nomes.** O sistema mistura português (`sessao`, `regras`) e inglês (`managed_users`, `store.ts`), e os índices têm dois padrões (`*_idx` e `ix_*`).
- **Limite de tamanho por arquivo.** Há arquivos de tela com mais de 3 mil linhas (`src/routes/_app.conexos.tsx`, `src/components/conexos/data-table.tsx`).
- **Registro de decisões de arquitetura** (um arquivo curto por decisão). Hoje as decisões estão espalhadas em comentários e notas de versão.

---

## 2. Segurança

### 2.1 Senhas: hash lento, e a mesma resposta para qualquer falha de login

**Regra.** Senha é guardada só como hash de algoritmo lento com sal (bcrypt, scrypt ou Argon2). O login compara sempre, mesmo quando o usuário não existe, e devolve a mesma mensagem para "não existe" e "senha errada".

**Por quê.** Hash rápido é quebrado em massa quando o banco vaza. Mensagem ou tempo de resposta diferentes revelam quais logins são válidos.

**Exemplo.** `src/lib/admin/user-actions.ts`, com bcrypt de custo 12:

```ts
// Compara SEMPRE (mesmo sem usuário, contra o hash descartável) e devolve a
// MESMA mensagem para "login não existe" e "senha errada": sem isso, a
// resposta e o tempo denunciariam quais logins são válidos.
const senhaConfere = await bcrypt.compare(data.password, user?.passwordHash ?? HASH_DUMMY);
if (!user || !senhaConfere) {
  registrarFalhaDoIp(ip);
  await registrarFalhaLogin(login);
  recusar(403, "Usuário ou senha inválidos.");
}
```

### 2.2 Limite de tentativas em duas camadas

**Regra.** Contar falhas por conta (gravado no banco, para sobreviver a reinício) e por endereço de origem. O endereço informado por cabeçalho de proxy só é aceito quando a conexão vem do próprio servidor.

**Por quê.** O limite por conta barra a adivinhação de uma senha; o limite por origem barra quem testa muitas contas. Cabeçalho aceito de qualquer um seria forjado para escapar do limite.

**Exemplo.** `src/lib/auth/bloqueio-login.ts` (5 falhas em 15 minutos bloqueiam por 15 minutos; a contagem vale também para login que não existe) e `src/lib/auth/limite-por-ip.ts`:

```ts
export function ipDoCliente(): string {
  const direto = getRequestIP() ?? "";
  const encaminhado = getRequestHeader("x-forwarded-for");
  if (LOCAIS.has(direto) && encaminhado) {
    // … usa o último endereço da lista, posto pelo proxy local
  }
  return direto;
}
```

### 2.3 Senha provisória obriga a troca, e o servidor é quem impõe

**Regra.** Senha inicial e senha definida por um administrador valem só para o primeiro acesso. Enquanto a troca não acontece, o servidor recusa todas as outras operações.

**Por quê.** Uma senha que outra pessoa conhece não é segredo. Se só a tela redirecionar para a troca, uma chamada direta ao servidor ignora a regra.

**Exemplo.** `exigirSessao`, em `src/lib/auth/sessao.ts`, recusa com 403 quem tem a marca de troca obrigatória; a senha gerada pelo servidor nasce com a marca (`src/lib/admin/usuario-servidor.ts`).

### 2.4 Sessão: token aleatório, só o hash no banco, conferida a cada requisição

**Regra.**
- O identificador da sessão é um valor aleatório longo, gerado por fonte criptográfica.
- O banco guarda só o hash dele.
- O cookie é `HttpOnly`, `SameSite` e `Secure` em HTTPS.
- A sessão tem validade curta e é conferida no banco a cada requisição.
- Inativar o usuário ou trocar a senha derruba as sessões abertas.

**Por quê.** Quem ler a tabela de sessões não consegue se passar por ninguém. Conferir a cada requisição faz a inativação e a mudança de perfil valerem na hora, o que um token autossuficiente (JWT sem lista de revogação) não permite.

**Exemplo.** `src/lib/auth/sessao.ts`:

```ts
export async function criarSessao(userId: string): Promise<void> {
  const token = randomBytes(64).toString("base64url");
  const expira = new Date(Date.now() + DURACAO_MS);

  await execute(`insert into sessions (token, user_id, expira_em) values (@p0, @p1, @p2)`, [
    hashDoToken(token),
    userId,
    expira,
  ]);

  setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: getRequestProtocol() === "https",
    path: "/",
    maxAge: Math.floor(DURACAO_MS / 1000),
  });
}
```

### 2.5 Autorização: negar por padrão, e provar isso automaticamente

**Regra.**
- Toda função do servidor declara, na primeira linha, a permissão que exige.
- Uma função pública também declara que é pública.
- Uma verificação no CI reprova a função que não declarar nada.
- A sessão é exigida antes de a entrada ser lida, exceto numa lista explícita de funções públicas.

**Por quê.** Corrigir as funções que existem não basta: o risco é a próxima função, escrita meses depois, nascer aberta. A verificação obriga a decisão a ser tomada e a ficar escrita.

**Exemplo.** A guarda (`src/lib/auth/sessao.ts`):

```ts
export async function exigirPermissao(...permissoes: Permissao[]): Promise<Sessao> {
  const sessao = await exigirSessao();
  const tem = permissoes.some((permissao) => sessao.permissoes.has(permissao));
  if (!tem) recusar(403, `Sem permissão para esta operação (requer ${permissoes.join(" ou ")}).`);
  // …
  return sessao;
}
```

A declaração de "pública de propósito" é uma função vazia, `rotaPublica()`, só para o verificador enxergar. O verificador é `scripts/verificar-autorizacao.ts` (`npm run check:autorizacao`, no CI), e ele próprio explica o objetivo:

```ts
/**
 * Este verificador é a rede. Ele reprova se algum server function não declarar
 * explicitamente o que exige. Não é análise semântica: é a exigência de que a
 * decisão tenha sido TOMADA e esteja escrita, inclusive quando a decisão é
 * "esta é pública" (`rotaPublica()`).
 */
```

A sessão antes da entrada fica num middleware global (`src/start.ts`), e a lista das públicas em `src/lib/auth/funcoes-publicas.ts`, conferida por teste. Uma função pública nova que não entre na lista fica recusada: a falha é para o lado fechado.

### 2.6 O servidor aplica as mesmas regras que a tela

**Regra.** O servidor não confia no que a tela mandou. Ele aceita só os campos que aquela operação pode alterar (lista branca) e valida cada valor com a mesma regra do formulário.

**Por quê.** Qualquer usuário autenticado pode chamar o servidor por fora da tela. Sem lista branca, um pedido montado à mão grava campos que a tela nem mostra.

**Exemplo.** `src/lib/validacao/servidor.ts`:

```ts
/** Recusa 400 os campos do pedido fora da lista branca. */
export function exigirSoCampos(
  patch: object,
  permitidos: ReadonlyArray<string>,
  onde: string,
): void {
  const fora = Object.keys(patch).filter((campo) => !permitidos.includes(campo));
  if (fora.length) {
    throw new ErroHttp(400, `${onde}: campo(s) não editável(is) por aqui: ${fora.join(", ")}.`);
  }
}
```

A prova de que isso funciona é um roteiro que chama o servidor diretamente com dados que a tela não manda e confere a recusa e o banco intacto (`scripts/provar-validacao-servidor.ts`, capítulo 6).

### 2.7 Ninguém concede o que não tem

**Regra.**
- Quem administra usuários e perfis só concede permissões que ele mesmo possui, e não altera alguém mais poderoso.
- O perfil de sistema não pode ser alterado nem excluído.
- O sistema nunca fica sem um administrador ativo.
- Ninguém amplia o próprio perfil.

**Por quê.** Sem essas regras, a permissão de "gerenciar usuários" equivale a todas as outras: basta criar um perfil com tudo e atribuí-lo a si mesmo.

**Exemplo.** `src/lib/admin/regras-administracao.ts` (função pura, com teste):

```ts
/** As permissões de `pedidas` que o autor NÃO tem, na ordem recebida. */
export function permissoesQueFaltam(
  autor: ReadonlySet<string>,
  pedidas: Iterable<string>,
): string[] {
  return [...new Set(pedidas)].filter((permissao) => !autor.has(permissao));
}
```

As guardas do último administrador são lidas dentro da transação, com as linhas travadas (`src/lib/admin/guarda-admin.ts`), para duas operações simultâneas não passarem juntas.

### 2.8 O alvo da operação vem da sessão, não do pedido (IDOR)

**Regra.** Em operações sobre "o próprio usuário" (trocar senha, preferências, perfil), o identificador sai da sessão. Onde o pedido precisa informar um identificador, o servidor confere se aquele usuário pode agir sobre aquele registro.

**Por quê.** Trocar o identificador no pedido é o ataque mais simples que existe, e funciona sempre que o servidor acredita nele.

**Exemplo.** A troca de senha em `src/lib/admin/user-actions.ts` usa o usuário da sessão; as preferências (`src/lib/preferences/actions.ts`) são gravadas pela chave do login da sessão.

### 2.9 Injeção de SQL: valores por parâmetro, nomes por uma porta única

**Regra.** Todo valor chega ao banco como parâmetro. Nome de tabela ou de coluna, que não pode ser parâmetro, passa por uma função única que aceita só o formato de um identificador e, quando há lista, só os nomes dela.

**Por quê.** Concatenar valor no texto da consulta é a origem da injeção de SQL. A porta única para identificadores cobre o caso que o parâmetro não resolve: ordenação, filtros e colunas escolhidas pelo usuário.

**Exemplo.** Valores (`src/db/client.ts`):

```ts
// Convenção de bind parameters: as queries usam placeholders @p0, @p1, … e
// recebem os operandos por array posicional. NUNCA concatene entrada do
// usuário no texto SQL — todo operando vai por parâmetro.
```

Identificadores (`src/db/identificador.ts`):

```ts
const FORMATO = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function identificadorSql(nome: string, permitidos?: readonly string[]): string {
  if (!FORMATO.test(nome)) throw new Error(`Identificador SQL inválido: ${JSON.stringify(nome)}`);
  if (permitidos && !permitidos.includes(nome))
    throw new Error(`Identificador SQL fora da lista permitida: ${JSON.stringify(nome)}`);
  return nome;
}
```

### 2.10 XSS: nada de HTML montado à mão, e CSP com código por requisição

**Regra.** O conteúdo vindo de usuário é sempre inserido como texto pelo framework. A política de segurança de conteúdo (CSP) não libera script embutido: cada página recebe um código aleatório (nonce) e só o script com esse código roda.

**Por quê.** A CSP é a segunda barreira: mesmo que um texto malicioso chegue à página, o navegador não o executa.

**Exemplo.** `src/lib/csp-nonce.ts`:

```ts
export function cspComNonce(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    // …
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}
```

O sistema tem um único `dangerouslySetInnerHTML`, com um script constante e o nonce (`src/routes/__root.tsx`). E-mails gerados pelo servidor escapam o HTML (`src/lib/admin/email-actions.ts`).

### 2.11 CSRF: cookie `SameSite` mais conferência de origem

**Regra.** Além do `SameSite` do cookie, o servidor recusa toda requisição de gravação cuja origem não seja o próprio sistema, antes de chegar a qualquer função.

**Por quê.** São duas defesas independentes: se uma for enfraquecida por configuração ou por navegador antigo, a outra continua valendo.

**Exemplo.** `src/lib/origem.ts`:

```ts
export function motivoDeRecusaDeOrigem(metodo: string, cabecalhos: Headers): string | null {
  if (METODOS_DE_LEITURA.has(metodo.toUpperCase())) return null;

  const site = cabecalhos.get("sec-fetch-site")?.toLowerCase();
  if (site) {
    if (site === "same-origin" || site === "none") return null;
    return `Sec-Fetch-Site: ${site}`;
  }

  const origem = cabecalhos.get("origin");
  if (!origem) return null;
  const hostDaOrigem = hostDe(origem);
  if (hostDaOrigem && hostsDoSistema(cabecalhos).includes(hostDaOrigem)) return null;
  return `Origin: ${origem}`;
}
```

### 2.12 Cabeçalhos de segurança em toda resposta, e só os métodos HTTP usados

**Regra.** Toda resposta sai com CSP, proteção contra enquadramento, `nosniff`, política de referência, política de recursos entre origens e HSTS quando em HTTPS. Métodos HTTP que o sistema não usa recebem recusa imediata.

**Por quê.** Os cabeçalhos custam uma função e fecham classes inteiras de ataque no navegador. Método não previsto que chega ao framework tem comportamento imprevisível.

**Exemplo.** `start-server.mjs`:

```js
function cabecalhosDeSeguranca(req, res) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  // … HSTS só quando a requisição chegou por HTTPS
}

const METODOS_ACEITOS = new Set(["GET", "HEAD", "POST", "OPTIONS"]);
```

### 2.13 CORS: não habilitar sem necessidade

**Regra.** Um sistema servido de uma origem só não envia cabeçalhos de CORS. Se outro site precisar chamar o sistema, a liberação é por lista de origens, nunca com curinga junto de credenciais.

**Por quê.** A ausência de CORS já é a política mais restrita: o navegador bloqueia leituras de outras origens.

**Exemplo.** O sistema de referência não tem nenhuma configuração de CORS; a restrição é reforçada pelo `Cross-Origin-Resource-Policy: same-origin` da prática 2.12.

### 2.14 Limite de tamanho da requisição conforme o nível de confiança

**Regra.** O tamanho máximo aceito depende de quem pede: pequeno para anônimo, médio para usuário autenticado, grande só nas rotas de envio de arquivo. "Autenticado" significa sessão válida no banco, conferida antes de ler o corpo.

**Por quê.** O corpo é lido para a memória antes de a aplicação decidir qualquer coisa. Com um limite grande para todos, algumas dezenas de envios anônimos em paralelo derrubam o servidor.

**Exemplo.** `start-server.mjs` define três limites (1 MB sem sessão, 64 MB com sessão, 200 MB nas duas rotas de envio de planilha):

```js
const LIMITE_CORPO_ANONIMO = 1024 * 1024;
const LIMITE_CORPO_COMUM = 64 * 1024 * 1024;
const ROTAS_DE_ENVIO = new Set(["/api/importacao/enviar", "/api/conferencia/enviar"]);
```

O comentário ao lado registra a lição: até uma versão anterior bastava o cookie existir, com qualquer valor, para liberar o limite maior.

### 2.15 Arquivos enviados: conferir o conteúdo, não a extensão

**Regra.**
- O tipo do arquivo é conferido pelo conteúdo (assinatura inicial e estrutura interna).
- Arquivo compactado tem teto de tamanho depois de aberto, contado descompactando de fato, e não lendo o que o arquivo declara.
- Imagens entram por lista de tipos aceitos, com limite de tamanho e de quantidade.

**Por quê.** A extensão e o tamanho declarado são escolhidos por quem envia. Um arquivo compactado de poucos megabytes pode se abrir em vários gigabytes e esgotar disco e memória.

**Exemplo.** Assinatura (`src/lib/conexos/protocolo-planilha.ts`):

```ts
export function pareceXlsx(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
```

Conferência real do compactado (`src/lib/conexos/zip-conferido.ts`): cada entrada é descompactada contando os bytes, a leitura para ao passar do limite, e o arquivo é recusado se não tiver índice legível ou se os cabeçalhos internos não baterem com o índice.

Imagens (`src/lib/produtos/schema.ts`), com a razão de recusar SVG registrada no comentário:

```ts
export const FOTO_TIPO_ACEITO = /^data:image\/(png|jpeg|webp|gif);base64,/i;
```

### 2.16 Redirecionamento só para dentro do sistema

**Regra.** Todo destino de redirecionamento que venha de fora (parâmetro "voltar para") é validado como caminho interno, e o resultado depois da normalização passa pela mesma regra.

**Por quê.** Redirecionamento aberto é usado em golpes: o link começa no endereço legítimo e termina num site falso. A normalização do navegador pode transformar um caminho de aparência interna em endereço externo.

**Exemplo.** `src/lib/auth/sso-config.ts`:

```ts
export function destinoInterno(destino: unknown): string {
  if (typeof destino !== "string" || destino.length > 2000) return "/";
  if (!/^\/(?![/\\])/.test(destino)) return "/";
  // …
  try {
    const origem = "https://interno.invalid";
    const url = new URL(destino, origem);
    if (url.origin !== origem) return "/";
    const normalizado = `${url.pathname}${url.search}${url.hash}`;
    return /^\/(?![/\\])/.test(normalizado) ? normalizado : "/";
  } catch {
    return "/";
  }
}
```

### 2.17 Login federado (OpenID Connect) com todas as conferências do protocolo

**Regra.** Fluxo de código de autorização com PKCE, `state` e `nonce` de uso único, assinatura do token conferida, diretório (tenant) conferido, endereço de retorno fixo vindo da configuração, e usuário que precisa existir e estar ativo no sistema.

**Por quê.** Cada conferência fecha um ataque conhecido do protocolo. Bibliotecas nem sempre ligam todas por padrão: no sistema de referência a conferência da assinatura precisou ser ligada explicitamente.

**Exemplo.** `src/lib/auth/sso-servidor.ts`:

```ts
const state = randomState();
const nonce = randomNonce();
const verifier = randomPKCECodeVerifier();
const challenge = await calculatePKCECodeChallenge(verifier);
// … guardados num cookie HttpOnly de 10 minutos, apagado ao ser usado

const url = buildAuthorizationUrl(conf, {
  redirect_uri: redirectUri(cfg.urlBase),
  scope: "openid profile email",
  state,
  nonce,
  code_challenge: challenge,
  code_challenge_method: "S256",
});
```

Quem não consegue entrar recebe uma frase genérica; do erro do provedor só passa o código, nunca o texto livre (`src/lib/auth/sso-falhas.ts`).

### 2.18 Segredos: cifrados em repouso, fora do código e fora do navegador

**Regra.**
- Segredo guardado no banco (senha de servidor de e-mail, segredo de integração) é cifrado com algoritmo autenticado; a chave fica fora do banco.
- Se a chave faltar, o sistema recusa guardar um segredo novo e diz o que falta. Não grava em claro.
- Nenhum segredo no código-fonte nem no histórico do repositório.
- O arquivo de configuração com segredos fica fora do controle de versão e, no servidor, legível só por administradores e pela conta do serviço.
- Nada disso pode chegar ao pacote do navegador (prática 1.2).

**Por quê.** Quem obtém uma cópia do banco, ou um backup, não deve levar junto as credenciais de outros sistemas.

**Exemplo.** `src/lib/segredos.ts` (AES-256-GCM, com vetor aleatório de 12 bytes por valor):

```ts
const iv = randomBytes(12);
const cifra = createCipheriv("aes-256-gcm", chaveAtual, iv);
const corpo = Buffer.concat([cifra.update(valor, "utf8"), cifra.final()]);
return PREFIXO + Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString("base64");
```

A chave é gerada pelo instalador e gravada no arquivo de configuração. Sem ela, `faltaChaveParaGuardar`, no mesmo arquivo, devolve a frase com que a tela de configuração recusa o segredo novo. O `.gitignore` exclui `.env` e `.env.*`, deixando só o `.env.example`.

### 2.19 Conexões de saída com destino restrito (SSRF)

**Regra.** Quando o servidor se conecta a um endereço configurável (servidor de e-mail, provedor de login, webhook), o destino é limitado: portas por lista, endereço montado a partir de um padrão fixo, e credencial guardada reaproveitada só para o mesmo destino.

**Por quê.** Uma função de "testar conexão" é uma sonda da rede interna nas mãos de quem tem a permissão, e pode enviar uma credencial guardada para um servidor escolhido pelo atacante.

**Exemplo.** O teste de e-mail só aceita as portas 25, 465, 587 e 2525 (`src/lib/admin/regras-administracao.ts`) e só reusa a senha guardada para o mesmo servidor, porta e usuário (`src/lib/admin/system-config-actions.ts`). O endereço do provedor de login é montado a partir de um padrão fixo (`src/lib/auth/sso-config.ts`).

### 2.20 Erros sem vazar informação

**Regra.** Separar erro esperado (entrada inválida, sem permissão, conflito) de erro inesperado. O esperado devolve a frase da regra e o status 4xx. O inesperado devolve uma frase genérica com um código de referência e status 500; o detalhe técnico vai só para o registro interno.

**Por quê.** A mensagem do banco, o nome de uma tabela ou o caminho de um arquivo ajudam quem procura um ponto fraco. A referência liga o que o usuário viu à linha do registro, para o suporte.

**Exemplo.** `src/lib/log.ts`:

```ts
export function erroEsperado(erro: unknown): boolean {
  if (erro == null || typeof erro !== "object") return false;
  const objeto = erro as { statusCode?: unknown; name?: unknown; message?: unknown };
  if (typeof objeto.statusCode === "number" && objeto.statusCode < 500) return true;
  if (objeto.name === "ZodError" || objeto.name === "RecusaNumeracao") return true;
  return falhaDeValidacao(objeto.message);
}

export const ERRO_GENERICO = "Erro inesperado no servidor.";
```

O middleware central (`src/start.ts`) registra só o inesperado e marca o status HTTP certo, para o proxy e o monitoramento não verem sucesso onde houve falha.

### 2.21 Não divulgar a versão para a rede

**Regra.** O endereço de verificação de saúde responde sem autenticação e sem dado sensível. A versão exata só aparece para chamadas feitas do próprio servidor.

**Por quê.** A versão exata serve a quem procura uma falha conhecida dela.

**Exemplo.** `start-server.mjs`:

```js
const local =
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") &&
  !req.headers["x-forwarded-for"];
res.end(
  JSON.stringify({
    status: "ok",
    ...(local ? { version: APP_VERSION } : {}),
    // …
  }),
);
```

### 2.22 Exportação que o destino não executa

**Regra.** Ao gerar planilha, o valor vindo de usuário vai como texto tipado, com os caracteres especiais escapados.

**Por quê.** Um texto que começa com `=` pode ser executado como fórmula por quem abre o arquivo.

**Exemplo.** `src/lib/conexos/planilha-xml.ts` grava texto como `inlineStr`, com o XML escapado:

```ts
return `<c r="${ref}"${atributoEstilo} t="inlineStr"><is><t xml:space="preserve">${escaparXml(texto)}</t></is></c>`;
```

### Recomendações de melhoria (segurança)

- **Segundo fator de autenticação** no login local. Hoje ele só existe quando o login é pela conta corporativa.
- **Política de senha além do tamanho:** recusar senhas conhecidas de vazamentos. O sistema confere só o mínimo de 8 caracteres.
- **Senha inicial única por instalação**, gerada na instalação e mostrada uma vez. Hoje ela é a mesma em toda instalação (com troca obrigatória).
- **Expiração por inatividade** além da validade absoluta de 8 horas, e encerramento das sessões anteriores no novo login.
- **Limite de taxa geral**, e não só no login; e nas funções públicas do login federado.
- **Conferir o conteúdo real das imagens** (assinatura do arquivo), e não só o tipo declarado.
- **Restringir o endereço de destino** do teste de e-mail a uma lista ou a uma faixa de rede.
- **CSP sem `'unsafe-inline'` em estilos**, HSTS com `includeSubDomains` e cookie com prefixo `__Host-`.
- **Referência de erro gerada por fonte criptográfica** e **teto de registros de erro por janela** para todas as origens (hoje o teto existe só nas falhas do login federado).

---

## 3. Banco de dados

### 3.1 A integridade é garantida pelo banco

**Regra.** Chave primária em toda tabela, chave estrangeira em todo vínculo, restrições de valor (`CHECK`) e de unicidade onde a regra é do dado. Todas com nome padronizado.

**Por quê.** A aplicação tem defeitos e há mais de um caminho até o banco (telas, cargas, scripts). O banco é o único ponto por onde tudo passa.

**Exemplo.** `src/db/init.sql` e `src/db/migrations/053-historico-alteracoes.sql`:

```sql
id    BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_historico_alteracoes PRIMARY KEY,
acao  VARCHAR(10) NOT NULL
        CONSTRAINT ck_historico_alteracoes_acao
        CHECK (acao IN ('inclusao', 'alteracao', 'exclusao')),
```

Quando um vínculo fica sem chave estrangeira de propósito, o motivo está escrito ao lado (no sistema de referência, para a trilha de auditoria sobreviver à exclusão do registro).

### 3.2 Dinheiro em decimal de precisão fixa

**Regra.** Valores monetários usam tipo decimal com precisão definida, do banco até o cálculo. Nunca ponto flutuante. Etapas intermediárias não são arredondadas.

**Por quê.** Ponto flutuante acumula erro de centavos, e arredondar no meio do cálculo muda o total.

**Exemplo.** Colunas `DECIMAL(28,10)` em `src/db/init.sql`; a gravação em massa envia números como texto para não perder precisão (`src/db/client.ts`).

### 3.3 Mudança de esquema só por migração numerada, idempotente e em transação

**Regra.**
- Toda alteração de esquema é um arquivo numerado, aplicado em ordem e registrado numa tabela de controle.
- Cada migração roda inteira numa transação: aplica tudo ou nada.
- Cada migração pode rodar duas vezes sem mudar nada.
- O CI instala do zero e aplica as migrações duas vezes.

**Por quê.** Uma migração aplicada pela metade deixa o banco num estado que ninguém previu. A idempotência é o que permite reexecutar depois de uma falha.

**Exemplo.** Executor (`scripts/aplicar-migrations.ts`; o do instalador, `installer/db-setup.mjs`, segue a mesma lógica):

```ts
const tx = /^\s*--\s*SEM-TRANSACAO\b/im.test(sqlText) ? null : new sql.Transaction(pool);
// … begin, set xact_abort on, executa os lotes
await pedido().input("nome", nome).query(`INSERT INTO schema_migrations (nome) VALUES (@nome)`);
// … commit; em caso de erro, rollback: "nada dela ficou no banco"
```

Idempotência (`src/db/migrations/053-historico-alteracoes.sql`):

```sql
IF OBJECT_ID('dbo.historico_alteracoes', 'U') IS NULL
  CREATE TABLE historico_alteracoes ( … );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_historico_alteracoes_quando')
  CREATE INDEX ix_historico_alteracoes_quando ON historico_alteracoes (quando DESC);
```

CI (`.github/workflows/ci.yml`):

```yaml
- name: Migrações
  run: npm run db:migrate

- name: Migrações de novo (não podem mudar nada)
  run: npm run db:migrate
```

### 3.4 Backup automático antes de alterar o banco

**Regra.** A rotina de atualização faz backup do banco antes de aplicar qualquer migração, confere a integridade do arquivo e para se o backup falhar.

**Por quê.** Migração em transação protege contra falha no meio; o backup protege contra migração que termina bem e estava errada.

**Exemplo.** `installer/db-setup.mjs`: backup com verificação de integridade só quando há migração pendente; se falhar, o instalador sai com código de erro próprio e não altera o banco.

### 3.5 Camada única de acesso, com limites

**Regra.** Todas as consultas passam por um módulo que impõe parâmetros, limite de conexões, tempo máximo e cancelamento. Operações que precisam valer juntas usam uma função de transação única.

**Por quê.** Sem limite, uma tela lenta ou um pico de uso consome todas as conexões e derruba o sistema inteiro. O cancelamento evita que o banco continue trabalhando para uma tela que o usuário já fechou.

**Exemplo.** `src/db/client.ts`: conjunto de conexões com máximo de 25; tempo máximo de 120 segundos nas consultas de tela; cancelamento quando a tela desiste:

```ts
export async function queryDeTela<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
  sinal?: AbortSignal,
): Promise<T[]> {
  // … o sinal cancela a consulta no banco; a resposta sai como 499, sem registro de erro
}
```

Transação: `withTransaction(async (tx) => { … })`, com `tx.query` e `tx.execute`.

### 3.6 Conexão cifrada, com o certificado validado por padrão

**Regra.** A conexão com o banco é cifrada por padrão, e aceitar um certificado não confiável exige uma configuração explícita.

**Por quê.** O padrão inseguro é o que acaba em produção, porque ninguém mexe no que funciona.

**Exemplo.** `src/db/client.ts`:

```ts
encrypt: SQLSERVER_ENCRYPT ? SQLSERVER_ENCRYPT !== "false" : true,
// Ausente = valida o certificado
trustServerCertificate: SQLSERVER_TRUST_CERT === "true",
```

### 3.7 Login de banco próprio, sem privilégio de administrador do servidor

**Regra.** A aplicação usa um login dedicado, com senha aleatória, sem papel de administrador do servidor de banco. O instalador confere isso.

**Por quê.** Se a aplicação for comprometida, o dano fica limitado ao banco dela.

**Exemplo.** `installer/db-setup.mjs` cria o login com senha aleatória de 40 caracteres e testa que ele não é administrador do servidor; há uma versão manual para o DBA em `installer/manual/scripts/criar-login-sgconexos.sql`.

### 3.8 Controle de edição simultânea

**Regra.** A gravação informa a versão do registro que a tela leu. Se o registro mudou desde então, a gravação é recusada com um conflito (409), e a mensagem diz o que aconteceu.

**Por quê.** Sem isso, duas pessoas editando o mesmo registro sobrescrevem uma à outra em silêncio.

**Exemplo.** `src/lib/conexos/conexos-servidor.ts`: a versão é a data da última gravação, comparada no próprio `UPDATE`:

```ts
where += ` and atualizado_em = convert(datetimeoffset(3), ${bag.add(data.versao)}, 127)`;
// …
if (afetadas === 0) {
  // Nenhuma linha casou: a versão envelheceu ou o registro sumiu
  throw new ErroHttp(409, mensagemDeConflito(/* … */));
}
```

### 3.9 Índices criados a partir de medição

**Regra.** Índice em toda chave estrangeira e nas ordenações das telas principais. Os demais são criados depois de medir com volume real, e a medição fica registrada junto do índice.

**Por quê.** Índice sem medição é palpite: ou falta onde importa, ou sobra e encarece toda gravação.

**Exemplo.** `src/db/migrations/029-indices-listas-cadastro.sql` registra a medição que justificou cada decisão, inclusive a de não criar um índice; `scripts/verificar-indices-fk.ts` confere que as chaves estrangeiras têm índice; os roteiros `scripts/medir-*.ts` reproduzem as medições.

### 3.10 Backup diário verificado, com retenção e restauração documentada

**Regra.** Backup automático diário, com verificação de integridade do arquivo, retenção definida, aviso quando falha, e um roteiro de restauração escrito e testado.

**Por quê.** Backup que nunca foi restaurado é uma suposição.

**Exemplo.** `installer/backup-rotina.mjs`:

```js
const comando = (comprimir) =>
  `backup database [${nomeBanco}] to disk = N'${alvo}' ` +
  `with init, checksum${comprimir ? ", compression" : ""}, name = N'…'`;
// … depois: restore verifyonly … with checksum
```

Retenção de 14 dias, configurável; falha registrada no arquivo de log e na tela de erros. A restauração está no Anexo E de `docs/instalacao-producao.md`.

### Recomendações de melhoria (banco)

- **Papel de banco mais restrito** que o de dono do banco para a aplicação em operação normal, deixando o papel amplo só para a atualização.
- **Controle de edição simultânea em todos os cadastros.** Hoje existe só na grade principal; nos demais vence a última gravação.
- **Verificação automática de que a instalação do zero e a sequência de migrações produzem o mesmo esquema.**
- **Plano de volta por migração** (script de reversão ou procedimento escrito). Hoje a volta é restaurar o backup.
- **Teste de restauração periódico e automatizado**, e **cópia do backup fora do servidor de banco**.
- **Mesmo padrão seguro de certificado nos scripts de desenvolvimento** (`src/db/init.ts` aceita qualquer certificado quando a variável está ausente).
- **Gatilho de imutabilidade também nas tabelas de auditoria de cargas**, como já existe no histórico de alterações.

---

## 4. Logs, auditoria e monitoramento

### 4.1 Log estruturado, com rotação e retenção

**Regra.** Cada evento é uma linha em formato estruturado, com data, nível e nome do evento. Os arquivos giram por tamanho e são apagados depois de um prazo definido.

**Por quê.** Linha estruturada pode ser filtrada e contada por ferramenta. Sem rotação e retenção, o log enche o disco e derruba o sistema.

**Exemplo.** `src/lib/log.ts` grava `{ ts, nivel, evento, … }` com níveis `info`, `aviso` e `erro`. `start-server.mjs` espelha os três níveis em `logs/` com arquivo diário, rotação a cada 10 MB e retenção de 90 dias, configurável.

### 4.2 Registro central de erros, com tela para o administrador

**Regra.** Um ponto único captura todo erro inesperado do servidor, grava origem, usuário, mensagem e pilha, e gera a referência que o usuário vê. Erros esperados não entram.

**Por quê.** Nenhuma função precisa lembrar de registrar a própria falha. Deixar os erros esperados de fora mantém o registro legível: o que aparece ali é defeito.

**Exemplo.** Middleware em `src/start.ts`:

```ts
const inesperado = !erroEsperado(error);
const referencia = novaReferencia();
if (inesperado) {
  // …
  await registrarErro(`${arquivo} › ${serverFnMeta.name}`, error, {
    usuario: sessao?.login ?? null,
    contexto: { referencia },
  });
}
```

O registro vai para uma tabela com retenção de 90 dias e é lido numa tela restrita por permissão (`src/lib/admin/erros-actions.ts`).

### 4.3 Trilha de auditoria na mesma transação da gravação, e imutável

**Regra.** Toda inclusão, alteração e exclusão grava quem fez, quando, e o valor de cada campo antes e depois. O registro é feito na mesma transação da gravação. A tabela só aceita inclusão: o próprio banco recusa alterar ou apagar.

**Por quê.** Na mesma transação, não existe alteração sem rastro: se o registro da trilha falhar, a alteração volta junto. A imutabilidade no banco protege a trilha de um defeito da aplicação e de uma chamada direta.

**Exemplo.** `src/lib/historico/registrar.ts`:

```ts
return withTransaction(async (transacao) => {
  const executor: Executor = transacao;
  const antes: Array<Fotografia | null> = [];
  for (const opcoes of registros)
    antes.push(await fotografo(opcoes)(executor, opcoes.registroId));
  const resultado = await gravar(executor);
  for (const [indice, opcoes] of registros.entries()) {
    const depois = await fotografo(opcoes)(executor, opcoes.registroId);
    await registrarAlteracao(executor, { /* autor, cadastro, antes, depois, origem */ });
  }
  return resultado;
});
```

Imutabilidade (`src/db/migrations/053-historico-alteracoes.sql`):

```sql
CREATE OR ALTER TRIGGER tr_historico_alteracoes_somente_inclusao
  ON historico_alteracoes
  AFTER UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51053, N'O histórico de alterações não pode ser alterado nem apagado.', 1;
END;
```

### 4.4 O que nunca é registrado

**Regra.** Senhas, hashes, tokens, chaves e segredos nunca entram em log nem em trilha de auditoria. A exclusão é automática, pelo nome do campo, e tem teste.

**Por quê.** Log e trilha são lidos por mais gente, guardados por mais tempo e copiados para mais lugares do que o dado original.

**Exemplo.** `src/lib/historico/diferencas.ts` (com teste em `diferencas.test.ts`):

```ts
export const VALOR_SIGILOSO = "(sigiloso)";

const PADRAO_SIGILOSO = /senha|password|segredo|secret|hash|token|chave/i;

export function ehCampoSigiloso(campo: string): boolean {
  return PADRAO_SIGILOSO.test(campo) && !NAO_SIGILOSOS.has(campo);
}
```

Fica só a marca de que o campo mudou. O token de sessão nunca é gravado em claro (prática 2.4).

### 4.5 Operações em massa auditadas e reversíveis

**Regra.** Toda carga de dados registra quem fez, quando, quanto tempo levou, o arquivo enviado e o resumo dele (hash). O registro do que a carga alterou é gravado na mesma transação da alteração, para a carga poder ser desfeita mesmo se parar no meio.

**Por quê.** Uma carga altera milhares de registros de uma vez. Sem rastro por campo não há como desfazer nem como explicar depois.

**Exemplo.** Tabelas de auditoria de carga em `src/db/init.sql`; gravação do rastro no mesmo pacote da alteração em `src/lib/conexos/import-rastro.ts`; verificação com falhas provocadas em `scripts/verificar-desfazer-seguro.ts`.

### 4.6 Endereço de verificação de saúde

**Regra.** Um endereço simples informa se o sistema está no ar, sem autenticação, sem dado sensível e sem cache.

**Por quê.** A equipe de infraestrutura monitora o serviço sem precisar de credencial, e o instalador usa o mesmo endereço para saber se a atualização subiu.

**Exemplo.** `/health` em `start-server.mjs` (trecho na prática 2.21).

### 4.7 Ruído controlado

**Regra.** Requisições inválidas de anônimos respondem com o status certo (400, 404, 405) sem gravar no registro de erros. Falhas que um anônimo pode provocar repetidamente têm teto por janela de tempo.

**Por quê.** Um registro que qualquer visitante consegue encher deixa de servir e vira vetor de negação de serviço.

**Exemplo.** Teto de 10 registros a cada 10 minutos para falhas do login federado em `src/lib/auth/sso-falhas.ts`; chamada a função inexistente responde 404 sem registro (`src/start.ts`).

### Recomendações de melhoria (logs e auditoria)

- **Filtro de dados pessoais e de segredos nas mensagens de erro gravadas.** Hoje a mensagem, a pilha e o contexto vão sem filtro para o registro.
- **Teste automático que prove que o log não contém senha nem token.**
- **Verificação de prontidão que inclua o banco**, além da de "está no ar".
- **Métricas básicas** (tempo de resposta, erros por minuto, uso de conexões).
- **Trilha para toda edição.** A edição de célula na grade principal não entra no histórico de alterações.

---

## 5. Qualidade de código

### 5.1 Tipagem estrita

**Regra.** O compilador roda no modo mais estrito, e o CI reprova qualquer erro de tipo.

**Por quê.** Uma classe inteira de defeitos (valor nulo, campo que não existe, tipo trocado) é barrada antes de o código rodar.

**Exemplo.** `tsconfig.json`: `"strict": true`, `"noFallthroughCasesInSwitch": true`, `"noUncheckedSideEffectImports": true`. No CI: `npx tsc --noEmit`.

### 5.2 Lint e formatação automáticos, que reprovam a entrega

**Regra.** Um analisador de código e um formatador rodam em toda entrega. Código fora do padrão não entra.

**Por quê.** A revisão passa a discutir o que importa, e o histórico não se enche de mudanças de formatação.

**Exemplo.** `eslint.config.js` (com o Prettier como regra do ESLint) e `.prettierrc`:

```json
{ "printWidth": 100, "semi": true, "singleQuote": false, "trailingComma": "all" }
```

### 5.3 Comentário explica o porquê, com a origem da decisão

**Regra.** O comentário registra a razão de o código ser assim: o defeito que originou, a medição, a decisão e a data ou versão. Não repete o que o código já diz.

**Por quê.** O "como" está no código. O "porquê" se perde, e sem ele a próxima pessoa desfaz a correção achando que está simplificando.

**Exemplo.** `start-server.mjs`:

```js
// Só os métodos que o sistema usa (1.4.32, varredura de 27/11/2026). Um
// TRACE derrubava a requisição dentro do framework sem resposta, e a
// conexão ficava presa até o cliente desistir; PUT e PROPFIND devolviam a
// página com 200. O resto recebe 405 na hora, sem ler o corpo.
```

### 5.4 Erros tipados, com o status que a tela e o proxy entendem

**Regra.** Recusas esperadas são lançadas com um tipo próprio, que carrega o status HTTP e a frase para o usuário. Erros do banco são traduzidos para linguagem de usuário num ponto único.

**Por quê.** A recusa chega à tela como a frase certa, e não como "erro interno"; o proxy e o monitoramento veem o status real.

**Exemplo.** `src/lib/auth/sessao.ts`:

```ts
export class ErroHttp extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroHttp";
  }
}
```

Tradução dos erros do banco (chave duplicada, registro em uso, banco sem espaço) em `src/db/erros-banco.ts`.

### 5.5 Reúso imposto por lint

**Regra.** Quando existe um módulo central para uma tarefa, o lint proíbe o caminho alternativo.

**Por quê.** Regra que depende de memória é esquecida; regra no lint é aplicada.

**Exemplo.** `eslint.config.js` recusa importar o `toast` direto da biblioteca; todos usam `src/lib/toast.ts`, que acrescenta a regra de que erro fica na tela até a pessoa fechar.

### 5.6 Arquivo gerado é conferido, nunca editado à mão

**Regra.** Arquivos derivados de uma fonte única têm um comando que gera e outro que confere, e a conferência roda no CI.

**Por quê.** Ver a prática 1.4.

**Exemplo.** `gen:env` e `check:env`; `gen:seed-config` e `check:seed-config` (`package.json`).

### Recomendações de melhoria (qualidade)

- **Ligar a recusa de variáveis e parâmetros não usados** (`noUnusedLocals`, `noUnusedParameters`, hoje desligados).
- **Limite de tamanho e de complexidade por arquivo e por função** no lint.
- **Comando único de conferência local** (tipos, lint, testes e checagens) para rodar antes de enviar.
- **Validar tipo e formato das variáveis de ambiente na subida**, além da presença.

---

## 6. Testes

### 6.1 Testes unitários ao lado do código, sem banco

**Regra.** Toda regra pura tem teste no arquivo vizinho. Os testes unitários não tocam em banco nem em rede e rodam em segundos.

**Por quê.** Teste rápido é rodado sempre; teste lento é rodado antes da entrega, quando já é tarde.

**Exemplo.** 503 testes em 51 arquivos `*.test.ts`, com configuração própria (`vitest.config.ts`):

```ts
test: {
  include: ["src/**/*.test.ts", "installer/**/*.test.ts"],
  environment: "node",
```

Cobrem cálculo, validação, permissões, leitura de arquivos, cifragem de segredos, classificação de erros e o login federado (com provedor simulado e token assinado por outra chave).

### 6.2 Verificações com banco real, inclusive com falha provocada

**Regra.** O que depende do banco é testado contra um banco de verdade, em roteiros que criam os próprios dados, conferem o resultado e limpam o que criaram. Os caminhos de falha são testados provocando a falha.

**Por quê.** Simular o banco esconde justamente os defeitos de transação, de chave estrangeira e de concorrência. Os defeitos mais caros aparecem quando algo falha no meio.

**Exemplo.** `scripts/verificar-desfazer-seguro.ts` interrompe uma carga no meio e confere que o que ficou gravado pode ser desfeito. Os roteiros rodam no CI contra um SQL Server de teste.

Regra de segurança dos próprios roteiros: **apagar só os registros que o roteiro criou, pelo identificador exato**, e abortar se esses identificadores já existirem na base. Uma limpeza por padrão amplo apaga dado real numa base carregada.

### 6.3 Roteiros de ponta a ponta com navegador real

**Regra.** Os fluxos principais (login, telas, gravação, importação, exportação, permissões) são exercitados num navegador de verdade, contra o sistema rodando.

**Por quê.** É o único teste que vê o sistema como o usuário vê, com tela, servidor e banco juntos.

**Exemplo.** 36 roteiros `scripts/*-e2e.ts`, que recebem o endereço do sistema como argumento e criam e removem os próprios dados (por exemplo, `scripts/verificar-login-e2e.ts`).

### 6.4 Prova por chamada direta ao servidor

**Regra.** Um roteiro autentica como usuário legítimo e chama o servidor por fora da tela, com dados que a tela nunca enviaria. Ele confere que cada tentativa foi recusada e que o banco não mudou.

**Por quê.** É a demonstração de que as regras estão no servidor (prática 2.6), no formato que um analista de segurança usa para testar.

**Exemplo.** `scripts/provar-validacao-servidor.ts`.

### 6.5 Todo defeito corrigido ganha um teste

**Regra.** A correção de um defeito vem com o teste que o teria apanhado, e o teste cita o defeito.

**Por quê.** Defeito sem teste volta.

**Exemplo.** `src/lib/auth/sso-falhas.test.ts` agrupa os casos pelo achado que os originou (`describe("recusaDoProvedor (1.4.33, S3 e S8)"`).

### 6.6 Revisão independente antes da entrega

**Regra.** Mudanças de segurança e de áreas de risco são revistas por alguém que não conhece as conclusões de quem escreveu, e os pontos são corrigidos antes da entrega.

**Por quê.** Quem escreveu testa o que imaginou. No sistema de referência, a revisão independente achou um defeito sério dentro de um conjunto de correções.

### Como rodar

| Tipo | Comando | Precisa de |
|---|---|---|
| Unitários | `npm test` | nada |
| Tipos e lint | `npx tsc --noEmit` e `npm run lint` | nada |
| Checagens do projeto | `npm run check:<nome>` | build, em algumas |
| Banco | `npx tsx --env-file=.env scripts/verificar-<nome>.ts` | banco de teste |
| Ponta a ponta | `npx tsx --env-file=.env scripts/<nome>-e2e.ts <endereço>` | sistema rodando e banco |

### Recomendações de melhoria (testes)

- **Medir a cobertura dos testes** e acompanhar a evolução. Não há ferramenta configurada.
- **Rodar os roteiros de ponta a ponta no CI**, ao menos os principais. Hoje são manuais.
- **Comandos nomeados para os roteiros** (`npm run e2e`), em vez de chamada direta de cada arquivo.
- **Testes de componente** para os formulários principais.
- **Teste automático de acessibilidade** nas telas principais.

---

## 7. Dependências

### 7.1 Versões travadas e instalação reprodutível

**Regra.** O arquivo de travamento de versões é versionado, e toda instalação automática (CI e pacote de produção) usa o comando que respeita o travamento.

**Por quê.** Sem isso, o que foi testado e o que vai para produção podem ter bibliotecas diferentes.

**Exemplo.** `package-lock.json` versionado; `npm ci` no CI (`.github/workflows/ci.yml`) e na montagem do pacote (`installer/montar-payload.ps1`).

### 7.2 Executáveis de terceiros com a soma de verificação conferida

**Regra.** Todo executável baixado para dentro do pacote de produção tem a soma de verificação oficial fixada no script de montagem. Se não conferir, o arquivo é apagado e a montagem para.

**Por quê.** Um download trocado no caminho passaria a rodar como serviço na casa do cliente.

**Exemplo.** `installer/montar-payload.ps1`:

```powershell
function Assert-HashArquivo([string]$Arquivo, [string]$Esperado) {
  $real = (Get-FileHash $Arquivo -Algorithm SHA256).Hash
  if ($real -ne $Esperado) {
    Remove-Item $Arquivo -Force
    throw "SHA-256 de $(Split-Path -Leaf $Arquivo) NAO confere (...). Arquivo apagado; a montagem parou."
  }
}
```

### 7.3 Pacote de produção sem dependências de desenvolvimento e sem scripts de instalação

**Regra.** O pacote que vai para produção leva só as dependências de execução, instaladas sem rodar scripts de terceiros.

**Por quê.** Menos código em produção é menos superfície de ataque, e scripts de instalação são o vetor mais comum de pacote malicioso.

**Exemplo.** `installer/montar-payload.ps1`: `npm ci --omit=dev --ignore-scripts`.

### 7.4 Compatibilidade do ambiente de execução conferida

**Regra.** Uma verificação confere que a versão do ambiente de execução embutida atende ao que cada dependência exige.

**Por quê.** Atualizar uma biblioteca pode exigir uma versão mais nova do ambiente, e isso só apareceria na instalação do cliente.

**Exemplo.** `scripts/verificar-node-dependencias.ts` (`npm run check:node`, no CI).

### 7.5 Vulnerabilidades conhecidas verificadas a cada versão

**Regra.** A cada versão, conferir as bibliotecas contra a base de vulnerabilidades conhecidas e manter o ambiente de execução na versão de segurança mais recente. Dependências indiretas vulneráveis são forçadas para uma versão corrigida.

**Por quê.** A maior parte das invasões explora falha já conhecida e já corrigida.

**Exemplo.** O bloco `overrides` de `package.json` fixa a versão de dependências indiretas, que é o mecanismo para sair de uma versão vulnerável sem esperar a biblioteca principal. No sistema de referência a conferência (`npm audit`, sem vulnerabilidades na 1.4.33), a busca de segredos no histórico e a análise estática foram feitas a cada rodada de segurança e documentadas em `docs/evidencias-qualidade-seguranca-1-4-33.md`.

### Recomendações de melhoria (dependências)

- **Automatizar no CI** a conferência de vulnerabilidades e a busca de segredos. Hoje são executadas à mão.
- **Atualização automática de dependências** (Dependabot ou Renovate), com o CI validando cada proposta.
- **Fixar a versão do ambiente de execução para o desenvolvimento** (arquivo de versão), alinhada com a que vai para produção. Hoje o mínimo declarado é mais antigo que a versão embutida.

---

## 8. Configuração e deploy

### 8.1 Três ambientes, e homologação antes da produção

**Regra.** Desenvolvimento, homologação e produção são separados. Toda versão é instalada e validada na homologação antes de ser publicada.

**Por quê.** A homologação é onde aparecem os defeitos de instalação, de permissão e de rede que o ambiente de desenvolvimento esconde.

**Exemplo.** O processo do sistema de referência: a versão é instalada na homologação, validada, e só então o código entra na linha principal e a versão é publicada.

### 8.2 Configuração fora do código, com modelo versionado e validação na subida

**Regra.** Toda configuração que muda por ambiente vem de variáveis de ambiente. O repositório tem um modelo sem valores reais. O sistema confere as variáveis obrigatórias ao subir e para com uma mensagem clara se faltar alguma.

**Por quê.** O mesmo pacote roda em todos os ambientes, e nenhum segredo entra no repositório.

**Exemplo.** `.env.example` gerado a partir de `src/config/variaveis-ambiente.ts`; validação das obrigatórias em `start-server.mjs`. Cada variável declara desde que versão existe, para o instalador acrescentá-la a quem está atualizando.

### 8.3 Integração contínua obrigatória

**Regra.** Toda mudança passa por uma verificação automática antes de entrar na linha principal: tipos, lint, testes, checagens do projeto, build e testes com banco.

**Por quê.** A verificação não depende de alguém lembrar de rodar.

**Exemplo.** `.github/workflows/ci.yml`, com dois trabalhos: `checagens` (tipos, lint, testes unitários, checagens, build) e `banco` (instalação do zero, migrações duas vezes e roteiros de verificação num SQL Server de teste).

### 8.4 Checagens próprias do projeto

**Regra.** Quando um defeito revela uma regra que o compilador e o lint não enxergam, escrever um verificador pequeno e colocá-lo no CI.

**Por quê.** É a forma de um defeito não voltar. Cada verificador é uma lição transformada em regra automática.

**Exemplo.** Checagens do sistema de referência (`package.json`):

| Comando | O que garante |
|---|---|
| `check:autorizacao` | toda função do servidor declara a permissão que exige |
| `check:pacote` | nenhum código de servidor no pacote do navegador |
| `check:versao` | a versão é igual em todos os lugares |
| `check:env` | os arquivos de configuração derivados estão em dia |
| `check:seed-config` | os cadastros padrão gerados correspondem à fonte |
| `check:node` | o ambiente de execução atende às dependências |
| `check:sobreposicao` | superfícies fixas da tela não ficam translúcidas |

### 8.5 Pacote de produção montado por script

**Regra.** O pacote de produção é montado por um script único, a partir de um build limpo, sem passos manuais.

**Por quê.** Passo manual é esquecido, e o pacote passa a depender de quem o montou.

**Exemplo.** `installer/montar-payload.ps1`: build, dependências de execução, ambiente de execução com soma conferida e cópia dos arquivos para a pasta do pacote.

### 8.6 Instalação e atualização seguras

**Regra.** A atualização:
- barra a instalação de versão igual ou mais antiga (aborta no modo automático; no assistente, avisa e exige confirmação explícita);
- faz backup do banco antes de alterá-lo;
- guarda uma cópia da versão anterior;
- espera o sistema responder com a versão nova antes de concluir;
- oferece voltar à versão anterior se o banco falhar ou o serviço não subir.

O serviço roda com conta de privilégio mínimo, e a pasta do sistema só pode ser alterada por administradores.

**Por quê.** A atualização é o momento de maior risco para um sistema em produção.

**Exemplo.** `installer/sgconexos.iss` (serviço com a conta de serviço local do Windows, permissões de pasta, cópia para a volta, espera pelo `/health` com a versão conferida) e `installer/db-setup.mjs` (backup e migrações).

### 8.7 Verificação depois de instalar

**Regra.** Um comando confere a instalação (serviço, permissões, configuração, resposta do sistema) e termina com um resultado único: tudo certo, ou a lista do que falhou.

**Por quê.** Quem instala não é quem desenvolveu. A verificação transforma "parece que funcionou" num resultado objetivo.

**Exemplo.** `installer/verificar-instalacao.ps1`.

### 8.8 Versão publicada com notas e soma de verificação

**Regra.** Cada versão publicada tem número único, notas (o que mudou, o que acontece com os dados, como atualizar, o que conferir), o instalador e a soma de verificação dele.

**Por quê.** Quem instala confere que o arquivo é o publicado, e sabe o que esperar.

**Exemplo.** `docs/versao-1-4-33.md` e a soma SHA-256 do instalador em `docs/instalacao-producao.md`.

### 8.9 Lista de entrada em produção para a infraestrutura

**Regra.** O que não depende do código (HTTPS, proxy, rede, atualizações do sistema operacional, acesso ao servidor) vai para uma lista entregue à infraestrutura e conferida antes da entrada em produção.

**Por quê.** A segurança do sistema inclui o que está em volta dele.

**Exemplo.** Seção 12 de `docs/evidencias-qualidade-seguranca-1-4-33.md`.

### Recomendações de melhoria (deploy)

- **Ambiente de desenvolvimento reprodutível** (contêiner ou script) para o banco e o sistema. Hoje o banco de desenvolvimento roda em contêiner montado à mão.
- **Assinatura digital do instalador.** Hoje a integridade depende da soma de verificação.
- **Teste automático do instalador de ponta a ponta** (instalar do zero e atualizar numa máquina de teste) a cada versão.
- **Roteiro único de publicação** (uma lista de fechamento de versão). Hoje o processo está distribuído entre documentos.
- **Senhas de teste do CI vindas do cofre de segredos**, mesmo quando descartáveis.

---

## 9. Front-end e experiência de uso

### 9.1 Componentes acessíveis prontos, com identidade por variáveis

**Regra.** Usar uma biblioteca de componentes que já resolve teclado, foco e leitores de tela, e definir cores e espaçamentos em variáveis centrais.

**Por quê.** Diálogo, menu e seletor acessíveis são difíceis de acertar à mão. As variáveis centrais permitem tema claro e escuro sem tocar em cada tela.

**Exemplo.** Componentes em `src/components/ui/` sobre Radix; variáveis de cor para os dois temas em `src/styles.css`; escolha de tema em `src/lib/theme.tsx`.

### 9.2 Um só jeito de avisar o usuário

**Regra.** Todos os avisos passam por um módulo central. Mensagem de erro fica na tela até a pessoa fechar.

**Por quê.** Um erro importante que some sozinho em alguns segundos é pior do que não avisar.

**Exemplo.** `src/lib/toast.ts`, imposto por lint (prática 5.5).

### 9.3 Levar o usuário até o erro

**Regra.** Ao recusar um formulário, a tela marca os campos inválidos e leva o foco e a rolagem até o primeiro.

**Por quê.** Em formulários longos, um aviso genérico deixa a pessoa sem saber para onde olhar.

**Exemplo.** `src/lib/focar-erro.ts` (`focarPrimeiroErro`).

### 9.4 Mensagens na linguagem de quem usa

**Regra.** A mensagem diz o que aconteceu e o que fazer, sem termos técnicos. Erro inesperado mostra uma frase fixa com o código de referência.

**Por quê.** O usuário precisa agir; o suporte precisa localizar. O texto técnico não serve a nenhum dos dois na tela (prática 2.20).

**Exemplo.** `src/lib/log.ts` (`mensagemGenerica`) e `src/db/erros-banco.ts`.

### 9.5 A tela esconde o que o usuário não pode fazer, mas quem decide é o servidor

**Regra.** Botões e menus sem permissão não aparecem. Essa é uma regra de usabilidade; a segurança está no servidor (práticas 2.5 e 2.6).

**Por quê.** Esconder evita frustração; não impede nada.

**Exemplo.** `src/components/ui/permission-guard.tsx` na tela; `exigirPermissao` no servidor.

### 9.6 Estados de carregamento e de lista vazia

**Regra.** Toda tela que busca dados mostra que está carregando, e diz claramente quando não há nada para mostrar.

**Por quê.** Tela em branco parece defeito.

**Exemplo.** `src/components/ui/skeleton.tsx`, `table-skeleton.tsx` e `empty-state.tsx`.

### 9.7 Marcações de acessibilidade

**Regra.** O idioma da página é declarado; todo controle sem texto tem rótulo acessível; todo campo tem rótulo ligado a ele; conteúdo decorativo é escondido dos leitores de tela.

**Por quê.** São o mínimo para leitores de tela e navegação por teclado funcionarem.

**Exemplo.** `lang="pt-BR"` em `src/routes/__root.tsx`; `aria-label` nos botões de ícone e `htmlFor` nos rótulos dos formulários.

### 9.8 Regras visuais conferidas por script

**Regra.** Regra visual que já causou defeito vira verificação automática.

**Exemplo.** `scripts/verificar-sobreposicao.ts` confere, nos dois temas, que cabeçalhos e colunas fixas não têm fundo translúcido (o conteúdo aparecia por baixo ao rolar).

### Recomendações de melhoria (front-end)

- **Teste automático de acessibilidade** e **conferência de contraste** nos dois temas.
- **Usar os estados de carregamento e de lista vazia de forma consistente.** Os componentes existem, mas poucas telas os usam.
- **Textos de interface separados do código**, se houver previsão de outro idioma. Hoje estão fixos em português.

---

## 10. LGPD e privacidade

> O sistema de referência trata dados pessoais (documentos, datas de nascimento, e-mails, telefones, fotos), e esta é a área em que ele faz menos. A maior parte do que um sistema novo precisa está nas recomendações. As decisões desta área devem ser validadas com o encarregado de dados e o jurídico da empresa.

### 10.1 Dado pessoal restrito por permissão, em todas as saídas

**Regra.** Documentos de identificação só chegam a quem tem a permissão correspondente. A restrição é aplicada no servidor e vale para todas as saídas: tela, filtros, ordenação, totais, exportação e histórico.

**Por quê.** Restringir só a tela deixa o dado sair pela exportação ou pelo histórico.

**Exemplo.** `src/lib/conexos/colunas-documento.ts`:

```ts
export const COLUNAS_DE_DOCUMENTO: ReadonlySet<string> = new Set([
  "contratadaCpf",
  "contratadaCnpj",
  // …
]);

export const PERMISSAO_DOCUMENTOS = "cadastros.pessoas.visualizar";
```

O servidor retira essas colunas da consulta de quem não tem a permissão. No histórico de alterações, os documentos aparecem como "(oculto)" para quem não pode vê-los (`src/lib/admin/historico-actions.ts`).

### 10.2 Arquivos temporários com dados pessoais em pasta restrita

**Regra.** Arquivos gerados ou recebidos pelo sistema ficam numa pasta própria, com acesso restrito, e são apagados depois do uso ou de um prazo curto.

**Por quê.** A pasta temporária padrão do sistema operacional é legível por outros processos e usuários.

**Exemplo.** `src/lib/pasta-temporaria.ts`; as exportações prontas são guardadas por 2 horas (`src/lib/conexos/exportacao-tarefas.ts`).

### 10.3 Segredos e senhas fora da trilha de auditoria

**Regra.** Ver a prática 4.4.

### 10.4 Dados dentro da rede da empresa, com conexões cifradas

**Regra.** Saber e documentar onde os dados ficam e por onde trafegam.

**Exemplo.** Banco em servidor da empresa, conexão cifrada entre sistema e banco (prática 3.6), acesso dos usuários por HTTPS, nenhum serviço externo recebendo dados.

### Recomendações de melhoria (LGPD)

- **Inventário de dados pessoais:** que dados, em que tabelas e arquivos, com que finalidade e base legal.
- **Regra de retenção e expurgo** para cada conjunto de dados pessoais, incluindo arquivos enviados guardados, registros excluídos e a trilha de auditoria. Hoje não há nenhuma, e a trilha é guardada para sempre.
- **Atendimento ao titular:** exportar, corrigir e eliminar os dados de uma pessoa, com registro do pedido.
- **Restringir por permissão os demais dados pessoais** (e-mail, telefone, data de nascimento), que hoje aparecem para todos e ficam em claro no histórico.
- **Mascarar dados pessoais nos registros de erro e de log.**
- **Cifrar os backups**, que contêm todos os dados pessoais.
- **Dados sintéticos ou anonimizados** nos ambientes de desenvolvimento e teste.
- **Aviso de privacidade** para os usuários do sistema e registro das operações de tratamento.

---

## 11. Desempenho

### 11.1 Paginação no servidor

**Regra.** Listas grandes são paginadas no banco. A consulta escolhe primeiro os identificadores da página e só então busca os dados completos. A ordenação tem um critério de desempate estável.

**Por quê.** Trazer tudo para paginar na tela não escala. Sem desempate, registros se repetem ou somem entre páginas.

**Exemplo.** `src/lib/conexos/conexos-servidor.ts`:

```ts
const paginaDeIds =
  `(select c.id from conexos c ${ordemBase} ` +
  `offset ${pOff} rows fetch next ${pFetch} rows only) k`;
// … join com a tabela completa só para os ids da página

// `c.id` no fim mantém a página estável entre valores repetidos.
return `order by case when ${expr} is null then 1 else 0 end, ${expr} ${dir}, c.id`;
```

### 11.2 Gravação em lotes

**Regra.** Cargas e alterações em massa vão ao banco em lotes de tamanho definido, e não registro a registro.

**Por quê.** Cada ida ao banco tem um custo fixo. Com centenas de milhares de registros, gravar um a um multiplica esse custo e segura transações e travas por muito mais tempo.

**Exemplo.** Inserção em massa em `src/db/client.ts` (`bulkInsert`) e alteração em pacotes em `src/lib/conexos/import-atualizacao.ts`.

### 11.3 Trabalho pesado em segundo plano, com limite

**Regra.** Operações longas (exportação grande, relatório) rodam em segundo plano, uma por vez no servidor e uma por usuário, e a tela acompanha o andamento.

**Por quê.** Uma operação pesada não pode travar os outros usuários nem estourar o tempo da requisição.

**Exemplo.** `src/lib/conexos/exportacao-tarefas.ts`.

### 11.4 Tempo máximo e cancelamento

**Regra.** Ver a prática 3.5. Toda consulta tem tempo máximo, e a tela cancela o que não espera mais.

### 11.5 Cache só do que é imutável

**Regra.** Arquivos estáticos com o resumo do conteúdo no nome são guardados em cache por longo prazo. Respostas com dados saem com `no-store`.

**Por quê.** O cache longo é seguro porque o nome muda quando o conteúdo muda. Resposta com dado de usuário em cache intermediário é vazamento.

**Exemplo.** `start-server.mjs`: `max-age=31536000, immutable` para `/assets/`; `no-store` nas respostas dinâmicas.

### 11.6 Carregar bibliotecas pesadas sob demanda

**Regra.** Biblioteca grande usada em poucas situações é carregada só quando necessária.

**Exemplo.** A biblioteca de planilhas é carregada com `await import` no momento da exportação (`src/lib/conexos/export-xlsx.ts`).

### 11.7 Medir antes e depois, com volume real

**Regra.** Otimização parte de uma medição com volume de produção, e o resultado fica registrado junto do código.

**Por quê.** Sem medição não se sabe se a mudança ajudou, e a próxima pessoa não sabe por que o código é assim.

**Exemplo.** Roteiros `scripts/medir-*.ts`; as medições ficam nos comentários de `src/lib/conexos/conexos-servidor.ts` e de `src/db/migrations/029-indices-listas-cadastro.sql`.

### 11.8 Leitura que não espera gravação

**Regra.** Configurar o banco para que consultas de tela não fiquem bloqueadas por gravações longas.

**Exemplo.** `src/db/migrations/028-leitura-sem-espera.sql` liga a leitura por versão de linha (`READ_COMMITTED_SNAPSHOT`).

### Recomendações de melhoria (desempenho)

- **Fila de trabalhos que sobreviva a reinício.** Hoje as tarefas em segundo plano ficam na memória.
- **Teste de carga automatizado** com o número de usuários previsto.
- **Orçamento de tamanho para o pacote do navegador**, conferido no CI.

---

## 12. Documentação

### 12.1 README para quem chega

**Regra.** O README diz o que é o sistema, como subir o ambiente, como rodar as verificações e quais são os pontos delicados.

**Exemplo.** `README.md` na raiz.

### 12.2 Guia de instalação por público

**Regra.** Um guia único de instalação, com o passo a passo principal e anexos separados para cada especialista (DBA, servidor web, login corporativo, restauração de backup). Inclui pré-requisitos, verificação e problemas comuns.

**Por quê.** Cada pessoa lê só a parte dela, e a instalação não depende de quem desenvolveu.

**Exemplo.** `docs/instalacao-producao.md`, com os anexos A a E.

### 12.3 Notas de versão em formato fixo

**Regra.** Toda versão tem um documento com as mesmas seções: resumo, o que muda, o que acontece com os dados, como atualizar, o que conferir depois, limitações conhecidas e verificação feita.

**Por quê.** O formato fixo obriga a responder sempre as mesmas perguntas, inclusive "o que não foi testado".

**Exemplo.** `docs/versao-1-4-33.md`.

### 12.4 Evidências e relatórios guardados com o código

**Regra.** Relatórios de teste de invasão, de varredura e de revisão ficam no repositório, com a situação de cada achado. Um documento de evidências resume os cuidados tomados, os riscos residuais aceitos e os limites da avaliação.

**Por quê.** É o que se entrega à área de segurança e à auditoria, e o que impede refazer a mesma discussão.

**Exemplo.** `docs/evidencias-qualidade-seguranca-1-4-33.md`, `PENTEST-FINDINGS.md` e `REVISAO-2026-11-27.md`.

### 12.5 Todo script diz para que serve e como rodar

**Regra.** O cabeçalho de cada script tem o objetivo, o comando e o motivo de existir.

**Exemplo.** `scripts/verificar-autorizacao.ts` e `scripts/versao.ts` (trechos nas práticas 2.5 e 1.4).

### Recomendações de melhoria (documentação)

- **Arquivo de instruções para o assistente de código** na raiz do projeto (o modelo está em `CLAUDE-MODELO.md`).
- **Catálogo das funções do servidor** (nome, permissão exigida, entrada e saída), de preferência gerado do código.
- **Registro único de mudanças** (CHANGELOG), além das notas por versão.
- **Modelo de descrição de alteração** (o que muda, como foi testado, o que não foi testado).
- **Roteiro de resposta a incidentes** (quem acionar, como coletar os registros, como voltar a versão).
- **Verificação automática das quantidades citadas na documentação**, ou texto sem quantidade onde nada a mantém em dia.
