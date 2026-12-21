import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "Live Analytics",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
