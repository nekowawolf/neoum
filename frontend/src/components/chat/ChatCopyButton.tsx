"use client";

import { useState } from "react";
import { FiCheck, FiCopy } from "react-icons/fi";
import { toast } from "sonner";

export default function ChatCopyButton({ text, label }: { text: string; label: string }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const copied = copiedText === text;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
      toast.success(`${label} copied.`);
    } catch {
      toast.error("Could not copy. Please select and copy the text manually.");
    }
  }

  return <button type="button" aria-label={`Copy ${label.toLowerCase()}`} title={`Copy ${label.toLowerCase()}`} onClick={copy} className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-send">
    {copied ? <FiCheck aria-hidden="true" /> : <FiCopy aria-hidden="true" />}{copied ? "Copied" : "Copy"}
  </button>;
}