/**
 * TableShell and EmptyState — the frame every list screen sits in.
 *
 * One border, one header row treatment, one loading skeleton and one empty
 * state, so a hotel manager moving from suppliers to purchase orders to the
 * stock ledger sees the same table three times instead of three designs.
 */
import type { ReactNode } from "react";
import { TableSkeleton } from "@/components/ui/page-states";

export function TableShell({
  toolbar,
  children,
  loading,
  empty,
  isEmpty,
  skeletonRows = 6,
  footer,
}: {
  toolbar?: ReactNode;
  children: ReactNode;
  loading?: boolean;
  empty?: ReactNode;
  isEmpty?: boolean;
  skeletonRows?: number;
  /** Shown under the rows (or the empty state) once loaded - the pager. */
  footer?: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {toolbar && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          {toolbar}
        </div>
      )}
      {loading ? (
        <div className="p-4">
          <TableSkeleton rows={skeletonRows} />
        </div>
      ) : isEmpty ? (
        <div className="p-10">{empty}</div>
      ) : (
        <div className="overflow-x-auto">{children}</div>
      )}
      {!loading && footer}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-md text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && (
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export default TableShell;
