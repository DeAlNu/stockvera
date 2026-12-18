"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { OnboardingTour } from "@/components/OnboardingTour";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { dict, locale, toggleLocale, session, signOut, workspaceSettings } = useAppearance();

  const navItems = [
    { href: "/", label: dict.nav.dashboard, short: dict.nav.short.dashboard, id: "rail-home", icon: "home" },
    { href: "/catalog", label: dict.nav.catalog, short: dict.nav.short.catalog, id: "rail-catalog", icon: "box" },
    { href: "/wms", label: dict.nav.wms, short: dict.nav.short.wms, id: "rail-wms", icon: "truck" },
    { href: "/inventory", label: dict.nav.inventory, short: dict.nav.short.inventory, id: "rail-inventory", icon: "layers" },
    { href: "/reports", label: dict.nav.reports, short: dict.nav.short.reports, id: "rail-reports", icon: "chart" },
    { href: "/settings", label: dict.nav.settings, short: dict.nav.short.settings, id: "rail-settings", icon: "gear" },
    { href: "/help", label: dict.nav.help, short: dict.nav.short.help, id: "rail-help", icon: "help" },
  ];

  if (workspaceSettings.show_billing_nav) {
    navItems.splice(5, 0, {
      href: "/billing",
      label: dict.nav.billing,
      short: dict.nav.short.billing,
      id: "rail-billing",
      icon: "card",
    });
  }

  function isNavActive(href: string): boolean {
    if (href === "/") return pathname === "/";
    if (href === "/settings") {
      return pathname.startsWith("/settings") || pathname.startsWith("/team");
    }
    return pathname.startsWith(href);
  }

  async function handleSignOut() {
    await signOut();
    router.push("/login");
  }

  return (
    <div className="sv-shell-frame">
      <aside className="sv-floating-rail" aria-label="Workspace Floating Rail">
        {navItems.map((item) => {
          const active = isNavActive(item.href);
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
                  <path d="M4 20V14M10 20V8M16 20V11M21 20H3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                ) : item.icon === "card" ? (
                  <>
                    <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M2.5 10H21.5" stroke="currentColor" strokeWidth="1.8" />
                  </>
                ) : item.icon === "help" ? (
                  <>
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M9.5 9.5C9.5 8.1 10.6 7 12 7C13.4 7 14.5 8.1 14.5 9.4C14.5 10.6 13.4 11.2 12.4 11.8C12.1 12 12 12.3 12 13V13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="12" cy="16.8" r="1" fill="currentColor" />
                  </>
                ) : (
                  <>
                    <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
                    <path
                      d="M12 2V4.5M12 19.5V22M4.93 4.93L6.7 6.7M17.3 17.3L19.07 19.07M2 12H4.5M19.5 12H22M4.93 19.07L6.7 17.3M17.3 6.7L19.07 4.93"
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
                  className={`sv-pill-link ${isNavActive(item.href) ? "is-active" : ""}`}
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

      {session ? <OnboardingTour /> : null}
    </div>
  );
}
