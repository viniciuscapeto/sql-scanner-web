/**
 * Barreira entre o SQL que a LLM escreve e o servidor de produção. A LLM erra e pode ser
 * induzida pela própria pergunta ("apaga os testes da tabela X"), então nada que ela gere
 * roda sem passar por aqui. A regra é de lista branca: só um único SELECT (ou WITH … SELECT)
 * passa; qualquer palavra que escreva, mude permissão, chame código ou saia do servidor
 * derruba a consulta inteira.
 *
 * Isso NÃO substitui um login só-leitura (db_datareader) — é a segunda linha de defesa,
 * não a primeira. Ver docs/DOCUMENTACAO.md, seção "Assistente (LLM)".
 */

const PALAVRAS_PROIBIDAS = [
  "INSERT", "UPDATE", "DELETE", "MERGE", "TRUNCATE", "DROP", "ALTER", "CREATE",
  "EXEC", "EXECUTE", "GRANT", "REVOKE", "DENY", "BACKUP", "RESTORE", "DBCC",
  "SHUTDOWN", "KILL", "INTO", "OPENROWSET", "OPENQUERY", "OPENDATASOURCE",
  "OPENXML", "BULK", "WAITFOR", "USE", "SET", "DECLARE", "RECONFIGURE",
  "CHECKPOINT", "COMMIT", "ROLLBACK", "BEGIN", "SAVE", "DISABLE", "ENABLE",
];

// xp_cmdshell, sp_configure e afins: procedures de sistema nunca têm motivo de aparecer num SELECT.
const PREFIXOS_PROIBIDOS = /\b(xp_|sp_)\w*/i;

/** Remove comentários e literais de texto, para que palavras dentro deles não confundam a checagem. */
function semComentariosNemTexto(sqlTexto: string): string {
  return sqlTexto
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/N?'(?:[^']|'')*'/g, "''");
}

export type ResultadoValidacao = { ok: true; sql: string } | { ok: false; motivo: string };

export function validarSomenteLeitura(sqlTexto: string): ResultadoValidacao {
  const original = sqlTexto.trim().replace(/;\s*$/, "");
  if (!original) return { ok: false, motivo: "Consulta vazia." };

  const limpo = semComentariosNemTexto(original).trim();
  if (limpo.includes(";")) {
    return { ok: false, motivo: "Só uma instrução por vez — remova o ';' do meio da consulta." };
  }
  if (!/^(SELECT|WITH)\b/i.test(limpo)) {
    return { ok: false, motivo: "Só consultas SELECT (ou WITH … SELECT) são permitidas." };
  }

  const maiusculo = limpo.toUpperCase();
  const proibida = PALAVRAS_PROIBIDAS.find((p) => new RegExp(`\\b${p}\\b`).test(maiusculo));
  if (proibida) {
    return { ok: false, motivo: `A palavra ${proibida} não é permitida — o assistente só lê dados.` };
  }
  if (PREFIXOS_PROIBIDOS.test(limpo)) {
    return { ok: false, motivo: "Procedures de sistema (xp_/sp_) não são permitidas." };
  }
  return { ok: true, sql: original };
}
