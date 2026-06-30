# Guia de Pré-Instalação e Requisitos — Sistema de Gestão de Conexos

Documento técnico para implantação no servidor do cliente. Reúne os **requisitos de hardware/software** e o **checklist** de informações a levantar antes de gerar e executar o instalador.

## 1. Visão geral da instalação

O sistema é uma **aplicação web** (servidor Node.js) acessada pelo navegador, com persistência em **Microsoft SQL Server**. Em produção roda como um **Serviço do Windows** (inicia automaticamente com o servidor). O instalador embute o runtime Node.js — o cliente **não** precisa instalá-lo separadamente.

## 2. Requisitos de Software

| Componente | Requisito |
|---|---|
| Sistema operacional | Windows Server 2016 / 2019 / 2022 (ou Windows 10/11 Pro em ambientes menores) |
| Banco de dados | Microsoft SQL Server **2016 ou superior** (Express, Standard ou Enterprise) |
| Runtime da aplicação | Node.js 20 LTS — **incluído no instalador** |
| Componentes (se instalar SQL Express) | .NET Framework 4.x e Visual C++ Redistributable |
| Navegador (estações cliente) | Google Chrome, Microsoft Edge ou Firefox (versões recentes) |

> O SQL Server **2016+** é obrigatório: o sistema usa recursos T-SQL (`JSON_VALUE`, `SEQUENCE`, `OFFSET/FETCH`, `FORMAT`, bulk copy) disponíveis a partir dessa versão.

## 3. Requisitos de Hardware (servidor)

| Recurso | Mínimo | Recomendado |
|---|---|---|
| Processador | 2 vCPU | 4 vCPU |
| Memória (RAM) | 8 GB | 16 GB |
| Disco | 20 GB livres | 50 GB+ em SSD |
| Banco de dados | — | Dimensionar conforme volume de dados e retenção |

> Importações em massa (200 mil+ registros) elevam o uso de memória da aplicação para até ~8 GB. Por isso **16 GB** é o recomendado quando há cargas grandes. App e banco no mesmo servidor exigem somar os recursos de ambos.

## 4. Requisitos de Rede

- Porta **HTTP da aplicação** (padrão **3000**) liberada no firewall do servidor.
- Porta do **SQL Server** (padrão **1433**) acessível pela aplicação.
- Porta **SMTP** (ex.: 587 ou 25) liberada para envio de e-mails/notificações.
- Estações cliente com acesso ao servidor pela rede interna (via navegador).

## 5. Checklist — verificar com o cliente

### A. Infraestrutura do servidor
- [ ] Versão do Windows Server (2016 / 2019 / 2022) ou Windows 10/11.
- [ ] Servidor físico ou máquina virtual? Recursos disponíveis (CPU / RAM / disco).
- [ ] Acesso administrativo ao servidor (para instalar serviço e abrir firewall).
- [ ] Aplicação e banco no **mesmo servidor** ou em **servidores separados**?
- [ ] Liberação no antivírus para a pasta da aplicação e o executável do Node.
- [ ] Fuso horário e idioma do servidor.

### B. Banco de dados (SQL Server)
- [ ] Já existe SQL Server instalado? Edição (Express / Standard / Enterprise) e versão (≥ 2016).
- [ ] Caso não exista: autorização para o instalador instalar o **SQL Server Express**.
- [ ] Endereço/instância, porta (padrão 1433) e nome do banco a ser usado.
- [ ] Credenciais com permissão para **criar banco e tabelas** (ou banco já criado vazio).
- [ ] Autenticação: **SQL Server** (usuário/senha) ou **Windows**?
- [ ] Política de **backup** do banco.
- [ ] Collation (recomendado com suporte a acentuação — Latin1_General).

### C. Rede e segurança
- [ ] Porta HTTP da aplicação (padrão 3000) pode ser liberada no firewall?
- [ ] Acesso **somente interno** ou também **externo**?
- [ ] Precisa de **HTTPS/TLS**? Há certificado digital? Usarão **proxy reverso** (IIS)?
- [ ] Faixa de IP / sub-rede das estações que vão acessar.
- [ ] **Login via Active Directory** é esperado? (Atualmente o login é local, com senha própria — integração AD seria desenvolvimento adicional.)

### D. E-mail (SMTP)
- [ ] Servidor SMTP (host e porta), usuário e senha, e-mail remetente.
- [ ] SMTP exige TLS/SSL?

### E. Configuração da aplicação
- [ ] Usuário e senha do **administrador inicial**.
- [ ] **Porta** da aplicação e **URL/host** pelo qual será acessada.
- [ ] Volume esperado de dados e número de **usuários simultâneos** (dimensionamento).

### F. Operação e manutenção
- [ ] Responsável de TI do cliente (contato).
- [ ] Janela de manutenção para instalação e futuras atualizações.
- [ ] O serviço deve **reiniciar automaticamente** em caso de falha?
- [ ] Estratégia de atualização de versões futuras.

## 6. Decisões que definem o instalador

| Decisão | Opções |
|---|---|
| SQL Server | (A) já existe no servidor · (B) instalador instala o SQL Server Express |
| HTTPS/TLS | Sim (certificado / proxy reverso) · Não (HTTP interno) |
| Execução | Serviço do Windows com auto-start (recomendado) · Manual |
| Topologia | App e banco no mesmo servidor · Servidores separados |

## 7. Informações coletadas no assistente de instalação

- **SQL Server:** host, porta, banco, usuário, senha.
- **Aplicação:** porta HTTP e URL/host de acesso.
- **SMTP:** host, porta, usuário, senha, e-mail remetente.
- **Administrador inicial:** usuário e senha.
