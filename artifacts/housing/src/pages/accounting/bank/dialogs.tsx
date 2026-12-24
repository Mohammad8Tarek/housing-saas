import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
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
import { getApiBaseUrl } from "@/lib/api-origin";
import { apiSend } from "../shared";
import { cairoToday, selectClass } from "../statements/parts";

type Props = {
  ar: boolean;
  propertyId: number;
  accountId: number;
  onClose: () => void;
};

function Frame({
  title,
  about,
  onClose,
  children,
}: {
  title: string;
  about: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

type Plan = {
  total: number;
  toCreate: number;
  known: number;
  issues: Array<{
    line: number;
    column: string;
    message: string;
    messageAr: string;
  }>;
};

export function ImportStatement({ ar, propertyId, accountId, onClose }: Props) {
  const [csv, setCsv] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const send = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ data: Plan }>(
        `/api/accounting/bank/${accountId}/import`,
        "POST",
        { csv, dryRun },
        propertyId,
      ),
    onSuccess: ({ data }, dryRun) => {
      setPlan(data);
      if (dryRun || data.issues.length > 0) return;
      toast.success(
        ar ? `اتضاف ${data.toCreate} سطر` : `${data.toCreate} lines added`,
      );
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Frame
      title={ar ? "استيراد كشف البنك" : "Import the bank statement"}
      about={
        ar
          ? "نزّل القالب وانسخ فيه سطور الكشف. السطور اللي اتضافت قبل كده مش هتتكرر."
          : "Download the template and copy the statement's lines into it. Lines already here are not added twice."
      }
      onClose={onClose}
    >
      <div className="space-y-3">
        <Button variant="outline" size="sm" asChild>
          <a
            href={`${getApiBaseUrl()}/api/accounting/bank/template.csv?propertyId=${propertyId}`}
            target="_blank"
            rel="noreferrer"
          >
            <Download className="me-2 h-4 w-4" />
            {ar ? "تنزيل القالب" : "Download template"}
          </a>
        </Button>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label={ar ? "ملف الكشف" : "Statement file"}
          className="block w-full text-sm"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setCsv(await file.text());
            setPlan(null);
          }}
        />
        {plan && (
          <div className="rounded-md border p-3 text-sm">
            <p>
              {ar
                ? `${plan.toCreate} سطر جديد، ${plan.known} موجود من قبل.`
                : `${plan.toCreate} new lines, ${plan.known} already here.`}
            </p>
            {plan.issues.length > 0 && (
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-destructive">
                {plan.issues.map((item, index) => (
                  <li key={index}>
                    {item.line > 0 &&
                      `${ar ? "سطر" : "Line"} ${item.line} · ${item.column} · `}
                    {ar ? item.messageAr : item.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={!csv || send.isPending}
            onClick={() => send.mutate(true)}
          >
            {ar ? "راجع الملف" : "Check the file"}
          </Button>
          <Button
            disabled={
              !plan ||
              plan.toCreate === 0 ||
              plan.issues.length > 0 ||
              send.isPending
            }
            onClick={() => send.mutate(false)}
          >
            {ar ? "استورد" : "Import"}
          </Button>
        </div>
      </div>
    </Frame>
  );
}

export function AddBankLine({ ar, propertyId, accountId, onClose }: Props) {
  const [form, setForm] = useState({
    date: cairoToday(),
    side: "in",
    amount: "",
    description: "",
    reference: "",
  });
  const set = (patch: Partial<typeof form>) =>
    setForm((prev) => ({ ...prev, ...patch }));
  const save = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/accounting/bank/${accountId}/lines`,
        "POST",
        {
          date: form.date,
          amount: Number(form.amount) * (form.side === "in" ? 1 : -1),
          description: form.description,
          reference: form.reference,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "اتضاف السطر" : "Line added");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Frame
      title={ar ? "سطر من كشف البنك" : "A line of the bank statement"}
      about={
        ar
          ? "أول مرة، ابدأ بسطر فيه رصيد البنك أول المدة، وطابقه مع اللي في الدفاتر لحد اليوم ده."
          : "The first time, start with a line holding the bank's opening balance, and match it with what the books hold up to that day."
      }
      onClose={onClose}
    >
      <form
        className="grid grid-cols-2 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div>
          <Label htmlFor="bank-date">{ar ? "التاريخ" : "Date"}</Label>
          <Input
            id="bank-date"
            type="date"
            required
            max={cairoToday()}
            value={form.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="bank-side">{ar ? "النوع" : "Type"}</Label>
          <select
            id="bank-side"
            className={`${selectClass} w-full`}
            value={form.side}
            onChange={(e) => set({ side: e.target.value })}
          >
            <option value="in">{ar ? "وارد" : "Money in"}</option>
            <option value="out">{ar ? "منصرف" : "Money out"}</option>
          </select>
        </div>
        <div>
          <Label htmlFor="bank-amount">{ar ? "المبلغ" : "Amount"}</Label>
          <Input
            id="bank-amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="bank-reference">{ar ? "المرجع" : "Reference"}</Label>
          <Input
            id="bank-reference"
            value={form.reference}
            onChange={(e) => set({ reference: e.target.value })}
          />
        </div>
        <div className="col-span-2">
          <Label htmlFor="bank-description">
            {ar ? "البيان" : "Description"}
          </Label>
          <Input
            id="bank-description"
            required
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        </div>
        <Buttons
          ar={ar}
          pending={save.isPending}
          label={ar ? "إضافة" : "Add"}
          onClose={onClose}
        />
      </form>
    </Frame>
  );
}

export function FinishReconciliation({
  ar,
  propertyId,
  accountId,
  onClose,
}: Props) {
  const [date, setDate] = useState(cairoToday());
  const [balance, setBalance] = useState("");
  const save = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/accounting/bank/${accountId}/reconciliations`,
        "POST",
        { statementDate: date, statementBalance: Number(balance) },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "الحساب متطابق" : "The account is reconciled");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });
  return (
    <Frame
      title={ar ? "إنهاء المطابقة" : "Finish the reconciliation"}
      about={
        ar
          ? "اكتب تاريخ آخر الكشف ورصيده زي ما هو مطبوع. بعدها سطور المدة دي مش هتتغير إلا لو ألغيت المطابقة."
          : "Enter the statement's last day and the balance printed on it. After that, nothing up to that day changes unless you undo it."
      }
      onClose={onClose}
    >
      <form
        className="grid grid-cols-2 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div>
          <Label htmlFor="finish-date">
            {ar ? "تاريخ الكشف" : "Statement date"}
          </Label>
          <Input
            id="finish-date"
            type="date"
            required
            max={cairoToday()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="finish-balance">
            {ar ? "رصيد الكشف" : "Statement balance"}
          </Label>
          <Input
            id="finish-balance"
            type="number"
            step="0.01"
            required
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
          />
        </div>
        <Buttons
          ar={ar}
          pending={save.isPending}
          label={ar ? "إنهاء" : "Finish"}
          onClose={onClose}
        />
      </form>
    </Frame>
  );
}

function Buttons({
  ar,
  pending,
  label,
  onClose,
}: {
  ar: boolean;
  pending: boolean;
  label: string;
  onClose: () => void;
}) {
  return (
    <div className="col-span-2 flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onClose}>
        {ar ? "إلغاء" : "Cancel"}
      </Button>
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
    </div>
  );
}
