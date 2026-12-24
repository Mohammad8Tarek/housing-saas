import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePermission } from "@/hooks/use-permission";
import { apiGet } from "./shared";

type Limit = { from: string; min: number | ""; max: number | "" };
type Band = {
  upTo: number | null;
  rate: number | "";
  lostAbove: number | null;
};
type Figure =
  | "daysInMonth"
  | "hoursPerDay"
  | "overtimeRate"
  | "insuranceRate"
  | "employerInsuranceRate"
  | "taxExemption"
  | "fundRate";
type Rules = Record<Figure, number | ""> & {
  fromAttendance: boolean;
  deductInsurance: boolean;
  deductTax: boolean;
  insuranceLimits: Limit[];
  taxBands: Band[];
};

/**
 * Egypt's figures as published for 2026, offered to fill the form and never
 * applied by themselves. Insurance: law 148 of 2019 with the wage limits
 * announced for 2026 and the 2027 step of the same schedule. Tax: law 7 of
 * 2024. The law also takes the lower bands away from yearly incomes above
 * 600,000; those limits are left for the accountant to enter.
 */
const EGYPT: Omit<
  Rules,
  "fromAttendance" | "daysInMonth" | "hoursPerDay" | "overtimeRate"
> = {
  deductInsurance: true,
  insuranceRate: 11,
  employerInsuranceRate: 18.75,
  insuranceLimits: [
    { from: "2026-01", min: 2700, max: 16700 },
    { from: "2027-01", min: 3200, max: 19300 },
  ],
  deductTax: true,
  taxExemption: 20000,
  taxBands: [
    { upTo: 40000, rate: 0, lostAbove: null },
    { upTo: 55000, rate: 10, lostAbove: null },
    { upTo: 70000, rate: 15, lostAbove: null },
    { upTo: 200000, rate: 20, lostAbove: null },
    { upTo: 400000, rate: 22.5, lostAbove: null },
    { upTo: 1200000, rate: 25, lostAbove: null },
    { upTo: null, rate: 27.5, lostAbove: null },
  ],
  fundRate: 0.05,
};

const asNumber = (value: string) => (value === "" ? "" : Number(value));

