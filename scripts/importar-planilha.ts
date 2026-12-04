/**
 * Importa uma planilha de carga pelo caminho do SERVIDOR, mantendo os dados.
 *
 *   npx tsx --env-file=.env scripts/importar-planilha.ts <arquivo.xlsx>
 *   npx tsx --env-file=.env scripts/importar-planilha.ts --desfazer <importId>
 *
 * Este é o jeito de carregar volumes que o navegador não aguenta. O desfazer usa
 * os mapas de "novo" (pessoaNova, lookupNovo, contratoNovo, produtoNovo,
 * conexoNovo) — nunca os mapas de resolução, que apontam também para registros
 * que já existiam.
 *
 * Processa INCLUSÕES e ATUALIZAÇÕES (linhas com ID de conexo preenchido). As
 * atualizações são revertidas pelo rastro em `conexos_import_alteracoes`, que
 * guarda o valor anterior de cada campo.
 *
 * DOIS SERVIDORES (1.4.36): NÃO use com as duas máquinas no ar. Este comando
 * renova a posse da carga, mas só CONFERE se ainda é dele entre uma etapa e
 * outra (não para no meio de uma, como o serviço): se um servidor a tomar no
 * meio de uma etapa (prazo vencido com o banco lento, por exemplo), os dois
 * gravam ao mesmo tempo. Pare o serviço na outra máquina antes
 * (`net stop SGConexos`) — ver docs/instalacao-producao.md, Anexo F.4.
 */
import { hostname } from "node:os";
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import { atualizarEstatisticasDaCarga } from "../src/lib/conexos/import-estatisticas";
import { desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { recalcularPorImportacao, recalcularConexos } from "../src/lib/conexos/recalculo";

const args = process.argv.slice(2);

async function desfazer(importId: string) {
  // A implementação vive em `import-desfazer.ts`, compartilhada com o botão da
  // tela de Auditoria. Duas cópias de uma operação destrutiva e sem volta
  // divergiriam na primeira correção feita só de um lado.
  console.log(`Desfazendo ${importId}…`);
  const resultado = await desfazerImportacaoCompleta(importId);
  const linha = (rotulo: string, quantidade: number) =>
    console.log(`  ${rotulo.padEnd(16)} ${quantidade}`);
  if (resultado.camposRestaurados)
    console.log(
      `  ${"atualizacoes".padEnd(16)} ${resultado.camposRestaurados} campo(s) em ${resultado.registrosRestaurados} registro(s) restaurado(s)`,
    );
  linha("conexos", resultado.conexos);
  linha("produtos", resultado.produtos);
  linha("contratos", resultado.contratos);
  linha("pessoas", resultado.pessoas);
  linha("lookups", resultado.lookups);
  linha("recalculo", resultado.recalculados);
  // Desfazer devolve o sistema ao estado anterior, então a trava global também
  // tem de sair. Sem isto, uma carga recusada no meio deixaria a trava do
  // prazo infinito para trás e o próximo a importar — pela tela ou por aqui —
  // esbarraria numa importação que já não existe.
  await execute(`update conexos_import set trava_ate = null where id = @p0`, [importId]);
  console.log("Desfeito.");
}

if (args[0] === "--desfazer") {
  if (!args[1]) {
    console.error("informe o importId");
    process.exit(1);
  }
  // A mesma regra da tela (1.4.33): só a carga mais recente pode ser desfeita.
  const { cargaPosterior, recusaDeOrdem } = await import("../src/lib/conexos/import-desfazer");
  const posterior = await cargaPosterior(args[1]);
  if (posterior) {
    console.error(recusaDeOrdem(posterior));
    await (await getPool()).close();
    process.exit(1);
  }
  await desfazer(args[1]);
  await (await getPool()).close();
  process.exit(0);
}

const arquivo = args[0];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/importar-planilha.ts <arquivo.xlsx>");
  process.exit(1);
}

