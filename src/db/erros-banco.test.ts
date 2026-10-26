import { describe, expect, it } from "vitest";
import { explicarErroDoBanco, mensagemDoErro } from "./erros-banco";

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
    const m = explicarErroDoBanco(doSqlServer(9002, LOG_CHEIO));
    expect(m).toMatch(/log de transações do SQL Server encheu/);
    expect(m).toMatch(/backup do log/);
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
    const e = Object.assign(new Error("x"), { originalError: { info: { number: 9002 } } });
    expect(explicarErroDoBanco(e)).toMatch(/log de transações/);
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
