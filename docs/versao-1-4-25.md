# Versão 1.4.25

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.25 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.24 |
| Instalador | sgconexos-setup-1.4.25.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão é de organização interna do código, os últimos itens da auditoria de 10 de novembro. **Nada muda nas telas, nos cálculos nem no banco.** O que muda é o que o navegador recebe do servidor e como o código está dividido em arquivos.

---

## O que muda

### O navegador deixa de receber código do servidor

**Como era.** Os arquivos que ligam a tela ao servidor são lidos pelos dois lados. O que estava escrito neles fora das operações em si ia junto para o navegador: na tela de Conexos, isso eram 82 KB de lógica de importação e, espalhados por três arquivos, os textos das consultas ao banco, incluindo a expressão SQL de cada coluna da grade. Não havia senha nem dado ali, mas o desenho interno do banco ficava à vista de qualquer usuário que abrisse as ferramentas do navegador.

**Como fica.** Esse código foi movido, sem alteração, para arquivos que só existem no servidor. O navegador não recebe mais nenhum texto de consulta.

- A tela continua igual. O pacote que ela baixa ficou um pouco menor.
- Uma checagem nova (`npm run check:pacote`) roda a cada alteração do código e reprova se algum código de servidor voltar a ir para o navegador.

### Os dois maiores arquivos do sistema foram divididos

| Arquivo | Antes | Agora | O que saiu |
|---|---|---|---|
| A grade (`data-table.tsx`) | 5.578 linhas | 3.311 linhas | Tipos, formatação, lógica dos filtros, o filtro de coluna e os editores de célula, cada um no seu arquivo |
| A tela de Conexos (`_app.conexos.tsx`) | 4.447 linhas | 4.153 linhas | Constantes e funções de apoio |
| As operações de Conexos (`actions.ts`) | 2.022 linhas | 1.016 linhas | Tudo o que só roda no servidor |
| As operações de importação (`import-actions.ts`) | 1.304 linhas | 611 linhas | Tudo o que só roda no servidor |

O código foi **movido**, não reescrito: cada função é a mesma de antes, em outro arquivo.

### O que não foi feito

**A tela de Conexos continua com mais de 4 mil linhas.** O que resta nela é um componente só, de 3.800 linhas, com dezenas de estados que dependem uns dos outros. Dividi-lo não é mover código: é reescrever a forma como a tela guarda o que está acontecendo, e um erro ali aparece como defeito de comportamento na tela mais usada do sistema. Isso pede um trabalho próprio, com testes do componente escritos antes. O mesmo vale para o componente principal da grade, que ficou com 3.200 linhas.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.25.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.25".
6. Peça aos usuários que recarreguem a página com Ctrl+F5: os arquivos da tela mudaram de nome.

Se a instalação atual for de uma versão anterior à 1.4.24, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

Como nada deveria mudar, a conferência é passar pelo uso normal:

- [ ] O rodapé mostra "Versão 1.4.25".
- [ ] A grade de Conexos abre, filtra por valor e por condição, ordena e pagina.
- [ ] Editar uma célula, colar um bloco de células e desfazer com Ctrl+Z.
- [ ] O gerenciador de colunas e as visões funcionam.
- [ ] Importar uma planilha pequena, aplicar e desfazer pela Auditoria.
- [ ] Exportar "Dados atuais".
- [ ] Os cadastros e a Administração abrem.

---

## Verificação feita antes da entrega

- **Compilação.** O verificador de tipos aprova o sistema inteiro depois de cada movimentação: uma função movida que ficasse sem alguma dependência, ou um arquivo que deixasse de enxergar outra, reprovaria ali.
- **Pacote da tela.** A checagem nova (`npm run check:pacote`) aprova o pacote desta versão e reprova o da 1.4.24, apontando os trechos de consulta que iam para o navegador.
- **Telas.** 29 roteiros de teste no navegador foram executados, cobrindo grade, filtros, edição, colar, desfazer, ordenação, colunas fixas, gerenciador de colunas, visões, abas de trabalho, cadastros, importação completa pela tela, troca de participante, rateio, numeração, presença, login, permissões, Administração e mensagens de erro. 25 foram aprovados.
- **Os 4 que reprovaram** (`verificar-participante-e2e`, `verificar-rateio-e2e`, `verificar-colunas-usuario-e2e` e `verificar-grade-planilha-e2e`) foram executados também contra o código da 1.4.24: reprovam do mesmo jeito, nos mesmos pontos. Não vêm desta versão e não foram tratados aqui; dependem de dados ou de comportamentos que mudaram em versões anteriores.
- **No pacote de produção.** Além do servidor de desenvolvimento, a importação completa pela tela, colar, desfazer de linhas, gerenciador de colunas, login, telas e cancelamento de consulta foram executados contra o servidor de produção montado com esta versão, e aprovados.
- **Abas de trabalho no pacote de produção.** O roteiro passa na primeira execução e, repetido no mesmo servidor, reprova num ponto (a contagem de conexões de eventos abertas). O comportamento é idêntico nos pacotes da 1.4.23 e da 1.4.24, em três execuções de cada: é uma característica do roteiro, anterior a esta versão. Não foi investigada a fundo.
- **Banco.** As verificações de importação, desfazer, trava, paginação, busca e exportação foram aprovadas.
- Os testes automatizados foram aprovados (216), entre eles o que confere se a lista de tipos das colunas usada pela tela está igual ao catálogo do servidor.
- A atualização não foi exercitada num servidor real.
