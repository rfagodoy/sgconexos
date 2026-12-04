/**
 * Server functions da Conferência com o SharePoint (1.1.15). Todas exigem
 * `conexos.conferir_sharepoint` — a permissão nasce só no Administrador
 * (migração 031).
 *
 * O ENVIO da planilha não está aqui: vai pela rota `CAMINHO_ENVIO_CONFERENCIA`
 * (`rota.ts`), que recebe o arquivo cru e deixa a tela medir o envio.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { execute, query, queryOne } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";
import type { Campo } from "./colunas";
import type { GeracaoCarga, PlanoCarga } from "./carga-corrigida-tipos";
import { estadoReal } from "./em-execucao";
import type { Motivo, ResumoConferencia, StatusConferencia } from "./tipos";

const PERMISSAO = "conexos.conferir_sharepoint" as const;

export interface ItemHistorico {
  id: string;
  criadoEm: string;
  usuarioNome: string;
  arquivoNome: string | null;
  arquivoTamanho: number | null;
  arquivoHash: string | null;
  alcance: "BASE" | "CARGA";
  cargaNome: string | null;
  status: StatusConferencia;
  motivos: number;
  comDiferenca: number;
}

export interface ColunasPendentes {
  cabecalho: string[];
  exemplos: string[][];
  faltando: Campo[];
}

export interface Conferencia extends ItemHistorico {
  mensagem: string | null;
  andamento: { fase: string; feitas?: number; total?: number } | null;
  resumo: (ResumoConferencia & { repetidos?: number }) | null;
  motivosLista: Motivo[];
  colunasPendentes: ColunasPendentes | null;
}

const ler = <T>(texto: string | null | undefined): T | null => {
  try {
    return texto ? (JSON.parse(texto) as T) : null;
  } catch {
    return null;
  }
};

/**
 * O cabeçalho da conferência. `vivo` (1.4.36): ela tem dono vivo, de qualquer
 * máquina (`sqlDonoVivo`, com `pEu`/`pNome` = `instancia()`/`nomeInstancia()`).
 */
const selectCab = async (pEu: string, pNome: string) => {
  const { sqlDonoVivo } = await import("@/lib/trava-com-dono");
  return `
  select c.id, c.criado_em, coalesce(c.usuario_nome, c.usuario) as usuario_nome, c.arquivo_nome,
         c.arquivo_tamanho, c.arquivo_hash, c.alcance, c.status, c.mensagem, c.andamento, c.resumo, c.colunas,
         case when ${sqlDonoVivo(pEu, pNome)} then 1 else 0 end as vivo,
         (select top 1 a.arquivo_nome from conexos_audit a where a.import_id = c.import_id) as carga_nome,
         (select count(*) from conferencias_motivos m where m.conferencia_id = c.id and m.chave not like 'so[_]%') as motivos
    from conferencias c`;
};

/** `instancia()` e `nomeInstancia()`, os parâmetros de `sqlDonoVivo`. */
const euENome = async (): Promise<[string, string]> => {
  const { instancia, nomeInstancia } = await import("@/lib/instancia");
  return [instancia(), nomeInstancia()];
};

type LinhaCab = {
  id: string;
  criado_em: Date;
  usuario_nome: string;
  arquivo_nome: string | null;
  arquivo_tamanho: number | null;
  arquivo_hash: string | null;
  alcance: "BASE" | "CARGA";
  status: StatusConferencia;
  mensagem: string | null;
  andamento: string | null;
  resumo: string | null;
  colunas: string | null;
  carga_nome: string | null;
  motivos: number;
  vivo: number | boolean;
};

/**
 * "Em andamento" só com dono vivo; parada, vira ERRO (1.4.1). Desde a 1.4.36
 * o dono vem do banco: a conferência que roda na OUTRA máquina não é parada.
 */
const EM_ANDAMENTO: readonly StatusConferencia[] = ["LENDO", "COMPARANDO"];
const estado = (linha: LinhaCab) =>
  estadoReal({ ...linha, vivo: Boolean(Number(linha.vivo)) }, EM_ANDAMENTO);

