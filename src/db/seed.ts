/**
 * Script de seed inicial — popula as tabelas com os dados de demonstração (SQL Server).
 * Execute com: npx tsx src/db/seed.ts
 *
 * As linhas usam colunas físicas (snake_case); arrays/objetos JSON vão como
 * string (NVARCHAR(MAX)). insertIgnore só insere quando o id ainda não existe.
 */
import { execute, getPool } from "./client";
import { LOOKUPS_PADRAO, linhasDoLookup } from "./lookups-padrao";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** INSERT idempotente por id; colunas = chaves do objeto (já em snake_case). */
async function insertIgnore(table: string, rows: Record<string, unknown>[]) {
  for (const row of rows) {
    const cols = Object.keys(row);
    const params = cols.map((c) => row[c]);
    const placeholders = cols.map((_, i) => `@p${i}`);
    const idIdx = cols.indexOf("id");
    const guard = idIdx >= 0 ? `if not exists (select 1 from ${table} where id = @p${idIdx}) ` : "";
    await execute(
      `${guard}insert into ${table} (${cols.join(", ")}) values (${placeholders.join(", ")})`,
      params,
    );
  }
}

// ─── Seed data ────────────────────────────────────────────────────────────────

/**
 * Cadastros básicos. Os valores NÃO ficam aqui: vêm de `lookups-padrao.ts`, a
 * mesma fonte que gera o `seed-config.sql` aplicado na instalação do cliente.
 * Duplicá-los aqui faria a base de desenvolvimento divergir da de produção sem
 * ninguém perceber.
 */
async function seedLookups() {
  console.log("Seeding lookup tables...");
  const now = new Date();
  for (const lookup of LOOKUPS_PADRAO) {
    await insertIgnore(
      lookup.tabela,
      linhasDoLookup(lookup).map((r) => ({ ...r, criado_em: now, atualizado_em: now })),
    );
  }
  console.log(`  ✓ lookups (${LOOKUPS_PADRAO.length} tabelas)`);
}

async function seedPessoas() {
  console.log("Seeding pessoas...");
  const now = new Date();
  await insertIgnore("pessoas", [
    {
      id: "p-001",
      tipo_cadastro: "PJ_BRASILEIRA",
      nome: "Globosat Programadora Ltda.",
      cnpj: "27.865.757/0001-02",
      codigo_sap: "1000045",
      email: "contato@globosat.com.br",
      telefones_celular: JSON.stringify(["(21) 99876-5432"]),
      telefones_fixo: JSON.stringify(["(21) 2540-3000"]),
      status: "ATIVO",
      criado_em: new Date("2025-09-12T10:00:00Z"),
      atualizado_em: now,
    },
    {
      id: "p-002",
      tipo_cadastro: "PF_BRASILEIRA",
      nome: "Maria Clara Souza",
      cpf: "390.533.447-05",
      codigo_sap: "2000128",
      email: "maria.souza@example.com",
      telefones_celular: JSON.stringify(["(11) 98765-4321"]),
      telefones_fixo: JSON.stringify([]),
      status: "ATIVO",
      criado_em: new Date("2025-10-04T14:22:00Z"),
      atualizado_em: now,
    },
    {
      id: "p-003",
      tipo_cadastro: "PJ_ESTRANGEIRA",
      nome: "BBC Studios Distribution Ltd.",
      numero_identificacao: "GB123456789",
      codigo_sap: "3000077",
      email: "licensing@bbcstudios.com",
      telefones_celular: JSON.stringify([]),
      telefones_fixo: JSON.stringify([]),
      status: "ATIVO",
      criado_em: new Date("2025-08-01T09:15:00Z"),
      atualizado_em: now,
    },
    {
      id: "p-004",
      tipo_cadastro: "PF_ESTRANGEIRA",
      nome: "John A. Whitman",
      numero_identificacao: "US987654321",
      codigo_sap: "3000078",
      email: "john.whitman@example.com",
      telefones_celular: JSON.stringify([]),
      telefones_fixo: JSON.stringify([]),
      status: "INATIVO",
      criado_em: new Date("2024-12-20T16:00:00Z"),
      atualizado_em: now,
    },
  ]);
  console.log("  ✓ pessoas");
}

