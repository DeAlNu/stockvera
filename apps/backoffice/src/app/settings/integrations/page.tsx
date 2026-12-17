"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  createAPIKey,
  createWebhook,
  deleteWebhook,
  listAPIKeys,
  listWebhookDeliveries,
  listWebhooks,
  revokeAPIKey,
  sendTestWebhook,
  type APIKeyItem,
  type WebhookDeliveryItem,
  type WebhookEndpointItem,
} from "@/lib/api";

export default function IntegrationsPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const token = session?.access_token;

  const [apiKeys, setApiKeys] = useState<APIKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpointItem[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryItem[]>([]);
  const [keyName, setKeyName] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setErrorMsg(null);
    try {
      const [kRes, wRes, dRes] = await Promise.all([
        listAPIKeys(token, locale),
        listWebhooks(token, locale),
        listWebhookDeliveries(token, locale),
      ]);
      setApiKeys(kRes.items || []);
      setWebhooks(wRes.items || []);
      setDeliveries(dRes.items || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load integrations");
    }
  }, [token, locale]);

  useEffect(() => {
    if (token) {
      void loadAll();
    }
  }, [token, loadAll]);

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !keyName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await createAPIKey(token, { name: keyName.trim(), scopes: ["inventory:read", "catalog:read"] }, locale);
      setRevealedKey(created.plaintext_key);
      setKeyName("");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create API key");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !webhookUrl.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await createWebhook(
        token,
        { url: webhookUrl.trim(), event_types: ["inventory.stock_changed", "webhook.test"] },
        locale
      );
      setRevealedSecret(created.secret);
      setWebhookUrl("");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to register webhook");
    } finally {
      setBusy(false);
    }
  }

  async function handleTestWebhook() {
    if (!token) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await sendTestWebhook(token, locale);
      setStatusMsg(`Test webhook event ${res.event_id.slice(0, 8)} ${res.status}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send test webhook");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section className="sv-panel">
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.integrations.title}</h1>
          <p className="sv-muted" style={{ marginTop: 6, marginBottom: 0 }}>{dict.integrations.subtitle}</p>
          {statusMsg && <div className="sv-badge sv-badge-emerald" style={{ marginTop: 12 }}>{statusMsg}</div>}
          {errorMsg && <div className="sv-error-box" style={{ marginTop: 12 }}>{errorMsg}</div>}
        </section>

        {hydrated && !session ? (
          <section className="sv-panel">
            <p className="sv-muted">{dict.auth.signInTitle}</p>
            <Link href="/login" className="sv-btn sv-btn-primary" style={{ marginTop: 10 }}>
              {dict.auth.signInBtn}
            </Link>
          </section>
        ) : (
          <>
            <section className="sv-grid-2">
              <article className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>{dict.integrations.createKeyTitle}</h2>
                <form onSubmit={handleCreateKey} style={{ display: "flex", gap: 8 }}>
                  <input
                    type="text"
                    id="input-api-key-name"
                    className="sv-input"
                    placeholder={dict.integrations.keyNamePlaceholder}
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    required
                  />
                  <button type="submit" id="btn-create-api-key" className="sv-btn sv-btn-primary" disabled={busy}>
                    {dict.integrations.createKeyBtn}
                  </button>
                </form>

                {revealedKey && (
                  <div className="sv-badge sv-badge-emerald" style={{ flexDirection: "column", alignItems: "flex-start", padding: 12 }}>
                    <span>{dict.integrations.copyOnceWarning}</span>
                    <code className="sv-mono" id="revealed-api-key" style={{ fontSize: 13, wordBreak: "break-all" }}>
                      {revealedKey}
                    </code>
                  </div>
                )}

                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Prefix</th>
                        <th>Status</th>
                        <th className="num">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {apiKeys.map((k) => (
                        <tr key={k.id}>
                          <td style={{ fontWeight: 600 }}>{k.name}</td>
                          <td className="sv-mono">{k.key_prefix}...</td>
                          <td>
                            <span className={`sv-badge ${k.revoked_at ? "sv-badge-crimson" : "sv-badge-emerald"}`}>
                              {k.revoked_at ? dict.integrations.revokedBadge : "Active"}
                            </span>
                          </td>
                          <td className="num">
                            {!k.revoked_at && (
                              <button
                                type="button"
                                className="sv-btn sv-btn-outline"
                                style={{ padding: "5px 10px", fontSize: 12 }}
                                onClick={async () => {
                                  if (!token) return;
                                  await revokeAPIKey(token, k.id, locale);
                                  await loadAll();
                                }}
                              >
                                {dict.integrations.revokeBtn}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>

              <article className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ fontSize: 17, fontWeight: 700 }}>{dict.integrations.registerWebhookTitle}</h2>
                  <button
                    type="button"
                    id="btn-send-test-webhook"
                    className="sv-btn sv-btn-outline"
                    disabled={busy || webhooks.length === 0}
                    onClick={() => void handleTestWebhook()}
                  >
                    {dict.integrations.sendTestBtn}
                  </button>
                </div>

                <form onSubmit={handleCreateWebhook} style={{ display: "flex", gap: 8 }}>
                  <input
                    type="url"
                    id="input-webhook-url"
                    className="sv-input"
                    placeholder={dict.integrations.webhookUrlPlaceholder}
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    required
                  />
                  <button type="submit" id="btn-create-webhook" className="sv-btn sv-btn-primary" disabled={busy}>
                    {dict.integrations.registerWebhookBtn}
                  </button>
                </form>

                {revealedSecret && (
                  <div className="sv-badge sv-badge-accent" style={{ flexDirection: "column", alignItems: "flex-start", padding: 12 }}>
                    <span>HMAC Signing Secret (save securely):</span>
                    <code className="sv-mono" style={{ fontSize: 12, wordBreak: "break-all" }}>{revealedSecret}</code>
                  </div>
                )}

                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>Endpoint URL</th>
                        <th>Secret</th>
                        <th className="num">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {webhooks.map((ep) => (
                        <tr key={ep.id}>
                          <td className="sv-mono" style={{ wordBreak: "break-all" }}>{ep.url}</td>
                          <td className="sv-mono">{ep.secret_hint}</td>
                          <td className="num">
                            <button
                              type="button"
                              className="sv-btn sv-btn-outline"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={async () => {
                                if (!token) return;
                                await deleteWebhook(token, ep.id, locale);
                                await loadAll();
                              }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            </section>

            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>{dict.integrations.deliveriesTitle}</h2>
              {deliveries.length === 0 ? (
                <p className="sv-muted">{dict.integrations.emptyDeliveries}</p>
              ) : (
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Target URL</th>
                        <th>HTTP Status</th>
                        <th>Delivered At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deliveries.map((d) => (
                        <tr key={d.id}>
                          <td className="sv-mono">{d.event_type}</td>
                          <td className="sv-mono" style={{ wordBreak: "break-all" }}>{d.endpoint_url}</td>
                          <td>
                            <span className={`sv-badge ${d.status_code && d.status_code >= 200 && d.status_code < 300 ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                              {d.status_code ?? (d.error_message || "ERR")}
                            </span>
                          </td>
                          <td className="sv-mono">{d.delivered_at.slice(0, 19).replace("T", " ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
