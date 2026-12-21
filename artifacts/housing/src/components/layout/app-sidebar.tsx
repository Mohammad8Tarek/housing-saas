/**
 * The application sidebar, in three visual styles.
 *
 * Same navigation, same data, same behaviour, same RTL and same collapsed rail:
 * `variant` only changes the surface. The three are deliberately far apart so
 * one can be chosen and then polished, rather than argued over in the abstract:
 *
 *   light  - modern SaaS (Linear / Notion / Vercel dashboards): white surface,
 *            navy text, a soft navy pill on the active row, gold used once as a
 *            thin marker, small neutral count chips that only turn red when
 *            they are asking for something.
 *   navy   - premium hotel brand: deep navy, gold section caps over a hairline,
 *            the active row a filled gold-tinted pill with a gold leading bar,
 *            heavier labels, solid count pills.
 *   dense  - hotel PMS (OPERA Cloud / Odoo): compact rows, small monochrome
 *            icons, a thin rule between modules, counts as right-aligned
 *            numeric chips, a compact property bar, nothing decorative. Built
 *            for someone who lives in the system all day.
 *
 * It stays presentational: every label, badge and link arrives as a prop, so it
 * can be rendered for design review without auth, a property or an API.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Search,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type SidebarVariant = "light" | "navy" | "dense";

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
  activePath: string;
  /**
   * Property switching and the account menu live in the header; the sidebar
   * repeats neither. Kept optional so existing callers still type-check.
   */
  user?: { name: string; role: string; initial: string };
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onSelect: (href: string) => void;
  onOpenSearch?: () => void;
  rtl?: boolean;
  variant?: SidebarVariant;
  defaultOpenAll?: boolean;
};

const FOLDED_SECTIONS_KEY = "bedops.sidebar.folded";

function isActivePath(activePath: string, href?: string): boolean {
  if (!href) return false;
  const path = activePath.replace(/\/$/, "");
  if (path === href) return true;
  return path.startsWith(`${href}/`);
}

/* ─── per-variant styling ───────────────────────────────────────────────── */

type Style = {
  surface: string;
  brandTitle: string;
  brandSub: string;
  logo: string;
  property: string;
  propertyInitial: string;
  propertyName: string;
  propertySub: string;
  search: string;
  sectionLabel: string;
  sectionWrap: string;
  item: string;
  itemActive: string;
  itemIdle: string;
  itemLabel: string;
  icon: string;
  iconActive: string;
  chevron: string;
  subWrap: string;
  subItem: string;
  subItemActive: string;
  subItemIdle: string;
  user: string;
  userWrap: string;
  avatar: string;
  userName: string;
  userRole: string;
  width: number;
  collapsedWidth: number;
};

