export type Client = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  kind: "company" | "agent" | "other";
  taxId: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  creditLimit: string | null;
  paymentDays: number;
  status: "active" | "inactive";
  notes: string;
  balance: number;
  overdue: number;
  available: number | null;
};

export type ClientLine = {
  id: number;
  kind: "folio" | "payment" | "opening";
  lineDate: string;
  dueDate: string;
  amount: string;
  folioId: number | null;
  method: string;
  reference: string;
  note: string;
  createdBy: string;
  voidedAt: string | null;
  running: number;
};

export type ClientDetail = Client & {
  lines: ClientLine[];
  open: Array<{ id: number; dueDate: string; left: number }>;
};

export const clientName = (
  client: { nameAr: string; nameEn: string },
  ar: boolean,
) =>
  (ar ? client.nameAr || client.nameEn : client.nameEn || client.nameAr) || "";

export const KINDS: Record<Client["kind"], { ar: string; en: string }> = {
  company: { ar: "شركة", en: "Company" },
  agent: { ar: "وكيل سفر", en: "Travel agent" },
  other: { ar: "أخرى", en: "Other" },
};

export const METHODS: Record<string, { ar: string; en: string }> = {
  cash: { ar: "نقدي", en: "Cash" },
  card: { ar: "بطاقة", en: "Card" },
  transfer: { ar: "تحويل بنكي", en: "Bank transfer" },
  cheque: { ar: "شيك", en: "Cheque" },
};

/** One line of a client's statement, in words. */
export function lineText(line: ClientLine, ar: boolean): string {
  const what =
    line.kind === "folio"
      ? `${ar ? "حساب نزيل" : "Guest bill"} #${line.folioId}`
      : line.kind === "opening"
        ? ar
          ? "رصيد افتتاحي"
          : "Opening balance"
        : `${ar ? "دفعة" : "Payment"} (${METHODS[line.method]?.[ar ? "ar" : "en"] ?? line.method})`;
  return [what, line.note, line.reference].filter(Boolean).join(" · ");
}
