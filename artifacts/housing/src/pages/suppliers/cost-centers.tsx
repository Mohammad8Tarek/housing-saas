/**
 * Suppliers · Cost centres.
 *
 * The dimension every purchase request, order and supplier can point at, so
 * spend can be read per centre (maintenance, housekeeping, admin …) without
 * changing the shape of the data later.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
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

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");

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
        queryKey: ["/api/suppliers/cost-centers"],
      });
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "تعذر الحفظ" : "Failed to save")),
  });

  const rows = costCenters.data?.data ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={ar ? "مراكز التكلفة" : "Cost Centres"}
        subtitle={
          ar
            ? "البعد الذي تُنسب إليه الطلبات والأوامر، فيمكن قراءة المصروف لكل مركز."
            : "The dimension requests and orders are charged to, so spend reads per centre."
        }
        actions={
          can("suppliers", "create") && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4 me-2" />
              {ar ? "مركز جديد" : "New centre"}
            </Button>
          )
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
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-32">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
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
    </div>
  );
}
