"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React from "react";
import { useAppearance } from "@/components/AppearanceProvider";

export function SettingsTabs() {
  const pathname = usePathname();
  const { dict, session, workspaceSettings } = useAppearance();
  const isOwner = session?.user.role_code === "OWNER";

  const tabs = [
    { href: "/settings", label: dict.settingsHub.tabGeneral, exact: true },
    { href: "/settings/appearance", label: dict.settingsHub.tabAppearance, exact: true },
    { href: "/team", label: dict.settingsHub.tabTeam, exact: false },
    ...(isOwner ? [{ href: "/settings/audit", label: dict.settingsHub.tabAudit, exact: true }] : []),
    { href: "/settings/integrations", label: dict.settingsHub.tabIntegrations, exact: true },
    ...(workspaceSettings.show_billing_nav ? [{ href: "/billing", label: dict.settingsHub.tabBilling, exact: true }] : []),
  ];

  return (
    <nav className="sv-panel" style={{ padding: "10px 14px" }} aria-label="Settings sections">
      <div className="sv-tabs">
        {tabs.map((t) => {
          const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
          return (
            <Link key={t.href} href={t.href} className={`sv-chip ${active ? "is-active" : ""}`}>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
