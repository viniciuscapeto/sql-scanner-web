import type sql from "mssql";
import { getConnection, type ConnParams } from "@/lib/db/connection";
import type { ScanResult } from "@/lib/types";
import { completarChat, type FerramentaLlm, type MensagemLlm } from "./llm";
import { validarSomenteLeitura } from "./sqlSomenteLeitura";

/**
 * Assistente que responde perguntas sobre os bancos da instância conectada. A LLM não vê o
 * banco: ela pede, por ferramenta, a lista de bancos/tabelas, a estrutura de tabelas, uma
 * busca de colunas ou o resultado de um SELECT, e este módulo executa (validado como
 * só-leitura) e devolve.
 *
 * Velocidade: cada rodada é uma chamada à LLM (segundos), enquanto o banco responde em
 * milissegundos. Por isso as ferramentas aceitam várias tabelas de uma vez, as chamadas de
 * uma rodada rodam em paralelo, e o SQL das respostas anteriores volta como contexto — sem
 * isso a LLM redescobre o esquema a cada pergunta de continuação.
 */

/** Teto de linhas que o SQL Server devolve por consulta (SET ROWCOUNT) — protege memória e servidor. */
const LINHAS_MAXIMAS_DA_CONSULTA = 500;
/** Do que voltou, quantas linhas vão para a LLM — cada linha custa token do limite. */
const LINHAS_ENVIADAS_A_LLM = 50;
const TAMANHO_MAXIMO_DO_VALOR = 200;
const TEMPO_LIMITE_CONSULTA_MS = 30_000;
/** Rodadas de ferramenta por pergunta; ao estourar, a LLM é obrigada a responder com o que já tem. */
const RODADAS_MAXIMAS = 10;
const TABELAS_MAXIMAS_NA_LISTA = 300;
const COLUNAS_MAXIMAS_NA_BUSCA = 150;
const TABELAS_MAXIMAS_POR_DESCRICAO = 6;
const LINHAS_POR_SECAO_DA_VARREDURA = 25;
/** Quantas consultas de respostas anteriores voltam como contexto, e com quantos caracteres. */
const CONSULTAS_DE_CONTEXTO = 3;
const TAMANHO_MAXIMO_SQL_DE_CONTEXTO = 600;

export interface ConsultaExecutada {
  banco: string;
  sql: string;
  linhas?: number;
  erro?: string;
}

export interface RespostaDoAssistente {
  resposta: string;
  consultas: ConsultaExecutada[];
}

export interface MensagemDaConversa {
  role: "user" | "assistant";
  content: string;
  consultas?: ConsultaExecutada[];
}

