"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SvSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SvSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: SvSelectOption[];
  onChange: (nextValue: string) => void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  style?: React.CSSProperties;
}

export function SvSelect({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = "Select...",
  disabled = false,
  searchable = false,
  style,
}: SvSelectProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q))
    );
  }, [options, filter]);

  useEffect(() => {
    if (!open) {
      setFilter("");
      return;
    }
    const idx = filtered.findIndex((o) => o.value === value);
    setHighlightIdx(idx >= 0 ? idx : 0);
  }, [open, filtered, value]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(ev: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[highlightIdx];
      if (target) {
        onChange(target.value);
        setOpen(false);
      }
    }
  }

  return (
    <div ref={wrapRef} className="sv-select-wrap" style={style} onKeyDown={handleKeyDown}>
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className="sv-select-trigger"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected ? selected.label : placeholder}
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0, opacity: 0.7 }}>
          <path d="M6 9L12 15L18 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? (
        <div className="sv-select-menu" role="listbox" id={listboxId}>
          {searchable && options.length > 6 ? (
            <input
              type="text"
              className="sv-input"
              style={{ padding: "6px 10px", fontSize: 12, marginBottom: 4 }}
              placeholder="Filter..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              autoFocus
            />
          ) : null}
          {filtered.length === 0 ? (
            <div className="sv-muted" style={{ padding: "8px 10px" }}>No matching options</div>
          ) : (
            filtered.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`sv-select-option ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{opt.label}</span>
                  {opt.hint ? <span className="sv-mono sv-muted" style={{ fontSize: 11 }}>{opt.hint}</span> : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
