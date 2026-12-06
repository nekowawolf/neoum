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

  return (
    <dialog ref={ref} role={role} aria-labelledby={`${id}-title`} aria-describedby={describedBy} className={`workspace-dialog card-color text-primary border-color ${className}`} onCancel={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-content flex min-h-0 flex-col" onClick={(event) => event.stopPropagation()}>
        {header ? <><h2 id={`${id}-title`} className="sr-only">{title}</h2>{header}</> : <div className="border-divider-b flex items-center justify-between gap-4 p-5">
          <h2 id={`${id}-title`} className="font-medium">{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}><FiX /></button>
        </div>}
        {children}
      </div>
    </dialog>
  );
}