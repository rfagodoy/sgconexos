/**
 * Regras da Administração que o SERVIDOR impõe (1.4.31) — funções puras.
 *
 * Um analista do cliente, autenticado, chamou os server functions direto
 * (Python) e gravou o que a tela recusaria. As permissões já funcionavam; o
 * que faltava era o servidor aplicar as regras da tela e impedir que a
 * Administração fique sem ninguém para administrá-la. A decisão de cada
 * recusa (perfil de sistema intocável, último administrador protegido,
 * ninguém tira o próprio acesso) é de 26/11/2026.
 *
 * Ficam aqui, sem banco, para o teste unitário cobrir a conta que decide.
 */

/**
 * O que faz de alguém administrador: a permissão que abre Usuários e Perfis.
 *
 * Não é `administracao.configuracoes`: exigir também `configuracoes` recusaria
 * bases em que o cliente separou "cuida de usuários" de "cuida do SMTP/SSO".
 * Até a 1.4.31 quem tinha `acessar` criava um perfil com qualquer permissão e
 * se colocava nele; desde então só concede o que já tem (ver "Só concede o que
 * tem", abaixo). A saída da Administração continua garantida pelo perfil de
 * sistema, intocável e com todas as permissões.
 */
export const PERMISSAO_ADMIN = "administracao.acessar";

// ─── Limites (1.4.31) ────────────────────────────────────────────────────────
//
// Escolhidos bem acima do uso real medido na base de desenvolvimento em
// 26/11/2026 (maior visão: 4,8 KB; maior preferência: 5,8 KB; usuário com mais
// preferências: 9). Existem para recusar o abuso (gravar megabytes, milhares de
// chaves), não para apertar o uso normal.

/** Tamanho dos textos, em caracteres. Nome/e-mail: NVARCHAR(450) no banco. */
export const LIMITES_TEXTO = {
  nomeUsuario: 450,
  email: 450,
  nomePerfil: 450,
  descricaoPerfil: 1000,
} as const;

/** Mesma faixa de `changePasswordAction`: a senha posta pelo administrador não é mais fraca. */
export const SENHA_MIN = 8;
export const SENHA_MAX = 200;

/** Visões da grade. A `config` inteira serializada, e cada mapa dela. */
export const LIMITES_VISAO = {
  configBytes: 1024 * 1024,
  chavesPorMapa: 1000,
  tamanhoChave: 200,
  larguraMin: 20,
  larguraMax: 2000,
  posicaoMax: 10_000,
} as const;

/** Preferências por usuário. */
export const LIMITES_PREFERENCIA = {
  valorBytes: 256 * 1024,
  chavesPorUsuario: 200,
} as const;

/** Tamanho do texto em bytes (UTF-8). */
export function bytesDoTexto(texto: string): number {
  return new TextEncoder().encode(texto).length;
}

// ─── Permissões do perfil ────────────────────────────────────────────────────

/**
 * Confere a lista de permissões enviada: só chaves conhecidas, sem repetição.
 * Devolve a lista limpa (na ordem recebida) e as desconhecidas, se houver.
 */
export function conferirPermissoes(
  recebidas: ReadonlyArray<string>,
  conhecidas: ReadonlyArray<string>,
): { permissoes: string[]; desconhecidas: string[] } {
  const validas = new Set(conhecidas);
  const vistas = new Set<string>();
  const permissoes: string[] = [];
  const desconhecidas: string[] = [];
  for (const chave of recebidas) {
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    if (validas.has(chave)) permissoes.push(chave);
    else desconhecidas.push(chave);
  }
  return { permissoes, desconhecidas };
}

/** O JSON de `access_profiles.permissions` dá acesso à Administração? */
export function permissoesDaoAdmin(permissoes: string | ReadonlyArray<string> | null): boolean {
  if (permissoes === null) return false;
  if (typeof permissoes !== "string") return permissoes.includes(PERMISSAO_ADMIN);
  try {
    const lista: unknown = JSON.parse(permissoes);
    return Array.isArray(lista) && lista.includes(PERMISSAO_ADMIN);
  } catch {
    return false;
  }
}

