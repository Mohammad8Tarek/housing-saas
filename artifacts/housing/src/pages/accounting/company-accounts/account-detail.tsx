import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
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
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import { usePrintDocument } from "@/lib/use-print-document";
import { apiGet, apiSend, money } from "../shared";
import {
  LoadError,
  cairoToday,
  headClass,
  selectClass,
  type TabProps,
} from "../statements/parts";
import { AccountForm } from "./account-form";
import { clientStatement } from "./statement-document";
import {
  METHODS,
  clientName,
  lineText,
  type ClientDetail,
  type ClientLine,
} from "./shared";

type Outcome = {
  ledger?: { posted: boolean; reason?: string; reasonAr?: string } | null;
};

export function AccountDetail({
  ar,
  propertyId,
  id,
  onBack,
}: TabProps & { id: number; onBack: () => void }) {
  const { can } = usePermission();
  const print = usePrintDocument();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<"payments" | "opening" | null>(null);
  const [voiding, setVoiding] = useState<ClientLine | null>(null);
  const detail = useQuery({
    queryKey: ["client-accounts", propertyId, id],
    queryFn: () =>
      apiGet<{ data: ClientDetail }>(`/api/client-accounts/${id}`, propertyId),
    retry: false,
  });
  const client = detail.data?.data;

  const voidLine = useMutation({
    mutationFn: (line: ClientLine) =>
      apiSend(
        `/api/client-accounts/lines/${line.id}/void`,
        "POST",
        {},
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إلغاء السطر" : "The line is void");
      setVoiding(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={onBack}>
          {ar ? "كل الحسابات" : "All accounts"}
        </Button>
        {client && (
          <div className="ms-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => void print((ar) => clientStatement(client, ar))}
            >
              <Printer className="h-3.5 w-3.5" />
              {ar ? "طباعة كشف الحساب" : "Print statement"}
            </Button>
            {can("accounting", "manage_accounts") && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing(true)}
              >
                {ar ? "تعديل" : "Edit"}
              </Button>
            )}
            {can("accounting", "post") && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAdding("opening")}
                >
                  {ar ? "رصيد افتتاحي" : "Opening balance"}
                </Button>
                <Button size="sm" onClick={() => setAdding("payments")}>
                  {ar ? "تسجيل دفعة" : "Receive a payment"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {detail.isError ? (
        <LoadError error={detail.error} />
      ) : (
        <>
          {client && (
            <div className="flex flex-wrap gap-x-8 gap-y-3 rounded-xl border border-border bg-card p-4 text-sm">
              <div>
                <p className="font-medium">{clientName(client, ar)}</p>
                <p className="text-xs text-muted-foreground">
                  {[client.code, client.contactName, client.phone]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <Figure
                label={ar ? "الرصيد" : "Balance"}
                value={client.balance}
              />
              <Figure label={ar ? "متأخر" : "Overdue"} value={client.overdue} />
              <div>
                <p className="text-xs text-muted-foreground">
                  {ar ? "المتاح من الائتمان" : "Credit left"}
                </p>
                <p className="tabular-nums">
                  {client.available === null
                    ? ar
                      ? "بدون حد"
                      : "No limit"
                    : money(client.available)}
                </p>
              </div>
            </div>
          )}
          <TableShell
            loading={detail.isLoading}
            isEmpty={(client?.lines ?? []).length === 0}
            empty={
              <EmptyState
                title={ar ? "لا توجد حركات" : "No movements yet"}
                description={
                  ar
                    ? "حساب النزيل بيوصل هنا لما يتسجل دفعة بطريقة «على حساب شركة»."
                    : 'A guest bill arrives here when it is paid by "Company account".'
                }
              />
            }
          >
            <table className="w-full text-[13px]">
              <thead className={headClass}>
                <tr>
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">
                    {ar ? "البيان" : "Description"}
                  </th>
                  <th className="p-3 text-start">{ar ? "الاستحقاق" : "Due"}</th>
                  <th className="p-3 text-end">{ar ? "مدين" : "Charged"}</th>
                  <th className="p-3 text-end">{ar ? "مسدد" : "Paid"}</th>
                  <th className="p-3 text-end">{ar ? "الرصيد" : "Balance"}</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {(client?.lines ?? []).map((line) => {
                  const amount = Number(line.amount);
                  return (
                    <tr
                      key={line.id}
                      className={`border-t border-border ${line.voidedAt ? "line-through opacity-50" : ""}`}
                    >
                      <td className="p-3">{formatDate(line.lineDate)}</td>
                      <td className="p-3">{lineText(line, ar)}</td>
                      <td className="p-3">
                        {amount > 0 ? formatDate(line.dueDate) : ""}
                      </td>
                      <td className="p-3 text-end">
                        {amount > 0 ? money(amount) : ""}
                      </td>
                      <td className="p-3 text-end">
                        {amount < 0 ? money(-amount) : ""}
                      </td>
                      <td className="p-3 text-end">{money(line.running)}</td>
                      <td className="p-3 text-end">
                        {line.kind !== "folio" &&
                          !line.voidedAt &&
                          can("accounting", "reverse") && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setVoiding(line)}
                            >
                              {ar ? "إلغاء" : "Void"}
                            </Button>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        </>
      )}

      {client && editing && (
        <AccountForm
          ar={ar}
          propertyId={propertyId}
          client={client}
          onClose={() => setEditing(false)}
        />
      )}
      {client && adding && (
        <LineForm
          ar={ar}
          propertyId={propertyId}
          kind={adding}
          client={client}
          onClose={() => setAdding(null)}
        />
      )}
      <Dialog
        open={!!voiding}
        onOpenChange={(open) => !open && setVoiding(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ar ? "إلغاء السطر؟" : "Void this line?"}</DialogTitle>
            <DialogDescription>
              {voiding && lineText(voiding, ar)}
              {voiding?.kind === "payment" &&
                (ar
                  ? "، والقيد بتاعه هيتعكس."
                  : ". Its journal entry is reversed.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setVoiding(null)}>
              {ar ? "رجوع" : "Go back"}
            </Button>
            <Button
              variant="destructive"
              disabled={voidLine.isPending}
              onClick={() => voiding && voidLine.mutate(voiding)}
            >
              {ar ? "إلغاء السطر" : "Void the line"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular-nums">{money(value)}</p>
    </div>
  );
}

function LineForm({
  ar,
  propertyId,
  kind,
  client,
  onClose,
}: TabProps & {
  kind: "payments" | "opening";
  client: ClientDetail;
  onClose: () => void;
}) {
  const payment = kind === "payments";
  const [form, setForm] = useState({
    amount: payment && client.balance > 0 ? client.balance.toFixed(2) : "",
    date: cairoToday(),
    method: "transfer",
    reference: "",
    note: "",
  });
  const set = (patch: Partial<typeof form>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  const save = useMutation({
    mutationFn: () =>
      apiSend<Outcome>(
        `/api/client-accounts/${client.id}/${kind}`,
        "POST",
        payment
          ? { ...form, amount: Number(form.amount) }
          : { amount: Number(form.amount), date: form.date, note: form.note },
        propertyId,
      ),
    onSuccess: ({ ledger }) => {
      if (ledger && !ledger.posted)
        toast.warning(
          ar
            ? `الدفعة اتسجلت ولم تُرحّل: ${ledger.reasonAr || ledger.reason}`
            : `Recorded, but not in the books: ${ledger.reason}`,
        );
      else toast.success(ar ? "تم التسجيل" : "Recorded");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {payment
              ? ar
                ? "تسجيل دفعة"
                : "Receive a payment"
              : ar
                ? "رصيد افتتاحي"
                : "Opening balance"}
          </DialogTitle>
          <DialogDescription>
            {payment
              ? ar
                ? "الدفعة بتسدد الأقدم استحقاقاً الأول، وبتترحّل في الحسابات."
                : "It clears the oldest due charge first, and posts to the books."
              : ar
                ? "المبلغ اللي كان على الشركة قبل استخدام النظام. لا يعمل قيد، لأن رصيد حساب 1080 بيتسجل مع الأرصدة الافتتاحية. اكتبه بالسالب لو الشركة دافعة مقدم."
                : "What it owed before this system. It posts nothing, because account 1080 is entered with the opening balances. Below zero means it had paid ahead."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid grid-cols-2 gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div>
            <Label htmlFor="line-amount">{ar ? "المبلغ" : "Amount"}</Label>
            <Input
              id="line-amount"
              type="number"
              step="0.01"
              min={payment ? "0.01" : undefined}
              required
              value={form.amount}
              onChange={(e) => set({ amount: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="line-date">{ar ? "التاريخ" : "Date"}</Label>
            <Input
              id="line-date"
              type="date"
              required
              max={cairoToday()}
              value={form.date}
              onChange={(e) => set({ date: e.target.value })}
            />
          </div>
          {payment && (
            <>
              <div>
                <Label htmlFor="line-method">
                  {ar ? "طريقة الدفع" : "Method"}
                </Label>
                <select
                  id="line-method"
                  className={`${selectClass} w-full`}
                  value={form.method}
                  onChange={(e) => set({ method: e.target.value })}
                >
                  {Object.entries(METHODS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {ar ? label.ar : label.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="line-reference">
                  {ar ? "المرجع" : "Reference"}
                </Label>
                <Input
                  id="line-reference"
                  value={form.reference}
                  onChange={(e) => set({ reference: e.target.value })}
                />
              </div>
            </>
          )}
          <div className="col-span-2">
            <Label htmlFor="line-note">{ar ? "ملاحظة" : "Note"}</Label>
            <Input
              id="line-note"
              value={form.note}
              onChange={(e) => set({ note: e.target.value })}
            />
          </div>
          <div className="col-span-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {ar ? "تسجيل" : "Record"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
