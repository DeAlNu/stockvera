"use client";

import React from "react";
import type { PosViewMode } from "@stockvera/design-tokens/wcag-guardrail";
import type { PosBalanceRecord, PosProductRecord, PosUomRecord } from "../lib/db";
import { formatCurrency } from "../lib/db";

export interface CatalogItemView {
  product: PosProductRecord;
  baseUom: PosUomRecord;
  allUoms: PosUomRecord[];
  balance?: PosBalanceRecord;
}

interface PosCatalogProps {
  items: CatalogItemView[];
  viewMode: PosViewMode;
  currencyCode: string;
  onAddProduct: (item: CatalogItemView) => void;
  labels: {
    inStock: string;
    add: string;
  };
}

function stockBadgeText(bal: PosBalanceRecord | undefined, baseUomCode: string, inStockLabel: string): string {
  const raw = bal ? Number.parseFloat(bal.qty_on_hand) : 0;
  const formatted = Number.isInteger(raw) ? String(raw) : raw.toFixed(2);
  return `${inStockLabel}: ${formatted} ${baseUomCode}`;
}

export function PosCatalog({ items, viewMode, currencyCode, onAddProduct, labels }: PosCatalogProps) {
  if (items.length === 0) {
    return (
      <div className="pos-panel" style={{ textAlign: "center", color: "var(--sv-text-muted)" }}>
        No matching products cached for this store.
      </div>
    );
  }

  if (viewMode === "dense_table") {
    return (
      <div className="pos-table-wrap">
        <table className="pos-table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Product</th>
              <th>Category</th>
              <th>{labels.inStock}</th>
              <th>Unit</th>
              <th style={{ textAlign: "right" }}>Price</th>
              <th style={{ textAlign: "right" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.product.id}>
                <td className="pos-mono">{item.product.sku}</td>
                <td style={{ fontWeight: 600 }}>{item.product.name}</td>
                <td>{item.product.category_name}</td>
                <td className="numeric-cell">{item.balance?.qty_on_hand ?? "0"}</td>
                <td>{item.allUoms.map((u) => u.uom_code).join(" / ")}</td>
                <td className="pos-price" style={{ textAlign: "right" }}>
                  {formatCurrency(item.baseUom.base_selling_price, currencyCode)}
                </td>
                <td style={{ textAlign: "right" }}>
                  <button
                    type="button"
                    className="pos-btn pos-btn-primary pos-btn-sm"
                    onClick={() => onAddProduct(item)}
                  >
                    + {labels.add}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (viewMode === "compact_list") {
    return (
      <div className="pos-list-stack">
        {items.map((item) => (
          <div key={item.product.id} className="pos-list-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="pos-mono" style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
                  {item.product.sku}
                </span>
                <strong style={{ fontSize: 14 }}>{item.product.name}</strong>
              </div>
              <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
                {item.product.category_name} - {stockBadgeText(item.balance, item.product.base_uom_code, labels.inStock)}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
              <span className="pos-price" style={{ fontSize: 15 }}>
                {formatCurrency(item.baseUom.base_selling_price, currencyCode)}
              </span>
              <button
                type="button"
                className="pos-btn pos-btn-primary pos-btn-sm"
                onClick={() => onAddProduct(item)}
              >
                + {labels.add}
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }

  const gridClass = viewMode === "large_tiles" ? "pos-grid-large" : "pos-grid-visual";
  const cardClass = viewMode === "large_tiles" ? "pos-card-product pos-card-large" : "pos-card-product";

  return (
    <div className={gridClass}>
      {items.map((item) => (
        <button
          key={item.product.id}
          type="button"
          className={cardClass}
          onClick={() => onAddProduct(item)}
        >
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <span className="pos-mono" style={{ fontSize: 11, color: "var(--sv-text-muted)" }}>
                {item.product.sku}
              </span>
              <span className="pos-badge pos-badge-neutral" style={{ fontSize: 11, padding: "2px 7px" }}>
                {item.allUoms.map((u) => u.uom_code).join("/")}
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: viewMode === "large_tiles" ? 16 : 14, marginTop: 6 }}>
              {item.product.name}
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <span className="pos-price" style={{ fontSize: viewMode === "large_tiles" ? 19 : 16 }}>
              {formatCurrency(item.baseUom.base_selling_price, currencyCode)}
            </span>
            <span className="numeric-cell" style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
              {stockBadgeText(item.balance, item.product.base_uom_code, labels.inStock)}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
