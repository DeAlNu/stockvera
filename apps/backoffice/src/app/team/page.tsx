"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SettingsTabs } from "@/components/SettingsTabs";
import { SvCollapsibleForm } from "@/components/ui/SvCollapsibleForm";
import { SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import { SortableTh, SvExportMenu, type SortDir } from "@/components/ui/SvTableControls";
import {
  createTeamUser,
  listTeamUsers,
  updateTeamUser,
  type TeamMemberItem,
} from "@/lib/api";
import { exportToCSV, exportToXLSX } from "@/lib/export";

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

  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("full_name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!token) return;
    setFetching(true);
    setErrorMsg(null);
    try {
      const res = await listTeamUsers(token, locale);
      setMembers(res.items || []);
      setPlanCode(res.plan_code);
      setMaxStaff(res.max_staff);
      setInitialLoaded(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load team directory");
    } finally {
      setFetching(false);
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

  function handleSort(col: string) {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  }

  const processedMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? members.filter(
          (m) =>
            m.full_name.toLowerCase().includes(q) ||
            m.email.toLowerCase().includes(q) ||
            m.role_code.toLowerCase().includes(q)
        )
      : [...members];

    filtered.sort((a, b) => {
      const cmp =
        sortBy === "email"
          ? a.email.localeCompare(b.email)
          : sortBy === "role_code"
          ? a.role_code.localeCompare(b.role_code)
          : a.full_name.localeCompare(b.full_name);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return filtered;
  }, [members, search, sortBy, sortDir]);

  function handleExport(kind: "csv" | "xlsx") {
    const headers = ["Full Name", "Email", "Role", "Locale", "Supervisor PIN", "Status"];
    const rows = processedMembers.map((m) => [
      m.full_name,
      m.email,
      m.role_code,
      m.preferred_locale,
      m.has_supervisor_pin ? "CONFIGURED" : "NONE",
      m.is_active ? "Active" : "Inactive",
    ]);
    if (kind === "csv") {
      exportToCSV("stockvera-team.csv", headers, rows);
    } else {
      exportToXLSX("stockvera-team.xlsx", [{ name: "Team Directory", headers, rows }]);
    }
  }

  const activeCount = members.filter((m) => m.is_active).length;

  return (
    <AppShell>
      {!hydrated ? (
        <SvSkeletonTable rows={5} cols={6} />
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.team.title}</h1>
          <p className="sv-muted">{dict.auth.signInTitle}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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

          <SettingsTabs />

          {errorMsg ? <div className="sv-error-box" role="alert" id="team-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="team-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <SvCollapsibleForm
            id="team-add-staff"
            title={dict.team.createTitle}
            buttonLabel={dict.team.createBtn}
          >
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
                <SvSelect
                  id="staff-role"
                  ariaLabel={dict.team.roleLabel}
                  value={roleCode}
                  onChange={setRoleCode}
                  options={ROLES.map((r) => ({ value: r, label: r }))}
                />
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
                <SvSelect
                  id="staff-locale"
                  ariaLabel="Preferred Locale"
                  value={prefLocale}
                  onChange={setPrefLocale}
                  options={[
                    { value: "en", label: "English (en)" },
                    { value: "id", label: "Indonesia (id)" },
                  ]}
                />
              </div>
              <button type="submit" id="btn-create-staff" className="sv-btn sv-btn-primary" disabled={busy}>
                {dict.team.createBtn}
              </button>
            </form>
          </SvCollapsibleForm>

          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? `Daftar Akun Tim (${processedMembers.length})` : `Active & Archived Staff (${processedMembers.length})`}
              </h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <SvSearchBar id="team-search" value={search} onSearch={setSearch} />
                <SvExportMenu
                  disabled={processedMembers.length === 0}
                  onCSV={() => handleExport("csv")}
                  onXLSX={() => handleExport("xlsx")}
                />
              </div>
            </div>

            <SvTopProgress active={fetching} label={dict.common.refreshing} />

            {!initialLoaded ? (
              <SvSkeletonTable rows={4} cols={6} />
            ) : (
              <div className={fetching ? "sv-refetching" : undefined}>
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <SortableTh label={dict.team.fullNameLabel} sortKey="full_name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={dict.team.emailLabel} sortKey="email" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={dict.team.roleLabel} sortKey="role_code" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <th>Supervisor PIN</th>
                        <th>Status</th>
                        <th className="num">{isID ? "Aksi" : "Action"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processedMembers.map((m) => {
                        const isSelf = m.id === session.user.id;
                        return (
                          <tr key={m.id}>
                            <td><strong>{m.full_name}</strong></td>
                            <td className="sv-mono">{m.email}</td>
                            <td style={{ minWidth: 155 }}>
                              <SvSelect
                                ariaLabel={`Role for ${m.email}`}
                                value={m.role_code}
                                disabled={busy || isSelf}
                                onChange={(val) => void handleUpdateMember(m, val, m.is_active)}
                                options={ROLES.map((r) => ({ value: r, label: r }))}
                              />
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
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
