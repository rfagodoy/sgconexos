/**
 * Versão do sistema, para exibir na tela.
 *
 * ⚠️ NÃO edite à mão. A fonte é o `version` do `package.json`; este arquivo e o
 * `#define AppVersion` do `installer/sgconexos.iss` são derivados dele.
 *
 *   npm run versao 1.0.3     sobe nos três lugares
 *   npm run check:versao     confere que estão iguais
 *
 * Os três já divergiram uma vez (`1.0.01` aqui contra `1.0.1` no pacote). Desde
 * a 1.0.2 isso ficou mais caro: o instalador usa a versão do `.iss` para impedir
 * que uma versão antiga seja instalada por cima de uma nova, e comparar o número
 * errado deixaria passar exatamente o caso que a guarda existe para barrar.
 */
export const APP_VERSION = "1.1.11";
