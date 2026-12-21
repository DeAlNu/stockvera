"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvCollapsibleForm } from "@/components/ui/SvCollapsibleForm";
import { SvConfirmModal } from "@/components/ui/SvConfirmModal";
import { SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import {
  groupByKey,
  SortableTh,
  SvExportMenu,
  SvPaginationBar,
  type SortDir,
} from "@/components/ui/SvTableControls";
import {
  archiveProduct,
  createLocation,
  createProduct,
  importProductsCSV,
  listLocations,
  listProducts,
  listTaxProfiles,
  updateProduct,
  type LocationItem,
  type ProductItem,
  type TaxProfileItem,
} from "@/lib/api";
import { exportToCSV, exportToXLSX } from "@/lib/export";
import { localizeCategory } from "@/lib/localize";

const SAMPLE_CSV = `sku,name,category,base_uom,selling_price,alt_uom,alt_conv,alt_price,barcode,tier_min_qty,tier_price,tax_code
GUL-1KG,White Sugar 1kg,Groceries,PCS,16500,SAK,20,315000,8992702000022,5,16000,PPN_GENERAL
AIR-600,Mineral Water 600ml,Beverages,PCS,3500,DUS,24,68000,8991234000600,24,3000,PPN_GENERAL`;

export default function CatalogPage() {
  const { dict, locale, session, hydrated, workspaceSettings } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [taxProfiles, setTaxProfiles] = useState<TaxProfileItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [taxFilter, setTaxFilter] = useState("");
  const [sortBy, setSortBy] = useState("created_at");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [groupBy, setGroupBy] = useState<"none" | "category" | "tax">("none");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(workspaceSettings.default_page_size || 25);

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editingProd, setEditingProd] = useState<ProductItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editCat, setEditCat] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<ProductItem | null>(null);
  const [rowBusy, setRowBusy] = useState(false);

  function openEditModal(p: ProductItem) {
    setEditingProd(p);
    setEditName(p.name);
    setEditCat(p.category_name || "");
    const base = p.uoms.find((u) => u.is_base_uom) || p.uoms[0];
    setEditPrice(base ? String(base.base_selling_price) : "");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !editingProd) return;
    setRowBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await updateProduct(
        token,
        editingProd.id,
        {
          name: editName.trim(),
          category_name: editCat.trim(),
          ...(editPrice.trim() ? { selling_price: editPrice.trim() } : {}),
        },
        locale
      );
      setStatusMsg(isID ? `Produk ${editingProd.sku} berhasil diperbarui.` : `Product ${editingProd.sku} updated.`);
      setEditingProd(null);
      await loadProducts();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update product");
    } finally {
      setRowBusy(false);
    }
  }

  async function handleConfirmArchive() {
    if (!token || !archiveTarget) return;
    setRowBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await archiveProduct(token, archiveTarget.id, locale);
      setStatusMsg(
        isID
          ? `Produk ${archiveTarget.sku} diarsipkan (histori buku besar tetap utuh).`
          : `Product ${archiveTarget.sku} archived (stock ledger history preserved).`
      );
      setArchiveTarget(null);
      await loadProducts();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to archive product");
    } finally {
      setRowBusy(false);
    }
  }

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
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setPageSize(workspaceSettings.default_page_size || 25);
  }, [workspaceSettings.default_page_size]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    Promise.all([listLocations(token, locale), listTaxProfiles(token, locale)])
      .then(([locRes, taxRes]) => {
        if (!active) return;
        setLocations(locRes.items);
        setTaxProfiles(taxRes.items);
      })
      .catch(() => {
        // Handled cleanly
      });
    return () => {
      active = false;
    };
  }, [token, locale]);

  const loadProducts = useCallback(async () => {
    if (!token) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setFetching(true);
    setErrorMsg(null);
    try {
      const prodRes = await listProducts(
        token,
        {
          q: search,
          category: catFilter,
          tax_code: taxFilter,
          sort_by: sortBy,
          sort_dir: sortDir,
          page,
          page_size: pageSize,
          signal: ctrl.signal,
        },
        locale
      );
      if (ctrl.signal.aborted) return;
      setProducts(prodRes.items);
      setTotal(prodRes.total ?? prodRes.items.length);
      setTotalPages(prodRes.total_pages ?? 1);
      setInitialLoaded(true);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load catalog");
    } finally {
      if (!ctrl.signal.aborted) setFetching(false);
    }
  }, [token, locale, search, catFilter, taxFilter, sortBy, sortDir, page, pageSize]);

  useEffect(() => {
    if (token) void loadProducts();
    return () => abortRef.current?.abort();
  }, [token, loadProducts]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category_name) set.add(p.category_name);
    }
    return Array.from(set).sort();
  }, [products]);

  function handleSort(col: string) {
    setPage(1);
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  }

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
      setSku("");
      setName("");
      setBarcode("");
      setAltUom("");
      setAltPrice("");
      setTierMinQty("");
      setTierPrice("");
      setStatusMsg(isID ? `Produk ${created.sku} tersimpan.` : `Product ${created.sku} created.`);
      await loadProducts();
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
      await loadProducts();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "CSV import failed");
    }
  }

  function handleExport(kind: "csv" | "xlsx") {
    const headers = ["SKU", "Product Name", "Category", "Base UoM", "Base Selling Price", "All Units", "Barcodes", "Tax Profile"];
    const rows = products.map((p) => {
      const baseU = p.uoms.find((u) => u.is_base_uom) || p.uoms[0];
      return [
        p.sku,
        p.name,
        p.category_name || "-",
        p.base_uom_code,
        baseU ? Number(baseU.base_selling_price) : 0,
        p.uoms.map((u) => `${u.uom_code}(${u.conversion_to_base}): ${u.base_selling_price}`).join(" | "),
        p.uoms.flatMap((u) => u.barcodes).join(", "),
        p.tax_code,
      ];
    });
    if (kind === "csv") {
      exportToCSV("stockvera-catalog.csv", headers, rows);
    } else {
      exportToXLSX("stockvera-catalog.xlsx", [{ name: "Product Catalog", headers, rows }]);
    }
  }

  const grouped =
    groupBy === "category"
      ? groupByKey(products, (p) => localizeCategory(p.category_name || (isID ? "Tanpa Kategori" : "Uncategorized"), locale))
      : groupBy === "tax"
      ? groupByKey(products, (p) => p.tax_code)
      : [{ group: "", items: products }];

  return (
    <AppShell>
      {!hydrated ? (
        <SvSkeletonTable rows={6} cols={5} />
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.catalog.title}</h1>
          <p className="sv-muted">{isID ? "Masuk ke workspace terlebih dahulu untuk mengelola katalog." : "Sign in to manage workspace catalog."}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.catalog.title}</h1>
              <p className="sv-muted" style={{ margin: "4px 0 0" }}>{dict.catalog.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {taxProfiles.map((tp) => (
                <span key={tp.id} className="sv-badge sv-badge-accent">
                  {tp.code} ({Math.round(Number(tp.effective_rate) * 100)}%)
                </span>
              ))}
              <SvExportMenu
                disabled={products.length === 0}
                onCSV={() => handleExport("csv")}
                onXLSX={() => handleExport("xlsx")}
              />
            </div>
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert" id="catalog-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="catalog-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <SvCollapsibleForm
            id="catalog-new-product"
            title={dict.catalog.newProduct}
            subtitle={isID ? "Tambahkan SKU, Multi-Satuan grosir, barcode, harga bertingkat, dan profil pajak PPN." : "Create SKU, wholesale Multi-UoM, barcode, tier pricing, and VAT profile."}
            buttonLabel={dict.catalog.newProduct}
          >
            <form onSubmit={handleCreateProduct} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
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
                <SvSelect
                  id="prod-tax"
                  ariaLabel="Tax Profile"
                  value={taxCode}
                  onChange={setTaxCode}
                  options={[
                    { value: "PPN_GENERAL", label: "PPN_GENERAL (PMK 131 11%)" },
                    { value: "EXEMPT", label: "EXEMPT (0%)" },
                    { value: "PPN_LUXURY", label: "PPN_LUXURY (12%)" },
                  ]}
                />
              </div>
              <div style={{ gridColumn: "1 / -1", marginTop: 4 }}>
                <button type="submit" className="sv-btn sv-btn-primary" id="btn-create-product" style={{ width: "100%" }}>
                  {dict.catalog.newProduct}
                </button>
              </div>
            </form>
          </SvCollapsibleForm>

          <div className="sv-grid-2">
            <SvCollapsibleForm
              id="catalog-add-location"
              title={`${dict.catalog.addLocation} (${locations.length})`}
              subtitle={locations.map((l) => `${l.code}: ${l.name}`).join(" | ")}
              buttonLabel={dict.catalog.addLocation}
            >
              <form onSubmit={handleCreateLocation} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, alignItems: "end" }}>
                <div className="sv-field">
                  <label htmlFor="loc-code">{isID ? "Kode" : "Code"}</label>
                  <input id="loc-code" className="sv-input sv-mono" value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="ST-03" required />
                </div>
                <div className="sv-field">
                  <label htmlFor="loc-name">{isID ? "Nama Lokasi" : "Name"}</label>
                  <input id="loc-name" className="sv-input" value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="Bandung Branch" required />
                </div>
                <div className="sv-field">
                  <label htmlFor="loc-type">{isID ? "Tipe" : "Type"}</label>
                  <SvSelect
                    id="loc-type"
                    ariaLabel="Location Type"
                    value={locType}
                    onChange={(v) => setLocType(v as "WAREHOUSE" | "STORE")}
                    options={[
                      { value: "STORE", label: "STORE" },
                      { value: "WAREHOUSE", label: "WAREHOUSE" },
                    ]}
                  />
                </div>
                <button type="submit" className="sv-btn sv-btn-primary" id="btn-create-location">{isID ? "Tambah" : "Add"}</button>
              </form>
            </SvCollapsibleForm>

            <SvCollapsibleForm
              id="catalog-bulk-csv"
              title={dict.catalog.bulkImport}
              subtitle={isID ? "Impor ratusan SKU sekaligus dari spreadsheet CSV." : "Import multiple SKUs cleanly via CSV batch."}
              buttonLabel={dict.catalog.bulkImport}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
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
              </div>
            </SvCollapsibleForm>
          </div>

          {/* Searchable Multi-UoM Catalog Table */}
          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? `Daftar Produk (${total})` : `Product Catalog (${total})`}
              </h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <SvSearchBar
                  id="input-catalog-search"
                  value={search}
                  placeholder={dict.catalog.searchPlaceholder}
                  onSearch={(qStr) => {
                    setPage(1);
                    setSearch(qStr);
                  }}
                />
                <div style={{ width: 165 }}>
                  <SvSelect
                    ariaLabel="Category Filter"
                    value={catFilter}
                    onChange={(v) => {
                      setPage(1);
                      setCatFilter(v);
                    }}
                    options={[
                      { value: "", label: isID ? "Semua Kategori" : "All Categories" },
                      ...categories.map((c) => ({ value: c, label: c })),
                    ]}
                  />
                </div>
                <div style={{ width: 160 }}>
                  <SvSelect
                    ariaLabel="Tax Filter"
                    value={taxFilter}
                    onChange={(v) => {
                      setPage(1);
                      setTaxFilter(v);
                    }}
                    options={[
                      { value: "", label: isID ? "Semua Pajak" : "All Tax Profiles" },
                      ...taxProfiles.map((tp) => ({ value: tp.code, label: tp.code })),
                    ]}
                  />
                </div>
                <div style={{ width: 175 }}>
                  <SvSelect
                    ariaLabel={dict.common.groupBy}
                    value={groupBy}
                    onChange={(v) => setGroupBy(v as "none" | "category" | "tax")}
                    options={[
                      { value: "none", label: dict.common.noGroup },
                      { value: "category", label: isID ? "Kelompok: Kategori" : "Group: Category" },
                      { value: "tax", label: isID ? "Kelompok: Pajak" : "Group: Tax Profile" },
                    ]}
                  />
                </div>
              </div>
            </div>

            <SvTopProgress active={fetching} label={dict.common.refreshing} />

            {!initialLoaded ? (
              <SvSkeletonTable rows={6} cols={5} />
            ) : products.length === 0 ? (
              <p className="sv-muted">{isID ? "Tidak ada produk yang cocok dengan filter pencarian." : "No products match your search criteria."}</p>
            ) : (
              <div className={fetching ? "sv-refetching" : undefined}>
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <SortableTh label="SKU" sortKey="sku" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={isID ? "Nama Produk" : "Product Name"} sortKey="name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label={isID ? "Kategori" : "Category"} sortKey="category_name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                        <th>{isID ? "Multi-Satuan & Harga" : "Units & Prices"}</th>
                        <th>Barcode</th>
                        <th>{isID ? "Pajak" : "Tax"}</th>
                        <th>{isID ? "Aksi" : "Actions"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grouped.map((grp) => (
                        <React.Fragment key={grp.group || "all"}>
                          {grp.group ? (
                            <tr>
                              <td colSpan={7} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                {grp.group} ({grp.items.length})
                              </td>
                            </tr>
                          ) : null}
                          {grp.items.map((p) => (
                            <tr key={p.id}>
                              <td className="sv-mono"><strong>{p.sku}</strong></td>
                              <td><strong>{p.name}</strong></td>
                              <td>{p.category_name ? localizeCategory(p.category_name, locale) : "-"}</td>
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
                              <td>
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    type="button"
                                    className="sv-btn sv-btn-outline"
                                    style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                                    onClick={() => openEditModal(p)}
                                  >
                                    {isID ? "Edit" : "Edit"}
                                  </button>
                                  <button
                                    type="button"
                                    className="sv-btn sv-btn-subtle"
                                    style={{ minHeight: 30, padding: "4px 10px", fontSize: 12, color: "var(--sv-crimson-text)" }}
                                    onClick={() => setArchiveTarget(p)}
                                  >
                                    {isID ? "Arsip" : "Archive"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <SvPaginationBar
                  page={page}
                  totalPages={totalPages}
                  total={total}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={(sz) => {
                    setPage(1);
                    setPageSize(sz);
                  }}
                />
              </div>
            )}
          </section>
        </div>
      )}

      {editingProd ? (
        <div className="sv-tour-backdrop" role="dialog" aria-modal="true" onClick={() => !rowBusy && setEditingProd(null)}>
          <form className="sv-tour-modal" style={{ maxWidth: 440 }} onSubmit={handleSaveEdit} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
              {isID ? `Edit Produk ${editingProd.sku}` : `Edit Product ${editingProd.sku}`}
            </h2>
            <div className="sv-field">
              <label htmlFor="edit-prod-name">{isID ? "Nama Produk" : "Product Name"}</label>
              <input id="edit-prod-name" className="sv-input" value={editName} onChange={(e) => setEditName(e.target.value)} required maxLength={200} />
            </div>
            <div className="sv-field">
              <label htmlFor="edit-prod-cat">{isID ? "Kategori" : "Category"}</label>
              <input id="edit-prod-cat" className="sv-input" value={editCat} onChange={(e) => setEditCat(e.target.value)} maxLength={64} />
            </div>
            <div className="sv-field">
              <label htmlFor="edit-prod-price">{isID ? "Harga Jual Dasar" : "Base Selling Price"}</label>
              <input id="edit-prod-price" className="sv-input numeric-cell" value={editPrice} onChange={(e) => setEditPrice(e.target.value)} required />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button type="button" className="sv-btn sv-btn-outline" disabled={rowBusy} onClick={() => setEditingProd(null)}>
                {isID ? "Batal" : "Cancel"}
              </button>
              <button type="submit" className="sv-btn sv-btn-primary" disabled={rowBusy}>
                {rowBusy ? "..." : isID ? "Simpan" : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <SvConfirmModal
        open={!!archiveTarget}
        title={isID ? "Konfirmasi Arsip Produk" : "Confirm Product Archive"}
        description={
          archiveTarget
            ? isID
              ? `Produk ${archiveTarget.sku} (${archiveTarget.name}) akan disembunyikan dari katalog aktif dan kasir POS. Histori buku besar tetap tersimpan utuh.`
              : `Product ${archiveTarget.sku} (${archiveTarget.name}) will be hidden from active catalogs and POS. Stock ledger history remains intact.`
            : ""
        }
        confirmLabel={isID ? "Arsipkan" : "Archive"}
        cancelLabel={isID ? "Batal" : "Cancel"}
        busy={rowBusy}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </AppShell>
  );
}
