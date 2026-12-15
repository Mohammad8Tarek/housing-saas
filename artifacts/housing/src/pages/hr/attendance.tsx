/**
 * HR · Attendance.
 *
 * One day at a time, the whole staff on one screen, because that is how a
 * supervisor actually marks it: pick the date, set each person, save once. A
 * saved day is an upsert, so correcting an entry never creates a second row.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import {
  ATTENDANCE_STATUS,
  apiGet,
  apiSend,
  useActivePropertyId,
} from "./shared";

type Row = {
  employeeId: number;
  code: string;
  fullNameAr: string;
  jobTitleAr: string;
  departmentNameAr: string | null;
  employeeStatus: string;
  attendanceId: number | null;
  status: string | null;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number | null;
  overtimeMinutes: number | null;
  notes: string | null;
};

type Draft = Record<
  number,
  { status: string; checkIn: string; checkOut: string }
>;

export default function HrAttendancePage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const { can } = usePermission();

  const [workDate, setWorkDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [draft, setDraft] = useState<Draft>({});

  const attendanceQuery = useQuery({
    queryKey: ["hr", "attendance", propertyId, workDate],
    queryFn: () =>
      apiGet<{ success: boolean; data: { workDate: string; rows: Row[] } }>(
        `/api/hr/attendance?date=${workDate}`,
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  const rows = attendanceQuery.data?.data.rows ?? [];

  useEffect(() => {
    const next: Draft = {};
    for (const row of rows) {
      next[row.employeeId] = {
        status:
          row.status ??
          (row.employeeStatus === "on_leave" ? "leave" : "present"),
        checkIn: row.checkIn ?? "",
        checkOut: row.checkOut ?? "",
      };
    }
    setDraft(next);
  }, [attendanceQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/hr/attendance",
        "POST",
        {
          workDate,
          rows: Object.entries(draft).map(([employeeId, value]) => ({
            employeeId: Number(employeeId),
            ...value,
          })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل الحضور" : "Attendance saved");
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const update = (employeeId: number, patch: Partial<Draft[number]>) =>
    setDraft((current) => ({
      ...current,
      [employeeId]: { ...current[employeeId], ...patch },
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={ar ? "الحضور والانصراف" : "Attendance"}
        description={
          ar
            ? "سجّل حضور اليوم لكل الموظفين مرة واحدة."
            : "Mark the whole staff for one day, then save once."
        }
        actions={
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="w-40"
            />
            {can("hr", "edit") && (
              <Button
                size="sm"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending || rows.length === 0}
              >
                <Save className="me-2 h-4 w-4" />
                {ar ? "حفظ اليوم" : "Save day"}
              </Button>
            )}
          </div>
        }
      />

      <TableShell
        loading={attendanceQuery.isLoading}
        isEmpty={rows.length === 0}
        empty={
          <EmptyState
            icon={CalendarCheck}
            title={ar ? "لا يوجد موظفون نشطون" : "No active employees"}
            description={
              ar
                ? "أضف الموظفين أولاً ليظهروا في كشف الحضور."
                : "Add employees first and they will appear here."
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
              <th className="p-3 text-start w-32">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "حضور" : "Check in"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "انصراف" : "Check out"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.employeeId}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{row.code}</td>
                <td className="p-3 font-medium">{row.fullNameAr}</td>
                <td className="p-3 text-sm">{row.departmentNameAr ?? "—"}</td>
                <td className="p-3">
                  <select
                    value={draft[row.employeeId]?.status ?? "present"}
                    onChange={(e) =>
                      update(row.employeeId, { status: e.target.value })
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                  >
                    {Object.entries(ATTENDANCE_STATUS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {ar ? label.ar : label.en}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-3">
                  <Input
                    type="time"
                    value={draft[row.employeeId]?.checkIn ?? ""}
                    onChange={(e) =>
                      update(row.employeeId, { checkIn: e.target.value })
                    }
                    className="h-8 w-28"
                  />
                </td>
                <td className="p-3">
                  <Input
                    type="time"
                    value={draft[row.employeeId]?.checkOut ?? ""}
                    onChange={(e) =>
                      update(row.employeeId, { checkOut: e.target.value })
                    }
                    className="h-8 w-28"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}
