/**
 * Script de seed inicial — popula as tabelas com os dados de demonstração.
 * Execute com: npx tsx src/db/seed.ts
 */
import { db } from "./index";
import {
  tiposSolicitacao,
  situacoesPagamento,
  origemDespesa,
  tiposObra,
  funcoes,
  paises,
  moedas,
  indicesReajuste,
  orcamento,
  pessoas,
  contratos,
  contratoPartes,
  produtos,
  elencoItems,
  licenciamentos,
  reexibicoes,
} from "./schema";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pad2(n: number) {
  return n.toString().padStart(2, "0");
}

function buildLookupSeed(
  storageKey: string,
  seed: Array<{ nome: string; codigo?: string; extra?: Record<string, string> }>,
) {
  const now = new Date();
  return seed.map((s, idx) => ({
    id: `${storageKey}-${idx + 1}`,
    codigo: s.codigo ?? pad2(idx + 1),
    nome: s.nome,
    status: "ATIVO",
    extra: s.extra ?? null,
    criadoEm: now,
    atualizadoEm: now,
  }));
}

// ─── Seed data ────────────────────────────────────────────────────────────────

async function seedLookups() {
  console.log("Seeding lookup tables...");

  await db.insert(tiposSolicitacao)
    .values(buildLookupSeed("conexos:tipos-solicitacao:v1", [{ nome: "PJ" }, { nome: "PF" }]))
    .onConflictDoNothing();

  await db.insert(situacoesPagamento)
    .values(buildLookupSeed("conexos:situacoes-pagamento:v1", [
      { nome: "Aguardando liberação" },
      { nome: "Em aberto" },
      { nome: "Pago" },
      { nome: "Bloqueado – Aguardando conclusão de cessão de direitos" },
      { nome: "Bloqueado – Dados bancários desatualizados" },
      { nome: "Bloqueado – Empresa baixada na Receita Federal" },
      { nome: "Bloqueado – Empresa inapta/suspensa na Receita Federal" },
      { nome: "Bloqueado – Interveniente falecido – Inventário em andamento" },
    ]))
    .onConflictDoNothing();

  await db.insert(origemDespesa)
    .values(buildLookupSeed("conexos:origem-despesa:v1", [{ nome: "Venda" }, { nome: "Reexibição" }]))
    .onConflictDoNothing();

  await db.insert(tiposObra)
    .values(buildLookupSeed("conexos:tipos-obra:v1", [{ nome: "Novela" }, { nome: "Série" }]))
    .onConflictDoNothing();

  await db.insert(funcoes)
    .values(buildLookupSeed("conexos:funcoes:v1", [
      { nome: "Ator",              extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Atriz",             extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Narrador",          extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Narradora",         extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Direção – Base elenco", extra: { considerar: "DIRECAO_CRIACAO" } },
      { nome: "Roteirista",        extra: { considerar: "DIRECAO_CRIACAO" } },
      { nome: "Autor",             extra: { considerar: "DIRECAO_CRIACAO" } },
      { nome: "Autora",            extra: { considerar: "DIRECAO_CRIACAO" } },
    ]))
    .onConflictDoNothing();

  await db.insert(paises)
    .values(buildLookupSeed("conexos:paises:v1", [
      { codigo: "BRA", nome: "Brasil" },
      { codigo: "USA", nome: "Estados Unidos" },
      { codigo: "GBR", nome: "Reino Unido" },
      { codigo: "PRT", nome: "Portugal" },
      { codigo: "ESP", nome: "Espanha" },
      { codigo: "FRA", nome: "França" },
      { codigo: "ITA", nome: "Itália" },
      { codigo: "DEU", nome: "Alemanha" },
      { codigo: "ARG", nome: "Argentina" },
      { codigo: "MEX", nome: "México" },
    ]))
    .onConflictDoNothing();

  await db.insert(moedas)
    .values(buildLookupSeed("conexos:moedas:v1", [
      { codigo: "BRL", nome: "Real" },
      { codigo: "EUR", nome: "Euro" },
      { codigo: "GBP", nome: "Libra" },
      { codigo: "USD", nome: "Dólar Americano" },
    ]))
    .onConflictDoNothing();

  await db.insert(indicesReajuste)
    .values(buildLookupSeed("conexos:indices-reajuste:v1", [
      { codigo: "01", nome: "IPCA" },
      { codigo: "02", nome: "IGP-M" },
    ]))
    .onConflictDoNothing();

  // orcamento: sem seed inicial
  console.log("  ✓ lookups");
}

