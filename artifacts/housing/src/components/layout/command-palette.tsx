/**
 * Command palette (⌘K / Ctrl-K).
 *
 * Hotel systems grow until the menu stops being navigable: by the time a
 * property has procurement, stores, cost centres, housekeeping and reports,
 * hunting through a sidebar costs more than typing four letters. This searches
 * every page by name - English or Arabic - and switches property, from the
 * keyboard.
 *
 * It is built from the components the app already ships (Dialog, Input) plus a
 * small subsequence matcher, so it adds no dependency.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Building2, CornerDownLeft, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type PalettePage = {
  href: string;
  label: string;
  labelSecondary?: string;
  section: string;
};

export type PaletteProperty = {
  id: number | string;
  name: string;
  sub: string;
};

export type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: PalettePage[];
  properties: PaletteProperty[];
  onSelectPage: (href: string) => void;
  onSelectProperty: (id: number | string) => void;
  rtl?: boolean;
};

/**
 * Subsequence match, scored: consecutive hits and word-start hits rank higher,
 * so "prq" finds "Purchase Requests" ahead of anything that merely contains the
 * letters scattered about.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  let score = 0;
  let ti = 0;
  let streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    streak = found === ti ? streak + 1 : 0;
    score += 1 + streak;
    if (found === 0 || t[found - 1] === " " || t[found - 1] === "/") {
      score += 2;
    }
    ti = found + 1;
  }
  return score;
}

type Row =
  | { kind: "page"; key: string; page: PalettePage; score: number }
  | { kind: "property"; key: string; property: PaletteProperty; score: number };

export function CommandPalette({
  open,
  onOpenChange,
  pages,
  properties,
  onSelectPage,
  onSelectProperty,
  rtl = false,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
    }
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const pageRows = pages
      .map((page) => {
        const best = Math.max(
          fuzzyScore(query, page.label) ?? -1,
          fuzzyScore(query, page.labelSecondary ?? "") ?? -1,
          fuzzyScore(query, page.section) ?? -1,
        );
        return best === -1
          ? null
          : ({ kind: "page", key: `p:${page.href}`, page, score: best } as Row);
      })
      .filter((row): row is Row => row !== null);

    const propertyRows = properties
      .map((property) => {
        const best = Math.max(
          fuzzyScore(query, property.name) ?? -1,
          fuzzyScore(query, property.sub) ?? -1,
        );
        return best === -1
          ? null
          : ({
              kind: "property",
              key: `h:${property.id}`,
              property,
              score: best,
            } as Row);
      })
      .filter((row): row is Row => row !== null);

    return [...pageRows.sort((a, b) => b.score - a.score), ...propertyRows];
  }, [pages, properties, query]);

  useEffect(() => {
    setCursor((current) => Math.min(current, Math.max(rows.length - 1, 0)));
  }, [rows.length]);

  function choose(row: Row | undefined) {
    if (!row) return;
    if (row.kind === "page") onSelectPage(row.page.href);
    else onSelectProperty(row.property.id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={rtl ? "rtl" : "ltr"}
        className="top-[18%] max-w-[560px] translate-y-0 gap-0 overflow-hidden p-0"
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setCursor((c) => (rows.length ? (c + 1) % rows.length : 0));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setCursor((c) =>
              rows.length ? (c - 1 + rows.length) % rows.length : 0,
            );
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(rows[cursor]);
          }
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              rtl
                ? "ابحث عن صفحة أو فندق…"
                : "Search pages, modules, properties…"
            }
            className="h-12 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[340px] overflow-y-auto py-1">
          {rows.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              {rtl ? "لا نتائج" : "No results"}
            </p>
          )}
          {rows.map((row, index) => {
            const selected = index === cursor;
            return (
              <button
                key={row.key}
                type="button"
                onMouseEnter={() => setCursor(index)}
                onClick={() => choose(row)}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm ${
                  selected ? "bg-muted" : ""
                }`}
              >
                {row.kind === "property" ? (
                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ArrowRight
                    className={`h-4 w-4 shrink-0 text-muted-foreground ${
                      rtl ? "rotate-180" : ""
                    }`}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {row.kind === "property"
                      ? row.property.name
                      : row.page.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {row.kind === "property"
                      ? row.property.sub
                      : `${row.page.section}${
                          row.page.labelSecondary
                            ? ` · ${row.page.labelSecondary}`
                            : ""
                        }`}
                  </span>
                </span>
                {selected && (
                  <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 border-t px-3 py-2 text-[10.5px] text-muted-foreground">
          <span>↑↓ {rtl ? "تنقّل" : "navigate"}</span>
          <span>↵ {rtl ? "افتح" : "open"}</span>
          <span className="ms-auto">⌘K</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default CommandPalette;
