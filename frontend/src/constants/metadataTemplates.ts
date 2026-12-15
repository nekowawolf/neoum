import type { Metadata } from "next";
import { OG_IMAGE, SITE_URL } from "./seo";

export function chatMetadataTitle(title?: string): string {
  const chatTitle = title?.trim();
  return chatTitle && chatTitle !== "New chat" && chatTitle !== "New conversation"
    ? `${chatTitle} — Neoum`
    : "Neoum — Your AI Workspace";
}

export function neoumMetadata(title: string, description: string, path: string): Metadata {
  const pageTitle = title === "Home" ? "Neoum — Your AI Workspace" : `Neoum | ${title}`;

  return {
    title: { absolute: pageTitle },
    description,
    alternates: { canonical: new URL(path, SITE_URL).href },
    openGraph: {
      title: pageTitle,
      description,
      url: path,
      siteName: "Neoum",
      locale: "en_US",
      type: "website",
      images: [{ url: OG_IMAGE, width: 4800, height: 2520, alt: "Neoum" }],
    },
    twitter: { card: "summary_large_image", title: pageTitle, description, images: [OG_IMAGE] },
  };
}