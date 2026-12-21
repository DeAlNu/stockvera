import Link from "next/link";

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <section className="sv-panel" style={{ maxWidth: 460, width: "100%", display: "flex", flexDirection: "column", gap: 14, textAlign: "center" }}>
        <div className="sv-mono" style={{ fontSize: 44, fontWeight: 800, color: "var(--sv-accent)" }}>
          404
        </div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Page Not Found</h1>
        <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>
          The page you requested does not exist on Stockvera. Return to the showcase or open your workspace dashboard.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 4 }}>
          <Link href="/" className="sv-btn sv-btn-primary">
            Back to Showcase
          </Link>
          <Link href="/dashboard" className="sv-btn sv-btn-outline">
            Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