// ─── Último administrador e o próprio acesso ─────────────────────────────────

export interface UsuarioParaContagem {
  id: string;
  ativo: boolean;
  /** O perfil EM VIGOR (`profile_id`): é ele que dá ou não o acesso. */
  perfilId: string;
  /**
   * O perfil do cadastro (1.4.33), quando difere do em vigor. As contagens
   * não o usam; serve para saber se um perfil está em uso por alguém.
   */
  perfilBaseId?: string;
}

/** Ids dos usuários ativos cujo perfil dá acesso à Administração. */
export function administradoresAtivos(
  usuarios: ReadonlyArray<UsuarioParaContagem>,
  perfilEhAdmin: (perfilId: string) => boolean,
): string[] {
  return usuarios
    .filter((usuario) => usuario.ativo && perfilEhAdmin(usuario.perfilId))
    .map((usuario) => usuario.id);
}

export const RECUSA_ULTIMO_ADMIN =
  "Esta alteração deixaria o sistema sem nenhum usuário ativo com acesso à Administração. " +
  "Dê esse acesso a outro usuário antes.";
export const RECUSA_INATIVAR_A_SI =
  "Você não pode inativar o seu próprio usuário. Peça a outro administrador.";
export const RECUSA_PROPRIO_PERFIL =
  "Você não pode trocar o seu próprio perfil por um sem acesso à Administração. " +
  "Peça a outro administrador.";
export const RECUSA_PROPRIO_PERFIL_PERMISSAO =
  "Você não pode tirar o acesso à Administração do perfil que você mesmo usa. " +
  "Peça a outro administrador.";

/**
 * Inclusão ou alteração de UM usuário. `null` = pode; senão, a frase da recusa.
 * `alvo` sem correspondente em `usuarios` é inclusão.
 */
export function conferirMudancaDeUsuario(entrada: {
  usuarios: ReadonlyArray<UsuarioParaContagem>;
  perfilEhAdmin: (perfilId: string) => boolean;
  autorId: string;
  alvo: UsuarioParaContagem;
}): string | null {
  const { usuarios, perfilEhAdmin, autorId, alvo } = entrada;
  if (alvo.id === autorId) {
    if (!alvo.ativo) return RECUSA_INATIVAR_A_SI;
    if (!perfilEhAdmin(alvo.perfilId)) return RECUSA_PROPRIO_PERFIL;
  }
  const antes = administradoresAtivos(usuarios, perfilEhAdmin);
  const depois = administradoresAtivos(
    [...usuarios.filter((usuario) => usuario.id !== alvo.id), alvo],
    perfilEhAdmin,
  );
  // Só recusa quem PIORA a situação: uma base que já está sem administrador
  // (editada à mão) não fica travada para quem conserta outra coisa.
  if (depois.length === 0 && antes.length > 0) return RECUSA_ULTIMO_ADMIN;
  return null;
}

/** Troca das permissões de UM perfil. `null` = pode; senão, a frase da recusa. */
export function conferirMudancaDePerfil(entrada: {
  usuarios: ReadonlyArray<UsuarioParaContagem>;
  perfilEhAdmin: (perfilId: string) => boolean;
  perfilAutor: string;
  perfilId: string;
  novoEhAdmin: boolean;
}): string | null {
  const { usuarios, perfilEhAdmin, perfilAutor, perfilId, novoEhAdmin } = entrada;
  if (novoEhAdmin || !perfilEhAdmin(perfilId)) return null;
  if (perfilAutor === perfilId) return RECUSA_PROPRIO_PERFIL_PERMISSAO;
  const depois = (id: string) => (id === perfilId ? novoEhAdmin : perfilEhAdmin(id));
  const antes = administradoresAtivos(usuarios, perfilEhAdmin);
  if (antes.length > 0 && administradoresAtivos(usuarios, depois).length === 0)
    return RECUSA_ULTIMO_ADMIN;
  return null;
}