const importId = `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
console.log(`importId: ${importId}   (desfazer: --desfazer ${importId})\n`);

// A MESMA trava global da tela (migração 016). Sem ela a garantia seria de
// fachada: a carga histórica roda por aqui, leva dezenas de minutos e gravaria
// junto com quem estivesse importando pela tela. O INSERT é condicional — em
// uma instrução só, como no servidor — e zero linhas significa que alguém já
// está importando.
const tomou = await execute(
  `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome, trava_ate)
   select @p0, @p1, 'LENDO', 'cli', 'Importação pela linha de comando',
          dateadd(minute, 15, sysdatetimeoffset())
    where not exists (
          select 1 from conexos_import with (updlock, holdlock)
           where trava_ate is not null
             and (trava_ate > sysdatetimeoffset() or status = 'APLICANDO'))`,
  [importId, arquivo.split(/[\\/]/).pop() ?? "carga.xlsx"],
);
if (tomou === 0) {
  const [emAndamento] = await query<{
    usuario_nome: string | null;
    status: string;
    criado_em: Date;
  }>(
    `select top (1) usuario_nome, status, criado_em from conexos_import
      where trava_ate is not null
             and (trava_ate > sysdatetimeoffset() or status = 'APLICANDO')
      order by criado_em desc`,
  );
  console.error(
    `\nERRO: já há uma importação em andamento` +
      (emAndamento
        ? ` (${emAndamento.usuario_nome ?? "?"}, status ${emAndamento.status}, desde ${new Date(emAndamento.criado_em).toLocaleString("pt-BR")})`
        : "") +
      `.\nEspere terminar, ou libere pela Administração se ela estiver presa.`,
  );
  process.exit(1);
}

let pico = 0;
const amostra = setInterval(() => {
  const memoria = process.memoryUsage();
  pico = Math.max(pico, memoria.heapUsed + memoria.external);
}, 250);

const etapa = async <T>(nome: string, fn: () => Promise<T>): Promise<T> => {
  const inicio = Date.now();
  const resultado = await fn();
  console.log(
    `  ${nome.padEnd(20)} ${((Date.now() - inicio) / 1000).toFixed(1).padStart(7)}s   ` +
      `pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
  );
  return resultado;
};

const t0 = Date.now();
const leitura = await etapa("leitura → staging", () => lerPlanilhaParaStaging(arquivo, importId));
if (leitura.erro) {
  console.error(`\nERRO: ${leitura.erro}`);
  // Solta a trava: a leitura falhou e nada foi gravado.
  await execute(
    `update conexos_import set status='ERRO', mensagem=@p1, trava_ate=null where id=@p0`,
    [importId, leitura.erro.slice(0, 400)],
  );
  process.exit(1);
}

// Conferência antes de gastar as fases caras. Ver `import-preflight.ts` e F6.2.
const pf = await etapa("conferência", () => verificarAntesDeAplicar(importId));
for (const aviso of pf.avisos) console.warn(`    ⚠ ${aviso}`);
if (pf.bloqueios.length) {
  console.error(`\nIMPORTAÇÃO RECUSADA antes de gravar qualquer cadastro:`);
  for (const bloqueio of pf.bloqueios) console.error(`  • ${bloqueio}`);
  await execute(
    `update conexos_import set status='ERRO', mensagem=@p1, trava_ate=null where id=@p0`,
    [importId, pf.bloqueios.join(" ").slice(0, 400)],
  );
  process.exit(1);
}