const STYLES: Record<SidebarVariant, Style> = {
  light: {
    surface: "border-e border-slate-200 bg-white text-slate-700",
    brandTitle: "text-[13.5px] font-semibold text-slate-900",
    brandSub: "text-xs text-slate-400",
    logo: "bg-sidebar text-white",
    property:
      "border border-slate-200 bg-white hover:bg-slate-50 text-slate-900",
    propertyInitial: "bg-slate-100 text-slate-700",
    propertyName: "text-[12.5px] font-medium text-slate-900",
    propertySub: "text-xs text-slate-400",
    search:
      "border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-600",
    sectionLabel:
      "px-2 pb-1 pt-5 text-xs font-medium uppercase tracking-[0.08em] text-slate-400",
    sectionWrap: "",
    item: "rounded-lg py-[7px] text-[13px] leading-5",
    itemActive: "bg-sidebar/[0.07] font-medium text-foreground",
    itemIdle: "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
    itemLabel: "",
    icon: "text-slate-400",
    iconActive: "text-foreground",
    chevron: "text-slate-300",
    subWrap: "ms-4 border-s border-slate-200 ps-2",
    subItem: "rounded-md py-[6px] text-[12.5px] leading-5",
    subItemActive: "bg-slate-100 font-medium text-slate-900",
    subItemIdle: "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
    user: "border-t border-slate-200",
    userWrap: "hover:bg-slate-50",
    avatar: "bg-slate-100 text-slate-600",
    userName: "text-[12.5px] font-medium text-slate-900",
    userRole: "text-xs text-slate-400",
    width: 268,
    collapsedWidth: 64,
  },
  navy: {
    surface: "border-e border-white/10 bg-[#0E1A2B] text-white",
    brandTitle: "text-[15px] font-semibold tracking-tight text-white",
    brandSub: "text-xs uppercase tracking-[0.18em] text-gold/80",
    logo: "bg-gold text-[#0E1A2B]",
    property:
      "border border-gold/35 bg-white/[0.06] hover:bg-white/10 text-white",
    propertyInitial: "bg-gold/20 text-[#e4c579]",
    propertyName: "text-[13px] font-semibold text-white",
    propertySub: "text-xs text-white/50",
    search:
      "border border-white/15 text-white/50 hover:bg-white/[0.07] hover:text-white/80",
    sectionLabel:
      "px-2 pb-1 pt-5 text-xs font-semibold tracking-wide text-white/45 hover:text-white/70",
    sectionWrap: "",
    item: "rounded-lg py-[7px] text-sm leading-6",
    itemActive: "bg-white/[0.09] font-medium text-white",
    itemIdle: "text-white/70 hover:bg-white/[0.05] hover:text-white",
    itemLabel: "",
    icon: "text-white/40 group-hover:text-white/70",
    iconActive: "text-gold",
    chevron: "text-white/35",
    subWrap: "ms-[22px] border-s border-white/10 ps-2.5",
    subItem: "rounded-md py-1.5 text-[13px] leading-5",
    subItemActive: "font-medium text-gold",
    subItemIdle: "text-white/60 hover:bg-white/[0.06] hover:text-white",
    user: "border-t border-white/10",
    userWrap: "hover:bg-white/[0.06]",
    avatar: "bg-white/10 text-white/80",
    userName: "text-[13px] font-semibold text-white",
    userRole: "text-xs text-white/45",
    width: 276,
    collapsedWidth: 68,
  },
  dense: {
    surface: "border-e border-slate-300 bg-[#f4f5f7] text-slate-700",
    brandTitle: "text-[12.5px] font-semibold text-slate-800",
    brandSub: "text-xs text-slate-400",
    logo: "bg-slate-700 text-white",
    property:
      "border border-slate-300 bg-white hover:bg-slate-50 text-slate-800",
    propertyInitial: "bg-slate-200 text-slate-600",
    propertyName: "text-xs font-semibold text-slate-800",
    propertySub: "text-xs font-mono text-slate-400",
    search:
      "border border-slate-300 text-slate-400 hover:bg-white hover:text-slate-600",
    sectionLabel:
      "border-t border-slate-300 px-1 pb-1 pt-2.5 text-xs font-bold uppercase tracking-[0.1em] text-slate-500",
    sectionWrap: "",
    item: "rounded-sm py-[5px] text-[12px] leading-4",
    itemActive: "bg-slate-200/80 font-semibold text-slate-900",
    itemIdle: "text-slate-600 hover:bg-slate-200/50 hover:text-slate-900",
    itemLabel: "",
    icon: "text-slate-500",
    iconActive: "text-slate-800",
    chevron: "text-slate-400",
    subWrap: "ms-3 border-s border-slate-300 ps-1.5",
    subItem: "rounded-sm py-[4px] text-xs leading-4",
    subItemActive: "bg-slate-200/70 font-semibold text-slate-900",
    subItemIdle: "text-slate-500 hover:bg-slate-200/40 hover:text-slate-800",
    user: "border-t border-slate-300",
    userWrap: "hover:bg-slate-200/50",
    avatar: "bg-slate-300 text-slate-700",
    userName: "text-xs font-semibold text-slate-800",
    userRole: "text-xs text-slate-400",
    width: 244,
    collapsedWidth: 52,
  },
};

