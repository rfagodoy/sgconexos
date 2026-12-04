/**
 * Server functions da importação de conexos (fase de LEITURA).
 *
 * Fluxo: o navegador envia o arquivo → o servidor grava num temporário →
 * lê em streaming para a área de staging (`conexos_import*`) → devolve apenas
 * um RESUMO (contagens, primeiras pendências, prévia). O resultado completo
 * NUNCA trafega: para 200 mil linhas ele daria ~0,44 GB de JSON, encostando no
 * limite de string do V8 e estourando a memória da aba.
 *
 * A fase de APLICAR consome o staging direto no banco (ver import-apply).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { queryOne, execute, comPacienciaDeConexao } from "@/db/client";
import { exigirPermissao, exigirSessao, ErroHttp } from "@/lib/auth/sessao";
import { verificarAntesDeAplicar } from "./import-preflight";
import type { AnaliseLayout } from "./layout-planilha";
import type { Inconsistencia } from "./import-inconsistencias";
import { avisar } from "@/lib/aviso";

// ── TRAVA GLOBAL: uma importação de cada vez ────────────────────────────────
//
// A trava mora em `conexos_import.trava_ate` (migração 016, que explica o
// desenho inteiro). Aqui ficam só as duas constantes e a leitura de quem a
// está segurando; a AQUISIÇÃO é o INSERT condicional de
// `enviarPlanilhaImportacao`, que precisa ser uma instrução só.

export interface EstadoImportacao {
  /** Há uma importação em andamento agora? */
  travada: boolean;
  /** Nome de quem a está fazendo (ou o login, se o nome não foi gravado). */
  porQuem?: string;
  /** Quando ela começou — o que a tela mostra como "iniciada às 14:32". */
  desde?: string;
  /** Status da carga que segura a trava, para a tela da Administração. */
  status?: string;
  /** Id da carga, necessário para o administrador liberá-la. */
  importId?: string;
  /**
   * `true` quando a trava não expira sozinha (APLICANDO / ERRO_APLICACAO): só
   * sai quando a aplicação terminar ou um administrador liberar.
   */
  semFim?: boolean;
  /**
   * A trava é de QUEM PERGUNTOU. É o que oferece "Retomar conferência" e
   * "Descartar" a quem fechou a tela, deu F5 ou perdeu a aba no meio.
   * Só vem preenchido em `estadoImportacao`, que sabe quem é a sessão.
   */
  minha?: boolean;
}

export interface ResumoImportacao {
  importId: string;
  totalLinhas: number;
  /** Linhas sem ID → inclusão com id da sequence. */
  inclusoes: number;
  /** Linhas com ID que JÁ existe → atualização. */
  atualizacoes: number;
  /** Linhas com ID que NÃO existe → inclusão preservando o id informado. */
  inclusoesComId: number;
  /**
   * Linhas que ficam de fora (ID de conexo excluído, Origem desconhecida…).
   * JÁ descontadas das três contagens acima (1.1.12): até a 1.1.11 a tela
   * dizia "19.128 inclusões" com uma linha recusada.
   */
  ficaDeFora: number;
  /** Entidades que a carga vai criar (contagens distintas). */
  produtosNovos: number;
  pessoasNovas: number;
  /** Primeiras pendências, para exibição. */
  pendencias: Array<{ linha: number; campo?: string; mensagem: string }>;
  totalPendencias: number;
  /**
   * Linhas que vão ALTERAR dado existente. É o número que a tela usa no aviso, e
   * hoje é igual a `atualizacoes`: id inexistente virou inclusão e não altera
   * nada. O campo continua separado porque o aviso fala de risco, não de
   * roteamento — se amanhã outra situação passar a alterar registro, ela entra
   * aqui sem mexer na contagem de atualizações.
   */
  atualizacoesPedidas: number;
  /** Prévia das primeiras linhas. */
  previa: Array<{ linha: number; produto: string; participante: string; origem: string }>;
  /**
   * Conferência feita ANTES de aplicar (ver `import-preflight.ts`). `bloqueios`
   * não vazio significa que a carga não deve nem começar — a tela desabilita o
   * botão, e `aplicarImportacao` recusa mesmo se for chamada.
   */
  bloqueios: string[];
  avisos: string[];
  /** O assistente de layout (1.1.14), para a etapa "Layout da planilha". */
  layout: AnaliseLayout | null;
  /**
   * Inconsistências estruturadas (1.1.6): o que difere, o que acontece ao
   * confirmar e em quais linhas. Ver `import-inconsistencias.ts`.
   */
  inconsistencias: Inconsistencia[];
  erro?: string;
}

