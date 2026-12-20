"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { loginWorkspace, registerWorkspace } from "@/lib/api";

const DEMO_ROLES = [
  { key: "owner", label: "Owner", email: "owner@demomart.stockvera.id" },
  { key: "manager", label: "Manager", email: "manager@demomart.stockvera.id" },
  { key: "warehouse", label: "Gudang / WMS", email: "warehouse@demomart.stockvera.id" },
  { key: "cashier", label: "Kasir Sudirman", email: "cashier@demomart.stockvera.id" },
  { key: "accountant", label: "Akuntan", email: "accountant@demomart.stockvera.id" },
];

export default function LoginPage() {
  const router = useRouter();
  const { dict, locale, toggleLocale, setAuthenticatedSession } = useAppearance();
  const isID = locale === "id";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [tenantCode, setTenantCode] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currency, setCurrency] = useState("IDR");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const demoKey = params.get("demo");
    if (demoKey) {
      const matched = DEMO_ROLES.find((r) => r.key === demoKey.toLowerCase()) || DEMO_ROLES[0];
      setMode("login");
      setTenantCode("demo-mart");
      setEmail(matched.email);
      setPassword("DemoStockvera2026!");
    }
  }, []);

  function fillDemo(demoEmail: string) {
    setMode("login");
    setErrorMsg(null);
    setTenantCode("demo-mart");
    setEmail(demoEmail);
    setPassword("DemoStockvera2026!");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const session =
        mode === "register"
          ? await registerWorkspace(
              {
                tenant_code: tenantCode,
                tenant_name: tenantName,
                full_name: fullName,
                email,
                password,
                locale,
                currency,
              },
              locale
            )
          : await loginWorkspace(
              {
                tenant_code: tenantCode,
                email,
                password,
              },
              locale
            );

      setAuthenticatedSession(session);
      router.push("/dashboard");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}>
      <div className="sv-panel" style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div className="sv-brand">
            <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="32" height="32" rx="8" fill="var(--sv-accent-tint)" stroke="var(--sv-accent)" strokeWidth="2" />
              <rect x="9" y="8" width="18" height="6" rx="2" fill="var(--sv-accent)" />
              <rect x="9" y="16" width="8" height="11" rx="2" fill="var(--sv-accent-strong)" />
              <rect x="19" y="16" width="8" height="11" rx="2" fill="var(--sv-emerald)" />
            </svg>
            <div>
              <div className="sv-brand-title">{dict.brand.name}</div>
              <div className="sv-brand-sub">{mode === "register" ? dict.auth.registerTitle : dict.auth.signInTitle}</div>
            </div>
          </div>

          <button type="button" className="sv-btn sv-btn-subtle" id="btn-auth-locale" onClick={toggleLocale}>
            {locale.toUpperCase()}
          </button>
        </div>

        {errorMsg ? (
          <div className="sv-error-box" role="alert" id="auth-error-banner">
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="sv-field">
            <label htmlFor="input-tenant-code">{dict.auth.workspaceCode}</label>
            <input
              id="input-tenant-code"
              className="sv-input sv-mono"
              value={tenantCode}
              onChange={(e) => setTenantCode(e.target.value)}
              placeholder="e.g. demo-mart"
              required
            />
          </div>

          {mode === "register" ? (
            <>
              <div className="sv-field">
                <label htmlFor="input-tenant-name">{dict.auth.workspaceName}</label>
                <input
                  id="input-tenant-name"
                  className="sv-input"
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  placeholder="Demo Mart Retail"
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="input-full-name">{dict.auth.fullName}</label>
                <input
                  id="input-full-name"
                  className="sv-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aldi Pratama"
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="input-currency">Currency</label>
                <select id="input-currency" className="sv-input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="IDR">IDR (Indonesian Rupiah)</option>
                  <option value="USD">USD (US Dollar)</option>
                </select>
              </div>
            </>
          ) : null}

          <div className="sv-field">
            <label htmlFor="input-email">{dict.auth.email}</label>
            <input
              id="input-email"
              type="email"
              className="sv-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@company.com"
              required
            />
          </div>

          <div className="sv-field">
            <label htmlFor="input-password">{dict.auth.password}</label>
            <input
              id="input-password"
              type="password"
              minLength={8}
              className="sv-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 characters"
              required
            />
          </div>

          <button type="submit" className="sv-btn sv-btn-primary" id="btn-auth-submit" disabled={loading} style={{ minHeight: 46, marginTop: 4 }}>
            {loading ? "..." : mode === "register" ? dict.auth.createWorkspaceBtn : dict.auth.signInBtn}
          </button>
        </form>

        <button
          type="button"
          id="btn-switch-auth-mode"
          className="sv-btn sv-btn-outline"
          onClick={() => {
            setErrorMsg(null);
            setMode((m) => (m === "login" ? "register" : "login"));
          }}
        >
          {mode === "login" ? dict.auth.switchToRegister : dict.auth.switchToLogin}
        </button>

        {mode === "login" ? (
          <div style={{ borderTop: "1px solid var(--sv-border)", paddingTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="sv-muted" style={{ fontSize: 12, fontWeight: 700 }}>
              {isID ? "Akses Cepat Simulasi Portofolio (demo-mart):" : "One-Click Portfolio Demo Presets (demo-mart):"}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {DEMO_ROLES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className="sv-chip"
                  style={{ fontSize: 11.5, padding: "5px 10px" }}
                  onClick={() => fillDemo(r.email)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div style={{ textAlign: "center", paddingTop: 4 }}>
          <Link href="/" className="sv-muted" style={{ fontSize: 12.5, textDecoration: "underline" }}>
            {isID ? "Kembali ke Halaman Utama & Profil Stockvera" : "Back to Stockvera Product Showcase"}
          </Link>
        </div>
      </div>
    </div>
  );
}
