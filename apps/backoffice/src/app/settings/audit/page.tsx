"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SettingsTabs } from "@/components/SettingsTabs";
import { SvConfirmModal } from "@/components/ui/SvConfirmModal";
import { SvDatePicker } from "@/components/ui/SvDatePicker";
import { SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import { SortableTh, SvExportMenu, SvPaginationBar, type SortDir } from "@/components/ui/SvTableControls";
import {
  archiveAuditNow,
  getAuditArchive,
  listAuditArchives,
  listAuditLogs,
  listTeamUsers,
  type AuditArchiveDetail,
  type AuditArchiveSummary,
  type AuditLogItem,
  type TeamMemberItem,
} from "@/lib/api";
import { exportToCSV, exportToXLSX } from "@/lib/export";

export default function StaffAuditPage() {
  const { dict, locale, session, hydrated, workspaceSettings } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;
  const isOwner = session?.user.role_code === "OWNER";

  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [archives, setArchives] = useState<AuditArchiveSummary[]>([]);
  const [members, setMembers] = useState<TeamMemberItem[]>([]);
  const [selectedArchive, setSelectedArchive] = useState<AuditArchiveDetail | null>(null);

  const [search, setSearch] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState("occurred_at");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(workspaceSettings.default_page_size || 25);

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setPageSize(workspaceSettings.default_page_size || 25);
  }, [workspaceSettings.default_page_size]);

  const loadData = useCallback(async () => {
    if (!token || !isOwner) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setFetching(true);
    setErrorMsg(null);
    try {
      const [logsRes, archRes, teamRes] = await Promise.all([
        listAuditLogs(
          token,
          {
            actor_id: actorFilter || undefined,
            action: actionFilter || undefined,
            q: search || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
            sort_by: sortBy,
            sort_dir: sortDir,
            page,
            page_size: pageSize,
            signal: ctrl.signal,
          },
          locale
        ),
        listAuditArchives(token, locale, ctrl.signal),
        listTeamUsers(token, locale),
      ]);
      if (ctrl.signal.aborted) return;
      setLogs(logsRes.items || []);
      setTotal(logsRes.total || 0);
      setTotalPages(logsRes.total_pages || 1);
      setArchives(archRes.items || []);
      setMembers(teamRes.items || []);
      setInitialLoaded(true);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load audit activity");
    } finally {
      if (!ctrl.signal.aborted) {
        setFetching(false);
      }
    }
  }, [token, isOwner, actorFilter, actionFilter, search, fromDate, toDate, sortBy, sortDir, page, pageSize, locale]);

  useEffect(() => {
    if (token && isOwner) {
      void loadData();
    }
    return () => abortRef.current?.abort();
  }, [token, isOwner, loadData]);

  function handleSort(col: string) {
    setPage(1);
    if (sortBy === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "occurred_at" ? "desc" : "asc");
    }
  }

  async function handleArchiveNow() {
    if (!token) return;
    setArchiveConfirmOpen(false);
    setArchiving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const arch = await archiveAuditNow(token, 0, locale);
      setStatusMsg(
        arch.record_count === 0
          ? isID
            ? "Tidak ada log aktif baru untuk diarsipkan."
            : "No active audit entries needed archiving."
          : isID
          ? `Berhasil mengarsipkan & meringkas ${arch.record_count} aktivitas staf ke arsip.`
          : `Archived & summarized ${arch.record_count} staff activity records cleanly.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Archival failed");
    } finally {
      setArchiving(false);
    }
  }

  async function handleInspectArchive(id: string) {
    if (!token) return;
    if (selectedArchive?.id === id) {
      setSelectedArchive(null);
      return;
    }
    try {
      const detail = await getAuditArchive(token, id, locale);
      setSelectedArchive(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to inspect archive");
    }
  }

  function handleExport(kind: "csv" | "xlsx") {
    const headers = ["Timestamp", "Staff Name", "Email", "Role", "Action", "Resource", "Resource ID", "Summary", "IP"];
    const rows = logs.map((l) => [
      l.occurred_at.slice(0, 19).replace("T", " "),
      l.actor_name,
      l.actor_email,
      l.actor_role,
      l.action,
      l.resource_type,
      l.resource_id,
      l.summary,
      l.ip_address,
    ]);
    if (kind === "csv") {
      exportToCSV("stockvera-staff-audit-logs.csv", headers, rows);
    } else {
      exportToXLSX("stockvera-staff-audit-logs.xlsx", [{ name: "Staff Activity", headers, rows }]);
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <SvSkeletonTable rows={6} cols={6} />
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.audit.title}</h1>
          <p className="sv-muted">{dict.auth.signInTitle}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : !isOwner ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SettingsTabs />
          <section className="sv-panel">
            <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.audit.title}</h1>
            <p className="sv-muted" style={{ marginTop: 8 }}>{dict.audit.ownerOnlyNote}</p>
          </section>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.audit.title}</h1>
              <p className="sv-muted" style={{ margin: "6px 0 0", maxWidth: 740 }}>{dict.audit.subtitle}</p>
            </div>
            <button
              type="button"
              id="btn-archive-audit-now"
              className="sv-btn sv-btn-primary"
              disabled={archiving}
              onClick={() => setArchiveConfirmOpen(true)}
            >
              {archiving ? dict.audit.archiving : dict.audit.archiveNowBtn}
            </button>
          </section>

          <SettingsTabs />

          <div className="sv-signal-card is-info">
            <strong>{dict.audit.advisoryTitle}</strong>
            <span style={{ fontSize: 13 }}>
              {dict.audit.advisoryBody} ({isID ? "Interval saat ini:" : "Current interval:"}{" "}
              <strong>{workspaceSettings.audit_archive_interval_days}d</strong>,{" "}
              {isID ? "Auto-Archive:" : "Auto-Archive:"}{" "}
              <strong>{workspaceSettings.audit_auto_archive_enabled ? "ON" : "OFF"}</strong>)
            </span>
          </div>

          {errorMsg ? <div className="sv-error-box" role="alert">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
              <SvSearchBar
                id="audit-search"
                value={search}
                onSearch={(qStr) => {
                  setPage(1);
                  setSearch(qStr);
                }}
              />
              <div style={{ width: 200 }}>
                <SvSelect
                  ariaLabel="Filter by Staff"
                  value={actorFilter}
                  searchable
                  onChange={(v) => {
                    setPage(1);
                    setActorFilter(v);
                  }}
                  options={[
                    { value: "", label: isID ? "Semua Staf" : "All Staff" },
                    ...members.map((m) => ({ value: m.id, label: m.full_name, hint: m.role_code })),
                  ]}
                />
              </div>
              <div style={{ width: 190 }}>
                <SvSelect
                  ariaLabel="Filter by Action"
                  value={actionFilter}
                  onChange={(v) => {
                    setPage(1);
                    setActionFilter(v);
                  }}
                  options={[
                    { value: "", label: isID ? "Semua Aksi" : "All Actions" },
                    { value: "PRODUCT_CREATE", label: "PRODUCT_CREATE" },
                    { value: "INVENTORY_MOVEMENT", label: "INVENTORY_MOVEMENT" },
                    { value: "WMS_GRN_POST", label: "WMS_GRN_POST" },
                    { value: "WMS_TRANSFER_DISPATCH", label: "WMS_TRANSFER_DISPATCH" },
                    { value: "WMS_OPNAME_APPROVE", label: "WMS_OPNAME_APPROVE" },
                    { value: "WMS_BATCH_RECEIVE", label: "WMS_BATCH_RECEIVE" },
                    { value: "POS_ORDER_SYNC", label: "POS_ORDER_SYNC" },
                    { value: "POS_ORDER_RETURN", label: "POS_ORDER_RETURN" },
                    { value: "TEAM_USER_CREATE", label: "TEAM_USER_CREATE" },
                    { value: "WORKSPACE_SETTINGS_UPDATE", label: "WORKSPACE_SETTINGS_UPDATE" },
                  ]}
                />
              </div>
              <SvDatePicker
                id="audit-from-date"
                ariaLabel={isID ? "Dari tanggal" : "From date"}
                locale={locale}
                value={fromDate}
                allowClear
                onChange={(v) => {
                  setPage(1);
                  setFromDate(v);
                }}
                style={{ width: 165 }}
              />
              <SvDatePicker
                id="audit-to-date"
                ariaLabel={isID ? "Sampai tanggal" : "To date"}
                locale={locale}
                value={toDate}
                allowClear
                onChange={(v) => {
                  setPage(1);
                  setToDate(v);
                }}
                style={{ width: 165 }}
              />
              <SvExportMenu
                disabled={logs.length === 0}
                onCSV={() => handleExport("csv")}
                onXLSX={() => handleExport("xlsx")}
              />
            </div>

            <SvTopProgress active={fetching} label={dict.common.refreshing} />

            {!initialLoaded ? (
              <SvSkeletonTable rows={5} cols={6} />
            ) : logs.length === 0 ? (
              <p className="sv-muted">{dict.audit.emptyLogs}</p>
            ) : (
              <div className={fetching ? "sv-refetching" : undefined}>
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <SortableTh label={isID ? "Waktu" : "Timestamp"} sortKey="occurred_at" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={isID ? "Staf" : "Staff"} sortKey="actor_name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <th>Role</th>
                        <SortableTh label={isID ? "Aksi" : "Action"} sortKey="action" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={isID ? "Modul" : "Resource"} sortKey="resource_type" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <th>{isID ? "Detail Aktivitas" : "Detail"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td className="sv-mono">{l.occurred_at.slice(0, 19).replace("T", " ")}</td>
                          <td>
                            <strong>{l.actor_name}</strong>
                            <div className="sv-muted sv-mono" style={{ fontSize: 11 }}>{l.actor_email}</div>
                          </td>
                          <td><span className="sv-badge sv-badge-accent">{l.actor_role}</span></td>
                          <td className="sv-mono"><strong>{l.action}</strong></td>
                          <td className="sv-mono">{l.resource_type}</td>
                          <td>{l.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <SvPaginationBar
                  page={page}
                  totalPages={totalPages}
                  total={total}
                  pageSize={pageSize}
                  onPageChange={(nextP) => setPage(nextP)}
                  onPageSizeChange={(sz) => {
                    setPage(1);
                    setPageSize(sz);
                  }}
                />
              </div>
            )}
          </section>

          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800 }}>{dict.audit.archivesTitle} ({archives.length})</h2>
            {archives.length === 0 ? (
              <p className="sv-muted">{dict.audit.emptyArchives}</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {archives.map((a) => (
                  <article key={a.id} className="sv-panel" style={{ padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <strong className="sv-mono">
                          {a.period_start.slice(0, 10)} to {a.period_end.slice(0, 10)}
                        </strong>
                        <span className="sv-badge sv-badge-emerald numeric-cell" style={{ marginLeft: 10 }}>
                          {a.record_count} {isID ? "log diarsipkan" : "records"}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="sv-btn sv-btn-outline"
                        style={{ padding: "5px 12px", minHeight: 32, fontSize: 12 }}
                        onClick={() => void handleInspectArchive(a.id)}
                      >
                        {selectedArchive?.id === a.id
                          ? dict.common.close
                          : isID
                          ? "Buka Rincian Arsip"
                          : "Inspect Snapshot"}
                      </button>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      {Object.entries(a.summary_by_action).map(([act, cnt]) => (
                        <span key={act} className="sv-badge sv-badge-accent sv-mono">
                          {act}: {cnt}
                        </span>
                      ))}
                    </div>

                    {selectedArchive?.id === a.id ? (
                      <div className="sv-table-wrap" style={{ marginTop: 12 }}>
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <th>Time</th>
                              <th>Staff</th>
                              <th>Action</th>
                              <th>Summary</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedArchive.archived_entries.map((entry) => (
                              <tr key={entry.id}>
                                <td className="sv-mono">{entry.occurred_at.slice(0, 19).replace("T", " ")}</td>
                                <td>{entry.actor_name} ({entry.actor_role})</td>
                                <td className="sv-mono">{entry.action}</td>
                                <td>{entry.summary}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      <SvConfirmModal
        open={archiveConfirmOpen}
        title={isID ? "Konfirmasi Arsip Log Aktivitas" : "Confirm Audit Log Archival"}
        description={
          isID
            ? "Semua log aktivitas staf aktif saat ini akan diringkas dan dipindahkan ke arsip terkompresi. Data tetap tersimpan utuh di tabel arsip."
            : "All currently active staff audit entries will be summarized and moved into the compressed archive table. Records remain intact."
        }
        confirmLabel={dict.audit.archiveNowBtn}
        cancelLabel={isID ? "Batal" : "Cancel"}
        busy={archiving}
        onConfirm={() => void handleArchiveNow()}
        onCancel={() => setArchiveConfirmOpen(false)}
      />
    </AppShell>
  );
}
