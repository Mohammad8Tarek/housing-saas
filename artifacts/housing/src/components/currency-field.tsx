/**
 * Which currency an amount is in. A hotel that has entered no exchange rate
 * works in one currency, so there is nothing to ask and nothing is shown.
 */
import { useQuery } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { Label } from "@/components/ui/label";

export type Currencies = {
  books: string;
  currencies: Array<{ currency: string; rate: number; rateDate: string }>;
};

export function useCurrencies(propertyId: number | null | undefined) {
  const { data } = useQuery({
    queryKey: ["accounting", "currencies", propertyId],
    queryFn: () =>
      customFetch<{ data: Currencies }>(
        `/api/accounting/currencies?propertyId=${propertyId}`,
      ),
    enabled: Boolean(propertyId),
    staleTime: 60_000,
    retry: false,
  });
  return data?.data;
}

/** What one unit is worth in the books today; undefined when nobody said. */
export const rateOf = (known: Currencies | undefined, currency: string) =>
  currency === known?.books
    ? 1
    : known?.currencies.find((row) => row.currency === currency)?.rate;

export function CurrencyField({
  id,
  label,
  propertyId,
  value,
  onChange,
  labelClass,
  className = "w-full h-9 rounded-md border bg-background px-3 text-sm",
}: {
  id: string;
  label: string;
  propertyId: number | null | undefined;
  value: string;
  onChange: (currency: string) => void;
  labelClass?: string;
  className?: string;
}) {
  const known = useCurrencies(propertyId);
  const codes = known
    ? [
        ...new Set([
          known.books,
          ...known.currencies.map((row) => row.currency),
          ...(value ? [value] : []),
        ]),
      ]
    : [];
  if (codes.length < 2) return null;
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>
        {label}
      </Label>
      <select
        id={id}
        value={value || known?.books}
        onChange={(e) => onChange(e.target.value)}
        className={className}
      >
        {codes.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </select>
    </div>
  );
}
