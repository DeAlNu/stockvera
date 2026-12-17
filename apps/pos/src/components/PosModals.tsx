"use client";

import React, { useMemo, useState } from "react";
import type { HeldCartRecord, OfflineOrderQueueRecord, PosShiftRecord } from "../lib/db";
import { formatCurrency, parseDecimalScaled } from "../lib/db";
import type { OrderSummary, QRISIntent } from "../lib/pos-api";

interface QRMatrixProps {
  payload: string;
}

function DeterministicQrSvg({ payload }: QRMatrixProps) {
  const cells = useMemo(() => {
    const size = 21;
    const grid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < 7; c += 1) {
          const border = r === 0 || r === 6 || c === 0 || c === 6;
          const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = border || center;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let hash = 2166136261;
    for (let i = 0; i < payload.length; i += 1) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const inFinder =
          (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
        if (inFinder) continue;
        hash ^= (r * 31 + c) & 0xff;
        hash = Math.imul(hash, 16777619);
        grid[r][c] = (hash & 1) === 1;
      }
    }
    return grid;
  }, [payload]);

  return (
    <svg
      width="168"
      height="168"
      viewBox="0 0 21 21"
      role="img"
      aria-label="Dynamic QRIS Code"
      style={{ background: "#FFFFFF", padding: 8, borderRadius: 12, border: "1px solid var(--sv-border-strong)" }}
    >
      {cells.map((row, r) =>
        row.map((filled, c) =>
          filled ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0F172A" /> : null
        )
      )}
    </svg>
  );
}

export interface PaymentModalProps {
  open: boolean;
  currencyCode: string;
  grandTotal: string;
  isOffline: boolean;
  receiptText: string | null;
  activeMethod: "CASH" | "CARD_EDC" | "QRIS_STATIC" | "QRIS_DYNAMIC";
  onChangeMethod: (m: "CASH" | "CARD_EDC" | "QRIS_STATIC" | "QRIS_DYNAMIC") => void;
  tenderedCash: string;
  onChangeTenderedCash: (val: string) => void;
  externalRef: string;
  onChangeExternalRef: (val: string) => void;
  qrisIntent: QRISIntent | null;
  qrisStreamState: "idle" | "listening" | "paid" | "error";
  busy: boolean;
  bridgeStatus: string | null;
  onGenerateQris: () => void;
  onSimulateQrisPaid: () => void;
  onCompletePayment: () => void;
  onPrintBridge: () => void;
  onBrowserPrint: () => void;
  onNewSale: () => void;
  onClose: () => void;
  t: Record<string, string>;
}

