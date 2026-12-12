"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FaGithub } from "react-icons/fa";
import { FiBookOpen, FiCheck, FiChevronDown, FiCpu, FiDatabase, FiGlobe, FiInfo, FiKey, FiLock, FiMonitor, FiMoon, FiServer, FiShield, FiSun, FiTrash2, FiX } from "react-icons/fi";
import { TbPalette, TbPuzzle } from "react-icons/tb";
import Logo from "@/components/Logo";
import Dialog from "@/components/ui/dialog";
import Dropdown from "@/components/ui/dropdown";
import { useTheme } from "@/hooks/useTheme";
import type { ThemePreference } from "@/utils/darkmode";
import AIProvidersSettings from "@/components/chat/AIProvidersSettings";
import RemoteConnectionsSettings from "@/components/chat/RemoteConnectionsSettings";
import { isRealAIEnabled } from "@/lib/ai-api";
import type { AIProvider } from "@/lib/ai-api";
import AccessSecuritySettings from "@/components/chat/AccessSecuritySettings";
import PermissionSettings from "@/components/chat/PermissionSettings";
import LibrarySettings from "@/components/chat/LibrarySettings";
import SecureStoreSettings from "@/components/chat/SecureStoreSettings";
import type { Conversation } from "@/types/chat";

interface ChatSettingsProps {
  onClose: () => void;
  onDeleteAll: () => void;
  hasChats: boolean;
  conversations: Conversation[];
  providers: AIProvider[];
  providersLoading: boolean;
  providersError: string;
  onAddProvider: (provider: { name: string; baseUrl: string; apiKey: string }) => Promise<void>;
  onDeleteProvider: (id: string) => Promise<void>;
  onToggleProvider: (id: string, active: boolean) => Promise<void>;
  onDefaultProvider: (id: string) => Promise<void>;
  authEnabled?: boolean;
  defaultPassword?: boolean;
  onAutoLockDaysChange?: (days: 3 | 6 | 12) => void;
  onPasswordChanged?: () => void;
  onLogout?: () => void;
  loggingOut?: boolean;
}

const THEMES = [
  { id: "light", label: "Light", image: "/img/neoum-white.png", icon: FiSun },
  { id: "system", label: "System", image: "/img/neoum-system.png", icon: FiMonitor },
  { id: "dark", label: "Dark", image: "/img/neoum-dark.png", icon: FiMoon },
] satisfies { id: ThemePreference; label: string; image: string; icon: typeof FiSun }[];

const SETTINGS_SECTIONS = [
  { id: "appearance", label: "Appearance", icon: TbPalette },
  { id: "ai-providers", label: "AI Providers", icon: FiCpu },
  { id: "remote-connections", label: "Remote Connections", icon: FiServer },
  { id: "plugins", label: "Plugins", icon: TbPuzzle },
  { id: "secure-store", label: "Secure Store", icon: FiLock },
  { id: "library", label: "Library", icon: FiBookOpen },
  { id: "permission", label: "Permission", icon: FiKey },
  { id: "access-security", label: "Access & Security", icon: FiShield },
  { id: "data", label: "Data", icon: FiDatabase },
  { id: "about", label: "About", icon: FiInfo },
] as const;

