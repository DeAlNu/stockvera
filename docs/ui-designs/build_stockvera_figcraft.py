#!/usr/bin/env python3
"""
Builds the complete Stockvera UI/UX kit (5 pages) in ArtCraft FigCraft.
Follows Stockvera design tokens (docs/08) and AntiSlop rules (no em dashes,
WCAG-verified contrast, real simulation data, flattened container hierarchy).
"""
import json
import subprocess
import sys
from pathlib import Path

PROJECT_DIR = Path("D:/ArtCraft-Studio/2026-12-17-stockvera-uiux")
WORK_DIR = PROJECT_DIR / "work"
EXPORTS_DIR = PROJECT_DIR / "exports"
RENDERS_DIR = PROJECT_DIR / "renders"
MCP_CALL = Path("D:/Tools/ArtCraft/claude-plugin/plugins/artcraft/scripts/mcp_call.py")

# WCAG-verified Stockvera palette
C_COBALT = "#1D4ED8"
C_COBALT_HOVER = "#1E40AF"
C_COBALT_TINT = "#EFF6FF"
C_COBALT_BORDER = "#BFDBFE"

C_INK = "#0F172A"
C_SLATE_700 = "#334155"
C_MUTED = "#475569"
C_CANVAS = "#F8FAFC"
C_CANVAS_ALT = "#F1F5F9"
C_WHITE = "#FFFFFF"
C_BORDER = "#E2E8F0"
C_BORDER_STRONG = "#CBD5E1"

C_EMERALD_SOLID = "#047857"   # 5.48:1 with white
C_EMERALD_BG = "#ECFDF5"
C_EMERALD_TEXT = "#065F46"    # 7.29:1 on #ECFDF5
C_EMERALD_BORDER = "#A7F3D0"

C_AMBER_BG = "#FEF3C7"
C_AMBER_TEXT = "#92400E"      # 6.37:1 on #FEF3C7
C_AMBER_BORDER = "#D97706"

C_CRIMSON_SOLID = "#B91C1C"   # 6.47:1 with white
C_CRIMSON_BG = "#FEF2F2"
C_CRIMSON_TEXT = "#991B1B"    # 7.60:1 on #FEF2F2
C_CRIMSON_BORDER = "#FECACA"

C_DARK_BG = "#0B1120"
C_DARK_CARD = "#111827"
C_DARK_BORDER = "#1E293B"
C_DARK_TEXT = "#F8FAFC"
C_DARK_MUTED = "#94A3B8"


class BatchBuilder:
    def __init__(self):
        self.cmds = []
        self._seq = 0

    def uid(self, prefix="n"):
        self._seq += 1
        return f"{prefix}_{self._seq}"

    def add(self, command, params, alias=None):
        step = {"command": command, "params": params}
        if alias:
            step["as"] = alias
        self.cmds.append(step)
        return alias

    def frame(self, name, x, y, w, h, parent=None, fill=C_WHITE, stroke=None,
              stroke_weight=1, radius=0, effects=None, clip=True, alias=None):
        alias = alias or self.uid("frm")
        props = {"fill": fill, "clip": clip}
        if radius:
            props["cornerRadius"] = radius
        if stroke:
            props["stroke"] = stroke
            props["strokeWeight"] = stroke_weight
            props["strokeAlign"] = "inside"
        if effects:
            props["effects"] = effects
        params = {
            "type": "frame",
            "name": name,
            "x": x,
            "y": y,
            "width": w,
            "height": h,
            "props": props,
        }
        if parent:
            params["parent"] = {"$ref": parent}
        return self.add("node.create", params, alias)

    def rect(self, name, x, y, w, h, parent, fill=C_WHITE, stroke=None,
             stroke_weight=1, radius=0, alias=None):
        alias = alias or self.uid("rct")
        props = {"fill": fill}
        if radius:
            props["cornerRadius"] = radius
        if stroke:
            props["stroke"] = stroke
            props["strokeWeight"] = stroke_weight
            props["strokeAlign"] = "inside"
        return self.add("node.create", {
            "type": "rectangle",
            "name": name,
            "parent": {"$ref": parent},
            "x": x,
            "y": y,
            "width": w,
            "height": h,
            "props": props,
        }, alias)

    def line(self, name, x, y, w, parent, color=C_BORDER, weight=1):
        return self.rect(name, x, y, w, weight, parent, fill=color)

    def text(self, name, text, x, y, parent, size=14, style="Regular",
             color=C_INK, width=None, align="left", font="Inter", alias=None):
        alias = alias or self.uid("txt")
        props = {
            "fontFamily": font,
            "fontStyle": style,
            "fontSize": size,
            "fill": color,
            "textAlign": align,
        }
        params = {
            "type": "text",
            "name": name,
            "parent": {"$ref": parent},
            "x": x,
            "y": y,
            "text": text,
            "props": props,
        }
        if width is not None:
            params["width"] = width
        return self.add("node.create", params, alias)

    def badge(self, name, label, x, y, parent, bg, fg, border=None, w=None, h=26):
        bw = w if w is not None else max(68, len(label) * 7 + 22)
        f = self.frame(name, x, y, bw, h, parent=parent, fill=bg,
                       stroke=border, stroke_weight=1, radius=6)
        self.text(f"{name}_lbl", label, 10, 6, f, size=11, style="SemiBold", color=fg)
        return bw

    def button(self, name, label, x, y, w, h, parent, bg=C_COBALT, fg=C_WHITE,
               border=None, radius=8, font_size=13, align="center"):
        f = self.frame(name, x, y, w, h, parent=parent, fill=bg,
                       stroke=border, stroke_weight=1, radius=radius)
        ty = int((h - font_size * 1.25) / 2)
        if align == "left":
            self.text(f"{name}_lbl", label, 14, ty, f, size=font_size, style="SemiBold", color=fg, width=w - 28, align="left")
        else:
            self.text(f"{name}_lbl", label, 8, ty, f, size=font_size, style="SemiBold", color=fg, width=w - 16, align="center")
        return f

    def logo_mark(self, parent, x, y, scale=1.0, dark=False):
        bg_hex = "#172554" if dark else C_COBALT_TINT
        stroke_hex = "#3B82F6" if dark else C_COBALT
        top_hex = "#3B82F6" if dark else C_COBALT
        left_hex = "#60A5FA" if dark else C_COBALT_HOVER
        right_hex = "#10B981" if dark else C_EMERALD_SOLID

        box = self.frame("LogoMark", x, y, int(36 * scale), int(36 * scale),
                         parent=parent, fill=bg_hex, stroke=stroke_hex,
                         stroke_weight=2, radius=int(8 * scale))
        s = 36 * scale
        self.rect("MarkTop", int(s * 0.25), int(s * 0.22), int(s * 0.50), int(s * 0.19),
                  box, fill=top_hex, radius=2)
        self.rect("MarkLeft", int(s * 0.25), int(s * 0.46), int(s * 0.22), int(s * 0.32),
                  box, fill=left_hex, radius=2)
        self.rect("MarkRight", int(s * 0.53), int(s * 0.46), int(s * 0.22), int(s * 0.32),
                  box, fill=right_hex, radius=2)
        return box

    def wordmark(self, parent, x, y, scale=1.0, dark=False):
        self.logo_mark(parent, x, y, scale=scale, dark=dark)
        fg = C_DARK_TEXT if dark else C_INK
        self.text("Wordmark", "Stockvera", x + int(46 * scale), y + int(6 * scale),
                  parent, size=int(20 * scale), style="Bold", color=fg)


