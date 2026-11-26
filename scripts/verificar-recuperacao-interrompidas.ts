/**
 * Conferência e carga corrigida "presas em andamento", contra o banco (1.4.1).
 *
 *   npx tsx --env-file=.env scripts/verificar-recuperacao-interrompidas.ts
 *
 * Planta uma conferência em COMPARANDO e uma geração em GERANDO criadas há 2
 * horas, como o serviço deixa quando cai no meio (ou quando o banco recusa até
 * a gravação do erro, base do cliente em 26/10/2026), mais uma conferência
 * nova, de agora há pouco. Roda a recuperação do início do serviço e confere:
 *
 *   - as antigas viram ERRO com a mensagem do reinício;
 *   - a área temporária (`conferencias_sp`) da antiga é apagada;
 *   - a nova, que pode ser a que a primeira requisição acabou de começar, fica
 *     como estava.
 *
 * Apaga tudo o que plantou no fim.
 */
import { execute, getPool, queryOne } from "@/db/client";
import { MSG_REINICIO } from "@/lib/conexos/conferencia/em-execucao";
import { recuperarInterrompidas } from "@/lib/conexos/conferencia/recuperacao";

const VELHA = "conf-teste-presa-velha";
const NOVA = "conf-teste-presa-nova";
const CARGA = "cc-teste-presa-velha";

let falhas = 0;
function conferir(ok: boolean, o_que: string) {
  console.log(`${ok ? "✓" : "✗"} ${o_que}`);
  if (!ok) falhas++;
}

async function limpar() {
  await execute(`delete from conferencias_cargas where id = @p0`, [CARGA]);
  for (const id of [VELHA, NOVA]) {
    await execute(`delete from conferencias_sp where conferencia_id = @p0`, [id]);
    await execute(`delete from conferencias where id = @p0`, [id]);
  }
}

async function main() {
  await limpar();
  await execute(
    `insert into conferencias (id, usuario, alcance, status, andamento, criado_em)
     values (@p0, 'teste', 'BASE', 'COMPARANDO', '{"fase":"Comparando os valores","feitas":55000}',
             dateadd(hour, -2, sysdatetimeoffset())),
            (@p1, 'teste', 'BASE', 'LENDO', null, sysdatetimeoffset())`,
    [VELHA, NOVA],
  );
  for (const id of [VELHA, NOVA])
    await execute(
      `insert into conferencias_sp (conferencia_id, ordem, conexo_id, valores)
       values (@p0, 1, '1', '{}'), (@p0, 2, '2', '{}')`,
      [id],
    );
  await execute(
    `insert into conferencias_cargas (id, conferencia_id, usuario, status, criado_em)
     values (@p0, @p1, 'teste', 'GERANDO', dateadd(hour, -2, sysdatetimeoffset()))`,
    [CARGA, VELHA],
  );

  recuperarInterrompidas();
  recuperarInterrompidas(); // a segunda chamada do mesmo processo não faz nada
  // Roda em segundo plano: espera o banco refletir.
  for (let i = 0; i < 50; i++) {
    const situacao = await queryOne<{ status: string }>(
      `select status from conferencias_cargas where id = @p0`,
      [CARGA],
    );
    if (situacao?.status !== "GERANDO") break;
    await new Promise((ok) => setTimeout(ok, 200));
  }

  const velha = await queryOne<{
    status: string;
    mensagem: string | null;
    andamento: string | null;
  }>(`select status, mensagem, andamento from conferencias where id = @p0`, [VELHA]);
  conferir(velha?.status === "ERRO", `conferência antiga: ERRO (está ${velha?.status})`);
  conferir(velha?.mensagem === MSG_REINICIO, "conferência antiga: mensagem do reinício");
  conferir(velha?.andamento == null, "conferência antiga: andamento limpo");
  const spVelha = await queryOne<{ n: number }>(
    `select count(*) as n from conferencias_sp where conferencia_id = @p0`,
    [VELHA],
  );
  conferir(Number(spVelha?.n) === 0, "conferência antiga: área temporária apagada");

  const nova = await queryOne<{ status: string }>(
    `select status from conferencias where id = @p0`,
    [NOVA],
  );
  conferir(nova?.status === "LENDO", `conferência de agora: intacta (está ${nova?.status})`);
  const spNova = await queryOne<{ n: number }>(
    `select count(*) as n from conferencias_sp where conferencia_id = @p0`,
    [NOVA],
  );
  conferir(Number(spNova?.n) === 2, "conferência de agora: área temporária intacta");

  const carga = await queryOne<{ status: string; mensagem: string | null }>(
    `select status, mensagem from conferencias_cargas where id = @p0`,
    [CARGA],
  );
  conferir(carga?.status === "ERRO", `geração antiga: ERRO (está ${carga?.status})`);
  conferir(/^Interrompida a geração:/.test(carga?.mensagem ?? ""), "geração antiga: mensagem");

  await limpar();
  await (await getPool()).close();
  console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch(async (erro) => {
  console.error(erro);
  await limpar().catch(() => {});
  process.exit(1);
});
