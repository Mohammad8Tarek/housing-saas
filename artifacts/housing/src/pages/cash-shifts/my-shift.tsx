import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableShell } from "@/components/ui/data-table";
import { formatDateTime } from "@/lib/date-utils";
import { apiGet, apiSend, money } from "../accounting/shared";
import { LoadError, type TabProps } from "../accounting/statements/parts";
import {
  Movements,
  amountIn,
  differenceOf,
  methodName,
  type Shift,
  type ShiftDetail,
} from "./shared";

type Step = "drop" | "top_up" | "close";

const STEPS: Record<
  Step,
  Record<"ar" | "en", { title: string; amount: string; about: string }>
> = {
  drop: {
    ar: {
      title: "توريد للخزنة الرئيسية",
      amount: "المبلغ المورّد",
      about: "ينقص الموجود في الدرج، والفلوس ما زالت في خزينة الفندق.",
    },
    en: {
      title: "Move cash to the safe",
      amount: "Amount moved",
      about: "The drawer holds less; the cash is still the hotel's.",
    },
  },
  top_up: {
    ar: {
      title: "زيادة العهدة",
      amount: "المبلغ المستلم",
      about: "فكة أو عهدة إضافية استلمتها أثناء الوردية.",
    },
    en: {
      title: "Add to the float",
      amount: "Amount received",
      about: "Change or extra float handed over during the shift.",
    },
  },
  close: {
    ar: {
      title: "قفل الوردية",
      amount: "النقدية المعدودة",
      about: "عدّ كل النقدية في الدرج بالعهدة، واكتب الرقم اللي طلع معاك.",
    },
    en: {
      title: "Close the shift",
      amount: "Cash counted",
      about: "Count all the cash in the drawer, float included.",
    },
  },
};

export function MyShift({ ar, propertyId }: TabProps) {
  const lang = ar ? "ar" : "en";
  const [float, setFloat] = useState("0");
  const [step, setStep] = useState<Step | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [closed, setClosed] = useState<Shift | null>(null);

  const current = useQuery({
    queryKey: ["cash-shifts", "current", propertyId],
    queryFn: () =>
      apiGet<{ data: ShiftDetail | null }>(
        "/api/cash-shifts/current",
        propertyId,
      ),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const shift = current.data?.data;

  const open = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/cash-shifts/open",
        "POST",
        { openingFloat: Number(float) || 0 },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم فتح الوردية" : "Shift opened");
      setClosed(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const act = useMutation({
    mutationFn: () => {
      const closing = step === "close";
      return apiSend<{ data?: Shift }>(
        `/api/cash-shifts/${shift!.id}/${closing ? "close" : "movements"}`,
        "POST",
        closing
          ? { countedCash: Number(amount), note }
          : { kind: step, amount: Number(amount), note },
        propertyId,
      );
    },
    onSuccess: ({ data }) => {
      if (data) setClosed(data);
      else toast.success(ar ? "تم التسجيل" : "Recorded");
      setStep(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const start = (next: Step) => {
    setAmount("");
    setNote("");
    setStep(next);
  };

  if (current.isError) return <LoadError error={current.error} />;
  if (current.isLoading) return <TableShell loading>{null}</TableShell>;

  if (!shift) {
    const difference = closed && differenceOf(closed);
    return (
      <div className="space-y-4">
        {closed && (
          <p
            role="status"
            className="rounded-xl border border-border bg-card p-4 text-sm"
          >
            {ar
              ? `اتقفلت الوردية ${closed.shiftNumber}. المفروض ${money(closed.expectedCash)}، والمعدود ${money(closed.countedCash)}، `
              : `Shift ${closed.shiftNumber} is closed. Expected ${money(closed.expectedCash)}, counted ${money(closed.countedCash)}, `}
            {!difference
              ? ar
                ? "والخزينة مطابقة."
                : "so the drawer balances."
              : difference < 0
                ? ar
                  ? `وفيه عجز ${money(-difference)}.`
                  : `so it is short ${money(-difference)}.`
                : ar
                  ? `وفيه زيادة ${money(difference)}.`
                  : `so it is over ${money(difference)}.`}
          </p>
        )}
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            open.mutate();
          }}
        >
          <div>
            <Label htmlFor="opening-float" className="text-xs">
              {ar ? "عهدة أول الوردية" : "Opening float"}
            </Label>
            <Input
              id="opening-float"
              type="number"
              min="0"
              step="0.01"
              required
              value={float}
              onChange={(e) => setFloat(e.target.value)}
              className="mt-1 h-9 w-40"
            />
          </div>
          <Button type="submit" disabled={open.isPending}>
            {ar ? "فتح وردية" : "Open a shift"}
          </Button>
          <p className="basis-full text-xs text-muted-foreground">
            {ar
              ? "كل اللي تحصّله بعد الفتح من النزلاء والمطعم والنادي بيتسجل على الوردية لوحده."
              : "Everything you collect after opening, from guests, the restaurant and the club, lands in the shift by itself."}
          </p>
        </form>
      </div>
    );
  }

  const text = step ? STEPS[step][lang] : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-border bg-card p-4 text-sm">
        <div>
          <p className="font-mono font-medium">{shift.shiftNumber}</p>
          <p className="text-xs text-muted-foreground">
            {ar ? "من" : "Since"} {formatDateTime(shift.openedAt)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">
            {ar ? "العهدة" : "Float"}
          </p>
          <p className="tabular-nums">{money(shift.openingFloat)}</p>
        </div>
        {shift.totals
          .filter((row) => row.method !== "cash")
          .map((row) => (
            <div key={`${row.method}-${row.currency}`}>
              <p className="text-xs text-muted-foreground">
                {methodName(row.method, ar)} ({row.lines})
              </p>
              <p className="tabular-nums" dir="ltr">
                {amountIn(row.total, row.currency)}
              </p>
            </div>
          ))}
        <div className="ms-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => start("drop")}>
            {STEPS.drop[lang].title}
          </Button>
          <Button size="sm" variant="outline" onClick={() => start("top_up")}>
            {STEPS.top_up[lang].title}
          </Button>
          <Button size="sm" onClick={() => start("close")}>
            {STEPS.close[lang].title}
          </Button>
        </div>
      </div>
      <TableShell>
        <Movements movements={shift.movements} ar={ar} />
      </TableShell>

      <Dialog open={!!step} onOpenChange={(isOpen) => !isOpen && setStep(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{text?.title}</DialogTitle>
            <DialogDescription>{text?.about}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              act.mutate();
            }}
          >
            <div>
              <Label htmlFor="shift-amount">{text?.amount}</Label>
              <Input
                id="shift-amount"
                type="number"
                min={step === "close" ? "0" : "0.01"}
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="shift-note">{ar ? "ملاحظة" : "Note"}</Label>
              <Input
                id="shift-note"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep(null)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button type="submit" disabled={act.isPending}>
                {step === "close"
                  ? ar
                    ? "قفل الوردية"
                    : "Close the shift"
                  : ar
                    ? "تسجيل"
                    : "Record"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
