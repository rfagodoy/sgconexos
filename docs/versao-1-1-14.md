# Versão 1.1.14

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.14 |
| Data | 15 de outubro de 2026 |
| Substitui | 1.1.13 |
| Instalador | sgconexos-setup-1.1.14.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão confere a posição das colunas da planilha antes da importação e recusa uma planilha com um bloco de colunas deslocado. Também tira o aviso de importação de dentro da barra de ferramentas da tela de Conexos.

---

## O que mudou

### Assistente de layout: coluna fora do lugar é recusada antes da conferência

**O problema.** Na carga de venda de 14/10, cinco colunas (de Cliente até Deduções) vieram uma coluna à direita do lugar. A planilha passava pela conferência, e cada valor iria para a coluna errada. Por exemplo, o nome do cliente iria para o instrumento de licenciamento, e as deduções iriam para o valor líquido.

**O que mudou.**

- A importação ganhou uma etapa nova, **Layout da planilha**, antes da conferência.
- O sistema compara o conteúdo de cada coluna com o que ela deveria ter. Cada coluna é reconhecida pelo identificador técnico da linha 1 do modelo, e a comparação é feita numa amostra de até 2.000 linhas espalhadas pela planilha. Exemplos: datas onde se espera data, números onde se espera valor, CNPJ onde se espera CNPJ.
- **Bloco deslocado:** quando várias colunas vizinhas têm o conteúdo da coluna ao lado, a tela mostra o bloco, de onde até onde, e para que lado ele está deslocado. **A importação é recusada.** O servidor também recusa, mesmo que a tela seja contornada.
- **"Confira":** casos que podem ser intencionais aparecem como aviso e **não** bloqueiam. São eles:
  - uma coluna copiada de outra (por exemplo, o mesmo número em CNPJ e CPF);
  - textos como "N/A" numa coluna de número;
  - colunas com poucas linhas preenchidas.
- Uma planilha sem problemas passa direto para a conferência, como antes.

**Limite.** Coluna de texto livre (observações, nomes) aceita qualquer conteúdo. Por isso, um valor que caia numa coluna dessas não tem como ser detectado.

### Cartão de importação: a barra de ferramentas não muda mais de tamanho

**Antes.** Os avisos "Importação em andamento" e "Sua importação aguarda conferência" apareciam dentro da barra de ferramentas da tela de Conexos. A barra crescia e os botões mudavam de lugar enquanto a importação rodava.

**Agora.**

- O aviso é um **cartão no canto inferior direito**, acima da paginação. Ele mostra as etapas da importação (Pessoas, Contratos, Obras, Criando conexos…) e o andamento.
- O andamento aparece também para quem não está importando e só está com a tela aberta.
- O cartão pode ser minimizado.
- A barra de ferramentas tem sempre o mesmo tamanho.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.14.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.13 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos e sobe o serviço novamente. Esta versão não tem migração de banco.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.14".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.12 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

---

## O que conferir depois de atualizar

- [ ] Importar uma planilha correta: a tela passa direto para a conferência.
- [ ] Importar a carga de venda com as cinco colunas deslocadas: a etapa Layout da planilha mostra o bloco e não deixa seguir.
- [ ] Durante uma importação, abrir a tela de Conexos em outro computador e ver o cartão com o andamento.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Teste automático do assistente de layout: o bloco deslocado como na carga do cliente é recusado; coluna copiada, "N/A" e amostra pequena viram "Confira"; planilha correta passa sem aviso | Aprovado |
| Teste de navegador: a planilha com o bloco deslocado para na etapa Layout da planilha, e a planilha correta segue para a conferência | Aprovado |
| Teste de navegador do cartão de importação: etapas e andamento, minimizar, e a barra de ferramentas do mesmo tamanho durante toda a importação | Aprovado |
| Testes de navegador da conferência, da importação em segundo plano, da grade e do gerenciador de colunas | Aprovado |

Desde esta versão, cada alteração do sistema passa por checagens automáticas no GitHub: tipos, lint, testes, autorização de cada função do servidor, versão, variáveis de ambiente, cadastros básicos, superfícies fixas, assistente de layout e compilação de produção.
