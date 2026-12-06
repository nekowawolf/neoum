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
    <Dropdown label="Add files and tools" placement={placement} panelClassName="tools-menu-panel" trigger={(open) => <motion.span className="inline-flex" animate={{ rotate: open ? 135 : 0 }} transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22 }}><FiPlus aria-hidden="true" /></motion.span>}>
      {(close) => (
        <>
          {/* File Upload & Upcoming Workspace Tools */}
          <button type="button" className="dropdown-option" onClick={() => { close(); onUpload(); }}><FiPaperclip aria-hidden="true" /><span className="flex-1">Upload file</span></button>
          {upcomingTools.map((tool) => <button key={tool.id} type="button" disabled className="dropdown-option upcoming-tool"><tool.icon aria-hidden="true" /><span>Coming soon</span></button>)}
        </>
      )}
    </Dropdown>
  );
}