import { t } from "@/lib/i18n-lite";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * What the app shows while a route chunk loads, instead of a blank page with a
 * spinner in the middle. It mirrors the real shell: the dark sidebar with its
 * menu rows, the top bar, and the dashboard grid of five KPI cards plus the
 * readiness bar and the two panels underneath, so the page keeps its shape and
 * nothing jumps when the real screen arrives.
 */
export function AppShellSkeleton() {
  return (
    <div
      className="flex min-h-screen bg-background"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">{t("Loading", "جارٍ التحميل")}</span>

      {/* Sidebar */}
      <aside className="hidden w-[248px] shrink-0 flex-col gap-2 bg-sidebar p-4 lg:flex">
        <div className="mb-4 flex items-center gap-3 px-2">
          <Skeleton className="h-9 w-9 rounded-lg bg-white/15" />
          <Skeleton className="h-4 w-24 bg-white/15" />
        </div>
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5"
          >
            <Skeleton className="h-4 w-4 rounded bg-white/15" />
            <Skeleton
              className="h-3 rounded bg-white/15"
              style={{ width: `${58 + ((i * 17) % 40)}%` }}
            />
          </div>
        ))}
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex items-center justify-between gap-4 border-b px-6 py-4">
          <Skeleton className="h-8 w-40 rounded-full" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-56 rounded-lg" />
            <Skeleton className="h-9 w-9 rounded-full" />
            <Skeleton className="h-9 w-9 rounded-full" />
          </div>
        </header>

        <main className="flex-1 space-y-6 p-6">
          {/* Page title */}
          <div className="space-y-3">
            <Skeleton className="h-9 w-[320px]" />
            <Skeleton className="h-4 w-[220px]" />
          </div>

          {/* KPI row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="rounded-xl border bg-card p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-8 rounded-full" />
                </div>
                <Skeleton className="mt-4 h-9 w-20" />
                <Skeleton className="mt-3 h-3 w-28" />
              </div>
            ))}
          </div>

          {/* Readiness tracker */}
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-7 w-24 rounded-full" />
            </div>
            <Skeleton className="mt-4 h-3 w-full rounded-full" />
            <div className="mt-4 flex flex-wrap gap-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-3 w-24" />
              ))}
            </div>
          </div>

          {/* Two panels */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"
              >
                <Skeleton className="h-5 w-40" />
                {Array.from({ length: 4 }).map((_, j) => (
                  <div key={j} className="flex items-center gap-3">
                    <Skeleton className="h-9 w-9 rounded-full" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-14" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
