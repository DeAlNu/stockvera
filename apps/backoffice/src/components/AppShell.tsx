"use client";

import type { ThemePreset } from "@stockvera/design-tokens/wcag-guardrail";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { NavIcon, type NavIconName } from "@/components/NavIcons";
import { OnboardingTour } from "@/components/OnboardingTour";
import { SvConfirmModal } from "@/components/ui/SvConfirmModal";
import { SvScrollHelper } from "@/components/ui/SvScrollHelper";
import { WinterSnowfall } from "@/components/WinterSnowfall";

interface NavItem {
  href: string;
  label: string;
  short: string;
  id: string;
  icon: NavIconName;
}

interface CmdItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: () => void;
}

const CMD_THEMES: Array<{ key: ThemePreset; label: string }> = [
  { key: "pearl", label: "Pearl" },
  { key: "ceramic", label: "Ceramic" },
  { key: "arctic", label: "Arctic" },
  { key: "smoked", label: "Smoked" },
  { key: "winter", label: "Winter Frost" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { dict, locale, toggleLocale, appearance, applyAppearanceLocal, session, signOut, workspaceSettings } = useAppearance();
  const isID = locale === "id";

  const [burgerOpen, setBurgerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(false);
  const cmdItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const railRef = useRef<HTMLDivElement>(null);
  const railItemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [railIndicator, setRailIndicator] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 44,
    visible: false,
  });

  const topNavRef = useRef<HTMLElement>(null);
  const topItemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [topIndicator, setTopIndicator] = useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 60,
    visible: false,
  });

  const navItems: NavItem[] = useMemo(() => {
    const role = session?.user?.role_code;
    const isCashier = role === "CASHIER";
    const base: NavItem[] = [
      ...(isCashier
        ? []
        : [
            { href: "/dashboard", label: dict.nav.dashboard, short: dict.nav.short.dashboard, id: "rail-home", icon: "home" as NavIconName },
            { href: "/analytics", label: dict.nav.analytics, short: dict.nav.short.analytics, id: "rail-analytics", icon: "pulse" as NavIconName },
          ]),
      { href: "/catalog", label: dict.nav.catalog, short: dict.nav.short.catalog, id: "rail-catalog", icon: "box" },
      ...(isCashier ? [] : [{ href: "/wms", label: dict.nav.wms, short: dict.nav.short.wms, id: "rail-wms", icon: "truck" as NavIconName }]),
      { href: "/inventory", label: dict.nav.inventory, short: dict.nav.short.inventory, id: "rail-inventory", icon: "layers" },
      ...(isCashier ? [] : [{ href: "/reports", label: dict.nav.reports, short: dict.nav.short.reports, id: "rail-reports", icon: "chart" as NavIconName }]),
      { href: "/settings", label: dict.nav.settings, short: dict.nav.short.settings, id: "rail-settings", icon: "gear" },
      { href: "/help", label: dict.nav.help, short: dict.nav.short.help, id: "rail-help", icon: "help" },
    ];
    return base;
  }, [dict, session?.user?.role_code]);

  // Priority+ Overflow on Top Pill Navbar: keep up to 6 primary links visible; rest move to "More".
  const maxTopPrimary = 6;
  const topPrimaryItems = navItems.length > maxTopPrimary ? navItems.slice(0, maxTopPrimary) : navItems;
  const topOverflowItems = navItems.length > maxTopPrimary ? navItems.slice(maxTopPrimary) : [];

  function isNavActive(href: string): boolean {
    if (href === "/dashboard") return pathname === "/dashboard";
    if (href === "/settings") {
      return pathname.startsWith("/settings") || pathname.startsWith("/team");
    }
    return pathname.startsWith(href);
  }

  const activeItem = navItems.find((n) => isNavActive(n.href)) || navItems[0];
  const snowActive = appearance.theme_preset === "winter" && appearance.glass_custom_config?.snow_enabled !== false;
  const compactMode = appearance.compact_nav_mode || "navbar_transform";

  // Track viewport compact breakpoint (<= 960px) to transform rail smoothly into sticky navbar or burger.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 960px)");
    const sync = () => setIsCompact(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Close menus on route change.
  useEffect(() => {
    setBurgerOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  // Cmd/Ctrl+K Quick Jump Command Palette.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
        setBurgerOpen(false);
        setMoreOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Gliding indicator measurement for left Floating Rail.
  useLayoutEffect(() => {
    if (isCompact || appearance.nav_shell === "top_pill") return;
    const el = railItemRefs.current[activeItem.href];
    const container = railRef.current;
    if (!el || !container) {
      setRailIndicator((p) => ({ ...p, visible: false }));
      return;
    }
    setRailIndicator({
      top: el.offsetTop,
      height: el.offsetHeight,
      visible: true,
    });
  }, [activeItem.href, isCompact, appearance.nav_shell, locale, navItems.length]);

  // Gliding indicator measurement for Top Pill Navbar.
  useLayoutEffect(() => {
    if (appearance.nav_shell !== "top_pill") return;
    const el = topItemRefs.current[activeItem.href];
    const container = topNavRef.current;
    if (!el || !container) {
      setTopIndicator((p) => ({ ...p, visible: false }));
      return;
    }
    setTopIndicator({
      left: el.offsetLeft,
      width: el.offsetWidth,
      visible: true,
    });
  }, [activeItem.href, appearance.nav_shell, locale, navItems.length, isCompact]);

  const cmdTargets: CmdItem[] = useMemo(() => {
    const role = session?.user?.role_code;
    const isOwner = role === "OWNER";
    const isManagerOrOwner = role === "OWNER" || role === "MANAGER";
    const canOpenPos = !role || role === "OWNER" || role === "MANAGER" || role === "CASHIER";
    const posUrl = process.env.NEXT_PUBLIC_POS_URL ?? "/pos";

    const routeItems: CmdItem[] = [
      ...navItems.map((n) => ({
        id: `nav:${n.href}`,
        label: n.label,
        hint: n.href,
        keywords: `${n.label} ${n.short} ${n.href}`,
        run: () => router.push(n.href),
      })),
      {
        id: "nav:/settings/appearance",
        label: isID ? "Tema, Kaca & Warna" : "Appearance & Glass Studio",
        hint: "/settings/appearance",
        keywords: "theme glass color font appearance tema kaca warna huruf",
        run: () => router.push("/settings/appearance"),
      },
      ...(isManagerOrOwner
        ? [
            {
              id: "nav:/team",
              label: isID ? "Tim & Hak Akses (RBAC)" : "Team & Access Control",
              hint: "/team",
              keywords: "team staff user rbac role tim staf akses",
              run: () => router.push("/team"),
            },
            {
              id: "nav:/settings/integrations",
              label: isID ? "API & Marketplace" : "API & Marketplaces",
              hint: "/settings/integrations",
              keywords: "api webhook key marketplace shopee tokopedia tiktok integrasi",
              run: () => router.push("/settings/integrations"),
            },
          ]
        : []),
      ...(isOwner
        ? [
            {
              id: "nav:/settings/audit",
              label: isID ? "Log Aktivitas Staf (Owner)" : "Staff Activity Audit Log",
              hint: "/settings/audit",
              keywords: "audit log activity archive owner riwayat",
              run: () => router.push("/settings/audit"),
            },
          ]
        : []),
      {
        id: "nav:/",
        label: isID ? "Halaman Profil & Showcase" : "Product Landing & Showcase",
        hint: "/",
        keywords: "landing home showcase profile beranda profil",
        run: () => router.push("/"),
      },
    ];

    const actionItems: CmdItem[] = [
      ...(canOpenPos
        ? [
            {
              id: "action:pos",
              label: isID ? "Buka Terminal Kasir (POS)" : "Open POS Terminal",
              hint: isID ? "Aksi · /pos" : "Action · /pos",
              keywords: "pos cashier terminal kasir offline pwa",
              run: () => window.location.assign(posUrl),
            },
          ]
        : []),
      {
        id: "action:locale",
        label: isID ? "Ganti Bahasa ke English" : "Switch Language to Bahasa Indonesia",
        hint: isID ? "Aksi · ID -> EN" : "Action · EN -> ID",
        keywords: "language locale bahasa english indonesia en id i18n",
        run: () => toggleLocale(),
      },
      ...CMD_THEMES.map((t) => {
        const active = appearance.theme_preset === t.key;
        return {
          id: `theme:${t.key}`,
          label: isID ? `Ganti Tema: ${t.label}` : `Switch Theme: ${t.label}`,
          hint: active ? (isID ? "Aktif" : "Active") : isID ? "Tema" : "Theme",
          keywords: `theme preset color tema ${t.key} ${t.label}`,
          run: () => applyAppearanceLocal({ ...appearance, theme_preset: t.key }),
        };
      }),
    ];

    const all = [...routeItems, ...actionItems];
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [navItems, cmdQuery, isID, session?.user?.role_code, appearance, applyAppearanceLocal, router, toggleLocale]);

  const executeCmd = useCallback((item: CmdItem) => {
    setCmdOpen(false);
    setCmdQuery("");
    setCmdIndex(0);
    item.run();
  }, []);

  useEffect(() => {
    setCmdIndex(0);
  }, [cmdQuery, cmdOpen]);

  useEffect(() => {
    if (!cmdOpen) return;
    cmdItemRefs.current[cmdIndex]?.scrollIntoView({ block: "nearest" });
  }, [cmdIndex, cmdOpen]);

  async function handleSignOut() {
    setLogoutConfirmOpen(false);
    await signOut();
    router.push("/login");
  }

  return (
    <div className="sv-shell-frame">
      <WinterSnowfall enabled={snowActive} />

      <aside className="sv-floating-rail" data-tour="rail-nav" aria-label="Workspace Floating Rail">
        <div className="sv-rail-scroll" ref={railRef}>
          {railIndicator.visible ? (
            <span
              className="sv-rail-indicator"
              aria-hidden="true"
              style={{
                transform: `translateY(${railIndicator.top}px)`,
                height: `${railIndicator.height}px`,
              }}
            />
          ) : null}
          {navItems.map((item) => {
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                ref={(node) => {
                  railItemRefs.current[item.href] = node;
                }}
                href={item.href}
                id={item.id}
                className={`sv-rail-link ${active ? "is-active" : ""}`}
                title={item.label}
              >
                <NavIcon name={item.icon} active={active} size={20} />
                <span>{item.short}</span>
              </Link>
            );
          })}
        </div>

        {snowActive ? (
          <div className="sv-winter-snowdrift" aria-hidden="true">
            <svg viewBox="0 0 120 26" preserveAspectRatio="none" width="100%" height="26">
              <path
                d="M0,18 C14,8 28,20 44,12 C60,4 74,18 92,10 C104,5 114,12 120,14 L120,26 L0,26 Z"
                fill="rgba(255,255,255,0.92)"
              />
              <path
                d="M0,21 C20,14 38,24 62,15 C84,8 102,20 120,17 L120,26 L0,26 Z"
                fill="rgba(224,242,254,0.88)"
              />
            </svg>
          </div>
        ) : null}
      </aside>

      <div className="sv-shell-main">
        <header className="sv-top-capsule">
          <div className="sv-capsule-main-row">
            <div className="sv-capsule-left">
              {isCompact && compactMode === "burger" ? (
                <button
                  type="button"
                  id="btn-burger-menu"
                  className={`sv-burger-btn ${burgerOpen ? "is-open" : ""}`}
                  aria-label={isID ? "Buka menu navigasi" : "Toggle navigation menu"}
                  aria-expanded={burgerOpen}
                  onClick={() => setBurgerOpen((p) => !p)}
                >
                  <span />
                  <span />
                  <span />
                </button>
              ) : null}

              <Link href="/" className="sv-brand">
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
              </Link>

              <nav ref={topNavRef} className="sv-top-nav" aria-label="Primary Top Navigation">
                {topIndicator.visible ? (
                  <span
                    className="sv-pill-indicator"
                    aria-hidden="true"
                    style={{
                      transform: `translateX(${topIndicator.left}px)`,
                      width: `${topIndicator.width}px`,
                    }}
                  />
                ) : null}
                {topPrimaryItems.map((item) => {
                  const active = isNavActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      ref={(node) => {
                        topItemRefs.current[item.href] = node;
                      }}
                      href={item.href}
                      className={`sv-pill-link ${active ? "is-active" : ""}`}
                    >
                      <NavIcon name={item.icon} active={active} size={16} />
                      <span>{item.short}</span>
                    </Link>
                  );
                })}
                {topOverflowItems.length > 0 ? (
                  <div className="sv-more-wrap">
                    <button
                      type="button"
                      className={`sv-pill-link ${topOverflowItems.some((o) => isNavActive(o.href)) ? "is-active" : ""}`}
                      aria-expanded={moreOpen}
                      onClick={() => setMoreOpen((p) => !p)}
                    >
                      <span>{isID ? "Lainnya" : "More"} ({topOverflowItems.length})</span>
                    </button>
                    {moreOpen ? (
                      <div className="sv-more-menu" role="menu">
                        {topOverflowItems.map((item) => {
                          const active = isNavActive(item.href);
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              className={`sv-select-option ${active ? "is-selected" : ""}`}
                              onClick={() => setMoreOpen(false)}
                            >
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                                <NavIcon name={item.icon} active={false} size={16} />
                                {item.label}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </nav>
            </div>

            <div className="sv-capsule-right">
              <button
                type="button"
                className="sv-btn sv-btn-subtle sv-cmd-btn"
                id="btn-quick-jump"
                title={isID ? "Lompat Cepat (Ctrl+K)" : "Quick Jump (Ctrl+K)"}
                onClick={() => setCmdOpen(true)}
              >
                <span className="sv-cmd-label">{isID ? "Cari Menu" : "Jump"}</span>
                <kbd className="sv-mono" style={{ fontSize: 10, opacity: 0.72 }}>Ctrl+K</kbd>
              </button>
              <button type="button" className="sv-btn sv-btn-subtle" id="btn-locale-toggle" onClick={toggleLocale}>
                {locale.toUpperCase()} | {locale === "en" ? "ID" : "EN"}
              </button>
              {session ? (
                <button type="button" className="sv-btn sv-btn-outline" id="btn-sign-out" onClick={() => setLogoutConfirmOpen(true)}>
                  {dict.auth.signOut}
                </button>
              ) : (
                <Link href="/login" className="sv-btn sv-btn-primary">
                  {dict.auth.signInBtn}
                </Link>
              )}
            </div>
          </div>

          {/* Sticky Navbar-Transform compact strip (shown only on narrow viewports when compactMode === navbar_transform) */}
          {isCompact && compactMode === "navbar_transform" ? (
            <nav className="sv-compact-transform-strip" aria-label="Compact Sticky Navigation">
              {navItems.map((item) => {
                const active = isNavActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`sv-compact-link ${active ? "is-active" : ""}`}
                  >
                    <NavIcon name={item.icon} active={active} size={17} />
                    <span>{item.short}</span>
                  </Link>
                );
              })}
            </nav>
          ) : null}
        </header>

        <main key={pathname} className="sv-page-transition">
          {children}
        </main>
      </div>

      {/* Compact Burger Drawer */}
      {isCompact && compactMode === "burger" && burgerOpen ? (
        <div className="sv-drawer-backdrop" onClick={() => setBurgerOpen(false)}>
          <aside
            className="sv-drawer-panel"
            role="dialog"
            aria-label={isID ? "Menu Navigasi" : "Navigation Menu"}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong>{dict.brand.name}</strong>
              <button type="button" className="sv-btn sv-btn-outline" style={{ padding: "4px 10px", minHeight: 32 }} onClick={() => setBurgerOpen(false)}>
                x
              </button>
            </div>
            {navItems.map((item) => {
              const active = isNavActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`sv-drawer-link ${active ? "is-active" : ""}`}
                  onClick={() => setBurgerOpen(false)}
                >
                  <NavIcon name={item.icon} active={active} size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </aside>
        </div>
      ) : null}

      {/* Quick Jump Command Palette (Ctrl+K) */}
      {cmdOpen ? (
        <div
          className="sv-tour-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={isID ? "Palet Perintah Cepat" : "Quick Jump Command Palette"}
          onClick={() => setCmdOpen(false)}
        >
          <div className="sv-tour-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              className="sv-input"
              autoFocus
              aria-label={isID ? "Cari halaman atau perintah cepat" : "Search pages or quick actions"}
              placeholder={isID ? "Cari halaman, tema, atau aksi cepat..." : "Jump to a page, theme, or quick action..."}
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  if (cmdTargets.length > 0) setCmdIndex((prev) => (prev + 1) % cmdTargets.length);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  if (cmdTargets.length > 0) setCmdIndex((prev) => (prev - 1 + cmdTargets.length) % cmdTargets.length);
                } else if (e.key === "Enter") {
                  const selected = cmdTargets[cmdIndex];
                  if (selected) {
                    e.preventDefault();
                    executeCmd(selected);
                  }
                }
              }}
            />
            <div
              role="listbox"
              aria-label={isID ? "Hasil perintah" : "Command results"}
              style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 300, overflowY: "auto" }}
            >
              {cmdTargets.map((t, idx) => {
                const highlighted = idx === cmdIndex;
                return (
                  <button
                    key={t.id}
                    ref={(node) => {
                      cmdItemRefs.current[idx] = node;
                    }}
                    type="button"
                    role="option"
                    aria-selected={highlighted}
                    className={`sv-select-option ${highlighted ? "is-highlighted" : ""}`}
                    onMouseEnter={() => setCmdIndex(idx)}
                    onClick={() => executeCmd(t)}
                  >
                    <strong>{t.label}</strong>
                    <span className="sv-mono sv-muted" style={{ fontSize: 11 }}>{t.hint}</span>
                  </button>
                );
              })}
              {cmdTargets.length === 0 ? (
                <div className="sv-muted" style={{ padding: 10 }}>
                  {isID ? "Tidak ada menu atau aksi yang cocok." : "No matching pages or actions."}
                </div>
              ) : null}
            </div>
            <div
              className="sv-muted sv-mono"
              style={{ fontSize: 11, display: "flex", justifyContent: "space-between", borderTop: "1px solid var(--sv-border)", paddingTop: 8 }}
            >
              <span>{isID ? "↑↓ Pilih · Enter Buka · Esc Tutup" : "↑↓ Navigate · Enter Open · Esc Close"}</span>
              <span>{cmdTargets.length}</span>
            </div>
          </div>
        </div>
      ) : null}

      {session ? <OnboardingTour /> : null}
      <SvScrollHelper locale={locale} />
      <SvConfirmModal
        open={logoutConfirmOpen}
        title={isID ? "Konfirmasi Keluar" : "Confirm Sign Out"}
        description={
          isID
            ? "Apakah Anda yakin ingin keluar dari sesi Backoffice Stockvera ini? Token akses akan langsung dicabut."
            : "Are you sure you want to sign out of this Backoffice session? Your access token will be revoked immediately."
        }
        confirmLabel={dict.auth.signOut}
        cancelLabel={isID ? "Batal" : "Cancel"}
        onConfirm={() => void handleSignOut()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
