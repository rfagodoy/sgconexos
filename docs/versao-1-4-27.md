# Versão 1.4.27

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.27 |
| Data | 18 de novembro de 2026 |
| Substitui | 1.4.26 |
| Instalador | sgconexos-setup-1.4.27.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão resolve a limitação que a 1.4.26 deixou registrada: **a exportação da base inteira passa a funcionar**. A planilha grande é gerada no servidor, em segundo plano, enquanto a pessoa continua usando o sistema.

---

## O que muda

### Exportação grande: gerada no servidor, em segundo plano

**O problema.** Até a 1.4.26 a planilha de "Dados atuais" era sempre montada no navegador. Isso custa cerca de 39 MB de memória por mil linhas; para os 168 mil conexos com as 77 colunas da visão padrão seriam uns 6,5 GB, e a exportação não terminava.

**Como fica.**

- **Até 10 mil linhas** no filtro atual, nada muda: a planilha sai na hora, montada no navegador, como sempre.
- **Acima de 10 mil linhas**, o pedido vai para o servidor. Aparece um aviso no canto da tela, "Gerando a planilha: 45.000 de 167.912 linhas", e a pessoa **pode continuar usando o sistema**, inclusive trocar de tela. Quando o arquivo fica pronto, o aviso vira "Planilha pronta: 167.912 linhas (69 MB)", com o botão **Baixar**.
- O aviso de andamento tem o botão **Cancelar**, que interrompe a geração e cancela a consulta no banco.
- Se a pessoa recarregar a página ou fechar o navegador, a geração continua. Ao voltar ao sistema, o aviso reaparece.

**O que a planilha traz.** O mesmo arquivo de antes: as colunas visíveis, o filtro, a busca e a ordenação da grade, a linha oculta de identificação das colunas, as cores (editável, somente leitura, calculada), as notas do cabeçalho, o filtro do Excel, a proteção e a aba "Dicionário". Ela é reimportável como planilha de atualização, como a do navegador.

Duas diferenças, nenhuma com efeito na reimportação:

- a largura das colunas é ajustada pelas 200 primeiras linhas, e não por todas;
- célula sem valor sai realmente vazia (antes saía como texto vazio).

**Regras da geração no servidor.**

- Uma geração por vez no servidor. Se duas pessoas pedirem ao mesmo tempo, a segunda vê "Exportação na fila" e começa quando a primeira terminar.
- Uma exportação em andamento por pessoa. Pedir outra antes de a primeira terminar mostra "Você já tem uma exportação em andamento."
- O arquivo pronto fica disponível por **duas horas**; cada pessoa mantém no máximo os dois mais recentes. Depois disso, basta exportar de novo.
- Os arquivos ficam na pasta temporária do servidor e **não sobrevivem a um reinício do serviço**: se o serviço for reiniciado durante uma geração, ou antes do download, é preciso pedir de novo.
- O limite é o do Excel: 1.048.574 linhas. Acima disso o sistema avisa e pede um filtro.
- O download exige a permissão de exportar conexos e só entrega o arquivo a quem o pediu.

**Espaço em disco.** A planilha da base inteira ocupa cerca de 70 a 80 MB na pasta temporária do servidor enquanto estiver guardada.

---

## O que as medições mostraram

Feitas no ambiente de desenvolvimento, com a carga de 167.912 conexos.

| O que | Resultado |
|---|---|
| Gerar a planilha da base inteira, 99 colunas (todas) | 38 s, arquivo de 81 MB |
| Gerar a planilha da base inteira, 77 colunas (visão padrão), pela tela | cerca de 40 s, arquivo de 69 MB |
| Maior intervalo em que o servidor ficou sem atender outras requisições durante a geração | 0,2 s |
| Memória do processo durante a geração | pico de 627 MB (não cresce com o número de linhas) |
| Abrir o arquivo de 81 MB no Excel | 22 s, sem pedido de reparo |
| Cancelar no meio | a geração para em menos de 1 s e a consulta sai do banco |

Com ordenação por uma coluna calculada, a geração leva alguns segundos a mais no início: é o tempo de o banco ordenar a base (17 s na medição da 1.4.26).

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.27.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.27".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for de uma versão anterior à 1.4.26, valem também as orientações das notas das versões intermediárias, em especial a da 1.4.23 (guardar uma cópia do `.env`) e a da 1.4.22 (logs com mais de 90 dias são apagados). As migrações delas rodam nesta atualização. Não é preciso instalar a 1.4.26 antes: esta a contém.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.27".
- [ ] Na grade de Conexos, sem filtro, **Planilha › Dados atuais** mostra o aviso "Gerando a planilha" com o andamento.
- [ ] Com o aviso na tela, dá para abrir outra tela do sistema e o aviso continua.
- [ ] Quando aparecer "Planilha pronta", o botão **Baixar** entrega o arquivo, e ele abre no Excel com todas as linhas.
- [ ] Com um filtro que deixe menos de 10 mil linhas, a planilha continua saindo na hora.

Se o sistema estiver atrás de um proxy (nginx ou IIS), vale conferir no primeiro download grande que o proxy não corta arquivos desse tamanho. O download é um arquivo comum, enviado em fluxo, com o tamanho informado.

---

## Verificação feita antes da entrega

- **Igual à planilha do navegador.** Num recorte de 316 linhas e 99 colunas, o arquivo do servidor foi comparado, célula a célula, com o que a exportação do navegador monta: mesmos valores, mesmos estilos, mesmas notas, mesmo filtro, mesma proteção e mesma aba "Dicionário".
- **Reimportável.** Os dois arquivos passaram pelo leitor da importação, e o que ele leu é idêntico.
- **Base inteira.** 167.912 linhas gravadas e lidas de volta pelo leitor em fluxo; o arquivo abriu no Excel sem pedido de reparo, com o filtro até a última linha, a aba protegida e a linha 1 oculta.
- **Pela tela**, no servidor de produção montado no ambiente de desenvolvimento: exportação pequena pelo navegador; exportação grande com aviso de andamento; cancelar; segunda exportação recusada; troca de tela com o aviso mantido; recarga da página com o aviso de volta; download com todas as linhas; aviso removido depois do download.
- Os testes automatizados foram aprovados (229).
- As medições foram feitas numa máquina de desenvolvimento, com o banco na mesma máquina. Num servidor com o banco em outra máquina os tempos mudam.
- A atualização não foi exercitada num servidor real, e o download grande não foi testado atrás de um proxy.
