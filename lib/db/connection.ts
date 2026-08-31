import sql from "mssql";

export interface ConnParams {
  server: string;
  user: string;
  password: string;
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

export function getConnection(params: ConnParams): Promise<sql.ConnectionPool> {
  const { server, user, password, database = "master" } = params;
  const { host, port, instanceName } = parseServer(server);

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
  return new sql.ConnectionPool(config).connect();
}