function item(linha: LinhaCab): ItemHistorico {
  const resumo = ler<ResumoConferencia>(linha.resumo);
  return {
    id: linha.id,
    criadoEm: new Date(linha.criado_em).toISOString(),
    usuarioNome: linha.usuario_nome,
    arquivoNome: linha.arquivo_nome,
    arquivoTamanho: linha.arquivo_tamanho == null ? null : Number(linha.arquivo_tamanho),
    arquivoHash: linha.arquivo_hash,
    alcance: linha.alcance,
    cargaNome: linha.carga_nome,
    status: estado(linha).status,
    motivos: Number(linha.motivos ?? 0),
    comDiferenca: resumo?.comDiferenca ?? 0,
  };
}

export const listarConferencias = createServerFn({ method: "GET" }).handler(
  async (): Promise<ItemHistorico[]> => {
    await exigirPermissao(PERMISSAO);
    const rows = await query<LinhaCab>(
      `${await selectCab("@p0", "@p1")} order by c.criado_em desc offset 0 rows fetch next 50 rows only`,
      await euENome(),
    );
    return rows.map(item);
  },
);

export const obterConferencia = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<Conferencia | null> => {
    await exigirPermissao(PERMISSAO);
    const linha = await queryOne<LinhaCab>(`${await selectCab("@p1", "@p2")} where c.id = @p0`, [
      data.id,
      ...(await euENome()),
    ]);
    if (!linha) return null;
    const motivos =
      linha.status === "PRONTA"
        ? (
            await query<{ dados: string }>(
              `select dados from conferencias_motivos where conferencia_id = @p0 order by ordem`,
              [data.id],
            )
          ).map((motivo) => JSON.parse(motivo.dados) as Motivo)
        : [];
    const colunas = ler<ColunasPendentes>(linha.colunas);
    const situacao = estado(linha);
    return {
      ...item(linha),
      mensagem: situacao.mensagem,
      andamento: situacao.parada ? null : ler(linha.andamento),
      resumo: ler(linha.resumo),
      motivosLista: motivos,
      colunasPendentes:
        linha.status === "COLUNAS" && colunas
          ? { cabecalho: colunas.cabecalho, exemplos: colunas.exemplos, faltando: colunas.faltando }
          : null,
    };
  });

/**
 * O usuário apontou as colunas que o sistema não reconheceu. `null` = "não
 * está na planilha": a conferência segue sem aquela coluna. As escolhas valem
 * para as próximas conferências, de todo mundo.
 */
export const responderColunas = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().min(1),
      escolhas: z.record(z.string(), z.string().nullable()),
    }),
  )
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const sessao = await exigirPermissao(PERMISSAO);
    const conferencia = await queryOne<{ status: string; colunas: string | null }>(
      `select status, colunas from conferencias where id = @p0`,
      [data.id],
    );
    if (!conferencia || conferencia.status !== "COLUNAS") return { ok: false };
    const colunas = ler<Record<string, unknown>>(conferencia.colunas) ?? {};
    const ignorados: string[] = [];
    for (const [campo, cabecalho] of Object.entries(data.escolhas)) {
      if (!cabecalho) {
        ignorados.push(campo);
        continue;
      }
      await execute(
        `merge conferencias_colunas as t
         using (select @p0 as campo) as s on t.campo = s.campo
         when matched then update set cabecalho = @p1, escolhido_por = @p2, escolhido_em = sysdatetimeoffset()
         when not matched then insert (campo, cabecalho, escolhido_por) values (@p0, @p1, @p2);`,
        [campo, cabecalho.slice(0, 400), sessao.login],
      );
    }
    // (1.4.36) Retoma com a posse deste processo, numa instrução só: de dois
    // cliques (ou das duas máquinas), um retoma e o outro recebe `false`. A
    // execução que parou em COLUNAS já devolveu a posse; enquanto não devolve,
    // a conferência ainda é dela. A planilha está no banco: qualquer máquina
    // retoma. Retomar é voltar a LENDO: vale o "uma por vez" do envio, com a
    // mesma trava (`updlock, holdlock`, só durante esta instrução).
    const { sqlDonoVivo, sqlTomarPosse } = await import("@/lib/trava-com-dono");
    // Lido ANTES do update: a desistência local conta daqui (`iniciarPulso`).
    const tomadaEm = Date.now();
    const [eu, maquina] = await euENome();
    const retomou = await execute(
      `update conferencias set status = 'LENDO', colunas = @p1, ${sqlTomarPosse("@p2")}
        where id = @p0 and status = 'COLUNAS' and not ${sqlDonoVivo("@p2", "@p3")}
          and not exists (
            select 1 from conferencias o with (updlock, holdlock)
             where o.status in ('LENDO', 'COMPARANDO') and o.id <> @p0
               -- dono e vivo_ate sem prefixo aqui são os de o (o escopo mais interno).
               and ${sqlDonoVivo("@p2", "@p3")})`,
      [data.id, JSON.stringify({ ...colunas, ignorados, respondido: true }), eu, maquina],
    );
    if (!retomou) {
      // Recusada pelo "uma por vez": a mesma recusa do envio (409).
      const outra = await queryOne<{ usuario_nome: string | null }>(
        `select top 1 coalesce(usuario_nome, usuario) as usuario_nome from conferencias
          where status in ('LENDO', 'COMPARANDO') and id <> @p0 and ${sqlDonoVivo("@p1", "@p2")}`,
        [data.id, eu, maquina],
      );
      if (outra) {
        const { recusar } = await import("@/lib/admin/entrada");
        recusar(
          409,
          `Já há uma conferência em andamento (${outra.usuario_nome ?? "outro usuário"}). Aguarde ela terminar.`,
        );
      }
      return { ok: false };
    }
    const { executarConferencia } = await import("./execucao");
    void executarConferencia(data.id, tomadaEm);
    return { ok: true };
  });

