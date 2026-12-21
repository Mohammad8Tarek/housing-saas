/**
 * Arabic labels for the record kinds a delete guard counts.
 *
 * The refusal sentences are read by Arabic-speaking operators, so the kind has
 * to be Arabic too - "سجلاً: 1 hosting" mixes the two languages in one sentence.
 */
export type HistoryEntry = { kind: string; n: number };

const AR_LABELS: Record<string, { one: string; many: string }> = {
  assignment: { one: "تكليف", many: "تكليفات" },
  reservation: { one: "حجز", many: "حجوزات" },
  hosting: { one: "استضافة", many: "استضافات" },
  document: { one: "وثيقة", many: "وثائق" },
  vacation: { one: "إجازة", many: "إجازات" },
  "maintenance ticket": { one: "تذكرة صيانة", many: "تذاكر صيانة" },
  "inventory line": { one: "بند مخزون", many: "بنود مخزون" },
  "attendance record": { one: "سجل حضور", many: "سجلات حضور" },
  "payroll line": { one: "بند رواتب", many: "بنود رواتب" },
  contract: { one: "عقد", many: "عقود" },
  "leave request": { one: "طلب إجازة", many: "طلبات إجازة" },
  "family visit": { one: "زيارة عائلية", many: "زيارات عائلية" },
  session: { one: "جلسة", many: "جلسات" },
  enrolment: { one: "تسجيل", many: "تسجيلات" },
  registration: { one: "تسجيل", many: "تسجيلات" },
};

export function historyPartsAr(history: HistoryEntry[]): string {
  return history
    .map((h) => {
      const label = AR_LABELS[h.kind];
      if (!label) return `${h.n} ${h.kind}`;
      return `${h.n} ${h.n === 1 ? label.one : label.many}`;
    })
    .join("، ");
}

export function historyPartsEn(history: HistoryEntry[]): string {
  return history
    .map((h) => `${h.n} ${h.kind}${h.n === 1 ? "" : "s"}`)
    .join(", ");
}
