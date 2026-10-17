/**
 * Gravação de uma célula da grade de Conexos: para onde vai cada coluna (obra,
 * contrato, pessoa, licenciamento, reexibição ou o próprio conexo).
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30, 2ª parte), sem mudar
 * comportamento. Não é hook: recebe as linhas e o pouco que precisa da tela
 * (`ContextoGravacao`). Quem chama — e recarrega a grade depois — é
 * `use-edicao-celula.ts`.
 */
import { decimalDoBanco, dividirPor100 } from "@/lib/decimal";
import { toast } from "@/lib/toast";
import { updateConexoFields } from "@/lib/conexos/actions";
import {
  alterarTipoContratoDoConexo,
  editarCampoPessoaDoConexo,
  trocarParteDoConexo,
} from "@/lib/conexos/edicao-cadastros-actions";
import { lerConflito } from "@/lib/conexos/conflito";
import { textoGravadoDoCampoPessoa } from "@/lib/conexos/campo-pessoa-valor";
import type { ConexoRow } from "@/lib/conexos/derive";
import {
  patchProdutoFields,
  patchLicenciamentoFields,
  patchReexibicaoFields,
} from "@/lib/produtos/store";
import { criarLicenciamentoParaConexo, getProdutoById } from "@/lib/produtos/actions";
import { updatePessoaFields } from "@/lib/pessoas/actions";
import { calcValorBruto, calcValorLiquido } from "@/lib/contratos/types";
import { getContratoById, updateContratoFields } from "@/lib/contratos/actions";
import { funcoesStore } from "@/lib/lookups/stores";

/** O que a gravação precisa da tela. */
export interface ContextoGravacao {
  /** Para saber se o contrato é em real (valor bruto da venda). */
  moedas: { id: string; codigo?: string }[];
  /** Colunas de usuário: o tipo decide se o valor grava como número. */
  colunasUsuario: { technicalName: string; type: string }[];
}

/**
 * Gravação em LOTE (colar, desfazer): os campos do próprio conexo, por linha,
 * para saírem numa chamada só (`updateConexoFieldsLote`).
 */
export type ColetorLote = Map<
  string,
  { patch: Record<string, unknown>; versao?: string; celulas: string[] }
>;

/**
 * Grava campos de um contrato direto no servidor.
 *
 * Substitui `updateContrato` do store, que fazia merge sobre o cache em memória
 * e SÓ persistia se o contrato estivesse lá — sem o cache carregado, a gravação
 * sumia em silêncio. Ver `updateContratoFields` e F7.1 da auditoria.
 */
async function patchContrato(id: string, patch: Record<string, unknown>): Promise<void> {
  await updateContratoFields({ data: { id, patch } });
}

/**
 * Sufixo da coluna de pessoa → campo do cadastro, para a gravação
 * (`editarCampoPessoaDoConexo`). As colunas são `<prefixo><Sufixo>`.
 */
export const CAMPO_PESSOA_DO_SUFIXO = {
  TipoCadastro: "tipoCadastro",
  Cnpj: "cnpj",
  Cpf: "cpf",
  NumeroIdentificacao: "numeroIdentificacao",
  CodigoSap: "codigoSap",
  Email: "email",
  DataNascimento: "dataNascimento",
  Falecido: "participanteFalecido",
  TelefoneCelular: "telefonesCelular",
  TelefoneFixo: "telefonesFixo",
} as const;

/**
 * O que a célula de um campo do cadastro da pessoa mostra depois de gravar
 * (1.1.11) — o servidor formata CPF, CNPJ e telefones. É contra isso que o
 * Ctrl+Z confere; as demais colunas gravam como foram digitadas.
 */
export function textoGravado(colId: string, valor: string): string | null {
  const m = /^(participante|contratada)(.+)$/.exec(colId);
  if (!m || !(m[2] in CAMPO_PESSOA_DO_SUFIXO)) return null;
  return textoGravadoDoCampoPessoa(
    CAMPO_PESSOA_DO_SUFIXO[m[2] as keyof typeof CAMPO_PESSOA_DO_SUFIXO],
    valor,
  );
}

