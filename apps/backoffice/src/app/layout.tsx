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
  metadataBase: new URL("https://stockvera.dealnu.web.id"),
  title: {
    default: "Stockvera: Multi-Tenant WMS & Offline-First POS",
    template: "%s | Stockvera",
  },
  description:
    "Engineering portfolio unifying Warehouse Management (WMS), immutable stock ledger, real-time operational analytics, and Offline-First POS PWA on Go 1.24 and PostgreSQL 17 RLS.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "Stockvera",
    title: "Stockvera: Multi-Tenant WMS & Offline-First POS",
    description:
      "Composable WMS, immutable moving-WAC stock ledger, live analytics, and Offline-First POS PWA built with Go 1.24, PostgreSQL 17 RLS, and Next.js 15.",
    url: "https://stockvera.dealnu.web.id",
    locale: "en_US",
    alternateLocale: ["id_ID"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Stockvera: Multi-Tenant WMS & Offline-First POS",
    description:
      "Every unit from warehouse to checkout accounted for on one synced PostgreSQL RLS ledger.",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "32x32" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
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