export function PayRulesDialog({
  ar,
  propertyId,
  onClose,
}: {
  ar: boolean;
  propertyId: number | undefined;
  onClose: () => void;
}) {
  const { can } = usePermission();
  const canEdit = can("hr", "approve_payroll");
  const saved = useQuery({
    queryKey: ["hr", "payroll", "rules", propertyId],
    queryFn: () => apiGet<{ data: Rules }>("/api/hr/payroll/rules", propertyId),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const [form, setForm] = useState<Rules | null>(null);
  useEffect(() => setForm(saved.data?.data ?? null), [saved.data]);
  const set = (patch: Partial<Rules>) =>
    setForm((prev) => prev && { ...prev, ...patch });

  const save = useMutation({
    mutationFn: () =>
      customFetch(`/api/hr/payroll/rules?propertyId=${propertyId}`, {
        method: "PUT",
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      toast.success(
        ar
          ? "تم حفظ القواعد، وبتتطبق على أي كشف جديد"
          : "Rules saved; they apply to every new run",
      );
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const figure = (key: Figure, label: string, step = "0.01") => (
    <div>
      <Label htmlFor={`rule-${key}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`rule-${key}`}
        type="number"
        min="0"
        step={step}
        required
        className="mt-1 h-9"
        value={form?.[key] ?? ""}
        onChange={(e) =>
          set({ [key]: asNumber(e.target.value) } as Partial<Rules>)
        }
      />
    </div>
  );
  const heading = (
    key: "fromAttendance" | "deductInsurance" | "deductTax",
    title: string,
    about: string,
  ) => (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={`rule-${key}`}>{title}</Label>
        <p className="text-xs text-muted-foreground">{about}</p>
      </div>
      <Switch
        id={`rule-${key}`}
        checked={form?.[key] ?? false}
        disabled={!canEdit}
        onCheckedChange={(on) => set({ [key]: on } as Partial<Rules>)}
      />
    </div>
  );
  const remove = (label: string, onClick: () => void) => (
    <Button type="button" size="sm" variant="ghost" onClick={onClick}>
      {label}
    </Button>
  );
  const setLimit = (index: number, patch: Partial<Limit>) =>
    set({
      insuranceLimits: form!.insuranceLimits.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    });
  const setBand = (index: number, patch: Partial<Band>) =>
    set({
      taxBands: form!.taxBands.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ar ? "قواعد المرتبات" : "Pay rules"}</DialogTitle>
          <DialogDescription>
            {ar
              ? "بتتطبق على الكشوف الجديدة بس. المسودة الموجودة احذفها وأنشئها تاني عشان تاخد القواعد."
              : "They apply to new runs only. Delete a draft and build it again to give it these rules."}
          </DialogDescription>
        </DialogHeader>
        {saved.isError && (
          <p className="text-sm text-status-rejected-text">
            {(saved.error as Error).message}
          </p>
        )}
        {form && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            <fieldset disabled={!canEdit} className="space-y-6">
              <section className="space-y-3">
                {heading(
                  "fromAttendance",
                  ar
                    ? "الغياب والتأخير والإضافي من الحضور"
                    : "Absence, lateness and overtime from attendance",
                  ar
                    ? "يوم الغياب والإجازة بدون راتب بيتخصموا، والإضافي بينحسب، واللي بدأ أو ساب في نص الشهر بياخد أيامه."
                    : "Absent days and unpaid leave are taken off, overtime is added, and whoever joined or left mid-month is paid for their days.",
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {figure(
                    "daysInMonth",
                    ar ? "أيام الشهر في الحساب" : "Days a month counts as",
                    "1",
                  )}
                  {figure(
                    "hoursPerDay",
                    ar ? "ساعات اليوم" : "Hours in a day",
                    "0.5",
                  )}
                  {figure(
                    "overtimeRate",
                    ar ? "ساعة الإضافي تساوي" : "An overtime hour is worth",
                  )}
                </div>
              </section>

              <section className="space-y-3 border-t border-border pt-4">
                {heading(
                  "deductInsurance",
                  ar ? "التأمينات الاجتماعية" : "Social insurance",
                  ar
                    ? "على أجر الاشتراك المكتوب في ملف المشترك، أو الراتب والبدلات لو فاضي، في حدود السنة."
                    : "On the insured wage in the member's file, or the pay when it is empty, within the year's limits.",
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {figure(
                    "insuranceRate",
                    ar ? "حصة المشترك %" : "Member's share %",
                  )}
                  {figure(
                    "employerInsuranceRate",
                    ar ? "حصة الشركة %" : "Employer's share %",
                  )}
                </div>
                {form.insuranceLimits.map((row, index) => (
                  <div key={index} className="flex flex-wrap items-end gap-2">
                    <Input
                      type="month"
                      required
                      className="h-9 w-40"
                      aria-label={ar ? "من شهر" : "From month"}
                      value={row.from}
                      onChange={(e) =>
                        setLimit(index, { from: e.target.value })
                      }
                    />
                    <Input
                      type="number"
                      min="0"
                      required
                      className="h-9 w-32"
                      aria-label={ar ? "أقل أجر" : "Lowest wage"}
                      placeholder={ar ? "أقل أجر" : "Lowest wage"}
                      value={row.min}
                      onChange={(e) =>
                        setLimit(index, { min: asNumber(e.target.value) })
                      }
                    />
                    <Input
                      type="number"
                      min="1"
                      required
                      className="h-9 w-32"
                      aria-label={ar ? "أعلى أجر" : "Highest wage"}
                      placeholder={ar ? "أعلى أجر" : "Highest wage"}
                      value={row.max}
                      onChange={(e) =>
                        setLimit(index, { max: asNumber(e.target.value) })
                      }
                    />
                    {remove(ar ? "حذف" : "Remove", () =>
                      set({
                        insuranceLimits: form.insuranceLimits.filter(
                          (_, i) => i !== index,
                        ),
                      }),
                    )}
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    set({
                      insuranceLimits: [
                        ...form.insuranceLimits,
                        { from: "", min: "", max: "" },
                      ],
                    })
                  }
                >
                  {ar ? "إضافة حدود سنة" : "Add a year's limits"}
                </Button>
              </section>

              <section className="space-y-3 border-t border-border pt-4">
                {heading(
                  "deductTax",
                  ar ? "ضريبة كسب العمل" : "Salary tax",
                  ar
                    ? "بعد خصم التأمينات والإعفاء، والشهر بينحسب كجزء من 12 من السنة."
                    : "After insurance and the exemption, each month taken as a twelfth of a year.",
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {figure(
                    "taxExemption",
                    ar ? "الإعفاء الشخصي في السنة" : "Yearly exemption",
                  )}
                  {figure(
                    "fundRate",
                    ar ? "صندوق الشهداء %" : "Martyrs' fund %",
                    "0.01",
                  )}
                </div>
                {form.taxBands.length > 0 && (
                  <table className="w-full text-[13px]">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        <th className="p-1 text-start">
                          {ar ? "الشريحة لحد" : "Band up to"}
                        </th>
                        <th className="p-1 text-start">
                          {ar ? "النسبة %" : "Rate %"}
                        </th>
                        <th className="p-1 text-start">
                          {ar
                            ? "بتتلغي لو الدخل أكبر من"
                            : "Lost when income is above"}
                        </th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {form.taxBands.map((band, index) => {
                        const last = index === form.taxBands.length - 1;
                        return (
                          <tr key={index}>
                            <td className="p-1">
                              {last ? (
                                ar ? (
                                  "كل اللي فوق"
                                ) : (
                                  "Everything above"
                                )
                              ) : (
                                <Input
                                  type="number"
                                  min="1"
                                  required
                                  className="h-9"
                                  aria-label={ar ? "الشريحة لحد" : "Band up to"}
                                  value={band.upTo ?? ""}
                                  onChange={(e) =>
                                    setBand(index, {
                                      upTo: Number(e.target.value) || null,
                                    })
                                  }
                                />
                              )}
                            </td>
                            <td className="p-1">
                              <Input
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                required
                                className="h-9"
                                aria-label={ar ? "النسبة" : "Rate"}
                                value={band.rate}
                                onChange={(e) =>
                                  setBand(index, {
                                    rate: asNumber(e.target.value),
                                  })
                                }
                              />
                            </td>
                            <td className="p-1">
                              {!last && (
                                <Input
                                  type="number"
                                  min="1"
                                  className="h-9"
                                  aria-label={
                                    ar
                                      ? "بتتلغي لو الدخل أكبر من"
                                      : "Lost when income is above"
                                  }
                                  value={band.lostAbove ?? ""}
                                  onChange={(e) =>
                                    setBand(index, {
                                      lostAbove: Number(e.target.value) || null,
                                    })
                                  }
                                />
                              )}
                            </td>
                            <td className="p-1">
                              {!last &&
                                remove(ar ? "حذف" : "Remove", () =>
                                  set({
                                    taxBands: form.taxBands.filter(
                                      (_, i) => i !== index,
                                    ),
                                  }),
                                )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    set({
                      taxBands: form.taxBands.length
                        ? [
                            ...form.taxBands.slice(0, -1),
                            { upTo: null, rate: "", lostAbove: null },
                            form.taxBands[form.taxBands.length - 1],
                          ]
                        : [{ upTo: null, rate: "", lostAbove: null }],
                    })
                  }
                >
                  {ar ? "إضافة شريحة" : "Add a band"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {ar
                    ? "القانون بيلغي الشرائح الأقل للدخل السنوي فوق 600,000. المحاسب يكتب حدودها في العمود الأخير لو فيه مرتبات بالحجم ده."
                    : "The law takes the lower bands away from yearly incomes above 600,000. Your accountant enters those limits in the last column if anyone earns that much."}
                </p>
              </section>

              {canEdit && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="me-auto"
                    onClick={() => {
                      set(EGYPT);
                      toast.info(
                        ar
                          ? "اتملت أرقام مصر المنشورة. راجعها مع المحاسب قبل الحفظ."
                          : "Egypt's published figures are filled in. Check them with your accountant before saving.",
                      );
                    }}
                  >
                    {ar ? "املأ أرقام مصر 2026" : "Fill Egypt's 2026 figures"}
                  </Button>
                  <Button type="button" variant="outline" onClick={onClose}>
                    {ar ? "إلغاء" : "Cancel"}
                  </Button>
                  <Button type="submit" disabled={save.isPending}>
                    {ar ? "حفظ" : "Save"}
                  </Button>
                </div>
              )}
            </fieldset>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
