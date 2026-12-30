/**
 * HR · Leave requests.
 *
 * Every request in one list, because leave is a staffing fact before it is a
 * personnel one: the person who approves it needs to see who is out next week
 * without opening each employee's file. The employee page can raise a request
 * and decide one; this screen is where they are all visible.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import { showApiError } from "@/lib/api-error";
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, useActivePropertyId } from "./shared";

type LeaveRow = {
  id: number;
  employeeId: number;
  employeeNameAr: string | null;
  employeeCode: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number | string;
  reason: string | null;
  status: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
};

const STATUS_LABELS: Record<string, { ar: string; en: string }> = {
  pending: { ar: "قيد الانتظار", en: "Pending" },
  approved: { ar: "موافق عليها", en: "Approved" },
  rejected: { ar: "مرفوضة", en: "Rejected" },
};

export default function HrLeavePage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty();
  const queryClient = useQueryClient();
  const { can } = usePermission();
  const canDecide = can("hr", "approve");

  const [status, setStatus] = useState<string>("pending");

  const leave = useQuery({
    queryKey: ["/api/hr/leave", propertyId, status],
    queryFn: () =>
      apiGet<{ success: boolean; data: LeaveRow[] }>(
        `/api/hr/leave${status === "all" ? "" : `?status=${status}`}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 15_000,
    retry: false,
  });

  const rows = leave.data?.data ?? [];

  const decide = useMutation({
    mutationFn: (input: { id: number; decision: "approved" | "rejected" }) =>
      apiSend(
        `/api/hr/leave/${input.id}/decide`,
        "POST",
        {
          decision: input.decision,
        },
        propertyId,
      ),
    onSuccess: (_res, input) => {
      toast.success(
        input.decision === "approved"
          ? ar
            ? "تمت الموافقة على الطلب"
            : "Request approved"
          : ar
            ? "تم رفض الطلب"
            : "Request rejected",
      );
      queryClient.invalidateQueries({ queryKey: ["/api/hr/leave"] });
    },
    onError: (error) =>
      showApiError(error, ar ? "تعذّر تسجيل القرار" : "Could not record it"),
  });

  if (!propertyId) {
    return (
      <div className="p-4 md:p-6">
        <EmptyState
          title={ar ? "اختر فندقاً أولاً" : "Choose a hotel first"}
          description={
            ar
              ? "طلبات الإجازة تُقرأ داخل فندق واحد."
              : "Leave requests are read inside one hotel."
          }
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      <PageHeader
        breadcrumb={ar ? "الموارد البشرية › الإجازات" : "People › Leave"}
        title={ar ? "طلبات الإجازة" : "Leave requests"}
        subtitle={
          ar
            ? "من هو خارج العمل ومتى، وكل طلب ينتظر قراراً."
            : "Who is out and when, and every request waiting on a decision."
        }
        actions={
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
            {[
              { key: "pending", ar: "قيد الانتظار", en: "Pending" },
              { key: "approved", ar: "موافق عليها", en: "Approved" },
              { key: "rejected", ar: "مرفوضة", en: "Rejected" },
              { key: "all", ar: "الكل", en: "All" },
            ].map((option) => (
              <Button
                key={option.key}
                size="sm"
                variant={status === option.key ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs"
                onClick={() => setStatus(option.key)}
              >
                {ar ? option.ar : option.en}
              </Button>
            ))}
          </div>
        }
      />

      <TableShell
        loading={leave.isLoading}
        isEmpty={rows.length === 0}
        empty={
          <EmptyState
            title={
              status === "pending"
                ? ar
                  ? "لا طلبات تنتظر قراراً"
                  : "Nothing waiting on a decision"
                : ar
                  ? "لا طلبات في هذه القائمة"
                  : "No requests in this list"
            }
            description={
              ar
                ? "تُرفع الطلبات من صفحة الموظف، وتظهر هنا للحسم."
                : "Requests are raised from the employee's page and land here for a decision."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start">{ar ? "الموظف" : "Employee"}</th>
              <th className="p-3 text-start w-32">{ar ? "النوع" : "Type"}</th>
              <th className="p-3 text-start w-40">{ar ? "من" : "From"}</th>
              <th className="p-3 text-start w-40">{ar ? "إلى" : "To"}</th>
              <th className="p-3 text-end w-20">{ar ? "أيام" : "Days"}</th>
              <th className="p-3 text-start w-32">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-end w-44" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="p-3">
                  <Link
                    href={`/${propertySlug || "all"}/hr/employees/${row.employeeId}`}
                    className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-4 hover:text-primary"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {row.employeeNameAr || (ar ? "بدون اسم" : "Unnamed")}
                  </Link>
                  {row.employeeCode && (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {row.employeeCode}
                    </span>
                  )}
                </td>
                <td className="p-3">{row.leaveType}</td>
                <td className="p-3 tabular-nums">
                  {formatDate(row.startDate)}
                </td>
                <td className="p-3 tabular-nums">{formatDate(row.endDate)}</td>
                <td className="p-3 text-end tabular-nums">{row.days}</td>
                <td className="p-3">
                  <StatusChip
                    status={row.status}
                    label={
                      ar
                        ? (STATUS_LABELS[row.status]?.ar ?? row.status)
                        : (STATUS_LABELS[row.status]?.en ?? row.status)
                    }
                  />
                </td>
                <td className="p-3 text-end">
                  {canDecide && row.status === "pending" && (
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({ id: row.id, decision: "approved" })
                        }
                      >
                        <Check className="me-1 h-3.5 w-3.5" />
                        {ar ? "موافقة" : "Approve"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({ id: row.id, decision: "rejected" })
                        }
                      >
                        <X className="me-1 h-3.5 w-3.5" />
                        {ar ? "رفض" : "Reject"}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}