const FERRAMENTAS: FerramentaLlm[] = [
  {
    type: "function",
    function: {
      name: "listar_bancos",
      description: "Lista os bancos de dados online da instância conectada.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "listar_tabelas",
      description:
        "Lista tabelas e views de um banco, com quantidade aproximada de linhas. Use 'filtro' (trecho do nome) para achar tabelas sobre um assunto, ex.: 'demanda', 'usuario', 'pessoa'.",
      parameters: {
        type: "object",
        properties: {
          banco: { type: "string", description: "Nome do banco." },
          filtro: { type: "string", description: "Trecho do nome da tabela (opcional)." },
        },
        required: ["banco"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "descrever_tabelas",
      description: `Mostra colunas, tipos, chave primária e chaves estrangeiras de até ${TABELAS_MAXIMAS_POR_DESCRICAO} tabelas/views de uma vez. Peça todas as candidatas numa chamada só.`,
      parameters: {
        type: "object",
        properties: {
          banco: { type: "string" },
          tabelas: {
            type: "array",
            items: { type: "string" },
            description: "Nomes das tabelas, com ou sem schema (ex.: ['dbo.Demanda', 'dbo.Usuario']).",
          },
        },
        required: ["banco", "tabelas"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "buscar_colunas",
      description:
        "Procura colunas pelo nome em TODAS as tabelas do banco. Use para descobrir onde está um dado ou como ligar tabelas, ex.: filtro 'nome', 'matricula', 'usuario', 'solicitante'.",
      parameters: {
        type: "object",
        properties: {
          banco: { type: "string" },
          filtro: { type: "string", description: "Trecho do nome da coluna." },
        },
        required: ["banco", "filtro"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "executar_consulta",
      description:
        "Executa UM SELECT (T-SQL do SQL Server) em um banco e devolve as linhas. Só leitura: qualquer escrita é recusada. Use TOP, GROUP BY, COUNT e JOIN para trazer só o necessário.",
      parameters: {
        type: "object",
        properties: {
          banco: { type: "string" },
          sql: { type: "string", description: "Um único SELECT ou WITH … SELECT." },
        },
        required: ["banco", "sql"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "resultado_da_varredura",
      description:
        "Lê a última varredura de performance feita na tela (queries lentas, índices, espaço, conexões, integridade, último backup Full/Diferencial/Log de cada banco). Use para perguntas de performance e de backup.",
      parameters: {
        type: "object",
        properties: {
          secao: {
            type: "string",
            enum: ["resumo", "slow_queries", "missing_indexes", "unused_indexes", "db_sizes", "table_space", "connections", "integrity", "backups"],
          },
        },
        required: ["secao"],
      },
    },
  },
];

function promptDoSistema(bancoPadrao: string | undefined, temVarredura: boolean): string {
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return [
    "Você é um assistente que responde perguntas sobre os bancos de um SQL Server, em português do Brasil.",
    `Hoje é ${hoje} (horário de Brasília).`,
    bancoPadrao ? `Se a pergunta não disser o banco, use "${bancoPadrao}".` : "Se a pergunta não disser o banco, descubra com listar_bancos.",
    temVarredura
      ? "Há uma varredura de performance disponível em resultado_da_varredura."
      : "Não há varredura de performance carregada na tela.",
    "",
    "Como trabalhar (seja rápido: cada chamada de ferramenta demora):",
    "1. Nunca invente nome de tabela ou coluna. Se as respostas anteriores já mostram as consultas usadas, reaproveite essas tabelas e colunas sem redescobrir.",
    "2. Para descobrir o esquema, chame várias ferramentas na MESMA rodada (ex.: listar_tabelas com filtro + buscar_colunas) e descreva todas as tabelas candidatas numa única chamada de descrever_tabelas.",
    "3. Para mostrar quem é uma pessoa/usuário a partir de um ID, siga a chave estrangeira (campo 'referencia') ou use buscar_colunas ('nome', 'usuario', 'matricula', 'login') e faça JOIN. Prefira responder com o NOME, não com o ID.",
    "4. NULL significa campo não preenchido, não é uma pessoa nem um valor. Em rankings, deixe os NULL de fora (WHERE coluna IS NOT NULL) e cite à parte quantos registros estão sem o dado.",
    "5. Escreva T-SQL do SQL Server: TOP em vez de LIMIT, DATEADD/EOMONTH para períodos, GROUP BY para contagens.",
    "6. Se a consulta der erro, leia a mensagem, corrija e tente de novo.",
    "7. Se houver mais de uma tabela candidata, escolha a mais provável e diga qual usou.",
    "8. Responda direto, com os números. Para listas, use tabela em markdown. Diga em uma linha de onde veio o dado (banco.tabela).",
    "9. Você só pode ler. Se pedirem para alterar ou apagar dados, explique que o assistente é somente leitura.",
  ].join("\n");
}

/**
 * O SQL usado nas respostas anteriores volta junto do texto delas: é o que permite a uma
 * pergunta de continuação ("e quem é esse id?") partir das tabelas já descobertas.
 */
function mensagemComContexto(m: MensagemDaConversa): MensagemLlm {
  const consultasOk = (m.consultas ?? []).filter((c) => !c.erro).slice(-CONSULTAS_DE_CONTEXTO);
  if (m.role !== "assistant" || consultasOk.length === 0) return { role: m.role, content: m.content };
  const contexto = consultasOk
    .map((c) => `- [${c.banco}] ${c.sql.replace(/\s+/g, " ").slice(0, TAMANHO_MAXIMO_SQL_DE_CONTEXTO)}`)
    .join("\n");
  return { role: "assistant", content: `${m.content}\n\n(Consultas que usei nesta resposta:\n${contexto})` };
}

function valorCurto(valor: unknown): unknown {
  if (valor instanceof Date) return valor.toISOString().replace("T00:00:00.000Z", "");
  if (Buffer.isBuffer(valor)) return `<binário ${valor.length} bytes>`;
  if (typeof valor === "string" && valor.length > TAMANHO_MAXIMO_DO_VALOR) {
    return `${valor.slice(0, TAMANHO_MAXIMO_DO_VALOR)}…`;
  }
  return valor;
}

function linhasCompactas(linhas: Record<string, unknown>[]) {
  return linhas
    .slice(0, LINHAS_ENVIADAS_A_LLM)
    .map((linha) => Object.fromEntries(Object.entries(linha).map(([coluna, valor]) => [coluna, valorCurto(valor)])));
}

/** Cancela a consulta no servidor se passar do tempo — o requestTimeout do pool (120 s) é longo demais para um chat. */
async function consultarComTempoLimite(pool: sql.ConnectionPool, texto: string, parametros: Record<string, string> = {}) {
  const requisicao = pool.request();
  for (const [nome, valor] of Object.entries(parametros)) requisicao.input(nome, valor);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      requisicao.cancel();
      reject(new Error(`A consulta passou de ${TEMPO_LIMITE_CONSULTA_MS / 1000}s e foi cancelada. Filtre mais (período, TOP).`));
    }, TEMPO_LIMITE_CONSULTA_MS);
  });
  return Promise.race([requisicao.query(texto), limite]).finally(() => clearTimeout(timer));
}

/** Uma conexão por banco, reaproveitada durante a pergunta e fechada no fim. */
class ConexoesDaPergunta {
  private pools = new Map<string, Promise<sql.ConnectionPool>>();
  constructor(private conexao: ConnParams) {}

  obter(banco: string) {
    let pool = this.pools.get(banco);
    if (!pool) {
      pool = getConnection({ ...this.conexao, database: banco });
      this.pools.set(banco, pool);
    }
    return pool;
  }

  async fecharTodas() {
    await Promise.all([...this.pools.values()].map((p) => p.then((pool) => pool.close()).catch(() => {})));
  }
}

function nomeDaTabela(texto: string): { schema: string; tabela: string } {
  const partes = texto.replace(/[[\]]/g, "").split(".");
  return partes.length >= 2
    ? { schema: partes[partes.length - 2], tabela: partes[partes.length - 1] }
    : { schema: "dbo", tabela: partes[0] };
}

const SQL_DESCREVER_TABELA = `
SELECT c.name AS coluna, t.name AS tipo, c.max_length, c.is_nullable,
       CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                          WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id AND ic.column_id = c.column_id) THEN 1 ELSE 0 END AS pk,
       (SELECT TOP 1 OBJECT_SCHEMA_NAME(fk.referenced_object_id) + '.' + OBJECT_NAME(fk.referenced_object_id)
                     + '.' + COL_NAME(fk.referenced_object_id, fk.referenced_column_id)
          FROM sys.foreign_key_columns fk WHERE fk.parent_object_id = c.object_id AND fk.parent_column_id = c.column_id) AS referencia
  FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
 WHERE c.object_id = OBJECT_ID(QUOTENAME(@schema) + '.' + QUOTENAME(@tabela))
 ORDER BY c.column_id`;

async function descreverTabelas(pool: sql.ConnectionPool, banco: string, tabelas: string[]) {
  const pedidas = tabelas.slice(0, TABELAS_MAXIMAS_POR_DESCRICAO);
  const descricoes = await Promise.all(
    pedidas.map(async (nome) => {
      const r = await consultarComTempoLimite(pool, SQL_DESCREVER_TABELA, nomeDaTabela(nome));
      return [nome, r.recordset.length ? r.recordset : { erro: `Não encontrada em ${banco}. Use listar_tabelas.` }] as const;
    })
  );
  return Object.fromEntries(descricoes);
}

function secaoDaVarredura(varredura: ScanResult | null, secao: string): unknown {
  if (!varredura) return { erro: "Nenhuma varredura carregada. Peça ao usuário para rodar 'Iniciar varredura'." };
  if (secao === "resumo") {
    return {
      varrido_em: varredura.scanned_at,
      servidor: varredura.server,
      queries_lentas: varredura.slow_queries.length,
      indices_ausentes: varredura.missing_indexes.length,
      indices_nao_usados: varredura.unused_indexes.length,
      bancos: varredura.db_sizes,
      erros: varredura.errors,
    };
  }
  if (secao === "table_space") {
    return Object.fromEntries(
      Object.entries(varredura.table_space).map(([banco, linhas]) => [banco, linhas.slice(0, LINHAS_POR_SECAO_DA_VARREDURA)])
    );
  }
  const linhas = (varredura as unknown as Record<string, unknown>)[secao];
  if (!Array.isArray(linhas)) return { erro: `Seção desconhecida: ${secao}` };
  return linhasCompactas(linhas.slice(0, LINHAS_POR_SECAO_DA_VARREDURA));
}

type Argumentos = Record<string, unknown>;

function texto(argumentos: Argumentos, chave: string): string {
  const valor = argumentos[chave];
  return typeof valor === "string" ? valor : "";
}

async function executarFerramenta(
  nome: string,
  argumentos: Argumentos,
  conexoes: ConexoesDaPergunta,
  varredura: ScanResult | null,
  consultas: ConsultaExecutada[]
): Promise<unknown> {
  const banco = texto(argumentos, "banco");
  switch (nome) {
    case "listar_bancos": {
      const pool = await conexoes.obter("master");
      const r = await consultarComTempoLimite(
        pool,
        "SELECT name FROM sys.databases WHERE state_desc = 'ONLINE' AND database_id > 4 ORDER BY name"
      );
      return r.recordset.map((l) => l.name);
    }
    case "listar_tabelas": {
      const pool = await conexoes.obter(banco);
      const r = await consultarComTempoLimite(
        pool,
        `SELECT TOP (${TABELAS_MAXIMAS_NA_LISTA}) s.name + '.' + o.name AS tabela, o.type_desc AS tipo,
                (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = o.object_id AND p.index_id IN (0,1)) AS linhas
           FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id
          WHERE o.type IN ('U','V') AND o.is_ms_shipped = 0 AND (@filtro = '' OR o.name LIKE '%' + @filtro + '%')
          ORDER BY linhas DESC`,
        { filtro: texto(argumentos, "filtro") }
      );
      return r.recordset;
    }
    case "descrever_tabelas":
    // Nome antigo, singular — a LLM às vezes ainda pede assim.
    case "descrever_tabela": {
      const lista = Array.isArray(argumentos.tabelas)
        ? argumentos.tabelas.filter((t): t is string => typeof t === "string")
        : [texto(argumentos, "tabela")].filter(Boolean);
      if (!lista.length) return { erro: "Informe 'tabelas'." };
      return descreverTabelas(await conexoes.obter(banco), banco, lista);
    }
    case "buscar_colunas": {
      const pool = await conexoes.obter(banco);
      const r = await consultarComTempoLimite(
        pool,
        `SELECT TOP (${COLUNAS_MAXIMAS_NA_BUSCA}) OBJECT_SCHEMA_NAME(c.object_id) + '.' + OBJECT_NAME(c.object_id) AS tabela,
                c.name AS coluna, t.name AS tipo
           FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
           JOIN sys.objects o ON o.object_id = c.object_id
          WHERE o.type IN ('U','V') AND o.is_ms_shipped = 0 AND c.name LIKE '%' + @filtro + '%'
          ORDER BY tabela, c.column_id`,
        { filtro: texto(argumentos, "filtro") }
      );
      return r.recordset;
    }
    case "executar_consulta": {
      const sqlPedido = texto(argumentos, "sql");
      const validacao = validarSomenteLeitura(sqlPedido);
      if (!validacao.ok) {
        consultas.push({ banco, sql: sqlPedido, erro: validacao.motivo });
        return { erro: validacao.motivo };
      }
      const registro: ConsultaExecutada = { banco, sql: validacao.sql };
      consultas.push(registro);
      try {
        const pool = await conexoes.obter(banco);
        // READ UNCOMMITTED: o assistente nunca deve segurar lock num servidor de produção.
        const r = await consultarComTempoLimite(
          pool,
          `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; SET ROWCOUNT ${LINHAS_MAXIMAS_DA_CONSULTA};\n${validacao.sql}`
        );
        registro.linhas = r.recordset.length;
        return {
          total_de_linhas: r.recordset.length,
          linhas: linhasCompactas(r.recordset),
          aviso:
            r.recordset.length > LINHAS_ENVIADAS_A_LLM
              ? `Mostrando só ${LINHAS_ENVIADAS_A_LLM} de ${r.recordset.length} linhas — use GROUP BY/COUNT/TOP.`
              : undefined,
        };
      } catch (e) {
        registro.erro = (e as Error).message;
        throw e;
      }
    }
    case "resultado_da_varredura":
      return secaoDaVarredura(varredura, texto(argumentos, "secao"));
    default:
      return { erro: `Ferramenta desconhecida: ${nome}` };
  }
}

function lerArgumentos(textoJson: string): Argumentos {
  try {
    const valor = JSON.parse(textoJson || "{}");
    return valor && typeof valor === "object" ? valor : {};
  } catch {
    return {};
  }
}

export async function perguntarAoAssistente(params: {
  conexao: ConnParams;
  conversa: MensagemDaConversa[];
  bancoPadrao?: string;
  varredura: ScanResult | null;
}): Promise<RespostaDoAssistente> {
  const consultas: ConsultaExecutada[] = [];
  const conexoes = new ConexoesDaPergunta(params.conexao);
  const mensagens: MensagemLlm[] = [
    { role: "system", content: promptDoSistema(params.bancoPadrao, !!params.varredura) },
    ...params.conversa.map(mensagemComContexto),
  ];

  try {
    for (let rodada = 0; rodada < RODADAS_MAXIMAS; rodada++) {
      const resposta = await completarChat(mensagens, FERRAMENTAS);
      mensagens.push(resposta);
      if (!resposta.tool_calls) return { resposta: resposta.content, consultas };

      // Chamadas da mesma rodada são independentes entre si: rodam juntas.
      const resultados = await Promise.all(
        resposta.tool_calls.map(async (chamada) => {
          try {
            return await executarFerramenta(
              chamada.function.name,
              lerArgumentos(chamada.function.arguments),
              conexoes,
              params.varredura,
              consultas
            );
          } catch (e) {
            // O erro volta para a LLM, que costuma corrigir o SQL sozinha na próxima rodada.
            return { erro: (e as Error).message };
          }
        })
      );
      resposta.tool_calls.forEach((chamada, i) =>
        mensagens.push({
          role: "tool",
          tool_call_id: chamada.id,
          name: chamada.function.name,
          content: JSON.stringify(resultados[i]),
        })
      );
    }

    // Estourou as rodadas: em vez de desistir, pede a melhor resposta com o que já foi apurado.
    mensagens.push({
      role: "user",
      content:
        "Você atingiu o limite de consultas. Sem chamar ferramentas, responda agora com o que já descobriu e diga o que faltou confirmar.",
    });
    const final = await completarChat(mensagens, []);
    return { resposta: final.content || "Não consegui concluir. Tente perguntar dizendo o banco e a tabela.", consultas };
  } finally {
    await conexoes.fecharTodas();
  }
}
