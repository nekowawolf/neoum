"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";

interface ChatAttachmentRailProps {
  label: string;
  children: ReactNode;
}

export default function ChatAttachmentRail({ label, children }: ChatAttachmentRailProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    function updateEdges() {
      if (!list) return;
      const left = list.scrollLeft > 1;
      const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setEdges((current) => current.left === left && current.right === right ? current : { left, right });
    }
    const observer = new ResizeObserver(updateEdges);
    observer.observe(list);
    Array.from(list.children).forEach((item) => observer.observe(item));
    list.addEventListener("scroll", updateEdges, { passive: true });
    updateEdges();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", updateEdges);
    };
  }, [children]);

  function scroll(direction: number) {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({ left: direction * Math.max(160, list.clientWidth * 0.75), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  return (
    <div className="relative min-w-0">
      <ul ref={listRef} aria-label={label} className="flex min-w-0 flex-nowrap items-start gap-2.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1.5 pt-1.5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>li]:shrink-0">
        {children}
      </ul>
      {edges.left && <div className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center bg-gradient-to-r from-card to-transparent pb-1.5"><button type="button" aria-label="Scroll attachments left" className="pointer-events-auto inline-flex size-8 items-center justify-center rounded-full text-primary hover:bg-hover" onClick={() => scroll(-1)}><FiChevronLeft aria-hidden="true" /></button></div>}
      {edges.right && <div className="pointer-events-none absolute inset-y-0 right-0 flex w-11 items-center justify-end bg-gradient-to-l from-card to-transparent pb-1.5"><button type="button" aria-label="Scroll attachments right" className="pointer-events-auto inline-flex size-8 items-center justify-center rounded-full text-primary hover:bg-hover" onClick={() => scroll(1)}><FiChevronRight aria-hidden="true" /></button></div>}
    </div>
  );
}