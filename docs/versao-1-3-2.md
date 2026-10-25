# Versão 1.3.2

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.3.2 |
| Data | 25 de outubro de 2026 |
| Substitui | 1.3.1 |
| Instalador | sgconexos-setup-1.3.2.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a importação. Na 1.3.1, a carga completa do SharePoint (167.912 linhas) deixou de terminar no servidor do cliente. Ela parava ao aplicar, com o erro **"Importação › aplicar — Timeout: Request failed to complete in 300000ms"**, e a tela de Conexos passava a mostrar o aviso **"Importação interrompida"**.

---

## O que muda

### Importação: o casamento dos nomes volta a ser rápido

**Antes.** A 1.3.1 passou a casar os nomes dos cadastros com hífen e travessão trocados ("Direção - Base Elenco" × "Direção – Base elenco"). A consulta, porém, refazia essa troca no cadastro inteiro para cada nome da planilha. Nas partes dos contratos, que são casadas com o cadastro de Pessoas, isso significa milhares de nomes da planilha contra milhares de pessoas. Com o cadastro de Pessoas do cliente, a consulta passou dos 5 minutos que o banco permite a um único comando, e a importação foi interrompida.

**Agora.** O nome sem traço é calculado uma vez de cada lado e os dois lados são cruzados de uma só vez. O resultado é o mesmo da 1.3.1: o nome exato continua tendo prioridade, e o hífen e o travessão continuam sendo tratados como iguais. Só o tempo muda. No banco de testes, com 1.722 pessoas, essa etapa caiu de 24,6 para 5,3 segundos, e a diferença cresce com o tamanho do cadastro.

### Correção às notas da 1.3.1

As notas da 1.3.1 diziam que uma importação de 28/09/2026 tinha criado uma segunda função, "Direção - Base Elenco", classificada como "Direção/criação". Isso aconteceu no banco de testes, **não no do cliente**: lá existe uma só, "05 Direção - Base elenco", já classificada como "Direção/criação – Base elenco". Por isso, o passo 1 de "O que fazer depois de atualizar" da 1.3.1 não era necessário. A causa da diferença nos 36 conexos de Jesus e Bela Ventura será revista com a conferência da próxima carga.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.3.2.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos e sobe o serviço novamente. Não há migração nesta versão.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.3.2".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

A importação interrompida na 1.3.1 deixou dados parciais e bloqueia novas importações. Antes de carregar de novo:

1. **Desfazer a importação interrompida.** Em **Auditoria**, localize a importação que falhou (a de 25/10/2026, iniciada às 19:43) e use **Desfazer**.
2. **Liberar as importações.** Um administrador libera a trava em **Administração › Importação**, botão **"Liberar importação"**. Liberar não desfaz nada, por isso o passo 1 vem antes.
3. **Importar de novo** a planilha.
4. **Conferir.** Faça uma conferência nova com o SharePoint.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.3.2".
- [ ] O aviso "Importação interrompida" sumiu depois dos passos 1 e 2.
- [ ] A carga completa termina, e a tela de erros não registra novo "Timeout" em "Importação › aplicar".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Consulta da 1.3.1 × consulta nova, com a planilha real de 167.912 linhas: mesmos 10 valores de Função e mesmas 4.997 partes de contrato, cada uma ligada ao mesmo cadastro (0 diferenças) | Aprovado |
| Tempo das partes de contrato contra 1.722 pessoas: 24,6 s na 1.3.1, 5,3 s na 1.3.2 | Aprovado |
| Carga completa da planilha de 21/10/2026 no banco de testes (167.912 linhas, 166.229 conexos), depois desfeita | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
