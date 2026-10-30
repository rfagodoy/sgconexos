/**
 * Conversores de texto para os tipos do sistema, usados pela importação.
 *
 * Este arquivo já foi o layout e o parser da importação histórica em CSV, feita
 * no NAVEGADOR. Esse caminho morreu quando a importação foi para o servidor
 * (`import-streaming.ts` lê a planilha em streaming direto para o staging), e o
 * que restou aqui são três funções de conversão que continuam vivas e usadas em
 * vários pontos — a leitura no servidor, a edição colada na grade e a
 * atualização em massa.
 *
 * O que saiu junto com o parser antigo: `IMPORT_COLUMNS` (o layout de colunas),
 * `generateTemplateCSV`, `parseImportFile`, `validateRows` e `toConexo`, além do
 * módulo `template-versions.ts` inteiro, que existia só para versionar aquele
 * template. Quem gera o modelo de importação hoje é `export-xlsx.ts`, no modo
 * "modelo".
 *
 * O `parseCSV` também saiu, na limpeza da auditoria: seu último consumidor era
 * `bulk-update.ts`, que não era chamado por ninguém. O sistema lê XLSX, não CSV.
 */
import {
  arredondarDecimal,
  cabeNoBanco,
  CASAS_DECIMAIS_MAX,
  decimalDeNumero,
  decimalDeTextoBR,
  dividirPor100,
  type Decimal,
} from "@/lib/decimal";

/**
 * Casas decimais que o sistema aceita num número informado — na planilha ou na
 * edição da grade. A partir daqui o valor é arredondado. São as 10 casas do
 * `DECIMAL(28,10)` do banco (migração 019); a regra vive em `@/lib/decimal`.
 */
export { CASAS_DECIMAIS_MAX };

/**
 * Arredonda a `CASAS_DECIMAIS_MAX` casas, meio para longe do zero. Pelo TEXTO:
 * com 10 casas, `n * 1e10` passa de 2^53 já a partir de ~900 mil e a conta em
 * `number` erraria o arredondamento.
 */
export function arredondarCasas(n: number, casas = CASAS_DECIMAIS_MAX): number {
  if (!Number.isFinite(n)) return n;
  const d = decimalDeNumero(n);
  return d === null ? n : Number(arredondarDecimal(d, casas));
}

/**
 * `true` quando arredondar a `CASAS_DECIMAIS_MAX` casas muda o valor de
 * verdade — não por ruído binário. `0,1 + 0,2` vale 0,30000000000000004 no
 * Excel e no JavaScript, e avisar "arredondado" por isso seria alarme falso.
 */
export function temMaisCasasQueOLimite(n: number, casas = CASAS_DECIMAIS_MAX): boolean {
  if (!Number.isFinite(n)) return false;
  return Math.abs(arredondarCasas(n, casas) - n) > 1e-12 * Math.max(1, Math.abs(n));
}

/**
 * Texto de uma célula NUMÉRICA da planilha, no formato que `parseNumberBR` lê.
 *
 * ── Por que não `String(v)` ────────────────────────────────────────────────
 * Era o que se fazia, e multiplicava valores por 1.000: `String(2.125)` é
 * "2.125", e no formato brasileiro ponto seguido de três dígitos é separador de
 * milhar — `parseNumberBR` devolvia 2125. Pegava todo número cuja parte
 * decimal tinha exatamente 3 casas (0,015 → 15). O texto sai com VÍRGULA
 * decimal e sem separador de milhar, que é o que o Excel em português mostra, e
 * a leitura brasileira passa a acertar.
 *
 * Já sai arredondado a `casas` (10, ou 16 na Taxa de Conversão — `casasDoCampo`): o staging guarda o valor que
 * vai para o banco, e a conferência avisa quantas células foram arredondadas.
 */
export function numeroDaPlanilhaParaTexto(n: number, casas = CASAS_DECIMAIS_MAX): string {
  const d = decimalDeNumero(n);
  if (d === null) return String(n);
  return arredondarDecimal(d, casas).replace(".", ",");
}

/**
 * Número EXATO de um texto brasileiro ("1.234.567,1234567891"), já arredondado
 * às casas do banco. `null` quando não é número ou não cabe no DECIMAL(28,10)
 * (mais de 18 dígitos antes da vírgula).
 *
 * É o que se GRAVA. `parseNumberBR`, abaixo, é a mesma leitura como `number`,
 * para as contas — e perde a partir do 16º dígito.
 */
export function decimalDaPlanilha(v: string, casas = CASAS_DECIMAIS_MAX): Decimal | null {
  const d = decimalDeTextoBR(v);
  if (d === null) return null;
  const r = arredondarDecimal(d, casas);
  return cabeNoBanco(r) ? r : null;
}

/**
 * Percentual da planilha → fração que o banco guarda, já nas casas do banco
 * ("2.32" → "0.0232"). É a Variação (1.1.12). A conta é no TEXTO
 * (`dividirPor100` só anda a vírgula), sem erro binário.
 */
export function fracaoDePercentual(d: Decimal): Decimal {
  return arredondarDecimal(dividirPor100(d), CASAS_DECIMAIS_MAX);
}

export function parseNumberBR(v: string, casas = CASAS_DECIMAIS_MAX): number {
  const d = decimalDaPlanilha(v, casas);
  return d === null ? NaN : Number(d);
}

/**
 * `true` quando o TEXTO traz um número brasileiro com mais casas que o limite
 * (`0,12345678901`). É o caso da célula de texto na planilha; a numérica é
 * contada pelo próprio valor, em `temMaisCasasQueOLimite`.
 */
export function textoTemMaisCasasQueOLimite(v: string, casas = CASAS_DECIMAIS_MAX): boolean {
  return new RegExp(`^[-+]?[\\d.]*,\\d{${casas + 1},}\\s*%?$`).test(v.trim());
}

/**
 * A data existe no calendário? `new Date("2024-02-31")` NÃO falha: rola para
 * 2 de março. Como as colunas de data são texto no banco, "31/02/2024" era
 * gravada como "2024-02-31" sem aviso nenhum (achado pelo teste unitário, #29).
 */
function dataExiste(ano: number, mes: number, dia: number): boolean {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function parseDateISO(v: string): string | null {
  if (!v) return null;
  // aceita YYYY-MM-DD ou DD/MM/YYYY
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return dataExiste(+iso[1], +iso[2], +iso[3]) ? v : null;
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    if (!dataExiste(+m[3], +m[2], +m[1])) return null;
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  // Serial do Excel: célula numérica NÃO formatada como data chega como número
  // puro (ex.: "42290" ou "41938,95833"). Converte contando dias a partir de
  // 1899-12-30 (época do Excel; a parte fracionária = hora, descartada).
  // Ex.: 42290 → 2015-10-13. Só datas plausíveis (1..2958465 ≈ ano 9999).
  if (/^\d+(?:[.,]\d+)?$/.test(v)) {
    const serial = Number(v.replace(",", "."));
    if (Number.isFinite(serial) && serial >= 1 && serial < 2958466) {
      const ms = Math.floor(serial) * 86400000 + Date.UTC(1899, 11, 30);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
  }
  return null;
}
