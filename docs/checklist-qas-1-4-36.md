# Checklist de homologação — Versão 1.4.36 (dois servidores)

> Ambiente: **QAS**. Equipe: uma pessoa de TI e um usuário de negócio. Duração: cerca de 2 horas, mais a conferência do backup na manhã seguinte.
>
> O ideal é ter **duas máquinas** no QAS, como no PRD. Se só houver uma, rode dois serviços nela, cada um com `SG_NOME_INSTANCIA` diferente e numa porta diferente, os dois atrás do mesmo nginx.
>
> **Critério para ir ao PRD:** os itens **5**, **8** e **12** precisam passar.

Data: ____/____/______    Responsável TI: ______________________    Usuário de negócio: ______________________

---

## 1. Instalação e atualização (TI)

| # | O que fazer | O que deve acontecer | OK |
|---|---|---|---|
| 1 | Fazer um backup do banco do QAS antes de começar. | O arquivo `.bak` existe e tem tamanho compatível com o banco. | ☐ |
| 2 | Copiar a mesma linha `SG_CHAVE_SEGREDOS` para o `.env` das duas máquinas. | As duas linhas são idênticas. | ☐ |
| 3 | Parar os dois serviços, atualizar a máquina 1, depois a máquina 2, e só então subir os dois. | O rodapé da tela de login mostra **1.4.36** nas duas. As migrações 055 a 059 rodaram **uma vez só**: na segunda máquina, o log diz que não havia migração pendente. | ☐ |
| 4 | Pôr no `SG_PROXIES_CONFIAVEIS` (nas duas máquinas) o IP do proxy que fica na frente do sistema: no QAS, o nginx; no PRD, o NetScaler. Reiniciar os serviços. | Depois que algumas pessoas entrarem, **não** aparece o aviso `login.ip_parece_proxy` em Administração › Erros. | ☐ |

## 2. Login e sessão

| # | O que fazer | O que deve acontecer | OK |
|---|---|---|---|
| 5 | Clicar em **Entrar com a conta da empresa** várias vezes, em navegadores diferentes. Depois, recarregar Administração › Configurações algumas vezes. | O login funciona sempre e a tela não pisca. O Client Secret aparece **sempre** como já gravado. | ☐ |
| 6 | Entrar e navegar uns 10 minutos, por várias telas. | O sistema não pede login de novo, mesmo com o balanceador alternando entre as máquinas. | ☐ |
| 7 | Errar a senha de um **usuário de teste** até ele ser bloqueado. | Os outros usuários continuam entrando normalmente. | ☐ |

## 3. Um servidor cai no meio do trabalho (o teste principal)

| # | O que fazer | O que deve acontecer | OK |
|---|---|---|---|
| 8a | Começar a importar uma planilha **grande**. Ver em qual máquina ela está rodando (pelo log do serviço). Durante a importação, **parar o serviço dessa máquina**. | A outra máquina **não** desfaz a importação logo em seguida. | ☐ |
| 8b | Aguardar até 35 minutos, com o serviço ainda parado. | A importação aparece como interrompida e é desfeita automaticamente, sem deixar dados pela metade. | ☐ |
| 8c | Religar o serviço. Fazer a mesma importação de novo, desta vez sem derrubar nada. Depois clicar em **Desfazer**. | A importação termina normalmente, e o Desfazer funciona, não importa qual máquina responda. | ☐ |
| 9 | Pedir uma exportação com **mais de 10 mil linhas** e baixar o arquivo várias vezes. | O arquivo baixa sempre, completo. | ☐ |
| 10 | Rodar uma conferência completa do SharePoint, até baixar a planilha de correção. | O resultado, os cartões e as planilhas aparecem e baixam normalmente. | ☐ |
| 11 | Duas pessoas tentam importar ao mesmo tempo. | Só uma importação roda. A outra pessoa recebe o aviso de que já há uma em andamento. | ☐ |

## 4. Rotinas do dia seguinte

| # | O que fazer | O que deve acontecer | OK |
|---|---|---|---|
| 12 | Na manhã seguinte, abrir a pasta de backup. | Existe **um** backup das 02:00, não dois, e não há alerta de backup em Erros. | ☐ |
| 13 | Abrir Administração › Erros. | Nada novo de estranho. A coluna **Servidor** mostra as duas máquinas. | ☐ |

---

## Antes de instalar no PRD

- ☐ A rede confirmou que o **NetScaler acrescenta** o IP do cliente no `X-Forwarded-For`, em vez de usar um cabeçalho próprio.
- ☐ O IP (ou os IPs) do NetScaler foi anotado para o `SG_PROXIES_CONFIAVEIS`: ______________________
- ☐ A linha `SG_CHAVE_SEGREDOS` do Servidor 1 foi copiada para o Servidor 2.
- ☐ Ordem combinada: parar os dois servidores, atualizar o 1, atualizar o 2, subir os dois. Depois, salvar o Client Secret do SSO de novo.
- ☐ Ninguém importando planilha durante a janela de atualização.

Observações:

______________________________________________________________________________

______________________________________________________________________________

______________________________________________________________________________
