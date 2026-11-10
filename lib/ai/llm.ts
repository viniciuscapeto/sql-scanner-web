import http from "node:http";

/**
 * Cliente mínimo para APIs de chat no formato OpenAI (`/chat/completions` com `tools`).
 * Todos os provedores abaixo falam esse mesmo formato, então trocar de provedor é só trocar
 * URL, chave e modelo — escolhidos por variável de ambiente (`LLM_PROVIDER`).
 *
 * O firewall da rede corporativa (Fortinet) decide quem funciona: Groq é recusado no
 * CONNECT, e o GitHub Models é interceptado (devolve "200 OK" em texto puro no lugar da
 * resposta). O padrão é o Cohere: passa pela rede e tem chave gratuita sem cartão (Mistral e
 * Cerebras também passam, mas pedem pagamento para gerar a chave). Ver docs/DOCUMENTACAO.md §6.10.
 */

export interface MensagemLlm {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ChamadaDeFerramenta[];
  tool_call_id?: string;
  name?: string;
}

export interface ChamadaDeFerramenta {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface FerramentaLlm {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

interface Provedor {
  nome: string;
  url: string;
  chave: string | undefined;
  variavelDaChave: string;
  modelo: string;
}

const PROVEDORES: Record<string, () => Provedor> = {
  mistral: () => ({
    nome: "Mistral",
    url: "https://api.mistral.ai/v1/chat/completions",
    chave: process.env.MISTRAL_API_KEY,
    variavelDaChave: "MISTRAL_API_KEY",
    modelo: process.env.LLM_MODEL || "mistral-large-latest",
  }),
  cerebras: () => ({
    nome: "Cerebras",
    url: "https://api.cerebras.ai/v1/chat/completions",
    chave: process.env.CEREBRAS_API_KEY,
    variavelDaChave: "CEREBRAS_API_KEY",
    modelo: process.env.LLM_MODEL || "gpt-oss-120b",
  }),
  sambanova: () => ({
    nome: "SambaNova",
    url: "https://api.sambanova.ai/v1/chat/completions",
    chave: process.env.SAMBANOVA_API_KEY,
    variavelDaChave: "SAMBANOVA_API_KEY",
    modelo: process.env.LLM_MODEL || "gpt-oss-120b",
  }),
  cohere: () => ({
    nome: "Cohere",
    // Endpoint de compatibilidade com o formato OpenAI, incluindo tools.
    url: "https://api.cohere.com/compatibility/v1/chat/completions",
    chave: process.env.COHERE_API_KEY,
    variavelDaChave: "COHERE_API_KEY",
    modelo: process.env.LLM_MODEL || "command-a-plus-05-2026",
  }),
  github: () => ({
    nome: "GitHub Models",
    url: "https://models.github.ai/inference/chat/completions",
    chave: process.env.GITHUB_TOKEN,
    variavelDaChave: "GITHUB_TOKEN",
    modelo: process.env.LLM_MODEL || "openai/gpt-4o-mini",
  }),
};

export class LlmConfigError extends Error {}

export function provedorAtual(): Provedor {
  const id = (process.env.LLM_PROVIDER || "cohere").toLowerCase();
  const fabrica = PROVEDORES[id];
  if (!fabrica) {
    throw new LlmConfigError(`LLM_PROVIDER "${id}" desconhecido. Use: ${Object.keys(PROVEDORES).join(", ")}.`);
  }
  const provedor = fabrica();
  if (!provedor.chave) {
    throw new LlmConfigError(
      `Falta a chave do ${provedor.nome}: defina ${provedor.variavelDaChave} no arquivo .env.local e reinicie o servidor.`
    );
  }
  return provedor;
}

/**
 * O fetch do Node ignora HTTP(S)_PROXY por padrão, e na rede corporativa a saída para a
 * internet só existe pelo proxy. Ativamos o proxy do ambiente uma vez, mantendo localhost
 * fora dele (o proxy responde 403 até para endereço local). Conexões com o SQL Server são
 * TCP puro e não passam por aqui.
 */
let proxyConfigurado = false;
function configurarProxy() {
  if (proxyConfigurado) return;
  proxyConfigurado = true;
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!proxy) return;
  const semProxy = [process.env.NO_PROXY || process.env.no_proxy, "localhost", "127.0.0.1", "::1"]
    .filter(Boolean)
    .join(",");
  // Existe desde o Node 24.5; o @types/node do projeto (20) ainda não declara.
  const comProxy = http as typeof http & { setGlobalProxyFromEnv?: (env: Record<string, string>) => void };
  comProxy.setGlobalProxyFromEnv?.({ HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: semProxy });
}

const TEMPO_LIMITE_LLM_MS = 60_000;

export async function completarChat(
  mensagens: MensagemLlm[],
  /**
   * Lista vazia força resposta em texto (usado quando acabam as rodadas). Não usamos
   * `tool_choice` para isso: o Cohere command-a-plus recusa o parâmetro com 400.
   */
  ferramentas: FerramentaLlm[]
): Promise<MensagemLlm> {
  configurarProxy();
  const provedor = provedorAtual();

  const resposta = await fetch(provedor.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${provedor.chave}` },
    body: JSON.stringify({
      model: provedor.modelo,
      messages: mensagens,
      ...(ferramentas.length ? { tools: ferramentas } : {}),
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(TEMPO_LIMITE_LLM_MS),
  });

  if (resposta.status === 429) {
    throw new Error(`Limite de uso do ${provedor.nome} atingido. Espere um pouco e pergunte de novo.`);
  }
  if (resposta.status === 401 || resposta.status === 403) {
    throw new Error(`O ${provedor.nome} recusou a chave (${resposta.status}). Confira ${provedor.variavelDaChave} no .env.local.`);
  }
  if (!resposta.ok) {
    const detalhe = (await resposta.text()).slice(0, 300);
    throw new Error(`O ${provedor.nome} respondeu ${resposta.status}: ${detalhe}`);
  }

  // Proxy que intercepta devolve 200 com texto puro — erro claro em vez de "JSON inválido".
  if (!resposta.headers.get("content-type")?.includes("json")) {
    throw new Error(
      `A resposta não veio do ${provedor.nome}: a rede (proxy/firewall) interceptou a chamada. Use outro provedor (LLM_PROVIDER).`
    );
  }
  const corpo = await resposta.json();
  const mensagem = corpo.choices?.[0]?.message;
  if (!mensagem) throw new Error(`Resposta vazia do ${provedor.nome}.`);
  return {
    role: "assistant",
    content: typeof mensagem.content === "string" ? mensagem.content : "",
    tool_calls: mensagem.tool_calls?.length ? mensagem.tool_calls : undefined,
  };
}
