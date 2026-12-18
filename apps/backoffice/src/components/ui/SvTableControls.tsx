"use client";

import React from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvSelect } from "@/components/ui/SvSelect";

export type SortDir = "asc" | "desc";

export function SortableTh({
  label,
  sortKey,
  activeSort,
  sortDir,
  onSort,
  numeric = false,
}: {
  label: string;
  sortKey: string;
  activeSort: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
  numeric?: boolean;
}) {
  const isActive = activeSort === sortKey;
  return (
    <th className={numeric ? "num" : undefined}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        style={{
          background: "transparent",
          border: "none",
          padding: 0,
          color: isActive ? "var(--sv-accent)" : "inherit",
          font: "inherit",
          fontWeight: isActive ? 800 : 700,
          textTransform: "inherit",
          letterSpacing: "inherit",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        <span>{label}</span>
        <span aria-hidden="true" style={{ fontSize: 10, opacity: isActive ? 1 : 0.45 }}>
          {isActive ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}
        </span>
      </button>
    </th>
  );
}

export function SvPaginationBar({
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
}) {
  const { dict } = useAppearance();
  const safeTotalPages = Math.max(1, totalPages);

  return (
    <div className="sv-pagination">
      <div className="sv-muted numeric-cell">
        {dict.common.showing} <strong>{total.toLocaleString("en-US")}</strong> | {dict.common.page}{" "}
        <strong>{page}</strong> {dict.common.of} <strong>{safeTotalPages}</strong>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {onPageSizeChange ? (
          <div style={{ width: 118 }}>
            <SvSelect
              ariaLabel={dict.common.rowsPerPage}
              value={String(pageSize)}
              options={[
                { value: "10", label: "10 / page" },
                { value: "25", label: "25 / page" },
                { value: "50", label: "50 / page" },
                { value: "100", label: "100 / page" },
              ]}
              onChange={(val) => onPageSizeChange(Number(val))}
            />
          </div>
        ) : null}
        <button
          type="button"
          className="sv-btn sv-btn-outline"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          {dict.common.prev}
        </button>
        <button
          type="button"
          className="sv-btn sv-btn-outline"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
        >
          {dict.common.next}
        </button>
      </div>
    </div>
  );
}

export function SvExportMenu({
  onCSV,
  onXLSX,
  disabled = false,
}: {
  onCSV: () => void;
  onXLSX: () => void;
  disabled?: boolean;
}) {
  const { dict } = useAppearance();
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="sv-btn sv-btn-outline" disabled={disabled} onClick={onCSV}>
        {dict.common.exportCsv}
      </button>
      <button type="button" className="sv-btn sv-btn-primary" disabled={disabled} onClick={onXLSX}>
        {dict.common.exportXlsx}
      </button>
    </div>
  );
}

export function groupByKey<T>(items: T[], keyFn: (item: T) => string): Array<{ group: string; items: T[] }> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = keyFn(item) || "Other";
    const list = map.get(k);
    if (list) {
      list.push(item);
    } else {
      map.set(k, [item]);
    }
  }
  return Array.from(map.entries()).map(([group, grouped]) => ({ group, items: grouped }));
}
