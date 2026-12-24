/** Place-of-supply helpers for the India GST pack (state codes per GSTN). */

export const STATES: { code: string; name: string }[] = [
  { code: "01", name: "Jammu & Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra & Nagar Haveli and Daman & Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman & Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
];

export const STATE_CODES = new Set(STATES.map((s) => s.code));

export function stateName(code: string | null | undefined): string {
  return STATES.find((s) => s.code === code)?.name ?? "Unknown";
}

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GSTIN mod-36 check digit for the first 14 characters. */
export function gstinCheckDigit(first14: string): string {
  let total = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = GSTIN_CHARS.indexOf(first14[i]);
    if (value < 0) return "";
    const factor = i % 2 === 0 ? 1 : 2;
    const product = value * factor;
    total += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (total % 36)) % 36];
}

export function normalizeGstin(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export type GstinCheck = { ok: true; gstin: string; stateCode: string } | { ok: false; reason: string };

export function validateGstin(input: string): GstinCheck {
  const gstin = normalizeGstin(input);
  if (gstin.length !== 15) return { ok: false, reason: "GSTIN must be 15 characters" };
  if (!/^[0-9]{2}/.test(gstin)) return { ok: false, reason: "GSTIN must start with a two-digit state code" };
  const stateCode = gstin.slice(0, 2);
  if (!STATE_CODES.has(stateCode)) return { ok: false, reason: "GSTIN state code is not a known GST state code" };
  if (!GSTIN_FORMAT.test(gstin)) return { ok: false, reason: "GSTIN format is invalid (expected 22AAAAA0000A1Z5 pattern)" };
  if (gstin[13] !== "Z") return { ok: false, reason: "GSTIN 14th character must be Z for a normal registration" };
  const expected = gstinCheckDigit(gstin.slice(0, 14));
  if (gstin[14] !== expected) return { ok: false, reason: "GSTIN check digit does not match" };
  return { ok: true, gstin, stateCode };
}

/** Build a structurally valid, fictional GSTIN (used by seed and demos only). */
export function fictionalGstin(stateCode: string, pan: string, entity = "1"): string {
  const first14 = `${stateCode}${pan.toUpperCase()}${entity}Z`;
  return `${first14}${gstinCheckDigit(first14)}`;
}
