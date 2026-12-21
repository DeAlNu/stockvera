"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { DEFAULT_APPEARANCE, type AppearancePreferences } from "@stockvera/design-tokens/wcag-guardrail";
import enDict from "@stockvera/i18n/locales/en/common.json";
import idDict from "@stockvera/i18n/locales/id/common.json";
import {
  clearStoredAccessToken,
  fetchMe,
  getStoredAccessToken,
  getUXPreferences,
  getWorkspaceSettings,
  hasSessionHint,
  logoutWorkspace,
  setStoredAccessToken,
  tryRefreshAccessToken,
  updateUXPreferences,
  type SessionData,
  type UXPreferences,
  type WorkspaceSettings,
} from "@/lib/api";

export type LocaleCode = "en" | "id";

const PREFS_STORAGE_KEY = "stockvera_appearance";
const LOCALE_STORAGE_KEY = "stockvera_locale";

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  default_forms_expanded: false,
  search_debounce_ms: 350,
  default_page_size: 25,
  audit_auto_archive_enabled: true,
  audit_archive_interval_days: 7,
  audit_retention_days: 90,
  show_billing_nav: false,
  low_stock_warn_pct: 150,
  expiry_warn_days: 30,
  expiry_critical_days: 7,
};

export const DEFAULT_UX_PREFS: UXPreferences = {
  onboarding_completed: true,
  session_mode: "device_remember",
  session_max_minutes: 480,
  idle_timeout_minutes: 0,
  dashboard_config: {
    visible_widgets: ["signals", "sales_trend", "category_valuation", "location_valuation", "movement_summary"],
    chart_days: 30,
    chart_type: "bar",
  },
};

export type PracticeScenario = "none" | "add_product" | "record_movement";