export default function ChatSettings({ onClose, onDeleteAll, hasChats, conversations, providers, providersLoading, providersError, onAddProvider, onDeleteProvider, onToggleProvider, onDefaultProvider, authEnabled = false, defaultPassword = false, onAutoLockDaysChange, onPasswordChanged, onLogout, loggingOut = false }: ChatSettingsProps) {
  const { theme, setTheme } = useTheme();
  const realAI = isRealAIEnabled();
  const [section, setSection] = useState<(typeof SETTINGS_SECTIONS)[number]["id"]>("appearance");
  const [visitedSections, setVisitedSections] = useState<Set<(typeof SETTINGS_SECTIONS)[number]["id"]>>(() => new Set(["appearance"]));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const activeSection = SETTINGS_SECTIONS.find((item) => item.id === section)!;
  const SectionIcon = activeSection.icon;

  function selectSection(next: typeof section) {
    setVisitedSections(current => current.has(next) ? current : new Set([...current, next]));
    setSection(next);
  }

  function cancelDelete() {
    setConfirmDelete(false);
    requestAnimationFrame(() => deleteButtonRef.current?.focus());
  }

  /* Keep Destructive Confirmation in the Same Modal and Restore Focus on Cancel */
  if (confirmDelete) return (
    <Dialog key="delete-all" open onClose={cancelDelete} title="Delete all chats" id="delete-all-chats" role="alertdialog" describedBy="delete-all-chats-description" className="inset-4 w-[420px] m-auto" header={<div className="px-6 pt-6 text-xl font-semibold" aria-hidden="true">Delete all chats</div>}>
      <div className="p-6 pt-3">
        <p id="delete-all-chats-description" className="text-secondary text-sm leading-6">All chats on this device will be permanently deleted and can&apos;t be recovered.</p>
        <div className="mt-7 flex justify-end gap-3">
          <button autoFocus type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40" onClick={cancelDelete}>Cancel</button>
          <button type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 danger-action" onClick={() => { onDeleteAll(); cancelDelete(); }}>Delete all chats</button>
        </div>
      </div>
    </Dialog>
  );

  return (
    <Dialog key="settings" open onClose={onClose} title="Settings" id="chat-settings" className="settings-dialog inset-4 w-[920px] h-[min(580px,calc(100dvh-32px))] m-auto border-divider rounded-[28px] mobile:h-[min(640px,calc(100dvh-32px))] mobile:rounded-[22px]" header={
      <div className="px-6 pt-5 pb-3 mobile:px-[18px] mobile:pt-4 mobile:pb-2.5 flex items-center justify-between gap-4">
        <span aria-hidden="true" className="text-lg font-medium">Settings</span>
        <button type="button" className="icon-button inline-flex size-10 shrink-0 items-center justify-center rounded-full text-icon text-[20px] hover:bg-hover !size-8 !text-lg" onClick={onClose} aria-label="Close settings"><FiX /></button>
      </div>
    }>
      <div data-settings-layout className="grid min-h-0 flex-auto grid-cols-[210px_minmax(0,1fr)] gap-6 px-5 pt-2 pb-5 mobile:grid-cols-[minmax(0,1fr)] mobile:grid-rows-[auto_minmax(0,1fr)] mobile:gap-4 mobile:px-3 mobile:pt-1 mobile:pb-3">
        <nav className="flex min-h-0 flex-col gap-1.5 overflow-y-auto mobile:min-w-0 mobile:flex-row mobile:overflow-x-auto mobile:overflow-y-hidden mobile:overscroll-x-contain mobile:border-b mobile:border-solid mobile:border-divider mobile:pb-3 mobile:[scrollbar-width:none] mobile:[&::-webkit-scrollbar]:hidden" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="settings-nav-button flex shrink-0 items-center gap-2.5 rounded-[13px] px-3.5 py-[13px] text-left text-[14px] hover:bg-hover aria-pressed:bg-sidebar-active mobile:min-h-11 mobile:flex-none mobile:justify-center mobile:px-2 mobile:py-2.5 mobile:text-[13px] mobile:whitespace-nowrap" aria-pressed={section === id} onClick={() => selectSection(id)}><Icon aria-hidden="true" />{label}</button>)}
        </nav>
        <div className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl px-2 pt-1.5 pb-3 [scrollbar-gutter:stable] mobile:px-1">
          {section === "appearance" && <section aria-label="Appearance">
            {/* Real Radio Inputs Support Arrow-Key Theme Selection */}
            <fieldset>
              <legend className="text-secondary mb-4 text-sm">Theme</legend>
              <div className="grid grid-cols-3 gap-3 mobile:gap-2 mobile:px-[3px]">
                {THEMES.map(({ id, label, image, icon: Icon }) => <label key={id} className="settings-theme-option relative min-w-0 cursor-pointer">
                  <input type="radio" className="sr-only" name="appearance-theme" value={id} checked={theme === id} onChange={() => setTheme(id)} />
                  <span className="settings-theme-preview relative block overflow-hidden aspect-[16/10] border border-solid border-divider rounded-xl"><Image src={image} alt="" fill sizes="(max-width: 600px) 28vw, 210px" className="object-cover" /></span>
                  <span className="settings-theme-label flex items-center justify-center gap-1.5 pt-3 text-secondary text-[13px] mobile:gap-1 mobile:text-[11px]"><Icon aria-hidden="true" />{label}</span>
                </label>)}
              </div>
            </fieldset>
            {/* English Is the Only Available Language in This Preview */}
            <div className="flex items-center justify-between gap-4 border-b border-solid border-divider py-5 mt-[18px]">
              <span className="text-sm">Language</span>
              <Dropdown label="Choose language" align="right" className="settings-language" panelClassName="settings-language-panel" trigger={() => <span className="flex items-center gap-3 text-sm">English<FiChevronDown aria-hidden="true" /></span>}>
                {(close) => <>
                  <button type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px]" aria-pressed="true" onClick={close}><FiGlobe aria-hidden="true" /><span className="flex-1">English</span><FiCheck aria-hidden="true" /></button>
                  {[1, 2, 3].map((item) => <button key={item} type="button" className="dropdown-option flex w-full items-center gap-3 rounded-[13px] p-3 text-primary text-left text-[14px] enabled:hover:bg-hover disabled:text-muted aria-pressed:bg-stack-chip aria-pressed:text-accent mobile:gap-2 mobile:px-2 mobile:text-[12px] upcoming-tool" disabled><FiGlobe aria-hidden="true" />Coming soon</button>)}
                </>}
              </Dropdown>
            </div>
          </section>}
          {section === "data" && <section aria-label="Data">
            <h3 className="mb-5 text-sm text-secondary">Manage your data</h3>
            <div className="flex items-center justify-between gap-4 border-b border-solid border-divider py-5 items-start flex-wrap pt-0">
              <div><p className="text-sm">Delete all chats</p><p className="text-muted mt-2 text-xs leading-5">Permanently remove your chat history from this device.</p></div>
              <button ref={deleteButtonRef} type="button" className="chat-action-button min-h-10 border border-solid border-divider rounded-full px-5 py-2 text-[14px] enabled:hover:bg-hover disabled:opacity-40 danger-text flex shrink-0 items-center gap-2" disabled={!hasChats} onClick={() => setConfirmDelete(true)}><FiTrash2 aria-hidden="true" />Delete all chats</button>
            </div>
          </section>}
          {section === "about" && <section aria-label="About Neoum" className="flex flex-col items-start gap-4 py-3">
            <Logo className="size-12" />
            <h3 className="text-base font-medium">About Neoum</h3>
            <p className="text-secondary text-sm leading-6">Neoum is an open-source AI workspace that brings conversations, knowledge, and autonomous agents together. Connect your preferred AI models to research, create, and automate everyday work in a flexible, local-first environment.</p>
            <a href="https://github.com/nekowawolf/neoum" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-solid border-divider px-5 py-2 text-[14px] hover:bg-hover" aria-label="View Neoum on GitHub (opens in a new tab)"><FaGithub aria-hidden="true" className="text-base" />View on GitHub</a>
          </section>}
          {/* Preserve loaded values and in-flight saves while switching sections.
              Lazy mounting avoids fetching unused settings or retaining secrets
              beyond the lifetime of this dialog. */}
          {visitedSections.has("ai-providers") && <div hidden={section !== "ai-providers"}><AIProvidersSettings demo={!realAI} providers={providers} loading={providersLoading} error={providersError} onAdd={onAddProvider} onDelete={onDeleteProvider} onToggle={onToggleProvider} onDefault={onDefaultProvider} /></div>}
          {visitedSections.has("remote-connections") && <div hidden={section !== "remote-connections"}><RemoteConnectionsSettings demo={!realAI} /></div>}
          {visitedSections.has("permission") && <div hidden={section !== "permission"}><PermissionSettings /></div>}
          {visitedSections.has("access-security") && <div hidden={section !== "access-security"}><AccessSecuritySettings authEnabled={authEnabled} defaultPassword={defaultPassword} onAutoLockDaysChange={onAutoLockDaysChange} onPasswordChanged={onPasswordChanged} onLogout={onLogout} loggingOut={loggingOut} /></div>}
          {visitedSections.has("library") && <div hidden={section !== "library"}><LibrarySettings demo={!realAI} active={section === "library"} conversations={conversations} /></div>}
          {visitedSections.has("secure-store") && <div hidden={section !== "secure-store"}><SecureStoreSettings demo={!realAI} /></div>}
          {section !== "appearance" && section !== "data" && section !== "about" && section !== "ai-providers" && section !== "remote-connections" && section !== "access-security" && section !== "permission" && section !== "library" && section !== "secure-store" && <section aria-label={activeSection.label} className="flex min-h-full flex-col items-center justify-start gap-3 px-3 py-6 text-center">
            <SectionIcon aria-hidden="true" className="text-secondary text-3xl" />
            <h3 className="text-base font-medium">{activeSection.label}</h3>
            <p className="text-secondary text-sm">Coming soon</p>
          </section>}
        </div>
      </div>
    </Dialog>
  );
}