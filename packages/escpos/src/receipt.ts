import { ESCPOS_COMMANDS } from "./commands";

export interface ReceiptLineItem {
  name: string;
  qtyUom: string;
  uomCode: string;
  unitPriceFormatted: string;
  lineTotalFormatted: string;
}

export interface ReceiptPayload {
  storeName: string;
  locationName: string;
  receiptNumber: string;
  occurredAt: string;
  cashierName: string;
  items: ReceiptLineItem[];
  subtotalFormatted: string;
  taxFormatted: string;
  grandTotalFormatted: string;
  paymentMethod: string;
  tenderedFormatted: string;
  changeFormatted: string;
  openDrawer?: boolean;
  offlineQueued?: boolean;
}

function encodeAscii(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes[i] = code >= 32 && code <= 126 ? code : 0x3f;
  }
  return bytes;
}

function padPair(left: string, right: string, width = 32): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  const trimmedLeft = cleanLeft.length > maxLeft ? cleanLeft.slice(0, maxLeft) : cleanLeft;
  const spaces = Math.max(1, width - trimmedLeft.length - cleanRight.length);
  return `${trimmedLeft}${" ".repeat(spaces)}${cleanRight}\n`;
}

/**
 * Build raw ESC/POS bytes formatted for 58mm (32-column) thermal receipt printers.
 */
export function buildReceipt58mm(receipt: ReceiptPayload): Uint8Array {
  const chunks: Uint8Array[] = [];
  const pushText = (s: string) => chunks.push(encodeAscii(s));

  chunks.push(ESCPOS_COMMANDS.INIT);
  chunks.push(ESCPOS_COMMANDS.ALIGN_CENTER);
  chunks.push(ESCPOS_COMMANDS.BOLD_ON);
  pushText(`${receipt.storeName.slice(0, 32)}\n`);
  chunks.push(ESCPOS_COMMANDS.BOLD_OFF);
  pushText(`${receipt.locationName.slice(0, 32)}\n`);
  pushText("--------------------------------\n");

  chunks.push(ESCPOS_COMMANDS.ALIGN_LEFT);
  pushText(`No: ${receipt.receiptNumber}\n`);
  pushText(`At: ${receipt.occurredAt.slice(0, 19).replace("T", " ")}\n`);
  pushText(`By: ${receipt.cashierName}\n`);
  if (receipt.offlineQueued) {
    pushText("[OFFLINE RECEIPT - QUEUED]\n");
  }
  pushText("--------------------------------\n");

  for (const item of receipt.items) {
    pushText(`${item.name.slice(0, 32)}\n`);
    const leftDetail = `${item.qtyUom} ${item.uomCode} x ${item.unitPriceFormatted}`;
    pushText(padPair(leftDetail, item.lineTotalFormatted, 32));
  }

  pushText("--------------------------------\n");
  pushText(padPair("Subtotal", receipt.subtotalFormatted, 32));
  pushText(padPair("Tax", receipt.taxFormatted, 32));
  chunks.push(ESCPOS_COMMANDS.BOLD_ON);
  pushText(padPair("TOTAL", receipt.grandTotalFormatted, 32));
  chunks.push(ESCPOS_COMMANDS.BOLD_OFF);
  pushText(padPair(receipt.paymentMethod, receipt.tenderedFormatted, 32));
  pushText(padPair("Change", receipt.changeFormatted, 32));
  pushText("\n");

  chunks.push(ESCPOS_COMMANDS.ALIGN_CENTER);
  pushText("Thank you - Stockvera POS\n\n\n");
  if (receipt.openDrawer) {
    chunks.push(ESCPOS_COMMANDS.CASH_DRAWER_KICK);
  }
  chunks.push(ESCPOS_COMMANDS.CUT_FULL);

  const totalLength = chunks.reduce((acc, part) => acc + part.length, 0);
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