async function seedContratos() {
  console.log("Seeding contratos...");
  const now = new Date();

  await insertIgnore("contratos", [
    {
      id: "c-001",
      tipo_contrato: "VENDA",
      numero_contrato: "LIC-2025-0001",
      instrumento_licenciamento: "LIC-2025-0001",
      numero_contrato_suse_licenciamento: "SU-9087",
      inicio_vigencia: "2025-01-01",
      termino_vigencia: "2027-12-31",
      moeda_id: "conexos:moedas:v1-2", // EUR
      pais_origem_id: "conexos:paises:v1-3", // GBR
      data_assinatura: "2024-12-15",
      observacoes: "Contrato de licenciamento internacional.",
      status: "ATIVO",
      venda_bruta: 100000,
      taxa_conversao: 5.5,
      deducoes: 5000,
      valor_bruto_contrato: 550000,
      valor_liquido_repasse: 545000,
      percentual_sobre_venda: 10,
      criado_em: new Date("2024-12-15T10:00:00Z"),
      atualizado_em: now,
    },
    {
      id: "c-002",
      tipo_contrato: "SERVICOS_ARTISTICOS",
      numero_contrato: "SA-2025-0042",
      inicio_vigencia: "2025-03-01",
      termino_vigencia: "2026-02-28",
      moeda_id: "conexos:moedas:v1-1", // BRL
      pais_origem_id: "conexos:paises:v1-1", // BRA
      data_assinatura: "2025-02-20",
      observacoes: "Prestação de serviços artísticos – elenco principal.",
      status: "ATIVO",
      percentual_sobre_reexibicao: 15,
      criado_em: new Date("2025-02-20T09:00:00Z"),
      atualizado_em: now,
    },
  ]);

  await insertIgnore("contrato_partes", [
    { id: "cp-c-001-0", contrato_id: "c-001", pessoa_id: "p-003", papel: "CONTRATANTE" },
    { id: "cp-c-002-0", contrato_id: "c-002", pessoa_id: "p-002", papel: "CONTRATADA" },
    { id: "cp-c-002-1", contrato_id: "c-002", pessoa_id: "p-001", papel: "INTERVENIENTE" },
  ]);

  console.log("  ✓ contratos");
}

async function seedProdutos() {
  console.log("Seeding produtos...");
  const now = new Date();

  await insertIgnore("produtos", [
    {
      id: "pr-001",
      tipo_obra_id: "conexos:tipos-obra:v1-1", // Novela
      titulo: "Sonhos do Amanhecer",
      numero_capitulos: 120,
      data_inicio_gravacao: "2024-03-01",
      data_fim_gravacao: "2024-11-15",
      data_inicio_exibicao: "2025-01-13",
      data_fim_exibicao: "2025-06-20",
      total_pago_elenco: 5240000,
      status: "ATIVO",
      criado_em: new Date("2025-01-10T10:00:00Z"),
      atualizado_em: now,
    },
    {
      id: "pr-002",
      tipo_obra_id: "conexos:tipos-obra:v1-2", // Série
      titulo: "Linha Tênue",
      numero_capitulos: 10,
      data_inicio_gravacao: "2025-05-02",
      data_fim_gravacao: "2025-09-30",
      data_inicio_exibicao: "2026-03-01",
      data_fim_exibicao: "2026-05-10",
      total_pago_elenco: 1800000,
      status: "RASCUNHO",
      criado_em: new Date("2025-04-12T09:00:00Z"),
      atualizado_em: now,
    },
  ]);

  await insertIgnore("elenco_items", [
    {
      id: "el-1",
      produto_id: "pr-001",
      contrato_id: "c-002",
      pessoa_id: "p-002",
      funcao_id: "conexos:funcoes:v1-1", // Ator
      papel: "Protagonista",
      fotos: JSON.stringify([]),
    },
  ]);

  await insertIgnore("licenciamentos", [
    {
      id: "lc-1",
      produto_id: "pr-001",
      contrato_id: "c-001",
      data_base: "2025-07-01",
      observacoes: "",
    },
  ]);

  await insertIgnore("reexibicoes", [
    {
      id: "rx-1",
      produto_id: "pr-001",
      data: "2026-02-10",
      data_base: "2024-11-15",
      capitulos_reexibidos: 120,
      canal: "Vale a Pena Ver de Novo",
    },
  ]);

  console.log("  ✓ produtos");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== Seed iniciado ===");
  await seedLookups();
  await seedPessoas();
  await seedContratos();
  await seedProdutos();
  console.log("=== Seed concluído ===");
  await (await getPool()).close();
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed falhou:", err);
  process.exit(1);
});
