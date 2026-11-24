# Roteiro de teste do instalador (ponta a ponta)

Como validar o `setup.exe` numa máquina limpa **antes** de instalar no cliente.
Não teste na sua máquina de desenvolvimento: o instalador registra um Serviço do
Windows, abre firewall e mexe no banco.

## 1. Ambiente de teste (VM)

Use uma **máquina virtual** (Hyper-V, VirtualBox ou VMware) — assim você testa
numa base limpa e pode descartar/restaurar depois.

- **SO:** Windows Server 2019/2022 ou Windows 10/11 Pro (64-bit).
- **SQL Server:** instale o **SQL Server Express** (grátis) na VM, ou aponte para
  um SQL de teste. Ao instalar o Express:
  - habilite a **Autenticação SQL Server** (modo misto) e defina a senha do `sa`;
  - no _SQL Server Configuration Manager_, habilite o protocolo **TCP/IP** e
    confirme a **porta** (1433 na instância padrão; instância nomeada usa porta
    dinâmica — fixe uma porta ou anote a instância);
  - reinicie o serviço do SQL.
- Tire um **snapshot** da VM aqui (facilita repetir o teste do zero).

## 2. Instalar

1. Copie `sgconexos-setup-<versão>.exe` para a VM.
2. Rode como **Administrador**. (Sem certificado, o SmartScreen avisa "editor
   desconhecido" → _Mais informações_ → _Executar assim mesmo_. Isso some quando
   o instalador for assinado.)
3. No assistente, informe:
   - **SQL Server:** host (ex.: `localhost`), porta, nome do banco (ex.:
     `sgconexos` — será criado se não existir) e o **login de instalação**
     (ex.: `sa` da VM de teste). Ele só instala: o `.env` deve sair com
     `SQLSERVER_USER=sgconexos_app` e uma senha aleatória, nunca com o `sa`.
   - **Porta HTTP** (padrão 3000).
   - **SMTP:** pode deixar em branco.
4. Conclua. Ao final o serviço já sobe e o navegador abre o sistema.

## 3. Conferir (automático)

Copie `verificar-instalacao.ps1` para a VM e rode:

```powershell
powershell -ExecutionPolicy Bypass -File verificar-instalacao.ps1 -Porta 3000
```

Deve dar **TUDO OK**: serviço rodando com auto-start, `/health` respondendo,
tela de login carregando, regra de firewall, `.env`, `node.exe`, logs e os
**cadastros básicos** no banco.

## 4. Conferir (manual)

- [ ] **Nenhuma janela de console** aberta (é serviço, roda invisível).
- [ ] Abrir `http://localhost:3000/` no navegador da VM → tela de login.
- [ ] Entrar com **admin** e a senha inicial (informada pelo fornecedor) → deve
      **exigir a troca de senha**.
- [ ] Depois de trocar, o sistema abre com as grades vazias.
- [ ] **Cadastros preenchidos** (é o que denuncia um `seed-config.sql` que não
      foi aplicado): Cadastros → **Funções** deve listar 8 itens, e cada um
      precisa ter a **classificação de cálculo** definida (Ator/Atriz/Narrador
      = elenco artístico; Roteirista/Autor = direção e criação). Função sem essa
      marca faz o RF007 calcular errado **sem exibir erro**.
- [ ] Conferir também que **Situações de pagamento** (8), **Índices de
      reajuste** (IPCA, IGP-M), **Moedas** (4) e **Países** (10) vieram
      preenchidos. **Orçamento** fica vazio de propósito.
- [ ] `services.msc` → "Sistema de Gestao de Conexos" = **Em execução / Automático**.

## 5. Resiliência

- [ ] **Reinício em falha:** no Gerenciador de Tarefas, finalize o processo
      `node.exe` do serviço → em ~5s o NSSM sobe de novo (confira no `/health`).
