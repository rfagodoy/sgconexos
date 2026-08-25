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
  - no *SQL Server Configuration Manager*, habilite o protocolo **TCP/IP** e
    confirme a **porta** (1433 na instância padrão; instância nomeada usa porta
    dinâmica — fixe uma porta ou anote a instância);
  - reinicie o serviço do SQL.
- Tire um **snapshot** da VM aqui (facilita repetir o teste do zero).

## 2. Instalar

1. Copie `sgconexos-setup-<versão>.exe` para a VM.
2. Rode como **Administrador**. (Sem certificado, o SmartScreen avisa "editor
   desconhecido" → *Mais informações* → *Executar assim mesmo*. Isso some quando
   o instalador for assinado.)
3. No assistente, informe:
   - **SQL Server:** host (ex.: `localhost`), porta, nome do banco (ex.:
     `sgconexos` — será criado se não existir), usuário e senha.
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
- [ ] Entrar com **admin / admin123\*** → deve **exigir a troca de senha**.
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

- [ ] Rode um `setup.exe` de versão maior por cima → atualiza os arquivos, o
      `db-setup.mjs` aplica só as migrations que faltam, e o serviço reinicia.
      Os dados no banco continuam lá. (Faça backup do banco antes.)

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

| Sintoma | Causa provável |
|---|---|
| Assistente conclui mas serviço não sobe | conexão do SQL errada — veja `logs\servico-err.log` e o `.env` |
| "Falha ao conectar ao SQL Server" | TCP/IP desabilitado, porta errada, ou firewall do SQL; autenticação SQL não habilitada |
| Login não abre de outra máquina | porta 3000 bloqueada no firewall (ou antivírus) |
| SmartScreen bloqueia o setup | instalador não assinado — assine com certificado (ver LEIA-ME.md) |
