import WorkspaceAccessGate from "@/components/chat/WorkspaceAccessGate";
import { neoumMetadata } from "@/constants/metadataTemplates";
import { HOME_DESCRIPTION } from "@/constants/seo";

export const metadata = neoumMetadata("Home", HOME_DESCRIPTION, "/");

export default function Home() {
  return (
    <>
      {/* Skip Navigation & Chat Workspace */}
      <a href="#main-content" className="fixed -top-[100px] left-4 z-[100] rounded-xl bg-card px-5 py-3 text-primary focus:top-4">Skip to chat</a>
      <WorkspaceAccessGate />
    </>
  );
}
