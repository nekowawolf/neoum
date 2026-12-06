import ChatWorkspace from "@/components/chat/ChatWorkspace";
import { neoumMetadata } from "@/constants/metadataTemplates";
import { HOME_DESCRIPTION } from "@/constants/seo";

export const metadata = neoumMetadata("Home", HOME_DESCRIPTION, "/");

export default function Home() {
  return (
    <>
      {/* Skip Navigation & Chat Workspace */}
      <a href="#main-content" className="skip-link">Skip to chat</a>
      <ChatWorkspace />
    </>
  );
}
