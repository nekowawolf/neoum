"use client";

import { useLayoutEffect, useRef } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { getReplyRevealDuration } from "@/utils/replay";
import ChatMarkdown from "@/components/chat/ChatMarkdown";

interface ChatReplyTextProps {
  content: string;
  revealing: boolean;
  streaming?: boolean;
}

export default function ChatReplyText({ content, revealing, streaming = false }: ChatReplyTextProps) {
  const paragraphRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  /* Measure Actual Wrapped Lines, Including Links, Rather Than Wiping Whole Sentences. */
  useLayoutEffect(() => {
    const paragraph = paragraphRef.current;
    if (!paragraph || !revealing || reduceMotion) return;
    const bounds = paragraph.getBoundingClientRect();
    const lines: { top: number; bottom: number; left: number; right: number }[] = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (let index = 0; index < (node.textContent?.length ?? 0); index++) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const top = rect.top - bounds.top;
        const line = lines.find((item) => Math.abs(item.top - top) < 2);
        if (line) {
          line.left = Math.min(line.left, rect.left - bounds.left);
          line.right = Math.max(line.right, rect.right - bounds.left);
        } else {
          lines.push({ top, bottom: rect.bottom - bounds.top, left: rect.left - bounds.left, right: rect.right - bounds.left });
        }
      }
    }
    if (!lines.length) return;
    const totalWidth = lines.reduce((sum, line) => sum + line.right - line.left, 0);
    const clips: string[] = [];
    const times: number[] = [];
    let progress = 0;
    lines.forEach((line, index) => {
      const top = index === 0 ? 0 : (lines[index - 1].bottom + line.top) / 2;
      const bottom = index === lines.length - 1 ? bounds.height : (line.bottom + lines[index + 1].top) / 2;
      for (const x of [line.left, line.right + 1]) {
        clips.push(`polygon(0px 0px, ${bounds.width}px 0px, ${bounds.width}px ${top}px, ${x}px ${top}px, ${x}px ${bottom}px, 0px ${bottom}px)`);
      }
      times.push(progress / totalWidth);
      progress += line.right - line.left;
      times.push(progress / totalWidth);
    });
    const controls = animate(paragraph, { clipPath: clips }, { duration: getReplyRevealDuration(content) / 1000, times, ease: "linear" });
    return () => controls.stop();
  }, [content, revealing, reduceMotion]);

  return (
    <div ref={paragraphRef} style={{ clipPath: revealing && !reduceMotion ? "inset(0 100% 0 0)" : "none" }}>
      <ChatMarkdown content={content} streaming={streaming} />
    </div>
  );
}