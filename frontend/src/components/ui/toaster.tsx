"use client";

import { Toaster as Sonner } from "sonner";
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiInfo } from "react-icons/fi";
import { Spinner } from "@/components/ui/spinner";

export default function Toaster() {
  return (
    <Sonner
      position="top-center"
      mobileOffset={{ top: "84px", left: "16px", right: "16px" }}
      closeButton={false}
      duration={3500}
      icons={{ success: <FiCheckCircle />, info: <FiInfo />, error: <FiAlertCircle />, warning: <FiAlertTriangle />, loading: <Spinner /> }}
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
  );
}