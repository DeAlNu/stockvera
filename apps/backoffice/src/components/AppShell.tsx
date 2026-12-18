"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { useAppearance } from "@/components/AppearanceProvider";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { dict, locale, toggleLocale, session, signOut } = useAppearance();

  const navItems = [
    { href: "/", label: dict.nav.dashboard, short: "Home", id: "rail-home", icon: "home" },
    { href: "/catalog", label: dict.nav.catalog, short: "Catalog", id: "rail-catalog", icon: "box" },
    { href: "/wms", label: dict.nav.wms, short: "WMS", id: "rail-wms", icon: "truck" },
    { href: "/inventory", label: dict.nav.inventory, short: "Ledger", id: "rail-inventory", icon: "layers" },
    { href: "/reports", label: dict.nav.reports, short: "Reports", id: "rail-reports", icon: "chart" },
    { href: "/billing", label: dict.nav.billing, short: "Billing", id: "rail-billing", icon: "card" },
    { href: "/team", label: dict.nav.team, short: "Team", id: "rail-team", icon: "users" },
    { href: "/settings/integrations", label: dict.nav.integrations, short: "API", id: "rail-integrations", icon: "key" },
    { href: "/settings/appearance", label: dict.nav.appearance, short: "Theme", id: "rail-appearance", icon: "sun" },
  ];

  async function handleSignOut() {
    await signOut();
    router.push("/login");
  }

  return (
    <div className="sv-shell-frame">
      <aside className="sv-floating-rail" aria-label="Workspace Floating Rail">
        {navItems.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              id={item.id}
              className={`sv-rail-link ${active ? "is-active" : ""}`}
              title={item.label}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                {item.icon === "home" ? (
                  <path
                    d="M3 10.5L12 3L21 10.5V20C21 20.55 20.55 21 20 21H4C3.45 21 3 20.55 3 20V10.5Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                ) : item.icon === "box" ? (
                  <>
                    <path d="M3 7L12 3L21 7V17L12 21L3 17V7Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                    <path d="M3 7L12 11L21 7M12 11V21" stroke="currentColor" strokeWidth="1.8" />
                  </>
                ) : item.icon === "truck" ? (
                  <>
                    <rect x="2" y="6" width="12" height="10" rx="2" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M14 9H18.5L21 12V16H14V9Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                    <circle cx="7" cy="18" r="2" stroke="currentColor" strokeWidth="1.8" />
                    <circle cx="17.5" cy="18" r="2" stroke="currentColor" strokeWidth="1.8" />
                  </>
                ) : item.icon === "layers" ? (
                  <>
                    <path d="M12 3L3 8L12 13L21 8L12 3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                    <path d="M3 13L12 18L21 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M3 17.5L12 22L21 17.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </>
                ) : item.icon === "chart" ? (
                  <>
                    <path d="M4 20V14M10 20V8M16 20V11M21 20H3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </>
                ) : item.icon === "card" ? (
                  <>
                    <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M2.5 10H21.5" stroke="currentColor" strokeWidth="1.8" />
                  </>
                ) : item.icon === "users" ? (
                  <>
                    <circle cx="9" cy="8.5" r="3" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M3.5 19C3.5 15.96 5.96 13.5 9 13.5C12.04 13.5 14.5 15.96 14.5 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M16 11C17.66 11 19 9.66 19 8C19 6.34 17.66 5 16 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M17.5 14.2C19.3 14.8 20.5 16.5 20.5 18.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </>
                ) : item.icon === "key" ? (
                  <>
                    <circle cx="8" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M12 12H21M17 12V15M20 12V14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </>
                ) : (
                  <>
                    <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
                    <path
                      d="M12 2V5M12 19V22M4.93 4.93L7.05 7.05M16.95 16.95L19.07 19.07M2 12H5M19 12H22M4.93 19.07L7.05 16.95M16.95 7.05L19.07 4.93"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </>
                )}
              </svg>
              <span>{item.short}</span>
            </Link>
          );
        })}
      </aside>

      <div className="sv-shell-main">
        <header className="sv-top-capsule">
          <div className="sv-capsule-left">
            <div className="sv-brand">
              <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="32" height="32" rx="8" fill="var(--sv-accent-tint)" stroke="var(--sv-accent)" strokeWidth="2" />
                <rect x="9" y="8" width="18" height="6" rx="2" fill="var(--sv-accent)" />
                <rect x="9" y="16" width="8" height="11" rx="2" fill="var(--sv-accent-strong)" />
                <rect x="19" y="16" width="8" height="11" rx="2" fill="var(--sv-emerald)" />
              </svg>
              <div>
                <div className="sv-brand-title">{dict.brand.name}</div>
                <div className="sv-brand-sub">
                  {session ? `${session.tenant.name} (${session.tenant.code})` : dict.nav.wms}
                </div>
              </div>
            </div>

            <nav className="sv-top-nav" aria-label="Primary Top Navigation">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`sv-pill-link ${pathname === item.href ? "is-active" : ""}`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="sv-capsule-right">
            <button type="button" className="sv-btn sv-btn-subtle" id="btn-locale-toggle" onClick={toggleLocale}>
              {locale.toUpperCase()} | {locale === "en" ? "ID" : "EN"}
            </button>
            {session ? (
              <button type="button" className="sv-btn sv-btn-outline" id="btn-sign-out" onClick={handleSignOut}>
                {dict.auth.signOut}
              </button>
            ) : (
              <Link href="/login" className="sv-btn sv-btn-primary">
                {dict.auth.signInBtn}
              </Link>
            )}
          </div>
        </header>

        <main>{children}</main>
      </div>
    </div>
  );
}
