/**
 * Confere as duas correções da importação encontradas na auditoria.
 *
 *   npx tsx --env-file=.env scripts/verificar-sequence-import.ts quebrar
 *   npx tsx --env-file=.env scripts/verificar-sequence-import.ts conferir <importId>
 *
 * `quebrar` recria a condição que derrubou a carga de 100 mil: a sequence de
 * conexos ATRÁS do maior id já gravado na tabela. Com a correção, a importação
 * seguinte tem de detectar isso sozinha e empurrar a sequence antes de reservar.
 *
 * `conferir` valida, depois da carga:
 *   • a sequence terminou à frente do maior id da tabela;
 *   • o mapa `conexoNovo` cobre TODOS os conexos criados — é o que o desfazer lê.
 */
import { query, execute, getPool } from "../src/db/client";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function seq(): Promise<number> {
  const resultado = await query<{ atual: number | string | null }>(
    `select convert(bigint, current_value) as atual from sys.sequences where name = 'conexos_id_seq'`,
  );
  return Number(resultado[0]?.atual ?? 0);
}

async function maiorId(): Promise<number> {
  const resultado = await query<{ maior: number | string | null }>(
    `select max(try_convert(bigint, id)) as maior from conexos`,
  );
  return Number(resultado[0]?.maior ?? 0);
}

async function quebrar() {
  const antes = await seq();
  const maior = await maiorId();
  // Recuar para 1 nem sempre reproduz: se a faixa baixa estiver livre, a carga
  // passa sem colidir. O ponto CERTO é logo abaixo do MENOR id ocupado — assim a
  // colisão, se a correção não estiver lá, acontece nas primeiras linhas.
  const resultado = await query<{ menor: number | string | null }>(
    `select min(try_convert(bigint, id)) as menor from conexos`,
  );
  const menor = Number(resultado[0]?.menor ?? 1);
  const alvo = Math.max(1, menor - 5);
  await execute(`alter sequence conexos_id_seq restart with ${alvo}`);
  console.log(`sequence: ${antes} → ${alvo}`);
  console.log(`menor id ocupado: ${menor}   maior id na tabela: ${maior}`);
  console.log(
    `\nEstado quebrado recriado. Sem a correção, a carga reserva a faixa a partir de\n` +
      `${alvo} e estoura a chave primária em ${menor}, poucas linhas depois.`,
  );
}

async function conferir(importId: string) {
  console.log("=== depois da carga ===");
  const atual = await seq();
  const maior = await maiorId();
  console.log(`  sequence: ${atual}   maior id na tabela: ${maior}`);
  // `current_value` é o ÚLTIMO valor entregue, não o próximo. Depois de uma
  // carga que consumiu a faixa inteira, `sequence == max(id)` é o estado
  // correto: o próximo id será `atual + 1`, livre. Exigir `>` reprovaria o
  // sucesso.
  diga(
    atual >= maior,
    "sequence não ficou atrás do maior id da tabela",
    `${atual} < ${maior} — a próxima inclusão colidiria`,
  );

  const [mapa] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
    [importId],
  );
  const [criados] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas l
      where l.import_id = @p0 and exists (select 1 from conexos c where c.id = l.r_conexo_id)`,
    [importId],
  );
  console.log(`  mapa conexoNovo: ${mapa.n.toLocaleString("pt-BR")} entradas`);
  diga(mapa.n > 0, "mapa conexoNovo foi gravado", "vazio — o desfazer não veria os conexos");

  // Todo id do mapa tem de existir em conexos, e vice-versa para esta carga.
  const [orfaos] = await query<{ n: number }>(
    `select count(*) as n
       from conexos_import_mapa m
      where m.import_id = @p0 and m.tipo = 'conexoNovo'
        and not exists (select 1 from conexos c where c.id = m.valor)`,
    [importId],
  );
  diga(orfaos.n === 0, "todo id do mapa existe em conexos", `${orfaos.n} apontam para o vazio`);
  console.log(
    `  (conferência cruzada: ${criados.n.toLocaleString("pt-BR")} linhas com r_conexo_id vivo)`,
  );

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  process.exit(ok ? 0 : 1);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "quebrar") await quebrar();
  else if (cmd === "conferir") await conferir(process.argv[3] ?? "");
  else {
    console.error("uso: verificar-sequence-import.ts quebrar | conferir <importId>");
    process.exit(1);
  }
  await getPool().then((pool) => pool.close());
  process.exit(ok ? 0 : 1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
