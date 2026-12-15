/**
 * Inventory · Stores.
 *
 * A hotel does not have one store: it has the main store, the housekeeping
 * store, the engineering workshop, the F&B store. Each is a location the ledger
 * posts against, which is what makes "how much linen is in housekeeping" a
 * question with an answer.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";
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
  apiGet,
  apiSend,
  LOCATION_KINDS,
  useActivePropertyId,
  type StoreLocation,
} from "./shared";

export default function StoreLocationsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [kind, setKind] = useState("main");
  const [department, setDepartment] = useState("");
  const [notes, setNotes] = useState("");

  const locations = useQuery({
    queryKey: ["/api/inventory/locations", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreLocation[] }>(
        "/api/inventory/locations",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 30_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/inventory/locations",
        "POST",
        {
          code: code.trim(),
          name: name.trim(),
          nameAr: nameAr.trim(),
          kind,
          department: department.trim(),
          notes: notes.trim(),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إنشاء المخزن" : "Store created");
      setCreating(false);
      setCode("");
      setName("");
      setNameAr("");
      setKind("main");
      setDepartment("");
      setNotes("");
      queryClient.invalidateQueries({
        queryKey: ["/api/inventory/locations"],
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rows = locations.data?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {ar ? "المخازن" : "Stores"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {ar
              ? "كل مخزن في الفندق: الرئيسي، النظافة، الصيانة، الأغذية والمشروبات."
              : "Every store in the property: main, housekeeping, engineering, F&B."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => locations.refetch()}
            disabled={locations.isFetching}
          >
            <RefreshCw className="w-4 h-4 me-2" />
            {ar ? "تحديث" : "Refresh"}
          </Button>
          {can("inventory", "create") && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="w-4 h-4 me-2" />
              {ar ? "مخزن جديد" : "New store"}
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-x-auto">
        {locations.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={4} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {ar ? "لا توجد مخازن بعد." : "No stores yet."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="text-start px-4 py-2">
                  {ar ? "الكود" : "Code"}
                </th>
                <th className="text-start px-4 py-2">
                  {ar ? "المخزن" : "Store"}
                </th>
                <th className="text-start px-4 py-2">
                  {ar ? "النوع" : "Kind"}
                </th>
                <th className="text-start px-4 py-2">
                  {ar ? "الإدارة" : "Department"}
                </th>
                <th className="text-start px-4 py-2">
                  {ar ? "الحالة" : "Status"}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">{row.code}</td>
                  <td className="px-4 py-2 font-medium">
                    {ar && row.nameAr ? row.nameAr : row.name}
                  </td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">
                    {row.kind}
                  </td>
                  <td className="px-4 py-2 text-xs">{row.department || "-"}</td>
                  <td className="px-4 py-2 text-xs">{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? "مخزن جديد" : "New store"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "المخزن هو المكان الذي تُسجَّل عليه الحركة."
                : "A store is a location the ledger posts against."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            <div>
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {LOCATION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الإدارة" : "Department"}</Label>
              <Input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreating(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => create.mutate()}
              disabled={create.isPending || !code.trim() || !name.trim()}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