// Grava uma edição de célula. `rowsSource` são as linhas de onde sai o
// cadastro de origem e a versão: a página, mais as que a edição tirou dela
// (`linhasParaGravar`, em `use-edicao-celula.ts`).
// `async` por causa da coluna unificada: quando o conexo de venda ainda não
// tem licenciamento, a edição precisa criá-lo no servidor antes de seguir.
export async function gravarCelula(
  contexto: ContextoGravacao,
  rowId: string,
  colId: string,
  value: string,
  rowsSource: ConexoRow[],
  /**
   * Gravação em LOTE (colar, desfazer — 1.1.7): os campos do próprio conexo
   * não vão um a um; entram no `coletor`, por linha, e saem numa chamada só
   * (`updateConexoFieldsLote`). Os demais (obra, contrato, pessoa) continuam
   * indo um a um — cada um é um cadastro diferente.
   */
  lote?: { coletor: ColetorLote },
): Promise<unknown> {
  const row = rowsSource.find((r) => r?.id === rowId);
  if (!row) return;
  const raw = row._raw;
  const num = (v: string) => (v === "" ? undefined : Number(v));
  /**
   * Número EXATO, em texto ("1234.1234567891"). As colunas são DECIMAL(28,10)
   * (migração 019) e o servidor grava texto sem perda; `Number(v)` perderia
   * a partir do 16º dígito. `num`, acima, fica para o que é inteiro ou conta.
   */
  const dec = (v: string): string | undefined =>
    v === "" ? undefined : (decimalDoBanco(v) ?? undefined);
  const str = (v: string) => v || undefined;

  // Resolve o id do contrato de VENDA do conexo (via licenciamento), no mesmo
  // caminho usado pelas colunas de instrumento/sUse de venda.
  //
  // Busca UM produto no servidor em vez de procurar no cache do store. O cache
  // custava `listProdutos()` — 4 consultas sem WHERE, 11,35s e 46,4 MB — na
  // abertura da tela, para atender a estas duas buscas por id.
  const vendaContratoId = async (): Promise<string | undefined> => {
    const produto = await getProdutoById({ data: { id: raw.produtoId } });
    return produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId)?.contratoId;
  };
  // Financeiro de Venda. Aqui o contrato ATUAL é necessário: valor bruto e
  // valor líquido são derivados dos três outros campos e da moeda, então não
  // dá para gravar um sem reler os demais.
  const patchFinVenda = async (
    cid: string,
    key:
      | "vendaBruta"
      | "taxaConversao"
      | "deducoes"
      | "percentualSobreVenda"
      | "percentualSobreVendaParcial",
    exato: string | undefined,
  ) => {
    const n = exato === undefined ? undefined : Number(exato);
    const c = await getContratoById({ data: { id: cid } });
    const fv = {
      vendaBruta: 0,
      taxaConversao: 0,
      deducoes: 0,
      percentualSobreVenda: 0,
      ...(c?.financeiroVenda ?? {}),
    };
    if (key === "percentualSobreVendaParcial") fv.percentualSobreVendaParcial = n;
    else fv[key] = n ?? 0;
    const moeda = c ? contexto.moedas.find((m) => m.id === c.moedaId) : undefined;
    const isBRL = (moeda?.codigo ?? "").toUpperCase() === "BRL";
    const valorBrutoContrato = calcValorBruto(fv.vendaBruta, fv.taxaConversao, isBRL);
    // Os sete valores voltam juntos, como sempre. Os que a pessoa NÃO
    // editou vão como número (lido do banco) e a guarda do servidor mantém
    // o valor exato gravado; o editado vai em TEXTO exato. Bruto e líquido
    // são conta, arredondada ao centavo.
    const exatoOuZero = key === "percentualSobreVendaParcial" ? exato : (exato ?? "0");
    await patchContrato(cid, {
      vendaBruta: fv.vendaBruta,
      taxaConversao: fv.taxaConversao,
      deducoes: fv.deducoes,
      percentualSobreVenda: fv.percentualSobreVenda,
      percentualSobreVendaParcial: fv.percentualSobreVendaParcial,
      [key]: exatoOuZero,
      valorBrutoContrato,
      valorLiquidoRepasse: calcValorLiquido(valorBrutoContrato, fv.deducoes),
    });
  };

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  if (colId === "produto") {
    return patchProdutoFields(raw.produtoId, { titulo: value });
  }
  if (colId === "numeroCapitulos") {
    return patchProdutoFields(raw.produtoId, { numeroCapitulos: num(value) ?? 0 });
  }
  if (colId === "dataInicioGravacao") {
    return patchProdutoFields(raw.produtoId, { dataInicioGravacao: value });
  }
  if (colId === "dataFimGravacao") {
    return patchProdutoFields(raw.produtoId, { dataFimGravacao: value });
  }
  if (colId === "dataInicioExibicao") {
    return patchProdutoFields(raw.produtoId, { dataInicioExibicao: value });
  }
  if (colId === "dataFimExibicao") {
    return patchProdutoFields(raw.produtoId, { dataFimExibicao: value });
  }
  if (colId === "tipoObra") {
    if (value) return patchProdutoFields(raw.produtoId, { tipoObraId: value });
    return;
  }

  // ── CONTRATO SA ───────────────────────────────────────────────────────────
  if (colId === "numeroContrato") {
    await patchContrato(raw.contratoId, { numeroContrato: value });
    return;
  }
  if (colId === "numeroContratoSUse") {
    await patchContrato(raw.contratoId, { numeroContratoSUse: str(value) });
    return;
  }
  if (colId === "contratoSaInicioVigencia") {
    await patchContrato(raw.contratoId, { inicioVigencia: value });
    return;
  }
  if (colId === "contratoSaTerminoVigencia") {
    await patchContrato(raw.contratoId, { terminoVigencia: value });
    return;
  }
  // Data de assinatura e Moeda são do CONTRATO. Gravam no MESMO contrato de
  // onde a coluna lê — a data, no de serviços artísticos quando existe (1.1.6);
  // a moeda, no de venda quando existe. Ler de um e gravar no outro faria a
  // célula "não obedecer" à própria edição.
  if (colId === "dataAssinatura") {
    const alvo = raw.contratoId || (await vendaContratoId());
    if (alvo) await patchContrato(alvo, { dataAssinatura: value });
    return;
  }
  if (colId === "moeda") {
    if (!value) return;
    const cidVenda = await vendaContratoId();
    const alvo = cidVenda ?? raw.contratoId;
    if (alvo) await patchContrato(alvo, { moedaId: value });
    return;
  }
  if (colId === "contratoSaIndice") {
    await patchContrato(raw.contratoId, { indiceReajusteId: (value as string) || undefined });
    return;
  }
  if (colId === "contratoSaPais") {
    await patchContrato(raw.contratoId, { paisOrigemId: (value as string) || undefined });
    return;
  }
  if (colId === "contratoSaObservacoes") {
    await patchContrato(raw.contratoId, { observacoes: str(value) });
    return;
  }

  // ── CADASTRO DA PESSOA (1.1.7) ──────────────────────────────────────────
  // Participante e contratada. O servidor descobre QUAL pessoa (a contratada
  // segue a mesma regra da coluna: a do contrato de venda, senão a do SA),
  // confere CPF/CNPJ e recusa documento que já é de outro cadastro.
  const campoPessoa = /^(participante|contratada)(.+)$/.exec(colId);
  if (campoPessoa && campoPessoa[2] in CAMPO_PESSOA_DO_SUFIXO) {
    const r = await editarCampoPessoaDoConexo({
      data: {
        conexoId: raw.id,
        alvo: campoPessoa[1] as "participante" | "contratada",
        campo: CAMPO_PESSOA_DO_SUFIXO[campoPessoa[2] as keyof typeof CAMPO_PESSOA_DO_SUFIXO],
        valor: value,
      },
    });
    if (!lote && r.conexosAfetados > 1) {
      toast.success(
        `Cadastro de ${r.pessoaNome} atualizado — vale para ${r.conexosAfetados.toLocaleString("pt-BR")} conexos.`,
      );
    }
    return;
  }

  // ── PARTES E TIPO DO CONTRATO (1.1.7) ────────────────────────────────────
  if (colId === "contratante" || colId === "contratada" || colId === "interveniente") {
    const papel =
      colId === "contratante"
        ? "CONTRATANTE"
        : colId === "contratada"
          ? "CONTRATADA"
          : "INTERVENIENTE";
    const r = await trocarParteDoConexo({
      data: { conexoId: raw.id, papel, pessoaId: value || null },
    });
    if (!lote && r.conexosAfetados > 1) {
      toast.success(
        `Contrato atualizado — vale para ${r.conexosAfetados.toLocaleString("pt-BR")} conexos.`,
      );
    }
    return;
  }
  if (colId === "contratoSaTipo" || colId === "contratoVendaTipo") {
    if (value !== "VENDA" && value !== "SERVICOS_ARTISTICOS") return;
    await alterarTipoContratoDoConexo({
      data: { conexoId: raw.id, lado: colId === "contratoSaTipo" ? "sa" : "venda", tipo: value },
    });
    return;
  }

  // ── PESSOA ────────────────────────────────────────────────────────────────
  if (colId === "participante") {
    // Grava direto por campos: `updatePessoa` do store dependia do cache em
    // memória e não persistiria nada sem ele.
    await updatePessoaFields({ data: { id: raw.pessoaId, patch: { nome: value } } });
    return;
  }

  // ── ELENCO / CONEXO (campos do próprio conexo) ────────────────────────────
  // Update parcial por id — não exige o conexo completo (linhas enxutas).
  //
  // ⚠️ Todo `saveConexo` é RETORNADO, nunca disparado e esquecido: quem chama
  // `gravarCelula` é o `onCellEdit`, que aguarda a gravação antes de recarregar a
  // página. Sem o `return`, a promessa não era aguardada e o refetch corria
  // contra o UPDATE — o `updateConexoFields` ainda recalcula as `calc_*` da
  // linha, então a consulta chegava primeiro e a grade repintava com o valor
  // ANTERIOR. O sintoma é editar, ver a célula voltar ao que era, e o valor
  // novo só aparecer na recarga seguinte.
  //
  // `versao` é a marca de `atualizado_em` que ESTA linha trouxe quando a
  // página foi carregada (ver `pagina.ts`). O servidor só grava se a linha
  // ainda estiver nela; se outra pessoa gravou nesse meio-tempo, a resposta é
  // 409 e nada é escrito — em vez de a segunda gravação apagar a primeira sem
  // ninguém notar, que era o comportamento até a migração 014.
  const saveConexo = (patch: Record<string, unknown>): Promise<unknown> => {
    if (lote) {
      const atual = lote.coletor.get(raw.id);
      if (!atual) {
        lote.coletor.set(raw.id, {
          patch: { ...patch },
          versao: row.versao ?? undefined,
          celulas: [colId],
        });
      } else {
        // Duas colunas de usuário na mesma linha: o JSON é um só, e o
        // segundo patch não pode apagar o primeiro.
        const cf =
          atual.patch.customFields && patch.customFields
            ? {
                ...(atual.patch.customFields as Record<string, unknown>),
                ...(patch.customFields as Record<string, unknown>),
              }
            : undefined;
        Object.assign(atual.patch, patch);
        if (cf) atual.patch.customFields = cf;
        atual.celulas.push(colId);
      }
      return Promise.resolve();
    }
    return updateConexoFields({
      data: { id: raw.id, patch, versao: row.versao ?? undefined, celula: colId },
    }).catch((e: unknown) => {
      // `lerConflito`, e não o status do erro: o `statusCode` do
      // `ErroHttp` NÃO sobrevive à volta do server function — aqui chega um
      // `Error` cru, com a `message` e mais nada. Ver `conflito.ts`.
      const conflito = lerConflito(e);
      if (conflito) {
        // Mensagem do servidor, não uma genérica: ela diz se o conexo mudou
        // ou se sumiu, e o refetch logo a seguir traz o valor de quem
        // chegou primeiro. Como todo erro, fica até ser fechada: o usuário
        // precisa reagir — conferir o valor novo e decidir se reaplica o dele.
        toast.error(conflito);
        return;
      }
      console.error("[conexos] falha ao salvar conexo", raw.id, e);
      toast.error("Não foi possível salvar a alteração. O valor anterior foi mantido.");
    });
  };

  // ── COLUNAS DE USUÁRIO (1.1.7) ───────────────────────────────────────────
  // Gravam no `custom_fields` do conexo, no mesmo formato da importação:
  // número como número, data ISO, o resto como texto. Vazio tira a chave.
  if (colId.startsWith("cf:")) {
    const nome = colId.slice(3);
    const tipo = contexto.colunasUsuario.find((c) => c.technicalName === nome)?.type;
    const atuais = { ...(raw.customFields ?? {}) } as Record<string, unknown>;
    if (value === "") delete atuais[nome];
    else atuais[nome] = tipo === "numero" || tipo === "valor" ? Number(value) : value;
    return saveConexo({ customFields: lote ? { [nome]: atuais[nome] } : atuais });
  }

  // ── PERCENTUAIS: exceção do CONEXO sobre o do contrato (1.1.5) ─────────
  // Editar a célula muda só esta linha, como o "Total pago ao elenco";
  // apagar volta a valer o do contrato. Antes a edição ia para o CONTRATO e
  // mudava o % de todos os conexos dele. O % do contrato continua editável
  // no cadastro do contrato.
  if (colId === "contratoVendaPercVenda") {
    return saveConexo({ percSobreVenda: dec(value) ?? null });
  }
  if (colId === "contratoSaPercReexibicao") {
    return saveConexo({ percSobreReexibicao: dec(value) ?? null });
  }
  if (colId === "contratoSaPercReexibicaoParcial") {
    return saveConexo({ percSobreReexibicaoParcial: dec(value) ?? null });
  }
  if (colId === "papel") {
    return saveConexo({ papel: str(value) ?? "" });
  }
  if (colId === "funcao") {
    return saveConexo({ funcaoId: (value as string) || null });
  }
  // "Considerar função" é atributo da própria função (lookup); a edição
  // atualiza o cadastro de Funções, refletindo em todos os conexos da função.
  if (colId === "considerarFuncao") {
    // ESPERA a gravação (e o recálculo que ela faz no servidor): até a 1.2.1
    // isto não era esperado, e a recarga da grade, 350 ms depois, ainda lia o
    // valor antigo, na coluna e nas calculadas.
    if (!raw.funcaoId || !value) return;
    const ok = await funcoesStore.update(raw.funcaoId, { extra: { considerar: value } });
    if (!ok) throw new Error("Não foi possível gravar o Considerar da função.");
    return;
  }
  if (colId === "origemDespesa") {
    return saveConexo({ origemDespesaId: (value as string) || null });
  }
  if (colId === "situacao") {
    return saveConexo({ situacaoPagamentoId: (value as string) || null });
  }
  if (colId === "tipoSolicitacao") {
    return saveConexo({ tipoSolicitacaoId: (value as string) || null });
  }
  if (colId === "totalMediaAplicacaoPeriodo") {
    return saveConexo({ totalMediaAplicacaoPeriodo: dec(value) ?? null });
  }
  // "Total pago ao elenco" é atributo do PRODUTO, mas editá-lo aqui grava uma
  // EXCEÇÃO deste conexo — antes ia para `patchProdutoFields` e alterava, de
  // uma vez, todos os conexos do mesmo produto. O cadastro do produto e a
  // importação continuam sendo o caminho do valor oficial.
  //
  // Célula vazia grava NULL e a linha volta a herdar do produto: é o único
  // jeito de desfazer a exceção sem um comando à parte.
  //
  // `updateConexoFields` recalcula as colunas `calc_*` desta linha — o valor
  // participa do RF007 (percCalculado = total/média ÷ total pago ao elenco),
  // e sem o recálculo a grade mostraria o percentual de antes.
  if (colId === "totalPagoElenco") {
    return saveConexo({ totalPagoAplicacaoElenco: dec(value) ?? null });
  }
  if (colId === "territorioExibicao") {
    return saveConexo({ territorioExibicaoId: (value as string) || null });
  }
  if (colId === "dataBaseAtualizacao") {
    return saveConexo({ dataBaseAtualizacao: str(value) ?? null });
  }
  if (colId === "aplicacaoInicio") {
    return saveConexo({ aplicacaoInicio: str(value) ?? null });
  }
  if (colId === "aplicacaoTermino") {
    return saveConexo({ aplicacaoTermino: str(value) ?? null });
  }
  if (colId === "variacao") {
    // Exibida como % (× 100); grava como fração (÷ 100). Ex.: 20,71 → 0,2071.
    return saveConexo({ variacao: value === "" ? null : dividirPor100(dec(value) ?? "0") });
  }
  if (colId === "mediaUltimas12") {
    return saveConexo({ mediaUltimas12: dec(value) ?? null });
  }
  if (colId === "valorRetribuicaoMensal") {
    return saveConexo({ valorRetribuicaoMensal: dec(value) ?? null });
  }

  // ── CONTRATO VENDA ────────────────────────────────────────────────────────
  if (colId === "contratoVendaInstrumento" || colId === "contratoVendaNumeroSUse") {
    const produto = await getProdutoById({ data: { id: raw.produtoId } });
    const lic = produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId);
    if (lic?.contratoId) {
      const patch =
        colId === "contratoVendaInstrumento"
          ? { instrumentoLicenciamento: str(value) }
          : { numeroContratoSUseLicenciamento: str(value) };
      await patchContrato(lic.contratoId, patch);
    }
    return;
  }
  if (
    [
      "contratoVendaInicioVigencia",
      "contratoVendaTerminoVigencia",
      "contratoVendaPais",
      "contratoVendaObservacoes",
      "contratoVendaVendaBruta",
      "contratoVendaTaxaConversao",
      "contratoVendaDeducoes",
      "contratoVendaPercVendaParcial",
    ].includes(colId)
  ) {
    const cid = await vendaContratoId();
    if (!cid) return;
    switch (colId) {
      case "contratoVendaInicioVigencia":
        await patchContrato(cid, { inicioVigencia: value });
        return;
      case "contratoVendaTerminoVigencia":
        await patchContrato(cid, { terminoVigencia: value });
        return;
      case "contratoVendaPais":
        await patchContrato(cid, { paisOrigemId: (value as string) || undefined });
        return;
      case "contratoVendaObservacoes":
        await patchContrato(cid, { observacoes: str(value) });
        return;
      case "contratoVendaVendaBruta":
        await patchFinVenda(cid, "vendaBruta", dec(value));
        return;
      case "contratoVendaTaxaConversao":
        await patchFinVenda(cid, "taxaConversao", dec(value));
        return;
      case "contratoVendaDeducoes":
        await patchFinVenda(cid, "deducoes", dec(value));
        return;
      case "contratoVendaPercVendaParcial":
        await patchFinVenda(cid, "percentualSobreVendaParcial", dec(value));
        return;
    }
    return;
  }

  // ── COLUNAS UNIFICADAS (licenciamento / reexibição) ──────────────────────
  // A origem do conexo escolhe o destino: venda grava no licenciamento,
  // reexibição grava na reexibição. É a mesma escolha que a leitura faz em
  // `LADO` (columns-sql.ts) e em buildRow (derive.ts).
  if (["orcamento", "ordem", "dataBase", "observacoes"].includes(colId)) {
    const patch =
      colId === "ordem"
        ? { ordem: str(value) }
        : colId === "dataBase"
          ? { dataBase: str(value) }
          : colId === "observacoes"
            ? { observacoes: str(value) }
            : { orcamentoId: (value as string) || undefined };

    if (raw.origem === "VENDA") {
      if (raw.licenciamentoId) {
        return patchLicenciamentoFields(raw.produtoId, raw.licenciamentoId, patch);
      }
      // Sem licenciamento ainda: cria um já com o campo editado e vincula o
      // conexo, em vez de descartar a digitação em silêncio.
      await criarLicenciamentoParaConexo({
        data: { conexoId: raw.id, produtoId: raw.produtoId, patch },
      });
      toast.success("Licenciamento criado no produto e vinculado a este conexo.");
      return;
    }

    if (!raw.reexibicaoId) {
      // Reexibição exige Data da reexibição (coluna NOT NULL), que a edição de
      // célula não tem como informar — daí a assimetria com o lado da venda.
      toast.error(
        "Este conexo de reexibição ainda não tem reexibição vinculada. " +
          "Cadastre-a no produto (a Data da reexibição é obrigatória) e edite depois.",
      );
      return;
    }
    return patchReexibicaoFields(raw.produtoId, raw.reexibicaoId, patch);
  }

  // ── REEXIBIÇÃO (campos sem par do lado da venda) ─────────────────────────
  if (["dataReexibicao", "capitulosReexibidos"].includes(colId)) {
    if (!raw.reexibicaoId) return;
    const patch =
      colId === "dataReexibicao"
        ? { data: value }
        : { capitulosReexibidos: num(value) ?? undefined };
    return patchReexibicaoFields(raw.produtoId, raw.reexibicaoId, patch);
  }
}