interface AppearanceContextValue {
  locale: LocaleCode;
  dict: typeof enDict;
  toggleLocale: () => void;
  appearance: AppearancePreferences;
  applyAppearanceLocal: (next: AppearancePreferences) => void;
  session: SessionData | null;
  hydrated: boolean;
  setAuthenticatedSession: (next: SessionData) => void;
  signOut: () => Promise<void>;
  workspaceSettings: WorkspaceSettings;
  setWorkspaceSettingsLocal: (next: WorkspaceSettings) => void;
  uxPrefs: UXPreferences;
  saveUXPrefs: (next: UXPreferences) => Promise<void>;
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
  practiceScenario: PracticeScenario;
  setPracticeScenario: (s: PracticeScenario) => void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function decodeJwtExpMs(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function syncDomAttributes(prefs: AppearancePreferences, locale: LocaleCode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.lang = locale;
  root.setAttribute("data-theme", prefs.theme_preset);
  root.setAttribute("data-glass", prefs.glass_intensity);
  root.setAttribute("data-shell", prefs.nav_shell);
  root.setAttribute("data-compact-nav", prefs.compact_nav_mode || "navbar_transform");
  root.setAttribute("data-font", prefs.font_family);

  if (prefs.custom_accent_hex) {
    root.style.setProperty("--sv-accent", prefs.custom_accent_hex);
    root.style.setProperty("--sv-accent-strong", prefs.custom_accent_hex);
    root.style.setProperty(
      "--sv-price-accent",
      prefs.theme_preset === "smoked" ? "#60A5FA" : prefs.custom_accent_hex
    );
  } else {
    root.style.removeProperty("--sv-accent");
    root.style.removeProperty("--sv-accent-strong");
    root.style.removeProperty("--sv-price-accent");
  }

  const custom = prefs.glass_custom_config;
  if (prefs.glass_intensity === "custom" && custom) {
    const op = typeof custom.opacity === "number" ? Math.min(1, Math.max(0.45, custom.opacity)) : 0.78;
    const blur = typeof custom.blur_px === "number" ? Math.min(36, Math.max(0, custom.blur_px)) : 18;
    const sat = typeof custom.saturation === "number" ? Math.min(240, Math.max(100, custom.saturation)) : 175;
    const ba = typeof custom.border_alpha === "number" ? Math.min(0.9, Math.max(0.1, custom.border_alpha)) : 0.5;
    const amb = typeof custom.ambient === "number" ? Math.min(2, Math.max(0, custom.ambient)) : 1.2;
    root.style.setProperty("--sv-glass-alpha", String(op));
    root.style.setProperty("--sv-glass-blur", blur === 0 ? "none" : `blur(${blur}px) saturate(${sat}%)`);
    root.style.setProperty("--sv-border-alpha", String(ba));
    root.style.setProperty("--sv-ambient-scale", String(amb));
  } else {
    root.style.removeProperty("--sv-glass-alpha");
    root.style.removeProperty("--sv-glass-blur");
    root.style.removeProperty("--sv-border-alpha");
    root.style.removeProperty("--sv-ambient-scale");
  }
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<LocaleCode>("en");
  const [appearance, setAppearance] = useState<AppearancePreferences>(DEFAULT_APPEARANCE);
  const [session, setSession] = useState<SessionData | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(DEFAULT_WORKSPACE_SETTINGS);
  const [uxPrefs, setUXPrefs] = useState<UXPreferences>(DEFAULT_UX_PREFS);
  const [tourOpen, setTourOpen] = useState(false);
  const [practiceScenario, setPracticeScenario] = useState<PracticeScenario>("none");
  const [idleWarnSec, setIdleWarnSec] = useState<number | null>(null);

  const lastActivityRef = useRef<number>(Date.now());

  const loadWorkspaceAndUX = useCallback(async (token: string, activeLoc: LocaleCode) => {
    try {
      const [ws, ux] = await Promise.all([
        getWorkspaceSettings(token, activeLoc),
        getUXPreferences(token, activeLoc),
      ]);
      setWorkspaceSettings(ws);
      setUXPrefs(ux);
      if (ux.session_mode) {
        localStorage.setItem("stockvera_session_mode", ux.session_mode);
      }
      if (!ux.onboarding_completed) {
        setTourOpen(true);
      }
    } catch {
      // Keep defaults if offline or migrating.
    }
  }, []);

  // Listen to single-flight silent token refreshes and cross-tab logouts dispatched by api.ts.
  useEffect(() => {
    function onRefreshed(ev: Event) {
      const custom = ev as CustomEvent<SessionData>;
      if (custom.detail?.access_token) {
        setSession(custom.detail);
      }
    }
    function onSignedOut() {
      setSession(null);
      setTourOpen(false);
      setPracticeScenario("none");
      setIdleWarnSec(null);
    }
    window.addEventListener("stockvera:token-refreshed", onRefreshed);
    window.addEventListener("stockvera:signed-out", onSignedOut);
    return () => {
      window.removeEventListener("stockvera:token-refreshed", onRefreshed);
      window.removeEventListener("stockvera:signed-out", onSignedOut);
    };
  }, []);

  useEffect(() => {
    const savedLoc = localStorage.getItem(LOCALE_STORAGE_KEY);
    const activeLoc: LocaleCode = savedLoc === "id" ? "id" : "en";
    setLocale(activeLoc);

    let initialPrefs = DEFAULT_APPEARANCE;
    try {
      const rawPrefs = localStorage.getItem(PREFS_STORAGE_KEY);
      if (rawPrefs) {
        initialPrefs = { ...DEFAULT_APPEARANCE, ...JSON.parse(rawPrefs) };
      }
    } catch {
      initialPrefs = DEFAULT_APPEARANCE;
    }
    setAppearance(initialPrefs);
    syncDomAttributes(initialPrefs, activeLoc);

    const token = getStoredAccessToken();
    if (!token) {
      // BUG-03: Only attempt cookie refresh when sv_has_session hint cookie exists (zero 401 console noise for anonymous visitors).
      if (!hasSessionHint()) {
        setHydrated(true);
        return;
      }
      tryRefreshAccessToken()
        .then((fresh) => {
          if (!fresh) return;
          return fetchMe(fresh, activeLoc).then((me) => {
            const merged = { ...me, access_token: fresh };
            setSession(merged);
            setAppearance(me.preferences);
            localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(me.preferences));
            syncDomAttributes(me.preferences, activeLoc);
            void loadWorkspaceAndUX(fresh, activeLoc);
          });
        })
        .catch(() => {})
        .finally(() => setHydrated(true));
      return;
    }

    fetchMe(token, activeLoc)
      .then((me) => {
        const currentTok = getStoredAccessToken() || token;
        const merged = { ...me, access_token: currentTok };
        setSession(merged);
        setAppearance(me.preferences);
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(me.preferences));
        syncDomAttributes(me.preferences, activeLoc);
        void loadWorkspaceAndUX(currentTok, activeLoc);
      })
      .catch(async () => {
        const fresh = await tryRefreshAccessToken();
        if (fresh) {
          try {
            const me = await fetchMe(fresh, activeLoc);
            const merged = { ...me, access_token: fresh };
            setSession(merged);
            setAppearance(me.preferences);
            syncDomAttributes(me.preferences, activeLoc);
            void loadWorkspaceAndUX(fresh, activeLoc);
            return;
          } catch {
            clearStoredAccessToken();
          }
        } else {
          clearStoredAccessToken();
        }
      })
      .finally(() => {
        setHydrated(true);
      });
  }, [loadWorkspaceAndUX]);

  // Proactive silent refresh 90 seconds before JWT expires so idle users never see 401 kicks.
  useEffect(() => {
    const token = session?.access_token;
    if (!token) return;
    const expMs = decodeJwtExpMs(token);
    if (!expMs) return;
    const refreshIn = Math.max(10_000, expMs - Date.now() - 90_000);
    const timer = window.setTimeout(() => {
      void tryRefreshAccessToken();
    }, refreshIn);
    return () => window.clearTimeout(timer);
  }, [session?.access_token]);

