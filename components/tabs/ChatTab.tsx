"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, Trash2, User, Database, AlertTriangle } from "lucide-react";
import MarkdownSimples from "@/components/MarkdownSimples";
import type { ConnFormValues, ScanResult } from "@/lib/types";

interface ConsultaExecutada {
  banco: string;
  sql: string;
  linhas?: number;
  erro?: string;
}

interface MensagemDoChat {
  id: number;
  role: "user" | "assistant";
  content: string;
  consultas?: ConsultaExecutada[];
  erro?: boolean;
}

const SUGESTOES = [
  "Quantas demandas tiveram no mês passado?",
  "Quem foi que abriu mais demandas este ano?",
  "Quais foram as últimas 5 demandas?",
  "Quais as tabelas que mais ocupam espaço?",
];

let proximoId = 1;

export default function ChatTab({
  conn,
  databases,
  result,
}: {
  conn: ConnFormValues;
  databases: string[];
  result: ScanResult | null;
}) {
  const [mensagens, setMensagens] = useState<MensagemDoChat[]>([]);
  const [texto, setTexto] = useState("");
  const [banco, setBanco] = useState("");
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);

  const conectado = databases.length > 0;

  const [segundosEsperando, setSegundosEsperando] = useState(0);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [mensagens, enviando]);

  // Cronômetro da espera: uma pergunta pode levar várias rodadas, e sem ele parece travado.
  useEffect(() => {
    if (!enviando) return;
    const inicio = Date.now();
    const timer = setInterval(() => setSegundosEsperando(Math.floor((Date.now() - inicio) / 1000)), 1000);
    return () => {
      clearInterval(timer);
      setSegundosEsperando(0);
    };
  }, [enviando]);

  async function enviar(pergunta: string) {
    const conteudo = pergunta.trim();
    if (!conteudo || enviando) return;
    const pedido: MensagemDoChat = { id: proximoId++, role: "user", content: conteudo };
    // Mensagens de erro não voltam como contexto — a LLM leria "falhou" como se fosse resposta dela.
    const historico = [...mensagens.filter((m) => !m.erro), pedido];
    setMensagens((atual) => [...atual, pedido]);
    setTexto("");
    setEnviando(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...conn,
          database: banco,
          scan: result,
          // O SQL das respostas anteriores vai junto: é o que deixa a pergunta seguinte partir das tabelas já achadas.
          messages: historico.map((m) => ({ role: m.role, content: m.content, consultas: m.consultas })),
        }),
      });
      const data = await res.json();
      setMensagens((atual) => [
        ...atual,
        data.ok
          ? { id: proximoId++, role: "assistant", content: data.resposta || "(sem resposta)", consultas: data.consultas }
          : { id: proximoId++, role: "assistant", content: data.error, erro: true },
      ]);
    } catch (e) {
      setMensagens((atual) => [
        ...atual,
        { id: proximoId++, role: "assistant", content: `Erro de rede: ${(e as Error).message}`, erro: true },
      ]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Bot size={16} />
            <span className="font-display text-lg font-bold uppercase tracking-wide">Pergunte ao banco</span>
          </div>
          <p className="text-xs text-muted">
            Pergunte em português — o assistente descobre as tabelas, monta o SELECT e responde. Só leitura.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <Database size={13} />
            <select
              value={banco}
              onChange={(e) => setBanco(e.target.value)}
              disabled={!conectado}
              aria-label="Banco padrão das perguntas"
              className="rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-[13px] text-fg outline-none focus:border-accent disabled:opacity-40"
            >
              <option value="">Qualquer banco</option>
              {databases.map((db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => setMensagens([])}
            disabled={mensagens.length === 0 || enviando}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={13} /> Limpar conversa
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-md border border-border bg-panel p-3">
        {!conectado && (
          <div className="m-auto max-w-sm text-center text-sm text-muted">
            Conecte a um servidor no painel <strong className="text-fg">Conexão</strong> para começar a perguntar.
          </div>
        )}

        {conectado && mensagens.length === 0 && (
          <div className="m-auto flex max-w-lg flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted">Experimente perguntar:</p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  onClick={() => enviar(s)}
                  className="rounded-full border border-border bg-bg px-3 py-1.5 text-xs text-fg hover:border-accent hover:text-accent"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {mensagens.map((m) => (
          <div key={m.id} className={`flex gap-2 ${m.role === "user" ? "flex-row-reverse" : ""}`}>
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                m.role === "user" ? "bg-accent text-white" : m.erro ? "bg-critical/15 text-critical" : "bg-panel-2 text-accent"
              }`}
            >
              {m.role === "user" ? <User size={14} /> : m.erro ? <AlertTriangle size={14} /> : <Bot size={14} />}
            </span>
            <div
              className={`flex min-w-0 max-w-[85%] flex-col gap-2 rounded-lg px-3 py-2 ${
                m.role === "user"
                  ? "bg-accent/10 text-fg"
                  : m.erro
                    ? "border border-critical/40 bg-critical/5 text-fg"
                    : "border border-border bg-bg"
              }`}
            >
              {m.role === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <MarkdownSimples texto={m.content} />}
              {!!m.consultas?.length && (
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer select-none hover:text-fg">
                    {m.consultas.length} consulta(s) executada(s)
                  </summary>
                  <div className="mt-2 flex flex-col gap-2">
                    {m.consultas.map((c, i) => (
                      <div key={i} className="rounded-md border border-border bg-panel p-2">
                        <div className="mb-1 font-mono text-[11px]">
                          {c.banco} ·{" "}
                          {c.erro ? <span className="text-critical">erro: {c.erro}</span> : `${c.linhas ?? 0} linha(s)`}
                        </div>
                        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[12px] text-fg">{c.sql}</pre>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        ))}

        {enviando && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Loader2 size={14} className="animate-spin" /> Consultando o banco… {segundosEsperando > 0 && `${segundosEsperando}s`}
          </div>
        )}
        <div ref={fimRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        className="flex items-end gap-2"
      >
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviar(texto);
            }
          }}
          disabled={!conectado}
          rows={2}
          placeholder={conectado ? "Escreva sua pergunta (Enter envia, Shift+Enter quebra linha)" : "Conecte a um servidor primeiro"}
          aria-label="Pergunta"
          className="min-h-[44px] flex-1 resize-none rounded-md border border-border bg-bg px-3 py-2 text-sm text-fg outline-none focus:border-accent disabled:opacity-40"
        />
        <button
          type="submit"
          disabled={!conectado || enviando || !texto.trim()}
          aria-label="Enviar pergunta"
          className="flex h-[44px] items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-white shadow-sm hover:opacity-90 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={15} /> Enviar
        </button>
      </form>
      <p className="text-[11px] text-muted">
        A pergunta, os nomes das tabelas e até 50 linhas de cada resultado são enviados ao provedor da LLM. Use um
        login só-leitura.
      </p>
    </div>
  );
}
