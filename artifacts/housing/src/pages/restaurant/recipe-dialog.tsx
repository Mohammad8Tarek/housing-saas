import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiGet, money, type MenuItem } from "./shared";

type StoreItem = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  unit: string;
  unitCost: string;
};
export type StoreOptions = {
  items: StoreItem[];
  stores: Array<Pick<StoreItem, "id" | "code" | "name" | "nameAr">>;
};
type Recipe = {
  lines: Array<StoreItem & { storeItemId: number; quantity: string }>;
};

export const storeName = (row: { name: string; nameAr: string }, ar: boolean) =>
  (ar && row.nameAr) || row.name;

/** The store's items and stores, for whoever writes the menu. */
export function useStoreOptions(
  propertyId: number | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["/api/restaurant/menu/store-options", propertyId],
    queryFn: () =>
      apiGet<{ data: StoreOptions }>(
        "/api/restaurant/menu/store-options",
        propertyId,
      ),
    enabled: enabled && !!propertyId,
    staleTime: 60_000,
    retry: false,
  });
}

/** What one portion takes from the store, and what that costs today. */
export function RecipeDialog({
  ar,
  propertyId,
  item,
  onClose,
}: {
  ar: boolean;
  propertyId: number | undefined;
  item: MenuItem;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const options = useStoreOptions(propertyId, true).data?.data.items ?? [];
  const recipe = useQuery({
    queryKey: ["/api/restaurant/menu", "recipe", propertyId, item.id],
    queryFn: () =>
      apiGet<{ data: Recipe }>(
        `/api/restaurant/menu/items/${item.id}/recipe`,
        propertyId,
      ),
    retry: false,
  });
  const [lines, setLines] = useState<
    { storeItemId: string; quantity: string }[]
  >([]);
  useEffect(() => {
    setLines(
      (recipe.data?.data.lines ?? []).map((line) => ({
        storeItemId: String(line.storeItemId),
        quantity: String(Number(line.quantity)),
      })),
    );
  }, [recipe.data]);
  const set = (index: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  // An ingredient retired since still belongs to the recipe that names it.
  const known = new Map<number, StoreItem>([
    ...(recipe.data?.data.lines ?? []).map(
      (line) => [line.storeItemId, { ...line, id: line.storeItemId }] as const,
    ),
    ...options.map((row) => [row.id, row] as const),
  ]);
  const costOf = (row: (typeof lines)[number]) =>
    Number(row.quantity) *
    Number(known.get(Number(row.storeItemId))?.unitCost ?? 0);
  const cost = lines.reduce((sum, row) => sum + costOf(row), 0);
  const price = Number(item.price);

  const save = useMutation({
    mutationFn: () =>
      customFetch(
        `/api/restaurant/menu/items/${item.id}/recipe?propertyId=${propertyId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            lines: lines.map((row) => ({
              storeItemId: Number(row.storeItemId),
              quantity: Number(row.quantity),
            })),
          }),
        },
      ),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ الوصفة" : "Recipe saved");
      void client.invalidateQueries({ queryKey: ["/api/restaurant/menu"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {ar ? "وصفة" : "Recipe"}:{" "}
            {ar ? item.nameAr || item.nameEn : item.nameEn || item.nameAr}
          </DialogTitle>
          <DialogDescription>
            {ar
              ? "مكونات الطبق الواحد بوحدة الصنف في المخزن. 7 جرام من صنف بالكيلو تتكتب 0.007."
              : "What one portion takes, in the store item's own unit. Seven grams of an item kept in kilos is 0.007."}
          </DialogDescription>
        </DialogHeader>
        {recipe.isError ? (
          <p className="text-sm text-status-rejected-text">
            {(recipe.error as Error).message}
          </p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            {lines.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <select
                  required
                  aria-label={ar ? "المكون" : "Ingredient"}
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                  value={row.storeItemId}
                  onChange={(e) => set(index, { storeItemId: e.target.value })}
                >
                  <option value="">
                    {ar ? "اختر صنف المخزن" : "Choose a store item"}
                  </option>
                  {[...known.values()].map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.code} · {storeName(option, ar)}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  required
                  aria-label={ar ? "الكمية" : "Quantity"}
                  className="h-9 w-28"
                  value={row.quantity}
                  onChange={(e) => set(index, { quantity: e.target.value })}
                />
                <span className="w-12 text-xs text-muted-foreground">
                  {known.get(Number(row.storeItemId))?.unit}
                </span>
                <span className="w-20 text-end text-sm tabular-nums">
                  {money(costOf(row))}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setLines((rows) => rows.filter((_, i) => i !== index))
                  }
                >
                  {ar ? "حذف" : "Remove"}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setLines((rows) => [...rows, { storeItemId: "", quantity: "" }])
              }
            >
              {ar ? "إضافة مكون" : "Add an ingredient"}
            </Button>
            <p className="border-t border-border pt-3 text-sm">
              {ar ? "تكلفة الطبق النهارده" : "A portion costs today"}:{" "}
              <b className="tabular-nums">{money(cost)}</b>
              {price > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  · {((cost / price) * 100).toFixed(1)}%{" "}
                  {ar
                    ? `من السعر ${money(price)}`
                    : `of the price ${money(price)}`}
                </span>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                type="submit"
                disabled={save.isPending || recipe.isLoading}
              >
                {ar ? "حفظ الوصفة" : "Save the recipe"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
