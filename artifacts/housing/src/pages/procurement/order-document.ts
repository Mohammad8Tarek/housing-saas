import { formatDate } from "@/lib/date-utils";
import type { PrintContent } from "@/lib/use-print-document";
import { money } from "./shared";

type Order = {
  id: number;
  orderNumber: string | null;
  supplierName: string | null;
  supplierNameAr: string | null;
  requestNumber: string | null;
  costCenterName: string | null;
  status: string;
  issueDate: string;
  expectedDate: string;
  currency: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  notes: string;
  createdByName: string;
  items: Array<{
    description: string;
    unit: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }>;
};

/** The order as it goes to the supplier. */
export function orderDocument(order: Order, ar: boolean): PrintContent {
  const notice: Record<string, [string, string]> = {
    draft: [
      "مسودة، ولا تُعد أمر شراء حتى تصدر.",
      "Draft: not an order until it is issued.",
    ],
    cancelled: ["ملغي", "Cancelled"],
  };
  const amount = (value: string) => money(value, order.currency);
  return {
    title: ar ? "أمر شراء" : "Purchase order",
    number: order.orderNumber ?? `#${order.id}`,
    notice: notice[order.status]?.[ar ? 0 : 1],
    facts: [
      [
        ar ? "المورد" : "Supplier",
        (ar ? order.supplierNameAr : order.supplierName) ||
          order.supplierName ||
          order.supplierNameAr,
      ],
      [
        ar ? "تاريخ الأمر" : "Order date",
        order.issueDate && formatDate(order.issueDate),
      ],
      [
        ar ? "التسليم المتوقع" : "Expected",
        order.expectedDate && formatDate(order.expectedDate),
      ],
      [ar ? "طلب الشراء" : "Request", order.requestNumber],
      [ar ? "مركز التكلفة" : "Cost centre", order.costCenterName],
      [ar ? "أعده" : "Prepared by", order.createdByName],
    ],
    columns: [
      { label: ar ? "البيان" : "Description" },
      { label: ar ? "الكمية" : "Quantity", number: true, width: "14%" },
      { label: ar ? "الوحدة" : "Unit", width: "10%" },
      { label: ar ? "السعر" : "Price", number: true, width: "18%" },
      { label: ar ? "الإجمالي" : "Total", number: true, width: "18%" },
    ],
    rows: order.items.map((item) => [
      item.description,
      Number(item.quantity),
      item.unit,
      amount(item.unitPrice),
      amount(item.lineTotal),
    ]),
    totals: [
      [ar ? "قبل الضريبة" : "Before tax", amount(order.subtotal)],
      [ar ? "الضريبة" : "Tax", amount(order.taxAmount)],
      [ar ? "الإجمالي" : "Total", amount(order.totalAmount)],
    ],
    notes: order.notes,
    signatures: ar
      ? ["المشتريات", "المدير المالي", "المدير العام"]
      : ["Purchasing", "Finance manager", "General manager"],
  };
}
