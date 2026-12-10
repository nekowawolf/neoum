"use client";

import { useCallback, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster as Sonner } from "sonner";
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiInfo } from "react-icons/fi";
import NeoumLoading from "@/components/ui/neoumloading";

export default function Toaster() {
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const mountLayer = useCallback((host: HTMLDivElement | null) => {
    if (!host) return;
    const container = document.createElement("div");
    container.setAttribute("popover", "manual");
    container.className = "pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 text-primary backdrop:bg-transparent [&_[data-sonner-toast]]:pointer-events-auto";
    host.appendChild(container);
    setLayer(container);
    return () => container.remove();
  }, []);

  /* Native Dialogs Ignore z-index: Keep Notifications in the Browser's Top Layer. */
  useLayoutEffect(() => {
    if (!layer || !layer.showPopover) return;
    let activeDialog = document.querySelector("dialog[open]");
    // A popover outside a modal is still inert. Keep the same DOM/state inside it.
    if (activeDialog) activeDialog.appendChild(layer);
    layer.showPopover();
    const observer = new MutationObserver(() => {
      const dialog = document.querySelector("dialog[open]");
      if (dialog === activeDialog) return;
      activeDialog = dialog;
      // Reinsert after a newly opened modal so its backdrop cannot cover toasts.
      layer.hidePopover();
      (dialog ?? document.body).appendChild(layer);
      layer.showPopover();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      observer.disconnect();
      layer.hidePopover();
      document.body.appendChild(layer);
    };
  }, [layer]);

  return (
    <div ref={mountLayer} className="contents">
    {layer && createPortal(<Sonner
      position="top-center"
      mobileOffset={{ top: "84px", left: "16px", right: "16px" }}
      closeButton={false}
      duration={3500}
      icons={{ success: <FiCheckCircle />, info: <FiInfo />, error: <FiAlertCircle />, warning: <FiAlertTriangle />, loading: <NeoumLoading size={20} label="Loading" /> }}
      toastOptions={{
        className: "neoum-toast",
        style: {
          background: "var(--card-color)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-color)",
          boxShadow: "var(--dropdown-shadow)",
          fontFamily: '"Lexend Deca", sans-serif',
          borderRadius: "16px",
        },
      }}
    />, layer)}
    </div>
  );
}