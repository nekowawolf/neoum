"use client";

import { useEffect, useRef } from "react";
import { FiX } from "react-icons/fi";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  id: string;
  className?: string;
  header?: React.ReactNode;
  role?: "dialog" | "alertdialog";
  describedBy?: string;
  children: React.ReactNode;
}

export default function Dialog({ open, onClose, title, id, className = "", header, role = "dialog", describedBy, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  /* Native Modal Focus Management & Background Scroll Lock */
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function handleCancel(event: React.SyntheticEvent<HTMLDialogElement>) {
    // File picker cancellation must not dismiss its containing dialog.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  return (
    <dialog ref={ref} role={role} aria-labelledby={`${id}-title`} aria-describedby={describedBy} className={`fixed max-w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] p-0 rounded-3xl shadow-dropdown overflow-hidden backdrop:bg-[var(--overlay-bg)] backdrop:backdrop-blur-[4px] bg-card text-primary border border-solid border-default ${className}`} onCancel={handleCancel} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-content max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-contain flex min-h-0 flex-col" onClick={(event) => event.stopPropagation()}>
        {header ? <><h2 id={`${id}-title`} className="sr-only">{title}</h2>{header}</> : <div className="border-b border-solid border-divider flex items-center justify-between gap-4 p-5">
          <h2 id={`${id}-title`} className="font-medium">{title}</h2>
          <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}><FiX /></button>
        </div>}
        {children}
      </div>
    </dialog>
  );
}