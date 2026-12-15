/**
 * The application sidebar.
 *
 * Shape follows the shadcn dashboard pattern the ERP is judged against: an
 * inset, collapsible sidebar, navigation grouped into sections, sub-menus that
 * expand inside their own group, and badges that carry the counts a manager
 * actually watches (requests waiting on them, items below minimum, variances).
 *
 * It is deliberately presentational: every label, badge and link arrives as a
 * prop, so the layout can be rendered on its own (design review, screenshot)
 * without auth, a property or an API.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type SidebarChild = {
  href: string;
  label: string;
  labelSecondary?: string;
  badge?: number;
  badgeTone?: "gold" | "red";
};

export type SidebarItem = {
  id: string;
  label: string;
  labelSecondary?: string;
  icon?: ReactNode;
  href?: string;
  badge?: number;
  badgeTone?: "gold" | "red";
  children?: SidebarChild[];
};

export type SidebarSection = {
  id: string;
  label: string;
  items: SidebarItem[];
};

export type AppSidebarProps = {
  sections: SidebarSection[];
  /** Current path with the property prefix already stripped, e.g. /procurement/requests */
  activePath: string;
  property: { name: string; sub: string; initial: string };
  user: { name: string; role: string; initial: string };
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onSelect: (href: string) => void;
  onOpenSearch?: () => void;
  rtl?: boolean;
  /** For the screenshot harness: start with every group open. */
  defaultOpenAll?: boolean;
};

function isActivePath(activePath: string, href?: string): boolean {
  if (!href) return false;
  const path = activePath.replace(/\/$/, "");
  if (path === href) return true;
  return path.startsWith(`${href}/`);
}

function BadgeChip({ count, tone }: { count: number; tone?: "gold" | "red" }) {
  return (
    <Badge
      variant="outline"
      className={
        tone === "red"
          ? "ms-auto h-5 min-w-5 justify-center rounded-full border-rose-400/40 bg-rose-500/15 px-1.5 text-[10px] font-bold text-rose-200"
          : "ms-auto h-5 min-w-5 justify-center rounded-full border-amber-300/40 bg-amber-400/15 px-1.5 text-[10px] font-bold text-amber-100"
      }
    >
      {count}
    </Badge>
  );
}

