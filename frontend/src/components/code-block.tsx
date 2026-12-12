"use client";

import { useEffect, useState } from "react";
import type { BundledLanguage, TokensResult } from "shiki";

const aliases: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  golang: "go",
  shell: "bash",
  dockerfile: "docker",
};
const languages = new Set([
  "ts", "js", "go", "rust", "php", "python", "sql", "bash", "powershell",
  "docker", "yaml", "json", "lua", "luau", "html", "css",
]);

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const [highlighted, setHighlighted] = useState<{
    code: string;
    language: string;
    lines: TokensResult["tokens"];
  }>();
  const normalized = language.toLowerCase();
  const lang = aliases[normalized] ?? normalized;

  useEffect(() => {
    if (!languages.has(lang) || code.length > 50_000) return;
    let current = true;
    void import("shiki")
      .then(({ codeToTokens }) => codeToTokens(code, { lang: lang as BundledLanguage, theme: "github-dark-default" }))
      .then(({ tokens }) => { if (current) setHighlighted({ code, language: lang, lines: tokens }); })
      .catch(() => { /* The source remains readable as plain text. */ });
    return () => { current = false; };
  }, [code, lang]);

  const lines = highlighted?.code === code && highlighted.language === lang
    ? highlighted.lines : undefined;
  return <div className="max-h-[65vh] overflow-auto text-xs leading-5">
    <pre className="min-w-max p-4"><code className="font-mono">
      {lines ? lines.map((line, row) => <span key={row}>
        {row > 0 && "\n"}
        {line.map((token, column) => <span key={column} style={{ color: token.color }}>{token.content}</span>)}
      </span>) : code}
    </code></pre>
  </div>;
}
