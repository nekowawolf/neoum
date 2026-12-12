"use client";

import { useEffect, useId } from "react";
import ChatAttachmentCard from "@/components/chat/ChatAttachmentCard";
import ChatCopyButton from "@/components/chat/ChatCopyButton";
import { releaseAttachmentFile, retainAttachmentFile } from "@/utils/attachmentFiles";
import { getAttachmentKind } from "@/utils/attachments";

const CODE_FILE_THRESHOLD = 10_000;
const extensions: Record<string, string> = { javascript: "js", typescript: "ts", python: "py", bash: "sh", shell: "sh", csharp: "cs", "c#": "cs", "c++": "cpp", rust: "rs", ruby: "rb", kotlin: "kt", plaintext: "txt", text: "txt" };

export default function ChatCodeBlock({ text, language, compact, streaming }: { text: string; language: string; compact: boolean; streaming: boolean }) {
  const id = useId();
  const extension = extensions[language.toLowerCase()] ?? (/^[a-z0-9]{1,12}$/i.test(language) ? language.toLowerCase() : "txt");
  const candidate = `code.${extension}`;
  const name = getAttachmentKind(candidate) === "unknown" ? "code.txt" : candidate;

  // Legacy replies retain their source text, so their file preview can be rebuilt after refresh.
  useEffect(() => {
    if (text.length <= CODE_FILE_THRESHOLD) return;
    retainAttachmentFile(id, new File([text], name, { type: "text/plain;charset=utf-8" }));
    return () => releaseAttachmentFile(id);
  }, [id, name, text]);

  if (text.length > CODE_FILE_THRESHOLD) return <div className="my-3 min-w-0">
    <ChatAttachmentCard file={{ id, name, size: new Blob([text]).size, mimeType: "text/plain;charset=utf-8" }} sent compact preparing={streaming} />
  </div>;

  return <div className="my-3 min-w-0 overflow-hidden rounded-xl border border-solid border-divider bg-stack-chip">
    <div className="flex items-center gap-3 border-b border-solid border-divider px-2 py-1"><span className="min-w-0 flex-1 truncate text-xs text-muted">{language || "Code"}</span><ChatCopyButton text={text} label="Code" /></div>
    <pre className={`max-w-full overflow-x-auto overscroll-x-contain p-3 ${compact ? "text-xs leading-5" : "text-sm leading-6"}`}><code>{text}</code></pre>
  </div>;
}