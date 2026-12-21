import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Stockvera: Multi-Tenant WMS and Offline-First POS Engineering Portfolio";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
          background: "linear-gradient(135deg, #E6ECF5 0%, #F8FAFC 52%, #DCEBFA 100%)",
          color: "#0F172A",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: "#1D4ED8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#FFFFFF",
              fontSize: 30,
              fontWeight: 800,
            }}
          >
            S
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 36, fontWeight: 800, letterSpacing: -1 }}>Stockvera</span>
            <span style={{ fontSize: 20, color: "#475569" }}>stockvera.dealnu.web.id</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 960 }}>
          <div style={{ fontSize: 54, fontWeight: 800, lineHeight: 1.12, letterSpacing: -1.5 }}>
            Multi-Tenant WMS &amp; Offline-First POS Architecture
          </div>
          <div style={{ fontSize: 26, color: "#334155", lineHeight: 1.4 }}>
            Go 1.24 Modular Monolith, PostgreSQL 17 FORCE RLS, immutable stock ledger, exact decimal math, and Spatial Glass UI.
          </div>
        </div>

        <div style={{ display: "flex", gap: 16, fontSize: 20, fontWeight: 700, color: "#1D4ED8" }}>
          <span>Go 1.24</span>
          <span>|</span>
          <span>PostgreSQL 17 RLS</span>
          <span>|</span>
          <span>Redis 7</span>
          <span>|</span>
          <span>Next.js 15 PWA</span>
          <span>|</span>
          <span>EN + ID</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
