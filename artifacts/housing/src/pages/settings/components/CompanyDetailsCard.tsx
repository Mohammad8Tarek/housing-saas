import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermission } from "@/hooks/use-permission";
import { companyKey, useCompany, type Company } from "@/lib/company";

type Field = {
  key: Exclude<keyof Company, "yearEndMonth" | "hotelName" | "logo">;
  ar: string;
  en: string;
  dir?: "rtl" | "ltr";
};

const FIELDS: Field[] = [
  {
    key: "legalNameAr",
    ar: "اسم الشركة بالعربي",
    en: "Company name (Arabic)",
    dir: "rtl",
  },
  {
    key: "legalNameEn",
    ar: "اسم الشركة بالإنجليزي",
    en: "Company name (English)",
    dir: "ltr",
  },
  { key: "taxId", ar: "الرقم الضريبي", en: "Tax number", dir: "ltr" },
  {
    key: "commercialRegister",
    ar: "السجل التجاري",
    en: "Commercial register",
    dir: "ltr",
  },
  {
    key: "addressAr",
    ar: "العنوان بالعربي",
    en: "Address (Arabic)",
    dir: "rtl",
  },
  {
    key: "addressEn",
    ar: "العنوان بالإنجليزي",
    en: "Address (English)",
    dir: "ltr",
  },
  { key: "phone", ar: "الهاتف", en: "Phone", dir: "ltr" },
  { key: "email", ar: "البريد الإلكتروني", en: "Email", dir: "ltr" },
  {
    key: "footerAr",
    ar: "سطر آخر المستند بالعربي",
    en: "Footer line (Arabic)",
    dir: "rtl",
  },
  {
    key: "footerEn",
    ar: "سطر آخر المستند بالإنجليزي",
    en: "Footer line (English)",
    dir: "ltr",
  },
];

const monthName = (month: number, ar: boolean) =>
  new Date(Date.UTC(2026, month - 1, 1)).toLocaleDateString(
    ar ? "ar-EG" : "en-US",
    { month: "long", timeZone: "UTC" },
  );

/** What the hotel's printed documents say about the company behind them. */
export function CompanyDetailsCard({
  ar,
  propertyId,
}: {
  ar: boolean;
  propertyId: number | undefined;
}) {
  const { can } = usePermission();
  const canEdit = can("settings", "edit");
  const client = useQueryClient();
  const company = useCompany(propertyId);
  const [form, setForm] = useState<Company | null>(null);

  useEffect(() => {
    setForm(company.data ?? null);
  }, [company.data]);

  const save = useMutation({
    mutationFn: () => {
      const { hotelName: _name, logo: _logo, ...body } = form!;
      return customFetch(`/api/settings/company?propertyId=${propertyId}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      toast.success(ar ? "تم حفظ بيانات الشركة" : "Company details saved");
      void client.invalidateQueries({ queryKey: companyKey(propertyId) });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" />
          {ar ? "بيانات الشركة على المستندات" : "Company details on documents"}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {ar
            ? "تظهر على فاتورة النزيل وشيك المطعم وأمر الشراء والقيد وقسيمة الراتب."
            : "Shown on guest bills, restaurant checks, purchase orders, journal entries and payslips."}
        </p>
      </CardHeader>
      <CardContent>
        {company.isError ? (
          <p className="text-sm text-status-rejected-text">
            {(company.error as Error).message}
          </p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            <fieldset
              disabled={!canEdit || !form}
              className="grid grid-cols-1 gap-4 md:grid-cols-2"
            >
              {FIELDS.map((field) => (
                <div key={field.key}>
                  <Label htmlFor={`company-${field.key}`}>
                    {ar ? field.ar : field.en}
                  </Label>
                  <Input
                    id={`company-${field.key}`}
                    dir={field.dir}
                    value={form?.[field.key] ?? ""}
                    onChange={(e) =>
                      setForm(
                        (prev) =>
                          prev && { ...prev, [field.key]: e.target.value },
                      )
                    }
                  />
                </div>
              ))}
              <div>
                <Label htmlFor="company-year-end">
                  {ar
                    ? "آخر شهر في السنة المالية"
                    : "Last month of the financial year"}
                </Label>
                <select
                  id="company-year-end"
                  value={form?.yearEndMonth ?? 12}
                  onChange={(e) =>
                    setForm(
                      (prev) =>
                        prev && {
                          ...prev,
                          yearEndMonth: Number(e.target.value),
                        },
                    )
                  }
                  className="block h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <option key={month} value={month}>
                      {monthName(month, ar)}
                    </option>
                  ))}
                </select>
              </div>
            </fieldset>
            {canEdit && (
              <div className="flex justify-end">
                <Button type="submit" disabled={!form || save.isPending}>
                  {ar ? "حفظ بيانات الشركة" : "Save company details"}
                </Button>
              </div>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
