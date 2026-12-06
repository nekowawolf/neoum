"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FiCheck, FiChevronDown, FiDatabase, FiGlobe, FiMonitor, FiMoon, FiSun, FiTrash2, FiX } from "react-icons/fi";
import { TbPalette } from "react-icons/tb";
import Dialog from "@/components/ui/dialog";
import Dropdown from "@/components/ui/dropdown";
import { useTheme } from "@/hooks/useTheme";
import type { ThemePreference } from "@/utils/darkmode";

interface ChatSettingsProps {
  onClose: () => void;
  onDeleteAll: () => void;
  hasChats: boolean;
}

const THEMES = [
  { id: "light", label: "Light", image: "/img/neoum-white.png", icon: FiSun },
  { id: "system", label: "System", image: "/img/neoum-system.png", icon: FiMonitor },
  { id: "dark", label: "Dark", image: "/img/neoum-dark.png", icon: FiMoon },
] satisfies { id: ThemePreference; label: string; image: string; icon: typeof FiSun }[];

export default function ChatSettings({ onClose, onDeleteAll, hasChats }: ChatSettingsProps) {
  const { theme, setTheme } = useTheme();
  const [section, setSection] = useState<"appearance" | "data">("appearance");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);

  function cancelDelete() {
    setConfirmDelete(false);
    requestAnimationFrame(() => deleteButtonRef.current?.focus());
  }

  /* Keep Destructive Confirmation in the Same Modal and Restore Focus on Cancel */
  if (confirmDelete) return (
    <Dialog key="delete-all" open onClose={cancelDelete} title="Delete all chats" id="delete-all-chats" role="alertdialog" describedBy="delete-all-chats-description" className="chat-action-dialog" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete all chats</div>}>
      <div className="p-6 pt-3">
        <p id="delete-all-chats-description" className="text-secondary text-sm leading-6">All chats on this device will be permanently deleted and can&apos;t be recovered.</p>
        <div className="mt-7 flex justify-end gap-3">
          <button autoFocus type="button" className="chat-action-button" onClick={cancelDelete}>Cancel</button>
          <button type="button" className="chat-action-button danger-action" onClick={() => { onDeleteAll(); cancelDelete(); }}>Delete all chats</button>
        </div>
      </div>
    </Dialog>
  );

  return (
    <Dialog key="settings" open onClose={onClose} title="Settings" id="chat-settings" className="settings-dialog" header={
      <div className="settings-header flex items-center justify-between gap-4">
        <span aria-hidden="true" className="text-lg font-medium">Settings</span>
        <button type="button" className="icon-button !size-8 !text-lg" onClick={onClose} aria-label="Close settings"><FiX /></button>
      </div>
    }>
      <div className="settings-layout">
        <nav className="settings-navigation" aria-label="Settings sections">
          <button type="button" className="settings-nav-button" aria-pressed={section === "appearance"} onClick={() => setSection("appearance")}><TbPalette aria-hidden="true" />Appearance</button>
          <button type="button" className="settings-nav-button" aria-pressed={section === "data"} onClick={() => setSection("data")}><FiDatabase aria-hidden="true" />Data</button>
        </nav>
        <div className="settings-body">
          {section === "appearance" ? <section aria-label="Appearance">
            {/* Real Radio Inputs Support Arrow-Key Theme Selection */}
            <fieldset>
              <legend className="text-secondary mb-4 text-sm">Theme</legend>
              <div className="settings-theme-grid">
                {THEMES.map(({ id, label, image, icon: Icon }) => <label key={id} className="settings-theme-option">
                  <input type="radio" className="sr-only" name="appearance-theme" value={id} checked={theme === id} onChange={() => setTheme(id)} />
                  <span className="settings-theme-preview"><Image src={image} alt="" fill sizes="(max-width: 600px) 28vw, 210px" className="object-cover" /></span>
                  <span className="settings-theme-label"><Icon aria-hidden="true" />{label}</span>
                </label>)}
              </div>
            </fieldset>
            {/* English Is the Only Available Language in This Preview */}
            <div className="settings-row settings-language-row">
              <span className="text-sm">Language</span>
              <Dropdown label="Choose language" align="right" className="settings-language" panelClassName="settings-language-panel" trigger={() => <span className="flex items-center gap-3 text-sm">English<FiChevronDown aria-hidden="true" /></span>}>
                {(close) => <>
                  <button type="button" className="dropdown-option" aria-pressed="true" onClick={close}><FiGlobe aria-hidden="true" /><span className="flex-1">English</span><FiCheck aria-hidden="true" /></button>
                  {[1, 2, 3].map((item) => <button key={item} type="button" className="dropdown-option upcoming-tool" disabled><FiGlobe aria-hidden="true" />Coming soon</button>)}
                </>}
              </Dropdown>
            </div>
          </section> : <section aria-label="Data">
            <h3 className="mb-5 text-sm text-secondary">Manage your data</h3>
            <div className="settings-row settings-data-row">
              <div><p className="text-sm">Delete all chats</p><p className="text-muted mt-2 text-xs leading-5">Permanently remove your chat history from this device.</p></div>
              <button ref={deleteButtonRef} type="button" className="chat-action-button danger-text flex shrink-0 items-center gap-2" disabled={!hasChats} onClick={() => setConfirmDelete(true)}><FiTrash2 aria-hidden="true" />Delete all chats</button>
            </div>
          </section>}
        </div>
      </div>
    </Dialog>
  );
}