# Versão 1.3.0

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.3.0 |
| Data | 25 de outubro de 2026 |
| Substitui | 1.2.4 |
| Instalador | sgconexos-setup-1.3.0.exe |
| Migração de banco | Sim: 036, 037 e 038. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Sim, automático. O sistema recalcula todos os conexos em segundo plano no primeiro acesso. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz cinco mudanças:

- quatro campos que eram do contrato, do produto ou da reexibição passam a ser de **cada conexo**;
- a **troca do participante** de um conexo, com motivo e histórico;
- a Conferência com o SharePoint deixa de apontar **diferenças de arredondamento**;
- as **colunas criadas pelo usuário** passam a ser achadas pela busca global;
- o **número de ordem** do Gerenciar colunas fica editável.

---

## O que muda

### Quatro campos passam a ser de cada conexo

| Campo | Onde ficava | Onde fica agora |
|---|---|---|
| Taxa de conversão | Contrato de venda | Cada conexo |
| Deduções | Contrato de venda | Cada conexo |
| Total pago ao elenco | Produto | Cada conexo |
| Capítulos reexibidos | Reexibição | Cada conexo |

**Antes.** O valor era um só para todos os conexos do contrato, do produto ou da reexibição. Corrigir um conexo mudava os outros.

**Agora.** Cada conexo tem o seu valor, editável na grade de Conexos, na importação de planilha e na planilha de correção da Conferência. As colunas continuam com o mesmo nome e o mesmo id técnico, então as planilhas exportadas antes continuam sendo aceitas.

- **Os campos começam vazios.** Os valores antigos do contrato, do produto e da reexibição **não são copiados** para os conexos. Até serem preenchidos, as colunas calculadas que dependem deles (valor bruto e líquido da venda, valor da reexibição parcial) ficam zeradas ou vazias. Preencha pela grade ou importe uma planilha com as quatro colunas.
- **No contrato de venda** saem os campos Taxa de conversão, Deduções e Valor líquido (Repasse). O **Valor bruto do contrato** fica, preenchido com a venda bruta quando o contrato é em reais (BRL).
- **No produto** sai o Total pago ao elenco. **Na reexibição** saem os Capítulos reexibidos.
- **A Variação** já era de cada conexo e não muda.

### Troca do participante de um conexo

Para cessão de direitos, herança ou correção de cadastro, o participante de um conexo pode ser trocado por outra pessoa **só naquele conexo**. O cadastro das pessoas e os valores calculados não mudam.

**Como trocar.**

- **Pela célula:** na coluna Participante, escolha outra pessoa. Abre a janela da troca.
- **Em lote:** selecione os conexos e use **Trocar participante…**, na barra da grade.

A janela mostra os conexos que vão mudar e pede o **motivo**:

- Cessão de direitos;
- Herança / espólio;
- Correção (pessoa errada);
- Outro, com uma descrição obrigatória.

**Conexos pagos.** Os conexos com situação "Pago" ficam de fora da troca. Para incluí-los, marque a opção na janela.

**Conexos futuros.** Com a opção marcada, os conexos novos da mesma obra que nascerem com a pessoa anterior já nascem com a nova.

**Na grade.**

- O conexo trocado mostra a marca **"trocado"** ao lado do nome.
- A coluna **Participante original** mostra a pessoa do elenco.
- O botão **Histórico do participante** lista as trocas do conexo: de quem, para quem, o motivo, quem fez e quando. Ali também se encerram as regras de conexos futuros.

**Na regeração dos conexos** de uma obra, as trocas voltam para os conexos equivalentes.

**Na importação de atualização:**

- se o conexo **já foi trocado** no sistema, a planilha não desfaz a troca, e a linha vira um aviso;
- se o conexo **nunca foi trocado** e a planilha traz outra pessoa, o sistema troca e registra no histórico, com o nome do arquivo como motivo.

**Permissão.** Quem pode editar conexos pode trocar o participante.

**Para desfazer uma troca,** faça uma troca nova para a pessoa anterior. O Desfazer da grade (Ctrl+Z) não desfaz trocas, porque a troca exige um motivo.

### Conferência: diferenças de arredondamento

