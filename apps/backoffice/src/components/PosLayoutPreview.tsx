"use client";

import type { PosViewMode } from "@stockvera/design-tokens/wcag-guardrail";
import React from "react";

export function PosLayoutPreview({ mode }: { mode: PosViewMode }) {
  return (
    <div className={`sv-pos-sim sv-pos-sim-${mode}`} aria-hidden="true">
      <div className="sv-pos-sim-main">
        {mode === "visual_grid" ? (
          <div className="sv-sim-grid">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`sv-sim-card sv-sim-pulse-${i % 3}`}>
                <span className="sv-sim-thumb" />
                <span className="sv-sim-line" />
                <span className="sv-sim-price" />
              </div>
            ))}
          </div>
        ) : mode === "compact_list" ? (
          <div className="sv-sim-list">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={`sv-sim-row sv-sim-pulse-${i % 3}`}>
                <span className="sv-sim-dot" />
                <span className="sv-sim-line" style={{ width: "54%" }} />
                <span className="sv-sim-price" style={{ width: "22%" }} />
              </div>
            ))}
          </div>
        ) : mode === "large_tiles" ? (
          <div className="sv-sim-tiles">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`sv-sim-tile sv-sim-pulse-${i % 2}`}>
                <span className="sv-sim-line" style={{ width: "68%" }} />
                <span className="sv-sim-price" style={{ width: "42%" }} />
              </div>
            ))}
          </div>
        ) : (
          <div className="sv-sim-table">
            <div className="sv-sim-thead" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`sv-sim-trow sv-sim-pulse-${i % 4}`}>
                <span className="sv-sim-cell" style={{ width: "20%" }} />
                <span className="sv-sim-cell" style={{ width: "46%" }} />
                <span className="sv-sim-cell" style={{ width: "14%" }} />
                <span className="sv-sim-price" style={{ width: "16%" }} />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="sv-pos-sim-cart">
        <div className="sv-sim-cart-bar" />
        <div className="sv-sim-cart-item" />
        <div className="sv-sim-cart-item" style={{ width: "78%" }} />
        <div className="sv-sim-pay-btn" />
      </div>
    </div>
  );
}