  const signOut = useCallback(async () => {
    const token = session?.access_token || getStoredAccessToken() || undefined;
    try {
      await logoutWorkspace(token, locale);
    } catch {
      // Clear local session regardless of server reachability.
    }
    clearStoredAccessToken();
    setSession(null);
    setTourOpen(false);
    setPracticeScenario("none");
    setIdleWarnSec(null);
  }, [locale, session]);

  // Configurable per-user idle auto-logout watcher (disabled by default when idle_timeout_minutes === 0).
  useEffect(() => {
    const idleMin = uxPrefs.idle_timeout_minutes ?? 0;
    if (!session || idleMin <= 0) {
      setIdleWarnSec(null);
      return;
    }
    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
      setIdleWarnSec(null);
    };
    const evs: Array<keyof WindowEventMap> = ["mousemove", "keydown", "scroll", "touchstart", "click"];
    evs.forEach((e) => window.addEventListener(e, markActive, { passive: true }));

    const interval = window.setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      const limitSec = idleMin * 60;
      const remain = limitSec - elapsedSec;
      if (remain <= 0) {
        void signOut();
      } else if (remain <= 60) {
        setIdleWarnSec(remain);
      } else {
        setIdleWarnSec(null);
      }
    }, 5000);

    return () => {
      evs.forEach((e) => window.removeEventListener(e, markActive));
      window.clearInterval(interval);
    };
  }, [session, uxPrefs.idle_timeout_minutes, signOut]);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: LocaleCode = prev === "en" ? "id" : "en";
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
      syncDomAttributes(appearance, next);
      return next;
    });
  }, [appearance]);

  const applyAppearanceLocal = useCallback(
    (next: AppearancePreferences) => {
      setAppearance(next);
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      syncDomAttributes(next, locale);
      setSession((prev) => (prev ? { ...prev, preferences: next } : prev));
    },
    [locale]
  );

  const setAuthenticatedSession = useCallback(
    (next: SessionData) => {
      setStoredAccessToken(next.access_token, next.session_mode);
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next.preferences));
      setSession(next);
      setAppearance(next.preferences);
      syncDomAttributes(next.preferences, locale);
      lastActivityRef.current = Date.now();
      setIdleWarnSec(null);
      void loadWorkspaceAndUX(next.access_token, locale);
    },
    [locale, loadWorkspaceAndUX]
  );

  const saveUXPrefs = useCallback(
    async (next: UXPreferences) => {
      setUXPrefs(next);
      if (next.session_mode) {
        localStorage.setItem("stockvera_session_mode", next.session_mode);
        const curTok = getStoredAccessToken();
        if (curTok) setStoredAccessToken(curTok, next.session_mode);
      }
      const token = session?.access_token || getStoredAccessToken();
      if (!token) return;
      try {
        const saved = await updateUXPreferences(token, next, locale);
        setUXPrefs(saved);
      } catch {
        // Optimistically kept locally.
      }
    },
    [session?.access_token, locale]
  );

  return (
    <AppearanceContext.Provider
      value={{
        locale,
        dict: locale === "id" ? idDict : enDict,
        toggleLocale,
        appearance,
        applyAppearanceLocal,
        session,
        hydrated,
        setAuthenticatedSession,
        signOut,
        workspaceSettings,
        setWorkspaceSettingsLocal: setWorkspaceSettings,
        uxPrefs,
        saveUXPrefs,
        tourOpen,
        setTourOpen,
        practiceScenario,
        setPracticeScenario,
      }}
    >
      {children}
      {idleWarnSec !== null ? (
        <div className="sv-tour-backdrop" role="alertdialog" aria-modal="true" style={{ zIndex: 200 }}>
          <div className="sv-tour-modal" style={{ maxWidth: 420 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800 }}>
              {locale === "id" ? "Sesi Akan Berakhir Karena Tidak Ada Aktivitas" : "Session Expiring Due to Inactivity"}
            </h2>
            <p className="sv-muted" style={{ margin: 0 }}>
              {locale === "id"
                ? `Anda akan keluar otomatis dalam ${idleWarnSec} detik sesuai pengaturan keamanan sesi Anda.`
                : `You will be signed out automatically in ${idleWarnSec} seconds based on your session timeout policy.`}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" className="sv-btn sv-btn-outline" onClick={() => void signOut()}>
                {locale === "id" ? "Keluar Sekarang" : "Sign Out"}
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                onClick={() => {
                  lastActivityRef.current = Date.now();
                  setIdleWarnSec(null);
                  void tryRefreshAccessToken();
                }}
              >
                {locale === "id" ? "Tetap Masuk" : "Stay Signed In"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const ctx = useContext(AppearanceContext);
  if (!ctx) {
    throw new Error("useAppearance must be used inside AppearanceProvider");
  }
  return ctx;
}