def build_page_1_design_system():
    b = BatchBuilder()
    root = b.frame("01 Design System & Tokens", 0, 0, 1440, 1040, fill=C_CANVAS, alias="root")

    # Header bar
    hdr = b.frame("Header", 0, 0, 1440, 88, parent=root, fill=C_WHITE)
    b.line("HdrBorder", 0, 87, 1440, hdr)
    b.wordmark(hdr, 48, 26, scale=1.0, dark=False)
    b.text("DocTitle", "Design System & UI Component Tokens", 230, 32, hdr, size=18, style="SemiBold")
    b.badge("VerBadge", "v1.0  |  EN Default + ID", 1210, 31, hdr, C_COBALT_TINT, C_COBALT_HOVER, C_COBALT_BORDER, w=182)

    # Section 1: Brand Colors (WCAG Verified)
    b.text("Sec1", "01. Color Palette (WCAG AA/AAA Verified)", 48, 118, root, size=16, style="SemiBold")
    b.text("Sec1Sub", "Core palette capped at Ledger Cobalt accent plus semantic operational states (Online, Offline/Transit, Alert).",
           48, 144, root, size=13, color=C_MUTED)

    swatches = [
        ("Ledger Cobalt", "#1D4ED8", "Primary CTA / Focus", C_COBALT, C_WHITE, "Aa 6.70:1"),
        ("Ink Slate", "#0F172A", "Primary Text / POS Bar", C_INK, C_WHITE, "Aa 17.06:1"),
        ("Sync Emerald", "#047857", "Online / GRN / Paid", C_EMERALD_SOLID, C_WHITE, "Aa 5.48:1"),
        ("Transit Amber", "#92400E", "Offline / In-Transit", C_AMBER_BG, C_AMBER_TEXT, "Aa 6.37:1"),
        ("Alert Crimson", "#B91C1C", "Void / Stock Exception", C_CRIMSON_SOLID, C_WHITE, "Aa 6.47:1"),
        ("App Canvas", "#F8FAFC", "Low-Glare Workspace", C_CANVAS, C_INK, "Aa 17.06:1"),
    ]
    for idx, (label, hex_code, role, fill_c, txt_c, ratio_txt) in enumerate(swatches):
        sx = 48 + idx * 224
        card = b.frame(f"Swatch_{idx}", sx, 178, 208, 132, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=10)
        chip = b.frame(f"Chip_{idx}", 12, 12, 184, 58, parent=card, fill=fill_c, stroke=C_BORDER, radius=6)
        b.text(f"ChipTxt_{idx}", ratio_txt, 12, 20, chip, size=13, style="SemiBold", color=txt_c)
        b.text(f"SwName_{idx}", label, 12, 80, card, size=13, style="SemiBold")
        b.text(f"SwMeta_{idx}", f"{hex_code}  ({role})", 12, 100, card, size=11, color=C_MUTED)

    # Section 2: Typography & Tabular Numerals
    b.text("Sec2", "02. Typography & Tabular Alignment", 48, 342, root, size=16, style="SemiBold")
    typo_card = b.frame("TypoCard", 48, 374, 656, 260, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("TypoBrand", "Plus Jakarta Sans / Inter Display (32px Bold)", 24, 22, typo_card, size=24, style="Bold")
    b.text("TypoH2", "Section Heading: Multi-Location Stock Ledger (18px SemiBold)", 24, 64, typo_card, size=18, style="SemiBold")
    b.text("TypoBody", "UI Body & Dense Tables: 14px Regular for 8-hour shift readability.", 24, 98, typo_card, size=14, color=C_SLATE_700)
    b.line("TypoDiv", 24, 134, 608, typo_card)
    b.text("TypoMonoLbl", "TABULAR NUMERALS & SKU IDENTIFIERS (SIL OFL 1.1)", 24, 150, typo_card, size=11, style="SemiBold", color=C_MUTED)
    b.text("TypoSku1", "MNY-1L-PCS   |   156.0000 PCS   |   Rp10,333.33   |   $19.00", 24, 178, typo_card, size=15, style="SemiBold")
    b.text("TypoSku2", "IND-GRG-DUS  |    24.0000 DUS   |  Rp112,000.00   |  $149.00", 24, 206, typo_card, size=15, style="SemiBold", color=C_SLATE_700)

    # Section 3: Core Controls, Badges & Multi-UoM Switcher
    b.text("Sec3", "03. Core Controls, Semantic Badges & Multi-UoM", 736, 342, root, size=16, style="SemiBold")
    ctrl_card = b.frame("CtrlCard", 736, 374, 656, 260, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.button("BtnPrimary", "Pay Now (F8)", 24, 24, 146, 42, ctrl_card, bg=C_COBALT, fg=C_WHITE)
    b.button("BtnSecondary", "Hold Cart (F4)", 184, 24, 142, 42, ctrl_card, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG)
    b.button("BtnDanger", "Void Order", 340, 24, 120, 42, ctrl_card, bg=C_CRIMSON_SOLID, fg=C_WHITE)
    b.button("BtnDisabled", "Dynamic QRIS", 474, 24, 148, 42, ctrl_card, bg="#E2E8F0", fg="#64748B")

    # Status badges (with text, never color alone)
    b.badge("BOnline", "ONLINE", 24, 88, ctrl_card, C_EMERALD_BG, C_EMERALD_TEXT, C_EMERALD_BORDER, w=86)
    b.badge("BOffline", "OFFLINE (4 QUEUED)", 122, 88, ctrl_card, C_AMBER_BG, C_AMBER_TEXT, C_AMBER_BORDER, w=152)
    b.badge("BTransit", "IN TRANSIT", 286, 88, ctrl_card, C_COBALT_TINT, C_COBALT_HOVER, C_COBALT_BORDER, w=104)
    b.badge("BNeg", "STOCK EXCEPTION", 402, 88, ctrl_card, C_CRIMSON_BG, C_CRIMSON_TEXT, C_CRIMSON_BORDER, w=146)

    # Search input + Multi-UoM switcher
    inp = b.frame("SearchField", 24, 138, 360, 44, parent=ctrl_card, fill=C_CANVAS, stroke=C_COBALT, stroke_weight=2, radius=8)
    b.text("SearchHint", "Scan barcode or search SKU... [F1]", 14, 13, inp, size=13, color=C_MUTED)

    uom_wrap = b.frame("UoMSwitcher", 404, 138, 224, 44, parent=ctrl_card, fill=C_CANVAS_ALT, stroke=C_BORDER, radius=8)
    b.button("UomPcs", "PCS", 4, 4, 68, 36, uom_wrap, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6, font_size=12)
    b.text("UomPack", "PACK", 88, 14, uom_wrap, size=12, style="Medium", color=C_MUTED)
    b.button("UomDus", "DUS (24)", 142, 4, 78, 36, uom_wrap, bg=C_COBALT, fg=C_WHITE, radius=6, font_size=12)

    b.text("LangSwitchLbl", "Locale & Currency Switcher:   [ EN | ID ]    [ USD | IDR ]", 24, 208, ctrl_card, size=13, style="Medium", color=C_SLATE_700)

    # Section 4: Required UI States (R-27: Empty, Loading, Error)
    b.text("Sec4", "04. Operational UI States (Empty, Loading, Error)", 48, 666, root, size=16, style="SemiBold")

    st_empty = b.frame("StateEmpty", 48, 698, 432, 290, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.badge("SE_Tag", "EMPTY STATE", 24, 24, st_empty, C_CANVAS_ALT, C_SLATE_700, C_BORDER, w=104)
    b.text("SE_H", "No stock movements recorded yet", 24, 74, st_empty, size=16, style="SemiBold")
    b.text("SE_P", "Post a Goods Receipt (GRN) or sync a POS shift to populate this immutable ledger.", 24, 106, st_empty, size=13, color=C_MUTED, width=380)
    b.button("SE_CTA", "Create Goods Receipt", 24, 184, 188, 42, st_empty, bg=C_COBALT, fg=C_WHITE)

    st_load = b.frame("StateLoading", 504, 698, 432, 290, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.badge("SL_Tag", "LOADING / SYNCING", 24, 24, st_load, C_COBALT_TINT, C_COBALT_HOVER, C_COBALT_BORDER, w=138)
    b.text("SL_H", "Syncing catalog delta (1,200 / 4,500 SKUs)", 24, 74, st_load, size=16, style="SemiBold")
    b.rect("SL_BarBg", 24, 118, 384, 10, st_load, fill=C_CANVAS_ALT, radius=5)
    b.rect("SL_BarFg", 24, 118, 128, 10, st_load, fill=C_COBALT, radius=5)
    b.text("SL_P", "IndexedDB cache updates in background. Cashier checkout remains available.", 24, 148, st_load, size=13, color=C_MUTED, width=380)

    st_err = b.frame("StateError", 960, 698, 432, 290, parent=root, fill=C_WHITE, stroke=C_CRIMSON_BORDER, radius=10)
    b.badge("SR_Tag", "ERROR STATE (RFC 7807)", 24, 24, st_err, C_CRIMSON_BG, C_CRIMSON_TEXT, C_CRIMSON_BORDER, w=164)
    b.text("SR_H", "Insufficient stock for warehouse transfer", 24, 74, st_err, size=16, style="SemiBold", color=C_CRIMSON_TEXT)
    b.text("SR_P", "Central Warehouse holds 10 PCS of MNY-1L. Requested transfer requires 24 PCS.", 24, 106, st_err, size=13, color=C_SLATE_700, width=380)
    b.button("SR_CTA", "Adjust Transfer Qty", 24, 184, 178, 42, st_err, bg=C_CRIMSON_SOLID, fg=C_WHITE)

    return b.cmds, root


def build_page_2_pos_cashier():
    b = BatchBuilder()
    root = b.frame("02 POS Cashier Terminal", 0, 0, 1440, 900, fill=C_CANVAS, alias="root")

    # Top dark POS header bar (56px)
    top = b.frame("TopBar", 0, 0, 1440, 56, parent=root, fill=C_INK)
    b.wordmark(top, 20, 10, scale=0.95, dark=True)
    b.text("OutletInfo", "Jakarta Store A  |  Register #01  |  Shift #04", 206, 19, top, size=13, style="Medium", color="#CBD5E1")
    b.badge("PosOnline", "ONLINE  |  SYNCED 0", 966, 15, top, C_EMERALD_BG, C_EMERALD_TEXT, C_EMERALD_BORDER, w=156)
    b.button("LangToggle", "EN | ID", 1136, 12, 86, 32, top, bg=C_DARK_CARD, fg=C_DARK_TEXT, border="#334155", radius=6, font_size=12)
    b.button("CloseShiftBtn", "Close Shift", 1236, 12, 110, 32, top, bg=C_DARK_CARD, fg=C_DARK_TEXT, border="#334155", radius=6, font_size=12)
    b.button("MenuBtn", "Menu", 1360, 12, 64, 32, top, bg=C_DARK_CARD, fg=C_DARK_TEXT, border="#334155", radius=6, font_size=12)

    # Left Pane: Catalog & Scan (x=0..880)
    left = b.frame("CatalogPane", 0, 56, 880, 844, parent=root, fill=C_CANVAS)

    # Scan bar
    scan = b.frame("ScanInput", 24, 20, 832, 48, parent=left, fill=C_WHITE, stroke=C_COBALT, stroke_weight=2, radius=8)
    b.text("ScanText", "Scan barcode or search SKU / product name...  [F1]", 16, 15, scan, size=14, color=C_MUTED)
    b.badge("ScannerReady", "HID READY", 726, 11, scan, C_COBALT_TINT, C_COBALT_HOVER, C_COBALT_BORDER, w=90)

    # Category tabs (clean horizontal bar)
    cats = [("All Items", True), ("Groceries", False), ("Beverages", False), ("Wholesale Dus", False), ("Household", False)]
    cx = 24
    for cname, active in cats:
        cw = len(cname) * 8 + 32
        b.button(f"Cat_{cname}", cname, cx, 84, cw, 36, left,
                 bg=C_INK if active else C_WHITE,
                 fg=C_WHITE if active else C_SLATE_700,
                 border=None if active else C_BORDER, radius=6, font_size=13)
        cx += cw + 8

    # Product Catalog Grid (2 columns x 4 rows, flat cards, clear hierarchy)
    products = [
        ("Cooking Oil 1L", "MNY-1L  |  19 PCS", "Rp14,000", "Tier >=6: Rp13,500", False),
        ("Instant Noodles (Box)", "IND-GRG-DUS  |  12 DUS", "Rp112,000", "1 DUS = 40 PCS", False),
        ("White Sugar 1kg", "GUL-1KG  |  45 PCS", "Rp16,500", "Base Unit: PCS", False),
        ("Mineral Water 600ml", "AIR-600  |  144 PCS", "Rp3,500", "Tier >=24: Rp3,000", False),
        ("UHT Full Cream 1L", "SUS-UHT1  |  28 PCS", "Rp19,500", "Base Unit: PCS", False),
        ("Ground Coffee 200g", "KOP-200  |  4 PCS", "Rp22,000", "Low Stock (Min 10)", True),
        ("Dish Liquid 750ml", "SAB-750  |  31 PCS", "Rp15,000", "Base Unit: PCS", False),
        ("Premium Rice 5kg", "BRS-5KG  |  18 SAK", "Rp74,500", "Base Unit: SAK", False),
    ]
    for i, (pname, pmeta, pprice, psub, is_low) in enumerate(products):
        col = i % 2
        row = i // 2
        px = 24 + col * 424
        py = 138 + row * 156
        card = b.frame(f"Prod_{i}", px, py, 408, 140, parent=left, fill=C_WHITE,
                       stroke=C_AMBER_BORDER if is_low else C_BORDER, radius=10)
        b.text(f"PN_{i}", pname, 18, 18, card, size=15, style="SemiBold")
        b.text(f"PM_{i}", pmeta, 18, 44, card, size=12, color=C_MUTED)
        b.text(f"PP_{i}", pprice, 18, 92, card, size=18, style="Bold", color=C_COBALT)
        b.badge(f"PS_{i}", psub, 232, 92, card,
                C_AMBER_BG if is_low else C_CANVAS_ALT,
                C_AMBER_TEXT if is_low else C_SLATE_700,
                C_AMBER_BORDER if is_low else C_BORDER, w=158)

    # Bottom keyboard legend bar in left pane
    b.line("KeyDiv", 24, 780, 832, left)
    b.text("KeyLegend", "Shortcuts:   F1 Search   |   F2 Edit Qty   |   F3 Switch Unit   |   F4 Hold Cart   |   F5 Customer   |   F8 Pay   |   F9 Return",
           24, 798, left, size=12, color=C_MUTED)

    # Right Pane: Active Cart (x=880..1440)
    right = b.frame("CartPane", 880, 56, 560, 844, parent=root, fill=C_WHITE)
    b.line("CartLeftBorder", 0, 0, 1, right)  # handled below with vertical rect
    b.rect("CartBorderV", 0, 0, 1, 844, right, fill=C_BORDER)

    b.text("CartTitle", "Order #POS-TKA-0412", 24, 20, right, size=16, style="SemiBold")
    b.button("HoldBtn", "Hold (F4) [2]", 314, 14, 108, 36, right, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=6, font_size=12)
    b.button("CustBtn", "Walk-in (F5)", 430, 14, 106, 36, right, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=6, font_size=12)
    b.line("CartHdrDiv", 24, 62, 512, right)

    # Cart Item 1 (with Wholesale Tier Applied)
    c1 = b.frame("CartItem1", 24, 78, 512, 108, parent=right, fill=C_CANVAS, stroke=C_BORDER, radius=8)
    b.text("CI1_Name", "Cooking Oil 1L", 16, 14, c1, size=15, style="SemiBold")
    b.text("CI1_Sub", "Rp13,500 / PCS", 16, 38, c1, size=13, color=C_MUTED)
    b.badge("CI1_Tier", "WHOLESALE >= 6 PCS APPLIED", 16, 68, c1, C_EMERALD_BG, C_EMERALD_TEXT, C_EMERALD_BORDER, w=204, h=24)
    b.button("CI1_Uom", "PCS (F3)", 270, 14, 82, 32, c1, bg=C_WHITE, fg=C_COBALT, border=C_COBALT_BORDER, radius=6, font_size=12)
    b.button("CI1_Min", "-", 364, 14, 34, 32, c1, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI1_Qty", "6", 398, 21, c1, size=14, style="Bold", width=38, align="center")
    b.button("CI1_Plus", "+", 436, 14, 34, 32, c1, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI1_Tot", "Rp81,000", 376, 68, c1, size=16, style="Bold", width=120, align="right")

    # Cart Item 2 (DUS unit)
    c2 = b.frame("CartItem2", 24, 198, 512, 92, parent=right, fill=C_WHITE, stroke=C_BORDER, radius=8)
    b.text("CI2_Name", "Instant Noodles (40 PCS / DUS)", 16, 14, c2, size=15, style="SemiBold")
    b.text("CI2_Sub", "Rp112,000 / DUS  (Deducts 40 Base PCS)", 16, 40, c2, size=12, color=C_MUTED)
    b.button("CI2_Uom", "DUS", 300, 14, 54, 32, c2, bg=C_COBALT_TINT, fg=C_COBALT_HOVER, border=C_COBALT_BORDER, radius=6, font_size=12)
    b.button("CI2_Min", "-", 364, 14, 34, 32, c2, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI2_Qty", "1", 398, 21, c2, size=14, style="Bold", width=38, align="center")
    b.button("CI2_Plus", "+", 436, 14, 34, 32, c2, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI2_Tot", "Rp112,000", 376, 58, c2, size=16, style="Bold", width=120, align="right")

    # Cart Item 3
    c3 = b.frame("CartItem3", 24, 302, 512, 86, parent=right, fill=C_WHITE, stroke=C_BORDER, radius=8)
    b.text("CI3_Name", "White Sugar 1kg", 16, 14, c3, size=15, style="SemiBold")
    b.text("CI3_Sub", "Rp16,500 / PCS", 16, 40, c3, size=12, color=C_MUTED)
    b.button("CI3_Uom", "PCS", 300, 14, 54, 32, c3, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=6, font_size=12)
    b.button("CI3_Min", "-", 364, 14, 34, 32, c3, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI3_Qty", "2", 398, 21, c3, size=14, style="Bold", width=38, align="center")
    b.button("CI3_Plus", "+", 436, 14, 34, 32, c3, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=6)
    b.text("CI3_Tot", "Rp33,000", 376, 54, c3, size=16, style="Bold", width=120, align="right")

    # Totals & Pay CTA area
    b.line("TotDiv", 24, 578, 512, right)
    b.text("LblSub", "Subtotal (3 lines, 48 base units)", 24, 598, right, size=13, color=C_MUTED)
    b.text("ValSub", "Rp226,000", 386, 598, right, size=14, style="SemiBold", width=150, align="right")
    b.text("LblDisc", "Wholesale Tier Savings", 24, 626, right, size=13, color=C_EMERALD_TEXT)
    b.text("ValDisc", "-Rp3,000", 386, 626, right, size=14, style="SemiBold", color=C_EMERALD_TEXT, width=150, align="right")
    b.text("LblTax", "Included VAT / PPN (11% eff. PMK 131)", 24, 654, right, size=13, color=C_MUTED)
    b.text("ValTax", "Rp22,396", 386, 654, right, size=14, style="Medium", color=C_SLATE_700, width=150, align="right")

    b.line("GrandDiv", 24, 690, 512, right)
    b.text("LblGrand", "TOTAL DUE", 24, 712, right, size=14, style="SemiBold", color=C_MUTED)
    b.text("ValGrand", "Rp226,000", 286, 704, right, size=32, style="Bold", color=C_INK, width=250, align="right")

    b.button("BtnCashDrawer", "Cash In/Out", 24, 770, 124, 52, right, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=8)
    b.button("BtnPayNow", "Pay Now (F8)", 160, 770, 376, 52, right, bg=C_COBALT, fg=C_WHITE, radius=8, font_size=16)

    return b.cmds, root


def build_page_3_pos_offline():
    b = BatchBuilder()
    root = b.frame("03 POS Offline Mode & Checkout", 0, 0, 1440, 900, fill=C_CANVAS, alias="root")

    # Top bar
    top = b.frame("TopBar", 0, 0, 1440, 56, parent=root, fill=C_INK)
    b.wordmark(top, 20, 10, scale=0.95, dark=True)
    b.text("OutletInfo", "Jakarta Store A  |  Register #01  |  Shift #04", 206, 19, top, size=13, style="Medium", color="#CBD5E1")
    b.badge("PosOffline", "OFFLINE  |  4 QUEUED", 1040, 15, top, C_AMBER_BG, C_AMBER_TEXT, C_AMBER_BORDER, w=156)
    b.button("LangToggle", "EN | ID", 1210, 12, 86, 32, top, bg=C_DARK_CARD, fg=C_DARK_TEXT, border="#334155", radius=6, font_size=12)
    b.button("SyncQueueBtn", "Sync Queue", 1308, 12, 112, 32, top, bg=C_DARK_CARD, fg=C_DARK_TEXT, border="#334155", radius=6, font_size=12)

    # Amber Offline Resilience Banner
    banner = b.frame("OfflineBanner", 0, 56, 1440, 44, parent=root, fill=C_AMBER_BG, stroke=C_AMBER_BORDER)
    b.text("BannerTxt", "OFFLINE MODE ACTIVE: 4 completed orders queued locally in IndexedDB. Cash, Card EDC, and Static QRIS remain enabled; auto-sync runs on reconnect.",
           24, 13, banner, size=13, style="SemiBold", color=C_AMBER_TEXT)

    # Left: Payment Dialog Surface (centered hero panel)
    pay = b.frame("CheckoutPanel", 48, 128, 860, 728, parent=root, fill=C_WHITE, stroke=C_BORDER, radius=12)
    b.text("PayH1", "Checkout Payment: Order #POS-TKA-0413", 32, 28, pay, size=20, style="Bold")
    b.text("PaySub", "Stored locally with UUIDv7 idempotency key for safe sync.", 32, 58, pay, size=13, color=C_MUTED)
    b.button("BtnBackCart", "Back to Cart (Esc)", 676, 28, 152, 38, pay, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=12)
    b.line("PayDiv1", 32, 92, 796, pay)

    # Payment Method Tabs (showing Dynamic QRIS clearly disabled offline)
    b.button("PM_Cash", "Cash (Active)", 32, 114, 178, 48, pay, bg=C_COBALT, fg=C_WHITE, radius=8, font_size=14)
    b.button("PM_EDC", "Card EDC", 224, 114, 178, 48, pay, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=14)
    b.button("PM_SQRIS", "Static QRIS", 416, 114, 178, 48, pay, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=14)
    b.button("PM_DQRIS", "Dynamic QRIS (Offline)", 608, 114, 220, 48, pay, bg="#F1F5F9", fg="#64748B", border=C_BORDER, radius=8, font_size=13)

    # Total & Tendered Box
    tot_box = b.frame("TotBox", 32, 188, 796, 118, parent=pay, fill=C_CANVAS, stroke=C_BORDER, radius=10)
    b.text("TB_Lbl1", "TOTAL AMOUNT DUE", 24, 20, tot_box, size=12, style="SemiBold", color=C_MUTED)
    b.text("TB_Val1", "Rp226,000", 24, 44, tot_box, size=32, style="Bold", color=C_INK)
    b.text("TB_Lbl2", "CASH TENDERED", 420, 20, tot_box, size=12, style="SemiBold", color=C_MUTED)
    b.text("TB_Val2", "Rp250,000", 420, 44, tot_box, size=32, style="Bold", color=C_COBALT)

    # Quick Tender Denominations
    b.text("QuickLbl", "Quick Cash Tender", 32, 330, pay, size=13, style="SemiBold", color=C_SLATE_700)
    denoms = ["Exact (Rp226,000)", "Rp250,000", "Rp300,000", "Rp500,000"]
    for idx, dlabel in enumerate(denoms):
        b.button(f"Denom_{idx}", dlabel, 32 + idx * 202, 358, 188, 48, pay,
                 bg=C_COBALT_TINT if idx == 1 else C_WHITE,
                 fg=C_COBALT_HOVER if idx == 1 else C_INK,
                 border=C_COBALT_BORDER if idx == 1 else C_BORDER_STRONG, radius=8, font_size=13)

    # Change & Printer Channel Status
    chg_box = b.frame("ChangeBox", 32, 434, 796, 92, parent=pay, fill=C_EMERALD_BG, stroke=C_EMERALD_BORDER, radius=10)
    b.text("ChgLbl", "CHANGE TO RETURN", 24, 18, chg_box, size=12, style="SemiBold", color=C_EMERALD_TEXT)
    b.text("ChgVal", "Rp24,000", 24, 40, chg_box, size=28, style="Bold", color=C_EMERALD_TEXT)
    b.text("PrtStatus", "Printer: Epson TM-T82 (WebUSB Connected)  |  Kick Cash Drawer: ON", 340, 38, chg_box, size=13, style="Medium", color=C_EMERALD_TEXT)

    b.button("BtnSplit", "Add Split Payment", 32, 558, 220, 52, pay, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=8)
    b.button("BtnConfirmPrint", "Confirm & Print Receipt (Enter)", 268, 558, 560, 52, pay, bg=C_COBALT, fg=C_WHITE, radius=8, font_size=16)
    b.text("OfflineFoot", "Note: Stock balances update locally now and reconcile automatically via /v1/pos/sync/push when internet returns.",
           32, 636, pay, size=12, color=C_MUTED, width=780)

    # Right: 58mm 1-Bit Thermal Receipt Preview
    rec_wrap = b.frame("ReceiptPreviewCard", 940, 128, 452, 728, parent=root, fill=C_CANVAS_ALT, stroke=C_BORDER, radius=12)
    b.text("RP_Title", "58mm 1-Bit Thermal Receipt Preview", 28, 24, rec_wrap, size=15, style="SemiBold")
    b.text("RP_Sub", "Pure #000000 ESC/POS output (384px raster logo)", 28, 48, rec_wrap, size=12, color=C_MUTED)

    paper = b.frame("ThermalPaper", 66, 90, 320, 606, parent=rec_wrap, fill=C_WHITE, stroke=C_BORDER_STRONG, radius=4)
    # 1-bit pure black logo mark
    p_mark = b.frame("T_Mark", 136, 22, 48, 36, parent=paper, fill=C_WHITE, stroke="#000000", stroke_weight=3, radius=4)
    b.rect("T_M1", 10, 8, 28, 8, p_mark, fill="#000000")
    b.rect("T_M2", 10, 20, 12, 10, p_mark, fill="#000000")
    b.rect("T_M3", 26, 20, 12, 10, p_mark, fill=C_WHITE, stroke="#000000", stroke_weight=2)

    b.text("T_Brand", "STOCKVERA MART - STORE A", 58, 70, paper, size=14, style="Bold", color="#000000")
    b.text("T_Addr", "Jl. Kebon Jeruk No. 18, Jakarta", 66, 92, paper, size=11, color="#000000")
    b.text("T_Sep1", "----------------------------------------", 18, 114, paper, size=12, color="#000000")
    b.text("T_Meta1", "No: POS-TKA-0413   Date: 17 Dec 2026", 18, 134, paper, size=11, color="#000000")
    b.text("T_Meta2", "Shift: #04   Sync: OFFLINE QUEUED", 18, 152, paper, size=11, color="#000000")
    b.text("T_Sep2", "----------------------------------------", 18, 172, paper, size=12, color="#000000")

    b.text("T_I1", "Cooking Oil 1L", 18, 194, paper, size=12, style="SemiBold", color="#000000")
    b.text("T_I1b", "  6 PCS x Rp13,500", 18, 212, paper, size=11, color="#000000")
    b.text("T_I1p", "Rp81,000", 192, 212, paper, size=11, style="Medium", color="#000000", width=110, align="right")
    b.text("T_I2", "Instant Noodles (40 PCS)", 18, 238, paper, size=12, style="SemiBold", color="#000000")
    b.text("T_I2b", "  1 DUS x Rp112,000", 18, 256, paper, size=11, color="#000000")
    b.text("T_I2p", "Rp112,000", 192, 256, paper, size=11, style="Medium", color="#000000", width=110, align="right")
    b.text("T_I3", "White Sugar 1kg", 18, 282, paper, size=12, style="SemiBold", color="#000000")
    b.text("T_I3b", "  2 PCS x Rp16,500", 18, 300, paper, size=11, color="#000000")
    b.text("T_I3p", "Rp33,000", 192, 300, paper, size=11, style="Medium", color="#000000", width=110, align="right")

    b.text("T_Sep3", "----------------------------------------", 18, 326, paper, size=12, color="#000000")
    b.text("T_Tot", "TOTAL", 18, 348, paper, size=13, style="Bold", color="#000000")
    b.text("T_TotP", "Rp226,000", 182, 348, paper, size=13, style="Bold", color="#000000", width=120, align="right")
    b.text("T_Cash", "CASH", 18, 372, paper, size=12, color="#000000")
    b.text("T_CashP", "Rp250,000", 182, 372, paper, size=12, color="#000000", width=120, align="right")
    b.text("T_Chg", "CHANGE", 18, 392, paper, size=12, color="#000000")
    b.text("T_ChgP", "Rp24,000", 182, 392, paper, size=12, color="#000000", width=120, align="right")
    b.text("T_Vat", "Incl. VAT/PPN (11% eff.):", 18, 416, paper, size=11, color="#000000")
    b.text("T_VatP", "Rp22,396", 192, 416, paper, size=11, color="#000000", width=110, align="right")
    b.text("T_Sep4", "----------------------------------------", 18, 440, paper, size=12, color="#000000")
    b.text("T_Thx", "Thank you for shopping with us", 64, 466, paper, size=11, style="SemiBold", color="#000000")

    # Crisp 1-bit barcode bars at bottom of receipt
    bx = 44
    for bw in [3, 1, 2, 4, 1, 2, 3, 1, 2, 1, 4, 2, 1, 3, 2, 1, 3, 2, 4, 1, 2, 3, 1, 2, 3]:
        b.rect(f"Bar_{bx}", bx, 502, bw, 46, paper, fill="#000000")
        bx += bw + 6
    b.text("T_BcNum", "019B1250-0413-OFFLINE", 86, 558, paper, size=11, color="#000000")

    return b.cmds, root


def build_page_4_wms_dashboard():
    b = BatchBuilder()
    root = b.frame("04 WMS Backoffice & Stock Ledger", 0, 0, 1440, 900, fill=C_CANVAS, alias="root")

    # Designed Sidebar (248px)
    side = b.frame("Sidebar", 0, 0, 248, 900, parent=root, fill=C_INK)
    b.wordmark(side, 20, 22, scale=0.95, dark=True)
    b.line("SideDiv", 20, 74, 208, side, color=C_DARK_BORDER)

    b.text("GrpCore", "CORE & INVENTORY", 20, 92, side, size=11, style="SemiBold", color=C_DARK_MUTED)
    nav_core = [("Overview", False), ("Catalog & Multi-UoM", False), ("Stock Ledger (SSOT)", True)]
    ny = 116
    for label, active in nav_core:
        b.button(f"Nav_{label}", label, 16, ny, 216, 38, side,
                 bg=C_COBALT if active else C_INK,
                 fg=C_WHITE if active else "#CBD5E1", radius=8, font_size=13, align="left")
        ny += 42

    b.text("GrpWms", "WAREHOUSE (WMS)", 20, 260, side, size=11, style="SemiBold", color=C_DARK_MUTED)
    nav_wms = ["Purchase Orders", "Goods Receipts (GRN)", "Stock Transfers", "Cycle Count / Opname"]
    ny = 284
    for label in nav_wms:
        b.button(f"Nav_{label}", label, 16, ny, 216, 36, side, bg=C_INK, fg="#CBD5E1", radius=8, font_size=13, align="left")
        ny += 40

    b.text("GrpPos", "OPERATIONS & BILLING", 20, 464, side, size=11, style="SemiBold", color=C_DARK_MUTED)
    nav_ops = ["POS Shifts & Exceptions", "Reports & VAT Export", "Plan & Billing"]
    ny = 488
    for label in nav_ops:
        b.button(f"Nav_{label}", label, 16, ny, 216, 36, side, bg=C_INK, fg="#CBD5E1", radius=8, font_size=13, align="left")
        ny += 40

    # Trial status box at bottom of sidebar
    trial = b.frame("TrialBox", 16, 768, 216, 108, parent=side, fill=C_DARK_CARD, stroke=C_DARK_BORDER, radius=10)
    b.text("Tr_H", "Unified Business Trial", 14, 14, trial, size=12, style="SemiBold", color=C_DARK_TEXT)
    b.text("Tr_Sub", "11 days left  |  EN / USD", 14, 34, trial, size=11, color=C_DARK_MUTED)
    b.button("Tr_Btn", "Choose Plan", 14, 62, 188, 32, trial, bg=C_COBALT, fg=C_WHITE, radius=6, font_size=12)

    # Main Workspace (x=248..1440)
    main = b.frame("MainArea", 248, 0, 1192, 900, parent=root, fill=C_CANVAS)

    # Page header
    b.text("MainH1", "Stock Ledger & Multi-Location Balance", 32, 28, main, size=22, style="Bold")
    b.text("MainSub", "Immutable audit trail with Moving Weighted Average Cost (WAC) across warehouses and POS outlets.",
           32, 58, main, size=13, color=C_MUTED)
    b.button("BtnLang", "EN | ID", 764, 30, 84, 40, main, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=12)
    b.button("BtnTransfer", "New Stock Transfer", 860, 30, 148, 40, main, bg=C_WHITE, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=12)
    b.button("BtnGRN", "+ Goods Receipt", 1020, 30, 140, 40, main, bg=C_COBALT, fg=C_WHITE, radius=8, font_size=12)

    # Operational Status Row (real simulation numbers from docs/04, asymmetric emphasis on focal valuation)
    k1 = b.frame("KPI_Val", 32, 104, 360, 108, parent=main, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("K1_L", "Tracked SKU Valuation (MNY-1L Sample)", 20, 18, k1, size=12, style="Medium", color=C_MUTED)
    b.text("K1_V", "Rp1,798,000", 20, 44, k1, size=26, style="Bold", color=C_INK)
    b.text("K1_S", "174 Base PCS total  |  WAC Rp10,333.33", 20, 78, k1, size=12, color=C_EMERALD_TEXT)

    k2 = b.frame("KPI_Loc", 412, 104, 240, 108, parent=main, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("K2_L", "Central Warehouse", 20, 18, k2, size=12, style="Medium", color=C_MUTED)
    b.text("K2_V", "156 PCS", 20, 44, k2, size=24, style="Bold")
    b.text("K2_S", "0 In-Transit", 20, 78, k2, size=12, color=C_MUTED)

    k3 = b.frame("KPI_Store", 672, 104, 240, 108, parent=main, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("K3_L", "Jakarta Store A", 20, 18, k3, size=12, style="Medium", color=C_MUTED)
    b.text("K3_V", "18 PCS", 20, 44, k3, size=24, style="Bold")
    b.text("K3_S", "After opname (-2 PCS)", 20, 78, k3, size=12, color=C_MUTED)

    k4 = b.frame("KPI_Exc", 932, 104, 228, 108, parent=main, fill=C_CRIMSON_BG, stroke=C_CRIMSON_BORDER, radius=10)
    b.text("K4_L", "Offline Sync Exceptions", 20, 18, k4, size=12, style="SemiBold", color=C_CRIMSON_TEXT)
    b.text("K4_V", "1 Alert", 20, 44, k4, size=24, style="Bold", color=C_CRIMSON_TEXT)
    b.text("K4_S", "Requires opname review", 20, 78, k4, size=12, color=C_CRIMSON_TEXT)

    # Filter bar
    flt = b.frame("FilterBar", 32, 232, 1128, 52, parent=main, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("F_Sku", "SKU: MNY-1L (Cooking Oil 1L)", 20, 17, flt, size=13, style="SemiBold")
    b.text("F_Loc", "Location: All Locations", 280, 17, flt, size=13, color=C_SLATE_700)
    b.text("F_Type", "Type: All Movements", 490, 17, flt, size=13, color=C_SLATE_700)
    b.button("F_Export", "Export CSV", 1016, 8, 96, 36, flt, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=6, font_size=12)

    # Ledger Table (Immutable append-only rows from docs/04 simulation)
    tbl = b.frame("LedgerTable", 32, 300, 1128, 568, parent=main, fill=C_WHITE, stroke=C_BORDER, radius=10)
    th = b.frame("TableHdr", 0, 0, 1128, 44, parent=tbl, fill=C_CANVAS_ALT)
    b.line("ThDiv", 0, 43, 1128, th)
    cols = [
        ("DOCUMENT REF", 20), ("EVENT TYPE", 188), ("LOCATION", 336),
        ("DOC QTY", 496), ("BASE DELTA", 612), ("BALANCE AFTER", 748),
        ("UNIT COST (WAC)", 896), ("TIMESTAMP", 1024),
    ]
    for cname, cx in cols:
        b.text(f"TH_{cname}", cname, cx, 15, th, size=11, style="SemiBold", color=C_MUTED)

    rows = [
        ("OPN-TKA-001", "OPNAME_ADJ", "Jakarta Store A", "-2 PCS", "-2.0000", "18.0000 PCS", "Rp10,333.33", "17 Dec 10:15", C_AMBER_BG, C_AMBER_TEXT),
        ("RET-TKA-014", "POS_RETURN", "Jakarta Store A", "+1 PCS", "+1.0000", "20.0000 PCS", "Rp10,333.33", "17 Dec 09:40", C_EMERALD_BG, C_EMERALD_TEXT),
        ("POS-TKA-0411", "POS_SALE", "Jakarta Store A", "-5 PCS", "-5.0000", "19.0000 PCS", "Rp10,333.33", "17 Dec 09:12", C_CANVAS_ALT, C_INK),
        ("TRF-WH1-029", "TRANSFER_IN", "Jakarta Store A", "+2 DUS", "+24.0000", "24.0000 PCS", "Rp10,333.33", "16 Dec 16:30", C_COBALT_TINT, C_COBALT_HOVER),
        ("TRF-WH1-029", "TRANSFER_OUT", "Central Warehouse", "-2 DUS", "-24.0000", "156.0000 PCS", "Rp10,333.33", "16 Dec 14:05", C_COBALT_TINT, C_COBALT_HOVER),
        ("GRN-2026-084", "GRN_IN", "Central Warehouse", "+5 DUS", "+60.0000", "180.0000 PCS", "Rp11,000.00", "15 Dec 11:20", C_EMERALD_BG, C_EMERALD_TEXT),
        ("GRN-2026-079", "GRN_IN", "Central Warehouse", "+10 DUS", "+120.0000", "120.0000 PCS", "Rp10,000.00", "14 Dec 09:00", C_EMERALD_BG, C_EMERALD_TEXT),
    ]
    for r_idx, (ref, etype, loc, dqty, delta, bal, cost, ts, bg_b, fg_b) in enumerate(rows):
        ry = 44 + r_idx * 72
        row_f = b.frame(f"Row_{r_idx}", 0, ry, 1128, 72, parent=tbl, fill=C_WHITE)
        b.line(f"RowDiv_{r_idx}", 20, 71, 1088, row_f)
        b.text(f"R_Ref_{r_idx}", ref, 20, 27, row_f, size=13, style="SemiBold", color=C_COBALT)
        b.badge(f"R_Type_{r_idx}", etype, 188, 23, row_f, bg_b, fg_b, w=124, h=26)
        b.text(f"R_Loc_{r_idx}", loc, 336, 27, row_f, size=13, color=C_SLATE_700)
        b.text(f"R_Dqty_{r_idx}", dqty, 496, 27, row_f, size=13, style="Medium")
        b.text(f"R_Delta_{r_idx}", delta, 612, 27, row_f, size=13, style="SemiBold",
               color=C_EMERALD_TEXT if delta.startswith("+") else C_CRIMSON_TEXT)
        b.text(f"R_Bal_{r_idx}", bal, 748, 27, row_f, size=13, style="SemiBold")
        b.text(f"R_Cost_{r_idx}", cost, 896, 27, row_f, size=13, color=C_SLATE_700)
        b.text(f"R_Ts_{r_idx}", ts, 1024, 27, row_f, size=12, color=C_MUTED)

    return b.cmds, root


def build_page_5_mobile_reflow():
    b = BatchBuilder()
    root = b.frame("05 Mobile Warehouse & Pricing Reflow", 0, 0, 1440, 960, fill=C_CANVAS_ALT, alias="root")

    b.text("M_Title", "Mobile Reflow: PDA Warehouse Operations & Modular Pricing (390x844)", 48, 24, root, size=18, style="Bold")
    b.text("M_Sub", "True single-column mobile reflow with >= 48px touch targets and zero horizontal overflow.", 48, 50, root, size=13, color=C_MUTED)

    # Frame A: Blind Stocktake (Opname)
    fa = b.frame("Mobile_A_BlindOpname", 48, 84, 390, 844, parent=root, fill=C_CANVAS, stroke=C_BORDER_STRONG, radius=24)
    ta = b.frame("MA_Top", 0, 0, 390, 56, parent=fa, fill=C_INK)
    b.text("MA_H", "Cycle Count  |  Store A", 20, 18, ta, size=15, style="SemiBold", color=C_DARK_TEXT)
    b.badge("MA_Lang", "EN", 328, 15, ta, C_DARK_CARD, C_DARK_TEXT, "#334155", w=42, h=26)

    ba = b.frame("MA_Blind", 16, 72, 358, 44, parent=fa, fill=C_AMBER_BG, stroke=C_AMBER_BORDER, radius=8)
    b.text("MA_BlindTxt", "BLIND MODE: System balance hidden", 20, 13, ba, size=13, style="SemiBold", color=C_AMBER_TEXT)

    sa = b.frame("MA_Scan", 16, 130, 358, 48, parent=fa, fill=C_WHITE, stroke=C_COBALT, stroke_weight=2, radius=8)
    b.text("MA_ScanTxt", "Scan barcode to count... [Camera]", 14, 15, sa, size=13, color=C_MUTED)

    ca = b.frame("MA_Item", 16, 194, 358, 260, parent=fa, fill=C_WHITE, stroke=C_BORDER, radius=12)
    b.text("MA_Sku", "SKU: MNY-1L", 20, 20, ca, size=12, style="SemiBold", color=C_COBALT)
    b.text("MA_Name", "Cooking Oil 1L", 20, 42, ca, size=18, style="Bold")
    b.text("MA_Hint", "Counted unit: PCS (1 DUS = 12 PCS)", 20, 70, ca, size=12, color=C_MUTED)
    b.button("MA_Uom1", "PCS", 20, 102, 152, 44, ca, bg=C_INK, fg=C_WHITE, radius=8)
    b.button("MA_Uom2", "DUS", 186, 102, 152, 44, ca, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=8)
    b.button("MA_Min", "-", 20, 168, 72, 56, ca, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=10, font_size=20)
    b.text("MA_Qty", "18", 104, 180, ca, size=28, style="Bold", width=150, align="center")
    b.button("MA_Plus", "+", 266, 168, 72, 56, ca, bg=C_COBALT, fg=C_WHITE, radius=10, font_size=20)

    b.text("MA_Prog", "Session OPN-TKA-001: 14 of 40 SKUs counted", 16, 476, fa, size=13, style="Medium", color=C_SLATE_700)
    b.button("MA_Save", "Save Count & Next SKU", 16, 764, 358, 52, fa, bg=C_COBALT, fg=C_WHITE, radius=10, font_size=15)

    # Frame B: Partial Goods Receipt (GRN)
    fb = b.frame("Mobile_B_GRN", 525, 84, 390, 844, parent=root, fill=C_CANVAS, stroke=C_BORDER_STRONG, radius=24)
    tb = b.frame("MB_Top", 0, 0, 390, 56, parent=fb, fill=C_INK)
    b.text("MB_H", "Receiving  |  Central WH", 20, 18, tb, size=15, style="SemiBold", color=C_DARK_TEXT)
    b.badge("MB_Status", "PO PARTIAL", 274, 15, tb, C_COBALT_TINT, C_COBALT_HOVER, C_COBALT_BORDER, w=96, h=26)

    pb = b.frame("MB_Info", 16, 72, 358, 92, parent=fb, fill=C_WHITE, stroke=C_BORDER, radius=10)
    b.text("MB_PO", "PO-2026-0084  |  Central Warehouse", 16, 16, pb, size=14, style="SemiBold")
    b.text("MB_ProgTxt", "Received: 6 of 10 DUS ordered (60%)", 16, 40, pb, size=12, color=C_MUTED)
    b.rect("MB_BarBg", 16, 66, 326, 8, pb, fill=C_CANVAS_ALT, radius=4)
    b.rect("MB_BarFg", 16, 66, 196, 8, pb, fill=C_EMERALD_SOLID, radius=4)

    grn_items = [
        ("Cooking Oil 1L", "Ordered: 10 DUS  |  Scanned: 6 DUS", "Cost: Rp120,000 / DUS"),
        ("White Sugar 1kg", "Ordered: 5 SAK   |  Scanned: 5 SAK", "Matched 100%"),
        ("Mineral Water", "Ordered: 20 DUS  |  Scanned: 0 DUS", "Pending scan"),
    ]
    for idx, (gn, gs, gc) in enumerate(grn_items):
        gy = 180 + idx * 124
        gc_f = b.frame(f"MB_Item_{idx}", 16, gy, 358, 110, parent=fb, fill=C_WHITE, stroke=C_BORDER, radius=10)
        b.text(f"GI_N_{idx}", gn, 16, 16, gc_f, size=15, style="SemiBold")
        b.text(f"GI_S_{idx}", gs, 16, 42, gc_f, size=12, color=C_SLATE_700)
        b.text(f"GI_C_{idx}", gc, 16, 68, gc_f, size=12, style="Medium", color=C_EMERALD_TEXT if idx == 1 else C_MUTED)
        b.button(f"GI_Btn_{idx}", "+1 Scan", 254, 52, 88, 44, gc_f, bg=C_CANVAS, fg=C_INK, border=C_BORDER_STRONG, radius=8, font_size=12)

    b.button("MB_Post", "Post GRN & Recalculate WAC", 16, 764, 358, 52, fb, bg=C_EMERALD_SOLID, fg=C_WHITE, radius=10, font_size=15)

    # Frame C: Mobile Modular Pricing & Locale Switcher (Real 4-tier structure, no 3-col slop)
    fc = b.frame("Mobile_C_Pricing", 1002, 84, 390, 844, parent=root, fill=C_CANVAS, stroke=C_BORDER_STRONG, radius=24)
    tc = b.frame("MC_Top", 0, 0, 390, 56, parent=fc, fill=C_INK)
    b.text("MC_H", "Stockvera Plans", 20, 18, tc, size=15, style="SemiBold", color=C_DARK_TEXT)
    b.badge("MC_Lang", "EN | USD", 288, 15, tc, C_DARK_CARD, C_DARK_TEXT, "#334155", w=82, h=26)

    b.text("MC_Trial", "14-day Unified Trial included. Downgrades to Free Starter.", 16, 72, fc, size=12, color=C_MUTED, width=358)

    plans = [
        ("Starter (Free Forever)", "$0 / mo", "1 location, 1 register, 250 SKUs, 300 tx/mo", False, "Current Plan"),
        ("POS Pro (Standalone)", "$19 / mo", "Unlimited SKUs & offline sync, Blind Shift, QRIS", False, "Select POS Pro"),
        ("WMS Pro (Standalone)", "$29 / mo", "PO, Partial GRN, In-Transit Transfer, WAC", False, "Select WMS Pro"),
        ("Unified Business (WMS + POS)", "$39 / mo", "1 Warehouse + 1 Store, 3 Registers, Public API", True, "Start 14-Day Trial"),
    ]
    for idx, (pn, pp, pd, highlight, pcta) in enumerate(plans):
        py = 112 + idx * 162
        pf = b.frame(f"Plan_{idx}", 16, py, 358, 148, parent=fc,
                     fill=C_WHITE, stroke=C_COBALT if highlight else C_BORDER,
                     stroke_weight=2 if highlight else 1, radius=10)
        b.text(f"PN_{idx}", pn, 16, 16, pf, size=15, style="Bold", color=C_COBALT if highlight else C_INK)
        b.text(f"PP_{idx}", pp, 242, 16, pf, size=15, style="Bold", width=100, align="right")
        b.text(f"PD_{idx}", pd, 16, 44, pf, size=12, color=C_MUTED, width=326)
        b.button(f"PB_{idx}", pcta, 16, 86, 326, 44, pf,
                 bg=C_COBALT if highlight else C_CANVAS,
                 fg=C_WHITE if highlight else C_INK,
                 border=None if highlight else C_BORDER_STRONG, radius=8, font_size=13)

    b.text("MC_PPP", "PPP Indonesia pricing: Rp0 / Rp149k / Rp229k / Rp299k", 16, 774, fc, size=12, style="Medium", color=C_SLATE_700)
    b.text("MC_Ann", "Annual billing saves 20%.", 16, 796, fc, size=12, color=C_MUTED)

    return b.cmds, root


def main():
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    RENDERS_DIR.mkdir(parents=True, exist_ok=True)

    p1_cmds, _ = build_page_1_design_system()
    p2_cmds, _ = build_page_2_pos_cashier()
    p3_cmds, _ = build_page_3_pos_offline()
    p4_cmds, _ = build_page_4_wms_dashboard()
    p5_cmds, _ = build_page_5_mobile_reflow()

    figcraft_path = (WORK_DIR / "stockvera-uiux.figcraft").as_posix()
    fig_path = (EXPORTS_DIR / "stockvera-uiux.fig").as_posix()

    steps = [
        {"tool": "run_command", "args": {"command": "file.new", "params": {"name": "Stockvera UI/UX Kit"}}},
        # Page 1
        {"tool": "run_command", "args": {"command": "page.rename", "params": {"name": "01 Design System"}}},
        {"tool": "run_command", "args": {"command": "page.setBackground", "params": {"color": "#E2E8F0"}}},
        {"tool": "batch", "name": "b1", "args": {"label": "Build Page 1", "commands": p1_cmds}},
        {"tool": "export", "args": {"format": "png", "scale": 1, "ids": ["{{b1.0.id}}"], "path": (EXPORTS_DIR / "01-design-system.png").as_posix()}},
        # Page 2
        {"tool": "run_command", "args": {"command": "page.add", "params": {"name": "02 POS Cashier"}}},
        {"tool": "run_command", "args": {"command": "page.setBackground", "params": {"color": "#E2E8F0"}}},
        {"tool": "batch", "name": "b2", "args": {"label": "Build Page 2", "commands": p2_cmds}},
        {"tool": "export", "args": {"format": "png", "scale": 1, "ids": ["{{b2.0.id}}"], "path": (EXPORTS_DIR / "02-pos-cashier.png").as_posix()}},
        # Page 3
        {"tool": "run_command", "args": {"command": "page.add", "params": {"name": "03 POS Offline"}}},
        {"tool": "run_command", "args": {"command": "page.setBackground", "params": {"color": "#E2E8F0"}}},
        {"tool": "batch", "name": "b3", "args": {"label": "Build Page 3", "commands": p3_cmds}},
        {"tool": "export", "args": {"format": "png", "scale": 1, "ids": ["{{b3.0.id}}"], "path": (EXPORTS_DIR / "03-pos-offline-payment.png").as_posix()}},
        # Page 4
        {"tool": "run_command", "args": {"command": "page.add", "params": {"name": "04 WMS Ledger"}}},
        {"tool": "run_command", "args": {"command": "page.setBackground", "params": {"color": "#E2E8F0"}}},
        {"tool": "batch", "name": "b4", "args": {"label": "Build Page 4", "commands": p4_cmds}},
        {"tool": "export", "args": {"format": "png", "scale": 1, "ids": ["{{b4.0.id}}"], "path": (EXPORTS_DIR / "04-wms-dashboard.png").as_posix()}},
        # Page 5
        {"tool": "run_command", "args": {"command": "page.add", "params": {"name": "05 Mobile Reflow"}}},
        {"tool": "run_command", "args": {"command": "page.setBackground", "params": {"color": "#E2E8F0"}}},
        {"tool": "batch", "name": "b5", "args": {"label": "Build Page 5", "commands": p5_cmds}},
        {"tool": "export", "args": {"format": "png", "scale": 1, "ids": ["{{b5.0.id}}"], "path": (EXPORTS_DIR / "05-mobile-warehouse-pos.png").as_posix()}},
        # Save native .figcraft and experimental .fig
        {"tool": "save_file", "args": {"path": figcraft_path}},
        {"tool": "save_file", "args": {"path": fig_path}},
    ]

    recipe_path = WORK_DIR / "recipe.json"
    recipe_path.write_text(json.dumps({"steps": steps}, indent=2), encoding="utf-8")

    cmd = [
        sys.executable,
        str(MCP_CALL),
        "figcraft",
        "--script",
        recipe_path.as_posix(),
        "--out",
        RENDERS_DIR.as_posix(),
    ]
    res = subprocess.run(cmd, check=False)
    sys.exit(res.returncode)


if __name__ == "__main__":
    main()
