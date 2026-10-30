# Dicionário das Colunas Calculadas — Tela de Conexos (RF007)

Documento de referência das **19 colunas calculadas** exibidas na tela de Manutenção de Conexos. Cada coluna é **somente leitura** (identificada pelo ícone de calculadora no cabeçalho) e é derivada automaticamente pelo sistema a partir das demais colunas — não é digitada pelo usuário.

A ordem abaixo segue a dependência entre os cálculos (campos usados como insumo aparecem antes).

## Convenções aplicadas a todos os cálculos

- **Percentuais:** são digitados como número inteiro (ex.: `15` = 15%). Ao aplicar, o sistema divide por 100.
- **Valores ausentes:** qualquer operando vazio ou inválido é tratado como **0**.
- **Arredondamento:** nenhuma etapa é arredondada. Cada valor é guardado **cheio**, com todas as casas decimais, e a grade só **exibe** 2 casas. Os totais somam os valores cheios, como a planilha de conferência (a partir da versão 1.1.8).
- **Classificação da função:** usa o campo **"Considerar função"** (Elenco artístico / Direção/criação / Direção/criação – Base elenco), e não o nome da função.
- **Comparações de texto:** usam os nomes cadastrados nas tabelas (Origem da despesa: "Venda", "Reexibição", "Reexibição Parcial - Cláusula"; Situação: "Pago"), de forma insensível a maiúsculas/minúsculas.

---

## Colunas

### 1. Origem Unificada
Concatenação descritiva da origem do conexo.
- **Se Origem da Despesa = "Venda":** `<Origem da Despesa> de <Obra> para <Cliente>, Ctr. <Instrumento de licenciamento>` (Cliente e Instrumento vazios viram "—" e "s/n").
- **Caso contrário:** `<Origem da Despesa> de <Obra> em <Data da Reexibição em DD/MM/AAAA>`.
- *Exemplos:* `Venda de A História de Ester para Record Internacional, Ctr. s/n` · `Reexibição de A História de Ester em 14/11/2023`.

### 2. Tipo de Participação
- **Se "Considerar função" = Elenco artístico:** `"Elenco"`.
- **Caso contrário:** `"Direção"`.

### 3. Valor Bruto - R$
`Venda Bruta × Taxa de Conversão`

### 4. Valor Líquido - Repasse
`Valor Bruto - R$ − Deduções`

### 5. Perc. Calculado
`Total/Média – Aplicação/Período contratual ÷ Total Pago - Elenco`
(se o Total Pago - Elenco for 0, o resultado é 0).

### 6. Valor a Pagar - Venda (Elenco)
- **Se "Considerar função" = Elenco artístico:** `(% sobre Venda) × Perc. Calculado × Valor Líquido - Repasse`.
- **Caso contrário (qualquer função de direção):** `0`.

### 7. Valor a Pagar - Venda (Dir / Criação)
- **Se "Considerar função" = Direção/criação – Base elenco:** `(% sobre Venda) × Perc. Calculado × Valor Líquido - Repasse`.
- **Se a função é Diretor ou Diretora e a obra é "Os Dez Mandamentos - Filme":** a mesma conta do Base elenco, com o Perc. Calculado (regra da planilha do cliente, desde a 1.4.7).
- **Se "Considerar função" = Elenco artístico:** `0`.
- **Caso contrário (Direção/criação comum):** `(% sobre Venda) × Valor Líquido - Repasse`.

### 8. Valor a Pagar - Reexibição
- **Se Origem da Despesa = "Venda":** `0`.
- **Caso contrário:** `(% sobre Reexibição) × Total/Média – Aplicação/Período contratual`.

### 9. Valor a Pagar - Reexibição (Média)
- **Se Origem da Despesa = "Venda":** `0`.
- **Caso contrário:** `(% sobre Reexibição) × Média Últimas 12 Retribuições - Aplicação`.

### 10. Valor a Pagar - Reexibição (Parcial)
- **Se Origem da Despesa = "Reexibição Parcial - Cláusula":** `(% sobre Reexibição (Parcial)) × Valor Retribuição Mensal`.
- **Caso contrário:** `(Total/Média – Aplicação/Período contratual ÷ Número de Capítulos) × Capítulos Reexibidos × (% sobre Reexibição (Parcial))` (se Número de Capítulos for 0, o resultado é 0).

