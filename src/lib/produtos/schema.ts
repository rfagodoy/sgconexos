import { z } from "zod";

const dateStr = z.string().min(1, "Obrigatório");

const elencoItem = z.object({
  id: z.string(),
  contratoId: z.string().min(1, "Contrato obrigatório"),
  pessoaId: z.string().min(1, "Pessoa obrigatória"),
  funcaoId: z.string().min(1, "Função obrigatória"),
  papel: z.string().min(1, "Papel obrigatório").max(50, "Máximo 50 caracteres"),
  fotos: z.array(z.string()).optional(),
  personagem: z.string().max(100).optional(),
  valorPago: z.number().min(0).optional(),
});

const licenciamentoItem = z
  .object({
    id: z.string(),
    contratoId: z.string().optional(),
    orcamentoId: z.string().optional(),
    ordem: z.string().max(10).optional(),
    dataBase: z.string().optional(),
    paisId: z.string().optional(),
    janelaInicio: z.string().optional(),
    janelaFim: z.string().optional(),
    valor: z.number().min(0).optional(),
    observacoes: z.string().max(500).optional(),
  })
  .refine((l) => !l.contratoId || !!l.dataBase, {
    path: ["dataBase"],
    message: "Data base é obrigatória quando há contrato",
  });

const reexibicaoItem = z.object({
  id: z.string(),
  data: z.string().min(1, "Data obrigatória"),
  orcamentoId: z.string().optional(),
  ordem: z.string().max(10).optional(),
  dataBase: z.string().min(1, "Data base obrigatória"),
  capitulosReexibidos: z
    .number({ invalid_type_error: "Informe os capítulos reexibidos" })
    .int()
    .min(1, "Mínimo 1")
    .max(99999, "Máximo 99999"),
  canal: z.string().max(50).optional(),
  horario: z.string().max(10).optional(),
  observacoes: z.string().max(500).optional(),
});

export const produtoSchema = z
  .object({
    tipoObraId: z.string().min(1, "Tipo de obra obrigatório"),
    titulo: z.string().min(1, "Título obrigatório").max(100),
    numeroCapitulos: z
      .number({ invalid_type_error: "Número obrigatório" })
      .int()
      .min(1, "Mínimo 1")
      .max(999, "Máximo 999"),
    dataInicioGravacao: dateStr,
    dataFimGravacao: dateStr,
    dataInicioExibicao: dateStr,
    dataFimExibicao: dateStr,
    totalPagoElenco: z.number().min(0).optional(),
    elenco: z.array(elencoItem),
    licenciamentos: z.array(licenciamentoItem),
    reexibicoes: z.array(reexibicaoItem),
    status: z.enum(["RASCUNHO", "ATIVO", "INATIVO"]),
  })
  .refine((d) => d.dataFimGravacao >= d.dataInicioGravacao, {
    path: ["dataFimGravacao"],
    message: "Data final da gravação não pode ser menor que a inicial",
  })
  .refine((d) => d.dataFimExibicao >= d.dataInicioExibicao, {
    path: ["dataFimExibicao"],
    message: "Data de término da exibição não pode ser menor que a inicial",
  });

export const produtoRascunhoSchema = z.object({
  titulo: z.string().min(1, "Informe um título para salvar o rascunho").max(100),
});
