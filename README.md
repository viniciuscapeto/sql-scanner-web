# SQL Server Performance Scanner — Web

Versão Next.js do scanner (substitui o `.exe` Python original). Roda como
servidor self-hosted — um processo Node de longa duração, não serverless —
para suportar o driver nativo do SQL Server, histórico em SQLite e o
cache/lock de varredura.

## Pré-requisitos

- Node.js 20+
- Acesso de rede às instâncias SQL Server que serão varridas
- Permissão `VIEW SERVER STATE` no login usado para conectar

## Rodando em desenvolvimento

```bash
npm install
npm run dev
# http://localhost:3000
```

## Build / produção (VM ou Docker)

```bash
npm run build
npm run start
```

Ou via Docker:

```bash
docker build -t sql-scanner-web .
docker run -p 3000:3000 -v sql-scanner-data:/app/data sql-scanner-web
```

O volume `/app/data` guarda o `historico.db` (SQLite) entre reinicializações
do container.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `HISTORY_DB_PATH` | `./data/historico.db` | Caminho do arquivo SQLite do histórico de varreduras |

## Autenticação SQL Server

- **SQL Server** (usuário/senha), via driver `tedious`.
- **Windows** (autenticação integrada), via `msnodesqlv8` + ODBC Driver 17 for
  SQL Server. Usa a conta Windows do processo que roda o app, e só funciona
  com o app rodando no Windows (não no container Docker).

## Documentação

Funcionamento de cada tela, regras de negócio, fórmulas, FAQ e solução de
problemas: [docs/DOCUMENTACAO.md](docs/DOCUMENTACAO.md). Os limites das
regras ficam centralizados em `lib/rules.ts`.

## Sem tela de login

Por decisão de projeto, esta versão web não tem autenticação de acesso ao
app em si (mesma confiança de rede interna que o `.exe` tinha). Não exponha
este serviço à internet pública sem colocar algum controle de acesso na
frente (proxy reverso com auth, VPN, rede interna isolada etc.) — o app
aceita credenciais de SQL Server digitadas na tela e roda varreduras nas
DMVs de qualquer instância acessível.

## Estrutura

```
app/                 rotas (páginas + API route handlers)
components/          componentes React (sidebar, tabs, tabela, modal, etc.)
hooks/                polling do monitor ao vivo, watch de queries lentas, toasts
lib/db/               conexão SQL Server, queries DMV, orquestração do scan, histórico SQLite
lib/rules.ts          regras de negócio (limites, classificações, resumo)
lib/format.ts         helpers de formatação compartilhados
lib/types.ts          tipos compartilhados entre API e UI
```
