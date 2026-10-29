# Versão 1.4.4

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.4 |
| Data | 29 de outubro de 2026 |
| Substitui | 1.4.3 |
| Instalador | sgconexos-setup-1.4.4.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige um defeito da 1.4.3. Na manhã de 29/10/2026, depois de instalar a 1.4.3, a planilha "Carga 167912 - 21.10.2026 - corrigida.xlsx" foi importada de novo. Logo depois do clique em Importar, a tela mostrou:

> A importação foi interrompida: O processo que aplicava esta carga parou antes de terminar (servidor reiniciado ou falha ao registrar o erro).

Não entrou nenhum conexo, a Auditoria não ganhou linha nova e a importação ficou livre. **Nada foi gravado pela metade**: não há o que desfazer.

---

## O que muda

### Carga recém-iniciada não é mais confundida com carga presa

**Antes (1.4.3).** A 1.4.3 trouxe uma verificação automática que procura carga presa e a desfaz. Ela roda no máximo uma vez por minuto, quando alguém usa o sistema. Uma carga é dada como presa quando está "aplicando" e o servidor não a está processando.

O servidor só registrava a carga como "em processamento" alguns segundos depois de ela entrar em "aplicando". Nesses segundos ele grava a linha da Auditoria e anexa a ela a planilha (38,8 MB, no caso de 29/10). Se a verificação rodasse bem nessa hora, ela encontrava a carga recém-iniciada, a tomava por presa e a desfazia antes de ela começar. A aplicação então não encontrava mais nada para gravar e apagava a própria linha da Auditoria, como faz com toda carga que não aplica nada.

**Agora.** O servidor registra a carga como "em processamento" **antes** de ela entrar em "aplicando". Não existe mais o intervalo em que a verificação a vê sem dono.

Se algo falhar antes de a aplicação começar (por exemplo, a linha da Auditoria não grava), a carga deixa de ser do servidor. A verificação automática a encontra e a desfaz, como na 1.4.3, e a importação volta a ficar livre.

O desfazer automático de carga realmente interrompida continua igual ao da 1.4.3.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.4.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.4".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Importar de novo** a planilha corrigida, de preferência fora do horário de uso. Na 1.4.3 não vale a pena tentar: o defeito pode se repetir.
2. Continua pendente pedir à TI do cliente que verifique **por que o SQL Server ficou fora do ar** entre cerca de 00:05 e 00:30 de 29/10 (log do SQL Server e Visualizador de Eventos do Windows no RRDVHOA0301).

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.4".
- [ ] Administração › Importação mostra "Nenhuma importação em andamento".
- [ ] A planilha corrigida importa até o fim, e a Auditoria mostra "Importação em massa: … conexo(s) criado(s)".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Carga tomada para aplicação e, logo em seguida, a mesma conferência que a verificação automática faz: a carga continua "aplicando" (script novo, contra o banco; falhava antes da correção) | Aprovado |
| A mesma carga não pode ser tomada duas vezes, e a segunda tentativa recusada não solta a primeira (mesmo script) | Aprovado |
| Carga solta pelo servidor volta a ser reconhecida como presa (mesmo script) | Aprovado |
| Desfazer automático e reconhecimento de carga presa da 1.4.3 (scripts existentes, contra o banco) | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |

Uma importação completa de ponta a ponta não foi refeita para esta versão. O trecho alterado é o início da aplicação, coberto pelos scripts acima.
