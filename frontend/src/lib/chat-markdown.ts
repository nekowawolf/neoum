export type InlineMarkdown =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong" | "emphasis" | "strike"; children: InlineMarkdown[] }
  | { type: "link"; href: string; children: InlineMarkdown[] };

export type MarkdownBlock =
  | { type: "paragraph" | "heading"; text: string; level?: number }
  | { type: "code"; text: string; language: string }
  | { type: "quote"; children: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownBlock[][] }
  | { type: "table"; headers: string[]; alignments: ("left" | "center" | "right")[]; rows: string[][] }
  | { type: "rule" };

export function safeMarkdownUrl(value: string) {
  const href = value.trim();
  if (/[\s\u0000-\u001f\u007f\\]/.test(href)) return null;
  return /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href) ? href : null;
}

/* Parse Text Into React-Safe Tokens, Never Raw HTML. */
export function parseInlineMarkdown(text: string, depth = 0): InlineMarkdown[] {
  if (depth > 12) return [{ type: "text", text }];
  const tokens: InlineMarkdown[] = [];
  const pattern = /\\([\\`*_[\]{}()#+.!>~|\-])|(`+)([^`]+?)\2|\[([^\]\n]+)\]\(([^\s)]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>]+)|\*\*([^\n]+?)\*\*|__([^\n]+?)__|~~([^\n]+?)~~|\*([^*\n]+?)\*|(?<!\w)_([^_\n]+?)_(?!\w)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (index > cursor) tokens.push({ type: "text", text: text.slice(cursor, index) });
    if (match[1]) tokens.push({ type: "text", text: match[1] });
    else if (match[2]) tokens.push({ type: "code", text: match[3] });
    else if (match[4]) {
      const href = safeMarkdownUrl(match[5]);
      tokens.push(href ? { type: "link", href, children: parseInlineMarkdown(match[4], depth + 1) } : { type: "text", text: match[4] });
    } else if (match[6]) {
      const href = match[6].replace(/[.,!?;:]+$/, "");
      const suffix = match[6].slice(href.length);
      tokens.push(safeMarkdownUrl(href) ? { type: "link", href, children: [{ type: "text", text: href }] } : { type: "text", text: href });
      if (suffix) tokens.push({ type: "text", text: suffix });
    } else {
      const type = match[7] || match[8] ? "strong" : match[9] ? "strike" : "emphasis";
      tokens.push({ type, children: parseInlineMarkdown(match[7] || match[8] || match[9] || match[10] || match[11], depth + 1) });
    }
    cursor = index + match[0].length;
  }
  if (cursor < text.length) tokens.push({ type: "text", text: text.slice(cursor) });
  return tokens;
}

const listPattern = /^(\s*)([-+*]|\d+[.)])\s+(.*)$/;
const rulePattern = /^\s{0,3}(?:\*\s*){3,}$|^\s{0,3}(?:-\s*){3,}$|^\s{0,3}(?:_\s*){3,}$/;
const blockStart = (line: string) => /^\s{0,3}(?:#{1,6}\s|`{3,}|~{3,}|>)/.test(line) || listPattern.test(line) || rulePattern.test(line);

function splitTableRow(line: string): string[] | null {
  const text = line.trim();
  const cells: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "\\") { index++; continue; }
    if (text[index] === "|") {
      cells.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (!cells.length) return null;
  cells.push(text.slice(start).trim());
  if (text.startsWith("|")) cells.shift();
  if (start === text.length) cells.pop();
  return cells;
}

function tableHeader(line: string, delimiter?: string) {
  if (!delimiter) return null;
  const headers = splitTableRow(line);
  const separators = splitTableRow(delimiter);
  if (!headers?.length || !separators || headers.length !== separators.length || !separators.every((cell) => /^:?-+:?$/.test(cell))) return null;
  const alignments = separators.map((cell): "left" | "center" | "right" => cell.endsWith(":") ? cell.startsWith(":") ? "center" : "right" : "left");
  return { headers, alignments };
}

export function parseMarkdown(content: string, depth = 0): MarkdownBlock[] {
  if (depth > 12) return [{ type: "paragraph", text: content }];
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    const list = line.match(listPattern);
    if (fence) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      blocks.push({ type: "code", text: code.join("\n"), language: fence[2].trim().split(/\s/)[0] });
    } else if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].replace(/\s+#+\s*$/, "") });
      index++;
    } else if (rulePattern.test(line)) {
      blocks.push({ type: "rule" });
      index++;
    } else if (/^\s{0,3}>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s{0,3}>/.test(lines[index])) quote.push(lines[index++].replace(/^\s{0,3}> ?/, ""));
      blocks.push({ type: "quote", children: parseMarkdown(quote.join("\n"), depth + 1) });
    } else if (list) {
      const ordered = /^\d/.test(list[2]);
      const indent = list[1].length;
      const items: MarkdownBlock[][] = [];
      while (index < lines.length) {
        const item = lines[index].match(listPattern);
        if (!item || item[1].length !== indent || /^\d/.test(item[2]) !== ordered) break;
        const body = [item[3]];
        const contentIndent = item[0].length - item[3].length;
        index++;
        while (index < lines.length) {
          if (!lines[index].trim()) {
            if (index + 1 < lines.length && /^\s+\S/.test(lines[index + 1]) && lines[index + 1].search(/\S/) > indent) { body.push(""); index++; continue; }
            break;
          }
          const nextIndent = lines[index].search(/\S/);
          if (nextIndent <= indent) break;
          body.push(lines[index++].slice(Math.min(nextIndent, contentIndent)));
        }
        items.push(parseMarkdown(body.join("\n"), depth + 1));
      }
      blocks.push({ type: "list", ordered, start: ordered ? parseInt(list[2], 10) : 1, items });
    } else {
      const table = tableHeader(line, lines[index + 1]);
      if (table) {
        const rows: string[][] = [];
        index += 2;
        while (index < lines.length && lines[index].trim() && !blockStart(lines[index])) {
          const cells = splitTableRow(lines[index]);
          if (!cells) break;
          rows.push(table.headers.map((_, column) => cells[column] ?? ""));
          index++;
        }
        blocks.push({ type: "table", ...table, rows });
        continue;
      }
      const paragraph = [line];
      index++;
      while (index < lines.length && lines[index].trim() && !blockStart(lines[index]) && !tableHeader(lines[index], lines[index + 1])) paragraph.push(lines[index++]);
      blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    }
  }
  return blocks;
}