"use client";

import { useLayoutEffect, useRef } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { getReplyRevealDuration, splitReplySentences } from "@/utils/replay";

interface ChatReplyTextProps {
  content: string;
  revealing: boolean;
}

export default function ChatReplyText({ content, revealing }: ChatReplyTextProps) {
  const paragraphRef = useRef<HTMLParagraphElement>(null);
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
    <p ref={paragraphRef} style={{ clipPath: revealing && !reduceMotion ? "inset(0 100% 0 0)" : "none" }} className="text-sm leading-7 whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-base">
      {splitReplySentences(content).map((sentence, index) => <span key={index} className="block">{sentence.split(/(https:\/\/github\.com\/nekowawolf\/neoum)/g).map((part, partIndex) => part === "https://github.com/nekowawolf/neoum" ? <a key={partIndex} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">{part}</a> : part)}</span>)}
    </p>
  );
}