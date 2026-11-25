/**
 * Pasta dos arquivos temporários do sistema (1.4.28) — só servidor.
 *
 * Planilhas enviadas, exportações prontas e planilhas de inconsistências têm
 * dados pessoais. Até a 1.4.27 ficavam na pasta temporária do Windows
 * (`C:\Windows\Temp` para o serviço), que outros programas e usuários do
 * servidor também usam. O instalador cria `<pasta do sistema>\tmp`, restrita
 * ao serviço e aos administradores, e grava `SG_PASTA_TEMP` no `.env`. Sem a
 * variável (desenvolvimento), vale a pasta temporária do sistema operacional.
 */
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";

let pronta: string | null = null;

export function pastaTemporaria(): string {
  if (pronta) return pronta;
  const configurada = process.env.SG_PASTA_TEMP?.trim();
  if (configurada) {
    mkdirSync(configurada, { recursive: true });
    pronta = configurada;
  } else pronta = tmpdir();
  return pronta;
}
