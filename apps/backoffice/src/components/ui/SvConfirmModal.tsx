"use client";

import React, { useEffect } from "react";
import { createPortal } from "react-dom";

export interface ConfirmDiffItem {
  label: string;
  before: string;
  after: string;
}

interface SvConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  changes?: ConfirmDiffItem[];
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function SvConfirmModal({
  open,
  title,
  description,
  changes = [],
  confirmLabel = "Simpan Perubahan",
  cancelLabel = "Batal",
  busy = false,
  onConfirm,
  onCancel,
}: SvConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="sv-tour-backdrop" role="alertdialog" aria-modal="true" style={{ zIndex: 240 }} onClick={() => !busy && onCancel()}>
      <div className="sv-tour-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <h2 style={{ fontSize: 19, fontWeight: 800 }}>{title}</h2>
        <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>{description}</p>

        {changes.length > 0 ? (
          <div className="sv-confirm-diff-list">
            {changes.map((c, idx) => (
              <div key={idx} className="sv-confirm-diff-row">
                <strong style={{ fontSize: 12.5 }}>{c.label}</strong>
                <div style={{ fontSize: 12, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="sv-badge" style={{ background: "var(--sv-subtle)", color: "var(--sv-text-muted)" }}>{c.before}</span>
                  <span className="sv-muted">-&gt;</span>
                  <span className="sv-badge sv-badge-accent">{c.after}</span>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
          <button type="button" className="sv-btn sv-btn-outline" id="btn-confirm-cancel" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="sv-btn sv-btn-primary" id="btn-confirm-save" disabled={busy} onClick={onConfirm}>
            {busy ? "..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
