/**
 * Suppliers · Directory.
 *
 * The supplier master for the property: who we buy from, what they supply, their
 * terms, and — optionally — the cost centre they are kept against. Procurement
 * reads this list when an approved request becomes a purchase order.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, RefreshCw, Search } from "lucide-react";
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
  StatusBadge,
  useActivePropertyId,
  useCostCenters,
  type Supplier,
} from "../procurement/shared";

const emptyForm = {
  code: "",
  name: "",
  nameAr: "",
  category: "general",
  contactName: "",
  phone: "",
  email: "",
  address: "",
  taxId: "",
  currency: "EGP",
  paymentTermsDays: "30",
  costCenterId: "",
  notes: "",
  status: "active",
};

type FormState = typeof emptyForm;

export default function SuppliersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>({ ...emptyForm });

  const suppliers = useQuery({
    queryKey: ["/api/suppliers/list", propertyId, search, status],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Supplier[];
        pagination: { total: number };
      }>(
        `/api/suppliers?limit=200&status=${status}&search=${encodeURIComponent(
          search,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const costCenters = useCostCenters(propertyId);

  const saveMutation = useMutation({
    mutationFn: () => {
      const body = {
        code: form.code,
        name: form.name,
        nameAr: form.nameAr || null,
        category: form.category,
        contactName: form.contactName || null,
        phone: form.phone || null,
        email: form.email || null,
        address: form.address || null,
        taxId: form.taxId || null,
        currency: form.currency || "EGP",
        paymentTermsDays: Number(form.paymentTermsDays || 0),
        costCenterId: form.costCenterId ? Number(form.costCenterId) : null,
        notes: form.notes || null,
        status: form.status,
      };
      return editingId
        ? apiSend(`/api/suppliers/${editingId}`, "PATCH", body, propertyId)
        : apiSend("/api/suppliers", "POST", body, propertyId);
    },
    onSuccess: () => {
      toast.success(ar ? "تم الحفظ" : "Saved");
      setDialogOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setDialogOpen(true);
  };

  const openEdit = (supplier: Supplier) => {
    setEditingId(supplier.id);
    setForm({
      code: supplier.code,
      name: supplier.name,
      nameAr: supplier.nameAr ?? "",
      category: supplier.category,
      contactName: supplier.contactName ?? "",
      phone: supplier.phone ?? "",
      email: supplier.email ?? "",
      address: "",
      taxId: "",
      currency: supplier.currency ?? "EGP",
      paymentTermsDays: String(supplier.paymentTermsDays ?? 30),
      costCenterId: supplier.costCenterId ? String(supplier.costCenterId) : "",
      notes: supplier.notes ?? "",
      status: supplier.status,
    });
    setDialogOpen(true);
  };

  const rows = suppliers.data?.data ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            {ar ? "دليل الموردين" : "Supplier Directory"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {ar
              ? "من نشتري منهم، وشروطهم، ومركز التكلفة المرتبط بكل مورد."
              : "Who we buy from, their terms, and the cost centre each one is kept against."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] })
            }
          >
            <RefreshCw className="h-4 w-4 me-2" />
            {ar ? "تحديث" : "Refresh"}
          </Button>
          {can("suppliers", "create") && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4 me-2" />
              {ar ? "مورد جديد" : "New supplier"}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={ar ? "ابحث بالاسم أو الكود" : "Search name or code"}
            className="ps-9 w-64"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="all">{ar ? "الكل" : "All"}</option>
          <option value="active">{ar ? "نشط" : "Active"}</option>
          <option value="inactive">{ar ? "موقوف" : "Inactive"}</option>
        </select>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        {suppliers.isLoading ? (
          <TableSkeleton rows={6} />
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {ar ? "لا يوجد موردون بعد." : "No suppliers yet."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-fixed">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3 text-start w-28">
                    {ar ? "الكود" : "Code"}
                  </th>
                  <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
                  <th className="p-3 text-start w-28">
                    {ar ? "التصنيف" : "Category"}
                  </th>
                  <th className="p-3 text-start w-36">
                    {ar ? "الاتصال" : "Contact"}
                  </th>
                  <th className="p-3 text-start w-32">
                    {ar ? "الشروط" : "Terms"}
                  </th>
                  <th className="p-3 text-start w-32">
                    {ar ? "مركز التكلفة" : "Cost centre"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "الحالة" : "Status"}
                  </th>
                  <th className="p-3 w-16" />
                </tr>
              </thead>
              <tbody>
                {rows.map((supplier) => (
                  <tr key={supplier.id} className="border-t hover:bg-muted/20">
                    <td className="p-3 font-mono text-xs">{supplier.code}</td>
                    <td className="p-3 truncate">
                      {ar && supplier.nameAr ? supplier.nameAr : supplier.name}
                    </td>
                    <td className="p-3 truncate">{supplier.category}</td>
                    <td className="p-3 truncate text-xs">
                      {supplier.contactName || "—"}
                      {supplier.phone ? ` · ${supplier.phone}` : ""}
                    </td>
                    <td className="p-3 text-xs">
                      {supplier.paymentTermsDays} {ar ? "يوم" : "days"}
                    </td>
                    <td className="p-3 truncate text-xs">
                      {supplier.costCenterName || "—"}
                    </td>
                    <td className="p-3">
                      <StatusBadge status={supplier.status} ar={ar} />
                    </td>
                    <td className="p-3">
                      {can("suppliers", "edit") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEdit(supplier)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل مورد"
                  : "Edit supplier"
                : ar
                  ? "مورد جديد"
                  : "New supplier"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الكود والاسم إلزاميان. باقي البيانات اختيارية."
                : "Code and name are required; the rest is optional."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                disabled={!!editingId}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={form.nameAr}
                onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="general">{ar ? "عام" : "General"}</option>
                <option value="maintenance">
                  {ar ? "صيانة" : "Maintenance"}
                </option>
                <option value="housekeeping">
                  {ar ? "نظافة" : "Housekeeping"}
                </option>
                <option value="food">{ar ? "أغذية" : "Food"}</option>
                <option value="services">{ar ? "خدمات" : "Services"}</option>
                <option value="other">{ar ? "أخرى" : "Other"}</option>
              </select>
            </div>
            <div>
              <Label>{ar ? "مسؤول التواصل" : "Contact"}</Label>
              <Input
                value={form.contactName}
                onChange={(e) =>
                  setForm({ ...form, contactName: e.target.value })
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
              <Label>{ar ? "البريد" : "Email"}</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الرقم الضريبي" : "Tax ID"}</Label>
              <Input
                value={form.taxId}
                onChange={(e) => setForm({ ...form, taxId: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "مدة السداد (يوم)" : "Payment terms (days)"}</Label>
              <Input
                type="number"
                min="0"
                value={form.paymentTermsDays}
                onChange={(e) =>
                  setForm({ ...form, paymentTermsDays: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <select
                value={form.costCenterId}
                onChange={(e) =>
                  setForm({ ...form, costCenterId: e.target.value })
                }
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">{ar ? "بدون" : "None"}</option>
                {(costCenters.data?.data ?? []).map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {ar && cc.nameAr ? cc.nameAr : cc.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <Label>{ar ? "العنوان" : "Address"}</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div className="col-span-2">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={
                !form.code.trim() || !form.name.trim() || saveMutation.isPending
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
