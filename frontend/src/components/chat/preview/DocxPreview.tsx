"use client";

import { useEffect, useState } from "react";
import { renderAsync } from "docx-preview";

export default function DocxPreview({ file }: { file: Blob }) {
  const [result, setResult] = useState<{ html?: string; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function render() {
      try {
        // Detached DOM + a scriptless sandbox isolate document CSS and content.
        const container = document.createElement("div");
        await renderAsync(await file.arrayBuffer(), container, undefined, { useBase64URL: true, renderAltChunks: false, ignoreFonts: false, ignoreWidth: false, ignoreHeight: false, breakPages: true, ignoreLastRenderedPageBreak: false });
        container.querySelectorAll("a").forEach((link) => link.removeAttribute("href"));
        // Preserve authored page geometry. Narrow panels scroll, never reflow the document.
        container.querySelectorAll<HTMLElement>(".docx-wrapper > section.docx").forEach((page) => {
          if (!page.style.width) page.style.width = "816px";
          if (!page.style.minHeight) page.style.minHeight = "1056px";
        });
        const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data: blob:; base-uri 'none'; form-action 'none'"></head><body>${container.innerHTML}<style>html{color-scheme:light;background:transparent}body{margin:0;background:transparent;color:#111827;font-family:Arial,sans-serif}.docx-wrapper{box-sizing:border-box;display:flex;flex-direction:column;align-items:center;width:max-content;min-width:100%;padding:20px!important;background:transparent!important}.docx-wrapper>section.docx{box-sizing:border-box;flex:none;margin:0 0 20px!important;max-width:none!important}</style></body></html>`;
        if (!cancelled) setResult({ html });
      } catch {
        if (!cancelled) setResult({ error: "This DOCX could not be opened. It may be damaged or unsupported." });
      }
    }
    void render();
    return () => { cancelled = true; };
  }, [file]);

  if (!result) return <p className="p-6 text-sm text-secondary" role="status">Rendering document…</p>;
  if (result.error) return <p className="p-6 text-sm text-secondary" role="status">{result.error}</p>;
  return <div className="flex h-full min-h-0 flex-col">
    <p className="preview-notice">Document preview. Fonts and pagination may differ from Microsoft Word.</p>
    <iframe sandbox="" referrerPolicy="no-referrer" title="DOCX document contents" className="min-h-0 w-full flex-1 border-0 bg-transparent" srcDoc={result.html} />
  </div>;
}