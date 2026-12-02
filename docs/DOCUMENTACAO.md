# SQL Server Performance Scanner (Web): documentação completa

> Versão do documento: 16/09/2026. Valores e regras refletem `lib/rules.ts`, `lib/db/queries.ts` e `lib/db/scan.ts`.
> **Se mudar um limite no código, atualize este documento junto.**

## Sumário

1. [O que é o sistema](#1-o-que-é-o-sistema)
2. [Arquitetura](#2-arquitetura)
3. [Instalação, execução e configuração](#3-instalação-execução-e-configuração)
4. [Conexão e autenticação](#4-conexão-e-autenticação)
5. [Como funciona uma varredura](#5-como-funciona-uma-varredura)
6. [Telas: o que cada uma mostra e como interpretar](#6-telas-o-que-cada-uma-mostra-e-como-interpretar)
7. [Regras de negócio: tabela de referência](#7-regras-de-negócio-tabela-de-referência)
8. [Fórmulas](#8-fórmulas)
9. [Histórico de varreduras](#9-histórico-de-varreduras)
10. [API HTTP](#10-api-http)
11. [Segurança](#11-segurança)
12. [Limitações conhecidas](#12-limitações-conhecidas)
13. [Perguntas frequentes (FAQ)](#13-perguntas-frequentes-faq)
14. [Solução de problemas](#14-solução-de-problemas)
15. [Glossário](#15-glossário)
16. [Registro de revisão das regras (16/09/2026)](#16-registro-de-revisão-das-regras-16092026)

---

## 1. O que é o sistema

É uma aplicação web que se conecta a uma instância de **SQL Server** e lê as **DMVs** (Dynamic Management Views, as visões internas de diagnóstico do SQL Server) para apontar onde há ganho de performance e risco operacional:

| Área | Pergunta que responde |
|---|---|
| Queries lentas | Quais comandos mais consomem tempo do servidor? |
| Índices ausentes | Que índices o otimizador pediu e ainda não existem? |
| Índices não usados | Que índices custam escrita/espaço e nunca foram lidos? |
| Espaço | Quanto ocupa cada banco e cada tabela? O log está saudável? |
| Conexões | Quem está conectado, consumindo CPU, bloqueado? |
| Monitor ao vivo | Existem bloqueios **agora**? Quem é o culpado? |
| Integridade | Algum banco com corrupção, offline, sem CHECKSUM ou sem CHECKDB recente? |
| Histórico | O cenário melhorou ou piorou entre varreduras? |

**O scanner só lê.** Nenhuma consulta altera dados, índices ou configurações. Os comandos `CREATE INDEX`, `DBCC CHECKDB`, `ALTER DATABASE` etc. que aparecem na tela são **sugestões para o DBA copiar e avaliar**; o app nunca os executa.

Esta versão substitui o antigo `.exe` em Python (`launcher.py`) e mantém a mesma lógica de coleta, com as correções descritas na [seção 16](#16-registro-de-revisão-das-regras-16092026).

---

## 2. Arquitetura

```
Navegador (React 19)  ──HTTP/JSON──►  Next.js 16 (processo Node único)  ──TDS/ODBC──►  SQL Server
                                             │
                                             └──► SQLite (data/historico.db)
```

| Pasta / arquivo | Papel |
|---|---|
| `app/page.tsx` | Tela única: estado da conexão, resultado da varredura, aba ativa |
| `app/api/*` | Rotas HTTP (connect, scan, live, history) |
| `lib/rules.ts` | **Todas as regras de negócio**: limites, classificações, resumo |
| `lib/db/queries.ts` | Consultas T-SQL às DMVs |
| `lib/db/scan.ts` | Orquestra a varredura, a trava e o cache |
| `lib/db/connection.ts` | Conexão (autenticação SQL via `tedious`, Windows via ODBC) |
| `lib/db/history.ts` | Persistência do histórico em SQLite |
| `lib/format.ts` | Formatação e conversão numérica |
| `components/tabs/*` | Uma tela por aba |
| `hooks/useLiveMonitor.ts` | Consulta periódica do monitor ao vivo |
| `hooks/useSlowQueryWatch.ts` | Vigia, em segundo plano, se uma query lenta voltou a rodar |

**Por que servidor próprio e não serverless:** o app precisa do driver nativo do SQL Server, de um arquivo SQLite local e de uma trava/cache **em memória** compartilhados entre requisições. Isso exige um único processo Node de longa duração.

**Tecnologias:** Next.js 16.3, React 19.2, Tailwind 4, `mssql` 12 (`tedious` + `msnodesqlv8`), `better-sqlite3`, Chart.js 4, ícones `lucide-react`.

---

## 3. Instalação, execução e configuração

### Pré-requisitos

- Node.js 20 ou superior.
- Acesso de rede (TCP) às instâncias SQL Server.
- Para autenticação Windows: **ODBC Driver 17 for SQL Server** instalado na máquina que roda o app.
- Permissões do login no SQL Server (ver [seção 4](#permissões-necessárias)).

### Desenvolvimento

```bash
npm install
npm run dev          # http://localhost:3000
```

### Produção

```bash
npm run build
npm run start
```

Ou com Docker:

```bash
docker build -t sql-scanner-web .
docker run -p 3000:3000 -v sql-scanner-data:/app/data sql-scanner-web
```

O volume `/app/data` guarda o `historico.db` entre reinícios. Observação: dentro do container Linux não há ODBC Driver nem SSPI, então **a autenticação Windows só funciona com o app rodando direto no Windows**.

### Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `HISTORY_DB_PATH` | `./data/historico.db` | Caminho do SQLite do histórico |
| `LLM_PROVIDER` | `cohere` | Provedor do assistente ([6.10](#610-pergunte-ao-banco-assistente-llm)): `cohere`, `cerebras`, `sambanova`, `mistral` ou `github` |
| `CEREBRAS_API_KEY` / `SAMBANOVA_API_KEY` / `COHERE_API_KEY` | — | Chave do provedor escolhido |
| `MISTRAL_API_KEY` | — | Chave da Mistral (plano gratuito "Experiment"), usada com `LLM_PROVIDER=mistral` |
| `GITHUB_TOKEN` | — | Token pessoal do GitHub com permissão *Models: read*, usado com `LLM_PROVIDER=github` |
| `LLM_MODEL` | `command-a-plus-05-2026` (Cohere), `gpt-oss-120b` (Cerebras/SambaNova), `mistral-large-latest`, `openai/gpt-4o-mini` | Troca o modelo padrão do provedor |

No desenvolvimento, essas variáveis ficam no `.env.local` da raiz (fora do git). Depois de mudar, reinicie o `npm run dev`.

### Valor pré-preenchido

O campo **Servidor** já vem com `172.16.5.150\prdb01` (a instância do dia a dia). Para mudar, edite `DEFAULT_CONN` em `app/page.tsx`.

---

## 4. Conexão e autenticação

### Formato do campo "Servidor / Instância"

| Formato | Exemplo | Comportamento |
|---|---|---|
| `host` | `srvsql01` | Porta 1433 |
| `host,porta` | `srvsql01,1450` | Porta informada |
| `host\instancia` | `172.16.5.150\prdb01` | Usa o SQL Browser (UDP 1434) para achar a porta |
| `host\instancia,porta` | `srvsql01\prdb01,1450` | **A porta prevalece** e o nome da instância é ignorado (dispensa o SQL Browser) |

### Modos de autenticação

| Modo | Driver | O que envia |
|---|---|---|
| **SQL Server** | `tedious` (JavaScript puro) | Usuário e senha digitados |
| **Windows** | `msnodesqlv8` + ODBC Driver 17 | Nada: usa a conta Windows **do processo que roda o app** (SSPI) |

> **Atenção (Windows):** a identidade usada é a do servidor onde o app roda, não a de quem abriu o navegador. Se o app rodar como serviço, é a conta do serviço.

**Criptografia:** as conexões usam `encrypt: false` (e `trustServerCertificate: true` no modo SQL), igual ao comportamento do `.exe` antigo.

**Tempos-limite:**

| Item | Valor |
|---|---|
| Conexão (driver) | 10 s |
| Conexão (limite rígido do app) | 15 s. Garante que um driver travado não prenda a varredura |
| Cada consulta | 120 s |

### Fluxo na tela

1. Preencha servidor e autenticação e clique em **Conectar & listar bancos**.
2. O app lista os bancos de usuário (exclui `master`, `tempdb`, `model`, `msdb`), todos já marcados.
3. Desmarque o que não quiser analisar e clique em **Iniciar varredura**.

### Permissões necessárias

| Permissão | Para quê |
|---|---|
| `VIEW SERVER STATE` | Estatísticas de queries, índices ausentes, sessões e tempo ligado |
| Acesso (usuário) em cada banco analisado | Espaço por tabela e índices não usados |
| `SELECT` em `msdb.dbo.suspect_pages` | Páginas suspeitas (aba Integridade) |
| `VIEW ANY DEFINITION` (recomendado) | Nome das tabelas/índices de outros schemas |

Se faltar uma permissão, **só a parte afetada falha**. O erro aparece no painel vermelho da Visão Geral e o resto da varredura segue normalmente.

---

## 5. Como funciona uma varredura

### Etapas

Com **uma conexão** no `master`, cada etapa isolada (se uma falhar, as outras continuam):

1. Informações do servidor: versão, edição e **tempo ligado** (`sys.dm_os_sys_info`).
2. Queries lentas: top 30.
3. Índices ausentes: top 30.
4. Tamanho dos bancos (`sys.master_files`).
5. Conexões (sessões de usuário).
6. Integridade.
7. Estado dos bancos: separa os que podem ser analisados individualmente.

Depois, **uma conexão por banco** selecionado (ONLINE e com acesso), em sequência:

8. Espaço por tabela.
9. Índices não usados: top 30 **por banco**.

Por fim, o resultado é gravado no histórico e, se não houve erro, guardado no cache.

### Filtro de bancos

- **Nada selecionado:** analisa todos os bancos de usuário.
- **Com seleção:** o filtro é aplicado **dentro do SQL, antes do TOP 30** (queries lentas e índices ausentes), então você recebe os 30 piores **dos bancos escolhidos**. As demais listas são filtradas depois da leitura.
- Bancos que não estão ONLINE ou sem acesso para o login são **pulados** e viram um **aviso** (amarelo), não um erro.

### Trava (uma varredura por vez)

Há uma trava em memória por processo. Se alguém iniciar uma varredura enquanto outra roda, recebe *"Já existe uma varredura em andamento nesta instância…"* (HTTP 409). A trava é do **app**, não do SQL Server: duas pessoas no mesmo app compartilham a mesma fila, mesmo varrendo servidores diferentes.

### Cache (20 segundos)

Se a mesma combinação **servidor + modo + usuário + senha + bancos** for varrida de novo em até **20 s**, o app devolve o resultado anterior e avisa: *"Resultado reaproveitado…"*.

- A senha entra na chave como hash SHA-256. Uma senha errada **não** recebe o resultado de quem usou a certa.
- Resultados com qualquer erro **não** entram no cache, então clicar de novo tenta de verdade.
- A ordem dos bancos selecionados não importa.

### Erros × avisos

| Tipo | Cor | Exemplo | Efeito |
|---|---|---|---|
| Falha de conexão | toast vermelho | senha errada, servidor inacessível | Nada é gravado; HTTP 502 |
| Erro parcial | painel vermelho na Visão Geral | sem permissão em `msdb` | Varredura gravada com os dados que deu para coletar |
| Aviso | painel amarelo | banco OFFLINE pulado | Informativo |

### Exportar JSON

O botão **Exportar JSON** baixa o resultado completo (`scan_dd-mm-aaaa_hh-mm-ss.json`), no mesmo formato gravado no histórico.

---

## 6. Telas: o que cada uma mostra e como interpretar

### Navegação

- **Lombada (barra vertical à esquerda):** o primeiro botão abre/fecha o painel de conexão. Os demais são as abas.
- **Selo vermelho numérico** na lombada, só quando há algo a tratar:
  - Queries Lentas: quantas têm média ≥ 1 s.
  - Índices Ausentes: quantos são de **alta prioridade** (score > 100.000).
  - Integridade: quantos bancos têm algum alerta.
- **Tabelas:** clique no cabeçalho para ordenar (clique de novo inverte), arraste a borda direita do cabeçalho para redimensionar. Na coluna "App" de Conexões, passe o mouse no ícone ⇔ para rolar o texto.
- **Trechos de SQL:** clique para abrir em janela com botão **Copiar**.
- **Tema claro/escuro:** botão no canto superior direito.
- Em telas estreitas o painel de conexão vira gaveta sobreposta.

### 6.1 Visão Geral

**Linha de contexto:** servidor, data da varredura, se veio do cache, edição/versão e **desde quando o SQL Server está ligado**. Esse último dado importa: todas as estatísticas das DMVs zeram no restart.

**Painéis de erro/aviso:** listam exatamente o que falhou ou foi pulado.

**Cards:** o mais urgente vira o painel grande. Se existir um segundo problema real, ele ganha um painel médio.

| Card | Valor | Cor / urgência |
|---|---|---|
| Bloqueios ativos | Sessões bloqueadas no momento da varredura | vermelho (4) se > 0 |
| Integridade | Bancos com algum alerta | vermelho (4) se houver crítico; amarelo (2) se só alertas |
| Índices ausentes | Sugestões listadas; rodapé mostra quantas são de alta prioridade e o maior ganho | vermelho (3) se houver alta prioridade; amarelo (1) se houver qualquer uma |
| Queries lentas (≥ 1s) | Queries com média ≥ 1.000 ms | vermelho (3) se a pior média ≥ 5.000 ms; amarelo (1) se alguma ≥ 1.000 ms |
| Índices não usados | Quantidade e espaço ocupado | informativo |
| Espaço total | Dados + log dos bancos selecionados | informativo |
| Bancos analisados | Bancos com espaço por tabela coletado | informativo |
| Sessões de usuário | Total e quantas estão executando | informativo |

Clicar num card leva à aba correspondente.

**Listas rápidas:** as 5 maiores **médias** de execução, as 5 maiores sugestões de índice, bloqueios e problemas de integridade.

### 6.2 Queries Lentas

**De onde vem:** `sys.dm_exec_query_stats`, as estatísticas acumuladas de cada comando que está no **cache de planos**.

**Quais entram:** as **30 que mais somaram tempo de execução** (`total_elapsed_time`), em bancos de usuário. É um ranking de **consumo total**: uma query de 5 ms executada 1 milhão de vezes pesa mais que uma de 10 s executada uma vez. Por isso a lista mistura:

- queries **lentas** (média alta), com selo amarelo (≥ 1 s) ou vermelho (≥ 5 s);
- queries **rápidas porém muito frequentes**, com selo verde.

O texto acima da tabela diz quantas das 30 são lentas de fato.

| Coluna | Significado |
|---|---|
| Agora | "rodando há Xs" se essa query estiver executando neste momento (ver abaixo) |
| Banco | Banco de contexto em que o comando foi executado |
| Média (ms) | Tempo médio por execução, com selo de severidade |
| Avg CPU (ms) | CPU média por execução. Muito abaixo da média de tempo = a query passa tempo **esperando** (I/O, bloqueio, rede) |
| Avg Reads | Páginas lidas por execução. Valor alto = candidata a índice |
| Execuções | Quantas vezes rodou desde que entrou no cache |
| Tempo total (ms) | Soma de todas as execuções (critério do ranking) |
| Última execução | Relógio do servidor |
| Query | O **comando exato** (não a procedure inteira). Ao abrir, o lote/procedure completo aparece abaixo |

**"Rodando agora" (vigia em segundo plano):** depois de uma varredura, o app consulta a cada **6 s** as sessões ativas e compara o lote em execução com os lotes das queries **com média ≥ 1 s**. Havendo coincidência, aparece um banner vermelho e a linha sobe para o topo da tabela (as que rodam há mais tempo primeiro). A comparação ignora maiúsculas e espaços extras.

**Como agir:**

- Média alta e CPU baixa: investigue esperas (bloqueio, I/O).
- Reads alto: veja o plano de execução e a aba Índices Ausentes.
- Execuções altíssimas com média baixa: cache na aplicação, lote de chamadas ou procedure mais eficiente.

### 6.3 Índices Ausentes

**De onde vem:** `sys.dm_db_missing_index_*`. O otimizador registra, a cada compilação, o índice que teria ajudado.

**Quais entram:** as 30 sugestões de **maior score** nos bancos selecionados.

**Score (ver [fórmula](#score-de-índice-ausente)):** custo médio × impacto % × (seeks + scans). Não tem unidade; serve só para comparar sugestões entre si.

| Faixa | Selo | Recomendação na tela |
|---|---|---|
| > 100.000 | vermelho | **Criar primeiro** |
| > 10.000 e ≤ 100.000 | amarelo | **Avaliar** (pese o custo de escrita da tabela) |
| ≤ 10.000 | verde | **Baixa prioridade** |

| Coluna | Significado |
|---|---|
| Tabela | `schema.tabela` |
| Impacto % | Redução estimada de custo das queries que pediram o índice |
| Seeks / Scans | Quantas vezes o otimizador quis esse índice |
| Colunas (eq) | Colunas usadas com `=`: vão primeiro na chave |
| Colunas (desig.) | Colunas usadas com `>`, `<`, `BETWEEN`, `<>`: vão depois na chave |
| Include | Colunas só lidas: vão em `INCLUDE` |
| DDL sugerido | Comando pronto para revisar |

**Como o DDL é montado:**

```sql
CREATE NONCLUSTERED INDEX [IX_<tabela>_<colunas-chave>]
ON [banco].[schema].[tabela] (<igualdade>, <desigualdade>)
INCLUDE (<incluídas>);
```

O nome é limitado a 128 caracteres, com caracteres especiais removidos.

**Regras de bom uso (também exibidas na tela):**

- **Consolide:** se a mesma tabela aparece várias vezes, junte as sugestões num índice só.
- O DDL é **rascunho**: não considera índices existentes, não otimiza a ordem das colunas e não sugere índice filtrado.
- Servidor reiniciado há pouco subestima os scores.
- Crie com `WITH (ONLINE = ON)` (Enterprise), teste em homologação e confirme que a sugestão some na varredura seguinte.

### 6.4 Índices Não Usados

**De onde vem:** `sys.indexes` + `sys.dm_db_index_usage_stats`, consultado **dentro de cada banco**.

**Quais entram (todos os critérios):**

- índice **não clusterizado** (o heap e o clusterizado são a própria tabela);
- não é PRIMARY KEY, UNIQUE nem UNIQUE CONSTRAINT (garantem regra de dados);
- não está desabilitado nem é hipotético;
- pertence a tabela de usuário;
- **seeks + scans + lookups = 0** desde o último restart.

Até **30 por banco**, ordenados por mais atualizações e depois por tamanho.

**Recomendação (regra refeita, ver [seção 16](#16-registro-de-revisão-das-regras-16092026)):**

| Condição (avaliada nesta ordem) | Recomendação | Cor |
|---|---|---|
| SQL Server ligado há **menos de 7 dias** | **Aguardar**: ainda não há evidência | azul |
| Updates > 10.000 **ou** tamanho > 100 MB | **Remover (alta)** | vermelho |
| Updates > 1.000 **ou** tamanho > 10 MB | **Remover** | amarelo |
| Demais | **Baixo impacto** | verde |

**Lógica:** leituras e atualizações são contadas na **mesma janela** (desde o restart). Um índice que recebeu muitas atualizações e **nenhuma** leitura é o que mais custa sem devolver nada, logo é o **melhor** candidato a remoção, não o pior.

**Janela de observação (painel no topo):**

| Tempo ligado | Mensagem |
|---|---|
| desconhecido | Confirme antes de remover (varredura antiga ou sem permissão) |
| < 7 dias | Ainda não dá para concluir |
| 7 a 30 dias | Evidência parcial: rotinas mensais podem não ter rodado |
| ≥ 30 dias | Janela suficiente para ao menos um ciclo mensal |

**Procedimento seguro:**

1. `ALTER INDEX [nome] ON [schema].[tabela] DISABLE;`
2. Monitore por cerca de 30 dias.
3. Se nada piorar: `DROP INDEX`. Para voltar atrás: `ALTER INDEX ... REBUILD`.

Tenha cuidado extra com índices citados em hints (`WITH (INDEX=...)`) e com índices que apoiam FOREIGN KEY em exclusões na tabela pai.

### 6.5 Espaço

**Tamanho por banco:** vem de `sys.master_files`, ou seja, do **tamanho físico dos arquivos** (.mdf/.ndf = dados, .ldf = log), incluindo espaço reservado e ainda não usado. A barra mostra a proporção dados/log; passe o mouse para ver os valores.

**Top tabelas por banco** (clique para expandir):

| Coluna | Cálculo |
|---|---|
| Linhas | Soma das linhas do heap/clusterizado (todas as partições) |
| Total (MB) | Páginas **reservadas** da tabela + todos os índices + LOB + row-overflow |
| Usado (MB) | Páginas **usadas** das mesmas estruturas |
| Dados (MB) | Páginas de dados do heap/clusterizado |

A soma das tabelas **nunca bate** com o tamanho do banco, porque o arquivo inclui o log e o espaço livre. Diferença grande significa espaço livre no arquivo.

**Sugestões automáticas:**

| Regra | Condição | Texto |
|---|---|---|
| Log maior que dados | log > dados **e** log ≥ 1 GB | Em FULL/BULK_LOGGED: verificar backup de log. Em SIMPLE: transação longa ou carga grande (ver `log_reuse_wait_desc`) |
| Banco grande | total ≥ 10 GB | Particionamento, arquivamento, filegroups para dados frios |
| Shrink | sempre | Só do log, após backup de log; **nunca do .mdf** |
| Compressão | sempre | ROW/PAGE; estimar com `sp_estimate_data_compression_savings` |

O recovery model exibido vem da coleta de Integridade.

### 6.6 Conexões

Retrato das **sessões de usuário no momento da varredura**. Ficam de fora sessões de sistema, sessões em bancos de sistema e a própria sessão do scanner.

| Coluna | Significado |
|---|---|
| Session ID | Vermelho se a sessão está bloqueada |
| Status | `running` (executando), `sleeping` (conectada e ociosa), `dormant` |
| CPU (ms) | CPU acumulada **da sessão inteira** desde o login |
| Elapsed (s) | Tempo acumulado de execução da sessão |
| Wait Type | Espera atual (ex.: `LCK_M_X` = esperando lock; `PAGEIOLATCH_*` = esperando disco) |
| Bloqueado por | Sessão bloqueadora + login@host. Clique para ver a query dela |
| Query | Comando **em execução** (vazio se a sessão está ociosa) |

A tabela abre ordenada com as bloqueadas no topo. Para acompanhar bloqueios em tempo real, use o Monitor ao Vivo.

### 6.7 Monitor ao Vivo

Independe da varredura: basta ter servidor e credenciais preenchidos. Clique em **Iniciar**. O app consulta o servidor a cada **4 s**, e a próxima consulta só sai depois que a anterior responde, para não empilhar conexões num servidor lento. Clique em **Parar** ou troque de aba para encerrar.

**Indicadores:** sessões de usuário, bloqueadas agora e **bloqueadores-raiz**.

**Bloqueador-raiz:** sessão que bloqueia alguém e **não está bloqueada por ninguém**. É ela que precisa ser tratada para desfazer a cadeia inteira. Aparece com ícone ⚠ e selo amarelo.

**Cartão de cada bloqueio:** sessão bloqueada (login, host, banco, tempo de espera, tipo de espera, query) e bloqueador (login, host, banco, query).

**Bloqueador ocioso:** quando o bloqueador não tem comando em execução, o cartão avisa que provavelmente é uma **transação aberta sem COMMIT/ROLLBACK** e mostra o **último comando** que ele enviou (`most_recent_sql_handle`). Esse é o caso mais comum na prática, e antes aparecia sem query nenhuma.

**O que não conta como bloqueio:** `blocking_session_id` negativo (-2 transação distribuída órfã, -3/-4 estados internos) e sessão "bloqueada por ela mesma" (paralelismo).

### 6.8 Integridade

**De onde vem:** `sys.databases`, `msdb.dbo.suspect_pages` (eventos 1, 2 e 3: erro 823/824, checksum inválido, torn page) e `DATABASEPROPERTYEX(..., 'LastGoodCheckDbTime')`.

**Diagnóstico (em ordem de gravidade):**

| # | Condição | Mensagem | Gravidade |
|---|---|---|---|
| 1 | Páginas suspeitas > 0 | Páginas suspeitas detectadas | crítico |
| 2 | Estado ≠ ONLINE | Banco não está ONLINE | crítico |
| 3 | PAGE_VERIFY ≠ CHECKSUM | PAGE_VERIFY não é CHECKSUM | alerta |
| 4 | CHECKDB nunca executado | DBCC CHECKDB nunca executado | alerta |
| 5 | Último CHECKDB com sucesso há **mais de 7 dias** | Último CHECKDB há N dias | alerta |

- A coluna **Diagnóstico** mostra o item mais grave e "(+N)" se houver outros. Passe o mouse para ver todos.
- "Último CHECKDB" = **desconhecido** quando a versão do SQL Server não informa (antes do 2016 SP2) ou o banco não está ONLINE. Nesse caso não há alerta.
- Linhas críticas ficam em vermelho e alertas em amarelo.

**Comandos sugeridos por banco:**

| Problema | Comando |
|---|---|
| Não ONLINE | `SELECT name, state_desc, user_access_desc FROM sys.databases WHERE name = N'...'` |
| Páginas suspeitas / CHECKDB atrasado | `DBCC CHECKDB (N'...') WITH NO_INFOMSGS, ALL_ERRORMSGS;` |
| PAGE_VERIFY | `ALTER DATABASE [...] SET PAGE_VERIFY CHECKSUM;` |

> `REPAIR_ALLOW_DATA_LOSS` **pode destruir dados**. Use só como último recurso, com backup e depois de avaliar o restore.

**Relação com o Backup Exec:** o erro `0xe0008443 - SQL Database consistency checks have failed` do Veritas Backup Exec costuma ter como causa páginas suspeitas, PAGE_VERIFY diferente de CHECKSUM ou banco fora de ONLINE, justamente o que esta aba verifica.

### 6.9 Histórico

Ver [seção 9](#9-histórico-de-varreduras).

### 6.10 Pergunte ao banco (assistente LLM)

Chat em português que responde perguntas sobre os **dados** dos bancos da instância conectada ("quantas demandas tiveram no mês passado?", "quem abriu mais demandas?", "quais as últimas 5?") e sobre a última varredura de performance. Precisa só da conexão, não da varredura.

**Como funciona.** A LLM não acessa o banco diretamente: ela pede, por ferramenta, a lista de bancos (`listar_bancos`), as tabelas com um filtro de nome (`listar_tabelas`), a estrutura de até 6 tabelas de uma vez com as chaves estrangeiras (`descrever_tabelas`), as colunas de todas as tabelas que batem com um nome, como `nome` ou `matricula` (`buscar_colunas`), um SELECT (`executar_consulta`) ou uma seção da varredura (`resultado_da_varredura`). O servidor executa e devolve, e ela monta a resposta. Cada pergunta costuma levar de 2 a 4 chamadas à LLM, com no máximo 10 rodadas. Se estourar, a LLM é obrigada a responder com o que já apurou, em vez de desistir. As consultas executadas aparecem embaixo de cada resposta, em "consulta(s) executada(s)". O seletor **Banco padrão** diz em que banco procurar quando a pergunta não informa.

**Velocidade.** O tempo vai quase todo nas chamadas à LLM, já que o banco responde em milissegundos. Por isso as chamadas de ferramenta de uma mesma rodada rodam em paralelo, e o SQL das 3 últimas consultas de cada resposta volta como contexto na pergunta seguinte. Assim, uma continuação como "e quem é esse id?" parte das tabelas já descobertas, sem explorar o banco de novo. A tela mostra os segundos de espera.

**NULL.** O prompt manda deixar `NULL` de fora dos rankings e citar à parte quantos registros estão sem o dado. Antes, a LLM respondia "a pessoa de ID nulo".

**Só leitura, em duas camadas:**
1. `lib/ai/sqlSomenteLeitura.ts` aceita só **um** `SELECT`/`WITH … SELECT`. Recusa `;` no meio da consulta, escrita (`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `INTO`…), DDL, `EXEC`, `xp_`/`sp_`, `OPENROWSET`/`OPENQUERY`, `WAITFOR`, `SET`, `USE` e transações. Comentários e textos entre aspas são ignorados na checagem.
2. A consulta roda com `READ UNCOMMITTED` (não segura lock em produção), `SET ROWCOUNT 500` e é cancelada depois de 30 s.

Mesmo assim, **conecte com um login só-leitura** (`db_datareader`): o validador é a segunda linha de defesa, não a primeira.

**O que sai da rede.** A pergunta, nomes de bancos, tabelas e colunas, e até **50 linhas** de cada resultado (textos cortados em 200 caracteres) vão para o provedor da LLM. Não use em bancos com dado que não pode sair da empresa.

**Provedor.** Escolhido por `LLM_PROVIDER` ([seção 3](#variáveis-de-ambiente)). **O que está em uso é o Cohere** (`LLM_PROVIDER=cohere`, modelo `command-a-plus-05-2026`, com Trial key gratuita e sem cartão). Esse modelo recusa o parâmetro `tool_choice` (erro 400), por isso o cliente não o envia. Na rede da CSN (firewall Fortinet), testado em 10/11/2026: **passam** Cohere, Cerebras, SambaNova, Mistral, OpenAI e Anthropic, mas Mistral e Cerebras pedem plano pago ou cartão para gerar a chave. **Não passam** o Groq (túnel recusado), o GitHub Models (o proxy responde "200 OK" em texto puro no lugar da LLM, e o sistema mostra "a rede interceptou a chamada") e o Gemini. Na rede da empresa, o Node só sai para a internet pelo proxy, e `lib/ai/llm.ts` ativa o `HTTPS_PROXY` do ambiente para isso (localhost fica fora do proxy).

**Limites gratuitos (aproximados).** A Trial key do Cohere dá cerca de 1.000 chamadas por mês, o que rende de 250 a 500 perguntas. Ao estourar, aparece "Limite de uso … atingido".

### 6.11 Backups

**De onde vem:** `msdb.dbo.backupset` + `backupmediafamily` + `backupmediaset` do próprio servidor (consulta `BACKUPS_SQL`). O SQL Server registra ali **todo** backup, inclusive os do Veritas Backup Exec, que aparecem como dispositivo virtual (VDI, `device_type = 7`). Por isso não é preciso acessar o banco do Backup Exec (BEDB). Precisa de leitura no `msdb`. Sem ela, só esta coleta falha ("Backups: …" nos erros).

**Full x Incremental:** o Backup Exec grava o incremental diário no msdb como `type = 'D'` (o mesmo código do Full). Por isso só conta como **Full** o `'D'` que **começou numa sexta** (dia da rotina semanal); o `'D'` dos outros dias e o `'I'` entram na coluna **Incremental**. A sexta é calculada sem depender de `SET DATEFIRST` (`DATEDIFF(day, '19000105', data) % 7 = 0`). Um Full manual fora da sexta aparece como Incremental. A ferramenta VDI aparece como **Backup Exec**.

**O que mostra:** no topo, um cartão de resumo para **SQL Server** e outro para **Oracle** (clicar rola até a seção). Por banco SQL Server, o último **Full**, **Incremental** e **Log** (data, idade, tamanho, duração, destino e ferramenta no tooltip), com selo `copy-only` quando for o caso. Diferente das outras coletas, inclui `master`, `model` e `msdb` (marcados "sistema"), porque o backup deles importa. Ficam de fora só o `tempdb` e os snapshots.

**Diagnóstico (em ordem de gravidade):**

| # | Condição | Mensagem | Gravidade |
|---|---|---|---|
| 1 | Estado ≠ ONLINE | Banco X — sem como fazer backup | alerta (para aqui) |
| 2 | Nunca teve Full | Nunca teve backup Full | crítico |
| 3 | Último Full há **mais de 8 dias** | Último Full há N dias | crítico |
| 3b | Último Full há **mais de 7 dias** (170 h, com folga de 2 h; o Full é semanal) | Último Full há N dias (semanal atrasado) | alerta |
| 4 | Nenhum backup (Full, Diferencial ou Log) nas últimas **26 h**. A rotina é Full na sexta + incremental diário do Backup Exec, que no msdb aparece como Log (recovery FULL) | Sem backup diário há N h | alerta |
| 5 | Recovery FULL/BULK_LOGGED sem nenhum backup de log | Recovery FULL sem backup de log | alerta |
| 6 | Recovery FULL/BULK_LOGGED, último log há **mais de 26 h** | Último backup de log há N h | alerta |

As idades usam o relógio do servidor (`GETDATE()`). Para bancos com problema, a aba mostra uma consulta das últimas 30 entradas do histórico de backup para rodar no SSMS.

#### Oracle (dumps diários por e-mail)

**De onde vem:** `lib/oracle/dumps.ts` via `GET /api/oracle-dumps` (`?refresh=1` força nova leitura; cache de 5 min). Os servidores Oracle mandam um e-mail por export (~01h, de `monitoracao_DATAPUMP`, assunto `Datapump <Banco> - Longos`) com o `.log` do `expdp` anexado. O app lê a pasta **"Arquivos de LOG diários"** dos últimos 8 dias pelo **Outlook clássico aberto no PC** (automação COM via PowerShell). O Outlook novo não tem automação: sem o clássico aberto a seção mostra o erro.

**Regras:**
- A situação vem **do log**, não do e-mail: o corpo diz "Execucao do export OK" até quando o export falha (ex.: `ORA-19502 write error`).
- Quando chegam 2 logs do mesmo banco no mesmo dia, vale o de **maior** `Total estimation using BLOCKS method`. Os menores são de servidores antigos que ainda fazem dump; ficam como "log menor descartado".
- `ORA-39139` (Data Pump não exporta objeto XMLSchema do schema de exemplo OE) aparece em todo export e é ignorado. Qualquer outro `ORA-`/`OSD-`/`UDE-`, job "stopped due to fatal error" ou log sem a linha de fim do job = **crítico**.
- Sem export há mais de **26 h** = alerta; mais de **50 h** = crítico.

Clicar no banco mostra o histórico de 8 dias (tamanho, duração, fim do job e erros) e os arquivos `.dmp` do último dump.

---

## 7. Regras de negócio: tabela de referência

Todas em `lib/rules.ts` (`RULES`).

| Regra | Valor | Onde é usada |
|---|---|---|
| Cache de varredura | 20 s | scan |
| Top queries lentas | 30 (servidor todo, após o filtro de bancos) | scan |
| Top índices ausentes | 30 (servidor todo, após o filtro de bancos) | scan |
| Top índices não usados | 30 **por banco** | scan |
| Query lenta (alerta) | média ≥ 1.000 ms | selo, card, lombada, vigia, histórico |
| Query lenta (crítica) | média ≥ 5.000 ms | selo, urgência do card |
| Índice ausente médio | score > 10.000 | selo, sugestões |
| Índice ausente alto | score > 100.000 | selo, card, lombada, histórico |
| Não usado: tempo mínimo ligado | 7 dias | recomendação "Aguardar" |
| Não usado: tempo confiável | 30 dias | painel de observação |
| Não usado: updates médio / alto | > 1.000 / > 10.000 | recomendação |
| Não usado: tamanho médio / alto | > 10 MB / > 100 MB | recomendação, selo de tamanho |
| Banco grande | ≥ 10.240 MB (10 GB) | sugestão de espaço |
| Log pesado | log > dados **e** log ≥ 1.024 MB | sugestão de espaço |
| CHECKDB atrasado | > 7 dias | integridade |
| Backup diário (Full, Incremental ou Log) | > 26 h = alerta | backups |
| Full | só o backup `'D'` iniciado na sexta | backups |
| Dump Oracle | > 26 h = alerta; > 50 h ou erro no log = crítico; 2 logs no dia → vale o maior | backups (Oracle) |
| Varredura por banco | 6 bancos em paralelo (`DB_CONCURRENCY`) | scan |
| Full atrasado (semanal) | > 7 dias + 2 h = alerta; > 8 dias = crítico | backups |
| Backup de log (recovery FULL/BULK_LOGGED) | > 26 h ou nunca = alerta | backups |
| Monitor ao vivo | a cada 4 s | live |
| Vigia de query lenta | a cada 6 s | slow watch |
| Bloqueio | `blocking_session_id > 0` e diferente da própria sessão | cards, conexões, live, histórico |
| Bancos de sistema | `database_id` 1–4 e 32767 (resource) excluídos | todas as coletas, menos backups (que inclui master, model e msdb) |
| Limite de conexão | 15 s (rígido) | connection |
| Limite por consulta | 120 s | connection |
| Histórico listado | 100 mais recentes | history |
| Gráfico do histórico | 20 mais recentes do servidor escolhido | history |
| Rótulo do histórico | até 200 caracteres | history |

> **Calibração:** nas varreduras de `172.16.5.150\prdb01` gravadas até 11/09/2026, **as 30 sugestões de índice ausente ficam acima de 100.000**. Nesse ambiente o corte "alto" não separa prioridades. Se quiser diferenciar, aumente `RULES.missing.highScore` (ex.: 1.000.000) e atualize esta tabela.

---

## 8. Fórmulas

As unidades das DMVs são microssegundos (tempos em `dm_exec_query_stats`), páginas de 8 KB (espaço) e milissegundos (sessões).

### Queries lentas

```
Média (ms)       = total_elapsed_time  / execution_count / 1000
Avg CPU (ms)     = total_worker_time   / execution_count / 1000
Avg Reads        = total_logical_reads / execution_count
Tempo total (ms) = total_elapsed_time / 1000
Comando          = SUBSTRING(texto_do_lote, statement_start_offset/2 + 1,
                             (fim − statement_start_offset)/2 + 1)
                   onde fim = DATALENGTH(texto) se statement_end_offset = −1
Banco            = atributo 'dbid' de sys.dm_exec_plan_attributes(plan_handle)
```

### Score de índice ausente

```
score = avg_total_user_cost × avg_user_impact × (user_seeks + user_scans)
```

- `avg_total_user_cost`: custo médio (unidades do otimizador) das queries que pediram o índice.
- `avg_user_impact`: redução estimada em **%** (0–100). **Não** é dividido por 100, e os cortes 10.000/100.000 foram calibrados nessa escala.
- `user_seeks + user_scans`: frequência.

Exemplo: custo 50 × impacto 90 × 30 buscas = **135.000**, portanto alta prioridade.

### Espaço

```
MB do arquivo  = SUM(size) × 8 / 1024                     (sys.master_files)
Dados          = arquivos type = 0      Log = arquivos type = 1
Total tabela   = SUM(total_pages) × 8 / 1024              (todos os índices + LOB + overflow)
Usado tabela   = SUM(used_pages)  × 8 / 1024
Dados tabela   = SUM(data_pages dos index_id 0/1) × 8 / 1024
Linhas         = SUM(rows) de sys.partitions com index_id 0/1
Índice (MB)    = SUM(reserved_page_count) × 8 / 1024      (todas as partições)
Barra do banco = total do banco / maior banco × 100 %
```

### Conexões / live

```
Memória (KB) = memory_usage × 8
Elapsed (s)  = total_elapsed_time / 1000     (inteiro)
Wait (s)     = wait_time / 1000              (inteiro)
```

### Servidor

```
Tempo ligado (dias) = DATEDIFF(minute, sqlserver_start_time, GETDATE()) / 1440
Idade do CHECKDB    = DATEDIFF(day, LastGoodCheckDbTime, GETDATE())
```

Os dois são calculados **no relógio do servidor**, o que evita erro de fuso horário.

### Comparação do histórico

```
Variação   = B − A
Variação % = (B − A) / A × 100     ("–" quando A = 0)
```

### Arredondamento e exibição

- Decimais chegam arredondados em 2 casas e contagens em inteiros (`safeFloat` / `safeInt`).
- Colunas BIGINT chegam do driver como texto e são convertidas para número. Sem isso, a ordenação ficava alfabética.
- Números no padrão pt-BR (`1.234,56`).
- Números grandes na Visão Geral: "mil", "mi", "bi".
- MB ≥ 1.024 é mostrado em GB.
- Datas do SQL Server são exibidas no **relógio do servidor**.

---

## 9. Histórico de varreduras

### Armazenamento

SQLite em `data/historico.db` (ou `HISTORY_DB_PATH`), tabela `scans`:

| Coluna | Conteúdo |
|---|---|
| `id` | Sequencial |
| `scanned_at` | `dd/mm/aaaa hh:mm:ss` (relógio do servidor do app) |
| `label` | Rótulo editável (inicia igual a `scanned_at`) |
| `server` | Servidor informado |
| `payload` | JSON completo do resultado (**sem** senha) |
| `summary` | JSON com os indicadores resumidos (abaixo) |

- **Toda varredura que conectou é gravada**, inclusive as com erro parcial. Falhas de conexão não são gravadas.
- Varreduras vindas do cache não são gravadas de novo.
- Não há expurgo automático; a tela lista as **100 mais recentes**.
- A coluna `summary` é criada automaticamente. Varreduras antigas são resumidas na primeira abertura do histórico.

### Indicadores do resumo

`slow_over_threshold`, `slow_listed`, `slow_peak_avg_ms`, `missing_high`, `missing_listed`, `unused_listed`, `unused_mb`, `blocked_sessions`, `sessions`, `running_sessions`, `integrity_alerts`, `backup_alerts` (ausente em varreduras antigas), `total_size_mb`, `dbs_scanned`, `errors`.

### Funções da tela

| Função | Como usar |
|---|---|
| **Evolução** | Gráfico das últimas 20 varreduras **do servidor escolhido** no seletor: queries lentas (≥ 1 s), índices ausentes de alta prioridade e sessões bloqueadas. Precisa de pelo menos 2 varreduras |
| **Comparar** | Marque 2 varreduras e clique em "Comparar selecionadas". **A = a mais antiga, B = a mais recente**, independente da ordem dos cliques. Marcar uma terceira desmarca a mais antiga |
| **Variação** | ▲ vermelho = piorou, ▼ verde = melhorou. "Sessões de usuário" e "Tamanho total" ficam em cinza (aumentar não é necessariamente ruim) |
| **Servidores diferentes** | Aviso amarelo: a variação não indica melhora nem piora |
| **Ver** | Carrega a varredura antiga em todas as abas |
| **Renomear** | Clique no rótulo, edite, Enter ou clique fora |
| **Excluir** | Ícone de lixeira (pede confirmação; não tem desfazer) |

**Métricas comparadas:** queries lentas (≥ 1 s), maior média de query, índices ausentes de alta prioridade, índices ausentes listados, índices não usados, alertas de integridade, sessões bloqueadas, sessões de usuário e tamanho total.

**Varreduras antigas** (antes de 16/09/2026) abrem normalmente, mas não têm tempo ligado (a aba Não Usados avisa "desconhecido"), não têm data de CHECKDB, e a query lenta mostra o lote inteiro.

---

## 10. API HTTP

Todas as rotas recebem e devolvem JSON.

| Rota | Método | Corpo | Resposta |
|---|---|---|---|
| `/api/connect` | POST | `{server, authMode, user, password}` | `{ok, databases[]}` ou `{ok:false, error}` |
| `/api/scan` | POST | `{server, authMode, user, password, databases[], force}` | `ScanResult`. **400** sem servidor, **409** varredura em andamento, **502** falha de conexão, **500** erro inesperado |
| `/api/live` | POST | `{server, authMode, user, password}` | `{ok, sessions[], blocked_count, head_blockers[]}` |
| `/api/history` | GET | — | `{ok, scans[]}` (com `summary`) |
| `/api/history/:id` | GET | — | `{ok, data, label}` |
| `/api/history/:id` | PATCH | `{label}` | `{ok}` |
| `/api/history/:id` | DELETE | — | `{ok}` |
| `/api/chat` | POST | `{server, authMode, user, password, database?, scan?, messages[{role, content, consultas?}]}` | `{ok, resposta, consultas[{banco, sql, linhas?, erro?}]}`. **400** sem servidor ou pergunta, **503** LLM sem chave/configuração, **502** falha da LLM |

`force: true` ignora o cache (não ignora a trava).

**Estrutura do `ScanResult`:** `slow_queries[]`, `missing_indexes[]`, `unused_indexes[]`, `table_space{banco: []}`, `db_sizes[]`, `connections[]`, `integrity[]`, `backups[]`, `server_info`, `server`, `scanned_at`, `errors[]`, `notices[]`, `from_cache`. Os tipos completos estão em `lib/types.ts`.

---

## 11. Segurança

- **Não há login no app.** Qualquer pessoa que alcance a porta consegue usar credenciais SQL que ela mesma digitar e ver o histórico gravado (nomes de tabelas, textos de queries, logins e hosts). **Não exponha à internet**: use rede interna, VPN ou proxy com autenticação.
- **Senhas não são gravadas** no histórico nem no JSON exportado. Ficam só na memória do navegador enquanto a página está aberta e, no servidor, apenas como hash na chave do cache.
- **Autenticação Windows:** qualquer usuário do app age com a conta Windows do processo do servidor. Rode o app com uma conta de privilégio mínimo (`VIEW SERVER STATE` + leitura).
- **Textos de query podem conter dados sensíveis** (literais com CPF, e-mail etc.). Trate o `historico.db` e os JSON exportados como dados internos.
- Nomes de banco escolhidos na tela chegam ao SQL **como parâmetros**, sem concatenação. Nos comandos sugeridos, nomes são escapados (`]]`, `''`).
- **Assistente LLM** ([6.10](#610-pergunte-ao-banco-assistente-llm)): envia pergunta, esquema e amostras de resultado para um provedor externo. Ele só lê, mas use com um login `db_datareader`.
- Conexões sem TLS (`encrypt: false`). Em rede não confiável, avalie habilitar criptografia em `lib/db/connection.ts`.

---

## 12. Limitações conhecidas

1. **Tudo zera no restart** do SQL Server: estatísticas de query, índices ausentes e uso de índice. Um `DBCC FREEPROCCACHE`, uma pressão de memória ou uma recompilação também tiram queries do cache.
2. **Queries com texto diferente não são agrupadas.** SQL ad-hoc não parametrizado (`WHERE id = 1`, `WHERE id = 2`) aparece em linhas separadas.
3. **Planos com `OPTION (RECOMPILE)`** ou procedures `WITH RECOMPILE` não ficam no cache e não aparecem.
4. **Índices ausentes:** o SQL Server guarda no máximo cerca de 600 grupos de sugestões e não sugere índices filtrados, columnstore nem considera os índices existentes.
5. **Índices não usados:** até 30 por banco. Em bancos com mais, a lista não é completa.
6. **Conexões:** retrato de um instante. CPU e tempo são acumulados da sessão, não da query atual. Sessões conectadas no `master` não aparecem.
7. **Monitor ao vivo** não filtra pelos bancos selecionados.
8. **Uma varredura por vez por processo**, compartilhada entre todos os usuários do app.
9. **Autenticação Windows** exige ODBC Driver 17 e o app rodando no Windows. Não funciona no container Docker.
10. **Instância sem TCP/IP habilitado** (só memória compartilhada) não aceita conexão. O app avisa após 15 s.
11. **Data do CHECKDB** só a partir do SQL Server 2016 SP2.
12. O histórico cresce sem limite no disco. Exclua varreduras antigas pela tela ou pelo SQLite.

---

## 13. Perguntas frequentes (FAQ)

**O scanner pode derrubar ou deixar o servidor lento?**
As consultas são somente leitura e leves, mas `dm_exec_query_stats` + `dm_exec_plan_attributes` percorrem o cache de planos inteiro. Em servidores com cache enorme a coleta pode levar alguns segundos de CPU. Evite rodar em loop no horário de pico.

**Por que a aba "Queries Lentas" tem queries rápidas?**
Porque o ranking é por **tempo total consumido**. Uma query de 3 ms executada milhões de vezes pesa mais no servidor que uma de 2 s executada uma vez. O selo verde indica média baixa, e o card/lombada contam só as com média ≥ 1 s.

**Por que o número de queries lentas é sempre perto de 30?**
Os 30 são o tamanho do ranking. O indicador de "lentas" é o que conta as de média ≥ 1 s.

**Criei o índice sugerido e ele ainda aparece.**
As sugestões persistem até o restart ou até o otimizador recompilar as queries. Rode a varredura depois de algum uso. Se a sugestão continuar, confira se as colunas e a ordem batem.

**O DDL sugerido pode ser executado direto?**
Não sem revisão. Confira se já existe índice parecido, consolide sugestões da mesma tabela, ajuste o nome e teste em homologação.

**O score de 2 milhões significa 2 milhões de quê?**
De nada: é um número relativo para ordenar sugestões (custo × % × frequência).

**Por que um índice com 50.000 atualizações está como "Remover (alta)"? Antes aparecia "Manter".**
A regra antiga estava invertida. Leituras e atualizações são contadas na mesma janela de tempo. Se houve 50.000 atualizações e **zero** leituras, o índice custou muito e não serviu para nada. O risco de "servidor reiniciou há pouco" agora é tratado à parte, pelo tempo ligado (menos de 7 dias vira "Aguardar").

**Por que todos os índices estão "Aguardar"?**
O SQL Server foi reiniciado há menos de 7 dias. Espere acumular uso.

**Posso remover um índice "Remover (alta)" sem medo?**
Desabilite primeiro, monitore cerca de 30 dias e só então remova. Considere rotinas trimestrais/anuais, hints e FKs.

**A soma das tabelas não bate com o tamanho do banco. Está errado?**
Não. O tamanho do banco é o tamanho dos arquivos (inclui log e espaço livre). A soma das tabelas é só o que as tabelas ocupam.

**O log está maior que os dados. O que faço?**
Veja o recovery model mostrado na sugestão. Em FULL, garanta backups de log periódicos e depois, se precisar, faça `DBCC SHRINKFILE` **do log**. Em SIMPLE, procure transação longa (`DBCC OPENTRAN`, `log_reuse_wait_desc`). Nunca faça shrink do arquivo de dados.

**Por que o banco X não aparece em "Top tabelas"?**
Ou ele está OFFLINE / sem acesso para o login (há um aviso amarelo na Visão Geral), ou a coleta falhou (painel vermelho com o motivo).

**O que é bloqueador-raiz?**
A sessão no início da cadeia de bloqueio: bloqueia outras e não está bloqueada. Resolva-a (COMMIT/ROLLBACK na aplicação ou, em último caso, `KILL <id>` com avaliação do impacto) e a cadeia se desfaz.

**O bloqueador aparece "ocioso". O que significa?**
A sessão não está executando nada, mas mantém locks, quase sempre por uma transação aberta esquecida pela aplicação. A query exibida é o último comando que ela enviou.

**O Monitor ao Vivo precisa de varredura?**
Não. Só de servidor e credenciais preenchidos.

**"Já existe uma varredura em andamento". Quem está varrendo?**
Outra pessoa (ou outra aba) usando o mesmo app. Aguarde terminar. A trava é por processo do app.

**"Resultado reaproveitado". Os dados são velhos?**
São de no máximo 20 segundos atrás, com exatamente os mesmos parâmetros.

**A data de "ligado desde" / "último CHECKDB" está no fuso de quem?**
No relógio do SQL Server.

**O CHECKDB aparece "desconhecido".**
A versão do SQL Server é anterior ao 2016 SP2, o banco não está ONLINE, ou a varredura é antiga.

**As senhas ficam salvas?**
Não. Nem no histórico, nem no JSON exportado.

**Posso usar autenticação Windows de outra máquina?**
A autenticação usa a conta de quem **roda o servidor do app**, não a do navegador.

**Posso apagar o `historico.db`?**
Sim, com o app parado. Ele é recriado vazio na próxima execução.

**Onde mudo os limites (1 s, 100.000, 7 dias…)?**
Em `lib/rules.ts` (`RULES`). Depois atualize a [seção 7](#7-regras-de-negócio-tabela-de-referência) deste documento.

---

## 14. Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| "Tempo esgotado ao conectar (15s)" | Servidor inacessível, porta errada, TCP/IP desabilitado, SQL Browser parado | Teste com `host,porta`; habilite TCP/IP no SQL Server Configuration Manager; libere o firewall |
| "Login failed for user" | Usuário/senha errados ou login desabilitado | Confira no SSMS |
| "Failed to connect … Could not connect (sequence)" | Porta fechada | Informe `host,porta` |
| Windows: "Data source name not found" | ODBC Driver 17 ausente | Instale o ODBC Driver 17 for SQL Server |
| Painel "Queries lentas: … VIEW SERVER STATE" | Falta permissão | `GRANT VIEW SERVER STATE TO [login]` |
| Painel "Integridade: … msdb" | Sem leitura em `msdb.dbo.suspect_pages` | Conceda SELECT ou ignore essa parte |
| "Banco 'X': … not able to access" | Login sem usuário no banco | Crie o usuário ou desmarque o banco |
| Aviso "Banco 'X' ignorado … OFFLINE" | Banco fora de ONLINE | Informativo; confira a aba Integridade |
| Gráfico vazio | Menos de 2 varreduras daquele servidor | Faça mais varreduras |
| Tabelas ordenando estranho | Varredura muito antiga (valores como texto) | Faça uma nova varredura |

---

## 15. Glossário

| Termo | Significado |
|---|---|
| **DMV** | Dynamic Management View: visão interna com estatísticas do SQL Server |
| **Plan cache** | Memória onde o SQL Server guarda planos de execução compilados |
| **Lote (batch)** | Conjunto de comandos enviado de uma vez ou corpo de uma procedure |
| **Statement** | Um comando individual dentro do lote |
| **Logical reads** | Páginas de 8 KB lidas (da memória ou do disco) |
| **Seek / Scan / Lookup** | Busca pontual / varredura / busca de colunas complementares num índice |
| **Heap** | Tabela sem índice clusterizado |
| **Índice clusterizado** | Define a ordem física da tabela: é a própria tabela |
| **INCLUDE** | Colunas guardadas no índice sem fazer parte da chave |
| **Bloqueio (blocking)** | Sessão esperando um lock que outra sessão segura |
| **Bloqueador-raiz** | Início da cadeia de bloqueios |
| **Wait type** | Motivo pelo qual uma requisição está esperando |
| **Recovery model** | SIMPLE / FULL / BULK_LOGGED: define como o log é liberado |
| **PAGE_VERIFY CHECKSUM** | Grava um checksum em cada página para detectar corrupção |
| **Suspect pages** | Páginas com erro de I/O registradas em `msdb` |
| **DBCC CHECKDB** | Verificação completa de consistência do banco |
| **Uptime** | Tempo desde o último início do serviço SQL Server |
| **Shrink** | Reduzir o tamanho físico de um arquivo |

---

## 16. Registro de revisão das regras (16/09/2026)

Revisão completa das regras de negócio. O que estava errado e o que mudou:

| # | Área | Problema encontrado | Correção |
|---|---|---|---|
| 1 | Queries lentas | `dm_exec_sql_text.dbid` é NULL para SQL ad-hoc, então **toda query que não era procedure era descartada** | Banco obtido de `dm_exec_plan_attributes('dbid')` |
| 2 | Queries lentas | Mostrava o lote/procedure inteiro, o que repetia a mesma procedure várias vezes | Mostra o comando exato; o lote aparece ao abrir |
| 3 | Queries lentas | Buscava o plano XML (`query_plan`) sem usá-lo | Removido (coleta mais leve) |
| 4 | Queries lentas / Índices ausentes | Filtro de bancos aplicado **depois** do TOP 30: com seleção, vinham menos de 30 ou nenhum | Filtro parametrizado dentro do SQL |
| 5 | Queries lentas | Não havia critério de "lenta": o card contava sempre cerca de 30, "Pico" mostrava a média da query de maior **total**, e o texto dizia "acima do limite" sem limite | Lenta = média ≥ 1 s; card, lombada, vigia e histórico usam esse critério; "maior média" é a maior média real |
| 6 | Queries lentas | As próprias consultas do scanner entravam no ranking | Marcadas e excluídas |
| 7 | Vigia "rodando agora" | Vigiava também queries rápidas e frequentes (alarme constante) | Só vigia queries com média ≥ 1 s |
| 8 | Índices ausentes | DDL inválido: nome com colchetes no meio (`IX_T_[a]_[b]`) e `( , [col])` quando só havia coluna de desigualdade | DDL montado em `buildIndexDdl` com nome limpo e `CREATE NONCLUSTERED INDEX` |
| 9 | Índices ausentes | Tabela sem schema | `schema.tabela` |
| 10 | Índices não usados | **Recomendação invertida**: muitas atualizações e zero leituras virava "Manter" | Muitas atualizações/tamanho = "Remover (alta)"; o risco de restart recente vira "Aguardar" (< 7 dias ligado) |
| 11 | Índices não usados | Incluía índice **clusterizado** (que é a tabela) | Só não clusterizados; exclui também desabilitados, hipotéticos e UNIQUE CONSTRAINT |
| 12 | Índices não usados | Tamanho duplicava linhas em índice particionado | Tamanho somado por índice |
| 13 | Índices não usados | Texto citava um botão "Drop" que não existe | Texto corrigido |
| 14 | Espaço | **Linhas multiplicadas** em tabelas com colunas LOB/(max) (join com `allocation_units`) | Linhas agregadas à parte; join de alocação no formato canônico (hobt/partition) |
| 15 | Espaço | "Log maior que dados" alertava bancos minúsculos e sempre culpava falta de backup de log | Exige log ≥ 1 GB; mensagem conforme o recovery model |
| 16 | Integridade | Prioridade errada: um banco com páginas suspeitas **e** sem CHECKSUM mostrava só "PAGE_VERIFY" | Ordem por gravidade; lista todos os problemas |
| 17 | Integridade | Não verificava CHECKDB | Alerta para nunca executado ou mais de 7 dias |
| 18 | Integridade | Todo problema era "crítico" | Crítico × alerta, com cores distintas |
| 19 | Integridade | Sugeria CHECKDB para qualquer problema | Comando conforme o problema |
| 20 | Bloqueios | Auto-bloqueio (paralelismo) contava como bloqueio | Excluído |
| 21 | Monitor ao vivo | Bloqueador ocioso (transação aberta), o caso mais comum, aparecia sem query | Mostra o último comando e avisa "ocioso" |
| 22 | Monitor ao vivo | Não identificava o início da cadeia | Bloqueador-raiz |
| 23 | Monitor ao vivo / vigia | `setInterval` empilhava requisições com servidor lento | Próxima consulta só após a resposta |
| 24 | Conexões / live | A sessão do próprio scanner aparecia | Excluída (`@@SPID`) |
| 25 | Cards | "Conexões ativas" contava sessões ociosas | "Sessões de usuário" + quantas executando |
| 26 | Varredura | Uma falha (ex.: sem acesso a `msdb`) **abortava todas** as coletas seguintes | Cada coleta isolada |
| 27 | Varredura | Erros só apareciam como contagem num toast | Painel com cada erro na Visão Geral |
| 28 | Varredura | Banco OFFLINE gerava erro | Pulado com aviso |
| 29 | Varredura | Falha total de conexão era gravada no histórico como varredura vazia | Não grava; HTTP 502 |
| 30 | Cache | **Senha fora da chave**: senha errada recebia o resultado da certa por 20 s | Hash da senha na chave; resultados com erro não são cacheados |
| 31 | Conexão | Driver ODBC podia travar para sempre e prender a trava de varredura | Limite rígido de 15 s |
| 32 | Histórico | Gráfico "Evolução do dia" misturava servidores e não era "do dia"; baixava 20 payloads completos | Filtro por servidor, "últimas 20", resumo pré-calculado |
| 33 | Histórico | Comparação usava contagens sempre ≈ 30 e A/B dependia da ordem do clique | Métricas significativas; A = mais antiga; aviso de servidores diferentes; métricas neutras sem cor |
| 34 | Geral | Limites espalhados e duplicados em cada tela | Centralizados em `lib/rules.ts` |
| 35 | README | Dizia não suportar autenticação Windows | Corrigido |
