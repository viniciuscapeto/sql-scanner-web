import type { ReactNode } from "react";

/**
 * Renderiza o subconjunto de markdown que o assistente usa (parágrafo, lista, tabela,
 * **negrito**, `código` e bloco ```sql```). Uma biblioteca de markdown inteira seria
 * dependência a mais — e um pacote novo exige rede no ambiente de deploy — para um texto
 * que nós mesmos pedimos no prompt.
 */

function emLinha(texto: string): ReactNode[] {
  return texto.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((parte, i) => {
    if (parte.startsWith("**") && parte.endsWith("**")) return <strong key={i}>{parte.slice(2, -2)}</strong>;
    if (parte.startsWith("`") && parte.endsWith("`")) {
      return (
        <code key={i} className="rounded bg-bg px-1 font-mono text-[12px]">
          {parte.slice(1, -1)}
        </code>
      );
    }
    return parte;
  });
}

function celulas(linha: string): string[] {
  return linha.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

const SEPARADOR_DE_TABELA = /^\s*\|?\s*:?-{2,}/;

export default function MarkdownSimples({ texto }: { texto: string }) {
  const linhas = texto.replace(/\r/g, "").split("\n");
  const blocos: ReactNode[] = [];
  let i = 0;

  while (i < linhas.length) {
    const linha = linhas[i];

    if (linha.trim().startsWith("```")) {
      const codigo: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i].trim().startsWith("```")) codigo.push(linhas[i++]);
      i++;
      blocos.push(
        <pre key={blocos.length} className="overflow-x-auto rounded-md bg-bg p-2 font-mono text-[12px]">
          {codigo.join("\n")}
        </pre>
      );
      continue;
    }

    if (linha.trim().startsWith("|") && SEPARADOR_DE_TABELA.test(linhas[i + 1] ?? "")) {
      const cabecalho = celulas(linha);
      i += 2;
      const corpo: string[][] = [];
      while (i < linhas.length && linhas[i].trim().startsWith("|")) corpo.push(celulas(linhas[i++]));
      blocos.push(
        <div key={blocos.length} className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-panel-2 text-left text-xs text-muted">
              <tr>
                {cabecalho.map((c, j) => (
                  <th key={j} className="px-2 py-1.5 font-semibold">
                    {emLinha(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {corpo.map((l, j) => (
                <tr key={j} className="border-t border-border">
                  {l.map((c, k) => (
                    <td key={k} className="px-2 py-1.5">
                      {emLinha(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(linha)) {
      const itens: string[] = [];
      const ordenada = /^\s*\d+\./.test(linha);
      while (i < linhas.length && /^\s*([-*]|\d+\.)\s+/.test(linhas[i])) {
        itens.push(linhas[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
      }
      const Lista = ordenada ? "ol" : "ul";
      blocos.push(
        <Lista key={blocos.length} className={`ml-5 flex flex-col gap-0.5 ${ordenada ? "list-decimal" : "list-disc"}`}>
          {itens.map((item, j) => (
            <li key={j}>{emLinha(item)}</li>
          ))}
        </Lista>
      );
      continue;
    }

    if (linha.trim()) {
      const titulo = linha.match(/^#{1,4}\s+(.*)/);
      blocos.push(
        <p key={blocos.length} className={titulo ? "font-semibold" : undefined}>
          {emLinha(titulo ? titulo[1] : linha)}
        </p>
      );
    }
    i++;
  }

  return <div className="flex flex-col gap-2 text-sm leading-relaxed">{blocos}</div>;
}
