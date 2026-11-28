import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AccessProfile } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import { exigirPermissao } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";
import {
  comHistorico,
  fotografar,
  type Executor,
  type OpcoesHistorico,
} from "@/lib/historico/registrar";
import type { Sessao } from "@/lib/auth/sessao";
import { recusar, validar } from "./entrada";
import {
  LIMITES_TEXTO,
  conferirConcessaoDePerfil,
  conferirMudancaDePerfil,
  conferirPermissoes,
  permissoesDaoAdmin,
} from "./regras-administracao";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

type ProfileRow = {
  id: string;
  name: string;
  description: string;
  permissions: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toProfile(linha: ProfileRow): AccessProfile {
  return {
    id: linha.id,
    name: linha.name,
    description: linha.description,
    permissions: (linha.permissions ? JSON.parse(linha.permissions) : []) as Permissao[],
    isSystem: linha.isSystem,
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
  };
}

/**
 * Histórico de alterações (1.4.30). `permissions` é gravado como texto JSON na
 * ordem em que a tela mandou: na fotografia vira lista ORDENADA, para que
 * reordenar não pareça alteração e o antes/depois se leia lado a lado.
 */
async function fotografiaPerfil(executor: Executor, id: string) {
  const perfil = await fotografar(executor, "access_profiles", id);
  if (!perfil) return null;
  let permissoes: unknown = perfil.permissions;
  try {
    const lidas: unknown = JSON.parse(String(perfil.permissions ?? "[]"));
    if (Array.isArray(lidas)) permissoes = lidas.map(String).sort();
  } catch {
    // Texto que não é JSON fica como está: o histórico mostra o que havia.
  }
  return { ...perfil, permissions: permissoes };
}

function historicoPerfil(autor: Sessao, id: string): OpcoesHistorico {
  return { autor, cadastro: "perfis", registroId: id, fotografia: fotografiaPerfil };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listProfiles = createServerFn({ method: "GET" }).handler(
  async (): Promise<AccessProfile[]> => {
    const { ensureDefaultProfile } = await import("./perfil-padrao");
    await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    await ensureDefaultProfile();
    const rows = await query<ProfileRow>(
      `SELECT id, name, description, permissions,
              is_system AS isSystem,
              created_at AS createdAt, updated_at AS updatedAt
         FROM access_profiles
        ORDER BY created_at`,
    );
    return rows.map(toProfile);
  },
);

/**
 * Nome, descrição e permissões (1.4.31). A tela já não deixava nome vazio; o
 * servidor aceitava espaço em branco, texto de qualquer tamanho e qualquer
 * chave de permissão — uma chave inventada não abria nada, mas ficava gravada
 * e aparecia no histórico como se fosse permissão de verdade.
 */
const profileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Informe o nome do perfil.")
    .max(LIMITES_TEXTO.nomePerfil, `No máximo ${LIMITES_TEXTO.nomePerfil} caracteres.`),
  description: z
    .string()
    .trim()
    .max(LIMITES_TEXTO.descricaoPerfil, `No máximo ${LIMITES_TEXTO.descricaoPerfil} caracteres.`)
    .default(""),
  // O teto é folgado (hoje existem ~60 permissões): só barra lista absurda.
  permissions: z.array(z.string().max(100)).max(500),
});

const ROTULOS_PERFIL = { name: "Nome", description: "Descrição", permissions: "Permissões" };

/** Só permissões que o sistema conhece, sem repetição. Recusa 400 a desconhecida. */
async function permissoesValidas(recebidas: string[]): Promise<Permissao[]> {
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  const { permissoes, desconhecidas } = conferirPermissoes(recebidas, TODAS_PERMISSOES);
  if (desconhecidas.length)
    recusar(
      400,
      `Dados inválidos. Permissões: permissão desconhecida: ${desconhecidas.slice(0, 5).join(", ")}.`,
    );
  return permissoes as Permissao[];
}

