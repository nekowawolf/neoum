"use client";

import { useLayoutEffect, useRef } from "react";
import { Toaster as Sonner } from "sonner";
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiInfo } from "react-icons/fi";
import NeoumLoading from "@/components/ui/neoumloading";

export default function Toaster() {
  const layerRef = useRef<HTMLDivElement>(null);

  /* Native Dialogs Ignore z-index: Keep Notifications in the Browser's Top Layer. */
  useLayoutEffect(() => {
    const layer = layerRef.current;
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
  }, []);

  return (
    <div ref={layerRef} popover="manual" className="pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 text-primary backdrop:bg-transparent [&_[data-sonner-toast]]:pointer-events-auto">
    <Sonner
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
    />
    </div>
  );
}