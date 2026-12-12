import { createElement, Fragment, type ReactNode } from "react";
import { parseInlineMarkdown, parseMarkdown, type InlineMarkdown, type MarkdownBlock } from "@/lib/chat-markdown";
import ChatCopyButton from "@/components/chat/ChatCopyButton";
import ChatCodeBlock from "@/components/chat/ChatCodeBlock";

function renderInline(tokens: InlineMarkdown[], insideLink = false): ReactNode[] {
  return tokens.map((token, index) => {
    if (token.type === "text") return <Fragment key={index}>{token.text}</Fragment>;
    if (token.type === "code") return <code key={index} className="rounded bg-stack-chip px-1.5 py-0.5 font-mono text-[0.9em]">{token.text}</code>;
    if (token.type === "link") return insideLink ? <Fragment key={index}>{renderInline(token.children, true)}</Fragment> : <a key={index} href={token.href} target="_blank" rel="noopener noreferrer" className="text-blue-500 underline underline-offset-2 hover:no-underline">{renderInline(token.children, true)}</a>;
    const tag = token.type === "strong" ? "strong" : token.type === "emphasis" ? "em" : "del";
    return createElement(tag, { key: index, className: token.type === "strong" ? "font-semibold" : undefined }, renderInline(token.children, insideLink));
  });
}

function renderBlocks(blocks: MarkdownBlock[], compact: boolean, streaming: boolean) {
  return blocks.map((block, index) => {
    if (block.type === "table") {
      const alignmentClass = (column: number) => block.alignments[column] === "right" ? "text-right" : block.alignments[column] === "center" ? "text-center" : "text-left";
      const tableText = [block.headers, ...block.rows].map((row) => row.join("\t")).join("\n");
      return <div key={index} className="my-3 min-w-0 overflow-hidden rounded-xl border border-solid border-divider">
        <div className="flex items-center gap-3 border-b border-solid border-divider bg-stack-chip px-2 py-1"><span className="min-w-0 flex-1 truncate text-xs text-muted">Table</span><ChatCopyButton text={tableText} label="Table" /></div>
        <div role="region" aria-label="Message table" tabIndex={0} className="max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
        <table className={`w-full border-collapse ${compact ? "text-xs leading-5" : "text-sm leading-6"}`}>
          <thead className="bg-stack-chip"><tr>{block.headers.map((cell, column) => <th key={column} scope="col" className={`min-w-28 border-b border-solid border-divider px-4 py-3 align-top font-semibold ${alignmentClass(column)}`}>{renderInline(parseInlineMarkdown(cell))}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex} className="border-b border-solid border-divider last:border-b-0">{row.map((cell, column) => <td key={column} className={`px-4 py-3 align-top ${alignmentClass(column)}`}>{renderInline(parseInlineMarkdown(cell))}</td>)}</tr>)}</tbody>
        </table>
        </div>
      </div>;
    }
    if (block.type === "code") return <ChatCodeBlock key={index} text={block.text} language={block.language} compact={compact} streaming={streaming} />;
    if (block.type === "rule") return <hr key={index} className="my-4 border-0 border-t border-solid border-divider" />;
    if (block.type === "quote") return <blockquote key={index} className="my-3 border-l-2 border-solid border-divider pl-4 text-secondary">{renderBlocks(block.children, compact, streaming)}</blockquote>;
    if (block.type === "list") return createElement(block.ordered ? "ol" : "ul", { key: index, ...(block.ordered ? { start: block.start } : {}), className: `my-3 space-y-1 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}` }, block.items.map((item, itemIndex) => <li key={itemIndex} className="pl-1 [&>p]:my-0">{renderBlocks(item, compact, streaming)}</li>));
    if (block.type === "heading") return createElement(`h${block.level}`, { key: index, className: `mb-2 mt-5 font-semibold leading-snug ${compact ? "text-xs" : block.level === 1 ? "text-2xl" : block.level === 2 ? "text-xl" : "text-lg"}` }, renderInline(parseInlineMarkdown(block.text)));
    return <p key={index} className="my-3 whitespace-pre-wrap">{renderInline(parseInlineMarkdown(block.text))}</p>;
  });
}

export default function ChatMarkdown({ content, compact = false, streaming = false }: { content: string; compact?: boolean; streaming?: boolean }) {
  return <div className={`min-w-0 [overflow-wrap:anywhere] [&>:first-child]:mt-0 [&>:last-child]:mb-0 ${compact ? "text-xs leading-5" : "text-sm leading-7 sm:text-base"}`}>{renderBlocks(parseMarkdown(content), compact, streaming)}</div>;
}