function CountBadge({
  count,
  tone,
  variant,
}: {
  count: number;
  tone?: "gold" | "red";
  variant: SidebarVariant;
}) {
  if (!count) return null;

  if (variant === "light") {
    return (
      <span
        className={`ms-auto min-w-[18px] rounded px-1 text-center text-xs font-semibold tabular-nums ${
          tone === "red"
            ? "bg-rose-100 text-rose-600"
            : "bg-slate-100 text-slate-500"
        }`}
      >
        {count}
      </span>
    );
  }

  if (variant === "navy") {
    return (
      <span
        className={`ms-auto min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-xs font-bold tabular-nums ${
          tone === "red"
            ? "bg-destructive text-destructive-foreground"
            : "bg-gold text-[#0E1A2B]"
        }`}
      >
        {count}
      </span>
    );
  }

  return (
    <span
      className={`ms-auto min-w-[16px] border px-1 text-center font-mono text-xs tabular-nums ${
        tone === "red"
          ? "border-rose-300 bg-rose-50 text-rose-700"
          : "border-slate-300 bg-white text-slate-600"
      }`}
    >
      {count}
    </span>
  );
}

export function AppSidebar({
  sections,
  activePath,
  collapsed = false,
  onToggleCollapsed,
  onSelect,
  onOpenSearch,
  rtl = false,
  variant = "navy",
  defaultOpenAll = false,
}: AppSidebarProps) {
  const style = STYLES[variant];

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

  // Sections can be folded to shorten the list. The choice is remembered on
  // this device, and the section holding the current page always stays open.
  const [foldedSections, setFoldedSections] = useState<Record<string, boolean>>(
    () => {
      try {
        return JSON.parse(
          localStorage.getItem(FOLDED_SECTIONS_KEY) ?? "{}",
        ) as Record<string, boolean>;
      } catch {
        return {};
      }
    },
  );
  const toggleSection = (id: string) => {
    setFoldedSections((current) => {
      const next = { ...current, [id]: !current[id] };
      try {
        localStorage.setItem(FOLDED_SECTIONS_KEY, JSON.stringify(next));
      } catch {
        /* storage may be unavailable; folding still works for this visit */
      }
      return next;
    });
  };

  // The active marker sits on the leading edge, whichever edge that is.
  const activeBar = rtl
    ? variant === "navy"
      ? "shadow-[inset_-2px_0_0_0_hsl(var(--gold))]"
      : variant === "dense"
        ? "shadow-[inset_-2px_0_0_0_#0F2A44]"
        : "shadow-[inset_-2px_0_0_0_#d4b060]"
    : variant === "navy"
      ? "shadow-[inset_2px_0_0_0_hsl(var(--gold))]"
      : variant === "dense"
        ? "shadow-[inset_2px_0_0_0_#0F2A44]"
        : "shadow-[inset_2px_0_0_0_#d4b060]";

  const Chevron = rtl ? ChevronLeft : ChevronRight;
  const dense = variant === "dense";

  return (
    <aside
      data-variant={variant}
      data-collapsed={collapsed ? "true" : "false"}
      dir={rtl ? "rtl" : "ltr"}
      className={`flex h-full flex-col transition-[width] duration-200 ${style.surface}`}
      style={{
        width: collapsed ? style.collapsedWidth : style.width,
      }}
    >
      {/* Brand */}
      <div
        className={`flex items-center gap-2 ${dense ? "px-2 pt-2 pb-1.5" : "px-3 pt-4 pb-3"}`}
      >
        <button
          type="button"
          onClick={() => window.location.reload()}
          aria-label="BedOps, reload page"
          title="BedOps"
          className="flex min-w-0 items-center gap-2 rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
        >
          <span
            className={`grid shrink-0 place-items-center font-bold ${style.logo} ${
              dense
                ? "h-7 w-7 rounded text-xs"
                : "h-9 w-9 rounded-xl text-[13px]"
            }`}
          >
            BO
          </span>
          {!collapsed && (
            <span className={`min-w-0 truncate ${style.brandTitle}`}>
              BedOps
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Toggle sidebar"
          className={`ms-auto grid place-items-center rounded opacity-60 hover:opacity-100 ${style.chevron} ${
            dense ? "h-6 w-6" : "h-7 w-7"
          } ${collapsed ? "hidden" : ""}`}
        >
          <PanelLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Rail: a way back out of the collapsed state */}
      {collapsed && onToggleCollapsed && (
        <div className="px-2 pb-1">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className={`grid w-full place-items-center rounded-lg py-1.5 opacity-60 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 ${style.chevron}`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Rail: the search row becomes one icon so the hint survives collapsing */}
      {collapsed && onOpenSearch && (
        <div className="px-2 pb-1 pt-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Search"
                className={`grid w-full place-items-center rounded-lg border py-1.5 text-white/50 hover:bg-white/[0.07] hover:text-white/80 ${style.search}`}
              >
                <Search className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side={rtl ? "left" : "right"}>
              Search · Ctrl K
            </TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Search hint */}
      {!collapsed && onOpenSearch && (
        <button
          type="button"
          onClick={onOpenSearch}
          className={`mx-2 mb-1 flex items-center gap-2 ${style.search} ${
            dense
              ? "rounded-sm px-1.5 py-1 text-xs"
              : "rounded-lg px-2.5 py-1.5 text-xs"
          }`}
        >
          <span className="flex-1 text-start">Search or jump to…</span>
          <kbd className="rounded border border-current px-1 py-0.5 text-xs opacity-70">
            Ctrl K
          </kbd>
        </button>
      )}

      {/* Navigation */}
      <nav
        className={`min-h-0 flex-1 overflow-y-auto ${dense ? "px-1 pb-1" : "px-2 pb-3"}`}
      >
        {sections.map((section) => {
          const holdsActive = section.items.some(
            (item) =>
              isActivePath(activePath, item.href) ||
              item.children?.some((child) =>
                isActivePath(activePath, child.href),
              ),
          );
          const folded =
            !collapsed && !holdsActive && !!foldedSections[section.id];
          return (
            <div key={section.id}>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  aria-expanded={!folded}
                  disabled={holdsActive}
                  className={`flex w-full items-center gap-1 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 disabled:cursor-default ${style.sectionLabel}`}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {section.label}
                  </span>
                  {!holdsActive && (
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 opacity-60 transition-transform ${
                        folded ? (rtl ? "rotate-90" : "-rotate-90") : ""
                      }`}
                    />
                  )}
                </button>
              )}
              {!folded && (
                <ul className={dense ? "" : "space-y-0.5"}>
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
                        aria-current={active ? "page" : undefined}
                        className={`group flex w-full items-center gap-2 px-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 ${style.item} ${
                          active || childActive
                            ? `${style.itemActive} ${activeBar}`
                            : style.itemIdle
                        } ${collapsed ? "justify-center px-0" : ""}`}
                      >
                        {item.icon && (
                          <span
                            className={`shrink-0 ${
                              active || childActive
                                ? style.iconActive
                                : style.icon
                            }`}
                          >
                            {item.icon}
                          </span>
                        )}
                        {!collapsed && (
                          <>
                            <span
                              className={`min-w-0 flex-1 truncate ${style.itemLabel}`}
                            >
                              {item.label}
                            </span>
                            {typeof item.badge === "number" &&
                              item.badge > 0 && (
                                <CountBadge
                                  count={item.badge}
                                  tone={item.badgeTone}
                                  variant={variant}
                                />
                              )}
                            {hasChildren && (
                              <Chevron
                                className={`h-3.5 w-3.5 shrink-0 transition-transform ${style.chevron} ${
                                  expanded
                                    ? rtl
                                      ? "-rotate-90"
                                      : "rotate-90"
                                    : ""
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
                          <ul className={`mb-1 mt-0.5 ${style.subWrap}`}>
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
                                    className={`flex w-full items-center gap-2 px-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 ${style.subItem} ${
                                      childIsActive
                                        ? style.subItemActive
                                        : style.subItemIdle
                                    }`}
                                  >
                                    <span className="min-w-0 flex-1 truncate">
                                      {child.label}
                                    </span>
                                    {typeof child.badge === "number" &&
                                      child.badge > 0 && (
                                        <CountBadge
                                          count={child.badge}
                                          tone={child.badgeTone}
                                          variant={variant}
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
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

export default AppSidebar;
