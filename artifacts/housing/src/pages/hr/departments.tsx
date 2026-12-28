/**
 * HR · Departments.
 *
 * The cost centres the staff sit in. Headcount comes from the employees table,
 * so the number here is always the live one rather than a field someone forgets
 * to update. A department with employees cannot be deleted.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Plus, Upload } from "lucide-react";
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
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
import { showApiError } from "@/lib/api-error";
  apiGet,
  apiSend,
  useActivePropertyId,
  type Department,
} from "./shared";

export default function HrDepartmentsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const { can } = usePermission();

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
        "/api/hr/departments/import",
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
        queryClient.invalidateQueries({ queryKey: ["hr", "departments"] });
        departmentsQuery.refetch();
      }
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const [open, setOpen] = useState(false);
  // null means the dialog is creating; an id means it is correcting that row.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    code: "",
    nameAr: "",
    nameEn: "",
    costCenter: "",
  });

  const departmentsQuery = useQuery({
    queryKey: ["hr", "departments", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Department[] }>(
        "/api/hr/departments",
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  const departments = departmentsQuery.data?.data ?? [];

  const saveMutation = useMutation({
    mutationFn: () =>
      editingId
        ? apiSend(`/api/hr/departments/${editingId}`, "PATCH", form, propertyId)
        : apiSend("/api/hr/departments", "POST", form, propertyId),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث الإدارة"
            : "Department updated"
          : ar
            ? "تمت إضافة الإدارة"
            : "Department added",
      );
      setOpen(false);
      setEditingId(null);
      setForm({ code: "", nameAr: "", nameEn: "", costCenter: "" });
      queryClient.invalidateQueries({ queryKey: ["hr"] });
      departmentsQuery.refetch();
    },
    onError: (err) => showApiError(err),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageName("departments", ar)}
        subtitle={
          ar
            ? "الإدارات ومراكز التكلفة وعدد العاملين في كل إدارة."
            : "Departments, cost centres and the headcount in each one."
        }
        actions={
          <>
            {can("hr", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/hr/departments/export.csv",
                    "hr-departments.csv",
                  )
                }
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("hr", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="me-2 h-4 w-4" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("hr", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="me-2 h-4 w-4" />
                {ar ? "إدارة جديدة" : "New department"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        loading={departmentsQuery.isLoading}
        isEmpty={departments.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا توجد إدارات" : "No departments yet"}
            description={
              ar
                ? "أضف الإدارات أولاً لتربط كل مشترك بإدارته."
                : "Add departments first so every member can be attached to one."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">
                {ar ? "الإدارة" : "Department"}
              </th>
              <th className="p-3 text-start w-40">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "العاملون" : "Headcount"}
              </th>
              {can("hr", "edit") && (
                <th className="p-3 text-start w-20">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {departments.map((department) => (
              <tr
                key={department.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{department.code}</td>
                {/* Both names: a rename in the other language has to be
                    visible, or the person thinks the save failed. */}
                <td className="p-3">
                  <div className="font-medium">
                    {ar
                      ? department.nameAr || department.nameEn
                      : department.nameEn || department.nameAr}
                  </div>
                  {(ar ? department.nameEn : department.nameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? department.nameEn : department.nameAr}
                    </div>
                  )}
                </td>
                <td className="p-3 text-sm">{department.costCenter || "—"}</td>
                <td className="p-3 text-sm tabular-nums">
                  {department.headcount}
                </td>
                {can("hr", "edit") && (
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingId(department.id);
                        setForm({
                          code: department.code,
                          nameAr: department.nameAr ?? "",
                          nameEn: department.nameEn ?? "",
                          costCenter: department.costCenter ?? "",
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
                  ? "تعديل الإدارة"
                  : "Edit department"
                : ar
                  ? "إدارة جديدة"
                  : "New department"}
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
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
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
              {ar ? "استيراد الإدارات" : "Import departments"}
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
                    "/api/hr/departments/template.csv",
                    "hr-departments-template.csv",
                  )
                }
              >
                <Download className="me-2 h-4 w-4" />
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
    </div>
  );
}
