"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface DropdownProps {
  label: string;
  trigger: (open: boolean) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  placement?: "top" | "bottom";
  align?: "left" | "right";
  className?: string;
  panelClassName?: string;
  portal?: boolean;
}

export default function Dropdown({ label, trigger, children, placement = "bottom", align = "left", className = "", panelClassName = "", portal = false }: DropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const reduceMotion = useReducedMotion();

  /* Outside Dismissal & Guild-Style Keyboard Navigation */
  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  /* History Menus Escape the Scroll Container and Stay Inside the Viewport */
  useLayoutEffect(() => {
    if (!isOpen || !portal) return;
    function positionPanel() {
      const trigger = rootRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const height = panel.offsetHeight;
      const width = panel.offsetWidth;
      const below = trigger.bottom + 6;
      panel.style.left = `${Math.max(8, Math.min(align === "right" ? trigger.right - width : trigger.left, window.innerWidth - width - 8))}px`;
      panel.style.top = `${Math.max(8, below + height <= window.innerHeight - 8 ? below : trigger.top - height - 6)}px`;
    }
    positionPanel();
    window.addEventListener("resize", positionPanel);
    window.addEventListener("scroll", positionPanel, true);
    return () => {
      window.removeEventListener("resize", positionPanel);
      window.removeEventListener("scroll", positionPanel, true);
    };
  }, [isOpen, portal, align]);

  const close = useCallback(() => {
    setIsOpen(false);
    document.getElementById(`${panelId}-trigger`)?.focus();
  }, [panelId]);

  const panel = <AnimatePresence>
    {isOpen && (
      <motion.div ref={panelRef} id={panelId} role="group" aria-label={label} initial={{ opacity: 0, y: reduceMotion ? 0 : placement === "top" ? 8 : -8, scale: reduceMotion ? 1 : 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: reduceMotion ? 0 : placement === "top" ? 4 : -4, scale: reduceMotion ? 1 : 0.98 }} transition={{ duration: reduceMotion ? 0 : 0.18 }} className={`composer-dropdown-panel bg-dropdown shadow-dropdown ${portal ? "dropdown-portal" : `${placement === "top" ? "dropdown-top" : "dropdown-bottom"} ${align === "right" ? "dropdown-right" : "dropdown-left"}`} ${panelClassName}`}>
        <div className="dropdown-scroll-region min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[14px] [scrollbar-gutter:stable]">{children(close)}</div>
      </motion.div>
    )}
  </AnimatePresence>;

  return (
    <div ref={rootRef} className={`composer-dropdown relative shrink-0 ${className}`} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && !panelRef.current?.contains(event.relatedTarget)) setIsOpen(false); }} onKeyDown={(event) => {
      if (event.key === "Escape" && isOpen) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        event.preventDefault();
        if (!isOpen) setIsOpen(true);
        requestAnimationFrame(() => {
          const items = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []);
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowUp" ? (index <= 0 ? items.length - 1 : index - 1) : (index + 1) % items.length;
          items[next]?.focus();
        });
      }
    }}>
      <button id={`${panelId}-trigger`} type="button" className="composer-dropdown-trigger flex min-w-9 h-9 items-center justify-center rounded-full text-primary text-[21px] hover:bg-hover aria-expanded:bg-hover" aria-label={label} aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined} onClick={() => setIsOpen((current) => !current)}>{trigger(isOpen)}</button>
      {portal ? (typeof document !== "undefined" && createPortal(panel, document.body)) : panel}
    </div>
  );
}