// Daqui para baixo comeca a GRAVACAO. A trava passa ao prazo que nao expira,
// pelo mesmo motivo do servidor (migracao 016) e por um a mais, proprio daqui:
// o CLI nao renova nada, e uma carga historica leva dezenas de minutos — com o
// prazo renovavel de 15 min ele perderia a trava no meio do proprio trabalho.
//
// 1.4.33: a trava deste roteiro tem prazo CURTO, renovado por ele a cada
// minuto, e nao mais o prazo que nao expira. O servidor trata como
// interrompida a carga APLICANDO que nao e dele e tem a trava sem fim (a do
// servidor que morreu): com o servico no ar, ele desfazia a carga com este
// roteiro ainda gravando. Com o prazo curto vivo, o servidor sabe que outro
// processo esta aplicando; se o roteiro morrer, o prazo vence e ai sim a
// varredura desfaz o que entrou.
//
// 1.4.36: o roteiro grava também o DONO (`script:<máquina>:<pid>`) e o prazo
// da posse, igual ao da trava, como os servidores fazem. O pulso só renova se
// o dono ainda é ele: se outro processo tomou a carga (o prazo venceu com o
// roteiro parado, por exemplo), o pulso não a pega de volta, e o roteiro para na próxima etapa sem marcar a
// carga como APLICADA. O "script:" na frente nunca casa com o nome de um
// servidor, então nenhum deles toma a carga por "processo antigo desta
// máquina".
const DONO = `script:${hostname()}:${process.pid}`.slice(0, 80);
const SQL_PULSO = `update conexos_import
    set trava_ate = dateadd(minute, 10, sysdatetimeoffset()),
        vivo_ate = dateadd(minute, 10, sysdatetimeoffset())
  where id = @p0 and status = 'APLICANDO' and dono = @p1`;
const tomouParaAplicar = await execute(
  `update conexos_import
      set status='APLICANDO', trava_ate = dateadd(minute, 10, sysdatetimeoffset()),
          dono = @p1, vivo_ate = dateadd(minute, 10, sysdatetimeoffset())
    where id=@p0
      and not exists (
          select 1 from conexos_import with (updlock, holdlock)
           where id <> @p0 and trava_ate is not null
             and (trava_ate > sysdatetimeoffset() or status = 'APLICANDO'))
      and not exists (
          select 1 from tarefas_avulsas with (updlock, holdlock)
           where status = N'EXECUTANDO')`,
  [importId, DONO],
);
if (tomouParaAplicar === 0) {
  console.error(
    "\nERRO: outra importação tomou o sistema (ou os dados da carga estão sendo zerados) " +
      "enquanto esta era conferida. Nada foi gravado.",
  );
  await execute(
    `update conexos_import set status='ERRO', mensagem=@p1, trava_ate=null where id=@p0`,
    [importId, "Outra importação tomou o sistema antes de esta ser aplicada."],
  );
  process.exit(1);
}
// Pulso que não renova nada (0 linhas) = a carga deixou de ser deste roteiro.
let perdeuACarga = false;
const pulso = setInterval(
  () =>
    void execute(SQL_PULSO, [importId, DONO])
      .then((linhas) => {
        if (linhas === 0) perdeuACarga = true;
      })
      .catch(() => {}),
  60_000,
);
pulso.unref();
/** Entre uma etapa e outra: perdida a carga, para sem gravar mais nada. */
const conferirPosse = () => {
  if (!perdeuACarga) return;
  console.error(
    "\nERRO: a carga deixou de ser deste roteiro (o prazo venceu e outro " +
      "processo a tomou). Parado sem marcar como aplicada.",
  );
  process.exit(1);
};

await atualizarEstatisticasDaCarga("início da aplicação");
const rl = await etapa("lookups", () => aplicarLookups(importId));
if (rl.funcoesSemConsiderar.length) {
  console.error(
    `\nIMPORTAÇÃO RECUSADA — função(ões) nova(s) sem "Considerar função": ` +
      rl.funcoesSemConsiderar.slice(0, 10).join(", "),
  );
  await desfazer(importId);
  process.exit(1);
}
conferirPosse();
const rp = await etapa("pessoas", () => aplicarPessoas(importId));
conferirPosse();
const rc = await etapa("contratos", () => aplicarContratos(importId));
conferirPosse();
const rpr = await etapa("produtos", () => aplicarProdutos(importId));
conferirPosse();
const rx = await etapa("conexos", () => aplicarConexos(importId));
conferirPosse();
// Atualizações por último, como no fluxo antigo da tela: as inclusões já
// criaram produtos/contratos/lookups que uma linha de atualização pode citar.
await atualizarEstatisticasDaCarga("antes das atualizações");
const ra = await etapa("atualizações", () => aplicarAtualizacoes(importId));
conferirPosse();
// As colunas calc_* são materializadas: sem isto a grade e o dashboard ficariam
// com o valor de antes da carga.
await etapa("recálculo (calc_*)", () => recalcularPorImportacao(importId));
clearInterval(amostra);
clearInterval(pulso);

