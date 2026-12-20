"use client";

import React from "react";

export type NavIconName = "home" | "pulse" | "box" | "truck" | "layers" | "chart" | "card" | "gear" | "help";

interface NavIconProps {
  name: NavIconName;
  active: boolean;
  size?: number;
}

export function NavIcon({ name, active, size = 20 }: NavIconProps) {
  const sw = active ? 2.1 : 1.65;
  const fillTint = active ? "rgba(255, 255, 255, 0.24)" : "none";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`sv-nav-icon sv-nav-icon-${name} ${active ? "is-active" : ""}`}
    >
      {name === "home" ? (
        <>
          <path
            d="M3 10.5L12 3L21 10.5V20C21 20.55 20.55 21 20 21H4C3.45 21 3 20.55 3 20V10.5Z"
            fill={fillTint}
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          {active ? (
            <path d="M9.5 21V14.5H14.5V21" fill="rgba(255,255,255,0.42)" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          ) : (
            <path d="M10 21V15.5H14V21" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          )}
        </>
      ) : name === "pulse" ? (
        <>
          <rect x="3" y="4" width="18" height="16" rx="3" fill={fillTint} stroke="currentColor" strokeWidth={sw} />
          <path d="M6 13H9L11.2 8.5L13.5 16L15.6 11.5L17 13H18.5" stroke="currentColor" strokeWidth={active ? 2.1 : 1.7} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : name === "box" ? (
        <>
          <path
            d="M3 7L12 3L21 7V17L12 21L3 17V7Z"
            fill={fillTint}
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <path d="M3 7L12 11L21 7M12 11V21" stroke="currentColor" strokeWidth={sw} />
          {active ? <path d="M12 3L21 7L12 11L3 7L12 3Z" fill="rgba(255,255,255,0.34)" /> : null}
        </>
      ) : name === "truck" ? (
        <>
          <rect x="2" y="6" width="12" height="10" rx="2" fill={fillTint} stroke="currentColor" strokeWidth={sw} />
          <path
            d="M14 9H18.5L21 12V16H14V9Z"
            fill={active ? "rgba(255,255,255,0.34)" : "none"}
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <circle cx="7" cy="18" r="2" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth={sw} />
          <circle cx="17.5" cy="18" r="2" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth={sw} />
        </>
      ) : name === "layers" ? (
        <>
          <path
            d="M12 3L3 8L12 13L21 8L12 3Z"
            fill={active ? "rgba(255,255,255,0.38)" : "none"}
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <path d="M3 13L12 18L21 13" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 17.5L12 22L21 17.5" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : name === "chart" ? (
        <>
          {active ? (
            <>
              <rect x="3.5" y="13" width="3.5" height="7" rx="1" fill="rgba(255,255,255,0.45)" stroke="currentColor" strokeWidth="1.4" />
              <rect x="10.2" y="6.5" width="3.5" height="13.5" rx="1" fill="rgba(255,255,255,0.65)" stroke="currentColor" strokeWidth="1.4" />
              <rect x="17" y="10" width="3.5" height="10" rx="1" fill="rgba(255,255,255,0.45)" stroke="currentColor" strokeWidth="1.4" />
            </>
          ) : (
            <path d="M5 20V14M12 20V7M19 20V10.5M3 20H21" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          )}
        </>
      ) : name === "card" ? (
        <>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" fill={fillTint} stroke="currentColor" strokeWidth={sw} />
          <path d="M2.5 10H21.5" stroke="currentColor" strokeWidth={sw} />
          {active ? <rect x="5.5" y="13.5" width="5" height="2.2" rx="1" fill="currentColor" /> : null}
        </>
      ) : name === "help" ? (
        <>
          <circle cx="12" cy="12" r="9" fill={fillTint} stroke="currentColor" strokeWidth={sw} />
          <path
            d="M9.5 9.5C9.5 8.1 10.6 7 12 7C13.4 7 14.5 8.1 14.5 9.4C14.5 10.6 13.4 11.2 12.4 11.8C12.1 12 12 12.3 12 13V13.5"
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinecap="round"
          />
          <circle cx="12" cy="16.8" r="1.15" fill="currentColor" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="3.2" fill={active ? "rgba(255,255,255,0.45)" : "none"} stroke="currentColor" strokeWidth={sw} />
          <path
            d="M12 2V4.5M12 19.5V22M4.93 4.93L6.7 6.7M17.3 17.3L19.07 19.07M2 12H4.5M19.5 12H22M4.93 19.07L6.7 17.3M17.3 6.7L19.07 4.93"
            stroke="currentColor"
            strokeWidth={sw}
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}