/** Desiste de uma conferência parada na escolha de colunas. */
export const cancelarConferencia = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    await exigirPermissao(PERMISSAO);
    // A planilha guardada (1.4.36: no banco) vai junto, ON DELETE CASCADE.
    // Só a parada em COLUNAS que ninguém está retomando.
    const { sqlDonoVivo } = await import("@/lib/trava-com-dono");
    const apagou = await execute(
      `delete from conferencias
        where id = @p0 and status = 'COLUNAS' and not ${sqlDonoVivo("@p1", "@p2")}`,
      [data.id, ...(await euENome())],
    );
    return { ok: apagou > 0 };
  });

// ── Carga corrigida (1.4.0) ─────────────────────────────────────────────────
// O trabalho mora em `carga-corrigida.ts`, carregado só no servidor.

/** O que dá para corrigir na planilha da carga, e o que fica pendente. */
export const planoCargaCorrigida = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<PlanoCarga> => {
    await exigirPermissao(PERMISSAO);
    const { planoCargaCorrigida: plano } = await import("./carga-corrigida");
    return plano(data.id);
  });

/** Dispara a geração em segundo plano; a tela acompanha pelo andamento. */
export const gerarCargaCorrigida = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().min(1),
      escolhas: z
        .array(
          z.object({ chave: z.string().min(1).max(200), valor: z.string().max(100).optional() }),
        )
        .max(500),
    }),
  )
  .handler(async ({ data }): Promise<{ id: string }> => {
    const sessao = await exigirPermissao(PERMISSAO);
    const { iniciarGeracao } = await import("./carga-corrigida");
    return iniciarGeracao(data.id, data.escolhas, sessao);
  });

export const andamentoCargaCorrigida = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<GeracaoCarga | null> => {
    await exigirPermissao(PERMISSAO);
    const { obterGeracao } = await import("./carga-corrigida");
    return obterGeracao(data.id);
  });

export interface CargaParaConferir {
  importId: string;
  arquivoNome: string;
  criadoEm: string;
  quantidade: number;
}

/** As importações aplicadas (e não desfeitas), para "Comparar com uma importação". */
export const cargasParaConferir = createServerFn({ method: "GET" }).handler(
  async (): Promise<CargaParaConferir[]> => {
    await exigirPermissao(PERMISSAO);
    const rows = await query<{
      import_id: string;
      arquivo_nome: string | null;
      criado_em: Date;
      quantidade: number;
    }>(
      `select top 30 a.import_id, a.arquivo_nome, a.criado_em, a.quantidade
         from conexos_audit a
        where a.tipo = 'IMPORTACAO' and a.import_id is not null and a.desfeito_em is null
          and a.quantidade > 0
        order by a.criado_em desc`,
    );
    return rows.map((linha) => ({
      importId: linha.import_id,
      arquivoNome: linha.arquivo_nome ?? "carga.xlsx",
      criadoEm: new Date(linha.criado_em).toISOString(),
      quantidade: Number(linha.quantidade),
    }));
  },
);
