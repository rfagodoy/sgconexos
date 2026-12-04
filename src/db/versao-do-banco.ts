/**
 * O banco está numa versão MAIS NOVA que o sistema instalado? (1.4.22)
 *
 * Acontece de dois jeitos: o instalador voltou à versão anterior depois de uma
 * atualização que já tinha alterado o banco, ou alguém restaurou aqui o backup
 * de um ambiente mais novo. O sistema continua subindo — voltar de versão é um
 * caminho previsto —, mas pode pedir ao banco algo que mudou de forma, e o
 * sintoma apareceria longe, como erro numa tela qualquer. Aqui a causa fica
 * escrita: no log e em Administração › Erros, como alerta.
 *
 * A comparação é pelos NOMES das migrations: as que o banco registra em
 * `schema_migrations` contra os arquivos que este pacote traz.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execute, query } from "@/db/client";
import { registrar } from "@/lib/log";

const ORIGEM = "Versão do banco";

/**
 * As migrations que o banco tem e o pacote não conhece. Pura, para o teste:
 * com a lista do pacote vazia (pasta não encontrada) não opina.
 */
export function migrationsDesconhecidas(
  noBanco: readonly string[],
  noPacote: readonly string[],
): string[] {
  if (!noPacote.length) return [];
  const conhecidas = new Set(noPacote);
  return noBanco.filter((nome) => !conhecidas.has(nome)).sort();
}

/**
 * Onde este pacote guarda as migrations: `db/` na instalação, `src/db/` no
 * repositório. `__SG_APP_DIR` é a pasta do `start-server.mjs`; o serviço do
 * Windows não garante que a pasta de trabalho seja a do sistema.
 */
function pastaDasMigrations(): string | null {
  const bases = [process.env.__SG_APP_DIR, process.cwd()].filter((base): base is string => !!base);
  for (const base of bases) {
    for (const rel of [join("db", "migrations"), join("src", "db", "migrations")]) {
      const caminho = join(base, rel);
      if (existsSync(caminho)) return caminho;
    }
  }
  return null;
}

let conferido = false;

/** Confere uma vez por processo. Nunca lança. */
export function avisarSeBancoMaisNovo(): void {
  if (conferido) return;
  conferido = true;
  void conferir().catch((erro) => {
    registrar("aviso", "banco.versao_nao_conferida", {
      mensagem: erro instanceof Error ? erro.message : String(erro),
    });
  });
}

async function conferir(): Promise<void> {
  const pasta = pastaDasMigrations();
  if (!pasta) return;
  const noPacote = readdirSync(pasta).filter((arquivo) => arquivo.endsWith(".sql"));
  const noBanco = (await query<{ nome: string }>(`select nome from schema_migrations`)).map(
    (linha) => linha.nome,
  );
  const aMais = migrationsDesconhecidas(noBanco, noPacote);
  if (!aMais.length) return;

  const mensagem =
    `O banco de dados está numa versão mais nova que o sistema instalado: tem ` +
    `${aMais.length} atualização(ões) que esta versão não conhece. ` +
    `Instale a versão do sistema que corresponde ao banco.`;
  registrar("aviso", "banco.mais_novo_que_o_sistema", { migrations: aMais });
  // Um alerta por dia, e não um a cada reinício do serviço.
  await execute(
    `if not exists (select 1 from erros_sistema
                     where origem = @p0 and quando > dateadd(day, -1, sysdatetimeoffset()))
     begin
       if col_length('dbo.erros_sistema','servidor') is not null
         insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel, servidor)
         values (@p0, @p1, @p2, N'(sistema)', 'alerta', @p3)
       else
         insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel)
         values (@p0, @p1, @p2, N'(sistema)', 'alerta')
     end`,
    [ORIGEM, mensagem, aMais.join("\n"), (await import("@/lib/instancia")).nomeInstancia()],
  );
}
