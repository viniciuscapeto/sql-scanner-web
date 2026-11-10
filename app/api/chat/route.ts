import { NextRequest, NextResponse } from "next/server";
import { perguntarAoAssistente, type MensagemDaConversa } from "@/lib/ai/assistente";
import { LlmConfigError } from "@/lib/ai/llm";

/** Só as últimas mensagens vão para a LLM — o histórico inteiro estouraria o limite de tokens. */
const MENSAGENS_DE_CONTEXTO = 10;

function consultasValidas(valor: unknown): MensagemDaConversa["consultas"] {
  if (!Array.isArray(valor)) return undefined;
  return valor
    .filter((c) => !!c && typeof c.banco === "string" && typeof c.sql === "string")
    .map((c) => ({ banco: c.banco, sql: c.sql, erro: typeof c.erro === "string" ? c.erro : undefined }));
}

function conversaValida(valor: unknown): MensagemDaConversa[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .filter(
      (m) =>
        !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim() !== ""
    )
    .slice(-MENSAGENS_DE_CONTEXTO)
    .map((m) => ({ role: m.role, content: m.content, consultas: consultasValidas(m.consultas) }));
}

export async function POST(req: NextRequest) {
  const d = await req.json();
  if (!d.server || typeof d.server !== "string") {
    return NextResponse.json({ ok: false, error: "Conecte a um servidor antes de perguntar." }, { status: 400 });
  }
  const conversa = conversaValida(d.messages);
  if (conversa.at(-1)?.role !== "user") {
    return NextResponse.json({ ok: false, error: "Escreva uma pergunta." }, { status: 400 });
  }

  try {
    const resultado = await perguntarAoAssistente({
      conexao: { server: d.server, authMode: d.authMode, user: d.user, password: d.password },
      conversa,
      bancoPadrao: typeof d.database === "string" && d.database ? d.database : undefined,
      varredura: d.scan ?? null,
    });
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    const status = e instanceof LlmConfigError ? 503 : 502;
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status });
  }
}
