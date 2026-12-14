import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const enDir = path.join(__dirname, "locales", "en");
const idDir = path.join(__dirname, "locales", "id");

function flattenKeys(obj, prefix = "") {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

const enFiles = fs.readdirSync(enDir).filter((f) => f.endsWith(".json"));
let hasError = false;

for (const file of enFiles) {
  const enPath = path.join(enDir, file);
  const idPath = path.join(idDir, file);
  if (!fs.existsSync(idPath)) {
    console.error(`Missing Indonesian locale file: ${idPath}`);
    hasError = true;
    continue;
  }

  const enKeys = new Set(flattenKeys(JSON.parse(fs.readFileSync(enPath, "utf8"))));
  const idKeys = new Set(flattenKeys(JSON.parse(fs.readFileSync(idPath, "utf8"))));

  for (const key of enKeys) {
    if (!idKeys.has(key)) {
      console.error(`[${file}] Missing key in id locale: ${key}`);
      hasError = true;
    }
  }
  for (const key of idKeys) {
    if (!enKeys.has(key)) {
      console.error(`[${file}] Extra key in id locale not present in en: ${key}`);
      hasError = true;
    }
  }
  console.log(`[${file}] Parity verified: ${enKeys.size} keys matched between en and id.`);
}

if (hasError) {
  process.exit(1);
}
console.log("All Stockvera i18n locale files passed parity checks.");
