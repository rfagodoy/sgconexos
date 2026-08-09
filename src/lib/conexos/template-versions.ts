import { IMPORT_COLUMNS, generateTemplateCSV } from "./import";

/**
 * Versionamento do layout de importação histórica de conexos.
 * O `currentVersion` é embutido em uma linha de comentário do CSV
 * para rastreabilidade e validação cruzada na importação.
 */
export interface TemplateVersion {
  version: string;
  publishedAt: string;
  changes: string[];
}

export const TEMPLATE_VERSIONS: TemplateVersion[] = [
  {
    version: "1.3.0",
    publishedAt: "2026-08-08",
    changes: [
      "Origem passou a ser OBRIGATÓRIA e só aceita VENDA ou REEXIBICAO — a linha que não permitir decidir vira pendência.",
      "O valor IMPORTACAO deixou de existir: ele não pertencia a nenhum dos dois lados do produto.",
    ],
  },
  {
    version: "1.2.0",
    publishedAt: "2026-05-25",
    changes: [
      "Incluídos campos de DC bruto, DC aberto até e DC pagos.",
      "Ajuste de hint do campo Origem para aceitar IMPORTACAO.",
    ],
  },
  {
    version: "1.1.0",
    publishedAt: "2026-04-10",
    changes: [
      "Adicionados campos financeiros completos (Variação, Atualizado, Pagar).",
      "Suporte a separador `;` ou `,` na detecção automática.",
    ],
  },
  {
    version: "1.0.0",
    publishedAt: "2026-03-01",
    changes: ["Versão inicial do layout (44 colunas)."],
  },
];

export const CURRENT_TEMPLATE_VERSION = TEMPLATE_VERSIONS[0].version;

/** Gera CSV de template com cabeçalho versionado. */
export function generateVersionedTemplateCSV(): string {
  const csv = generateTemplateCSV();
  const header = `# Template Conexos v${CURRENT_TEMPLATE_VERSION} - ${new Date().toISOString().slice(0, 10)}\n`;
  return header + csv;
}

/** Texto de ajuda exibido no popover de download. */
export const TEMPLATE_HELP_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: "Como preencher",
    items: [
      "Encoding UTF-8, separador `;` ou `,` (detectado automaticamente).",
      "Datas em `YYYY-MM-DD` ou `DD/MM/YYYY`.",
      "Valores monetários e percentuais: aceitam `1.250,50`, `1250.50` ou `1.250.50%`.",
      "`Produto`, `Participante` e `Origem` são obrigatórios — demais campos são opcionais.",
    ],
  },
  {
    title: "Origem aceita",
    items: ["`VENDA`", "`REEXIBICAO`", "Sem padrão: a origem é obrigatória em toda linha."],
  },
  {
    title: "Campos não mapeados",
    items: [
      "Colunas não reconhecidas pelo sistema são ignoradas com aviso.",
      "Campos auxiliares (sUse, Empresa contratada) são preservados em Observações com a tag `[LEGADO]`.",
    ],
  },
];

export const TEMPLATE_COLUMN_COUNT = IMPORT_COLUMNS.length;
