/**
 * Accounting · Chart of accounts.
 *
 * The list the whole ledger stands on: every account with its type, whether it
 * takes lines, and its posted balance. Import comes from the hotel's own sheet,
 * validate first, and an account that already has lines can be deactivated but
 * not deleted.
 */
import { pageName } from "@/config/page-names";
import { useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Upload, Pencil } from "lucide-react";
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
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  ACCOUNT_TYPES,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Account,
} from "./shared";

import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
import { PermissionGate } from "@/components/ui/permission-gate";
type Plan = {
  dryRun: boolean;
  total: number;
  toCreate: number;
  toUpdate: number;
  issues: {
    line: number;
    column: string;
    message: string;
    messageAr: string;
  }[];
};

export default function AccountingAccountsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const scoped = useScopedPath();
  const queryClient = useQueryClient();
  const { can } = usePermission();

  const [open, setOpen] = useState(false);
  // null = new account, an id = correcting that account.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    code: "",
    nameAr: "",
    nameEn: "",
    accountType: "expense",
    costCenter: "",
  });

  const accountsQuery = useQuery({
    queryKey: ["accounting", "accounts", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Account[] }>(
        "/api/accounting/accounts",
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  const accounts = accountsQuery.data?.data ?? [];

  const createMutation = useMutation({
    mutationFn: () =>
      apiSend(
        editingId
          ? `/api/accounting/accounts/${editingId}`
          : "/api/accounting/accounts",
        editingId ? "PATCH" : "POST",
        form,
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث الحساب"
            : "Account updated"
          : ar
            ? "تمت إضافة الحساب"
            : "Account added",
      );
      setOpen(false);
      setEditingId(null);
      setForm({
        code: "",
        nameAr: "",
        nameEn: "",
        accountType: "expense",
        costCenter: "",
      });
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const importMutation = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: Plan }>(
        "/api/accounting/accounts/import",
        "POST",
        { csv, dryRun },
        propertyId,
      ),
    onSuccess: (res, dryRun) => {
      setPlan(res.data);
      if (!dryRun) {
        toast.success(ar ? "تم استيراد دليل الحسابات" : "Chart imported");
        setImportOpen(false);
        setCsv("");
        setPlan(null);
        queryClient.invalidateQueries({ queryKey: ["accounting"] });
      }
    },
    onError: (err) => showApiError(err),
  });

  const [confirmSeed, setConfirmSeed] = useState(false);

  const seedMutation = useMutation({
    mutationFn: () =>
      apiSend<{ success: boolean; data: { created: number } }>(
        "/api/accounting/accounts/seed",
        "POST",
        {},
        propertyId,
      ),
    onSuccess: (res) => {
      setConfirmSeed(false);
      toast.success(
        ar
          ? `تم تحميل دليل الحسابات القياسي (${res.data.created} حساب)`
          : `Standard chart loaded (${res.data.created} accounts)`,
      );
      // The chart is on screen: invalidate and refetch this page's own query,
      // so the list is there when the toast is.
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
      void accountsQuery.refetch();
    },
    onError: (err: unknown) => {
      setConfirmSeed(false);
      showApiError(
        err,
        ar ? "تعذّر تحميل الدليل القياسي" : "Could not load the standard chart",
      );
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageName("chartOfAccounts", ar)}
        subtitle={
          ar
            ? "كل حساب بنوعه ورصيده المُرحَّل."
            : "Every account with its type and its posted balance."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PermissionGate module="accounting" action="export">
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`${getApiBaseUrl()}/api/accounting/accounts/export.csv?propertyId=${propertyId ?? ""}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Download className="me-2 h-4 w-4" />
                  {ar ? "تصدير" : "Export"}
                </a>
              </Button>
            </PermissionGate>
            {can("accounting", "manage_accounts") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="me-2 h-4 w-4" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("accounting", "manage_accounts") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="me-2 h-4 w-4" />
                {ar ? "حساب جديد" : "New account"}
              </Button>
            )}
          </div>
        }
      />

      <TableShell
        loading={accountsQuery.isLoading}
        isEmpty={accounts.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا يوجد دليل حسابات بعد" : "No chart of accounts yet"}
            description={
              ar
                ? "ابدأ بالدليل القياسي لفندق، ثم عدّله كما تحتاج. أو استورد دليلك من ملف."
                : "Start from the standard hotel chart and adjust it, or import your own sheet."
            }
            action={
              can("accounting", "manage_accounts") ? (
                confirmSeed ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {ar
                        ? "سيُضاف الدليل القياسي كاملاً إلى هذا الفندق. متابعة؟"
                        : "The whole standard chart will be added to this property. Continue?"}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => seedMutation.mutate()}
                      disabled={seedMutation.isPending}
                    >
                      {seedMutation.isPending
                        ? ar
                          ? "جاري التحميل..."
                          : "Loading..."
                        : ar
                          ? "تأكيد التحميل"
                          : "Load it"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmSeed(false)}
                      disabled={seedMutation.isPending}
                    >
                      {ar ? "إلغاء" : "Cancel"}
                    </Button>
                  </div>
                ) : (
                  <Button onClick={() => setConfirmSeed(true)}>
                    {ar ? "تحميل الدليل القياسي" : "Load the standard chart"}
                  </Button>
                )
              ) : null
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الحساب" : "Account"}</th>
              <th className="p-3 text-start w-32">{ar ? "النوع" : "Type"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="p-3 text-start w-28">{ar ? "مدين" : "Debit"}</th>
              <th className="p-3 text-start w-28">{ar ? "دائن" : "Credit"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "ترحيل" : "Postable"}
              </th>
              {can("accounting", "manage_accounts") && (
                <th className="p-3 text-start w-20">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr
                key={account.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{account.code}</td>
                {/* Both names: a rename in either language has to be visible. */}
                <td className="p-3">
                  {/* The balance is the headline; the lines behind it are one
                      click away, which is the only way to check it. */}
                  <Link
                    href={scoped(`/accounting/accounts/${account.id}`)}
                    className="font-medium hover:underline"
                  >
                    {ar
                      ? account.nameAr || account.nameEn
                      : account.nameEn || account.nameAr}
                  </Link>
                  {(ar ? account.nameEn : account.nameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? account.nameEn : account.nameAr}
                    </div>
                  )}
                </td>
                <td className="p-3 text-sm">
                  {ar
                    ? (ACCOUNT_TYPES[account.accountType]?.ar ??
                      account.accountType)
                    : (ACCOUNT_TYPES[account.accountType]?.en ??
                      account.accountType)}
                </td>
                <td className="p-3 text-sm">{account.costCenter || "—"}</td>
                <td className="p-3 tabular-nums">{money(account.debit)}</td>
                <td className="p-3 tabular-nums">{money(account.credit)}</td>
                <td className="p-3">
                  <StatusChip
                    status={account.isPostable ? "active" : "pending"}
                    label={
                      account.isPostable
                        ? ar
                          ? "نعم"
                          : "Yes"
                        : ar
                          ? "عنوان"
                          : "Heading"
                    }
                  />
                </td>
                {can("accounting", "manage_accounts") && (
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingId(account.id);
                        setForm({
                          code: account.code,
                          nameAr: account.nameAr ?? "",
                          nameEn: account.nameEn ?? "",
                          accountType: account.accountType,
                          costCenter: account.costCenter ?? "",
                        });
                        setOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) setEditingId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل الحساب"
                  : "Edit account"
                : ar
                  ? "حساب جديد"
                  : "New account"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Name (Arabic)"}</Label>
              <Input
                value={form.nameAr}
                onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالإنجليزية" : "Name (English)"}</Label>
              <Input
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "النوع" : "Type"}</Label>
              <select
                value={form.accountType}
                onChange={(e) =>
                  setForm({ ...form, accountType: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {Object.entries(ACCOUNT_TYPES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <Input
                value={form.costCenter}
                onChange={(e) =>
                  setForm({ ...form, costCenter: e.target.value })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد دليل الحسابات" : "Import chart of accounts"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. لن يُكتب أي حساب قبل أن تراجع الخطة."
                : "Download the template, fill it in, then upload it. Nothing is written until you review the plan."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button variant="outline" size="sm" asChild>
              <a
                href={`${getApiBaseUrl()}/api/accounting/accounts/template.csv?propertyId=${propertyId ?? ""}`}
                target="_blank"
                rel="noreferrer"
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تنزيل القالب" : "Download template"}
              </a>
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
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
                <div className="font-medium">
                  {ar ? "الخطة" : "Plan"}: {plan.toCreate} {ar ? "جديد" : "new"}
                  , {plan.toUpdate} {ar ? "تحديث" : "update"}
                </div>
                {plan.issues.length > 0 && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-destructive">
                    {plan.issues.map((item, index) => (
                      <li key={index}>
                        {ar ? "سطر" : "Line"} {item.line} · {item.column} ·{" "}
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
                disabled={!csv || importMutation.isPending}
                onClick={() => importMutation.mutate(true)}
              >
                {ar ? "راجع الملف" : "Validate"}
              </Button>
              <Button
                disabled={
                  !plan || plan.issues.length > 0 || importMutation.isPending
                }
                onClick={() => importMutation.mutate(false)}
              >
                {ar ? "استورد" : "Import"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