// Só se a carga ainda é deste roteiro (1.4.36).
const concluiu = await execute(
  `update conexos_import
      set status = 'APLICADA', trava_ate = null, dono = null, vivo_ate = null
    where id = @p0 and status = 'APLICANDO' and dono = @p1`,
  [importId, DONO],
);
if (!concluiu) {
  perdeuACarga = true;
  conferirPosse();
}

console.log(
  `\n${leitura.totalLinhas.toLocaleString("pt-BR")} linhas em ${((Date.now() - t0) / 1000 / 60).toFixed(1)} min   pico ${(pico / 1024 / 1024).toFixed(0)} MB\n`,
);
console.log(
  `  pessoas .......... ${rp.criadas.toLocaleString("pt-BR")} criadas, ${rp.atualizadas} mescladas`,
);
console.log(
  `  contratos ........ ${rc.criados.toLocaleString("pt-BR")} (${rc.partes.toLocaleString("pt-BR")} partes)`,
);
console.log(`  produtos ......... ${rpr.criados.toLocaleString("pt-BR")}`);
console.log(`  elenco ........... ${rpr.elenco.toLocaleString("pt-BR")}`);
console.log(`  licenciamentos ... ${rpr.licenciamentos.toLocaleString("pt-BR")}`);
console.log(`  reexibições ...... ${rpr.reexibicoes.toLocaleString("pt-BR")}`);
console.log(`  CONEXOS .......... ${rx.criados.toLocaleString("pt-BR")}`);
if (rx.ignorados) console.log(`  ignorados ........ ${rx.ignorados}`);
if (rx.problemas) console.log(`  pendências ....... ${rx.problemas}`);

if (ra.linhas || ra.idsDesconhecidos) {
  console.log(
    `\n  ATUALIZADOS ...... ${ra.linhas.toLocaleString("pt-BR")} conexo(s), ` +
      `${ra.camposAplicados.toLocaleString("pt-BR")} campo(s)`,
  );
  const ent = Object.entries(ra.porEntidade)
    .map(([entidade, quantidade]) => `${entidade} ${quantidade}`)
    .join(", ");
  if (ent) console.log(`    por entidade ... ${ent}`);
  const cc = ra.cadastrosCompartilhados;
  if (cc.produtos || cc.pessoas || cc.funcoes)
    console.log(
      `    ATENÇÃO: cadastro compartilhado alterado — ` +
        `${cc.produtos} produto(s), ${cc.pessoas} pessoa(s), ${cc.funcoes} função(ões). ` +
        `Isso vale para TODOS os conexos que os usam.`,
    );
  if (ra.camposSemAlvo) console.log(`    sem alvo ....... ${ra.camposSemAlvo} (viraram pendência)`);
  if (ra.camposInvalidos) console.log(`    inválidos ...... ${ra.camposInvalidos}`);
  if (ra.idsDesconhecidos)
    console.log(`    ID inexistente . ${ra.idsDesconhecidos} linha(s) não aplicada(s)`);
}

const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);
console.log(`\ntotal de conexos no banco: ${Number(total).toLocaleString("pt-BR")}`);
console.log(
  `para desfazer: npx tsx --env-file=.env scripts/importar-planilha.ts --desfazer ${importId}`,
);

await (await getPool()).close();
