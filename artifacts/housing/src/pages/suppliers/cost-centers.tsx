/**
 * Suppliers · Cost centres.
 *
 * The dimension every purchase request, order and supplier can point at, so
 * spend can be read per centre (maintenance, housekeeping, admin …) without
 * changing the shape of the data later.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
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
  apiSend,
  useActivePropertyId,
  useCostCenters,
} from "../procurement/shared";

export default function CostCentersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [importPlan, setImportPlan] = useState<any>(null);

  const base = getApiBaseUrl();
  const withPropertyParam = (path: string) =>
    propertyId
      ? `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : path;

  const download = async (path: string, filename: string) => {
    const response = await fetch(`${base}${withPropertyParam(path)}`, {
      credentials: "include",
    });
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: any }>(
        "/api/suppliers/cost-centers/import",
        "POST",
        { csv: importCsv, dryRun },
        propertyId,
      ),
    onSuccess: (result: any, dryRun: boolean) => {
      const plan = result?.data ?? null;
      setImportPlan({ ...(plan ?? {}), dryRun });
      if (!dryRun) {
        toast.success(
          ar
            ? `تم الاستيراد: ${plan?.toCreate ?? 0} جديد، ${plan?.toUpdate ?? 0} تحديث`
            : `Imported: ${plan?.toCreate ?? 0} new, ${plan?.toUpdate ?? 0} updated`,
        );
        setImportOpen(false);
        setImportCsv("");
        setImportFileName("");
        setImportPlan(null);
        queryClient.invalidateQueries({
          queryKey: ["/api/suppliers/cost-centers", propertyId],
        });
        costCenters.refetch();
      }
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");

  // Correcting a row that is already there. The code is not editable: requests,
  // orders, items and stock moves were recorded against it.
  const [editFor, setEditFor] = useState<{
    id: number;
    code: string;
    name: string;
    nameAr: string;
    status: string;
  } | null>(null);
  const [deleteFor, setDeleteFor] = useState<{
    id: number;
    code: string;
    name: string;
  } | null>(null);

  const costCenters = useCostCenters(propertyId);

  const createMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/suppliers/cost-centers",
        "POST",
        { code, name, nameAr: nameAr || null },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إضافة مركز التكلفة" : "Cost centre added");
      setOpen(false);
      setCode("");
      setName("");
      setNameAr("");
      queryClient.invalidateQueries({
        queryKey: ["/api/suppliers/cost-centers", propertyId],
      });
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الحفظ" : "Failed to save")),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/suppliers/cost-centers/${editFor?.id}`,
        "PATCH",
        {
          name: editFor?.name,
          nameAr: editFor?.nameAr ?? "",
          status: editFor?.status,
        },
        propertyId,
      ),
    onSuccess: () => {
      setEditFor(null);
      toast.success(ar ? "تم تحديث مركز التكلفة" : "Cost centre updated");
      queryClient.invalidateQueries({
        queryKey: ["/api/suppliers/cost-centers", propertyId],
      });
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الحفظ" : "Failed to save")),
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/suppliers/cost-centers/${deleteFor?.id}`,
        "DELETE",
        undefined,
        propertyId,
      ),
    // Invalidation alone was not enough: the toast said the centre was gone
    // while the row stayed on screen until a reload. Waiting on a refetch was
    // not enough either. The row is now removed from the cached list in the
    // same tick the server confirms, so the table cannot keep showing a centre
    // the server has already deleted; the invalidate afterwards reconciles.
    onSuccess: () => {
      const deletedId = deleteFor?.id;
      queryClient.setQueryData(
        ["/api/suppliers/cost-centers", propertyId],
        (old: { success?: boolean; data?: { id: number }[] } | undefined) =>
          old && Array.isArray(old.data)
            ? { ...old, data: old.data.filter((row) => row.id !== deletedId) }
            : old,
      );
      setDeleteFor(null);
      toast.success(ar ? "تم حذف مركز التكلفة" : "Cost centre deleted");
      queryClient.invalidateQueries({
        queryKey: ["/api/suppliers/cost-centers", propertyId],
      });
    },
    // A refused delete names what is holding the centre; show that, not a
    // generic failure, so the person knows to deactivate it instead.
    onError: (err: any) => {
      toast.error(
        err?.message ||
          (ar ? "تعذر الحذف" : "Could not delete the cost centre"),
      );
      setDeleteFor(null);
    },
  });

  const rows = costCenters.data?.data ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("costCentres", ar)}
        subtitle={
          ar
            ? "البعد الذي تُنسب إليه الطلبات والأوامر، فيمكن قراءة المصروف لكل مركز."
            : "The dimension requests and orders are charged to, so spend reads per centre."
        }
        actions={
          <>
            {can("suppliers", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/suppliers/cost-centers/export.csv",
                    "cost-centres.csv",
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("suppliers", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("suppliers", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "مركز جديد" : "New centre"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        loading={costCenters.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={4}
        empty={
          <EmptyState
            title={ar ? "لا توجد مراكز تكلفة بعد" : "No cost centres yet"}
            description={
              ar
                ? "كل طلب وأمر شراء يُنسب إلى مركز تكلفة، فأضف مراكز الفندق أولاً."
                : "Every request and order is charged to a centre, so add the property's centres first."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-32">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              {can("suppliers", "edit") && (
                <th className="p-3 text-start w-28">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((cc) => (
              <tr
                key={cc.id}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-xs">{cc.code}</td>
                <td className="p-3">{ar && cc.nameAr ? cc.nameAr : cc.name}</td>
                <td className="p-3">
                  <StatusChip
                    status={cc.status}
                    label={
                      cc.status === "active"
                        ? ar
                          ? "نشط"
                          : "Active"
                        : ar
                          ? "موقوف"
                          : "Inactive"
                    }
                  />
                </td>
                {can("suppliers", "edit") && (
                  <td className="p-3">
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={ar ? "تعديل" : "Edit"}
                        onClick={() =>
                          setEditFor({
                            id: cc.id,
                            code: cc.code,
                            name: cc.name,
                            nameAr: cc.nameAr ?? "",
                            status: cc.status,
                          })
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {can("suppliers", "delete") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={ar ? "حذف" : "Delete"}
                          onClick={() =>
                            setDeleteFor({
                              id: cc.id,
                              code: cc.code,
                              name: cc.name,
                            })
                          }
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "مركز تكلفة جديد" : "New cost centre"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "مثال: MAINT / الصيانة."
                : "For example MAINT / Maintenance."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div>
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={
                !code.trim() || !name.trim() || createMutation.isPending
              }
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد مراكز التكلفة" : "Import cost centres"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. المعاينة تعرض كل صف فيه مشكلة قبل أي حفظ."
                : "Download the template, fill it in, then upload it. The preview lists every bad row before anything is written."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/suppliers/cost-centers/template.csv",
                    "cost-centres-template.csv",
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تنزيل القالب" : "Download template"}
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
                <Upload className="h-4 w-4" />
                {importFileName || (ar ? "اختر ملف CSV" : "Choose a CSV file")}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setImportFileName(file.name);
                    setImportCsv(await file.text());
                    setImportPlan(null);
                  }}
                />
              </label>
            </div>

            {importPlan && (
              <div className="rounded-md border border-border p-3 text-[12.5px]">
                <div className="flex flex-wrap gap-4">
                  <span>
                    {ar ? "صفوف الملف" : "Rows"}: <b>{importPlan.total}</b>
                  </span>
                  <span>
                    {ar ? "جديد" : "New"}: <b>{importPlan.toCreate}</b>
                  </span>
                  <span>
                    {ar ? "تحديث" : "Update"}: <b>{importPlan.toUpdate}</b>
                  </span>
                  <span>
                    {ar ? "أخطاء" : "Errors"}:{" "}
                    <b>{importPlan.issues?.length ?? 0}</b>
                  </span>
                </div>
                {(importPlan.issues?.length ?? 0) > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="w-12 p-1 text-start">
                            {ar ? "سطر" : "Line"}
                          </th>
                          <th className="w-32 p-1 text-start">
                            {ar ? "العمود" : "Column"}
                          </th>
                          <th className="p-1 text-start">
                            {ar ? "السبب" : "Reason"}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {importPlan.issues.map((row: any, index: number) => (
                          <tr key={index} className="border-t border-border">
                            <td className="p-1 tabular-nums">{row.line}</td>
                            <td className="p-1">{row.column}</td>
                            <td className="p-1">
                              {ar ? row.messageAr : row.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
            <Button
              variant="outline"
              onClick={() => runImport.mutate(true)}
              disabled={!importCsv || runImport.isPending}
            >
              {ar ? "معاينة" : "Preview"}
            </Button>
            <Button
              onClick={() => runImport.mutate(false)}
              disabled={
                !importCsv ||
                runImport.isPending ||
                !importPlan ||
                importPlan.dryRun === false ||
                (importPlan?.issues?.length ?? 0) > 0
              }
            >
              {ar ? "تنفيذ الاستيراد" : "Commit import"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Correct an existing centre. The code is shown but not editable. */}
      <Dialog
        open={!!editFor}
        onOpenChange={(v) => {
          if (!v) setEditFor(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "تعديل مركز التكلفة" : "Edit cost centre"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? `الكود ${editFor?.code ?? ""} لا يتغير: الطلبات والأوامر والبنود مسجلة عليه.`
                : `The code ${editFor?.code ?? ""} stays: requests, orders and items were recorded against it.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input
                value={editFor?.name ?? ""}
                onChange={(e) =>
                  setEditFor((cur) =>
                    cur ? { ...cur, name: e.target.value } : cur,
                  )
                }
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={editFor?.nameAr ?? ""}
                onChange={(e) =>
                  setEditFor((cur) =>
                    cur ? { ...cur, nameAr: e.target.value } : cur,
                  )
                }
              />
            </div>
            <div>
              <Label>{ar ? "الحالة" : "Status"}</Label>
              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant={editFor?.status === "active" ? "default" : "outline"}
                  onClick={() =>
                    setEditFor((cur) =>
                      cur ? { ...cur, status: "active" } : cur,
                    )
                  }
                >
                  {ar ? "نشط" : "Active"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={
                    editFor?.status === "inactive" ? "default" : "outline"
                  }
                  onClick={() =>
                    setEditFor((cur) =>
                      cur ? { ...cur, status: "inactive" } : cur,
                    )
                  }
                >
                  {ar ? "موقوف" : "Inactive"}
                </Button>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => updateMutation.mutate()}
              disabled={
                updateMutation.isPending || (editFor?.name ?? "").trim() === ""
              }
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Deleting is refused when anything was charged to the centre, and the
          server's message names what is holding it. */}
      <Dialog
        open={!!deleteFor}
        onOpenChange={(v) => {
          if (!v) setDeleteFor(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "حذف مركز التكلفة" : "Delete cost centre"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? `سيُحذف ${deleteFor?.code ?? ""} نهائياً. إن كان مستخدماً في طلب أو أمر أو صنف أو حركة مخزن، سيُرفض الحذف ويُطلب إيقافه بدلاً من ذلك.`
                : `${deleteFor?.code ?? ""} will be removed. If a request, order, item or stock movement uses it, the delete is refused and you are asked to deactivate it instead.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setDeleteFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {ar ? "حذف" : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