// ─── Só concede o que tem (1.4.31) ───────────────────────────────────────────
//
// O teste de invasão de 27/11/2026 achou a escalada: um usuário cujo perfil só
// tinha `administracao.acessar` deu todas as permissões ao próprio perfil — ou
// criou um perfil com todas e se colocou nele — e ganhou `historico` e
// `configuracoes`. A regra: o autor só concede o que ele mesmo tem. Tirar
// permissão continua livre (sujeito às guardas do último administrador), e o
// administrador do perfil de sistema, que tem todas, não perde nada.

/** As permissões de `pedidas` que o autor NÃO tem, na ordem recebida. */
export function permissoesQueFaltam(
  autor: ReadonlySet<string>,
  pedidas: Iterable<string>,
): string[] {
  return [...new Set(pedidas)].filter((permissao) => !autor.has(permissao));
}

/**
 * O JSON de `access_profiles.permissions` como lista; ilegível vira vazia.
 *
 * Com `conhecidas`, descarta as chaves que o sistema não conhece mais (revisão
 * da 1.4.31): uma chave aposentada esquecida no JSON de um perfil faria o
 * usuário dele parecer "acima" de qualquer administrador — nem o perfil de
 * sistema a tem — e ninguém mais conseguiria geri-lo.
 */
export function listaDePermissoes(
  permissoes: string | ReadonlyArray<string> | null,
  conhecidas?: ReadonlyArray<string>,
): string[] {
  let lista: string[];
  if (permissoes === null) lista = [];
  else if (typeof permissoes !== "string") lista = [...permissoes];
  else {
    try {
      const lido: unknown = JSON.parse(permissoes);
      lista = Array.isArray(lido) ? lido.map(String) : [];
    } catch {
      lista = [];
    }
  }
  if (!conhecidas) return lista;
  const validas = new Set(conhecidas);
  return lista.filter((chave) => validas.has(chave));
}

/** Mostra até cinco chaves na frase da recusa; o resto vira "e mais N". */
function listarNaFrase(chaves: ReadonlyArray<string>): string {
  const mostradas = chaves.slice(0, 5).join(", ");
  return chaves.length > 5 ? `${mostradas} e mais ${chaves.length - 5}` : mostradas;
}

export const RECUSA_PROPRIO_PERFIL_DO_CADASTRO =
  "Você não pode trocar o seu próprio perfil do cadastro por um com permissões que ele " +
  "não tem hoje. Peça a outro administrador.";
export const RECUSA_AMPLIAR_PROPRIO_PERFIL =
  "Você não pode acrescentar permissões ao perfil que você mesmo usa. " +
  "Peça a outro administrador.";

export function recusaConcederSemTer(faltam: ReadonlyArray<string>): string {
  return (
    `Você não pode conceder permissões que você não tem: ${listarNaFrase(faltam)}. ` +
    "Peça a um administrador que as tenha."
  );
}

export function recusaAtribuirPerfil(faltam: ReadonlyArray<string>): string {
  return (
    "Você não pode dar a um usuário um perfil com permissões que você não tem: " +
    `${listarNaFrase(faltam)}. Peça a um administrador que as tenha.`
  );
}

export function recusaAlterarPerfilAcima(faltam: ReadonlyArray<string>): string {
  return (
    `Este perfil está em uso e tem permissões que você não tem (${listarNaFrase(faltam)}). ` +
    "Só um administrador com essas permissões pode alterá-lo."
  );
}

export function recusaGerirUsuarioAcima(faltam: ReadonlyArray<string>): string {
  return (
    `Este usuário tem permissões que você não tem (${listarNaFrase(faltam)}). ` +
    "Só um administrador com essas permissões pode alterá-lo."
  );
}

