/**
 * Money in or out against one record: how much, and how it was taken.
 *
 * The method is asked every time because it decides the account: notes land in
 * the drawer, everything else in the bank.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type MoneyMethod = "cash" | "card" | "bank_transfer" | "cheque";

const METHODS: Record<MoneyMethod, { ar: string; en: string }> = {
  cash: { ar: "نقدي", en: "Cash" },
  card: { ar: "بطاقة", en: "Card" },
  bank_transfer: { ar: "تحويل بنكي", en: "Bank transfer" },
  cheque: { ar: "شيك", en: "Cheque" },
};

export function CollectMoneyDialog({
  open,
  onOpenChange,
  ar,
  title,
  description,
  amount,
  fixedAmount = false,
  method: firstMethod = "cash",
  submitLabel,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ar: boolean;
  title: string;
  description?: string;
  /** what is owed: the amount the box opens with, and the most it takes */
  amount: number;
  /** the whole amount or nothing, as a payroll is */
  fixedAmount?: boolean;
  method?: MoneyMethod;
  submitLabel: string;
  busy?: boolean;
  onSubmit: (amount: number, method: MoneyMethod) => void;
}) {
  const [value, setValue] = useState("");
  const [method, setMethod] = useState<MoneyMethod>(firstMethod);

  useEffect(() => {
    if (!open) return;
    setValue(amount.toFixed(2));
    setMethod(firstMethod);
  }, [open, amount, firstMethod]);

  const entered = Number(value);
  const valid = entered > 0 && entered <= amount;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="money-amount">{ar ? "المبلغ" : "Amount"}</Label>
            <Input
              id="money-amount"
              type="number"
              min="0"
              max={amount}
              step="0.01"
              value={value}
              readOnly={fixedAmount}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="money-method">
              {ar ? "طريقة الدفع" : "Payment method"}
            </Label>
            <select
              id="money-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as MoneyMethod)}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            >
              {Object.entries(METHODS).map(([key, label]) => (
                <option key={key} value={key}>
                  {ar ? label.ar : label.en}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {ar ? "رجوع" : "Back"}
          </Button>
          <Button
            onClick={() => onSubmit(entered, method)}
            disabled={!valid || busy}
          >
            {submitLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