export function AppSidebar({
  sections,
  activePath,
  property,
  user,
  collapsed = false,
  onToggleCollapsed,
  onSelect,
  onOpenSearch,
  rtl = false,
  defaultOpenAll = false,
}: AppSidebarProps) {
  // Which groups are open. A group opens itself when one of its pages is active,
  // which is what keeps a long menu short: you only ever see where you are.
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const section of sections) {
      for (const item of section.items) {
        if (!item.children?.length) continue;
        initial[item.id] =
          defaultOpenAll ||
          isActivePath(activePath, item.href) ||
          item.children.some((child) => isActivePath(activePath, child.href));
      }
    }
    return initial;
  });

  useEffect(() => {
    setOpen((current) => {
      const next = { ...current };
      for (const section of sections) {
        for (const item of section.items) {
          if (!item.children?.length) continue;
          const active =
            isActivePath(activePath, item.href) ||
            item.children.some((child) => isActivePath(activePath, child.href));
          if (active) next[item.id] = true;
        }
      }
      return next;
    });
  }, [activePath, sections]);

  const Chevron = rtl ? ChevronLeft : ChevronRight;

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      dir={rtl ? "rtl" : "ltr"}
      className={`flex h-full flex-col border-e border-white/10 bg-sidebar text-sidebar-foreground transition-[width] duration-200 ${
        collapsed ? "w-[68px]" : "w-[268px]"
      }`}
    >
      {/* Brand + collapse */}
      <div className="flex items-center gap-2 px-3 pt-4 pb-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#e4c579] to-[#b8934a] text-[13px] font-extrabold text-[#12283d]">
          BO
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold tracking-tight">
              BedOps
            </p>
            <p className="truncate text-[10px] text-white/45">
              Hotel operations
            </p>
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCollapsed}
          aria-label="Toggle sidebar"
          className={`ms-auto h-7 w-7 text-white/50 hover:bg-white/10 hover:text-white ${
            collapsed ? "hidden" : ""
          }`}
        >
          <PanelLeft className="h-4 w-4" />
        </Button>
      </div>

      {/* Property switcher */}
      <div className="px-2 pb-2">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2 text-start hover:bg-white/10"
        >
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[#d4b060]/20 text-[10px] font-bold text-[#e4c579]">
            {property.initial}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-white">
                {property.name}
              </span>
              <span className="block truncate text-[10px] text-white/45">
                {property.sub}
              </span>
            </span>
          )}
          {!collapsed && <ChevronDown className="h-3.5 w-3.5 text-white/40" />}
        </button>
      </div>

      {/* Search hint */}
      {!collapsed && onOpenSearch && (
        <button
          type="button"
          onClick={onOpenSearch}
          className="mx-2 mb-2 flex items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-white/45 hover:bg-white/5"
        >
          <span className="flex-1 text-start">Search or jump to…</span>
          <kbd className="rounded border border-white/15 px-1 py-0.5 text-[9px] text-white/50">
            ⌘K
          </kbd>
        </button>
      )}

      {/* Navigation */}
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {sections.map((section) => (
          <div key={section.id} className="mb-1">
            {!collapsed && (
              <p className="px-2 pb-1 pt-3 text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/35">
                {section.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActivePath(activePath, item.href);
                const childActive = item.children?.some((child) =>
                  isActivePath(activePath, child.href),
                );
                const expanded = open[item.id] ?? false;
                const hasChildren = !!item.children?.length;

                const row = (
                  <button
                    type="button"
                    onClick={() => {
                      if (hasChildren) {
                        setOpen((current) => ({
                          ...current,
                          [item.id]: !expanded,
                        }));
                        if (item.href) onSelect(item.href);
                      } else if (item.href) {
                        onSelect(item.href);
                      }
                    }}
                    className={`group flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-start text-[12.5px] transition-colors ${
                      active || childActive
                        ? "bg-white/10 font-semibold text-white"
                        : "text-white/70 hover:bg-white/5 hover:text-white"
                    } ${collapsed ? "justify-center px-0" : ""}`}
                  >
                    {item.icon && (
                      <span
                        className={`shrink-0 ${
                          active || childActive
                            ? "text-[#e4c579]"
                            : "text-white/45 group-hover:text-white/70"
                        }`}
                      >
                        {item.icon}
                      </span>
                    )}
                    {!collapsed && (
                      <>
                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>
                        {typeof item.badge === "number" && item.badge > 0 && (
                          <BadgeChip count={item.badge} tone={item.badgeTone} />
                        )}
                        {hasChildren && (
                          <Chevron
                            className={`h-3.5 w-3.5 shrink-0 text-white/35 transition-transform ${
                              expanded ? "rotate-90" : ""
                            }`}
                          />
                        )}
                      </>
                    )}
                  </button>
                );

                return (
                  <li key={item.id}>
                    {collapsed ? (
                      <Tooltip>
                        <TooltipTrigger asChild>{row}</TooltipTrigger>
                        <TooltipContent side={rtl ? "left" : "right"}>
                          {item.label}
                        </TooltipContent>
                      </Tooltip>
                    ) : (
                      row
                    )}

                    {hasChildren && expanded && !collapsed && (
                      <ul className="mb-1 ms-[19px] mt-0.5 space-y-0.5 border-s border-white/10 ps-2">
                        {item.children!.map((child) => {
                          const childIsActive = isActivePath(
                            activePath,
                            child.href,
                          );
                          return (
                            <li key={child.href}>
                              <button
                                type="button"
                                onClick={() => onSelect(child.href)}
                                className={`flex w-full items-center gap-2 rounded-md px-2 py-[6px] text-start text-[12px] ${
                                  childIsActive
                                    ? "bg-white/[0.07] font-medium text-white"
                                    : "text-white/60 hover:bg-white/5 hover:text-white/90"
                                }`}
                              >
                                <span className="min-w-0 flex-1 truncate">
                                  {child.label}
                                </span>
                                {typeof child.badge === "number" &&
                                  child.badge > 0 && (
                                    <BadgeChip
                                      count={child.badge}
                                      tone={child.badgeTone}
                                    />
                                  )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* User */}
      <div className="border-t border-white/10 p-2">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-start hover:bg-white/5"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-[10px] font-bold text-white/80">
            {user.initial}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-white">
                {user.name}
              </span>
              <span className="block truncate text-[10px] text-white/45">
                {user.role}
              </span>
            </span>
          )}
          {!collapsed && <ChevronDown className="h-3.5 w-3.5 text-white/40" />}
        </button>
      </div>
    </aside>
  );
}

export default AppSidebar;
