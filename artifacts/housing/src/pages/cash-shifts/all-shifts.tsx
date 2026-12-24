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
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { StatusChip } from "@/components/ui/status-chip";
import { usePermission } from "@/hooks/use-permission";
import { formatDateTime } from "@/lib/date-utils";
import { apiGet, apiSend, money } from "../accounting/shared";
import {
  LoadError,
  headClass,
  type TabProps,
} from "../accounting/statements/parts";
import {
  Difference,
  Movements,
  amountIn,
  methodName,
  type Movement,
  type Shift,
  type ShiftDetail,
} from "./shared";

const PAGE_SIZE = 25;

export function AllShifts({ ar, propertyId }: TabProps) {
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const list = useQuery({
    queryKey: ["cash-shifts", "all", propertyId, page],
    queryFn: () =>
      apiGet<{ data: Shift[]; total: number; outside: Movement[] }>(
        `/api/cash-shifts?page=${page}&limit=${PAGE_SIZE}`,
        propertyId,
      ),
    enabled: Boolean(propertyId),
    retry: false,
  });
  if (list.isError) return <LoadError error={list.error} />;
  const rows = list.data?.data ?? [];
  const outside = list.data?.outside ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <TableShell
        loading={list.isLoading}
        isEmpty={rows.length === 0}
        empty={
          <EmptyState
            title={
              ar ? "لم تُفتح أي وردية بعد" : "No shift has been opened yet"
            }
          />
        }
        footer={
          pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t border-border p-3 text-xs">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {ar ? "السابق" : "Previous"}
              </Button>
              <span>
                {page} / {pages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                {ar ? "التالي" : "Next"}
              </Button>
            </div>
          )
        }
      >
        <table className="w-full text-[13px]">
          <thead className={headClass}>
            <tr>
              <th className="p-3 text-start">{ar ? "الوردية" : "Shift"}</th>
              <th className="p-3 text-start">{ar ? "المستخدم" : "User"}</th>
              <th className="p-3 text-start">{ar ? "الفتح" : "Opened"}</th>
              <th className="p-3 text-start">{ar ? "القفل" : "Closed"}</th>
              <th className="p-3 text-end">{ar ? "المفروض" : "Expected"}</th>
              <th className="p-3 text-end">{ar ? "المعدود" : "Counted"}</th>
              <th className="p-3 text-end">{ar ? "الفرق" : "Difference"}</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="p-3 font-mono">{row.shiftNumber}</td>
                <td className="p-3">{row.userName}</td>
                <td className="p-3">{formatDateTime(row.openedAt)}</td>
                <td className="p-3">
                  {row.closedAt ? (
                    formatDateTime(row.closedAt)
                  ) : (
                    <StatusChip tone="pending" label={ar ? "مفتوحة" : "Open"} />
                  )}
                </td>
                <td className="p-3 text-end tabular-nums">
                  {row.expectedCash === null ? "—" : money(row.expectedCash)}
                </td>
                <td className="p-3 text-end tabular-nums">
                  {row.countedCash === null ? "—" : money(row.countedCash)}
                </td>
                <td className="p-3 text-end tabular-nums">
                  <Difference shift={row} ar={ar} />
                </td>
                <td className="p-3 text-end">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOpenId(row.id)}
                  >
                    {ar ? "عرض" : "View"}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      {outside.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            {ar
              ? "نقدية من غير وردية مفتوحة (آخر 50)"
              : "Cash with no open shift (last 50)"}
          </h2>
          <TableShell>
            <Movements movements={outside} ar={ar} showWho />
          </TableShell>
        </section>
      )}

      {openId !== null && (
        <ShiftDialog
          id={openId}
          ar={ar}
          propertyId={propertyId}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

function ShiftDialog({
  id,
  ar,
  propertyId,
  onClose,
}: TabProps & { id: number; onClose: () => void }) {
  const { can } = usePermission();
  const [counted, setCounted] = useState("");
  const detail = useQuery({
    queryKey: ["cash-shifts", "one", propertyId, id],
    queryFn: () =>
      apiGet<{ data: ShiftDetail }>(`/api/cash-shifts/${id}`, propertyId),
    retry: false,
  });
  const shift = detail.data?.data;

  const close = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/cash-shifts/${id}/close`,
        "POST",
        { countedCash: Number(counted) },
        propertyId,
      ),
    onSuccess: () =>
      toast.success(ar ? "تم قفل الوردية" : "The shift is closed"),
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{shift?.shiftNumber ?? "…"}</DialogTitle>
          <DialogDescription>
            {shift?.userName}
            {shift?.closedByName && shift.closedByName !== shift.userName
              ? ` · ${ar ? "قفلها" : "closed by"} ${shift.closedByName}`
              : ""}
          </DialogDescription>
        </DialogHeader>
        {detail.isError && <LoadError error={detail.error} />}
        {shift && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <Figure label={ar ? "العهدة" : "Float"}>
                {money(shift.openingFloat)}
              </Figure>
              {shift.totals.map((row) => (
                <Figure
                  key={`${row.method}-${row.currency}`}
                  label={`${methodName(row.method, ar)} (${row.lines})`}
                >
                  {amountIn(row.total, row.currency)}
                </Figure>
              ))}
              <Figure
                label={ar ? "المفروض في الدرج" : "Expected in the drawer"}
              >
                {shift.expectedCash === null ? "—" : money(shift.expectedCash)}
              </Figure>
              {shift.status === "closed" && (
                <Figure label={ar ? "الفرق" : "Difference"}>
                  <Difference shift={shift} ar={ar} />
                </Figure>
              )}
            </dl>
            {shift.note && (
              <p className="text-sm text-muted-foreground">{shift.note}</p>
            )}
            <TableShell>
              <Movements movements={shift.movements} ar={ar} />
            </TableShell>
            {shift.status === "open" && can("accounting", "post") && (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  close.mutate();
                }}
              >
                <div>
                  <Label htmlFor="counted-for" className="text-xs">
                    {ar ? "النقدية المعدودة" : "Cash counted"}
                  </Label>
                  <Input
                    id="counted-for"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={counted}
                    onChange={(e) => setCounted(e.target.value)}
                    className="mt-1 h-9 w-40"
                  />
                </div>
                <Button type="submit" disabled={close.isPending}>
                  {ar ? "قفل الوردية" : "Close the shift"}
                </Button>
              </form>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Figure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}
