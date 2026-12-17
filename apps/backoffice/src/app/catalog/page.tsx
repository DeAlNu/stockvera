"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  createLocation,
  createProduct,
  importProductsCSV,
  listLocations,
  listProducts,
  listTaxProfiles,
  type LocationItem,
  type ProductItem,
  type TaxProfileItem,
} from "@/lib/api";

const SAMPLE_CSV = `sku,name,category,base_uom,selling_price,alt_uom,alt_conv,alt_price,barcode,tier_min_qty,tier_price,tax_code
GUL-1KG,White Sugar 1kg,Groceries,PCS,16500,SAK,20,315000,8992702000022,5,16000,PPN_GENERAL
AIR-600,Mineral Water 600ml,Beverages,PCS,3500,DUS,24,68000,8991234000600,24,3000,PPN_GENERAL`;

export default function CatalogPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [taxProfiles, setTaxProfiles] = useState<TaxProfileItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Location form
  const [locCode, setLocCode] = useState("");
  const [locName, setLocName] = useState("");
  const [locType, setLocType] = useState<"WAREHOUSE" | "STORE">("STORE");

  // Product form
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Groceries");
  const [baseUom, setBaseUom] = useState("PCS");
  const [sellingPrice, setSellingPrice] = useState("14000");
  const [altUom, setAltUom] = useState("");
  const [altConv, setAltConv] = useState("12");
  const [altPrice, setAltPrice] = useState("");
  const [barcode, setBarcode] = useState("");
  const [tierMinQty, setTierMinQty] = useState("");
  const [tierPrice, setTierPrice] = useState("");
  const [taxCode, setTaxCode] = useState("PPN_GENERAL");

  // CSV Import
  const [csvText, setCsvText] = useState("");

  const loadAll = useCallback(
    async (qStr: string) => {
      if (!token) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const [locRes, taxRes, prodRes] = await Promise.all([
          listLocations(token, locale),
          listTaxProfiles(token, locale),
          listProducts(token, qStr, locale),
        ]);
        setLocations(locRes.items);
        setTaxProfiles(taxRes.items);
        setProducts(prodRes.items);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load catalog");
      } finally {
        setLoading(false);
      }
    },
    [token, locale]
  );

  useEffect(() => {
    if (token) {
      void loadAll(search);
    }
  }, [token, loadAll, search]);

  async function handleCreateLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await createLocation(
        token,
        { code: locCode, name: locName, location_type: locType, receipt_locale: locale },
        locale
      );
      setLocations((prev) => [...prev, created]);
      setLocCode("");
      setLocName("");
      setStatusMsg(isID ? `Lokasi ${created.code} ditambahkan.` : `Location ${created.code} added.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add location");
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await createProduct(
        token,
        {
          sku,
          name,
          category_name: category,
          base_uom_code: baseUom,
          selling_price: sellingPrice,
          tax_code: taxCode,
          barcode: barcode || undefined,
          alt_uom_code: altUom || undefined,
          alt_conversion: altUom ? altConv : undefined,
          alt_selling_price: altUom && altPrice ? altPrice : undefined,
          tier_min_qty: tierMinQty || undefined,
          tier_price: tierPrice || undefined,
        },
        locale
      );
      setProducts((prev) => [created, ...prev]);
      setSku("");
      setName("");
      setBarcode("");
      setAltUom("");
      setAltPrice("");
      setTierMinQty("");
      setTierPrice("");
      setStatusMsg(isID ? `Produk ${created.sku} tersimpan.` : `Product ${created.sku} created.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create product");
    }
  }

  async function handleCsvImport() {
    if (!token || !csvText.trim()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await importProductsCSV(token, csvText, locale);
      setStatusMsg(
        isID
          ? `Impor CSV selesai: ${res.imported} ditambah, ${res.skipped} duplikat dilewati, ${res.errors.length} error.`
          : `CSV import finished: ${res.imported} imported, ${res.skipped} skipped, ${res.errors.length} errors.`
      );
      if (res.errors.length > 0) {
        setErrorMsg(res.errors.join(" | "));
      }
      await loadAll(search);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "CSV import failed");
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.catalog.title}</h1>
          <p className="sv-muted">{isID ? "Masuk ke workspace terlebih dahulu untuk mengelola katalog." : "Sign in to manage workspace catalog."}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.catalog.title}</h1>
              <p className="sv-muted" style={{ margin: "4px 0 0" }}>{dict.catalog.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {taxProfiles.map((tp) => (
                <span key={tp.id} className="sv-badge sv-badge-accent">
                  {tp.code} ({Math.round(Number(tp.effective_rate) * 100)}%)
                </span>
              ))}
            </div>
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert" id="catalog-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="catalog-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <div className="sv-grid-2">
            {/* New Product Form */}
            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.catalog.newProduct}</h2>
              <form onSubmit={handleCreateProduct} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div className="sv-field">
                  <label htmlFor="prod-sku">SKU</label>
                  <input id="prod-sku" className="sv-input sv-mono" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="MNY-1L" required />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-name">{isID ? "Nama Produk" : "Product Name"}</label>
                  <input id="prod-name" className="sv-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cooking Oil 1L" required />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-base-uom">{isID ? "Satuan Dasar" : "Base UoM"}</label>
                  <input id="prod-base-uom" className="sv-input sv-mono" value={baseUom} onChange={(e) => setBaseUom(e.target.value)} required />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-price">{isID ? "Harga Jual Dasar" : "Base Selling Price"}</label>
                  <input id="prod-price" className="sv-input numeric-cell" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} required />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-alt-uom">{isID ? "Satuan Alt (Opsional)" : "Alt UoM (Optional)"}</label>
                  <input id="prod-alt-uom" className="sv-input sv-mono" value={altUom} onChange={(e) => setAltUom(e.target.value)} placeholder="DUS" />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-alt-conv">{isID ? "Isi per Satuan Alt" : "Base Qty per Alt"}</label>
                  <input id="prod-alt-conv" className="sv-input numeric-cell" value={altConv} onChange={(e) => setAltConv(e.target.value)} />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-alt-price">{isID ? "Harga Satuan Alt" : "Alt UoM Price"}</label>
                  <input id="prod-alt-price" className="sv-input numeric-cell" value={altPrice} onChange={(e) => setAltPrice(e.target.value)} placeholder="160000" />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-barcode">Barcode</label>
                  <input id="prod-barcode" className="sv-input sv-mono" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="8991002100017" />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-tier-min">{isID ? "Min Qty Grosir" : "Tier Min Qty"}</label>
                  <input id="prod-tier-min" className="sv-input numeric-cell" value={tierMinQty} onChange={(e) => setTierMinQty(e.target.value)} placeholder="6" />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-tier-price">{isID ? "Harga Grosir" : "Tier Unit Price"}</label>
                  <input id="prod-tier-price" className="sv-input numeric-cell" value={tierPrice} onChange={(e) => setTierPrice(e.target.value)} placeholder="13500" />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-cat">{isID ? "Kategori" : "Category"}</label>
                  <input id="prod-cat" className="sv-input" value={category} onChange={(e) => setCategory(e.target.value)} />
                </div>
                <div className="sv-field">
                  <label htmlFor="prod-tax">{isID ? "Profil Pajak" : "Tax Profile"}</label>
                  <select id="prod-tax" className="sv-input" value={taxCode} onChange={(e) => setTaxCode(e.target.value)}>
                    <option value="PPN_GENERAL">PPN_GENERAL (PMK 131 11%)</option>
                    <option value="EXEMPT">EXEMPT (0%)</option>
                    <option value="PPN_LUXURY">PPN_LUXURY (12%)</option>
                  </select>
                </div>
                <div style={{ gridColumn: "1 / -1", marginTop: 4 }}>
                  <button type="submit" className="sv-btn sv-btn-primary" id="btn-create-product" style={{ width: "100%" }}>
                    {dict.catalog.newProduct}
                  </button>
                </div>
              </form>
            </section>

            {/* Locations + Bulk CSV */}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{dict.catalog.addLocation}</h2>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                  {locations.map((loc) => (
                    <span key={loc.id} className="sv-badge sv-badge-emerald">
                      <span className="sv-mono">{loc.code}</span> {loc.name} ({loc.location_type})
                    </span>
                  ))}
                </div>
                <form onSubmit={handleCreateLocation} style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr 1fr auto", gap: 8, alignItems: "end" }}>
                  <div className="sv-field">
                    <label htmlFor="loc-code">Code</label>
                    <input id="loc-code" className="sv-input sv-mono" value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="ST-02" required />
                  </div>
                  <div className="sv-field">
                    <label htmlFor="loc-name">{isID ? "Nama" : "Name"}</label>
                    <input id="loc-name" className="sv-input" value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="Bandung Branch" required />
                  </div>
                  <div className="sv-field">
                    <label htmlFor="loc-type">Type</label>
                    <select id="loc-type" className="sv-input" value={locType} onChange={(e) => setLocType(e.target.value as "WAREHOUSE" | "STORE")}>
                      <option value="STORE">STORE</option>
                      <option value="WAREHOUSE">WAREHOUSE</option>
                    </select>
                  </div>
                  <button type="submit" className="sv-btn sv-btn-outline" id="btn-create-location">Add</button>
                </form>
              </section>

              <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.catalog.bulkImport}</h2>
                  <button type="button" className="sv-btn sv-btn-outline" id="btn-fill-sample-csv" onClick={() => setCsvText(SAMPLE_CSV)}>
                    {isID ? "Isi Contoh CSV" : "Load Sample CSV"}
                  </button>
                </div>
                <textarea
                  id="input-bulk-csv"
                  className="sv-input sv-mono"
                  rows={4}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="sku,name,category,base_uom,selling_price,alt_uom,alt_conv,alt_price,barcode,tier_min_qty,tier_price,tax_code"
                />
                <button type="button" className="sv-btn sv-btn-primary" id="btn-import-csv" onClick={handleCsvImport}>
                  {dict.catalog.bulkImport}
                </button>
              </section>
            </div>
          </div>

          {/* Searchable Multi-UoM Catalog Table */}
          <section className="sv-panel">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? `Daftar Produk (${products.length})` : `Product Catalog (${products.length})`}
              </h2>
              <input
                id="input-catalog-search"
                type="search"
                className="sv-input"
                style={{ maxWidth: 320 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={dict.catalog.searchPlaceholder}
              />
            </div>

            {loading ? (
              <p className="sv-muted">{isID ? "Memuat katalog..." : "Loading products..."}</p>
            ) : products.length === 0 ? (
              <p className="sv-muted">{isID ? "Belum ada produk. Buat produk baru atau gunakan Bulk CSV Import." : "No products yet. Add a product or run Bulk CSV Import."}</p>
            ) : (
              <div className="sv-table-wrap">
                <table className="sv-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>{isID ? "Nama Produk" : "Product Name"}</th>
                      <th>{isID ? "Multi-Satuan & Harga" : "Units & Prices"}</th>
                      <th>Barcode</th>
                      <th>{isID ? "Pajak" : "Tax"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p) => (
                      <tr key={p.id}>
                        <td className="sv-mono"><strong>{p.sku}</strong></td>
                        <td>
                          <strong>{p.name}</strong>
                          <div className="sv-muted">{p.category_name || "-"}</div>
                        </td>
                        <td className="numeric-cell">
                          {p.uoms.map((u) => (
                            <div key={u.id}>
                              <strong>{u.uom_code}</strong> ({u.conversion_to_base} {p.base_uom_code}): Rp{Number(u.base_selling_price).toLocaleString("en-US")}
                              {u.tiers.length > 0 ? (
                                <span className="sv-badge sv-badge-emerald" style={{ marginLeft: 6 }}>
                                  &gt;={u.tiers[0].min_qty}: Rp{Number(u.tiers[0].unit_price).toLocaleString("en-US")}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </td>
                        <td className="sv-mono">{p.uoms.flatMap((u) => u.barcodes).join(", ") || "-"}</td>
                        <td><span className="sv-badge sv-badge-accent">{p.tax_code}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
