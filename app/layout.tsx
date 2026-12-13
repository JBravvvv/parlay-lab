import type { Metadata, Viewport } from "next";
import { Bowlby_One, Bricolage_Grotesque, Geist, JetBrains_Mono, Permanent_Marker } from "next/font/google";
import { AppShell } from "@/components/shell/AppShell";
import { SwRegister } from "@/components/shell/SwRegister";
import { Providers } from "./providers";
import "./globals.css";
// the sticker look is a layer over the classic theme above — see src/lib/skin.ts
import "./skin-sticker.css";
import { DEFAULT_SKIN, SKIN_BOOT, SKIN_CLASS } from "@/lib/skin";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

// sticker-look faces (the same three Swing Lab uses); loaded for both looks, used only under html.sk
const bowlby = Bowlby_One({ subsets: ["latin"], weight: "400", variable: "--font-bowlby" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage" });
const marker = Permanent_Marker({ subsets: ["latin"], weight: "400", variable: "--font-marker" });

export const metadata: Metadata = {
  title: "Parlay Lab",
  description: "MLB betting analytics terminal — informational only, not betting advice.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Parlay Lab" },
};

export const viewport: Viewport = {
  themeColor: "#171e28",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geist.variable} ${jetbrainsMono.variable} ${bowlby.variable} ${bricolage.variable} ${marker.variable} ${DEFAULT_SKIN === "sticker" ? SKIN_CLASS : ""}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: SKIN_BOOT }} />
        {/* General Sans (display face) — Fontshare; falls back to Geist offline */}
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap"
        />
      </head>
      <body>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
        <SwRegister />
      </body>
    </html>
  );
}
