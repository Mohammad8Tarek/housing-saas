import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePermission } from "@/hooks/use-permission";
import { apiGet, apiSend } from "./shared";

type Named = { name: string; nameAr: string };
type Row = {
  itemId: number;
  locationId: number;
  quantity: number;
  item: (Named & { code: string; unit: string }) | null;
  store: Named | null;
};

/** Ingredients of sold dishes that the store did not have on paper. */
export function SoldNotTaken({
  ar,
  propertyId,
}: {
  ar: boolean;
  propertyId: number | undefined;
}) {
  const { can } = usePermission();
  const behind = useQuery({
    queryKey: ["/api/inventory/sold-not-taken", propertyId],
    queryFn: () =>
      apiGet<{ data: Row[] }>("/api/inventory/sold-not-taken", propertyId),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });
  const take = useMutation({
    mutationFn: () =>
      apiSend<{ moved: number; data: Row[] }>(
        "/api/inventory/sold-not-taken/take",
        "POST",
        {},
        propertyId,
      ),
    onSuccess: ({ moved, data }) =>
      moved
        ? toast.success(
            data.length
              ? ar
                ? "اتخصم المتاح، والباقي مستني بضاعة"
                : "Took what was there; the rest waits for goods"
              : ar
                ? "اتخصم كل اللي اتباع"
                : "Everything sold is taken out",
          )
        : toast.info(
            ar
              ? "لسه مفيش رصيد يكفي. استلم البضاعة أو اعمل جرد الأول."
              : "There is still no stock. Receive the goods or count the store first.",
          ),
    onError: (err: Error) => toast.error(err.message),
  });
  const rows = behind.data?.data ?? [];
  if (!rows.length) return null;
  const name = (row: Named | null) => (ar && row?.nameAr) || row?.name || "";
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          {ar
            ? "المطعم باع أصناف مكوناتها مش موجودة في رصيد المخزن. استلم بضاعتها أو اعمل جرد، وبعدها اخصمها."
            : "The restaurant sold dishes whose ingredients the store does not show. Receive or count them, then take them out."}
        </p>
        {can("inventory", "issue") && (
          <Button
            size="sm"
            onClick={() => take.mutate()}
            disabled={take.isPending}
          >
            {ar ? "خصم المتاح" : "Take what is there"}
          </Button>
        )}
      </div>
      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
        {rows.map((row) => (
          <li key={`${row.itemId}-${row.locationId}`}>
            {row.item?.code} · {name(row.item)}: {row.quantity} {row.item?.unit}{" "}
            · {name(row.store)}
          </li>
        ))}
      </ul>
    </div>
  );
}
