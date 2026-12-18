"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { DEFAULT_APPEARANCE, type AppearancePreferences } from "@stockvera/design-tokens/wcag-guardrail";
import enDict from "@stockvera/i18n/locales/en/common.json";
import idDict from "@stockvera/i18n/locales/id/common.json";
import {
  fetchMe,
  getUXPreferences,
  getWorkspaceSettings,
  logoutWorkspace,
  updateUXPreferences,
  type SessionData,
  type UXPreferences,
  type WorkspaceSettings,
} from "@/lib/api";

export type LocaleCode = "en" | "id";

const TOKEN_STORAGE_KEY = "stockvera_access_token";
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
  dashboard_config: {
    visible_widgets: ["signals", "sales_trend", "category_valuation", "location_valuation", "movement_summary"],
    chart_days: 30,
    chart_type: "bar",
  },
};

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
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function syncDomAttributes(prefs: AppearancePreferences, locale: LocaleCode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.lang = locale;
  root.setAttribute("data-theme", prefs.theme_preset);
  root.setAttribute("data-glass", prefs.glass_intensity);
  root.setAttribute("data-shell", prefs.nav_shell);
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
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<LocaleCode>("en");
  const [appearance, setAppearance] = useState<AppearancePreferences>(DEFAULT_APPEARANCE);
  const [session, setSession] = useState<SessionData | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(DEFAULT_WORKSPACE_SETTINGS);
  const [uxPrefs, setUXPrefs] = useState<UXPreferences>(DEFAULT_UX_PREFS);
  const [tourOpen, setTourOpen] = useState(false);

  const loadWorkspaceAndUX = useCallback(async (token: string, activeLoc: LocaleCode) => {
    try {
      const [ws, ux] = await Promise.all([
        getWorkspaceSettings(token, activeLoc),
        getUXPreferences(token, activeLoc),
      ]);
      setWorkspaceSettings(ws);
      setUXPrefs(ux);
      if (!ux.onboarding_completed) {
        setTourOpen(true);
      }
    } catch {
      // Non-fatal: keep defaults if offline or migrating.
    }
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

    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setHydrated(true);
      return;
    }

    fetchMe(token, activeLoc)
      .then((me) => {
        const merged = { ...me, access_token: token };
        setSession(merged);
        setAppearance(me.preferences);
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(me.preferences));
        syncDomAttributes(me.preferences, activeLoc);
        void loadWorkspaceAndUX(token, activeLoc);
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      })
      .finally(() => {
        setHydrated(true);
      });
  }, [loadWorkspaceAndUX]);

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
      localStorage.setItem(TOKEN_STORAGE_KEY, next.access_token);
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next.preferences));
      setSession(next);
      setAppearance(next.preferences);
      syncDomAttributes(next.preferences, locale);
      void loadWorkspaceAndUX(next.access_token, locale);
    },
    [locale, loadWorkspaceAndUX]
  );

  const saveUXPrefs = useCallback(
    async (next: UXPreferences) => {
      setUXPrefs(next);
      const token = session?.access_token;
      if (!token) return;
      try {
        const saved = await updateUXPreferences(token, next, locale);
        setUXPrefs(saved);
      } catch {
        // Optimistically kept locally
      }
    },
    [session?.access_token, locale]
  );

  const signOut = useCallback(async () => {
    const token = session?.access_token || localStorage.getItem(TOKEN_STORAGE_KEY) || undefined;
    try {
      await logoutWorkspace(token, locale);
    } catch {
      // Clear local session regardless of server reachability.
    }
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setSession(null);
    setTourOpen(false);
  }, [locale, session]);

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
      }}
    >
      {children}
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
