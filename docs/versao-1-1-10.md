# Versão 1.1.10

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.10 |
| Data | 9 de outubro de 2026 |
| Substitui | 1.1.9 |
| Instalador | sgconexos-setup-1.1.10.exe |
| Migração de banco | Sim: 024, leve (o número de capítulos da obra passa a aceitar casas decimais). O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Não. Os valores que já existem não mudam. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige duas causas de diferença entre os totais do sistema e os da base do SharePoint, encontradas na conferência dos 19.128 conexos de reexibição: o número de capítulos fracionado era arredondado, e alguns valores calculados ficavam de fora da soma na planilha exportada.

---

## O que mudou

### Número de capítulos aceita casas decimais

**O problema.** Na Reexibição Parcial – Obra, o valor a pagar divide o Total/Média pelo número de capítulos da obra. Na base do SharePoint, algumas obras usam capítulos fracionados (por exemplo, 2,2863 capítulos equivalentes em um filme). O sistema guardava o número de capítulos como número inteiro e arredondava 2,2863 para 2. Nas 39 linhas de "José do Egito – O Filme", isso gerou uma diferença de R$ 158,90 no Total a Pagar – Reexibição e no D.C. Original, e de R$ 220,60 no D.C. Pagos.

**O que mudou.**

- O número de capítulos aceita até 10 casas decimais, no cadastro da obra, na grade de Conexos e na importação.
- O cadastro da obra aceita fração no campo "Número de capítulos" (entre 0 e 999).
- A tela de detalhe e a lista de obras mostram o número com as casas que ele tiver (2,2863; 120).
- Na importação, duas linhas da mesma obra com números de capítulos diferentes continuam gerando duas obras, como já acontecia com números inteiros.

**Importante:** as obras que já foram importadas com o número arredondado **não se corrigem sozinhas**, porque a fração se perdeu na carga anterior. Depois de atualizar, reimporte essas linhas (pela planilha "Dados atuais", com o número de capítulos correto) ou corrija o número no cadastro da obra.

### Planilha exportada: colunas calculadas sempre como número

**O problema.** Para não perder casas numa reimportação, o sistema exporta como **texto** os valores com mais de 15 dígitos (por exemplo, 101.212,6892701891), porque o Excel só guarda 15 dígitos num número. O Excel não soma texto. Na base do cliente, 5 valores desses ficavam de fora da soma das colunas D.C. Pagos e Valor Atualizado – Reexibição, e o total da planilha exportada saía R$ 538.579,04 menor que o da tela.

**O que mudou.** As colunas calculadas (as 19 do cálculo, como D.C. Pagos, D.C. em Aberto e Valor Atualizado) passam a sair **sempre como número** e entram na soma do Excel. Elas são ignoradas na importação, então não há valor a preservar para a volta. A diferença fica abaixo de 0,000000001.

As colunas editáveis continuam como estavam: com mais de 15 dígitos, saem como texto exato, para voltarem inteiras numa reimportação.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.10.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.9 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica a migração 024 e sobe o serviço novamente. A migração leva segundos.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.10".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, por poucos minutos.

Quem ainda estiver na 1.1.8 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

---

## O que conferir depois de atualizar

- [ ] Abrir uma obra no cadastro de Produtos, editar e confirmar que o campo "Número de capítulos" aceita um valor como 2,2863.
- [ ] Reimportar as linhas de "José do Egito – O Filme" com os capítulos fracionados e conferir que o Total a Pagar – Reexibição dessas linhas passa a bater com o SharePoint.
- [ ] Exportar a grade de Conexos ("Dados atuais") e conferir, no Excel, que a soma da coluna D.C. Pagos é igual ao total exibido na tela.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Importação de obra com capítulos fracionados: grava as casas, separa obras com números diferentes e reencontra a mesma obra na reimportação | Aprovada |
| Atualização do número de capítulos pela planilha, e o Desfazer devolvendo o valor anterior | Aprovada |
| Planilha exportada: coluna calculada com mais de 15 dígitos sai como número; coluna editável continua como texto exato | Aprovada |
| Paridade do cálculo entre a tela e o banco (1.707 conexos × 19 colunas) | Zero diferenças |
| Testes de navegador das versões anteriores | Aprovados |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint e compilação de produção.
