import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { customFetch } from "@workspace/api-client-react";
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
import { selectClass, type TabProps } from "../statements/parts";
import { KINDS, type Client } from "./shared";

type TextKey =
  | "code"
  | "nameAr"
  | "nameEn"
  | "taxId"
  | "contactName"
  | "phone"
  | "email"
  | "address"
  | "notes";

const FIELDS: { key: TextKey; ar: string; en: string; wide?: boolean }[] = [
  { key: "nameAr", ar: "الاسم بالعربي", en: "Name (Arabic)" },
  { key: "nameEn", ar: "الاسم بالإنجليزي", en: "Name (English)" },
  { key: "taxId", ar: "الرقم الضريبي", en: "Tax number" },
  { key: "contactName", ar: "المسؤول", en: "Contact" },
  { key: "phone", ar: "الهاتف", en: "Phone" },
  { key: "email", ar: "البريد الإلكتروني", en: "Email" },
  { key: "address", ar: "العنوان", en: "Address", wide: true },
  { key: "notes", ar: "ملاحظات", en: "Notes", wide: true },
];

/** Opens an account, or edits the one it is given. */
export function AccountForm({
  ar,
  propertyId,
  client,
  onClose,
}: TabProps & { client: Client | null; onClose: () => void }) {
  const [form, setForm] = useState({
    code: client?.code ?? "",
    nameAr: client?.nameAr ?? "",
    nameEn: client?.nameEn ?? "",
    taxId: client?.taxId ?? "",
    contactName: client?.contactName ?? "",
    phone: client?.phone ?? "",
    email: client?.email ?? "",
    address: client?.address ?? "",
    notes: client?.notes ?? "",
    kind: client?.kind ?? "company",
    status: client?.status ?? "active",
    creditLimit: client?.creditLimit ?? "",
    paymentDays: String(client?.paymentDays ?? 30),
  });
  const set = (patch: Partial<typeof form>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  const save = useMutation({
    mutationFn: () =>
      customFetch(
        `/api/client-accounts${client ? `/${client.id}` : ""}?propertyId=${propertyId}`,
        {
          method: client ? "PUT" : "POST",
          body: JSON.stringify({
            ...form,
            creditLimit:
              form.creditLimit === "" ? null : Number(form.creditLimit),
            paymentDays: Number(form.paymentDays),
          }),
        },
      ),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ الحساب" : "Account saved");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {client
              ? ar
                ? "تعديل حساب شركة"
                : "Edit company account"
              : ar
                ? "حساب شركة جديد"
                : "New company account"}
          </DialogTitle>
          <DialogDescription>
            {ar
              ? "الشركات والوكلاء اللي بيدفعوا حساب نزلائهم بعد المغادرة."
              : "Companies and agents that pay for their guests after they leave."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div>
            <Label htmlFor="client-code">{ar ? "الكود" : "Code"}</Label>
            <Input
              id="client-code"
              dir="ltr"
              required
              maxLength={30}
              value={form.code}
              onChange={(e) => set({ code: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="client-kind">{ar ? "النوع" : "Type"}</Label>
            <select
              id="client-kind"
              className={`${selectClass} w-full`}
              value={form.kind}
              onChange={(e) => set({ kind: e.target.value as Client["kind"] })}
            >
              {Object.entries(KINDS).map(([key, label]) => (
                <option key={key} value={key}>
                  {ar ? label.ar : label.en}
                </option>
              ))}
            </select>
          </div>
          {FIELDS.map((field) => (
            <div key={field.key} className={field.wide ? "md:col-span-2" : ""}>
              <Label htmlFor={`client-${field.key}`}>
                {ar ? field.ar : field.en}
              </Label>
              <Input
                id={`client-${field.key}`}
                value={form[field.key]}
                onChange={(e) => set({ [field.key]: e.target.value })}
              />
            </div>
          ))}
          <div>
            <Label htmlFor="client-limit">
              {ar ? "حد الائتمان" : "Credit limit"}
            </Label>
            <Input
              id="client-limit"
              type="number"
              min="0"
              step="0.01"
              placeholder={ar ? "بدون حد" : "No limit"}
              value={form.creditLimit}
              onChange={(e) => set({ creditLimit: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="client-days">
              {ar ? "مدة السداد بالأيام" : "Days to pay"}
            </Label>
            <Input
              id="client-days"
              type="number"
              min="0"
              max="365"
              required
              value={form.paymentDays}
              onChange={(e) => set({ paymentDays: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="client-status">{ar ? "الحالة" : "Status"}</Label>
            <select
              id="client-status"
              className={`${selectClass} w-full`}
              value={form.status}
              onChange={(e) =>
                set({ status: e.target.value as Client["status"] })
              }
            >
              <option value="active">{ar ? "نشط" : "Active"}</option>
              <option value="inactive">{ar ? "موقوف" : "Inactive"}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
