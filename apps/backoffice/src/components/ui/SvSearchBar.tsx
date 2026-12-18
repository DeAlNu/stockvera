"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";

interface SvSearchBarProps {
  id?: string;
  value: string;
  onSearch: (query: string) => void;
  placeholder?: string;
  debounceMs?: number;
  style?: React.CSSProperties;
}

export function SvSearchBar({
  id,
  value,
  onSearch,
  placeholder,
  debounceMs,
  style,
}: SvSearchBarProps) {
  const { dict, workspaceSettings } = useAppearance();
  const [draft, setDraft] = useState(value);
  const effectiveDebounce = debounceMs ?? workspaceSettings.search_debounce_ms ?? 350;
  const lastSubmittedRef = useRef(value);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(value);
    lastSubmittedRef.current = value;
  }, [value]);

  useEffect(() => {
    if (draft === lastSubmittedRef.current) return;
    timerRef.current = window.setTimeout(() => {
      lastSubmittedRef.current = draft;
      onSearch(draft);
    }, effectiveDebounce);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [draft, effectiveDebounce, onSearch]);

  function commitNow(next: string) {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    lastSubmittedRef.current = next;
    onSearch(next);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        commitNow(draft);
      }}
      style={{ display: "flex", gap: 8, alignItems: "center", flex: "1 1 260px", maxWidth: 460, ...style }}
    >
      <input
        id={id}
        type="text"
        className="sv-input"
        placeholder={placeholder || dict.common.searchPlaceholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label={placeholder || dict.common.searchPlaceholder}
      />
      <button type="submit" className="sv-btn sv-btn-primary" style={{ whiteSpace: "nowrap" }}>
        {dict.common.searchBtn}
      </button>
      {draft ? (
        <button
          type="button"
          className="sv-btn sv-btn-outline"
          style={{ whiteSpace: "nowrap" }}
          onClick={() => {
            setDraft("");
            commitNow("");
          }}
        >
          {dict.common.clearBtn}
        </button>
      ) : null}
    </form>
  );
}
