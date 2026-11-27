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
 * Não é `administracao.configuracoes`. Quem tem `acessar` consegue criar um
 * perfil com qualquer permissão e se colocar nele — inclusive
 * `configuracoes` —, então basta proteger `acessar` para a Administração
 * sempre ter saída. Exigir também `configuracoes` recusaria bases em que o
 * cliente separou "cuida de usuários" de "cuida do SMTP/SSO", sem ganho.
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
  perfilId: string;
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
