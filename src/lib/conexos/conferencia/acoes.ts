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

const SELECT_CAB = `
  select c.id, c.criado_em, coalesce(c.usuario_nome, c.usuario) as usuario_nome, c.arquivo_nome,
         c.arquivo_tamanho, c.arquivo_hash, c.alcance, c.status, c.mensagem, c.andamento, c.resumo, c.colunas,
         (select top 1 a.arquivo_nome from conexos_audit a where a.import_id = c.import_id) as carga_nome,
         (select count(*) from conferencias_motivos m where m.conferencia_id = c.id and m.chave not like 'so[_]%') as motivos
    from conferencias c`;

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
};

/** "Em andamento" só enquanto roda neste processo; parada, vira ERRO (1.4.1). */
const EM_ANDAMENTO: readonly StatusConferencia[] = ["LENDO", "COMPARANDO"];
const estado = (linha: LinhaCab) =>
  estadoReal(linha.id, linha.status, linha.mensagem, EM_ANDAMENTO);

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
      `${SELECT_CAB} order by c.criado_em desc offset 0 rows fetch next 50 rows only`,
    );
    return rows.map(item);
  },
);

export const obterConferencia = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<Conferencia | null> => {
    await exigirPermissao(PERMISSAO);
    const linha = await queryOne<LinhaCab>(`${SELECT_CAB} where c.id = @p0`, [data.id]);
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
    await execute(`update conferencias set status = 'LENDO', colunas = @p1 where id = @p0`, [
      data.id,
      JSON.stringify({ ...colunas, ignorados, respondido: true }),
    ]);
    const { executarConferencia } = await import("./execucao");
    void executarConferencia(data.id);
    return { ok: true };
  });

/** Desiste de uma conferência parada na escolha de colunas. */
export const cancelarConferencia = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    await exigirPermissao(PERMISSAO);
    const conferencia = await queryOne<{ arquivo_tmp: string | null }>(
      `select arquivo_tmp from conferencias where id = @p0 and status = 'COLUNAS'`,
      [data.id],
    );
    if (!conferencia) return { ok: false };
    if (conferencia.arquivo_tmp) {
      const { unlink } = await import("node:fs/promises");
      await unlink(conferencia.arquivo_tmp).catch(() => {});
    }
    await execute(`delete from conferencias where id = @p0`, [data.id]);
    return { ok: true };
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
