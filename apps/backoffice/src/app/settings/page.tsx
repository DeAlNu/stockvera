"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SettingsTabs } from "@/components/SettingsTabs";
import { SvSelect } from "@/components/ui/SvSelect";
import { updateWorkspaceSettings, type WorkspaceSettings } from "@/lib/api";

export default function SettingsHubPage() {
  const { dict, locale, session, hydrated, workspaceSettings, setWorkspaceSettingsLocal, uxPrefs, saveUXPrefs, setTourOpen } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;
  const canEdit = session?.user.role_code === "OWNER" || session?.user.role_code === "MANAGER";

  const [draft, setDraft] = useState<WorkspaceSettings>(workspaceSettings);
  const [sessionMode, setSessionMode] = useState<string>(uxPrefs.session_mode || "device_remember");
  const [sessionMaxMin, setSessionMaxMin] = useState<number>(uxPrefs.session_max_minutes || 480);
  const [idleTimeoutMin, setIdleTimeoutMin] = useState<number>(uxPrefs.idle_timeout_minutes ?? 0);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(workspaceSettings);
  }, [workspaceSettings]);

  useEffect(() => {
    setSessionMode(uxPrefs.session_mode || "device_remember");
    setSessionMaxMin(uxPrefs.session_max_minutes || 480);
    setIdleTimeoutMin(uxPrefs.idle_timeout_minutes ?? 0);
  }, [uxPrefs.session_mode, uxPrefs.session_max_minutes, uxPrefs.idle_timeout_minutes]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await saveUXPrefs({
        ...uxPrefs,
        session_mode: sessionMode as "device_remember" | "tab_session" | "strict_duration",
        session_max_minutes: sessionMaxMin,
        idle_timeout_minutes: idleTimeoutMin,
      });
      if (canEdit) {
        const saved = await updateWorkspaceSettings(token, draft, locale);
        setWorkspaceSettingsLocal(saved);
        setDraft(saved);
      }
      setStatusMsg(isID ? "Pengaturan workspace & kebijakan sesi Anda berhasil disimpan." : "Workspace settings & session policy saved.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save workspace settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.settingsHub.title}</h1>
          <p className="sv-muted">{dict.auth.signInTitle}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.settingsHub.title}</h1>
              <p className="sv-muted" style={{ margin: "6px 0 0", maxWidth: 740 }}>{dict.settingsHub.subtitle}</p>
            </div>
            <button
              type="button"
              id="btn-replay-onboarding-settings"
              className="sv-btn sv-btn-outline"
              onClick={() => setTourOpen(true)}
            >
              {dict.settingsHub.replayTourBtn}
            </button>
          </section>

          <SettingsTabs />

          {errorMsg ? <div className="sv-error-box" role="alert">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="sv-grid-2">
              <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                  {isID ? "Perilaku Form, Pencarian & Tabel" : "Forms, Search & Table UX"}
                </h2>

                <div className="sv-field">
                  <label htmlFor="cfg-forms-mode">
                    {isID ? "Tampilan Default Form Input (Produk Baru, PO, Mutasi, Batch)" : "Default Input Form Behavior (New Product, PO, Batch)"}
                  </label>
                  <SvSelect
                    id="cfg-forms-mode"
                    value={draft.default_forms_expanded ? "expanded" : "collapsed"}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, default_forms_expanded: v === "expanded" }))}
                    options={[
                      {
                        value: "collapsed",
                        label: isID ? "Terlipat Rapi Secara Default (Direkomendasikan)" : "Collapsed Until Clicked (Recommended)",
                      },
                      {
                        value: "expanded",
                        label: isID ? "Langsung Terbuka di Atas Tabel" : "Always Expanded Above Tables",
                      },
                    ]}
                  />
                </div>

                <div className="sv-field">
                  <label htmlFor="cfg-debounce">
                    {isID ? "Jeda Otomatis Pencarian (Debounce)" : "Search Input Debounce Delay"}
                  </label>
                  <SvSelect
                    id="cfg-debounce"
                    value={String(draft.search_debounce_ms)}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, search_debounce_ms: Number(v) }))}
                    options={[
                      { value: "200", label: isID ? "Cepat (200 ms)" : "Fast (200 ms)" },
                      { value: "350", label: isID ? "Seimbang (350 ms - Standar)" : "Balanced (350 ms - Default)" },
                      { value: "600", label: isID ? "Nyaman Mengetik Lambat (600 ms)" : "Relaxed (600 ms)" },
                      { value: "1000", label: isID ? "Hemat Request (1000 ms)" : "Conservative (1000 ms)" },
                    ]}
                  />
                </div>

                <div className="sv-field">
                  <label htmlFor="cfg-page-size">
                    {isID ? "Jumlah Baris Default per Halaman" : "Default Table Rows Per Page"}
                  </label>
                  <SvSelect
                    id="cfg-page-size"
                    value={String(draft.default_page_size)}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, default_page_size: Number(v) }))}
                    options={[
                      { value: "10", label: "10" },
                      { value: "25", label: "25 (Default)" },
                      { value: "50", label: "50" },
                      { value: "100", label: "100" },
                    ]}
                  />
                </div>
              </section>

              <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                  {isID ? "Sinyal Stok, Kedaluwarsa FEFO & Modul Billing" : "Stock Health Thresholds & Navigation"}
                </h2>

                <div className="sv-aligned-field-row">
                  <div className="sv-field">
                    <label htmlFor="cfg-low-pct">{isID ? "Ambang Reorder (%)" : "Reorder Warning (%)"}</label>
                    <input
                      id="cfg-low-pct"
                      type="number"
                      min={100}
                      max={500}
                      className="sv-input numeric-cell"
                      disabled={!canEdit}
                      value={draft.low_stock_warn_pct}
                      onChange={(e) => setDraft((d) => ({ ...d, low_stock_warn_pct: Number(e.target.value) || 150 }))}
                    />
                  </div>
                  <div className="sv-field">
                    <label htmlFor="cfg-exp-crit">{isID ? "Kritis FEFO (Hari)" : "FEFO Critical (Days)"}</label>
                    <input
                      id="cfg-exp-crit"
                      type="number"
                      min={1}
                      max={30}
                      className="sv-input numeric-cell"
                      disabled={!canEdit}
                      value={draft.expiry_critical_days}
                      onChange={(e) => setDraft((d) => ({ ...d, expiry_critical_days: Number(e.target.value) || 7 }))}
                    />
                  </div>
                  <div className="sv-field">
                    <label htmlFor="cfg-exp-warn">{isID ? "Peringatan FEFO (Hari)" : "FEFO Warning (Days)"}</label>
                    <input
                      id="cfg-exp-warn"
                      type="number"
                      min={7}
                      max={180}
                      className="sv-input numeric-cell"
                      disabled={!canEdit}
                      value={draft.expiry_warn_days}
                      onChange={(e) => setDraft((d) => ({ ...d, expiry_warn_days: Number(e.target.value) || 30 }))}
                    />
                  </div>
                </div>

                <div className="sv-field">
                  <label htmlFor="cfg-show-billing">
                    {isID ? "Tampilkan Menu Paket & Billing di Navigasi Utama" : "Show Billing & Subscription Menu in Navigation"}
                  </label>
                  <SvSelect
                    id="cfg-show-billing"
                    value={draft.show_billing_nav ? "show" : "hide"}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, show_billing_nav: v === "show" }))}
                    options={[
                      {
                        value: "hide",
                        label: isID ? "Sembunyikan (Fokus Operasional Inti)" : "Hidden (Focus on Core Operations)",
                      },
                      {
                        value: "show",
                        label: isID ? "Tampilkan di Rail & Tab Pengaturan" : "Visible in Navigation & Settings",
                      },
                    ]}
                  />
                </div>
              </section>
            </div>

            <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? "Keamanan Sesi & Auto-Logout (Per Pengguna)" : "Session Persistence & Idle Security (Per User)"}
              </h2>
              <p className="sv-muted" style={{ margin: 0 }}>
                {isID
                  ? "Atur agar Anda tidak tiba-tiba keluar saat diam lama. Sistem kini otomatis memperbarui token secara diam-diam (single-flight silent refresh) kecuali Anda memilih batasan ketat."
                  : "Prevent unexpected idle logouts. Silent single-flight refresh keeps your session alive automatically unless you opt into strict timeouts."}
              </p>
              <div className="sv-aligned-field-row">
                <div className="sv-field">
                  <label htmlFor="cfg-session-mode">{isID ? "Mode Penyimpanan Login" : "Session Persistence Mode"}</label>
                  <SvSelect
                    id="cfg-session-mode"
                    value={sessionMode}
                    onChange={setSessionMode}
                    options={[
                      { value: "device_remember", label: isID ? "Tetap Masuk di Perangkat Ini (30 Hari)" : "Keep Signed In on This Device (30d)" },
                      { value: "tab_session", label: isID ? "Selama Tab / Browser Terbuka" : "Active Browser Tab Only" },
                      { value: "strict_duration", label: isID ? "Durasi Sesi Ketat (Batas Waktu)" : "Strict Max Session Duration" },
                    ]}
                  />
                </div>
                {sessionMode === "strict_duration" ? (
                  <div className="sv-field">
                    <label htmlFor="cfg-session-max">{isID ? "Batas Maksimal Sesi" : "Max Session Length"}</label>
                    <SvSelect
                      id="cfg-session-max"
                      value={String(sessionMaxMin)}
                      onChange={(v) => setSessionMaxMin(Number(v))}
                      options={[
                        { value: "30", label: isID ? "30 Menit" : "30 Minutes" },
                        { value: "60", label: isID ? "1 Jam" : "1 Hour" },
                        { value: "240", label: isID ? "4 Jam" : "4 Hours" },
                        { value: "480", label: isID ? "8 Jam (1 Shift)" : "8 Hours (1 Shift)" },
                        { value: "1440", label: isID ? "24 Jam" : "24 Hours" },
                      ]}
                    />
                  </div>
                ) : null}
                <div className="sv-field">
                  <label htmlFor="cfg-idle-timeout">{isID ? "Auto-Logout Saat Diam (Idle)" : "Idle Auto-Logout Timer"}</label>
                  <SvSelect
                    id="cfg-idle-timeout"
                    value={String(idleTimeoutMin)}
                    onChange={(v) => setIdleTimeoutMin(Number(v))}
                    options={[
                      { value: "0", label: isID ? "Nonaktif (Jangan Keluarkan Otomatis)" : "Disabled (Never Kick on Idle)" },
                      { value: "15", label: isID ? "15 Menit" : "15 Minutes" },
                      { value: "30", label: isID ? "30 Menit" : "30 Minutes" },
                      { value: "60", label: isID ? "1 Jam" : "1 Hour" },
                      { value: "120", label: isID ? "2 Jam" : "2 Hours" },
                    ]}
                  />
                </div>
              </div>
            </section>

            <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                  {isID ? "Kebijakan Arsip Otomatis Log Aktivitas Staf" : "Automatic Staff Audit Log Archival"}
                </h2>
                <Link href="/settings/audit" className="sv-btn sv-btn-outline" style={{ padding: "6px 12px", minHeight: 34, fontSize: 12 }}>
                  {dict.settingsHub.tabAudit}
                </Link>
              </div>

              <div className="sv-signal-card is-info">
                <strong>{dict.audit.advisoryTitle}</strong>
                <span style={{ fontSize: 13 }}>{dict.audit.advisoryBody}</span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                <div className="sv-field">
                  <label htmlFor="cfg-auto-arch">{isID ? "Mode Pengarsipan Otomatis" : "Auto-Archival Worker"}</label>
                  <SvSelect
                    id="cfg-auto-arch"
                    value={draft.audit_auto_archive_enabled ? "enabled" : "disabled"}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, audit_auto_archive_enabled: v === "enabled" }))}
                    options={[
                      { value: "enabled", label: isID ? "Aktif (Arsip & Ringkas Periodik)" : "Enabled (Periodic Snapshot)" },
                      { value: "disabled", label: isID ? "Nonaktif (Manual Saja)" : "Disabled (Manual Only)" },
                    ]}
                  />
                </div>
                <div className="sv-field">
                  <label htmlFor="cfg-arch-interval">{isID ? "Interval Arsip Aktif (Hari)" : "Archive Logs Older Than (Days)"}</label>
                  <SvSelect
                    id="cfg-arch-interval"
                    value={String(draft.audit_archive_interval_days)}
                    disabled={!canEdit}
                    onChange={(v) => setDraft((d) => ({ ...d, audit_archive_interval_days: Number(v) }))}
                    options={[
                      { value: "1", label: isID ? "1 Hari (Harian - Database Paling Ringan)" : "1 Day (Daily - Minimal DB Size)" },
                      { value: "7", label: isID ? "7 Hari (Mingguan - Rekomendasi)" : "7 Days (Weekly - Recommended)" },
                      { value: "30", label: isID ? "30 Hari (Bulanan)" : "30 Days (Monthly)" },
                      { value: "90", label: isID ? "90 Hari (Kuartalan)" : "90 Days (Quarterly)" },
                    ]}
                  />
                </div>
                <div className="sv-field">
                  <label htmlFor="cfg-arch-ret">{isID ? "Retensi Simpanan Arsip (Hari)" : "Archive Retention (Days)"}</label>
                  <input
                    id="cfg-arch-ret"
                    type="number"
                    min={7}
                    max={3650}
                    className="sv-input numeric-cell"
                    disabled={!canEdit}
                    value={draft.audit_retention_days}
                    onChange={(e) => setDraft((d) => ({ ...d, audit_retention_days: Number(e.target.value) || 90 }))}
                  />
                </div>
              </div>

              {canEdit ? (
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
                  <button type="submit" id="btn-save-workspace-settings" className="sv-btn sv-btn-primary" disabled={saving}>
                    {saving ? dict.common.saving : dict.settingsHub.saveBtn}
                  </button>
                </div>
              ) : (
                <p className="sv-muted">{isID ? "Hanya Owner atau Manager yang dapat mengubah konfigurasi workspace." : "Only Owner or Manager roles can update workspace configuration."}</p>
              )}
            </section>
          </form>
        </div>
      )}
    </AppShell>
  );
}
