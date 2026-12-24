import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { usePermission } from "@/hooks/use-permission";

type Controls = {
  requireCashShift: boolean;
  separateEntryPosting: boolean;
  separateInvoicePayment: boolean;
  secondApprovalAbove: number | null;
};

const SWITCHES: {
  key: Exclude<keyof Controls, "secondApprovalAbove">;
  ar: [string, string];
  en: [string, string];
}[] = [
  {
    key: "requireCashShift",
    ar: [
      "النقدية من خلال وردية مفتوحة بس",
      "استلام أو رد النقدية في الاستقبال والمطعم والنادي والأنشطة بيترفض من غير وردية خزينة مفتوحة.",
    ],
    en: [
      "Cash only through an open shift",
      "Taking or returning cash at the front desk, restaurant, club and sports is refused without an open cash shift.",
    ],
  },
  {
    key: "separateEntryPosting",
    ar: [
      "اللي يكتب القيد غير اللي يرحّله",
      "القيد اليدوي محتاج شخص تاني يرحّله، حتى لو صاحبه عنده الصلاحية.",
    ],
    en: [
      "One person types an entry, another posts it",
      "A manual entry needs someone else to post it, even if its writer holds the permission.",
    ],
  },
  {
    key: "separateInvoicePayment",
    ar: [
      "اللي يسجل فاتورة المورد غير اللي يدفعها",
      "الدفع بيترفض للشخص اللي سجل الفاتورة.",
    ],
    en: [
      "One person records a supplier invoice, another pays it",
      "A payment is refused to whoever recorded the invoice.",
    ],
  },
];

/** The checks on money. All start off, and turning one on applies at once. */
export function ControlsCard({
  ar,
  propertyId,
}: {
  ar: boolean;
  propertyId: number | undefined;
}) {
  const { can } = usePermission();
  const canEdit = can("settings", "manage_policies");
  const url = `/api/settings/controls?propertyId=${propertyId}`;
  const saved = useQuery({
    queryKey: ["/api/settings/controls", propertyId],
    queryFn: () => customFetch<Controls>(url),
    enabled: !!propertyId,
  });
  const [form, setForm] = useState<Controls | null>(null);
  useEffect(() => setForm(saved.data ?? null), [saved.data]);

  const save = useMutation({
    mutationFn: () =>
      customFetch(url, { method: "PUT", body: JSON.stringify(form) }),
    onSuccess: () =>
      toast.success(ar ? "تم حفظ الضوابط" : "The checks are saved"),
    onError: (err: Error) => toast.error(err.message),
  });
  const set = (patch: Partial<Controls>) =>
    setForm((prev) => prev && { ...prev, ...patch });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          {ar ? "الرقابة المالية" : "Checks on money"}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {ar
            ? "كلها مقفولة في الأول، وبتشتغل على الكل أول ما تتفعّل وتتحفظ."
            : "All start off, and apply to everyone as soon as they are saved."}
        </p>
      </CardHeader>
      <CardContent>
        {saved.isError ? (
          <p className="text-sm text-status-rejected-text">
            {(saved.error as Error).message}
          </p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            <fieldset disabled={!canEdit || !form} className="space-y-4">
              {SWITCHES.map((item) => {
                const [title, about] = ar ? item.ar : item.en;
                return (
                  <div
                    key={item.key}
                    className="flex items-start justify-between gap-4"
                  >
                    <div>
                      <Label htmlFor={`control-${item.key}`}>{title}</Label>
                      <p className="text-xs text-muted-foreground">{about}</p>
                    </div>
                    <Switch
                      id={`control-${item.key}`}
                      disabled={!canEdit || !form}
                      checked={form?.[item.key] ?? false}
                      onCheckedChange={(on) => set({ [item.key]: on })}
                    />
                  </div>
                );
              })}
              <div>
                <Label htmlFor="control-second-approval">
                  {ar
                    ? "طلبات الشراء اللي محتاجة اعتماد شخصين: أكبر من"
                    : "Purchase requests that need two approvals: above"}
                </Label>
                <Input
                  id="control-second-approval"
                  type="number"
                  min="0.01"
                  step="0.01"
                  className="mt-1 w-48"
                  placeholder={ar ? "بدون حد" : "No limit"}
                  value={form?.secondApprovalAbove ?? ""}
                  onChange={(e) =>
                    set({
                      secondApprovalAbove: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {ar
                    ? "سيبها فاضية لو اعتماد شخص واحد كفاية."
                    : "Leave it empty when one approval is enough."}
                </p>
              </div>
              {canEdit && (
                <div className="flex justify-end">
                  <Button type="submit" disabled={!form || save.isPending}>
                    {ar ? "حفظ" : "Save"}
                  </Button>
                </div>
              )}
            </fieldset>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
