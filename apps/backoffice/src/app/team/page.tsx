"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  createTeamUser,
  listTeamUsers,
  updateTeamUser,
  type TeamMemberItem,
} from "@/lib/api";

const ROLES = ["OWNER", "MANAGER", "WAREHOUSE", "CASHIER", "ACCOUNTANT"] as const;

export default function TeamPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [members, setMembers] = useState<TeamMemberItem[]>([]);
  const [planCode, setPlanCode] = useState("");
  const [maxStaff, setMaxStaff] = useState(2);

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleCode, setRoleCode] = useState("CASHIER");
  const [password, setPassword] = useState("");
  const [supervisorPin, setSupervisorPin] = useState("");
  const [prefLocale, setPrefLocale] = useState("id");

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!token) return;
    setErrorMsg(null);
    try {
      const res = await listTeamUsers(token, locale);
      setMembers(res.items || []);
      setPlanCode(res.plan_code);
      setMaxStaff(res.max_staff);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load team directory");
    }
  }, [token, locale]);

  useEffect(() => {
    if (token) {
      void loadTeam();
    }
  }, [token, loadTeam]);

  async function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await createTeamUser(
        token,
        {
          email: email.trim(),
          full_name: fullName.trim(),
          role_code: roleCode,
          password,
          supervisor_pin: supervisorPin.trim() || undefined,
          preferred_locale: prefLocale,
        },
        locale
      );
      setStatusMsg(
        isID
          ? `Akun staf ${created.email} (${created.role_code}) berhasil dibuat.`
          : `Staff member ${created.email} (${created.role_code}) created.`
      );
      setEmail("");
      setFullName("");
      setPassword("");
      setSupervisorPin("");
      await loadTeam();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add staff member");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateMember(member: TeamMemberItem, nextRole: string, nextActive: boolean) {
    if (!token) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await updateTeamUser(
        token,
        member.id,
        { role_code: nextRole, is_active: nextActive },
        locale
      );
      setStatusMsg(
        isID
          ? `Staf ${updated.email} diperbarui (${updated.role_code}, ${updated.is_active ? "Aktif" : "Nonaktif"}).`
          : `Updated ${updated.email} (${updated.role_code}, ${updated.is_active ? "Active" : "Inactive"}).`
      );
      await loadTeam();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update staff account");
    } finally {
      setBusy(false);
    }
  }

  const activeCount = members.filter((m) => m.is_active).length;

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.team.title}</h1>
          <p className="sv-muted">{dict.auth.signInTitle}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.team.title}</h1>
              <p className="sv-muted" style={{ margin: "6px 0 0", maxWidth: 740 }}>{dict.team.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="sv-badge sv-badge-accent">{planCode || session.entitlements.plan_code}</span>
              <span className="sv-badge sv-badge-emerald numeric-cell" id="team-seat-quota">
                {dict.team.quotaLabel}: {activeCount} / {maxStaff >= 100000 ? "Unlimited" : maxStaff}
              </span>
            </div>
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert" id="team-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="team-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.team.createTitle}</h2>
            <form id="form-create-staff" onSubmit={handleCreateMember} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12, alignItems: "end" }}>
              <div className="sv-field">
                <label htmlFor="staff-email">{dict.team.emailLabel}</label>
                <input
                  id="staff-email"
                  type="email"
                  className="sv-input"
                  placeholder="cashier@store.id"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="staff-name">{dict.team.fullNameLabel}</label>
                <input
                  id="staff-name"
                  type="text"
                  className="sv-input"
                  placeholder="Dewi Kasir"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="staff-role">{dict.team.roleLabel}</label>
                <select id="staff-role" className="sv-input" value={roleCode} onChange={(e) => setRoleCode(e.target.value)}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="sv-field">
                <label htmlFor="staff-password">{dict.team.passwordLabel}</label>
                <input
                  id="staff-password"
                  type="password"
                  className="sv-input"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="sv-field">
                <label htmlFor="staff-pin">{dict.team.pinLabel}</label>
                <input
                  id="staff-pin"
                  type="password"
                  className="sv-input sv-mono"
                  placeholder="Optional 8+ chars"
                  value={supervisorPin}
                  onChange={(e) => setSupervisorPin(e.target.value)}
                />
              </div>
              <div className="sv-field">
                <label htmlFor="staff-locale">Locale</label>
                <select id="staff-locale" className="sv-input" value={prefLocale} onChange={(e) => setPrefLocale(e.target.value)}>
                  <option value="en">English (en)</option>
                  <option value="id">Indonesia (id)</option>
                </select>
              </div>
              <button type="submit" id="btn-create-staff" className="sv-btn sv-btn-primary" disabled={busy}>
                {dict.team.createBtn}
              </button>
            </form>
          </section>

          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
              {isID ? `Daftar Akun Tim (${members.length})` : `Active & Archived Staff (${members.length})`}
            </h2>
            <div className="sv-table-wrap">
              <table className="sv-table">
                <thead>
                  <tr>
                    <th>{dict.team.fullNameLabel}</th>
                    <th>{dict.team.emailLabel}</th>
                    <th>{dict.team.roleLabel}</th>
                    <th>Supervisor PIN</th>
                    <th>Status</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => {
                    const isSelf = m.id === session.user.id;
                    return (
                      <tr key={m.id}>
                        <td><strong>{m.full_name}</strong></td>
                        <td className="sv-mono">{m.email}</td>
                        <td>
                          <select
                            aria-label={`Role for ${m.email}`}
                            className="sv-input"
                            style={{ padding: "5px 8px", minWidth: 130 }}
                            value={m.role_code}
                            disabled={busy || isSelf}
                            onChange={(e) => void handleUpdateMember(m, e.target.value, m.is_active)}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <span className={`sv-badge ${m.has_supervisor_pin ? "sv-badge-accent" : ""}`}>
                            {m.has_supervisor_pin ? "CONFIGURED" : "NONE"}
                          </span>
                        </td>
                        <td>
                          <span className={`sv-badge ${m.is_active ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                            {m.is_active ? dict.team.statusActive : dict.team.statusInactive}
                          </span>
                        </td>
                        <td className="num">
                          <button
                            type="button"
                            className="sv-btn sv-btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={busy || isSelf}
                            onClick={() => void handleUpdateMember(m, m.role_code, !m.is_active)}
                          >
                            {m.is_active ? dict.team.deactivateBtn : dict.team.activateBtn}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
