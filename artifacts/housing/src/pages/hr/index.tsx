/**
 * HR · Employees.
 *
 * The staff register: who works here, which department they sit in, what they
 * are paid and whether they are active. A row opens the employee page, where the
 * contracts, leave, attendance and payroll history live - the list stays a
 * register, not a place to edit history.
 */
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Building2,
  CalendarClock,
  Download,
  Plus,
  RefreshCw,
  Search,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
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
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  EMPLOYEE_STATUS,
  EMPLOYMENT_TYPE,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Department,
  type Employee,
  type HrSummary,
} from "./shared";

type ImportPlan = {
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

const emptyForm = {
  code: "",
  fullNameAr: "",
  fullNameEn: "",
  nationalId: "",
  phone: "",
  email: "",
  departmentId: "",
  jobTitleAr: "",
  employmentType: "full_time",
  hireDate: new Date().toISOString().slice(0, 10),
  baseSalary: "",
  housingAllowance: "",
  transportAllowance: "",
  annualLeaveDays: "21",
  status: "active",
  notes: "",
};

export default function HrEmployeesPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const { can } = usePermission();
  const { propertySlug } = useProperty() as { propertySlug?: string };

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [departmentId, setDepartmentId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [importOpen, setImportOpen] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [csvText, setCsvText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const summaryQuery = useQuery({
    queryKey: ["hr", "summary", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: HrSummary }>(
        "/api/hr/summary",
        propertyId,
      ),
    enabled: Boolean(propertyId),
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

  const employeesQuery = useQuery({
    queryKey: ["hr", "employees", propertyId, search, status, departmentId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (status !== "all") params.set("status", status);
      if (departmentId) params.set("departmentId", departmentId);
      const qs = params.toString();
      return apiGet<{
        success: boolean;
        data: { items: Employee[]; total: number };
      }>(`/api/hr/employees${qs ? `?${qs}` : ""}`, propertyId);
    },
    enabled: Boolean(propertyId),
  });

  const summary = summaryQuery.data?.data;
  const departments = departmentsQuery.data?.data ?? [];
  const employees = employeesQuery.data?.data.items ?? [];
  const total = employeesQuery.data?.data.total ?? 0;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        annualLeaveDays: Number(form.annualLeaveDays || 0),
      };
      return editing
        ? apiSend(
            `/api/hr/employees/${editing.id}`,
            "PATCH",
            payload,
            propertyId,
          )
        : apiSend("/api/hr/employees", "POST", payload, propertyId);
    },
    onSuccess: () => {
      toast.success(ar ? "تم الحفظ" : "Saved");
      setFormOpen(false);
      setEditing(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const importMutation = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: ImportPlan }>(
        "/api/hr/employees/import",
        "POST",
        { csv: csvText, dryRun },
        propertyId,
      ),
    onSuccess: (res, dryRun) => {
      setPlan(res.data);
      if (!dryRun) {
        toast.success(
          ar
            ? `تم الاستيراد: ${res.data.toCreate} جديد، ${res.data.toUpdate} تحديث`
            : `Imported: ${res.data.toCreate} new, ${res.data.toUpdate} updated`,
        );
        setImportOpen(false);
        setCsvText("");
        setPlan(null);
        queryClient.invalidateQueries({ queryKey: ["hr"] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setFormOpen(true);
  };

  const openEdit = (employee: Employee) => {
    setEditing(employee);
    setForm({
      code: employee.code,
      fullNameAr: employee.fullNameAr,
      fullNameEn: employee.fullNameEn,
      nationalId: employee.nationalId,
      phone: employee.phone,
      email: "",
      departmentId: employee.departmentId ? String(employee.departmentId) : "",
      jobTitleAr: employee.jobTitleAr,
      employmentType: employee.employmentType,
      hireDate: employee.hireDate,
      baseSalary: employee.baseSalary,
      housingAllowance: employee.housingAllowance,
      transportAllowance: employee.transportAllowance,
      annualLeaveDays: String(employee.annualLeaveDays ?? 21),
      status: employee.status,
      notes: "",
    });
    setFormOpen(true);
  };

  const kpis = useMemo(
    () => [
      {
        label: ar ? "الموظفون النشطون" : "Active employees",
        value: summary?.employees.active ?? 0,
        icon: UserCheck,
      },
      {
        label: ar ? "في إجازة" : "On leave",
        value: summary?.employees.onLeave ?? 0,
        icon: CalendarClock,
      },
      {
        label: ar ? "الإدارات" : "Departments",
        value: summary?.departments ?? 0,
        icon: Building2,
      },
      {
        label: ar ? "رواتب الشهر التقديرية" : "Monthly payroll (est.)",
        value: money(summary?.employees.monthlyPayroll ?? 0),
        icon: Wallet,
      },
    ],
    [ar, summary],
  );

  const exportHref = `${getApiBaseUrl()}/api/hr/employees/export.csv?propertyId=${propertyId ?? ""}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={ar ? "الموارد البشرية" : "Human Resources"}
        subtitle={
          ar
            ? "الإدارات والموظفون والعقود والإجازات والحضور والرواتب."
            : "Departments, employees, contracts, leave, attendance and payroll."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={exportHref} target="_blank" rel="noreferrer">
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير" : "Export"}
              </a>
            </Button>
            {can("hr", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="me-2 h-4 w-4" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("hr", "create") && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="me-2 h-4 w-4" />
                {ar ? "موظف جديد" : "New employee"}
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <KpiCard
            key={kpi.label}
            label={kpi.label}
            value={String(kpi.value)}
            icon={kpi.icon}
          />
        ))}
      </div>

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute start-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar
                    ? "ابحث بالاسم أو الكود أو الهاتف"
                    : "Search name, code or phone"
                }
                className="w-64 ps-8"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">{ar ? "كل الحالات" : "All statuses"}</option>
              {Object.entries(EMPLOYEE_STATUS).map(([key, label]) => (
                <option key={key} value={key}>
                  {ar ? label.ar : label.en}
                </option>
              ))}
            </select>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{ar ? "كل الإدارات" : "All departments"}</option>
              {departments.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {ar ? d.nameAr : d.nameEn || d.nameAr}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                summaryQuery.refetch();
                employeesQuery.refetch();
                departmentsQuery.refetch();
              }}
            >
              <RefreshCw className="me-2 h-4 w-4" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            <span className="ms-auto text-xs text-muted-foreground">
              {ar ? `${total} موظف` : `${total} employees`}
            </span>
          </>
        }
        loading={employeesQuery.isLoading}
        isEmpty={employees.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا يوجد موظفون بعد" : "No employees yet"}
            description={
              ar
                ? "أضف أول موظف أو ارفع ملف الموظفين."
                : "Add the first employee, or import the staff sheet."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-40">
                {ar ? "الإدارة" : "Department"}
              </th>
              <th className="p-3 text-start w-40">
                {ar ? "المسمى" : "Job title"}
              </th>
              <th className="p-3 text-start w-32">{ar ? "التعيين" : "Type"}</th>
              <th className="p-3 text-start w-32">
                {ar ? "الراتب" : "Base salary"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-end w-24" />
            </tr>
          </thead>
          <tbody>
            {employees.map((employee) => (
              <tr
                key={employee.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{employee.code}</td>
                <td className="p-3">
                  <Link
                    href={`/${propertySlug || "all"}/hr/employees/${employee.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {ar
                      ? employee.fullNameAr
                      : employee.fullNameEn || employee.fullNameAr}
                  </Link>
                  {employee.phone && (
                    <div className="text-[11.5px] text-muted-foreground">
                      {employee.phone}
                    </div>
                  )}
                </td>
                <td className="p-3 text-sm">
                  {employee.departmentNameAr ?? "—"}
                </td>
                <td className="p-3 text-sm">{employee.jobTitleAr || "—"}</td>
                <td className="p-3 text-sm">
                  {ar
                    ? (EMPLOYMENT_TYPE[employee.employmentType]?.ar ??
                      employee.employmentType)
                    : (EMPLOYMENT_TYPE[employee.employmentType]?.en ??
                      employee.employmentType)}
                </td>
                <td className="p-3 text-sm tabular-nums">
                  {money(employee.baseSalary)}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={employee.status}
                    label={
                      ar
                        ? (EMPLOYEE_STATUS[employee.status]?.ar ??
                          employee.status)
                        : (EMPLOYEE_STATUS[employee.status]?.en ??
                          employee.status)
                    }
                  />
                </td>
                <td className="p-3 text-end">
                  {can("hr", "edit") && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(employee)}
                    >
                      {ar ? "تعديل" : "Edit"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? ar
                  ? "تعديل موظف"
                  : "Edit employee"
                : ar
                  ? "موظف جديد"
                  : "New employee"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "بيانات التعيين والراتب التي يقرأها كشف الرواتب."
                : "The employment and salary record the payroll run reads."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                disabled={Boolean(editing)}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Name (Arabic)"}</Label>
              <Input
                value={form.fullNameAr}
                onChange={(e) =>
                  setForm({ ...form, fullNameAr: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالإنجليزية" : "Name (English)"}</Label>
              <Input
                value={form.fullNameEn}
                onChange={(e) =>
                  setForm({ ...form, fullNameEn: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "الهاتف" : "Phone"}</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الإدارة" : "Department"}</Label>
              <select
                value={form.departmentId}
                onChange={(e) =>
                  setForm({ ...form, departmentId: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{ar ? "بدون" : "None"}</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {ar ? d.nameAr : d.nameEn || d.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "المسمى الوظيفي" : "Job title"}</Label>
              <Input
                value={form.jobTitleAr}
                onChange={(e) =>
                  setForm({ ...form, jobTitleAr: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "نوع التعيين" : "Employment type"}</Label>
              <select
                value={form.employmentType}
                onChange={(e) =>
                  setForm({ ...form, employmentType: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {Object.entries(EMPLOYMENT_TYPE).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "تاريخ التعيين" : "Hire date"}</Label>
              <Input
                type="date"
                value={form.hireDate}
                onChange={(e) => setForm({ ...form, hireDate: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الراتب الأساسي" : "Base salary"}</Label>
              <Input
                type="number"
                value={form.baseSalary}
                onChange={(e) =>
                  setForm({ ...form, baseSalary: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "بدل السكن" : "Housing allowance"}</Label>
              <Input
                type="number"
                value={form.housingAllowance}
                onChange={(e) =>
                  setForm({ ...form, housingAllowance: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "بدل الانتقال" : "Transport allowance"}</Label>
              <Input
                type="number"
                value={form.transportAllowance}
                onChange={(e) =>
                  setForm({ ...form, transportAllowance: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "رصيد الإجازة السنوية" : "Annual leave days"}</Label>
              <Input
                type="number"
                value={form.annualLeaveDays}
                onChange={(e) =>
                  setForm({ ...form, annualLeaveDays: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "الحالة" : "Status"}</Label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {Object.entries(EMPLOYEE_STATUS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد الموظفين" : "Import employees"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. لن يُكتب أي سطر قبل أن تراجع الخطة."
                : "Download the template, fill it in, then upload it. Nothing is written until you review the plan."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button variant="outline" size="sm" asChild>
              <a
                href={`${getApiBaseUrl()}/api/hr/employees/template.csv?propertyId=${propertyId ?? ""}`}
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
                const text = await file.text();
                setCsvText(text);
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
                disabled={!csvText || importMutation.isPending}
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
