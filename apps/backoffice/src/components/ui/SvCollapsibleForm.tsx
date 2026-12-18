"use client";

import React, { useEffect, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";

interface SvCollapsibleFormProps {
  id?: string;
  title: string;
  subtitle?: string;
  buttonLabel?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export function SvCollapsibleForm({
  id,
  title,
  subtitle,
  buttonLabel,
  defaultOpen,
  children,
}: SvCollapsibleFormProps) {
  const { dict, workspaceSettings } = useAppearance();
  const initial = defaultOpen ?? workspaceSettings.default_forms_expanded;
  const [open, setOpen] = useState(initial);

  useEffect(() => {
    if (defaultOpen === undefined) {
      setOpen(workspaceSettings.default_forms_expanded);
    }
  }, [workspaceSettings.default_forms_expanded, defaultOpen]);

  return (
    <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: open ? 14 : 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ fontSize: 16, fontWeight: 800 }}>{title}</h2>
          {subtitle ? <p className="sv-muted" style={{ margin: "2px 0 0" }}>{subtitle}</p> : null}
        </div>
        <button
          type="button"
          id={id ? `${id}-toggle` : undefined}
          className={`sv-btn ${open ? "sv-btn-outline" : "sv-btn-primary"}`}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? dict.common.collapseForm : buttonLabel || dict.common.expandForm}
        </button>
      </div>
      {open ? <div style={{ borderTop: "1px solid var(--sv-border)", paddingTop: 14 }}>{children}</div> : null}
    </section>
  );
}
