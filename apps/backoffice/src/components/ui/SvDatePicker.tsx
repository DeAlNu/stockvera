"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface SvDatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD
  onChange: (nextDate: string) => void;
  locale?: "en" | "id";
  ariaLabel?: string;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
}

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const WEEKDAYS_EN = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const WEEKDAYS_ID = ["Sn", "Sl", "Rb", "Km", "Jm", "Sb", "Mg"];

function parseISO(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function toISO(y: number, mZero: number, d: number): string {
  return `${y}-${String(mZero + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function todayISO(): string {
  const n = new Date();
  return toISO(n.getFullYear(), n.getMonth(), n.getDate());
}

function formatDisplay(raw: string, locale: "en" | "id"): string {
  const dt = parseISO(raw);
  if (!dt) return "";
  const months = locale === "id" ? MONTHS_ID : MONTHS_EN;
  const d = dt.getUTCDate();
  const m = months[dt.getUTCMonth()].slice(0, 3);
  const y = dt.getUTCFullYear();
  return `${String(d).padStart(2, "0")} ${m} ${y}`;
}

export function SvDatePicker({
  id,
  value,
  onChange,
  locale = "id",
  ariaLabel,
  placeholder,
  allowClear = false,
  disabled = false,
  style,
}: SvDatePickerProps) {
  const isID = locale === "id";
  const months = isID ? MONTHS_ID : MONTHS_EN;
  const weekdays = isID ? WEEKDAYS_ID : WEEKDAYS_EN;

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const initialDate = parseISO(value) || new Date();
  const [viewYear, setViewYear] = useState<number>(initialDate.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getUTCMonth());
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number }>({ left: 16 });

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const dt = parseISO(value);
    if (dt) {
      setViewYear(dt.getUTCFullYear());
      setViewMonth(dt.getUTCMonth());
    }
  }, [value]);

  const reposition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estH = 340;
    const estW = 292;
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const flipUp = spaceBelow < estH && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - estW - 8));

    if (flipUp) {
      setPos({ bottom: window.innerHeight - rect.top + 8, left });
    } else {
      setPos({ top: rect.bottom + 8, left });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    reposition();
    const onMove = () => reposition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutside);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onOutside);
    };
  }, [open, reposition]);

  const cells = useMemo(() => {
    const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1));
    const offset = (firstDay.getUTCDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const daysInPrev = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

    const list: Array<{ iso: string; day: number; outside: boolean }> = [];
    for (let i = offset - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      list.push({ iso: toISO(py, pm, d), day: d, outside: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: toISO(viewYear, viewMonth, d), day: d, outside: false });
    }
    let nextDay = 1;
    while (list.length % 7 !== 0 || list.length < 42) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      list.push({ iso: toISO(ny, nm, nextDay), day: nextDay, outside: true });
      nextDay++;
    }
    return list;
  }, [viewYear, viewMonth]);

  const today = todayISO();

  function shiftMonth(delta: number) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  }

  function applyOffsetDays(days: number) {
    const dt = new Date();
    dt.setDate(dt.getDate() + days);
    const iso = toISO(dt.getFullYear(), dt.getMonth(), dt.getDate());
    onChange(iso);
    setOpen(false);
  }

  const displayLabel = formatDisplay(value, locale) || placeholder || (isID ? "Pilih Tanggal" : "Select Date");

  return (
    <div ref={wrapRef} className="sv-datepicker-wrap" style={style}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        className="sv-select-trigger sv-datepicker-trigger"
        onClick={() => setOpen((p) => !p)}
      >
        <span className="numeric-cell" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: value ? "var(--sv-text-primary)" : "var(--sv-text-muted)" }}>
          {displayLabel}
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0, opacity: 0.78 }}>
          <rect x="3" y="4.5" width="18" height="16.5" rx="3" stroke="currentColor" strokeWidth="1.8" />
          <path d="M3 9.5H21M8 2.5V6M16 2.5V6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>

      {mounted && open
        ? createPortal(
            <div
              ref={menuRef}
              className="sv-datepicker-popover"
              role="dialog"
              aria-label={isID ? "Pemilih Tanggal" : "Calendar Date Picker"}
              style={{
                position: "fixed",
                top: pos.top !== undefined ? `${pos.top}px` : "auto",
                bottom: pos.bottom !== undefined ? `${pos.bottom}px` : "auto",
                left: `${pos.left}px`,
                right: "auto",
                zIndex: 9999,
              }}
            >
              <div className="sv-dp-header">
                <button type="button" className="sv-dp-nav-btn" aria-label={isID ? "Bulan sebelumnya" : "Previous month"} onClick={() => shiftMonth(-1)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M15 6L9 12L15 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <div className="sv-dp-title">
                  <strong>{months[viewMonth]}</strong>
                  <span className="sv-mono">{viewYear}</span>
                </div>
                <button type="button" className="sv-dp-nav-btn" aria-label={isID ? "Bulan berikutnya" : "Next month"} onClick={() => shiftMonth(1)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M9 6L15 12L9 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </div>

              <div className="sv-dp-weekdays">
                {weekdays.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>

              <div className="sv-dp-grid">
                {cells.map((cell) => {
                  const isSel = cell.iso === value;
                  const isToday = cell.iso === today;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      className={`sv-dp-day numeric-cell ${cell.outside ? "is-outside" : ""} ${isToday ? "is-today" : ""} ${isSel ? "is-selected" : ""}`}
                      onClick={() => {
                        onChange(cell.iso);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>

              <div className="sv-dp-footer">
                <div style={{ display: "flex", gap: 4 }}>
                  <button type="button" className="sv-dp-preset" onClick={() => applyOffsetDays(0)}>
                    {isID ? "Hari Ini" : "Today"}
                  </button>
                  <button type="button" className="sv-dp-preset" onClick={() => applyOffsetDays(-7)}>
                    -7H
                  </button>
                  <button type="button" className="sv-dp-preset" onClick={() => applyOffsetDays(-30)}>
                    -30H
                  </button>
                </div>
                {allowClear && value ? (
                  <button
                    type="button"
                    className="sv-dp-preset"
                    onClick={() => {
                      onChange("");
                      setOpen(false);
                    }}
                  >
                    {isID ? "Hapus" : "Clear"}
                  </button>
                ) : (
                  <button type="button" className="sv-dp-preset" onClick={() => setOpen(false)}>
                    {isID ? "Tutup" : "Close"}
                  </button>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
