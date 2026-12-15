import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, ChevronRight, ChevronUp, HelpCircle } from "lucide-react";

/**
 * The Opera screen template, as shared parts.
 *
 *   1. Breadcrumb            Dashboard / Front Desk / Arrivals
 *   2. Title bar             name on one side, Help and "I Want To..." on the other
 *   3. Search panel          collapsible, three columns, Reset and Search
 *   4. Results grid          built by the screen, with GridToolbar above it
 *   5. Task actions          per-row, or a primary button on a form
 *
 * Every front desk and end-of-day screen is assembled from these, so learning
 * one teaches the rest.
 */

export type Crumb = { label: string; href?: string };

export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav
      aria-label="breadcrumb"
      className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground"
    >
      {items.map((c, i) => (
        <span key={`${c.label}-${i}`} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="w-3 h-3 rtl:rotate-180" />}
          {c.href && i < items.length - 1 ? (
            <Link href={c.href} className="hover:underline">
              {c.label}
            </Link>
          ) : (
            <span className={i === items.length - 1 ? "text-foreground" : ""}>
              {c.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

export type IWantTo = { label: string; href?: string; onSelect?: () => void };

export function TitleBar({
  title,
  ar,
  iWantTo,
  helpText,
}: {
  title: string;
  ar: boolean;
  iWantTo?: IWantTo[];
  helpText?: string;
}) {
  const [help, setHelp] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="truncate text-[22px] font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <div className="flex items-center gap-2">
          {helpText && (
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              onClick={() => setHelp((v) => !v)}
            >
              <HelpCircle className="w-4 h-4" />
              {ar ? "مساعدة" : "Help"}
            </Button>
          )}
          {iWantTo && iWantTo.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5">
                  {ar ? "أريد أن…" : "I Want To…"}
                  <ChevronDown className="w-3.5 h-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {iWantTo.map((a) =>
                  a.href ? (
                    <DropdownMenuItem key={a.label} asChild>
                      <Link href={a.href}>{a.label}</Link>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem key={a.label} onSelect={a.onSelect}>
                      {a.label}
                    </DropdownMenuItem>
                  ),
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {help && helpText && (
        <p className="mt-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          {helpText}
        </p>
      )}
    </div>
  );
}

/** Collapsible search block: dark header bar, chevron, three columns. */
export function SearchPanel({
  title,
  ar,
  collapsed,
  onToggle,
  columns,
  onReset,
  onSearch,
  searching,
  headerExtra,
}: {
  title: string;
  ar: boolean;
  collapsed: boolean;
  onToggle: () => void;
  columns: ReactNode[];
  onReset: () => void;
  onSearch: () => void;
  searching?: boolean;
  headerExtra?: ReactNode;
}) {
  return (
    <Card className="overflow-hidden rounded-xl border-border">
      <div className="flex items-center justify-between bg-navy px-4 py-2 text-[#F3F4F6]">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-2 text-[12.5px] font-semibold tracking-wide"
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
          {title}
        </button>
        {headerExtra}
      </div>
      {!collapsed && (
        <CardContent className="p-4">
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-3">
            {columns.map((col, i) => (
              <div key={i} className="space-y-3">
                {col}
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onReset}>
              {ar ? "إعادة ضبط" : "Reset"}
            </Button>
            <Button size="sm" onClick={onSearch} disabled={searching}>
              {ar ? "بحث" : "Search"}
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

/** The search panel collapsed to a line of chips with a way back in. */
export function ChipsBar({
  chips,
  ar,
  onModify,
  onSearch,
}: {
  chips: Array<{ label: string; value: string }>;
  ar: boolean;
  onModify: () => void;
  onSearch: () => void;
}) {
  return (
    <Card className="rounded-xl border-border">
      <CardContent className="flex flex-wrap items-center gap-2 p-3">
        {chips.map((c) => (
          <span
            key={`${c.label}:${c.value}`}
            className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-3 py-1 text-xs"
          >
            <span className="text-muted-foreground">{c.label}</span>
            <span className="font-medium">{c.value}</span>
          </span>
        ))}
        <button
          type="button"
          onClick={onModify}
          className="text-xs text-primary underline"
        >
          {ar ? "تعديل معايير البحث" : "Modify Search Criteria"}
        </button>
        <div className="ms-auto">
          <Button size="sm" onClick={onSearch}>
            {ar ? "بحث" : "Search"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium text-muted-foreground">
        {required && <span className="text-destructive">* </span>}
        {label}
      </span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function EmptySearch({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="py-14 text-center">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_AR = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

/** 2026-12-06 -> "06-12-2026 Sun" (the Opera date, with its weekday). */
export function formatDay(iso: string | null | undefined, ar = false) {
  const s = String(iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "—";
  const [y, m, d] = s.split("-");
  const wd = new Date(`${s}T00:00:00Z`).getUTCDay();
  return `${d}-${m}-${y} ${(ar ? WEEKDAYS_AR : WEEKDAYS_EN)[wd]}`;
}

export function formatStay(
  cin: string,
  cout: string,
  nights: number,
  ar = false,
) {
  if (!cout) return formatDay(cin, ar);
  return `${formatDay(cin, ar)} - ${formatDay(cout, ar)} (${nights} ${
    ar ? "ليلة" : nights === 1 ? "night" : "nights"
  })`;
}
