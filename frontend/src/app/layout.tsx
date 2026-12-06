import type { Metadata, Viewport } from "next";
import Toaster from "@/components/ui/toaster";
import { HOME_DESCRIPTION, SITE_URL } from "@/constants/seo";
import { INITIAL_THEME_SCRIPT } from "@/utils/darkmode";
import "@/styles/globals.css";
import "@/styles/neoum-loading.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Neoum — Your AI Workspace", template: "Neoum | %s" },
  description: HOME_DESCRIPTION,
  applicationName: "Neoum",
  robots: { index: true, follow: true, googleBot: { "max-image-preview": "large" } },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f3f4f6" }, { media: "(prefers-color-scheme: dark)", color: "#111827" }],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Lexend Deca & Initial Theme */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- The App Router root layout loads this font for every route. */}
        <link href="https://fonts.googleapis.com/css2?family=Lexend+Deca:wght@100..900&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{ __html: INITIAL_THEME_SCRIPT }} />
      </head>
      <body className="bg-background text-primary min-h-dvh font-sans antialiased">
        {/* Website Structured Data */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "Neoum",
            url: SITE_URL,
            description: HOME_DESCRIPTION,
            inLanguage: "en",
          }).replace(/</g, "\\u003c"),
        }} />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