async function seedPessoas() {
  console.log("Seeding pessoas...");
  const now = new Date();
  await db.insert(pessoas).values([
    {
      id: "p-001",
      tipoCadastro: "PJ_BRASILEIRA",
      nome: "Globosat Programadora Ltda.",
      cnpj: "27.865.757/0001-02",
      codigoSap: "1000045",
      email: "contato@globosat.com.br",
      telefonesCelular: ["(21) 99876-5432"],
      telefonesFixo: ["(21) 2540-3000"],
      status: "ATIVO",
      criadoEm: new Date("2025-09-12T10:00:00Z"),
      atualizadoEm: now,
    },
    {
      id: "p-002",
      tipoCadastro: "PF_BRASILEIRA",
      nome: "Maria Clara Souza",
      cpf: "390.533.447-05",
      codigoSap: "2000128",
      email: "maria.souza@example.com",
      telefonesCelular: ["(11) 98765-4321"],
      telefonesFixo: [],
      status: "ATIVO",
      criadoEm: new Date("2025-10-04T14:22:00Z"),
      atualizadoEm: now,
    },
    {
      id: "p-003",
      tipoCadastro: "PJ_ESTRANGEIRA",
      nome: "BBC Studios Distribution Ltd.",
      numeroIdentificacao: "GB123456789",
      codigoSap: "3000077",
      email: "licensing@bbcstudios.com",
      telefonesCelular: [],
      telefonesFixo: [],
      status: "ATIVO",
      criadoEm: new Date("2025-08-01T09:15:00Z"),
      atualizadoEm: now,
    },
    {
      id: "p-004",
      tipoCadastro: "PF_ESTRANGEIRA",
      nome: "John A. Whitman",
      numeroIdentificacao: "US987654321",
      codigoSap: "3000078",
      email: "john.whitman@example.com",
      telefonesCelular: [],
      telefonesFixo: [],
      status: "INATIVO",
      criadoEm: new Date("2024-12-20T16:00:00Z"),
      atualizadoEm: now,
    },
  ]).onConflictDoNothing();
  console.log("  ✓ pessoas");
}

async function seedContratos() {
  console.log("Seeding contratos...");
  const now = new Date();

  await db.insert(contratos).values([
    {
      id: "c-001",
      tipoContrato: "VENDA",
      numeroContrato: "LIC-2025-0001",
      instrumentoLicenciamento: "LIC-2025-0001",
      numeroContratoSUseLicenciamento: "SU-9087",
      inicioVigencia: "2025-01-01",
      terminoVigencia: "2027-12-31",
      moedaId: "conexos:moedas:v1-2",       // EUR
      paisOrigemId: "conexos:paises:v1-3",  // GBR
      dataAssinatura: "2024-12-15",
      observacoes: "Contrato de licenciamento internacional.",
      status: "ATIVO",
      vendaBruta: 100000,
      taxaConversao: 5.5,
      deducoes: 5000,
      valorBrutoContrato: 550000,
      valorLiquidoRepasse: 545000,
      percentualSobreVenda: 10,
      criadoEm: new Date("2024-12-15T10:00:00Z"),
      atualizadoEm: now,
    },
    {
      id: "c-002",
      tipoContrato: "SERVICOS_ARTISTICOS",
      numeroContrato: "SA-2025-0042",
      inicioVigencia: "2025-03-01",
      terminoVigencia: "2026-02-28",
      moedaId: "conexos:moedas:v1-1",      // BRL
      paisOrigemId: "conexos:paises:v1-1", // BRA
      dataAssinatura: "2025-02-20",
      observacoes: "Prestação de serviços artísticos – elenco principal.",
      status: "ATIVO",
      percentualSobreReexibicao: 15,
      criadoEm: new Date("2025-02-20T09:00:00Z"),
      atualizadoEm: now,
    },
  ]).onConflictDoNothing();

  await db.insert(contratoPartes).values([
    { id: "cp-c-001-0", contratoId: "c-001", pessoaId: "p-003", papel: "CONTRATANTE" },
    { id: "cp-c-002-0", contratoId: "c-002", pessoaId: "p-002", papel: "CONTRATADA" },
    { id: "cp-c-002-1", contratoId: "c-002", pessoaId: "p-001", papel: "INTERVENIENTE" },
  ]).onConflictDoNothing();

  console.log("  ✓ contratos");
}

async function seedProdutos() {
  console.log("Seeding produtos...");
  const now = new Date();

  await db.insert(produtos).values([
    {
      id: "pr-001",
      tipoObraId: "conexos:tipos-obra:v1-1", // Novela
      titulo: "Sonhos do Amanhecer",
      numeroCapitulos: 120,
      dataInicioGravacao: "2024-03-01",
      dataFimGravacao: "2024-11-15",
      dataInicioExibicao: "2025-01-13",
      dataFimExibicao: "2025-06-20",
      totalPagoElenco: 5240000,
      status: "ATIVO",
      criadoEm: new Date("2025-01-10T10:00:00Z"),
      atualizadoEm: now,
    },
    {
      id: "pr-002",
      tipoObraId: "conexos:tipos-obra:v1-2", // Série
      titulo: "Linha Tênue",
      numeroCapitulos: 10,
      dataInicioGravacao: "2025-05-02",
      dataFimGravacao: "2025-09-30",
      dataInicioExibicao: "2026-03-01",
      dataFimExibicao: "2026-05-10",
      totalPagoElenco: 1800000,
      status: "RASCUNHO",
      criadoEm: new Date("2025-04-12T09:00:00Z"),
      atualizadoEm: now,
    },
  ]).onConflictDoNothing();

  await db.insert(elencoItems).values([
    {
      id: "el-1",
      produtoId: "pr-001",
      contratoId: "c-002",
      pessoaId: "p-002",
      funcaoId: "conexos:funcoes:v1-1", // Ator
      papel: "Protagonista",
      fotos: [],
    },
  ]).onConflictDoNothing();

  await db.insert(licenciamentos).values([
    {
      id: "lc-1",
      produtoId: "pr-001",
      contratoId: "c-001",
      dataBase: "2025-07-01",
      observacoes: "",
    },
  ]).onConflictDoNothing();

  await db.insert(reexibicoes).values([
    {
      id: "rx-1",
      produtoId: "pr-001",
      data: "2026-02-10",
      dataBase: "2024-11-15",
      capitulosReexibidos: 120,
      canal: "Vale a Pena Ver de Novo",
    },
  ]).onConflictDoNothing();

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
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed falhou:", err);
  process.exit(1);
});
