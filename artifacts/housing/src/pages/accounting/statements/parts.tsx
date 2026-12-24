import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { apiGet, type Account } from "../shared";

export type TabProps = { ar: boolean; propertyId: number | undefined };

export const cairoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(
    new Date(),
  );

export function useAccounts(propertyId: number | undefined) {
  return useQuery({
    queryKey: ["accounting", "accounts", propertyId],
    queryFn: () =>
      apiGet<{ data: Account[] }>("/api/accounting/accounts", propertyId),
    enabled: Boolean(propertyId),
  });
}

export function DateField({
  id,
  label,
  value,
  onChange,
  max,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  max?: string;
}) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="date"
        value={value}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-9 w-40"
      />
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
      {children}
    </div>
  );
}

export function LoadError({ error }: { error: unknown }) {
  return (
    <p className="rounded-xl border border-border bg-card p-6 text-sm text-status-rejected-text">
      {(error as Error)?.message}
    </p>
  );
}

export const headClass =
  "bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground";
export const totalClass = "border-t border-border bg-muted/40 font-medium";
export const selectClass =
  "mt-1 block h-9 rounded-md border border-input bg-background px-3 text-sm";
