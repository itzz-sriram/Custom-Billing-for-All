export type Unit = { code: string; name: string; precision: number; fractional: boolean; kind: "count" | "weight" | "volume" | "time" | "length" };

export const UNITS: Unit[] = [
  { code: "PCS", name: "Piece", precision: 0, fractional: false, kind: "count" },
  { code: "BOX", name: "Box", precision: 0, fractional: false, kind: "count" },
  { code: "PACK", name: "Pack", precision: 0, fractional: false, kind: "count" },
  { code: "DOZ", name: "Dozen", precision: 0, fractional: false, kind: "count" },
  { code: "KG", name: "Kilogram", precision: 3, fractional: true, kind: "weight" },
  { code: "G", name: "Gram", precision: 0, fractional: false, kind: "weight" },
  { code: "LTR", name: "Litre", precision: 3, fractional: true, kind: "volume" },
  { code: "ML", name: "Millilitre", precision: 0, fractional: false, kind: "volume" },
  { code: "MTR", name: "Metre", precision: 2, fractional: true, kind: "length" },
  { code: "HRS", name: "Hour", precision: 2, fractional: true, kind: "time" },
];

export const UNIT_CODES = new Set(UNITS.map((u) => u.code));

export function getUnit(code: string): Unit {
  return UNITS.find((u) => u.code === code) ?? UNITS[0];
}

export function isFractionalUnit(code: string): boolean {
  return getUnit(code).fractional;
}
