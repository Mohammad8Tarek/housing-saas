/**
 * Inventory UI — shared pieces.
 *
 * The store screens talk to /api/inventory and need the same property id, money
 * formatter and status chip the procurement screens use, so those are re-used
 * rather than copied. What is new here is the ledger vocabulary: the kinds of
 * movement and how each one reads on screen.
 */
export {
  apiGet,
  apiSend,
  money,
  StatusBadge,
  useActivePropertyId,
  useCostCenters,
} from "../procurement/shared";

export type StoreLocation = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  kind: string;
  department: string;
  status: string;
  notes: string;
};

export type StoreItem = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  category: string;
  unit: string;
  minLevel: string;
  maxLevel: string;
  unitCost: string;
  defaultLocationId: number | null;
  costCenterId: number | null;
  status: string;
  notes: string;
  onHand?: number;
};

export type StockRow = {
  itemId: number;
  itemCode: string;
  itemName: string;
  itemNameAr: string;
  category: string;
  unit: string;
  locationId: number;
  locationName: string;
  locationNameAr: string;
  onHand: number;
  minLevel: number;
  belowMin: boolean;
  value: number;
  lastMoveAt: string | null;
};

export type StockMove = {
  id: number;
  moveNumber: string | null;
  itemId?: number;
  itemCode: string;
  itemName: string;
  itemNameAr?: string;
  unit: string;
  locationName: string;
  locationNameAr?: string;
  kind: string;
  quantity: string;
  unitCost: string;
  value: string;
  balanceAfter: string;
  referenceType: string;
  referenceNumber: string;
  department: string;
  notes: string;
  movedAt: string;
  createdByName: string;
  /** the journal entry that carries it; null when it is not in the books */
  entryNo?: string | null;
};

export type StoreSummary = {
  items: { activeItems: number; totalItems: number };
  locations: { activeLocations: number; totalLocations: number };
  ledger: {
    movesLast30: number;
    issuedLast30Value: number;
    receiptsLast30Value: number;
  };
  stockValue: number;
  itemsBelowMin: number;
};

export const MOVE_KIND_LABELS: Record<string, { en: string; ar: string }> = {
  receipt: { en: "Receipt", ar: "استلام" },
  issue: { en: "Issue", ar: "صرف" },
  transfer_in: { en: "Transfer in", ar: "تحويل وارد" },
  transfer_out: { en: "Transfer out", ar: "تحويل صادر" },
  adjustment: { en: "Adjustment", ar: "تسوية" },
  return: { en: "Return", ar: "مرتجع" },
};

export const moveKindLabel = (key: string, ar: boolean): string =>
  MOVE_KIND_LABELS[key]
    ? ar
      ? MOVE_KIND_LABELS[key].ar
      : MOVE_KIND_LABELS[key].en
    : key;

export const CATEGORIES = [
  "amenities",
  "cleaning",
  "linen",
  "engineering_spares",
  "fnb",
  "stationery",
  "safety",
  "other",
];

export const UNITS = ["pcs", "kg", "l", "box", "set", "roll", "pack"];

/** The category and unit in the words a person reads, not the API's key. */
export const CATEGORY_LABELS: Record<string, { ar: string; en: string }> = {
  amenities: { ar: "مستلزمات الغرف", en: "Amenities" },
  cleaning: { ar: "نظافة", en: "Cleaning" },
  linen: { ar: "بياضات", en: "Linen" },
  engineering_spares: { ar: "قطع غيار", en: "Engineering spares" },
  fnb: { ar: "أغذية ومشروبات", en: "Food & beverage" },
  stationery: { ar: "قرطاسية", en: "Stationery" },
  safety: { ar: "سلامة", en: "Safety" },
  other: { ar: "أخرى", en: "Other" },
};

export const UNIT_LABELS: Record<string, { ar: string; en: string }> = {
  pcs: { ar: "قطعة", en: "Piece" },
  kg: { ar: "كجم", en: "Kg" },
  l: { ar: "لتر", en: "Litre" },
  box: { ar: "علبة", en: "Box" },
  set: { ar: "طقم", en: "Set" },
  roll: { ar: "لفة", en: "Roll" },
  pack: { ar: "باكيت", en: "Pack" },
};

export const KIND_LABELS: Record<string, { ar: string; en: string }> = {
  main: { ar: "المخزن الرئيسي", en: "Main store" },
  housekeeping: { ar: "التدبير المنزلي", en: "Housekeeping" },
  engineering: { ar: "الصيانة", en: "Engineering" },
  fnb: { ar: "الأغذية والمشروبات", en: "Food & beverage" },
  front_office: { ar: "المكتب الأمامي", en: "Front office" },
  other: { ar: "أخرى", en: "Other" },
};

export const kindLabel = (key: string, ar: boolean): string =>
  KIND_LABELS[key] ? (ar ? KIND_LABELS[key].ar : KIND_LABELS[key].en) : key;

export const categoryLabel = (key: string, ar: boolean): string =>
  CATEGORY_LABELS[key]
    ? ar
      ? CATEGORY_LABELS[key].ar
      : CATEGORY_LABELS[key].en
    : key;

export const unitLabel = (key: string, ar: boolean): string =>
  UNIT_LABELS[key] ? (ar ? UNIT_LABELS[key].ar : UNIT_LABELS[key].en) : key;

/** The unit beside a figure: "20 pcs" in English, "20 قطعة" in Arabic. */
export const shortUnit = (key: string, ar: boolean): string =>
  ar ? unitLabel(key, true) : key;

export const LOCATION_KINDS = [
  "main",
  "housekeeping",
  "engineering",
  "fnb",
  "front_office",
  "other",
];

/** What a stock posting answers about the books, on every route that moves stock. */
export type LedgerAnswer = {
  ledger?: { posted: boolean; reason?: string; reasonAr?: string } | null;
};

/** The stock moved but the books refused it: the reason, or "" when all is well. */
export function refusedByBooks(res: LedgerAnswer, ar: boolean): string {
  if (res?.ledger?.posted !== false) return "";
  return ar
    ? `لم يُسجَّل القيد: ${res.ledger.reasonAr ?? res.ledger.reason ?? ""}`
    : `Not posted to the ledger: ${res.ledger.reason ?? ""}`;
}

/** The server's refusal in the language of the screen. */
export function errorText(err: any, ar: boolean, fallback: string): string {
  const body = err?.data;
  return (
    (ar ? body?.message : (body?.messageEn ?? body?.message)) ||
    err?.message ||
    fallback
  );
}
