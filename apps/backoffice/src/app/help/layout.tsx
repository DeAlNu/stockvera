import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "System Guide & Documentation",
  description:
    "Interactive handbook explaining Stockvera WMS, immutable stock ledger, PMK 131/2024 VAT calculations, offline-first POS synchronization, and security controls.",
  alternates: { canonical: "/help" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
