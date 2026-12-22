/**
 * HR · Employee.
 *
 * Everything that belongs to one person: their contract, their leave, the days
 * they worked and the payroll runs they appeared in. The list is a register;
 * this page is where the records behind a person are read and added, so a leave
 * request or a contract never floats free of the employee it belongs to.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "wouter";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import {
  ATTENDANCE_STATUS,
  CONTRACT_STATUS,
  EMPLOYEE_STATUS,
  LEAVE_STATUS,
  LEAVE_TYPE,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
} from "./shared";
import { formatDate } from "@/lib/date-utils";

type Detail = {
  employee: {
    id: number;
    code: string;
    fullNameAr: string;
    fullNameEn: string;
    phone: string;
    nationalId: string;
    jobTitleAr: string;
    employmentType: string;
    hireDate: string;
    status: string;
    baseSalary: string;
    housingAllowance: string;
    transportAllowance: string;
    annualLeaveDays: number;
    nationalIdExpiry?: string | null;
    birthDate?: string | null;
    gender?: string;
    nationality?: string;
    maritalStatus?: string;
    phoneSecondary?: string;
    personalEmail?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    contractStartDate?: string | null;
    contractEndDate?: string | null;
    workPermitNumber?: string;
    workPermitExpiry?: string | null;
    residencyNumber?: string;
    residencyExpiry?: string | null;
    bankName?: string;
    bankAccountNumber?: string;
    bankIban?: string;
  };
  department: { nameAr: string; nameEn: string; costCenter: string } | null;
  contracts: {
    id: number;
    contractNo: string;
    contractType: string;
    startDate: string;
    endDate: string | null;
    basicSalary: string;
    allowances: string;
    status: string;
  }[];
  leave: {
    id: number;
    leaveType: string;
    startDate: string;
    endDate: string;
    days: number;
    status: string;
    reason: string;
  }[];
  attendance: {
    id: number;
    workDate: string;
    status: string;
    checkIn: string;
    checkOut: string;
  }[];
  payroll: { id: number; period: string; net: string; status: string }[];
  leaveBalance: {
    entitlement: number;
    taken: number;
    pending: number;
    remaining: number;
  };
};

export default function HrEmployeePage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const params = useParams<{ id: string }>();
  const employeeId = Number(params.id);
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const { can } = usePermission();
  const seesPay = can("hr", "view_salary");

  const [contract, setContract] = useState({
    contractNo: "",
    startDate: new Date().toISOString().slice(0, 10),
    basicSalary: "",
  });
  const [leave, setLeave] = useState({
    leaveType: "annual",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });

  const detailQuery = useQuery({
    queryKey: ["hr", "employee", propertyId, employeeId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Detail }>(
        `/api/hr/employees/${employeeId}`,
        propertyId,
      ),
    enabled: Boolean(propertyId && employeeId),
  });

  const detail = detailQuery.data?.data;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["hr"] });

  const contractMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/hr/contracts",
        "POST",
        {
          ...contract,
          employeeId,
          basicSalary:
            contract.basicSalary || detail?.employee.baseSalary || undefined,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تمت إضافة العقد" : "Contract added");
      setContract({
        contractNo: "",
        startDate: new Date().toISOString().slice(0, 10),
        basicSalary: "",
      });
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const documentsQuery = useQuery({
    queryKey: ["hr", "documents", propertyId, employeeId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          id: number;
          kind: string;
          fileName: string;
          mimeType: string;
          byteSize: number;
          notes: string;
          uploadedByName: string;
          createdAt: string;
        }[];
      }>(`/api/hr/employees/${employeeId}/documents`, propertyId),
    enabled: !!propertyId && Number.isFinite(employeeId),
    retry: false,
  });

  const uploadDocument = useMutation({
    mutationFn: async (input: { kind: string; file: File }) => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(input.file);
      });
      return apiSend(
        `/api/hr/employees/${employeeId}/documents`,
        "POST",
        {
          kind: input.kind,
          fileName: input.file.name,
          mimeType: input.file.type,
          byteSize: input.file.size,
          dataUrl,
        },
        propertyId,
      );
    },
    onSuccess: () => {
      toast.success(ar ? "تم حفظ المستند" : "Document filed");
      queryClient.invalidateQueries({ queryKey: ["hr", "documents"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteDocument = useMutation({
    mutationFn: (docId: number) =>
      apiSend(`/api/hr/documents/${docId}`, "DELETE", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم حذف المستند" : "Document removed");
      queryClient.invalidateQueries({ queryKey: ["hr", "documents"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openDocument = async (docId: number) => {
    const response = await apiGet<{
      success: boolean;
      data: { dataUrl: string; mimeType: string; fileName: string };
    }>(`/api/hr/documents/${docId}`, propertyId);
    const row = response?.data;
    if (!row?.dataUrl) {
      toast.error(ar ? "تعذر فتح المستند" : "Could not open the document");
      return;
    }
    const [meta, base64] = row.dataUrl.split(",");
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: row.mimeType });
    window.open(URL.createObjectURL(blob), "_blank");
  };

  const DOCUMENT_KINDS: { key: string; ar: string; en: string }[] = [
    { key: "photo", ar: "صورة شخصية", en: "Photo" },
    { key: "id_front", ar: "البطاقة (أمام)", en: "ID card (front)" },
    { key: "id_back", ar: "البطاقة (خلف)", en: "ID card (back)" },
    { key: "contract", ar: "العقد", en: "Contract" },
    { key: "certificate", ar: "شهادات", en: "Certificates" },
    { key: "other", ar: "مستندات أخرى", en: "Other documents" },
  ];

  const leaveMutation = useMutation({
    mutationFn: () =>
      apiSend("/api/hr/leave", "POST", { ...leave, employeeId }, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل طلب الإجازة" : "Leave requested");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const decideMutation = useMutation({
    mutationFn: (input: { id: number; decision: "approved" | "rejected" }) =>
      apiSend(
        `/api/hr/leave/${input.id}/decide`,
        "POST",
        { decision: input.decision },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل القرار" : "Decision saved");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!detail) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {detailQuery.isLoading
          ? ar
            ? "جارٍ التحميل…"
            : "Loading…"
          : ar
            ? "المشترك غير موجود."
            : "Member not found."}
      </div>
    );
  }

  const { employee } = detail;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          ar ? employee.fullNameAr : employee.fullNameEn || employee.fullNameAr
        }
        subtitle={[
          employee.code,
          detail.department
            ? ar
              ? detail.department.nameAr
              : detail.department.nameEn
            : null,
          employee.jobTitleAr || null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <StatusChip
            status={employee.status}
            label={
              ar
                ? (EMPLOYEE_STATUS[employee.status]?.ar ?? employee.status)
                : (EMPLOYEE_STATUS[employee.status]?.en ?? employee.status)
            }
          />
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="self-start rounded-xl border border-border bg-card p-4 text-sm">
          <h3 className="mb-3 font-semibold">
            {ar ? "بيانات التعيين" : "Employment"}
          </h3>
          <dl className="grid grid-cols-2 content-start gap-2">
            <dt className="text-muted-foreground">
              {ar ? "تاريخ التعيين" : "Hire date"}
            </dt>
            <dd className="tabular-nums">
              {employee.hireDate ? formatDate(employee.hireDate) : "—"}
            </dd>
            <dt className="text-muted-foreground">{ar ? "الهاتف" : "Phone"}</dt>
            <dd className="tabular-nums">{employee.phone || "—"}</dd>
            <dt className="text-muted-foreground">
              {ar ? "الرقم القومي" : "National ID"}
            </dt>
            <dd className="tabular-nums">{employee.nationalId || "—"}</dd>
            {seesPay && (
              <>
                <dt className="text-muted-foreground">
                  {ar ? "الراتب الأساسي" : "Base salary"}
                </dt>
                <dd className="tabular-nums">{money(employee.baseSalary)}</dd>
                <dt className="text-muted-foreground">
                  {ar ? "بدل السكن" : "Housing"}
                </dt>
                <dd className="tabular-nums">
                  {money(employee.housingAllowance)}
                </dd>
                <dt className="text-muted-foreground">
                  {ar ? "بدل الانتقال" : "Transport"}
                </dt>
                <dd className="tabular-nums">
                  {money(employee.transportAllowance)}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">
              {ar ? "رصيد الإجازة" : "Annual leave"}
            </dt>
            <dd className="tabular-nums">
              {detail.leaveBalance
                ? ar
                  ? `${detail.leaveBalance.remaining} من ${detail.leaveBalance.entitlement} (استُخدم ${detail.leaveBalance.taken}${
                      detail.leaveBalance.pending
                        ? `، معلّق ${detail.leaveBalance.pending}`
                        : ""
                    })`
                  : `${detail.leaveBalance.remaining} of ${detail.leaveBalance.entitlement} (${detail.leaveBalance.taken} taken${
                      detail.leaveBalance.pending
                        ? `, ${detail.leaveBalance.pending} pending`
                        : ""
                    })`
                : employee.annualLeaveDays}
            </dd>
          </dl>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">
              {ar ? "المستندات" : "Documents"}
            </h3>
            {can("hr", "edit") && (
              <div className="flex flex-wrap gap-2">
                {DOCUMENT_KINDS.map((kind) => (
                  <label
                    key={kind.key}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                  >
                    {ar ? kind.ar : kind.en}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file)
                          uploadDocument.mutate({ kind: kind.key, file });
                        event.target.value = "";
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
          {(documentsQuery.data?.data ?? []).length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">
              {ar
                ? "لا مستندات بعد. صورة شخصية وبطاقة أمام وخلف وعقد وشهادات."
                : "No documents yet. Photo, ID card front and back, contract, certificates."}
            </p>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-2 text-start">{ar ? "النوع" : "Kind"}</th>
                  <th className="p-2 text-start">{ar ? "الملف" : "File"}</th>
                  <th className="p-2 text-start">{ar ? "الحجم" : "Size"}</th>
                  <th className="p-2 text-start">{ar ? "رفعه" : "Filed by"}</th>
                  <th className="p-2 text-start" />
                </tr>
              </thead>
              <tbody>
                {(documentsQuery.data?.data ?? []).map((doc) => (
                  <tr key={doc.id} className="border-t border-border">
                    <td className="p-2">
                      {ar
                        ? (DOCUMENT_KINDS.find((k) => k.key === doc.kind)?.ar ??
                          doc.kind)
                        : (DOCUMENT_KINDS.find((k) => k.key === doc.kind)?.en ??
                          doc.kind)}
                    </td>
                    <td className="p-2">{doc.fileName}</td>
                    <td className="p-2 tabular-nums">
                      {Math.max(1, Math.round(doc.byteSize / 1024))} KB
                    </td>
                    <td className="p-2">{doc.uploadedByName || "—"}</td>
                    <td className="p-2 text-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openDocument(doc.id)}
                      >
                        {ar ? "فتح" : "Open"}
                      </Button>
                      {can("hr", "edit") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteDocument.mutate(doc.id)}
                        >
                          {ar ? "حذف" : "Remove"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="self-start rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">
            {ar ? "البيانات الشخصية والرسمية" : "Personnel file"}
          </h3>
          <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
            {[
              [ar ? "تاريخ الميلاد" : "Date of birth", employee.birthDate],
              [ar ? "النوع" : "Gender", employee.gender],
              [ar ? "الجنسية" : "Nationality", employee.nationality],
              [
                ar ? "الحالة الاجتماعية" : "Marital status",
                employee.maritalStatus,
              ],
              [ar ? "انتهاء البطاقة" : "ID expiry", employee.nationalIdExpiry],
              [ar ? "هاتف إضافي" : "Second phone", employee.phoneSecondary],
              [ar ? "بريد شخصي" : "Personal email", employee.personalEmail],
              [
                ar ? "جهة الاتصال للطوارئ" : "Emergency contact",
                employee.emergencyContactName,
              ],
              [
                ar ? "هاتف الطوارئ" : "Emergency phone",
                employee.emergencyContactPhone,
              ],
              [
                ar ? "بداية العقد" : "Contract start",
                employee.contractStartDate,
              ],
              [ar ? "نهاية العقد" : "Contract end", employee.contractEndDate],
              [ar ? "تصريح العمل" : "Work permit", employee.workPermitNumber],
              [
                ar ? "انتهاء تصريح العمل" : "Work permit expiry",
                employee.workPermitExpiry,
              ],
              [ar ? "رقم الإقامة" : "Residency no.", employee.residencyNumber],
              [
                ar ? "انتهاء الإقامة" : "Residency expiry",
                employee.residencyExpiry,
              ],
              [ar ? "البنك" : "Bank", employee.bankName],
              [
                ar ? "رقم الحساب" : "Account number",
                employee.bankAccountNumber,
              ],
              ["IBAN", employee.bankIban],
            ]
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div
                  key={String(label)}
                  className="flex flex-col gap-0.5 border-b border-border/40 pb-1.5"
                >
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="tabular-nums">{String(value)}</dd>
                </div>
              ))}
          </dl>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card p-4">
        <div>
          <h3 className="mb-3 text-sm font-semibold">
            {ar ? "عقد جديد" : "New contract"}
          </h3>
          {can("hr", "create") ? (
            <div className="grid gap-2">
              <Label>{ar ? "رقم العقد" : "Contract no."}</Label>
              <Input
                value={contract.contractNo}
                onChange={(e) =>
                  setContract({ ...contract, contractNo: e.target.value })
                }
              />
              <Label>{ar ? "تاريخ البداية" : "Start date"}</Label>
              <Input
                type="date"
                value={contract.startDate}
                onChange={(e) =>
                  setContract({ ...contract, startDate: e.target.value })
                }
              />
              {seesPay && (
                <>
                  <Label>{ar ? "الراتب الأساسي" : "Basic salary"}</Label>
                  <Input
                    type="number"
                    value={contract.basicSalary}
                    onChange={(e) =>
                      setContract({ ...contract, basicSalary: e.target.value })
                    }
                  />
                </>
              )}
              <Button
                size="sm"
                className="mt-2"
                onClick={() => contractMutation.mutate()}
                disabled={!contract.contractNo || contractMutation.isPending}
              >
                {ar ? "إضافة العقد" : "Add contract"}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {ar ? "لا تملك صلاحية إضافة عقود." : "You cannot add contracts."}
            </p>
          )}
        </div>
      </section>

      <TableShell isEmpty={detail.contracts.length === 0}>
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start">{ar ? "العقد" : "Contract"}</th>
              <th className="p-3 text-start w-32">
                {ar ? "البداية" : "Start"}
              </th>
              <th className="p-3 text-start w-32">{ar ? "النهاية" : "End"}</th>
              {seesPay && (
                <th className="p-3 text-start w-32">
                  {ar ? "الأساسي" : "Basic"}
                </th>
              )}
              <th className="p-3 text-start w-28">
                {ar ? "الحالة" : "Status"}
              </th>
            </tr>
          </thead>
          <tbody>
            {detail.contracts.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="p-3 font-mono text-[12px]">{row.contractNo}</td>
                <td className="p-3 tabular-nums">
                  {formatDate(row.startDate)}
                </td>
                <td className="p-3 tabular-nums">
                  {row.endDate ? formatDate(row.endDate) : "—"}
                </td>
                {seesPay && (
                  <td className="p-3 tabular-nums">{money(row.basicSalary)}</td>
                )}
                <td className="p-3">
                  <StatusChip
                    status={row.status}
                    label={
                      ar
                        ? (CONTRACT_STATUS[row.status]?.ar ?? row.status)
                        : (CONTRACT_STATUS[row.status]?.en ?? row.status)
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">
            {ar ? "طلب إجازة" : "Request leave"}
          </h3>
          {can("hr", "create") && (
            <div className="grid gap-2">
              <select
                value={leave.leaveType}
                onChange={(e) =>
                  setLeave({ ...leave, leaveType: e.target.value })
                }
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                {Object.entries(LEAVE_TYPE).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={leave.startDate}
                  onChange={(e) =>
                    setLeave({ ...leave, startDate: e.target.value })
                  }
                />
                <Input
                  type="date"
                  value={leave.endDate}
                  onChange={(e) =>
                    setLeave({ ...leave, endDate: e.target.value })
                  }
                />
              </div>
              <Button
                size="sm"
                onClick={() => leaveMutation.mutate()}
                disabled={leaveMutation.isPending}
              >
                {ar ? "تسجيل الطلب" : "Request"}
              </Button>
            </div>
          )}
          <ul className="mt-3 space-y-2 text-sm">
            {detail.leave.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-2 border-t pt-2"
              >
                <span>
                  {ar
                    ? LEAVE_TYPE[row.leaveType]?.ar
                    : LEAVE_TYPE[row.leaveType]?.en}{" "}
                  · {row.startDate} → {row.endDate} ({row.days})
                </span>
                <span className="flex items-center gap-2">
                  <StatusChip
                    status={row.status}
                    label={
                      ar
                        ? (LEAVE_STATUS[row.status]?.ar ?? row.status)
                        : (LEAVE_STATUS[row.status]?.en ?? row.status)
                    }
                  />
                  {row.status === "pending" && can("hr", "approve") && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          decideMutation.mutate({
                            id: row.id,
                            decision: "approved",
                          })
                        }
                      >
                        {ar ? "اعتماد" : "Approve"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          decideMutation.mutate({
                            id: row.id,
                            decision: "rejected",
                          })
                        }
                      >
                        {ar ? "رفض" : "Reject"}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">
            {ar ? "آخر أيام الحضور" : "Recent attendance"}
          </h3>
          <ul className="space-y-1 text-sm">
            {detail.attendance.slice(0, 10).map((row) => (
              <li key={row.id} className="flex justify-between border-t pt-1">
                <span className="tabular-nums">{formatDate(row.workDate)}</span>
                <span>
                  {ar
                    ? (ATTENDANCE_STATUS[row.status]?.ar ?? row.status)
                    : (ATTENDANCE_STATUS[row.status]?.en ?? row.status)}
                  {row.checkIn ? ` · ${row.checkIn}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {seesPay && (
            <>
              <h3 className="mb-2 mt-4 text-sm font-semibold">
                {ar ? "كشوف الرواتب" : "Payroll"}
              </h3>
              <ul className="space-y-1 text-sm">
                {detail.payroll.map((row) => (
                  <li
                    key={row.id}
                    className="flex justify-between border-t pt-1"
                  >
                    <span className="tabular-nums">{row.period}</span>
                    <span className="tabular-nums">{money(row.net)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
