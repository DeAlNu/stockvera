"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { DEFAULT_APPEARANCE, type AppearancePreferences } from "@stockvera/design-tokens/wcag-guardrail";
import enDict from "@stockvera/i18n/locales/en/common.json";
import idDict from "@stockvera/i18n/locales/id/common.json";
import { fetchMe, logoutWorkspace, type SessionData } from "@/lib/api";

export type LocaleCode = "en" | "id";

const TOKEN_STORAGE_KEY = "stockvera_access_token";
const PREFS_STORAGE_KEY = "stockvera_appearance";
const LOCALE_STORAGE_KEY = "stockvera_locale";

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
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      })
      .finally(() => {
        setHydrated(true);
      });
  }, []);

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
    },
    [locale]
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
