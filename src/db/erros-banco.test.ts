import { describe, expect, it } from "vitest";
import { explicarErroDoBanco, explicarRecusaDoBanco, mensagemDoErro } from "./erros-banco";

/** Como o mssql entrega um erro do SQL Server: número no erro e no `originalError`. */
const doSqlServer = (number: number, message: string) =>
  Object.assign(new Error(message), {
    code: "EREQUEST",
    number,
    originalError: Object.assign(new Error(message), { info: { number, message } }),
  });

const LOG_CHEIO =
  "The transaction log for database 'sgconexos' is full due to 'LOG_BACKUP' and the holdup lsn is (39:2171:37).";

describe("explicarErroDoBanco", () => {
  it("log de transações cheio (9002), o caso da base do cliente em 26/10", () => {
    const mensagem = explicarErroDoBanco(doSqlServer(9002, LOG_CHEIO));
    expect(mensagem).toMatch(/log de transações do SQL Server encheu/);
    expect(mensagem).toMatch(/backup do log/);
  });

  it("arquivo de dados ou disco cheio (1105, 1101)", () => {
    expect(explicarErroDoBanco(doSqlServer(1105, "Could not allocate space"))).toMatch(
      /arquivo de dados/,
    );
    expect(explicarErroDoBanco(doSqlServer(1101, "Could not allocate a new page"))).toMatch(
      /arquivo de dados/,
    );
  });

  it("só pela mensagem, quando o número se perdeu", () => {
    expect(explicarErroDoBanco(new Error(`A conferência parou: ${LOG_CHEIO}`))).toMatch(
      /log de transações/,
    );
  });

  it("número só no originalError", () => {
    const erro = Object.assign(new Error("x"), { originalError: { info: { number: 9002 } } });
    expect(explicarErroDoBanco(erro)).toMatch(/log de transações/);
  });

  it("recusas que a pessoa provoca têm frase própria para a tela (1.4.23)", () => {
    const emUso = Object.assign(
      new Error(
        'The DELETE statement conflicted with the REFERENCE constraint "fk_conexos_funcao". The conflict occurred in database "sgconexos", table "dbo.conexos", column \'funcao_id\'.',
      ),
      { number: 547 },
    );
    expect(explicarRecusaDoBanco(emUso)).toMatch(/está em uso/);
    expect(explicarRecusaDoBanco(emUso)).not.toMatch(/fk_conexos|dbo\./);

    // 547 também é CHECK e FK na inclusão: esses não são "em uso".
    const check = Object.assign(
      new Error('The INSERT statement conflicted with the CHECK constraint "ck_x".'),
      { number: 547 },
    );
    expect(explicarRecusaDoBanco(check)).toBeNull();

    expect(explicarRecusaDoBanco(Object.assign(new Error("dup"), { number: 2627 }))).toMatch(
      /Já existe/,
    );
    expect(explicarRecusaDoBanco(Object.assign(new Error("dup"), { number: 2601 }))).toMatch(
      /Já existe/,
    );
    expect(explicarRecusaDoBanco(Object.assign(new Error("x"), { number: 1205 }))).toMatch(
      /Tente de novo/,
    );
    expect(
      explicarRecusaDoBanco(
        Object.assign(new Error("Timeout: Request failed to complete in 60000ms"), {
          code: "ETIMEOUT",
        }),
      ),
    ).toMatch(/tempo máximo/);
    expect(explicarRecusaDoBanco(new Error("qualquer outra coisa"))).toBeNull();
    // Falta de espaço não é recusa da pessoa: continua em `explicarErroDoBanco`.
    expect(explicarRecusaDoBanco(Object.assign(new Error("x"), { number: 9002 }))).toBeNull();
  });

  it("os outros erros ficam como estão", () => {
    expect(explicarErroDoBanco(doSqlServer(1205, "deadlock"))).toBeNull();
    expect(
      explicarErroDoBanco(new Error("Timeout: Request failed to complete in 300000ms")),
    ).toBeNull();
    expect(explicarErroDoBanco(null)).toBeNull();
    expect(mensagemDoErro(new Error("outro"))).toBe("outro");
  });
});
