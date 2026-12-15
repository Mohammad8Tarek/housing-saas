/**
 * PageHeader — the top of every screen: breadcrumb, title, one-line purpose,
 * and the page's actions on the trailing edge.
 *
 * It exists so that spacing, type scale and RTL alignment are decided once.
 * A screen that lays out its own title is a screen that will drift.
 */
import type { ReactNode } from "react";

export function PageHeader({
  title,
  subtitle,
  breadcrumb,
  actions,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {breadcrumb && (
          <p className="mb-1 text-[11px] text-muted-foreground">{breadcrumb}</p>
        )}
        <h1 className="truncate text-[22px] font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export default PageHeader;
