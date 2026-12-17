import enDict from "@stockvera/i18n/locales/en/common.json";

export default function PosShellHomePage() {
  return (
    <main className="pos-shell">
      <header className="pos-capsule">
        <div>
          <strong style={{ fontSize: 18 }}>{enDict.brand.name} POS</strong>
          <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
            Spatial Glass Foundation (Geist + JetBrains Mono + Offline IndexedDB Ready)
          </div>
        </div>
        <span className="pos-badge">{enDict.pos.status.online}</span>
      </header>

      <section className="pos-panel">
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Offline-First POS PWA Shell (Phase 0 Ready)</h1>
        <p style={{ color: "var(--sv-text-muted)", fontSize: 14, marginTop: 8 }}>
          Configured with locked Spatial Glass tokens, self-hosted Geist typography, tabular numeric prices,
          and bilingual dictionaries ahead of Phase 3 Dexie.js + Serwist sync engine implementation.
        </p>
        <div className="numeric-cell" style={{ fontSize: 28, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 12 }}>
          Rp14,000
        </div>
      </section>
    </main>
  );
}
