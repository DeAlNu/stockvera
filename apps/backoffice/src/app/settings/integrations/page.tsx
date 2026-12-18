"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SettingsTabs } from "@/components/SettingsTabs";
import { SvCollapsibleForm } from "@/components/ui/SvCollapsibleForm";
import { SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSelect } from "@/components/ui/SvSelect";
import {
  addChannelMapping,
  connectChannel,
  createAPIKey,
  createWebhook,
  deleteWebhook,
  listAPIKeys,
  listChannels,
  listLocations,
  listProducts,
  listWebhookDeliveries,
  listWebhooks,
  revokeAPIKey,
  sendTestWebhook,
  syncChannelStock,
  type APIKeyItem,
  type ChannelConnectionItem,
  type ChannelSyncLogItem,
  type LocationItem,
  type ProductItem,
  type WebhookDeliveryItem,
  type WebhookEndpointItem,
} from "@/lib/api";

export default function IntegrationsPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [apiKeys, setApiKeys] = useState<APIKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpointItem[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryItem[]>([]);
  const [channels, setChannels] = useState<ChannelConnectionItem[]>([]);
  const [channelLogs, setChannelLogs] = useState<ChannelSyncLogItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  const [keyName, setKeyName] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const [chCode, setChCode] = useState("SHOPEE");
  const [chShopName, setChShopName] = useState("");
  const [chShopExtId, setChShopExtId] = useState("");
  const [chLocId, setChLocId] = useState("");
  const [chBuffer, setChBuffer] = useState("2");
  const [mapProdByConn, setMapProdByConn] = useState<Record<string, string>>({});
  const [mapExtItemByConn, setMapExtItemByConn] = useState<Record<string, string>>({});
  const [mapExtSkuByConn, setMapExtSkuByConn] = useState<Record<string, string>>({});

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setFetching(true);
    setErrorMsg(null);
    try {
      const [kRes, wRes, dRes, chRes, locRes, prodRes] = await Promise.all([
        listAPIKeys(token, locale),
        listWebhooks(token, locale),
        listWebhookDeliveries(token, locale),
        listChannels(token, locale),
        listLocations(token, locale),
        listProducts(token, { page: 1, page_size: 200 }, locale),
      ]);
      setApiKeys(kRes.items || []);
      setWebhooks(wRes.items || []);
      setDeliveries(dRes.items || []);
      setChannels(chRes.connections || []);
      setChannelLogs(chRes.logs || []);
      setLocations(locRes.items || []);
      setProducts(prodRes.items || []);
      if (!chLocId && locRes.items.length > 0) {
        const wh = locRes.items.find((l) => l.location_type === "WAREHOUSE") || locRes.items[0];
        setChLocId(wh.id);
      }
      setInitialLoaded(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load integrations");
    } finally {
      setFetching(false);
    }
  }, [token, locale, chLocId]);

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

  async function handleConnectChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !chShopName.trim() || !chShopExtId.trim() || !chLocId) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await connectChannel(
        token,
        {
          channel_code: chCode,
          shop_name: chShopName.trim(),
          shop_external_id: chShopExtId.trim(),
          sync_location_id: chLocId,
          buffer_qty: chBuffer || "0",
        },
        locale
      );
      setStatusMsg(`Connected ${chCode} shop ${chShopName.trim()}.`);
      setChShopName("");
      setChShopExtId("");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to connect marketplace");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMapping(connId: string) {
    if (!token) return;
    const productId = mapProdByConn[connId] || products[0]?.id;
    const extItemId = (mapExtItemByConn[connId] || "").trim();
    const extSku = (mapExtSkuByConn[connId] || "").trim();
    if (!productId || !extItemId || !extSku) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await addChannelMapping(
        token,
        connId,
        { product_id: productId, external_item_id: extItemId, external_sku: extSku },
        locale
      );
      setStatusMsg(`SKU mapping ${extSku} saved.`);
      setMapExtItemByConn((prev) => ({ ...prev, [connId]: "" }));
      setMapExtSkuByConn((prev) => ({ ...prev, [connId]: "" }));
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to map SKU");
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncChannel(connId: string) {
    if (!token) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const log = await syncChannelStock(token, connId, locale);
      setStatusMsg(`${log.channel_code} synced ${log.items_synced} mapped SKU(s): ${log.summary}`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to sync stock");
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

        {session ? <SettingsTabs /> : null}

        {!hydrated ? (
          <SvSkeletonTable rows={5} cols={4} />
        ) : !session ? (
          <section className="sv-panel">
            <p className="sv-muted">{dict.auth.signInTitle}</p>
            <Link href="/login" className="sv-btn sv-btn-primary" style={{ marginTop: 10 }}>
              {dict.auth.signInBtn}
            </Link>
          </section>
        ) : (
          <>
            <SvTopProgress active={fetching} label={dict.common.refreshing} />

            {!initialLoaded ? (
              <SvSkeletonTable rows={5} cols={4} />
            ) : (
              <div className={fetching ? "sv-refetching" : undefined} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div className="sv-grid-2">
                  <SvCollapsibleForm
                    id="integrations-api-key"
                    title={dict.integrations.createKeyTitle}
                    buttonLabel={dict.integrations.createKeyBtn}
                  >
                    <form onSubmit={handleCreateKey} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        id="input-api-key-name"
                        className="sv-input"
                        style={{ flex: "1 1 200px" }}
                        placeholder={dict.integrations.keyNamePlaceholder}
                        value={keyName}
                        onChange={(e) => setKeyName(e.target.value)}
                        required
                      />
                      <button type="submit" id="btn-create-api-key" className="sv-btn sv-btn-primary" disabled={busy}>
                        {dict.integrations.createKeyBtn}
                      </button>
                    </form>
                  </SvCollapsibleForm>

                  <SvCollapsibleForm
                    id="integrations-webhook"
                    title={dict.integrations.registerWebhookTitle}
                    buttonLabel={dict.integrations.registerWebhookBtn}
                  >
                    <form onSubmit={handleCreateWebhook} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input
                        type="url"
                        id="input-webhook-url"
                        className="sv-input"
                        style={{ flex: "1 1 220px" }}
                        placeholder={dict.integrations.webhookUrlPlaceholder}
                        value={webhookUrl}
                        onChange={(e) => setWebhookUrl(e.target.value)}
                        required
                      />
                      <button type="submit" id="btn-create-webhook" className="sv-btn sv-btn-primary" disabled={busy}>
                        {dict.integrations.registerWebhookBtn}
                      </button>
                    </form>
                  </SvCollapsibleForm>
                </div>

                {revealedKey && (
                  <div className="sv-badge sv-badge-emerald" style={{ flexDirection: "column", alignItems: "flex-start", padding: 12 }}>
                    <span>{dict.integrations.copyOnceWarning}</span>
                    <code className="sv-mono" id="revealed-api-key" style={{ fontSize: 13, wordBreak: "break-all" }}>
                      {revealedKey}
                    </code>
                  </div>
                )}

                {revealedSecret && (
                  <div className="sv-badge sv-badge-accent" style={{ flexDirection: "column", alignItems: "flex-start", padding: 12 }}>
                    <span>HMAC Signing Secret (save securely):</span>
                    <code className="sv-mono" style={{ fontSize: 12, wordBreak: "break-all" }}>{revealedSecret}</code>
                  </div>
                )}

                <section className="sv-grid-2">
                  <article className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 700 }}>API Keys ({apiKeys.length})</h2>
                    <div className="sv-table-wrap">
                      <table className="sv-table">
                        <thead>
                          <tr>
                            <th>Name</th>
                            <th>Prefix</th>
                            <th>Status</th>
                            <th className="num">{isID ? "Aksi" : "Action"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {apiKeys.map((k) => (
                            <tr key={k.id}>
                              <td>{k.name}</td>
                              <td className="sv-mono">{k.key_prefix}</td>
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
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <h2 style={{ fontSize: 17, fontWeight: 700 }}>Webhook Endpoints ({webhooks.length})</h2>
                      <button type="button" id="btn-test-webhook" className="sv-btn sv-btn-outline" onClick={handleTestWebhook} disabled={busy}>
                        {dict.integrations.sendTestBtn}
                      </button>
                    </div>
                    <div className="sv-table-wrap">
                      <table className="sv-table">
                        <thead>
                          <tr>
                            <th>Endpoint URL</th>
                            <th>Secret</th>
                            <th className="num">{isID ? "Aksi" : "Action"}</th>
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

                <SvCollapsibleForm
                  id="integrations-connect-channel"
                  title={dict.channels.connectTitle}
                  subtitle={dict.channels.subtitle}
                  buttonLabel={dict.channels.connectBtn}
                >
                  <form id="form-connect-channel" onSubmit={handleConnectChannel} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 10, alignItems: "end" }}>
                    <div className="sv-field">
                      <label htmlFor="ch-code">{dict.channels.channelLabel}</label>
                      <SvSelect
                        id="ch-code"
                        ariaLabel={dict.channels.channelLabel}
                        value={chCode}
                        onChange={setChCode}
                        options={[
                          { value: "SHOPEE", label: "SHOPEE" },
                          { value: "TOKOPEDIA", label: "TOKOPEDIA" },
                          { value: "TIKTOK_SHOP", label: "TIKTOK_SHOP" },
                          { value: "WOOCOMMERCE", label: "WOOCOMMERCE" },
                        ]}
                      />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="ch-shop-name">{dict.channels.shopNameLabel}</label>
                      <input id="ch-shop-name" className="sv-input" placeholder="DemoMart Official" value={chShopName} onChange={(e) => setChShopName(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="ch-ext-id">{dict.channels.shopExtIdLabel}</label>
                      <input id="ch-ext-id" className="sv-input sv-mono" placeholder="SHP-9901" value={chShopExtId} onChange={(e) => setChShopExtId(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="ch-loc-id">{dict.channels.locationLabel}</label>
                      <SvSelect
                        id="ch-loc-id"
                        ariaLabel={dict.channels.locationLabel}
                        value={chLocId}
                        onChange={setChLocId}
                        options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                      />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="ch-buffer">{dict.channels.bufferLabel}</label>
                      <input id="ch-buffer" className="sv-input numeric-cell" value={chBuffer} onChange={(e) => setChBuffer(e.target.value)} required />
                    </div>
                    <button type="submit" id="btn-connect-channel" className="sv-btn sv-btn-primary" disabled={busy}>
                      {dict.channels.connectBtn}
                    </button>
                  </form>
                </SvCollapsibleForm>

                <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <h2 style={{ fontSize: 19, fontWeight: 800 }}>{dict.channels.title}</h2>
                  {channels.length === 0 ? (
                    <p className="sv-muted">{dict.channels.emptyChannels}</p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      {channels.map((ch) => (
                        <article key={ch.id} className="sv-panel" style={{ padding: 14 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                              <span className="sv-badge sv-badge-accent">{ch.channel_code}</span>
                              <strong>{ch.shop_name}</strong>
                              <span className="sv-mono sv-muted">{ch.shop_external_id}</span>
                              <span className="sv-badge sv-badge-emerald">{ch.location_code} (Buffer {Number(ch.buffer_qty)})</span>
                            </div>
                            <button
                              type="button"
                              className="sv-btn sv-btn-primary"
                              disabled={busy}
                              onClick={() => void handleSyncChannel(ch.id)}
                            >
                              {dict.channels.syncNowBtn}
                            </button>
                          </div>

                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10, alignItems: "center" }}>
                            <div style={{ width: 230 }}>
                              <SvSelect
                                ariaLabel={`Product map for ${ch.shop_name}`}
                                searchable
                                value={mapProdByConn[ch.id] || products[0]?.id || ""}
                                onChange={(val) => setMapProdByConn((prev) => ({ ...prev, [ch.id]: val }))}
                                options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                              />
                            </div>
                            <input
                              className="sv-input sv-mono"
                              style={{ width: 150 }}
                              placeholder="Ext Item ID"
                              value={mapExtItemByConn[ch.id] || ""}
                              onChange={(e) => setMapExtItemByConn((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                            />
                            <input
                              className="sv-input sv-mono"
                              style={{ width: 150 }}
                              placeholder="Ext SKU"
                              value={mapExtSkuByConn[ch.id] || ""}
                              onChange={(e) => setMapExtSkuByConn((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="sv-btn sv-btn-outline"
                              disabled={busy}
                              onClick={() => void handleAddMapping(ch.id)}
                            >
                              {dict.channels.mapSkuBtn}
                            </button>
                          </div>

                          {(ch.mappings || []).length > 0 && (
                            <div className="sv-table-wrap">
                              <table className="sv-table">
                                <thead>
                                  <tr>
                                    <th>SKU</th>
                                    <th>Product</th>
                                    <th>External Item ID</th>
                                    <th>External SKU</th>
                                    <th className="num">Last Pushed Stock</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(ch.mappings || []).map((m) => (
                                    <tr key={m.id}>
                                      <td className="sv-mono">{m.sku}</td>
                                      <td>{m.product_name}</td>
                                      <td className="sv-mono">{m.external_item_id}</td>
                                      <td className="sv-mono">{m.external_sku}</td>
                                      <td className="num numeric-cell"><strong>{Number(m.last_pushed_qty)}</strong></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )}

                  {channelLogs.length > 0 && (
                    <div>
                      <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{dict.channels.logsTitle}</h3>
                      <div className="sv-table-wrap">
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <th>Channel</th>
                              <th>Shop</th>
                              <th className="num">SKUs</th>
                              <th>Status</th>
                              <th>Summary</th>
                              <th>Synced At</th>
                            </tr>
                          </thead>
                          <tbody>
                            {channelLogs.map((l) => (
                              <tr key={l.id}>
                                <td><span className="sv-badge sv-badge-accent">{l.channel_code}</span></td>
                                <td>{l.shop_name}</td>
                                <td className="num numeric-cell">{l.items_synced}</td>
                                <td><span className="sv-badge sv-badge-emerald">{l.status}</span></td>
                                <td>{l.summary}</td>
                                <td className="sv-mono">{l.synced_at.slice(0, 19).replace("T", " ")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
