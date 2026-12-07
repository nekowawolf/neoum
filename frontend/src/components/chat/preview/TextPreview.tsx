"use client";

import { useEffect, useState } from "react";
import { getFileExtension } from "@/utils/attachments";

const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_HIGHLIGHT_BYTES = 100 * 1024;
const languages = {
  javascript: () => import("shiki/langs/javascript.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
};
const aliases: Record<string, keyof typeof languages> = { js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", py: "python", ipynb: "json", htm: "html", sh: "bash", shrc: "bash", zsh: "bash", yml: "yaml", h: "c", hpp: "cpp", cc: "cpp", cs: "csharp", rs: "rust", rb: "ruby" };
type Token = { content: string; color?: string };

export default function TextPreview({ file, name, code }: { file: Blob; name: string; code: boolean }) {
  const [result, setResult] = useState<{ text: string; tokens?: Token[][]; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const text = await file.slice(0, MAX_TEXT_BYTES).text();
        if (cancelled) return;
        setResult({ text });
        const extension = getFileExtension(name);
        const language = aliases[extension] ?? extension;
        const loader = languages[language as keyof typeof languages];
        if (!code || file.size > MAX_HIGHLIGHT_BYTES || !loader) return;
        const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, grammar, theme] = await Promise.all([
          import("shiki/core"), import("shiki/engine/javascript"), loader(), import("shiki/themes/github-dark.mjs"),
        ]);
        if (cancelled) return;
        const highlighter = await createHighlighterCore({ langs: [grammar.default], themes: [theme.default], engine: createJavaScriptRegexEngine() });
        try {
          const tokens = highlighter.codeToTokens(text, { lang: language, theme: "github-dark" }).tokens;
          if (!cancelled) setResult({ text, tokens });
        } finally { highlighter.dispose(); }
      } catch {
        if (!cancelled) setResult((current) => current ?? { text: "", error: "This file could not be read." });
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [file, name, code]);

  if (!result) return <p className="p-6 text-sm text-secondary" role="status">Reading file…</p>;
  if (result.error) return <p className="p-6 text-sm text-secondary" role="status">{result.error}</p>;

  return <div className={`flex h-full min-h-0 flex-col ${code ? "preview-code" : ""}`}>
    {file.size > MAX_TEXT_BYTES && <p className="preview-notice">Showing the first 1 MB. Download the original for the full contents.</p>}
    {code && file.size > MAX_HIGHLIGHT_BYTES && <p className="preview-notice">Syntax highlighting is disabled for large files.</p>}
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4 sm:p-6" tabIndex={0} aria-label="File contents">
      <pre className={`m-0 text-[13px] leading-6 ${code ? "w-max min-w-full font-mono" : "whitespace-pre-wrap [overflow-wrap:anywhere] font-sans"}`}><code>{result.tokens ? result.tokens.map((line, index) => <span key={index} className="block min-h-6">{line.map((token, i) => <span key={i} style={{ color: token.color }}>{token.content}</span>)}</span>) : result.text || "(Empty file)"}</code></pre>
    </div>
  </div>;
}