### 11. Total a Pagar - Reexibição
`Valor a Pagar - Reexibição (Média) + Valor a Pagar - Reexibição (Parcial) + Valor a Pagar - Reexibição`

### 12. Total a Pagar - Venda
`Valor a Pagar - Venda (Dir / Criação) + Valor a Pagar - Venda (Elenco)`

### 13. Valor da Variação - Reexibição
`Variação × Total a Pagar - Reexibição`

A Variação é digitada em percentual, como os outros percentuais (`20,71` = 20,71%); o sistema divide por 100 ao aplicar.

### 14. Valor da Variação - Venda
`Variação × Total a Pagar - Venda`

A Variação é digitada em percentual, como os outros percentuais (`20,71` = 20,71%); o sistema divide por 100 ao aplicar.

### 15. Valor Atualizado - Reexibição
`Total a Pagar - Reexibição + Valor da Variação - Reexibição`

### 16. Valor Atualizado - Venda
`Total a Pagar - Venda + Valor da Variação - Venda`

### 17. D.C. Original
`Total a Pagar - Reexibição + Total a Pagar - Venda`

### 18. D.C. em Aberto
- **Se Situação ≠ "Pago":** `Total a Pagar - Reexibição + Total a Pagar - Venda`.
- **Caso contrário:** `0`.

### 19. D.C. Pagos
- **Se Situação = "Pago":** `Valor Atualizado - Reexibição + Valor Atualizado - Venda`.
- **Caso contrário:** `0`.

---

## Origem dos insumos (colunas de entrada)

| Insumo | Origem |
|---|---|
| % sobre Venda | Contrato de **Venda** (via Licenciamento) |
| % sobre Reexibição, % sobre Reexibição (Parcial) | Contrato de **Serviços Artísticos** |
| Total/Média – Aplicação/Período contratual, Variação, Média Últimas 12, Valor Retribuição Mensal | Informados na **manutenção do conexo** |
| Venda Bruta, Taxa de Conversão, Deduções, Total Pago - Elenco, Capítulos Reexibidos | Informados na **manutenção do conexo** — cada conexo tem o seu (desde a 1.3.0; a Venda Bruta, desde a 1.4.6) |
| Número de Capítulos, Obra | Cadastro do **Produto** |
| Data da Reexibição | **Reexibição** do Produto |

> **1.3.0:** Taxa de Conversão e Deduções eram do contrato de venda, Total Pago - Elenco era do produto e Capítulos Reexibidos era da reexibição — um valor para todos os conexos daquele cadastro. Passaram a ser de cada conexo (migração 036), porque a planilha do cliente traz um valor por participante. Conexo sem esses valores preenchidos calcula com 0.

> **1.4.6:** a Venda Bruta também passou a ser de cada conexo (migração 040). Era do contrato de venda, e conexo sem contrato de venda (uma reexibição sem Instrumento de Licenciamento) não tinha onde guardá-la. Na atualização, cada conexo recebeu a Venda Bruta do contrato que ele usava, e nenhum cálculo mudou.
| Cliente | Parte CONTRATANTE do contrato (Venda tem precedência) |
| Origem da Despesa, Situação, Considerar função | Tabelas de cadastro |

> Implementação: motor único em `src/lib/conexos/calculados.ts` (JavaScript), espelhado em T-SQL em `src/lib/conexos/columns-sql.ts` (a grade é processada no banco). A paridade entre as duas implementações é verificada por teste.

> ⚠️ **Este documento não é mais a fonte do texto exibido ao usuário.** A descrição que aparece no ícone de calculadora da tela, no comentário do cabeçalho da planilha e na aba "Dicionário" do Excel vem de `src/lib/conexos/formulas-didaticas.ts`. Este `.md` (e o PDF gerado dele) seguem existindo como material de leitura e impressão — mas quem alterar uma fórmula precisa alterar **os dois**, porque nada os compara automaticamente.
