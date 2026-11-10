import sql from "mssql";
// Driver nativo (ODBC) — só ele consegue autenticação Windows integrada de verdade
// (SSPI), pegando o usuário do Windows já logado na máquina sem pedir senha. O
// driver puro-JS (tedious, usado no import acima) nunca teve suporte a isso: o
// máximo que oferece é NTLM, que ainda exige domínio/usuário/senha explícitos.
import sqlWin from "mssql/msnodesqlv8";

export type AuthMode = "sql" | "windows";

export interface ConnParams {
  server: string;
  authMode?: AuthMode;
  user?: string;
  password?: string;
  database?: string;
}

interface ParsedServer {
  host: string;
  port?: number;
  instanceName?: string;
}

/**
 * O campo "server" no app original aceita o mesmo formato do pyodbc:
 * "host", "host,port", "host\\instancia" ou "host\\instancia,port".
 * Quando a porta é informada, ela prevalece sobre o nome da instância
 * (evita depender do SQL Browser, igual ao comportamento anterior).
 */
function parseServer(raw: string): ParsedServer {
  let rest = raw.trim();
  let port: number | undefined;

  const commaIdx = rest.indexOf(",");
  if (commaIdx !== -1) {
    port = parseInt(rest.slice(commaIdx + 1), 10);
    rest = rest.slice(0, commaIdx);
  }

  let instanceName: string | undefined;
  const backslashIdx = rest.indexOf("\\");
  if (backslashIdx !== -1) {
    instanceName = rest.slice(backslashIdx + 1);
    rest = rest.slice(0, backslashIdx);
  }

  return { host: rest, port, instanceName };
}

/**
 * `pool.request()` resolve a classe Request pelo driver GLOBAL da lib mssql
 * (`shared.driver.Request` em lib/base/connection-pool.js), e não pelo driver
 * do próprio pool. Cada entry point sobrescreve esse global ao ser importado:
 * "mssql" aponta pro Request do tedious, "mssql/msnodesqlv8" pro Request do
 * ODBC. Como este arquivo importa os dois, o último import (msnodesqlv8) vence
 * e um pool tedious — o caminho de autenticação SQL — passaria a criar Request
 * de ODBC. O sintoma não é erro: a query simplesmente nunca é enviada, fica
 * pendurada pra sempre e nem o requestTimeout dispara (o timer só começa a
 * contar quando o request é despachado). Amarrar o request() do pool à classe
 * do driver que realmente o criou elimina a colisão, sem depender de ordem de
 * import nem mexer em cada chamada.
 */
type DriverModule = { Request: new (parent: sql.ConnectionPool) => sql.Request };

function bindRequest(pool: sql.ConnectionPool, driver: DriverModule): sql.ConnectionPool {
  pool.request = () => new driver.Request(pool);
  return pool;
}

const CONNECT_HARD_TIMEOUT_MS = 15_000;

// O driver ODBC ignora connectionTimeout em alguns cenários (ex.: instância sem TCP
// habilitado) e o connect() nunca resolve — o que deixaria a trava de varredura presa.
function connectWithTimeout(pool: sql.ConnectionPool): Promise<sql.ConnectionPool> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      pool.close().catch(() => {});
      reject(new Error(`Tempo esgotado ao conectar (${CONNECT_HARD_TIMEOUT_MS / 1000}s). Verifique servidor, porta e se o TCP/IP está habilitado na instância.`));
    }, CONNECT_HARD_TIMEOUT_MS);
  });
  return Promise.race([pool.connect(), timeout]).finally(() => clearTimeout(timer));
}

export function getConnection(params: ConnParams): Promise<sql.ConnectionPool> {
  const { server, user, password, database = "master", authMode = "sql" } = params;
  const { host, port, instanceName } = parseServer(server);

  if (authMode === "windows") {
    const config: sql.config = {
      server: host,
      database,
      port: port ?? 1433,
      // O driver nativo, sem essa linha, tenta "SQL Server Native Client 11.0" no
      // Windows — descontinuado há anos e ausente na maioria das máquinas atuais
      // (só ficam o "ODBC Driver 17/18 for SQL Server", instalados junto do SSMS
      // e das ferramentas de cliente do SQL Server). 17 em vez de 18 porque o 18
      // valida certificado TLS por padrão, e este app já roda com
      // `encrypt: false` — o mesmo comportamento relaxado do fluxo SQL auth logo
      // abaixo.
      driver: "ODBC Driver 17 for SQL Server",
      options: {
        encrypt: false,
        instanceName: !port ? instanceName : undefined,
        // Autenticação integrada: o driver negocia via SSPI com o usuário do
        // Windows que já está rodando este processo — não passamos user/password.
        trustedConnection: true,
      },
      connectionTimeout: 10000,
      requestTimeout: 120000,
    };
    return connectWithTimeout(new sqlWin.ConnectionPool(config)).then((pool: sql.ConnectionPool) => bindRequest(pool, sqlWin as unknown as DriverModule));
  }

  const config: sql.config = {
    server: host,
    database,
    user,
    password,
    port: port ?? 1433,
    options: {
      // O app original (pyodbc/ODBC Driver 17) não força TLS por padrão;
      // manter o mesmo comportamento aqui.
      encrypt: false,
      trustServerCertificate: true,
      instanceName: !port ? instanceName : undefined,
    },
    connectionTimeout: 10000,
    requestTimeout: 120000,
  };
  // Pool dedicado (não o singleton global) — o scan abre várias conexões em
  // paralelo/sequência (uma por banco) e cada uma é fechada logo em seguida.
  return connectWithTimeout(new sql.ConnectionPool(config)).then((pool) =>
    bindRequest(pool, sql as unknown as DriverModule)
  );
}