/**
 * Inclusão (`perfilId` nulo, `atuais` vazio) ou alteração das permissões de UM
 * perfil. Conta o que ENTRA: um perfil SEM usuários que já tinha uma permissão
 * que o autor não tem continua editável (e ela pode ser tirada), só não pode
 * ganhar outra. No próprio perfil nada entra — o autor tem exatamente as
 * permissões dele, então qualquer acréscimo seria algo que ele não tem; a
 * frase própria diz isso com clareza.
 *
 * Perfil EM USO (`emUso`) com permissões que o autor não tem fica fora do
 * alcance dele (revisão da 1.4.31): editá-lo seria gerir, pelo perfil, um
 * usuário mais poderoso — por exemplo, tirar `historico` do administrador
 * completo. É a mesma regra de `conferirGestaoDeUsuario`.
 * `null` = pode; senão, a frase da recusa.
 */
export function conferirConcessaoDePerfil(entrada: {
  autor: ReadonlySet<string>;
  perfilAutor: string;
  perfilId: string | null;
  atuais: ReadonlyArray<string>;
  novas: ReadonlyArray<string>;
  emUso?: boolean;
}): string | null {
  const { autor, perfilAutor, perfilId, atuais, novas, emUso } = entrada;
  if (perfilId !== null && perfilId !== perfilAutor && emUso) {
    const acima = permissoesQueFaltam(autor, atuais);
    if (acima.length) return recusaAlterarPerfilAcima(acima);
  }
  const jaTinha = new Set(atuais);
  const entram = novas.filter((permissao) => !jaTinha.has(permissao));
  if (!entram.length) return null;
  if (perfilId !== null && perfilId === perfilAutor) return RECUSA_AMPLIAR_PROPRIO_PERFIL;
  const faltam = permissoesQueFaltam(autor, entram);
  return faltam.length ? recusaConcederSemTer(faltam) : null;
}

/**
 * Pôr um perfil num usuário (inclusão, troca de perfil, inclusive o próprio):
 * o perfil inteiro tem de caber nas permissões do autor. `null` = pode.
 */
export function conferirAtribuicaoDePerfil(entrada: {
  autor: ReadonlySet<string>;
  permissoesDoPerfil: ReadonlyArray<string>;
}): string | null {
  const faltam = permissoesQueFaltam(entrada.autor, entrada.permissoesDoPerfil);
  return faltam.length ? recusaAtribuirPerfil(faltam) : null;
}

/**
 * Alterar um usuário que JÁ tem permissões além das do autor — trocar o
 * e-mail, a senha, o login, reativá-lo, mandar senha nova por e-mail. Sem esta
 * regra a escalada voltava por outro caminho: o autor punha o próprio e-mail
 * no cadastro do administrador completo, pedia "Gerar nova senha e reenviar" e
 * entrava como ele. `null` = pode.
 */
export function conferirGestaoDeUsuario(entrada: {
  autor: ReadonlySet<string>;
  permissoesDoAlvo: ReadonlyArray<string>;
}): string | null {
  const faltam = permissoesQueFaltam(entrada.autor, entrada.permissoesDoAlvo);
  return faltam.length ? recusaGerirUsuarioAcima(faltam) : null;
}

// ─── Dois perfis por usuário e o login pela conta da empresa (1.4.33) ────────
//
// Revisão de 27/11/2026 (S1): o perfil do grupo do AD era gravado por cima do
// perfil escolhido na tela de Usuários, e quem saía do grupo continuava com
// ele. Agora o usuário tem o perfil DO CADASTRO (`perfil_base_id`, só a tela
// de Usuários grava) e o perfil EM VIGOR (`profile_id`, que a sessão e as
// guardas leem). O login pela conta da empresa recalcula o perfil em vigor a
// cada entrada, a partir dos grupos, e nunca toca no perfil do cadastro.

