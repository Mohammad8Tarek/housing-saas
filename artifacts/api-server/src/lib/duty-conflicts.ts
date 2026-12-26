/**
 * Two duties one person should not hold together, because the second hides a
 * mistake (or worse) made in the first.
 *
 * It is a warning, not a lock: a small hotel may have one person doing both,
 * and then the owner should know it. The access review shows who, and what to
 * look at each month instead.
 */
export interface DutyConflict {
  key: string;
  /** Holding any one of `first` together with any one of `second`. */
  first: string[];
  second: string[];
  ar: string;
  en: string;
}

export const DUTY_CONFLICTS: DutyConflict[] = [
  {
    key: "supplier_and_payment",
    first: ["suppliers.create", "suppliers.edit"],
    second: ["procurement.pay"],
    ar: "يضيف مورد أو يعدّل بياناته، وهو نفسه يدفع للموردين",
    en: "Adds or edits a supplier, and pays suppliers",
  },
  {
    key: "request_and_approval",
    first: ["procurement.create"],
    second: ["procurement.approve"],
    ar: "يطلب الشراء ويوافق عليه",
    en: "Asks for a purchase, and approves it",
  },
  {
    key: "receipt_and_payment",
    first: ["procurement.receive"],
    second: ["procurement.pay"],
    ar: "يستلم البضاعة ويدفع تمنها",
    en: "Receives the goods, and pays for them",
  },
  {
    key: "invoice_and_payment",
    first: ["procurement.record_invoice"],
    second: ["procurement.pay"],
    ar: "يسجل فاتورة المورد ويدفعها",
    en: "Records a supplier invoice, and pays it",
  },
  {
    key: "entry_and_posting",
    first: ["accounting.create"],
    second: ["accounting.post"],
    ar: "يكتب القيد ويرحّله من غير مراجعة حد تاني",
    en: "Writes a journal entry, and posts it with nobody else looking",
  },
  {
    key: "payroll_and_approval",
    first: ["hr.create", "hr.edit", "hr.run_payroll"],
    second: ["hr.approve_payroll", "hr.pay_payroll"],
    ar: "يضيف ناس أو يجهّز كشف الرواتب، ويعتمده أو يصرفه",
    en: "Adds people or prepares payroll, and approves or pays it",
  },
  {
    key: "stock_and_adjustment",
    first: ["inventory.issue", "inventory.receive"],
    second: ["inventory.adjust"],
    ar: "يصرف من المخزن أو يستلم، ويسوّي فرق الجرد",
    en: "Issues or receives stock, and adjusts away the difference",
  },
  {
    key: "cash_and_void",
    first: ["front_office.collect"],
    second: ["front_office.void_charge", "front_office.refund"],
    ar: "يحصّل من النزيل، ويلغي البند أو يرد المبلغ",
    en: "Takes a guest's money, and voids the charge or refunds it",
  },
  {
    key: "check_and_void",
    first: ["restaurant.settle"],
    second: ["restaurant.void_check"],
    ar: "يقفل فاتورة المطعم ويلغيها",
    en: "Settles a restaurant check, and voids it",
  },
  {
    key: "club_cash_and_refund",
    first: ["memberships.collect", "sports.collect"],
    second: ["memberships.refund", "sports.refund"],
    ar: "يحصّل اشتراكات النادي ويرد فلوسها",
    en: "Collects club money, and refunds it",
  },
  {
    key: "permissions_and_money",
    first: ["users.manage_permissions"],
    second: [
      "procurement.pay",
      "hr.pay_payroll",
      "accounting.post",
      "front_office.collect",
    ],
    ar: "يغيّر صلاحيات المستخدمين وهو نفسه بيتعامل مع الفلوس أو القيود",
    en: "Changes people's permissions, and handles money or posts entries",
  },
];

export function dutyConflicts(granted: Iterable<string>): DutyConflict[] {
  const held = new Set(granted);
  return DUTY_CONFLICTS.filter(
    (c) =>
      c.first.some((p) => held.has(p)) && c.second.some((p) => held.has(p)),
  );
}
