import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  refusalText,
  todayIso,
  type RatePlan,
  type useFrontOffice,
} from "./shared";

type Season = {
  name: string;
  startDate: string;
  endDate: string;
  multiplier: string;
};

/** Correct a plan: its name, base rate, tax, seasons, and whether it is sold. */
export function RatePlanEdit({
  ar,
  api,
  plan,
  onClose,
  onSaved,
}: {
  ar: boolean;
  api: ReturnType<typeof useFrontOffice>["api"];
  plan: RatePlan;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    nameEn: plan.nameEn,
    nameAr: plan.nameAr ?? "",
    baseAmount: String(plan.baseAmount),
    taxPercent: String(plan.taxPercent),
    isActive: plan.isActive,
  });
  const [seasons, setSeasons] = useState<Season[]>(
    plan.seasons.map((season) => ({
      ...season,
      multiplier: String(season.multiplier),
    })),
  );
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) =>
    setForm((prev) => ({ ...prev, ...patch }));
  const setSeason = (index: number, patch: Partial<Season>) =>
    setSeasons((prev) =>
      prev.map((season, i) => (i === index ? { ...season, ...patch } : season)),
    );

  const save = async () => {
    setSaving(true);
    try {
      const res = await api(`/api/front-office/rate-plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...form, seasons }),
      });
      if (!res.ok)
        throw new Error(
          refusalText(
            await res.json().catch(() => null),
            ar,
            ar ? "تعذر حفظ الخطة" : "Could not save the plan",
          ),
        );
      toast.success(ar ? "تم حفظ الخطة" : "Plan saved");
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message);
    } finally {
      setSaving(false);
    }
  };

  const field = (
    id: "nameEn" | "nameAr" | "baseAmount" | "taxPercent",
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div>
      <Label htmlFor={`edit-${id}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`edit-${id}`}
        value={form[id]}
        onChange={(e) => set({ [id]: e.target.value })}
        className="mt-1 h-8 text-xs"
        {...props}
      />
    </div>
  );
  const number = { type: "number", min: 0, step: "0.01", required: true };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {ar
              ? `تعديل خطة السعر ${plan.code}`
              : `Edit rate plan ${plan.code}`}
          </DialogTitle>
          <DialogDescription>
            {ar
              ? "الليالي اللي اتحسبت على النزلاء بتفضل بسعرها، وكل ليلة بعد كده بتتحسب بالسعر الجديد، حتى للنزلاء الحاليين."
              : "Nights already on a bill keep their price. Every night after is charged at the new one, for guests in house too."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="rate-plan-edit"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            {field("nameEn", ar ? "الاسم بالإنجليزي" : "Name (English)", {
              required: true,
            })}
            {field("nameAr", ar ? "الاسم بالعربي" : "Name (Arabic)")}
            {field(
              "baseAmount",
              `${ar ? "سعر الليلة" : "Base rate"} (${plan.currency})`,
              number,
            )}
            {field("taxPercent", ar ? "الضريبة %" : "Tax %", {
              ...number,
              max: 100,
            })}
          </div>
          <Label className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={form.isActive}
              onCheckedChange={(on) => set({ isActive: on === true })}
            />
            {ar ? "متاحة للبيع" : "On sale"}
          </Label>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold">
                {ar ? "المواسم" : "Seasons"}
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1"
                onClick={() =>
                  setSeasons((prev) => [
                    ...prev,
                    {
                      name: "",
                      startDate: todayIso(),
                      endDate: todayIso(),
                      multiplier: "1.5",
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                {ar ? "موسم" : "Season"}
              </Button>
            </div>
            {seasons.map((season, index) => (
              <div
                key={index}
                className="grid grid-cols-[1fr_8.5rem_8.5rem_4.5rem_2rem] items-center gap-2"
              >
                <Input
                  required
                  aria-label={ar ? "اسم الموسم" : "Season name"}
                  placeholder={ar ? "اسم الموسم" : "Season name"}
                  value={season.name}
                  onChange={(e) => setSeason(index, { name: e.target.value })}
                  className="h-8 text-xs"
                />
                <Input
                  required
                  type="date"
                  aria-label={ar ? "من" : "From"}
                  value={season.startDate}
                  onChange={(e) =>
                    setSeason(index, { startDate: e.target.value })
                  }
                  className="h-8 text-xs"
                />
                <Input
                  required
                  type="date"
                  aria-label={ar ? "إلى" : "To"}
                  min={season.startDate}
                  value={season.endDate}
                  onChange={(e) =>
                    setSeason(index, { endDate: e.target.value })
                  }
                  className="h-8 text-xs"
                />
                <Input
                  required
                  type="number"
                  min={0}
                  step="0.01"
                  aria-label={ar ? "السعر مضروب في" : "Rate multiplied by"}
                  value={season.multiplier}
                  onChange={(e) =>
                    setSeason(index, { multiplier: e.target.value })
                  }
                  className="h-8 text-xs"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label={ar ? "حذف الموسم" : "Remove season"}
                  onClick={() =>
                    setSeasons((prev) => prev.filter((_, i) => i !== index))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </form>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            {ar ? "إلغاء" : "Cancel"}
          </Button>
          <Button
            size="sm"
            type="submit"
            form="rate-plan-edit"
            disabled={saving}
          >
            {ar ? "حفظ" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