**Antes.** O SharePoint e o sistema guardam os valores com quantidades diferentes de casas decimais. A Conferência apontava como divergência valores que só diferiam na última casa.

**Agora.**

- Nas colunas em reais, diferenças **menores que meio centavo** não contam e não aparecem.
- O **Perc. Calculado** continua comparado com 10 casas decimais.

### Colunas criadas pelo usuário: busca global

As colunas criadas no Gerenciar colunas já tinham os mesmos filtros, ordenação e totais das colunas do sistema. Faltava a **busca global**, que agora acha também os valores das colunas de usuário de **texto** e de **lista**.

- Como nas colunas do sistema, datas, números e valores não entram na busca global. Para eles, use o filtro da coluna.
- O valor de uma coluna removida não é achado. Se a coluna for recriada com o mesmo nome técnico, ele volta a ser.

### Gerenciar colunas: número de ordem editável

No painel **Na grade**, o número ao lado de cada coluna pode ser digitado. A tela continua igual.

- **Enter**, ou clicar fora, leva a coluna para aquela posição na grade de Conexos.
- **Esc** desiste da edição.
- O **ID** é sempre a coluna 1. Um número maior que o total leva a coluna para o fim.

### Presença na tela de Conexos

Quem está na tela sem editar aparece como **"consultando"**, no lugar de "só olhando".

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.3.0.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, aplica as migrações 036, 037 e 038, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.3.0".
7. Abra o sistema uma vez. O recálculo de todos os conexos começa em segundo plano e leva alguns minutos numa base grande. Durante esse tempo, as colunas calculadas e a busca podem mostrar o valor anterior.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

**Atenção:** a migração 036 apaga do contrato de venda os campos Taxa de conversão, Deduções e Valor líquido (Repasse), do produto o Total pago ao elenco e da reexibição os Capítulos reexibidos. Se precisar desses valores para preencher os conexos, anote-os **antes** de atualizar. O backup que o instalador faz também os guarda.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.3.0".
- [ ] Na grade de Conexos, as colunas Taxa de conversão, Deduções, Total pago ao elenco e Capítulos reexibidos aparecem vazias e aceitam edição. Editar um conexo não muda os outros.
- [ ] No cadastro de um contrato de venda não há mais Taxa de conversão nem Deduções. No produto não há mais Total pago ao elenco.
- [ ] Trocar o participante de um conexo pela célula, com um motivo. A linha mostra "trocado" e o Participante original. O Histórico do participante mostra a troca.
- [ ] Fazer uma conferência com o SharePoint: as diferenças de arredondamento sumiram.
- [ ] Digitar na busca global um texto de uma coluna de usuário: a grade acha o conexo.
- [ ] No Gerenciar colunas, digitar outro número de ordem numa coluna: ela muda de lugar na grade.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos (97), checagem de tipos, lint, versão, permissões das 144 funções do servidor e compilação de produção | Aprovado |
| Colunas calculadas: o cálculo do servidor e o da tela batem exatamente em todos os conexos da base de teste, com valores de teste nos quatro campos novos | Aprovado |
| Migrações 036, 037 e 038 aplicadas sobre a base de teste. A instalação nova, que roda todas as migrações em sequência, também foi ajustada | Aprovado |
| Importação, regeração e recálculo depois de editar contrato: as verificações no banco e pelo navegador foram refeitas com os campos por conexo | Aprovado |
| Troca de participante, no banco: só os conexos pedidos mudam, o pago fica de fora, nenhum valor calculado e nenhum cadastro mudam, o histórico e a regra são gravados, a importação respeita a troca, e a regeração devolve a troca e aplica a regra | Aprovado |
| Troca de participante, pelo navegador: pela célula, em lote e no histórico | Aprovado |
| Conferência: testes da comparação com tolerância de meio centavo, incluindo o limite exato | Aprovado |
| Colunas de usuário, pelo navegador: texto, valor, data e lista com formatação, ordenação, lista de valores do filtro, filtro por expressão, totalizador e busca global; e a busca deixa de achar o valor quando a coluna é removida | Aprovado |
| Gerenciar colunas, pelo navegador: digitar a posição move a coluna na grade, Esc desiste sem fechar a janela, e um número acima do total leva a coluna para o fim | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
