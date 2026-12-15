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
import { TableSkeleton } from "@/components/ui/page-states";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import {
  apiSend,
  StatusBadge,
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            {ar ? "مراكز التكلفة" : "Cost Centres"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {ar
              ? "البعد الذي تُنسب إليه الطلبات والأوامر، فيمكن قراءة المصروف لكل مركز."
              : "The dimension requests and orders are charged to, so spend reads per centre."}
          </p>
        </div>
        {can("suppliers", "create") && (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4 me-2" />
            {ar ? "مركز جديد" : "New centre"}
          </Button>
        )}
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        {costCenters.isLoading ? (
          <TableSkeleton rows={4} />
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {ar ? "لا توجد مراكز تكلفة بعد." : "No cost centres yet."}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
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
                <tr key={cc.id} className="border-t">
                  <td className="p-3 font-mono text-xs">{cc.code}</td>
                  <td className="p-3">
                    {ar && cc.nameAr ? cc.nameAr : cc.name}
                  </td>
                  <td className="p-3">
                    <StatusBadge status={cc.status} ar={ar} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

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