/**
 * Recebe a planilha, lê para o staging e devolve o resumo.
 *
 * O corpo chega como FormData para o arquivo subir como binário — mandar o
 * conteúdo em JSON/base64 inflaria em ~33% e obrigaria a materializar a string
 * inteira dos dois lados.
 */
export const enviarPlanilhaImportacao = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) throw new ErroHttp(400, "Envio inválido: esperado FormData.");
    return data;
  })
  .handler(async ({ data }): Promise<ResumoImportacao> => {
    const { receberPlanilha } = await import("./import-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    const arquivo = data.get("arquivo");
    if (!arquivo || typeof arquivo === "string") {
      throw new ErroHttp(400, "Arquivo não recebido.");
    }
    const nome = (arquivo as File).name || "carga.xlsx";
    const bytes = Buffer.from(await arquivo.arrayBuffer());
    const { recusaPorTamanho } = await import("./protocolo-planilha");
    const { conferirZip } = await import("./zip-conferido");
    const grande = recusaPorTamanho(nome, bytes) ?? (await conferirZip(nome, bytes));
    if (grande) throw new ErroHttp(grande.status, grande.mensagem);
    return receberPlanilha(sessao, nome, bytes);
  });

export interface ResultadoAplicacao {
  ok: boolean;
  /** Id do log de auditoria criado (a planilha já vai junto, desde a 1.1.15). */
  auditId?: string;
  conexos: number;
  pessoas: number;
  contratos: number;
  produtos: number;
  ignorados: number;
  pendencias: number;
  /** Conexos ATUALIZADOS (linhas com ID que mudaram algo) e campos alterados. */
  atualizados: number;
  /** Linhas com ID que a planilha trouxe iguais ao banco (1.2.2). */
  semMudanca: number;
  camposAtualizados: number;
  /** Registros de cadastro COMPARTILHADO alterados por atualização. */
  produtosAlterados: number;
  pessoasAlteradas: number;
  funcoesAlteradas: number;
  /** Linhas de atualização cujo ID não existe — não aplicadas. */
  idsDesconhecidos: number;
  /** Preenchido quando a carga é recusada; nada foi gravado. */
  recusa?: string;
  /**
   * A carga foi aceita e está sendo aplicada em segundo plano (1.1.13): os
   * números chegam por `andamentoImportacao`, não nesta resposta.
   */
  emAndamento?: boolean;
}

/**
 * Aplica uma importação já lida para o staging: primeiro as INCLUSÕES, depois
 * as ATUALIZAÇÕES (linhas com ID de conexo preenchido).
 *
 * As atualizações vão por último de propósito — as inclusões já criaram
 * produtos, contratos e lookups que uma linha de atualização pode citar. Cada
 * campo alterado deixa rastro em `conexos_import_alteracoes`, que é o que
 * permite reverter depois.
 */
export const aplicarImportacao = createServerFn({ method: "POST" })
  .validator(
    z.object({
      importId: z.string(),
    }),
  )
  .handler(async ({ data }): Promise<ResultadoAplicacao> => {
    const { tomarAplicacao, soltarAplicacao, executarAplicacao } =
      await import("./import-servidor");
    // Quem importou sai da SESSÃO (1.1.12). Até a 1.1.11 vinha do navegador.
    const sessao = await exigirPermissao("conexos.importar");
    const tAplicacao = Date.now();

    const vazio = {
      ok: false,
      conexos: 0,
      pessoas: 0,
      contratos: 0,
      produtos: 0,
      ignorados: 0,
      pendencias: 0,
      atualizados: 0,
      semMudanca: 0,
      camposAtualizados: 0,
      produtosAlterados: 0,
      pessoasAlteradas: 0,
      funcoesAlteradas: 0,
      idsDesconhecidos: 0,
    };

    const cab = await queryOne<{
      status: string;
      usuario: string | null;
      arquivo_nome: string | null;
      arquivo_tamanho: number | null;
      arquivo_hash: string | null;
      leitura_ms: number | null;
    }>(
      `select status, usuario, arquivo_nome, arquivo_tamanho, arquivo_hash, leitura_ms
         from conexos_import where id = @p0`,
      [data.importId],
    );
    if (!cab) return { ...vazio, recusa: "Importação não encontrada." };
    // Só quem enviou a planilha aplica a carga (1.4.28), como já era para
    // renovar, retomar e cancelar. Antes outro importador aplicava a carga de
    // alguém antes de a pessoa revisá-la.
    if (cab.usuario !== sessao.login)
      return { ...vazio, recusa: "Esta carga foi enviada por outro usuário." };

    // Recusa ANTES de gravar qualquer cadastro e ANTES de travar (é leitura). A
    // tela já mostra isto no diálogo e desabilita o botão, mas a checagem vive
    // aqui também: a decisão de gravar é do servidor, e o cliente não é a última
    // palavra sobre nada.
    const pf = await verificarAntesDeAplicar(data.importId, { inconsistencias: false });
    if (pf.bloqueios.length) return { ...vazio, recusa: pf.bloqueios.join(" ") };

    // Trava atômica PRONTA → APLICANDO. Sem ela, duas aplicações simultâneas da
    // mesma carga (duas abas, ou clique + retry de rede) passavam ambas pela
    // checagem de status e gravavam tudo em DOBRO. A segunda agora encontra
    // status ≠ 'PRONTA' e é recusada. Se a aplicação cair no meio, o status fica
    // 'ERRO_APLICACAO' (ou 'APLICANDO'), o que BARRA a reaplicação cega — quem
    // recupera é o "Desfazer" da carga parcial, não repetir a importação.
    //
    // A mesma instrucao PROMOVE a trava global para o prazo que nao expira: da
    // aplicacao em diante, uma queda no meio nao pode liberar o sistema para
    // outra carga gravar por cima de dado parcial. Como o prazo e gravado aqui
    // e nunca mais mexido, a aplicacao tambem nao precisa renovar nada enquanto
    // roda — o que importa numa carga de 200 mil linhas, que leva ~27 minutos.
    //
    // (1.4.36) A mesma instrução grava a POSSE (dono e prazo), que o pulso
    // renova enquanto a aplicação roda: é por ela que a outra máquina sabe que
    // a carga APLICANDO está viva. A trava sem fim continua como antes.
    const posse = await tomarAplicacao(data.importId);
    if (!posse) {
      const cur = await queryOne<{ status: string }>(
        `select status from conexos_import where id = @p0`,
        [data.importId],
      );
      const st = cur?.status;
      // PRONTA e mesmo assim não tomou (1.4.33): outra carga está com o
      // sistema, ou os dados estão sendo zerados. A frase é a da trava.
      const { lerTrava, textoDaTrava } = await import("./import-servidor");
      const recusa =
        st === "PRONTA"
          ? textoDaTrava(await lerTrava()) ||
            "Os dados da carga estão sendo zerados em Administração › Importação. Aguarde terminar."
          : st === "APLICADA"
            ? "Esta importação já foi aplicada."
            : st === "APLICANDO"
              ? "Esta importação já está sendo aplicada. Aguarde a conclusão."
              : st === "ERRO_APLICACAO"
                ? "Uma tentativa anterior de aplicar esta carga falhou no meio. Verifique a auditoria antes de repetir."
                : st === "ERRO"
                  ? "Esta importação teve erro na leitura e não pode ser aplicada."
                  : "Esta importação não está pronta para ser aplicada.";
      return { ...vazio, recusa };
    }

    // A linha da Auditoria nasce AGORA (1.1.13), antes de gravar qualquer
    // coisa: até a 1.1.12 ela só era gravada no fim, e uma carga que caía no
    // meio deixava dado parcial sem linha na Auditoria — e sem o "Desfazer"
    // que a tela de Administração manda usar. O desfazer é recusado enquanto
    // a carga está APLICANDO (`desfazerImportacao`).
    const auditId = `au-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // A carga deixa de ser deste processo: no `Set` e no banco (1.4.36).
    const largar = () => {
      soltarAplicacao(data.importId);
      return posse.soltar();
    };
    // Se a Auditoria não grava, a carga não começa: solta, ela vira órfã e a
    // varredura a desfaz (não há o que desfazer) e libera a importação.
    await execute(
      `insert into conexos_audit
       (id, produto_id, origem, quantidade, detalhes, criado_em, usuario, usuario_nome,
        tipo, arquivo_nome, arquivo_tamanho, arquivo_hash, erros, avisos, duracao_ms,
        import_id)
     values (@p0, '', 'IMPORTACAO', 0, @p1, sysdatetimeoffset(), @p2, @p3,
             'IMPORTACAO', @p4, @p5, @p6, 0, 0, null, @p7)`,
      [
        auditId,
        `Importação em andamento` + (cab.arquivo_nome ? ` — planilha "${cab.arquivo_nome}"` : ""),
        sessao.login,
        sessao.nome || sessao.login,
        cab.arquivo_nome,
        cab.arquivo_tamanho,
        cab.arquivo_hash,
        data.importId,
      ],
    ).catch(async (erro) => {
      await largar();
      throw erro;
    });

    // A planilha guardada no envio passa para a Auditoria AGORA (1.1.15), e
    // o link de download existe enquanto a carga ainda roda — e continua lá se
    // ela cair no meio. Falhar aqui não impede a carga: perde-se o anexo, não
    // o dado.
    try {
      await execute(
        `insert into conexos_audit_arquivo (audit_id, conteudo)
         select @p0, conteudo from conexos_import_arquivo
          where import_id = @p1
            and not exists (select 1 from conexos_audit_arquivo where audit_id = @p0);
         delete from conexos_import_arquivo where import_id = @p1;`,
        [auditId, data.importId],
      );
    } catch (erro) {
      avisar("importacao.planilha_nao_anexada", erro, { importId: data.importId });
    }

    // Em SEGUNDO PLANO (1.1.13): o botão só dispara, e a tela acompanha por
    // `andamentoImportacao`. Até a 1.1.12 a aplicação inteira cabia nesta
    // requisição — 150 mil linhas são ~20 min com a tela parada, e uma carga
    // de atualização desse tamanho passava do `proxy_read_timeout` de 1 h do
    // nginx: a gravação seguia, mas a tela recebia 504 e dizia que falhou.
    // `executarAplicacao` nunca rejeita: o erro vira ERRO_APLICACAO no banco.
    //
    // Com paciência de conexão (1.4.3): se o banco some por alguns minutos
    // entre duas instruções, a carga espera e segue, em vez de cair.
    const { PACIENCIA_SEGUNDO_PLANO_MS } = await import("./import-recuperacao").catch(
      async (erro) => {
        await largar();
        throw erro;
      },
    );
    // A posse vai junto: a aplicação para se a perder (1.4.36).
    void comPacienciaDeConexao(PACIENCIA_SEGUNDO_PLANO_MS, () =>
      executarAplicacao(data.importId, auditId, cab, tAplicacao, posse),
    ).finally(largar);
    return { ...vazio, ok: true, emAndamento: true, auditId };
  });

/** O andamento gravado em `conexos_import.andamento` (JSON). */
export interface AndamentoAplicacao {
  fase: string;
  feitas?: number;
  total?: number;
}

/**
 * Em que pé está a aplicação de uma carga (1.1.13). A tela consulta a cada
 * poucos segundos depois de clicar em Importar; quando o status deixa de ser
 * APLICANDO, `resultado` (APLICADA) ou `mensagem` (ERRO_APLICACAO) dizem como
 * terminou.
 */
export const andamentoImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(
    async ({
      data,
    }): Promise<{
      status: string | null;
      andamento: AndamentoAplicacao | null;
      resultado: ResultadoAplicacao | null;
      mensagem: string | null;
    }> => {
      const { reconhecerInterrompida } = await import("./import-servidor");
      await exigirPermissao("conexos.importar");
      const importacao = await queryOne<{
        status: string;
        andamento: string | null;
        resultado: string | null;
        mensagem: string | null;
      }>(`select status, andamento, resultado, mensagem from conexos_import where id = @p0`, [
        data.importId,
      ]);
      function ler<T>(json: string | null | undefined): T | null {
        try {
          return json ? (JSON.parse(json) as T) : null;
        } catch {
          return null;
        }
      }
      if (!importacao) return { status: null, andamento: null, resultado: null, mensagem: null };
      const status = await reconhecerInterrompida(data.importId, importacao.status);
      if (status !== importacao.status) {
        const r2 = await queryOne<{ mensagem: string | null }>(
          `select mensagem from conexos_import where id = @p0`,
          [data.importId],
        );
        importacao.mensagem = r2?.mensagem ?? null;
      }
      return {
        status,
        andamento: ler<AndamentoAplicacao>(importacao.andamento),
        resultado: ler<ResultadoAplicacao>(importacao.resultado),
        mensagem: importacao.mensagem,
      };
    },
  );

export interface ResultadoDesfazerImportacao {
  ok: boolean;
  /** Preenchido quando a operação NÃO acontece — é o texto exibido ao usuário. */
  recusa?: string;
  conexos: number;
  produtos: number;
  contratos: number;
  pessoas: number;
  camposRestaurados: number;
  /**
   * Cadastros que a carga criou e que ficaram, por estarem em uso por outros
   * registros (1.4.33). Ausente quando a operação foi recusada.
   */
  mantidos?: { produtos: number; contratos: number; pessoas: number };
}

/**
 * Desfaz uma carga a partir da linha da AUDITORIA.
 *
 * As três recusas são verificadas aqui, no servidor, e não só escondendo o
 * botão: a tela pode estar com dado velho, e esta é uma operação destrutiva sem
 * volta. O log NÃO é apagado — recebe o carimbo `desfeito_em`, que é o que
 * barra um segundo desfazer sobre um rastro que já não existe.
 */
export const desfazerImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ auditId: z.string().min(1) }))
  .handler(async ({ data }): Promise<ResultadoDesfazerImportacao> => {
    const { reconhecerInterrompida } = await import("./import-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    const vazio = { conexos: 0, produtos: 0, contratos: 0, pessoas: 0, camposRestaurados: 0 };

    const log = await queryOne<{ import_id: string | null; desfeito_em: Date | null }>(
      `select import_id, desfeito_em from conexos_audit where id = @p0`,
      [data.auditId],
    );
    if (!log) return { ...vazio, ok: false, recusa: "Registro de auditoria não encontrado." };
    if (log.desfeito_em) return { ...vazio, ok: false, recusa: "Esta carga já foi desfeita." };
    if (!log.import_id)
      return {
        ...vazio,
        ok: false,
        recusa:
          "Esta carga é anterior ao registro do vínculo com a importação e não pode ser desfeita pela tela.",
      };

    // A linha da Auditoria existe desde o INÍCIO da aplicação (1.1.13).
    // Desfazer uma carga que ainda está gravando apagaria lotes enquanto
    // outros entram. A que ficou APLICANDO sem processo vira interrompida aqui.
    const st = await queryOne<{ status: string }>(
      `select status from conexos_import where id = @p0`,
      [log.import_id],
    );
    if (st && (await reconhecerInterrompida(log.import_id, st.status)) === "APLICANDO")
      return {
        ...vazio,
        ok: false,
        recusa: "Esta carga ainda está sendo aplicada. Aguarde terminar para desfazer.",
      };

    const {
      podeDesfazer,
      conflitoDesfazer,
      cargaPosterior,
      recusaDeOrdem,
      tomarDesfazer,
      desfazerImportacaoCompleta,
      estaSendoDesfeita,
      seNinguemDesfaz,
      parouSemPosse,
    } = await import("./import-desfazer");
    // O sistema pode já estar desfazendo esta carga sozinho (1.4.3), ou outro
    // clique no mesmo botão — nesta máquina ou na outra (1.4.36). Duas ao
    // mesmo tempo, não. Esta consulta só adianta a recusa (antes das
    // conferências abaixo); quem decide é a posse, tomada em `seNinguemDesfaz`.
    const jaDesfazendo = {
      ...vazio,
      ok: false,
      recusa:
        "Esta carga já está sendo desfeita (pelo sistema, depois da queda, ou por outro " +
        "clique). Aguarde: a Auditoria mostra quando terminar.",
    };
    if (await estaSendoDesfeita(log.import_id)) return jaDesfazendo;
    if (!(await podeDesfazer(log.import_id)))
      return {
        ...vazio,
        ok: false,
        recusa:
          "O rastro desta carga não existe mais (o staging da importação foi limpo). " +
          "Sem ele não há como saber o que a carga criou.",
      };

    // Recusa ANTES de apagar qualquer coisa se houver dependência criada fora da
    // carga — senão o desfazer quebraria numa FK no meio, deixando estado parcial.
    const conflito = await conflitoDesfazer(log.import_id);
    if (conflito) return { ...vazio, ok: false, recusa: conflito };

    // Só a carga mais recente (1.4.33): o rastro de uma carga antiga pode
    // apontar para registros que uma carga posterior recriou com o mesmo ID.
    const posterior = await cargaPosterior(log.import_id);
    if (posterior) return { ...vazio, ok: false, recusa: recusaDeOrdem(posterior) };

    const importId = log.import_id;
    // O desfazer segura a trava de importação (1.4.33): enquanto ele apaga
    // conexos e cadastros, ninguém grava, gera conexos nem inicia outra carga.
    // Se cair no meio, a carga fica DESFAZENDO e a varredura a retoma.
    //
    // A trava é tomada DENTRO de `seNinguemDesfaz`, com a posse da carga já no
    // banco (1.4.36): entre tomar a trava e começar, a varredura de nenhuma
    // máquina pode ver uma carga DESFAZENDO sem dono e retomá-la por conta
    // própria. O `sinal` da posse para o desfazer se ela se perder no meio.
    const { avisarImportacaoMudou } = await import("./import-servidor");
    let semTrava = false;
    let resultado: Awaited<ReturnType<typeof desfazerImportacaoCompleta>> | undefined;
    let minha: Parameters<typeof parouSemPosse>[0] = null;
    try {
      resultado = await seNinguemDesfaz(importId, async (posse) => {
        minha = posse;
        if (!(await tomarDesfazer(importId, sessao.nome || sessao.login))) {
          semTrava = true;
          return undefined;
        }
        await avisarImportacaoMudou();
        // Quem clicou vai para o histórico de cadastros (1.4.30).
        return desfazerImportacaoCompleta(importId, sessao, posse.sinal);
      });
    } catch (erro) {
      // A posse se perdeu no meio (1.4.36): outra máquina tomou a carga e a
      // termina. Não é falha deste pedido nem vai para Administração › Erros:
      // para quem clicou, é a mesma situação de "já está sendo desfeita".
      if (!parouSemPosse(minha, erro)) throw erro;
      const { registrar } = await import("@/lib/log");
      registrar("aviso", "importacao.desfazer_sem_posse", { importId });
      resultado = undefined;
    } finally {
      // Terminou (o cabeçalho saiu e a trava com ele) ou falhou (a carga fica
      // DESFAZENDO, travada, até a varredura concluir): a tela dos outros
      // precisa saber nos dois casos.
      await avisarImportacaoMudou().catch(() => {});
    }
    if (semTrava)
      return {
        ...vazio,
        ok: false,
        recusa:
          "Há outra importação em andamento, ou os dados da carga estão sendo zerados. " +
          "Aguarde terminar para desfazer.",
      };
    if (!resultado) return jaDesfazendo;
    const { produtos, contratos, pessoas } = resultado.mantidos;
    const ficaram = [
      produtos ? `${produtos} obra(s)` : null,
      contratos ? `${contratos} contrato(s)` : null,
      pessoas ? `${pessoas} pessoa(s)` : null,
    ].filter(Boolean);
    await execute(
      `update conexos_audit
          set desfeito_em = sysdatetimeoffset(), desfeito_por = @p1, desfeito_por_nome = @p2,
              detalhes = case when @p3 = '' then detalhes
                              else left(coalesce(detalhes, '') + ' ' + @p3, 4000) end
        where id = @p0`,
      [
        data.auditId,
        sessao.login,
        sessao.nome || sessao.login,
        ficaram.length
          ? `Ao desfazer, ficaram ${ficaram.join(", ")} que a carga criou e que outros ` +
            "registros passaram a usar."
          : "",
      ],
    );

    return {
      ok: true,
      conexos: resultado.conexos,
      produtos: resultado.produtos,
      contratos: resultado.contratos,
      pessoas: resultado.pessoas,
      camposRestaurados: resultado.camposRestaurados,
      mantidos: resultado.mantidos,
    };
  });

/**
 * Quem está importando agora — é o que desabilita o botão na tela dos outros.
 *
 * Só exige sessão: saber que "alguém está importando" não é dado sensível, e a
 * tela de quem não pode importar nem chega a perguntar.
 */
export const estadoImportacao = createServerFn({ method: "GET" }).handler(
  async (): Promise<EstadoImportacao & { texto: string }> => {
    const { lerTrava, textoDaTrava } = await import("./import-servidor");
    const sessao = await exigirSessao();
    const trava = await lerTrava(sessao.login);
    return { ...trava, texto: textoDaTrava(trava) };
  },
);

/**
 * Renova a trava enquanto o diálogo de conferência está aberto.
 *
 * É o que faz o prazo de 15 minutos não atrapalhar quem está realmente
 * conferindo uma carga grande, e ainda assim liberar o sistema quando a aba
 * morre: quem não renova, perde.
 *
 * Só renova a PRÓPRIA carga e só nos estados renováveis. Depois de APLICANDO o
 * prazo já é o que não expira, e mexer nele aqui seria justamente desfazer a
 * proteção contra a aplicação que caiu no meio.
 */
export const renovarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const { TRAVA_MINUTOS, TRAVA_VIVA } = await import("./import-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    // Só renova se nenhuma OUTRA carga estiver viva (1.4.33). Até a 1.4.32 a
    // aba que voltava de uma pausa longa ressuscitava a trava vencida mesmo com
    // outra pessoa já importando, e as duas cargas acabavam aplicadas juntas.
    const alteradas = await execute(
      `update conexos_import
          set trava_ate = dateadd(minute, ${TRAVA_MINUTOS}, sysdatetimeoffset())
        where id = @p0 and usuario = @p1 and status in ('LENDO', 'PRONTA')
          and not exists (
              select 1 from conexos_import with (updlock, holdlock)
               where id <> @p0 and ${TRAVA_VIVA})
          and not exists (
              select 1 from tarefas_avulsas with (updlock, holdlock)
               where status = N'EXECUTANDO')`,
      [data.importId, sessao.login],
    );
    return { ok: alteradas > 0 };
  });

/**
 * Libera uma importação presa, sem esperar o prazo.
 *
 * Existe para os dois casos que a trava NÃO solta sozinha: a aplicação que caiu
 * no meio (ERRO_APLICACAO) e o APLICANDO de um servidor que morreu. Nos dois a
 * carga pode ter gravado dado PARCIAL — liberar não conserta isso, só devolve o
 * sistema a quem precisa importar. O conserto é o "Desfazer" na Auditoria, e é
 * por isso que esta ação é de administrador.
 */
export const liberarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const { avisarImportacaoMudou } = await import("./import-servidor");
    await exigirPermissao("administracao.acessar");
    // Só a trava (1.4.36: `dono`/`vivo_ate` ficam). Liberar nunca parou uma
    // aplicação viva; e tirar a posse dela deixaria a outra máquina marcá-la
    // como interrompida — e alguém desfazê-la pela tela — com ela ainda
    // gravando, porque as etapas sem lote não têm ponto de parada.
    const alteradas = await execute(`update conexos_import set trava_ate = null where id = @p0`, [
      data.importId,
    ]);
    await avisarImportacaoMudou();
    return { ok: alteradas > 0 };
  });

/**
 * Retoma a conferência de uma carga já lida — a PRÓPRIA, e ainda PRONTA.
 *
 * Existe porque fechar a tela (ou dar F5, ou a aba cair) não pode deixar o
 * sistema preso a uma carga que ninguém consegue mais confirmar: foi o que
 * aconteceu na homologação da 1.1.2. O staging continua no banco, então o
 * resumo é remontado dele, sem reenviar a planilha.
 *
 * A trava é renovada na mesma instrução. Se o prazo já tinha vencido, só
 * retoma se ninguém mais tomou o sistema nesse meio-tempo — mesma aquisição
 * atômica do envio (`updlock, holdlock`), senão duas cargas conviveriam.
 */
export const retomarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<ResumoImportacao> => {
    const {
      SQL_RETOMAR_TRAVA,
      lerTrava,
      avisarImportacaoMudou,
      textoDaTrava,
      RESUMO_VAZIO,
      montarResumo,
    } = await import("./import-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    const alteradas = await execute(SQL_RETOMAR_TRAVA, [data.importId, sessao.login]);
    if (alteradas === 0) {
      const trava = await lerTrava(sessao.login);
      const erro =
        trava.travada && !trava.minha
          ? textoDaTrava(trava)
          : "Esta conferência não pode mais ser retomada: a carga foi cancelada, aplicada " +
            "ou liberada por um administrador. Envie a planilha de novo.";
      return { ...RESUMO_VAZIO, erro };
    }
    await avisarImportacaoMudou();
    return await montarResumo(data.importId);
  });

/**
 * Descarta o staging de uma importação não aplicada, e com ele a trava.
 *
 * Só a PRÓPRIA carga, e só antes de aplicar. APLICANDO e ERRO_APLICACAO ficam
 * de fora de propósito: apagar a linha soltaria a trava que protege um dado
 * possivelmente parcial — esse caminho é o Desfazer e a liberação do
 * administrador. `ok: false` = não havia o que cancelar.
 */
export const cancelarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string() }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const { avisarImportacaoMudou } = await import("./import-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    // Marca e solta a trava; avisa quem estava esperando; e só então apaga as
    // linhas de trabalho, em lotes (1.4.24, ver `import-cancelar.ts`).
    const { SQL_MARCAR_CANCELAMENTO, terminarCancelamento } = await import("./import-cancelar");
    const marcou = await execute(SQL_MARCAR_CANCELAMENTO, [data.importId, sessao.login]);
    if (!marcou) return { ok: false };
    await avisarImportacaoMudou();
    await terminarCancelamento(data.importId);
    return { ok: true };
  });

export interface PlanilhaDeInconsistencias {
  arquivo: string;
  /** Layout do arquivo enviado: colunas na ordem, com o rótulo e o tipo. */
  colunas: Array<{ id: string; rotulo: string; tipo: string }>;
  /** Só as linhas marcadas, na ordem da planilha original. */
  linhas: Array<{
    linha: number;
    celulas: Record<string, string>;
    destacar: string[];
    /** O que está errado na linha, um por item (1.1.12). */
    problemas: string[];
    /** O que fazer, na mesma ordem de `problemas`. */
    fazer: string[];
  }>;
  itens: Inconsistencia[];
}