/**
 * O perfil em vigor de quem acabou de entrar pela conta da empresa: o do
 * PRIMEIRO mapeamento cujo grupo a pessoa tem (a ordem da lista é a
 * prioridade); sem nenhum, o perfil do cadastro. Grupo sem diferença de caixa.
 */
export function perfilPeloSso(entrada: {
  grupos: ReadonlyArray<string>;
  mapeamentos: ReadonlyArray<{ grupo: string; perfilId: string }>;
  perfilDoCadastro: string;
}): { perfilId: string; peloGrupo: boolean } {
  const grupos = new Set(entrada.grupos.map((grupo) => grupo.trim().toLowerCase()));
  const casou = entrada.mapeamentos.find((mapeamento) =>
    grupos.has(mapeamento.grupo.trim().toLowerCase()),
  );
  return casou
    ? { perfilId: casou.perfilId, peloGrupo: true }
    : { perfilId: entrada.perfilDoCadastro, peloGrupo: false };
}

/**
 * O e-mail que o provedor mandou pode ir para o cadastro? (S6) Só quando veio
 * preenchido, cabe na coluna e não é o e-mail de OUTRO usuário: o e-mail é
 * único desde a 1.4.31 (o login por e-mail escolhe a conta mais antiga quando
 * há dois iguais), e a tela de Usuários já recusava a repetição. Quando não
 * pode, fica o e-mail gravado — e a pessoa entra do mesmo jeito.
 */
export function aceitaEmailDoProvedor(email: string, emUsoPorOutro: boolean): boolean {
  const limpo = email.trim();
  return limpo.length > 0 && limpo.length <= LIMITES_TEXTO.email && !emUsoPorOutro;
}

/**
 * O autor tem TODAS as permissões do sistema? (S2) É o que se exige para
 * trocar a identidade do provedor de login: quem aponta o SSO para um provedor
 * seu entra como qualquer usuário, inclusive o administrador completo — é, na
 * prática, conceder todas as permissões. Mesma ideia de "só concede o que tem".
 */
export function temTodasAsPermissoes(
  autor: ReadonlySet<string>,
  todas: ReadonlyArray<string>,
): boolean {
  return todas.every((permissao) => autor.has(permissao));
}

// ─── Login (1.4.31) ──────────────────────────────────────────────────────────
//
// O teste de invasão viu logins com espaço e com HTML aceitos. Vale só para o
// login NOVO ou ALTERADO: os que já existem continuam entrando e editáveis sem
// trocar o login. Cabe o que o SSO manda — `preferred_username`/`upn` é
// `usuario@dominio` e o `sub` do Entra é base64url; o `DOMINIO\usuario` do
// Windows não é lido por `sso-servidor.ts`.

export const LOGIN_PERMITIDO = /^[a-z0-9._@-]+$/i;
export const RECUSA_LOGIN_CARACTERES = "Use só letras sem acento, números e . _ - @ (sem espaços).";

/** O login (já sem espaços nas pontas) só tem os caracteres permitidos? */
export function loginTemCaracteresPermitidos(login: string): boolean {
  return LOGIN_PERMITIDO.test(login);
}

// ─── SMTP (1.4.31) ───────────────────────────────────────────────────────────

/**
 * Portas aceitas no servidor de e-mail. O "Testar conexão" abre conexão com
 * o host e a porta informados: com qualquer porta, servia para sondar serviços
 * internos a partir do servidor da aplicação (teste de invasão de 27/11/2026).
 * 25 (SMTP), 465 (SMTPS), 587 (submissão) e 2525 (alternativa comum dos
 * provedores) cobrem os servidores de e-mail de verdade.
 */
export const PORTAS_SMTP: ReadonlyArray<number> = [25, 465, 587, 2525];
export const RECUSA_PORTA_SMTP = `Use uma porta de servidor de e-mail: ${PORTAS_SMTP.join(", ")}.`;

export function portaSmtpPermitida(porta: number): boolean {
  return PORTAS_SMTP.includes(porta);
}
