/**
 * HR · Departments.
 *
 * The cost centres the staff sit in. Headcount comes from the employees table,
 * so the number here is always the live one rather than a field someone forgets
 * to update. A department with employees cannot be deleted.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import {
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

  const [open, setOpen] = useState(false);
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

  const createMutation = useMutation({
    mutationFn: () => apiSend("/api/hr/departments", "POST", form, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تمت إضافة الإدارة" : "Department added");
      setOpen(false);
      setForm({ code: "", nameAr: "", nameEn: "", costCenter: "" });
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={ar ? "الإدارات" : "Departments"}
        description={
          ar
            ? "الإدارات ومراكز التكلفة وعدد العاملين في كل إدارة."
            : "Departments, cost centres and the headcount in each one."
        }
        actions={
          can("hr", "create") ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="me-2 h-4 w-4" />
              {ar ? "إدارة جديدة" : "New department"}
            </Button>
          ) : null
        }
      />

      <TableShell
        loading={departmentsQuery.isLoading}
        isEmpty={departments.length === 0}
        empty={
          <EmptyState
            icon={Building2}
            title={ar ? "لا توجد إدارات" : "No departments yet"}
            description={
              ar
                ? "أضف الإدارات أولاً لتربط كل موظف بإدارته."
                : "Add departments first so every employee can be attached to one."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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
            </tr>
          </thead>
          <tbody>
            {departments.map((department) => (
              <tr
                key={department.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{department.code}</td>
                <td className="p-3 font-medium">
                  {ar
                    ? department.nameAr
                    : department.nameEn || department.nameAr}
                </td>
                <td className="p-3 text-sm">{department.costCenter || "—"}</td>
                <td className="p-3 text-sm tabular-nums">
                  {department.headcount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ar ? "إدارة جديدة" : "New department"}</DialogTitle>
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
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