export function PaymentModal({
  open,
  currencyCode,
  grandTotal,
  isOffline,
  receiptText,
  activeMethod,
  onChangeMethod,
  tenderedCash,
  onChangeTenderedCash,
  externalRef,
  onChangeExternalRef,
  qrisIntent,
  qrisStreamState,
  busy,
  bridgeStatus,
  onGenerateQris,
  onSimulateQrisPaid,
  onCompletePayment,
  onPrintBridge,
  onBrowserPrint,
  onNewSale,
  onClose,
  t,
}: PaymentModalProps) {
  if (!open) return null;

  const totalCents = parseDecimalScaled(grandTotal, 2);
  const tenderedCents = parseDecimalScaled(tenderedCash || "0", 2);
  const changeCents = tenderedCents > totalCents ? tenderedCents - totalCents : 0n;
  const changeStr = (Number(changeCents) / 100).toFixed(2);
  const canSubmitCash = tenderedCents >= totalCents;

  return (
    <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="pos-modal">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{receiptText ? t.receiptTitle : t.title}</h2>
          <button type="button" className="pos-btn pos-btn-sm" onClick={receiptText ? onNewSale : onClose}>
            Esc
          </button>
        </div>

        {receiptText ? (
          <>
            <pre className="pos-receipt-pre">{receiptText}</pre>
            {bridgeStatus && (
              <div className="pos-badge pos-badge-online">{bridgeStatus}</div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" className="pos-btn pos-btn-primary" onClick={onPrintBridge} disabled={busy}>
                {t.printBridge}
              </button>
              <button type="button" className="pos-btn" onClick={onBrowserPrint}>
                {t.browserPrint}
              </button>
              <button type="button" className="pos-btn pos-btn-emerald" onClick={onNewSale}>
                {t.newSale}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="pos-panel" style={{ padding: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: 600 }}>Total Due</span>
              <span className="pos-price" style={{ fontSize: 24 }}>{formatCurrency(grandTotal, currencyCode)}</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
              {(
                [
                  ["CASH", t.cash],
                  ["CARD_EDC", t.cardEdc],
                  ["QRIS_STATIC", t.qrisStatic],
                  ["QRIS_DYNAMIC", t.qrisDynamic],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  className={`pos-btn ${activeMethod === code ? "pos-btn-primary" : ""}`}
                  onClick={() => onChangeMethod(code)}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeMethod === "CASH" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  {t.tendered}
                  <input
                    type="text"
                    inputMode="decimal"
                    className="pos-input pos-mono"
                    style={{ marginTop: 6 }}
                    value={tenderedCash}
                    onChange={(e) => onChangeTenderedCash(e.target.value)}
                  />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <button
                    type="button"
                    className="pos-btn pos-btn-sm"
                    onClick={() => onChangeTenderedCash((Number(totalCents) / 100).toFixed(0))}
                  >
                    Exact
                  </button>
                  {["50000", "90000", "100000", "200000"].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className="pos-btn pos-btn-sm numeric-cell"
                      onClick={() => onChangeTenderedCash(amt)}
                    >
                      {formatCurrency(amt, currencyCode)}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 16 }}>
                  <span>{t.change}</span>
                  <span className="pos-price">{formatCurrency(changeStr, currencyCode)}</span>
                </div>
                <button
                  type="button"
                  className="pos-btn pos-btn-emerald"
                  disabled={busy || !canSubmitCash}
                  onClick={onCompletePayment}
                >
                  {t.completeOrder}
                </button>
              </div>
            )}

            {(activeMethod === "CARD_EDC" || activeMethod === "QRIS_STATIC") && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  {t.approvalRef}
                  <input
                    type="text"
                    className="pos-input pos-mono"
                    style={{ marginTop: 6 }}
                    placeholder="REF-001"
                    value={externalRef}
                    onChange={(e) => onChangeExternalRef(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="pos-btn pos-btn-emerald"
                  disabled={busy}
                  onClick={onCompletePayment}
                >
                  {t.completeOrder}
                </button>
              </div>
            )}

            {activeMethod === "QRIS_DYNAMIC" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
                {isOffline ? (
                  <div className="pos-badge pos-badge-offline">
                    Dynamic QRIS requires active online connection. Use Static QRIS or Cash when offline.
                  </div>
                ) : !qrisIntent ? (
                  <button type="button" className="pos-btn pos-btn-primary" disabled={busy} onClick={onGenerateQris}>
                    {t.generateQris}
                  </button>
                ) : (
                  <>
                    <DeterministicQrSvg payload={qrisIntent.qr_payload} />
                    <div className="pos-mono" style={{ fontSize: 11, color: "var(--sv-text-muted)", wordBreak: "break-all" }}>
                      {qrisIntent.qr_payload}
                    </div>
                    <div className={`pos-badge ${qrisIntent.status === "PAID" || qrisStreamState === "paid" ? "pos-badge-online" : "pos-badge-offline"}`}>
                      {qrisIntent.status === "PAID" || qrisStreamState === "paid" ? t.paidStatus : t.waitingPayment}
                    </div>
                    {qrisIntent.status !== "PAID" && (
                      <button type="button" className="pos-btn pos-btn-primary" disabled={busy} onClick={onSimulateQrisPaid}>
                        {t.simulatePaid}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface BlindCloseModalProps {
  open: boolean;
  currencyCode: string;
  shift: PosShiftRecord | null;
  closedResult: PosShiftRecord | null;
  busy: boolean;
  onSubmitClose: (actualCashCounted: string) => void;
  onClose: () => void;
  t: Record<string, string>;
}

export function BlindCloseModal({
  open,
  currencyCode,
  closedResult,
  busy,
  onSubmitClose,
  onClose,
  t,
}: BlindCloseModalProps) {
  const [countedCash, setCountedCash] = useState("0");
  if (!open) return null;

  return (
    <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label={t.blindClose}>
      <div className="pos-modal">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{t.blindClose}</h2>
          <button type="button" className="pos-btn pos-btn-sm" onClick={onClose}>Esc</button>
        </div>

        {closedResult ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="pos-badge pos-badge-online">Shift Closed: {closedResult.status}</div>
            <div className="pos-list-row">
              <span>{t.openingCash}</span>
              <strong className="pos-price">{formatCurrency(closedResult.opening_cash, currencyCode)}</strong>
            </div>
            <div className="pos-list-row">
              <span>{t.expectedCash}</span>
              <strong className="pos-price">{formatCurrency(closedResult.expected_cash, currencyCode)}</strong>
            </div>
            <div className="pos-list-row">
              <span>{t.actualCounted}</span>
              <strong className="pos-price">{formatCurrency(closedResult.actual_cash_counted || "0", currencyCode)}</strong>
            </div>
            <div className="pos-list-row">
              <span>{t.variance}</span>
              <strong className="pos-price">{formatCurrency(closedResult.cash_variance || "0", currencyCode)}</strong>
            </div>
            <button type="button" className="pos-btn pos-btn-primary" onClick={onClose}>Done</button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitClose(countedCash);
            }}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <p style={{ margin: 0, fontSize: 13, color: "var(--sv-text-muted)" }}>{t.blindHint}</p>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {t.actualCounted}
              <input
                type="text"
                inputMode="decimal"
                className="pos-input pos-mono"
                style={{ marginTop: 6 }}
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="pos-btn pos-btn-primary" disabled={busy}>
              {t.submitClose}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

interface OrdersReturnModalProps {
  open: boolean;
  currencyCode: string;
  orders: OrderSummary[];
  queuedOrders: OfflineOrderQueueRecord[];
  busy: boolean;
  statusMsg: string | null;
  onSavePin: (pin: string) => void;
  onSubmitReturn: (
    orderId: string,
    supervisorEmail: string,
    supervisorPin: string,
    restockCondition: "RESTOCKABLE" | "DAMAGED",
    reason: string
  ) => void;
  onClose: () => void;
  t: Record<string, string>;
}

export function OrdersReturnModal({
  open,
  currencyCode,
  orders,
  queuedOrders,
  busy,
  statusMsg,
  onSavePin,
  onSubmitReturn,
  onClose,
  t,
}: OrdersReturnModalProps) {
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [supervisorEmail, setSupervisorEmail] = useState("");
  const [supervisorPin, setSupervisorPin] = useState("");
  const [restockCondition, setRestockCondition] = useState<"RESTOCKABLE" | "DAMAGED">("RESTOCKABLE");
  const [reason, setReason] = useState("Customer return");
  const [newPin, setNewPin] = useState("");

  if (!open) return null;

  return (
    <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="pos-modal" style={{ maxWidth: 680 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{t.title}</h2>
          <button type="button" className="pos-btn pos-btn-sm" onClick={onClose}>Esc</button>
        </div>

        {statusMsg && <div className="pos-badge pos-badge-neutral">{statusMsg}</div>}

        <div className="pos-list-stack" style={{ maxHeight: 220, overflowY: "auto" }}>
          {queuedOrders.map((q) => (
            <div key={q.id} className="pos-list-row">
              <div>
                <span className="pos-mono" style={{ fontWeight: 700 }}>{q.payload.receipt_number}</span>
                <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>Pending IndexedDB Queue ({q.status})</div>
              </div>
              <span className="pos-price">{formatCurrency(q.grand_total, currencyCode)}</span>
            </div>
          ))}
          {orders.map((ord) => (
            <div key={ord.id} className="pos-list-row">
              <div>
                <span className="pos-mono" style={{ fontWeight: 700 }}>{ord.receipt_number}</span>
                <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
                  {ord.status}
                  {ord.is_offline_created ? " - Offline" : ""}
                  {ord.has_stock_exception ? " - Stock Exception" : ""}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="pos-price">{formatCurrency(ord.grand_total, currencyCode)}</span>
                {ord.status !== "RETURNED" && (
                  <button
                    type="button"
                    className={`pos-btn pos-btn-sm ${selectedOrderId === ord.id ? "pos-btn-primary" : ""}`}
                    onClick={() => setSelectedOrderId(ord.id)}
                  >
                    Return
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {selectedOrderId && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitReturn(selectedOrderId, supervisorEmail, supervisorPin, restockCondition, reason);
            }}
            style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--sv-border)", paddingTop: 12 }}
          >
            <strong style={{ fontSize: 13 }}>Authorize Return for Order {selectedOrderId.slice(0, 8)}</strong>
            <input
              type="email"
              className="pos-input"
              placeholder={t.supervisorEmail}
              value={supervisorEmail}
              onChange={(e) => setSupervisorEmail(e.target.value)}
              required
            />
            <input
              type="password"
              className="pos-input pos-mono"
              placeholder={t.supervisorPin}
              value={supervisorPin}
              onChange={(e) => setSupervisorPin(e.target.value)}
              minLength={8}
              required
            />
            <select
              className="pos-input"
              value={restockCondition}
              onChange={(e) => setRestockCondition(e.target.value as "RESTOCKABLE" | "DAMAGED")}
            >
              <option value="RESTOCKABLE">RESTOCKABLE (Restore Inventory)</option>
              <option value="DAMAGED">DAMAGED (Write-off / No Restock)</option>
            </select>
            <input
              type="text"
              className="pos-input"
              placeholder={t.reason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            <button type="submit" className="pos-btn pos-btn-crimson" disabled={busy}>{t.submitReturn}</button>
          </form>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSavePin(newPin);
            setNewPin("");
          }}
          style={{ display: "flex", gap: 8, alignItems: "center", borderTop: "1px solid var(--sv-border)", paddingTop: 12 }}
        >
          <input
            type="password"
            className="pos-input pos-mono"
            placeholder={t.setPinLabel}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            minLength={8}
            required
          />
          <button type="submit" className="pos-btn pos-btn-sm" disabled={busy} style={{ flexShrink: 0 }}>
            {t.savePinBtn}
          </button>
        </form>
      </div>
    </div>
  );
}

interface HeldCartsModalProps {
  open: boolean;
  heldCarts: HeldCartRecord[];
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function HeldCartsModal({ open, heldCarts, onRestore, onDelete, onClose }: HeldCartsModalProps) {
  if (!open) return null;

  return (
    <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label="Held Carts">
      <div className="pos-modal">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Held Carts ({heldCarts.length})</h2>
          <button type="button" className="pos-btn pos-btn-sm" onClick={onClose}>Esc</button>
        </div>
        {heldCarts.length === 0 ? (
          <p style={{ color: "var(--sv-text-muted)", fontSize: 14 }}>No held carts saved in IndexedDB.</p>
        ) : (
          <div className="pos-list-stack">
            {heldCarts.map((c) => (
              <div key={c.id} className="pos-list-row">
                <div>
                  <strong>{c.label}</strong>
                  <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
                    {c.items.length} items - {c.held_at.slice(11, 19)}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="pos-btn pos-btn-primary pos-btn-sm" onClick={() => onRestore(c.id)}>
                    Restore
                  </button>
                  <button type="button" className="pos-btn pos-btn-crimson pos-btn-sm" onClick={() => onDelete(c.id)}>
                    Drop
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
