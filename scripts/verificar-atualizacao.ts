/**
 * Confere a etapa de ATUALIZAÇÃO sobre um conexo REAL do banco: altera campos
 * do próprio conexo, verifica o resultado e RESTAURA os valores originais.
 *
 *   npx tsx --env-file=.env scripts/verificar-atualizacao.ts
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

// Conexo cobaia: o primeiro do banco. Guardamos o estado para restaurar.
const [alvo] = await query<{
  id: string;
  papel: string | null;
  media_ultimas_12: number | null;
  variacao: number | null;
  situacao_pagamento_id: string | null;
  numero_capitulos: number;
}>(
  `select top 1 c.id, c.papel, c.media_ultimas_12, c.variacao, c.situacao_pagamento_id,
          p.numero_capitulos
     from conexos c join produtos p on p.id = c.produto_id order by len(c.id), c.id`,
);
console.log(`conexo cobaia: ${alvo.id}\n`);
const original = { ...alvo };

const importId = `imp-upd-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status) values (@p0,'teste','PRONTA')`,
  [importId],
);

// Uma linha de ATUALIZAÇÃO: id preenchido, campos do conexo + um campo de
// produto (que deve ser recusado, não aplicado).
const celulas = {
  id: alvo.id,
  papel: "PAPEL-TESTE",
  mediaUltimas12: "1234,56",
  variacao: "20,71",
  situacao: "Pago",
  numeroCapitulos: "999", // pertence ao PRODUTO → deve virar pendência
  produto: "Nome Que Nao Deve Mudar", // idem
};
await execute(
  `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
   values (@p0, 3, @p1, null, null, @p2)`,
  [importId, alvo.id, JSON.stringify(celulas)],
);

await aplicarLookups(importId);
const r = await aplicarAtualizacoes(importId);
console.log(
  `linhas=${r.linhas}  campos aplicados=${r.camposAplicados}  ` +
    `não suportados=${r.camposNaoSuportados}  ids desconhecidos=${r.idsDesconhecidos}\n`,
);

const [depois] = await query<{
  papel: string | null;
  media_ultimas_12: number | null;
  variacao: number | null;
  situacao_pagamento_id: string | null;
  numero_capitulos: number;
  situacao_nome: string | null;
}>(
  `select c.papel, c.media_ultimas_12, c.variacao, c.situacao_pagamento_id,
          p.numero_capitulos, sp.nome as situacao_nome
     from conexos c join produtos p on p.id = c.produto_id
     left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
    where c.id = @p0`,
  [alvo.id],
);

diga(depois.papel === "PAPEL-TESTE", "papel atualizado", String(depois.papel));
diga(
  Number(depois.media_ultimas_12) === 1234.56,
  "decimal BR convertido (1234,56)",
  String(depois.media_ultimas_12),
);
// Exibida como % e gravada como fração: 20,71 → 0,2071.
diga(
  Math.abs(Number(depois.variacao) - 0.2071) < 1e-9,
  "variação gravada como fração (÷100)",
  String(depois.variacao),
);
diga(depois.situacao_nome === "Pago", "lookup resolvido por nome", String(depois.situacao_nome));
diga(
  Number(depois.numero_capitulos) === Number(original.numero_capitulos),
  "campo de PRODUTO não foi alterado (recusado)",
  `${original.numero_capitulos} → ${depois.numero_capitulos}`,
);
diga(
  r.camposNaoSuportados === 2,
  "as 2 colunas de produto viraram pendência",
  `${r.camposNaoSuportados}`,
);

const pend = await query<{ campo: string; mensagem: string }>(
  `select campo, mensagem from conexos_import_pendencias where import_id = @p0`,
  [importId],
);
console.log(`\n  pendências registradas:`);
for (const p of pend) console.log(`    · ${p.campo}: ${p.mensagem}`);

const [{ anteriores }] = await query<{ anteriores: number }>(
  `select count(*) as anteriores from conexos_import_mapa where import_id = @p0 and tipo = 'campoAnterior'`,
  [importId],
);
diga(Number(anteriores) === 1, "valor anterior guardado para auditoria", `${anteriores}`);

// ── Restaura ───────────────────────────────────────────────────────────────
await execute(
  `update conexos set papel = @p1, media_ultimas_12 = @p2, variacao = @p3,
          situacao_pagamento_id = @p4 where id = @p0`,
  [
    alvo.id,
    original.papel,
    original.media_ultimas_12,
    original.variacao,
    original.situacao_pagamento_id,
  ],
);
await execute(`delete from conexos_import where id = @p0`, [importId]);

const [fim] = await query<{ papel: string | null; variacao: number | null }>(
  `select papel, variacao from conexos where id = @p0`,
  [alvo.id],
);
const restaurou =
  fim.papel === original.papel && Number(fim.variacao ?? 0) === Number(original.variacao ?? 0);
console.log(`\nconexo restaurado: ${restaurou ? "sim" : "NÃO"}`);

await (await getPool()).close();
process.exit(ok && restaurou ? 0 : 1);
