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
  onHand: number;
  minLevel: number;
  belowMin: boolean;
  value: number;
  lastMoveAt: string | null;
};

export type StockMove = {
  id: number;
  moveNumber: string | null;
  itemCode: string;
  itemName: string;
  unit: string;
  locationName: string;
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

export const LOCATION_KINDS = [
  "main",
  "housekeeping",
  "engineering",
  "fnb",
  "front_office",
  "other",
];
