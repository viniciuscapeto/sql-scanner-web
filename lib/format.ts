export function safeFloat(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Colunas BIGINT do SQL Server (execution_count, user_seeks/scans/updates, row_count etc.)
 * chegam do driver `tedious` como *string*, não `number` — ele serializa todo INT8 com
 * `.toString()` pra não perder precisão acima de Number.MAX_SAFE_INTEGER. Sem esse cast, o
 * valor segue como string até a tabela: `DataTable` só ordena numericamente quando os dois
 * lados são `typeof "number"`, senão cai pra comparação alfabética ("10.000" < "9.000"),
 * e é exatamente isso que fazia essas colunas ordenarem "embaralhadas". Aqui a perda de
 * precisão não é um risco real: nenhuma dessas contagens chega perto de 2^53.
 */
export function safeInt(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/**
 * Formata um número com casas decimais fixas (padrão 2), pt-BR.
 * `safeFloat` já arredonda em até 2 casas no back-end, mas `toLocaleString` sozinho
 * omite os zeros à direita (45 vira "45", 45.10 vira "45,1") — o que faz colunas como
 * "Score" mostrarem ora 1, ora 2 casas dependendo do valor. Isso força sempre o mesmo
 * número de casas, então a coluna fica alinhada e comparável visualmente.
 */
export function fmtDec(n: number, decimals = 2): string {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Normaliza espaços em branco de um texto de query para comparação. */
export function normalizeSql(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Parseia "dd/mm/yyyy HH:MM:SS" (formato salvo por scanned_at) para Date. */
export function parseBRDateTime(s: string): Date | null {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, dd, mm, yyyy, HH, MM, SS] = m;
  return new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(HH), Number(MM), Number(SS));
}
