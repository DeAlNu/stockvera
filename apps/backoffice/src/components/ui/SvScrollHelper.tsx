"use client";

import React, { useEffect, useState } from "react";

export function SvScrollHelper({ locale = "id" }: { locale?: "en" | "id" }) {
  const isID = locale === "id";
  const [visible, setVisible] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(false);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    function measure() {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight;
      if (scrollable < 200) {
        setVisible(false);
        return;
      }
      setVisible(true);
      const y = window.scrollY;
      setAtTop(y <= 24);
      setAtBottom(y >= scrollable - 24);
      setPct(Math.round(Math.min(100, Math.max(0, (y / scrollable) * 100))));
    }
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      ro.disconnect();
    };
  }, []);

  if (!visible) return null;

  return (
    <div className="sv-scroll-helper" role="group" aria-label={isID ? "Navigasi Gulir Cepat" : "Quick Scroll Controls"}>
      <button
        type="button"
        id="btn-scroll-top"
        className="sv-scroll-btn"
        disabled={atTop}
        title={isID ? `Ke Paling Atas (${pct}%)` : `Scroll to Top (${pct}%)`}
        aria-label={isID ? "Gulir ke paling atas" : "Scroll to top"}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 19V5M5 12L12 5L19 12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <span className="sv-scroll-pct numeric-cell">{pct}%</span>
      <button
        type="button"
        id="btn-scroll-bottom"
        className="sv-scroll-btn"
        disabled={atBottom}
        title={isID ? "Ke Paling Bawah" : "Scroll to Bottom"}
        aria-label={isID ? "Gulir ke paling bawah" : "Scroll to bottom"}
        onClick={() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 5V19M5 12L12 19L19 12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
