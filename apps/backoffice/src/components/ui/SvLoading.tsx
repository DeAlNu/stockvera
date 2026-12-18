"use client";

import React from "react";

export function SvTopProgress({ active, label }: { active: boolean; label?: string }) {
  if (!active) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }} aria-live="polite">
      <div className="sv-top-progress" role="progressbar" aria-label={label || "Loading"}>
        <div className="sv-top-progress-bar" />
      </div>
      {label ? (
        <span className="sv-muted" style={{ fontSize: 11, fontWeight: 600 }}>
          {label}
        </span>
      ) : null}
    </div>
  );
}

export function SvSkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="sv-grid-3" aria-busy="true" aria-label="Loading summary metrics">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="sv-skeleton" style={{ width: "48%", height: 14 }} />
          <div className="sv-skeleton" style={{ width: "72%", height: 30 }} />
          <div className="sv-skeleton" style={{ width: "60%", height: 12 }} />
        </div>
      ))}
    </div>
  );
}

export function SvSkeletonTable({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-busy="true" aria-label="Loading table rows">
      <div className="sv-skeleton" style={{ width: "36%", height: 18 }} />
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div
          key={rIdx}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap: 10,
          }}
        >
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="sv-skeleton" style={{ height: 18 }} />
          ))}
        </div>
      ))}
    </div>
  );
}