/**
 * Perfil de sistema é intocável (decisão de 26/11/2026). A tela já o abria só
 * para leitura; agora o servidor recusa a alteração e a exclusão vindas de
 * qualquer lugar. É o perfil com todas as permissões da base nova, e a conta
 * `admin` (a de emergência do SSO) depende dele.
 */
const RECUSA_PERFIL_SISTEMA = "Perfis de sistema não podem ser alterados nem excluídos.";

export const createProfileAction = createServerFn({ method: "POST" })
  .validator(validar(profileSchema, ROTULOS_PERFIL))
  .handler(async ({ data }): Promise<AccessProfile> => {
    const sessao = await exigirPermissao("administracao.acessar");
    const permissoes = await permissoesValidas(data.permissions);
    // Só concede o que tem (1.4.31): sem isto, quem só tinha `acessar` criava
    // um perfil com todas as permissões e se colocava nele. As permissões do
    // autor saem do banco a cada requisição (`sessaoAtual`).
    const recusa = conferirConcessaoDePerfil({
      autor: sessao.permissoes,
      perfilAutor: "",
      perfilId: null,
      atuais: [],
      novas: permissoes,
    });
    if (recusa) recusar(403, recusa);
    const { nanoid } = await import("nanoid");
    const now = new Date();
    const id = nanoid();
    await comHistorico(historicoPerfil(sessao, id), (executor) =>
      executor.execute(
        `INSERT INTO access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
         VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
        [id, data.name, data.description, JSON.stringify(permissoes), false, now, now],
      ),
    );
    return {
      id,
      name: data.name,
      description: data.description,
      permissions: permissoes,
      isSystem: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  });

export const updateProfileAction = createServerFn({ method: "POST" })
  .validator(
    validar(z.object({ id: z.string().min(1).max(150), ...profileSchema.shape }), ROTULOS_PERFIL),
  )
  .handler(async ({ data }): Promise<AccessProfile> => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    const { lerEstadoAdministracao } = await import("./guarda-admin");
    const permissoes = await permissoesValidas(data.permissions);
    const now = new Date();
    await comHistorico(historicoPerfil(sessao, data.id), async (executor) => {
      // Lido na transação, com as linhas travadas: ver `guarda-admin.ts`.
      const estado = await lerEstadoAdministracao(executor);
      const atual = estado.perfis.get(data.id);
      if (!atual) recusar(404, "Perfil não encontrado.");
      if (atual.sistema) recusar(403, RECUSA_PERFIL_SISTEMA);
      const eu = estado.usuarios.find((usuario) => usuario.id === sessao.userId);
      const perfilAutor = eu?.perfilId ?? "";
      // O perfil DO CADASTRO do autor também é "o próprio perfil" (revisão da
      // 1.4.33): quem é administrador pelo grupo do AD acrescentava permissões
      // ao perfil do cadastro dele e as mantinha depois de sair do grupo.
      const proprioParaConcessao = eu?.perfilBaseId === data.id ? data.id : perfilAutor;
      // Só concede o que tem, e o próprio perfil não ganha permissão (1.4.31):
      // era assim que quem só tinha `acessar` virava administrador completo.
      // Conta só o que ENTRA; tirar continua livre, com as guardas abaixo.
      const recusaConcessao = conferirConcessaoDePerfil({
        autor: sessao.permissoes,
        perfilAutor: proprioParaConcessao,
        perfilId: data.id,
        atuais: atual.permissoes,
        novas: permissoes,
        // Perfil em uso com permissões que o autor não tem: editá-lo seria
        // gerir um usuário mais poderoso (revisão da 1.4.31).
        // Em uso também como perfil do cadastro (1.4.33): é para ele que o
        // usuário volta quando sai do grupo do AD.
        emUso: estado.usuarios.some(
          (usuario) => usuario.perfilId === data.id || usuario.perfilBaseId === data.id,
        ),
      });
      if (recusaConcessao) recusar(403, recusaConcessao);
      // Tirar `administracao.acessar` do perfil: nem do próprio perfil, nem do
      // perfil do último administrador ativo (1.4.31).
      const recusa = conferirMudancaDePerfil({
        usuarios: estado.usuarios,
        perfilEhAdmin: estado.perfilEhAdmin,
        perfilAutor,
        perfilId: data.id,
        novoEhAdmin: permissoesDaoAdmin(permissoes),
      });
      if (recusa) recusar(409, recusa);
      await executor.execute(
        `UPDATE access_profiles
            SET name = @p1, description = @p2, permissions = @p3, updated_at = @p4
          WHERE id = @p0`,
        [data.id, data.name, data.description, JSON.stringify(permissoes), now],
      );
    });
    const rows = await query<ProfileRow>(
      `SELECT id, name, description, permissions,
              is_system AS isSystem,
              created_at AS createdAt, updated_at AS updatedAt
         FROM access_profiles
        WHERE id = @p0`,
      [data.id],
    );

    // Avisa quem está com o sistema aberto e usa este perfil. A autorização já
    // valia a partir do UPDATE acima — `sessaoAtual()` relê o perfil a cada
    // requisição; o que o aviso conserta é a TELA, que até então só se ajustava
    // no próximo login ou num F5. Falhar aqui não pode derrubar o salvamento:
    // o perfil já está gravado, e o pior caso sem o aviso é a tela do usuário
    // ficar velha por até 60 s, que é o intervalo do poll do cliente.
    try {
      const { publicarParaPerfil, EVENTO_PERMISSOES } = await import("@/lib/eventos/hub");
      await publicarParaPerfil(data.id, EVENTO_PERMISSOES);
    } catch (erro) {
      avisar("eventos.aviso_nao_publicado", erro, { aviso: "permissões" });
    }

    return toProfile(rows[0]);
  });

export const deleteProfileAction = createServerFn({ method: "POST" })
  .validator(validar(z.object({ id: z.string().min(1).max(150) })))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { queryOne } = await import("@/db/client");
    const perfil = await queryOne<{ isSystem: boolean }>(
      `SELECT is_system AS isSystem FROM access_profiles WHERE id = @p0`,
      [data.id],
    );
    if (!perfil) recusar(404, "Perfil não encontrado.");
    if (perfil.isSystem) recusar(403, RECUSA_PERFIL_SISTEMA);
    // Bloqueia a exclusão de um perfil em uso (a FK do banco rejeitaria de
    // qualquer forma; aqui devolvemos uma mensagem clara antes de tentar).
    // Perfil sem usuário não conta para a guarda do último administrador:
    // excluí-lo não tira o acesso de ninguém.
    // Conta os dois usos (1.4.33): o perfil em vigor e o perfil do cadastro,
    // que também tem FK (migração 054).
    const inUse = await queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM managed_users WHERE profile_id = @p0 OR perfil_base_id = @p0`,
      [data.id],
    );
    if ((inUse?.n ?? 0) > 0) {
      recusar(
        409,
        `Não é possível excluir: há ${inUse!.n} usuário(s) usando este perfil. ` +
          "Troque o perfil deles antes (inclusive dos inativos, e o perfil do cadastro de " +
          "quem está com outro pelo grupo do AD).",
      );
    }
    // Perfil que um mapeamento de grupo do login pela conta da empresa aponta
    // (1.4.33): sem ele, a entrada de quem está nesse grupo falharia. O
    // mapeamento mora na configuração do SSO (JSON), então o banco não barra.
    const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");
    const mapeamentos = (await lerSsoConfig()).mapeamentos.filter(
      (mapeamento) => mapeamento.perfilId === data.id,
    ).length;
    if (mapeamentos)
      recusar(
        409,
        "Não é possível excluir: este perfil está em " +
          `${mapeamentos} mapeamento(s) de grupo do login pela conta da empresa. ` +
          "Troque o mapeamento em Administração › Configurações antes.",
      );
    await comHistorico(historicoPerfil(sessao, data.id), (executor) =>
      executor.execute(`DELETE FROM access_profiles WHERE id = @p0`, [data.id]),
    );
    return { ok: true };
  });