- [ ] **Boot:** reinicie a VM → o serviço sobe sozinho, sem ninguém logar.
- [ ] **Acesso de outra máquina:** de outro PC na mesma rede, abra
      `http://<ip-do-servidor>:3000/` → deve carregar (valida o firewall).

## 6. Atualização de versão

O caminho mais arriscado do instalador, e o que já quebrou em campo: a 1.0.3 saiu
com uma aspa a mais no `cmd /c` que impedia o `db-setup` de rodar na atualização
— e o instalador ainda dizia "concluído".

### ⚠️ Escolha o par de versões com intenção

**Um par sem migration pendente NÃO exercita o banco.** O `db-setup` dispensa o
backup quando não há migration a aplicar ("· nenhuma migration pendente — backup
dispensado"), então metade do que importa passa batido. Antes de testar, confira
o que separa as duas versões:

```bash
git log --oneline <ref-antiga>..<ref-nova> -- src/db/migrations/
```

Saída vazia = nenhuma migration pendente = o teste **não** cobrirá backup,
aplicação de migration nem o galho de "backup falhou, continuar assim mesmo?".

| Par           | Migrations pendentes | Para que serve                                                                                          |
| ------------- | -------------------- | ------------------------------------------------------------------------------------------------------- |
| 1.0.4 → 1.0.5 | **nenhuma**          | O cenário real do cliente hoje. Cobre detecção, troca de arquivos, serviço, `.env` e a guarda de versão |
| 1.0.1 → 1.0.5 | **2** (012, 013)     | Cobre o banco: backup, migrations e rollback. É o teste que vale                                        |

Faça **os dois**. O primeiro é o que o cliente vai viver; o segundo é o que pode
estragar o dia dele.

### 6.1 Preparar o estado "instalação anterior"

1. [ ] Restaure o snapshot limpo da VM (seção 1).
2. [ ] Instale a versão ANTIGA (`sgconexos-setup-1.0.4.exe` ou
       `sgconexos-setup-1.0.1.exe`, ambos na pasta `installer\Output\`) e
       conclua normalmente.
3. [ ] Entre no sistema e **crie dado reconhecível**: uma pessoa chamada
       `ANTES DA ATUALIZACAO`, e anote o total de registros de algum cadastro.
       Sem isso, "os dados continuam lá" é impressão, não verificação.
4. [ ] Anote a pasta de instalação e o conteúdo do `.env` (menos a senha).
5. [ ] **Tire um snapshot da VM aqui.** É o que permite repetir a atualização sem
       reinstalar tudo de novo.

### 6.2 Atualizar

- [ ] Rode o `sgconexos-setup-1.0.5.exe` como Administrador.
- [ ] Na primeira tela ele deve **detectar a instalação anterior** e mostrar a
      versão encontrada, oferecendo _atualizar_. Escolha atualizar.
- [ ] Ele **não** deve pedir a pasta de instalação — a atualização acontece na
      pasta encontrada. Instalar em outra criaria uma segunda cópia com o serviço
      apontando para a antiga.
- [ ] Nada de banco é perguntado de novo (o `.env` encontrado é a fonte).
- [ ] Se o `.env` antigo usa o `sa`, aparece a tela "Login do banco de dados"
      com a caixa **marcada**. Depois da atualização o `.env` tem
      `SQLSERVER_USER=sgconexos_app`, o sistema entra, e o serviço roda como
      **Serviço Local** (`sc qc SGConexos` → `NT AUTHORITY\LocalService`).

### 6.3 Conferir depois

- [ ] `verificar-instalacao.ps1` dá **TUDO OK** (seção 3).
- [ ] O rodapé do sistema mostra **1.0.5**, e "Adicionar ou remover programas"
      também.
- [ ] **A pessoa `ANTES DA ATUALIZACAO` continua lá**, e os totais batem com o
      que você anotou.
- [ ] O `.env` sobreviveu com os mesmos valores. O instalador **não** o
      reescreve na atualização: ele só acrescenta, no fim do arquivo, um bloco
      `# --- acrescentado pela atualização ... ---` com as variáveis que nasceram
      depois. Com o par 1.0.1 → 1.0.5 esse bloco **tem de aparecer** (a lista sai
      gerada de `src/config/variaveis-ambiente.ts`); com 1.0.4 → 1.0.5 ele pode
      não aparecer, e tudo bem — não nasceu variável entre as duas.
- [ ] Leia o `instalacao-banco.log` inteiro, na pasta `logs` da instalação. **É
      aqui que a falha da 1.0.3 teria aparecido.** Com o par 1.0.1 → 1.0.5 tem de
      aparecer o backup e as duas migrations; com 1.0.4 → 1.0.5, a linha "nenhuma
      migration pendente".
- [ ] Com o par que tem migration: o **arquivo de backup do banco** existe onde o
      log diz que ele foi gravado.
- [ ] O serviço reiniciou e está com **auto-start** (`Get-Service SGConexos`).

### 6.4 Específico da 1.0.5 — o canal de eventos

A 1.0.5 corrigiu um defeito que **só aparece em produção**: o `start-server.mjs`
acumulava a resposta inteira antes de escrever o primeiro byte, o que mataria
qualquer resposta contínua. Vale conferir na VM justamente porque em
desenvolvimento isso funciona mesmo estando quebrado.

- [ ] Entre no sistema, abra as ferramentas do desenvolvedor (F12) → aba **Rede**
      e confirme uma requisição a **`/api/eventos`** que fica **pendente**
      (aberta), sem completar. É o canal vivo. Se ela completar na hora, ou nem
      aparecer, o canal está morto.
- [ ] Teste de verdade: em **Administração → Perfis**, altere o perfil de um
      usuário que esteja logado em OUTRO navegador da VM. A tela dele tem de se
      ajustar sozinha em segundos, sem F5.

### 6.5 A guarda de downgrade

- [ ] Com a 1.0.5 instalada, rode o `sgconexos-setup-1.0.4.exe`. Ele tem de
      **recusar**, dizendo que a versão instalada é mais nova. Se deixar passar,
      a comparação de versão do `.iss` está olhando o número errado.

## 7. Desinstalar

- [ ] Painel de Controle → Programas → desinstalar "Sistema de Gestao de Conexos".
- [ ] Conferir: serviço removido (`Get-Service SGConexos` não acha), regra de
      firewall removida, pasta `C:\Program Files\SGConexos` apagada.
- [ ] **O banco de dados NÃO é apagado** — é de propósito (dados do cliente).

## 8. Kit de instalação manual (nginx)

O kit de `installer/manual/` tem procedimento e verificador próprios — teste-o
numa VM separada, não por cima desta:

- [ ] Seguir o `PROCEDIMENTO-INSTALACAO.pdf` do ZIP (seções 3 a 5).
- [ ] Ao final, rodar o verificador do kit, que confere o que o
      `verificar-instalacao.ps1` não cobre — porta da aplicação **fechada** na
      rede, `X-Forwarded-Proto` no proxy, tempo limite e tamanho de envio:

```powershell
powershell -ExecutionPolicy Bypass -File scripts-verificar.ps1 -Url https://<endereco>
```

- [ ] **Importar uma planilha grande** (dezenas de MB) pela tela: é o teste que
      pega um `client_max_body_size` esquecido (413) e um `proxy_read_timeout`
      curto (504). Nenhum dos dois aparece em teste de tela pequena.

## Problemas comuns

| Sintoma                                 | Causa provável                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| Assistente conclui mas serviço não sobe | conexão do SQL errada — veja `logs\servico-err.log` e o `.env`                         |
| "Falha ao conectar ao SQL Server"       | TCP/IP desabilitado, porta errada, ou firewall do SQL; autenticação SQL não habilitada |
| Login não abre de outra máquina         | porta 3000 bloqueada no firewall (ou antivírus)                                        |
| SmartScreen bloqueia o setup            | instalador não assinado — assine com certificado (ver LEIA-ME.md)                      |
