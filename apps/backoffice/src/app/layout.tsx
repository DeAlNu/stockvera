import type { Metadata } from "next";
import { Geist, Inter, JetBrains_Mono, Plus_Jakarta_Sans, IBM_Plex_Sans } from "next/font/google";
import "@stockvera/design-tokens/tokens.css";
import "./globals.css";
import { AppearanceProvider } from "@/components/AppearanceProvider";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const plusJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const ibmPlex = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-ibm", weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "Stockvera Backoffice | WMS & Unified Operations",
  description: "Composable Multi-Tenant WMS & Offline-First POS SaaS",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
      <body>
        <AppearanceProvider>{children}</AppearanceProvider>
      </body>
    </html>
  );
}
