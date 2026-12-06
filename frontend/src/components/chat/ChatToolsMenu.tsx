"use client";

import { motion, useReducedMotion } from "framer-motion";
import { FiBox, FiGrid, FiMoreHorizontal, FiPaperclip, FiPlus } from "react-icons/fi";
import Dropdown from "@/components/ui/dropdown";

const upcomingTools = [
  { id: "upcoming-one", icon: FiGrid },
  { id: "upcoming-two", icon: FiBox },
  { id: "upcoming-three", icon: FiMoreHorizontal },
];

export default function ChatToolsMenu({ onUpload, placement }: { onUpload: () => void; placement: "top" | "bottom" }) {
  const reduceMotion = useReducedMotion();

  return (
    <Dropdown label="Add files and tools" placement={placement} panelClassName="w-[min(236px,calc(100vw-64px))]" trigger={(open) => <motion.span className="inline-flex" animate={{ rotate: open ? 135 : 0 }} transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22 }}><FiPlus aria-hidden="true" /></motion.span>}>
      {(close) => (
        <>
          {/* File Upload & Upcoming Workspace Tools */}
          <button type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px]" onClick={() => { close(); onUpload(); }}><FiPaperclip aria-hidden="true" /><span className="flex-1">Upload file</span></button>
          {upcomingTools.map((tool) => <button key={tool.id} type="button" disabled className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px] upcoming-tool"><tool.icon aria-hidden="true" /><span>Coming soon</span></button>)}
        </>
      )}
    </Dropdown>
  );
}