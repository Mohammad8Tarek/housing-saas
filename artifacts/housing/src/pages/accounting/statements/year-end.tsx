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
import { usePermission } from "@/hooks/use-permission";
import { useCompany } from "@/lib/company";
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, money } from "../shared";
import {
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
  type TabProps,
} from "./parts";

type ClosedYear = { yearEnd: string; closedBy: string; closedAt: string };

/** The end of the last financial year that is over. */
function lastYearEnd(month: number): string {
  const [year, now] = cairoToday().split("-").map(Number);
  return `${now > month ? year : year - 1}-${String(month).padStart(2, "0")}`;
}

export function YearEnd({ ar, propertyId }: TabProps) {
  const { can } = usePermission();
  const [chosen, setYearEnd] = useState("");
  const company = useCompany().data;
  const yearEnd = chosen || lastYearEnd(company?.yearEndMonth ?? 12);
  const [step, setStep] = useState<"close" | "undo" | null>(null);
  const [reason, setReason] = useState("");

  const years = useQuery({
    queryKey: ["accounting", "years", propertyId],
    queryFn: () =>
      apiGet<{ data: ClosedYear[] }>("/api/accounting/years", propertyId),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const closed = years.data?.data ?? [];
  const last = closed[0];

  const close = useMutation({
    mutationFn: () =>
      apiSend<{ data: { entryNo: string | null; net: number } }>(
        "/api/accounting/years/close",
        "POST",
        { yearEnd },
        propertyId,
      ),
    onSuccess: ({ data }) => {
      const result =
        data.net < 0
          ? ar
            ? `خسارة ${money(-data.net)}`
            : `a loss of ${money(-data.net)}`
          : ar
            ? `ربح ${money(data.net)}`
            : `a profit of ${money(data.net)}`;
      toast.success(
        ar
          ? `تم إقفال السنة المنتهية في ${yearEnd}، والنتيجة ${result}`
          : `Closed the year ending ${yearEnd} with ${result}`,
      );
      setStep(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const undo = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/accounting/years/${last.yearEnd}/reopen`,
        "POST",
        { reason: reason.trim() },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        ar
          ? "تم إلغاء إقفال السنة. الشهر الأخير ما زال مغلقاً."
          : "The year close is undone. Its last month is still closed.",
      );
      setStep(null);
      setReason("");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      {can("accounting", "close_period") && (
        <FilterBar>
          <div>
            <Label htmlFor="year-end" className="text-xs">
              {ar ? "آخر شهر في السنة المالية" : "Last month of the year"}
            </Label>
            <Input
              id="year-end"
              type="month"
              value={yearEnd}
              onChange={(e) => setYearEnd(e.target.value)}
              className="mt-1 h-9 w-44"
            />
          </div>
          <Button onClick={() => setStep("close")} disabled={!yearEnd}>
            {ar ? "إقفال السنة" : "Close the year"}
          </Button>
          <p className="basis-full text-xs text-muted-foreground">
            {ar
              ? "الإقفال ينقل الأرباح والخسائر إلى حساب الأرباح المحتجزة ويغلق كل الشهور حتى هذا التاريخ. تقرير الأرباح والخسائر للسنة يبقى كما هو."
              : "Closing moves profit and loss into retained earnings and closes every month up to this one. The year's profit and loss report stays as it was."}
          </p>
        </FilterBar>
      )}
      {years.isError ? (
        <LoadError error={years.error} />
      ) : (
        <TableShell loading={years.isLoading} isEmpty={false}>
          <table className="w-full text-[13px]">
            <thead className={headClass}>
              <tr>
                <th className="p-3 text-start">
                  {ar ? "السنة المنتهية في" : "Year ending"}
                </th>
                <th className="p-3 text-start">
                  {ar ? "أقفلها" : "Closed by"}
                </th>
                <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                <th className="w-40 p-3" />
              </tr>
            </thead>
            <tbody>
              {closed.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="p-6 text-center text-muted-foreground"
                  >
                    {ar ? "لم تُقفل أي سنة بعد" : "No year has been closed yet"}
                  </td>
                </tr>
              )}
              {closed.map((year, index) => (
                <tr key={year.yearEnd} className="border-t border-border">
                  <td className="p-3 font-mono">{year.yearEnd}</td>
                  <td className="p-3">{year.closedBy}</td>
                  <td className="p-3">{formatDate(year.closedAt)}</td>
                  <td className="p-3 text-end">
                    {index === 0 && can("accounting", "reopen_period") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setStep("undo")}
                      >
                        {ar ? "إلغاء الإقفال" : "Undo the close"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      )}

      <Dialog
        open={step !== null}
        onOpenChange={(open) => !open && setStep(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {step === "undo"
                ? ar
                  ? `إلغاء إقفال سنة ${last?.yearEnd}`
                  : `Undo the close of ${last?.yearEnd}`
                : ar
                  ? `إقفال السنة المنتهية في ${yearEnd}`
                  : `Close the year ending ${yearEnd}`}
            </DialogTitle>
            <DialogDescription>
              {step === "undo"
                ? ar
                  ? "قيد الإقفال يُعكس بنفس تاريخه، والسبب يُحفظ مع اسمك."
                  : "The closing entry is reversed on its own date, and the reason is kept with your name."
                : ar
                  ? "بعدها لا يقبل أي شهر حتى هذا التاريخ قيوداً جديدة. يمكن إلغاء الإقفال لاحقاً."
                  : "After this no month up to it takes new entries. The close can be undone later."}
            </DialogDescription>
          </DialogHeader>
          {step === "undo" && (
            <div>
              <Label htmlFor="undo-reason">{ar ? "السبب" : "Reason"}</Label>
              <Input
                id="undo-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setStep(null)}>
              {ar ? "رجوع" : "Back"}
            </Button>
            {step === "undo" ? (
              <Button
                onClick={() => undo.mutate()}
                disabled={!reason.trim() || undo.isPending}
              >
                {ar ? "إلغاء الإقفال" : "Undo the close"}
              </Button>
            ) : (
              <Button onClick={() => close.mutate()} disabled={close.isPending}>
                {ar ? "إقفال السنة" : "Close the year"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
