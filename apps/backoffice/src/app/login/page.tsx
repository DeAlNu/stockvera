"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { createDemoSession, loginWorkspace, registerWorkspace } from "@/lib/api";

type DemoRoleKey = "owner" | "manager" | "warehouse" | "cashier" | "accountant";

const DEMO_ROLES: Array<{ key: DemoRoleKey; label: string }> = [
  { key: "owner", label: "Owner" },
  { key: "manager", label: "Manager" },
  { key: "warehouse", label: "Gudang / WMS" },
  { key: "cashier", label: "Kasir Sudirman" },
  { key: "accountant", label: "Akuntan" },
];

export default function LoginPage() {
  const router = useRouter();
  const { dict, locale, toggleLocale, session, hydrated, setAuthenticatedSession, signOut } = useAppearance();
  const isID = locale === "id";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [tenantCode, setTenantCode] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [currency, setCurrency] = useState("IDR");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const launchDemoRole = useCallback(
    async (role: DemoRoleKey) => {
      setErrorMsg(null);
      setSuccessMsg(null);
      setLoading(true);
      try {
        const nextSess = await createDemoSession(role, locale);
        setAuthenticatedSession(nextSess);
        setSuccessMsg(
          isID
            ? `Sesi demo ${nextSess.user.role_code} siap. Mengarahkan ke dasbor...`
            : `Demo ${nextSess.user.role_code} session ready. Redirecting...`
        );
        router.push("/dashboard");
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to start demo session");
      } finally {
        setLoading(false);
      }
    },
    [isID, locale, router, setAuthenticatedSession]
  );

  // Support passwordless deep-link from landing showcase (?demo=owner).
  useEffect(() => {
    if (!hydrated || session || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const demoKey = params.get("demo")?.toLowerCase();
    if (demoKey) {
      const matched = DEMO_ROLES.find((r) => r.key === demoKey) || DEMO_ROLES[0];
      void launchDemoRole(matched.key);
    }
  }, [hydrated, session, launchDemoRole]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (mode === "register") {
      if (password !== confirmPassword) {
        setErrorMsg(
          isID
            ? "Konfirmasi kata sandi tidak cocok."
            : "Password confirmation does not match."
        );
        return;
      }
      const lowPW = password.toLowerCase();
      const tc = tenantCode.trim().toLowerCase();
      const localPart = email.split("@")[0]?.trim().toLowerCase() || "";
      if ((tc.length >= 3 && lowPW.includes(tc)) || (localPart.length >= 3 && lowPW.includes(localPart))) {
        setErrorMsg(
          isID
            ? "Kata sandi tidak boleh mengandung kode workspace atau nama pengguna email."
            : "Password cannot contain your workspace code or email username."
        );
        return;
      }
    }

    setLoading(true);
    try {
      const nextSess =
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

      setAuthenticatedSession(nextSess);
      setSuccessMsg(
        isID
          ? `Berhasil masuk sebagai ${nextSess.user.full_name}. Mengarahkan...`
          : `Signed in as ${nextSess.user.full_name}. Redirecting...`
      );
      router.push("/dashboard");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}>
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
              <h1 className="sv-brand-title" style={{ margin: 0, fontSize: 18 }}>
                {dict.brand.name}
              </h1>
              <div className="sv-brand-sub">{mode === "register" ? dict.auth.registerTitle : dict.auth.signInTitle}</div>
            </div>
          </div>

          <button type="button" className="sv-btn sv-btn-subtle" id="btn-auth-locale" onClick={toggleLocale}>
            {locale.toUpperCase()}
          </button>
        </div>

        {/* U-06: Show active session card instead of blank login form when already signed in */}
        {hydrated && session ? (
          <section
            id="active-session-card"
            style={{
              border: "1px solid var(--sv-border-strong)",
              background: "var(--sv-accent-tint)",
              borderRadius: 14,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 15 }}>
              {isID ? "Sesi Aktif Ditemukan" : "Active Session Detected"}
            </strong>
            <p className="sv-muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
              {isID
                ? `Anda sedang masuk sebagai ${session.user.full_name} (${session.user.email} · ${session.user.role_code}) di ${session.tenant.name}.`
                : `You are signed in as ${session.user.full_name} (${session.user.email} · ${session.user.role_code}) in ${session.tenant.name}.`}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link href="/dashboard" className="sv-btn sv-btn-primary">
                {isID ? "Lanjutkan ke Dasbor" : "Continue to Dashboard"}
              </Link>
              <button type="button" className="sv-btn sv-btn-outline" onClick={() => void signOut()}>
                {isID ? "Keluar & Ganti Akun" : "Sign Out & Switch"}
              </button>
            </div>
          </section>
        ) : null}

        {errorMsg ? (
          <div className="sv-error-box" role="alert" id="auth-error-banner">
            {errorMsg}
          </div>
        ) : null}

        {successMsg ? (
          <div
            role="status"
            style={{
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--sv-emerald)",
              background: "var(--sv-emerald-bg)",
              color: "var(--sv-emerald-text)",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {successMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="sv-field">
            <label htmlFor="input-tenant-code">{dict.auth.workspaceCode}</label>
            <input
              id="input-tenant-code"
              name="organization"
              autoComplete="organization"
              maxLength={32}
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
                  name="tenant_name"
                  maxLength={120}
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
                  name="name"
                  autoComplete="name"
                  maxLength={120}
                  className="sv-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aldi Pratama"
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="input-currency">Currency</label>
                <select id="input-currency" name="currency" className="sv-input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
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
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              className="sv-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@company.com"
              required
            />
          </div>

          <div className="sv-field">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="input-password">{dict.auth.password}</label>
              <button
                type="button"
                className="sv-muted"
                onClick={() => setShowPassword((p) => !p)}
                style={{ background: "none", border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer", padding: "2px 4px" }}
              >
                {showPassword ? (isID ? "Sembunyikan" : "Hide") : (isID ? "Tampilkan" : "Show")}
              </button>
            </div>
            <input
              id="input-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              minLength={8}
              maxLength={128}
              className="sv-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 characters"
              required
            />
          </div>

          {mode === "register" ? (
            <div className="sv-field">
              <label htmlFor="input-confirm-password">
                {isID ? "Konfirmasi Kata Sandi" : "Confirm Password"}
              </label>
              <input
                id="input-confirm-password"
                name="confirm_password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                className="sv-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={isID ? "Ketik ulang kata sandi" : "Re-type password"}
                required
              />
            </div>
          ) : null}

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
            setSuccessMsg(null);
            setConfirmPassword("");
            setMode((m) => (m === "login" ? "register" : "login"));
          }}
        >
          {mode === "login" ? dict.auth.switchToRegister : dict.auth.switchToLogin}
        </button>

        {mode === "login" ? (
          <div style={{ borderTop: "1px solid var(--sv-border)", paddingTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="sv-muted" style={{ fontSize: 12, fontWeight: 700 }}>
              {isID
                ? "Masuk Instan Simulasi Portofolio (Tanpa Kata Sandi):"
                : "Instant Passwordless Portfolio Demo (demo-mart):"}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {DEMO_ROLES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  id={`btn-demo-${r.key}`}
                  disabled={loading}
                  className="sv-chip"
                  style={{ fontSize: 11.5, padding: "5px 10px" }}
                  onClick={() => void launchDemoRole(r.key)}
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
    </main>
  );
}
