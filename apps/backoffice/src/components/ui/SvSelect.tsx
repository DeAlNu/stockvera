"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
  const [mounted, setMounted] = useState(false);
  const [filter, setFilter] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxH: number }>({
    left: 0,
    width: 200,
    maxH: 260,
  });

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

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

  const updateMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estHeight = Math.min(264, Math.max(88, options.length * 40 + (searchable && options.length > 6 ? 44 : 16)));
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const flipUp = spaceBelow < estHeight && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, 190);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

    if (flipUp) {
      setMenuPos({
        bottom: window.innerHeight - rect.top + 6,
        left,
        width,
        maxH: Math.min(260, Math.max(120, spaceAbove - 6)),
      });
    } else {
      setMenuPos({
        top: rect.bottom + 6,
        left,
        width,
        maxH: Math.min(260, Math.max(120, spaceBelow - 6)),
      });
    }
  }, [options.length, searchable]);

  useEffect(() => {
    if (!open) {
      setFilter("");
      return;
    }
    updateMenuPosition();
    const idx = filtered.findIndex((o) => o.value === value);
    setHighlightIdx(idx >= 0 ? idx : 0);

    const onScrollOrResize = () => updateMenuPosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, filtered, value, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(ev: MouseEvent) {
      const target = ev.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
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
      triggerRef.current?.focus();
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
        ref={triggerRef}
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
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          style={{ flexShrink: 0, opacity: 0.7, transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 160ms ease" }}
        >
          <path d="M6 9L12 15L18 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {mounted && open
        ? createPortal(
            <div
              ref={menuRef}
              className="sv-select-menu sv-select-portal"
              role="listbox"
              id={listboxId}
              style={{
                position: "fixed",
                top: menuPos.top !== undefined ? `${menuPos.top}px` : "auto",
                bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : "auto",
                left: `${menuPos.left}px`,
                right: "auto",
                width: `${menuPos.width}px`,
                maxHeight: `${menuPos.maxH}px`,
                zIndex: 9999,
              }}
            >
              {searchable && options.length > 6 ? (
                <input
                  type="text"
                  className="sv-input"
                  style={{ padding: "6px 10px", fontSize: 12, marginBottom: 4 }}
                  placeholder="Filter..."
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  onKeyDown={handleKeyDown}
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
                        triggerRef.current?.focus();
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{opt.label}</span>
                      {opt.hint ? <span className="sv-mono sv-muted" style={{ fontSize: 11 }}>{opt.hint}</span> : null}
                    </button>
                  );
                })
              )}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
