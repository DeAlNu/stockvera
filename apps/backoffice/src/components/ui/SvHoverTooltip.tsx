"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface SvHoverTooltipProps {
  visible: boolean;
  x: number;
  y: number;
  children: React.ReactNode;
}

export function SvHoverTooltip({ visible, x, y, children }: SvHoverTooltipProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !visible) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const estW = 260;
  const estH = 120;

  let left = x + 16;
  let top = y + 16;
  if (left + estW > vw - 12) {
    left = Math.max(12, x - estW - 14);
  }
  if (top + estH > vh - 12) {
    top = Math.max(12, y - estH - 12);
  }

  return createPortal(
    <div
      className="sv-floating-tooltip"
      role="status"
      aria-live="polite"
      style={{
        left: `${left}px`,
        top: `${top}px`,
      }}
    >
      {children}
    </div>,
    document.body
  );
}
