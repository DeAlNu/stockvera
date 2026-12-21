import type { Metadata, Viewport } from "next";
import { Geist, Inter, JetBrains_Mono, Plus_Jakarta_Sans, IBM_Plex_Sans } from "next/font/google";
import "@stockvera/design-tokens/tokens.css";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const plusJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const ibmPlex = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-ibm", weight: ["400", "500", "600", "700"] });

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const viewport: Viewport = {
  themeColor: "#1D4ED8",
};

export const metadata: Metadata = {
  title: "Stockvera POS | Offline-First Cashier Terminal",
  description: "Offline-First POS PWA powered by IndexedDB and Spatial Glass",
  robots: { index: false, follow: false },
  manifest: `${basePath}/manifest.json`,
  icons: {
    icon: [{ url: `${basePath}/icon.svg`, type: "image/svg+xml" }],
    apple: [{ url: `${basePath}/icons/apple-touch-icon.png`, sizes: "180x180" }],
    shortcut: `${basePath}/icon.svg`,
  },
};

export default function PosRootLayout({ children }: { children: React.ReactNode }) {
  const fontVars = `${geist.variable} ${jetbrainsMono.variable} ${inter.variable} ${plusJakarta.variable} ${ibmPlex.variable}`;

  return (
    <html
      lang="en"
      data-theme="pearl"
      data-glass="balanced"
      data-shell="floating_rail"
      data-font="geist"
      className={fontVars}
    >
      <body>{children}</body>
    </html>
  );
}
