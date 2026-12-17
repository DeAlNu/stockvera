// Standard ESC/POS thermal printer byte sequences (Epson / Star / Xprinter / Panda compatible)
export const ESC = 0x1b;
export const GS = 0x1d;

export const ESCPOS_COMMANDS = {
  INIT: new Uint8Array([ESC, 0x40]),
  ALIGN_LEFT: new Uint8Array([ESC, 0x61, 0x00]),
  ALIGN_CENTER: new Uint8Array([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: new Uint8Array([ESC, 0x61, 0x02]),
  BOLD_ON: new Uint8Array([ESC, 0x45, 0x01]),
  BOLD_OFF: new Uint8Array([ESC, 0x45, 0x00]),
  FONT_A: new Uint8Array([ESC, 0x4d, 0x00]), // 12x24
  FONT_B: new Uint8Array([ESC, 0x4d, 0x01]), // 9x17
  CUT_FULL: new Uint8Array([GS, 0x56, 0x41, 0x03]),
  CASH_DRAWER_KICK: new Uint8Array([ESC, 0x70, 0x00, 0x19, 0xfa]),
} as const;

export * from "./receipt";
