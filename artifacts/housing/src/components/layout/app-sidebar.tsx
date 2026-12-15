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
  property: { name: string; sub: string; initial: string };
  user: { name: string; role: string; initial: string };
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onSelect: (href: string) => void;
  onOpenSearch?: () => void;
  rtl?: boolean;
  variant?: SidebarVariant;
  defaultOpenAll?: boolean;
};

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
    brandSub: "text-[10.5px] text-slate-400",
    logo: "bg-[#0F2A44] text-white",
    property:
      "border border-slate-200 bg-white hover:bg-slate-50 text-slate-900",
    propertyInitial: "bg-slate-100 text-slate-700",
    propertyName: "text-[12.5px] font-medium text-slate-900",
    propertySub: "text-[10.5px] text-slate-400",
    search:
      "border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-600",
    sectionLabel:
      "px-2 pb-1 pt-5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400",
    sectionWrap: "",
    item: "rounded-lg py-[7px] text-[13px] leading-5",
    itemActive: "bg-[#0F2A44]/[0.07] font-medium text-[#0F2A44]",
    itemIdle: "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
    itemLabel: "",
    icon: "text-slate-400",
    iconActive: "text-[#0F2A44]",
    chevron: "text-slate-300",
    subWrap: "ms-4 border-s border-slate-200 ps-2",
    subItem: "rounded-md py-[6px] text-[12.5px] leading-5",
    subItemActive: "bg-slate-100 font-medium text-slate-900",
    subItemIdle: "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
    user: "border-t border-slate-200",
    userWrap: "hover:bg-slate-50",
    avatar: "bg-slate-100 text-slate-600",
    userName: "text-[12.5px] font-medium text-slate-900",
    userRole: "text-[10.5px] text-slate-400",
    width: 268,
    collapsedWidth: 64,
  },
  navy: {
    surface: "border-e border-white/10 bg-[#0F2A44] text-white",
    brandTitle: "text-[15px] font-extrabold tracking-tight text-white",
    brandSub: "text-[10px] uppercase tracking-[0.18em] text-[#d4b060]/80",
    logo: "bg-gradient-to-br from-[#e4c579] to-[#b8934a] text-[#12283d]",
    property:
      "border border-[#d4b060]/35 bg-white/[0.06] hover:bg-white/10 text-white",
    propertyInitial: "bg-[#d4b060]/20 text-[#e4c579]",
    propertyName: "text-[13px] font-semibold text-white",
    propertySub: "text-[10.5px] text-white/50",
    search:
      "border border-white/15 text-white/50 hover:bg-white/[0.07] hover:text-white/80",
    sectionLabel:
      "mx-1 border-b border-white/10 px-1 pb-1.5 pt-4 text-[9.5px] font-bold uppercase tracking-[0.16em] text-[#d4b060]",
    sectionWrap: "",
    item: "rounded-xl py-2 text-[14.5px] leading-6",
    itemActive: "bg-[#d4b060]/18 font-semibold text-white",
    itemIdle: "text-white/75 hover:bg-white/[0.06] hover:text-white",
    itemLabel: "",
    icon: "text-white/45",
    iconActive: "text-[#e4c579]",
    chevron: "text-white/35",
    subWrap: "ms-[22px] border-s border-white/10 ps-2.5",
    subItem: "rounded-lg py-[7px] text-[13px] leading-5",
    subItemActive: "bg-white/10 font-medium text-white",
    subItemIdle: "text-white/60 hover:bg-white/[0.06] hover:text-white",
    user: "border-t border-white/10",
    userWrap: "hover:bg-white/[0.06]",
    avatar: "bg-white/10 text-white/80",
    userName: "text-[13px] font-semibold text-white",
    userRole: "text-[10.5px] text-white/45",
    width: 276,
    collapsedWidth: 68,
  },
  dense: {
    surface: "border-e border-slate-300 bg-[#f4f5f7] text-slate-700",
    brandTitle: "text-[12.5px] font-semibold text-slate-800",
    brandSub: "text-[9.5px] text-slate-400",
    logo: "bg-slate-700 text-white",
    property:
      "border border-slate-300 bg-white hover:bg-slate-50 text-slate-800",
    propertyInitial: "bg-slate-200 text-slate-600",
    propertyName: "text-[11.5px] font-semibold text-slate-800",
    propertySub: "text-[10px] font-mono text-slate-400",
    search:
      "border border-slate-300 text-slate-400 hover:bg-white hover:text-slate-600",
    sectionLabel:
      "border-t border-slate-300 px-1 pb-1 pt-2.5 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-500",
    sectionWrap: "",
    item: "rounded-sm py-[5px] text-[12px] leading-4",
    itemActive: "bg-slate-200/80 font-semibold text-slate-900",
    itemIdle: "text-slate-600 hover:bg-slate-200/50 hover:text-slate-900",
    itemLabel: "",
    icon: "text-slate-500",
    iconActive: "text-slate-800",
    chevron: "text-slate-400",
    subWrap: "ms-3 border-s border-slate-300 ps-1.5",
    subItem: "rounded-sm py-[4px] text-[11.5px] leading-4",
    subItemActive: "bg-slate-200/70 font-semibold text-slate-900",
    subItemIdle: "text-slate-500 hover:bg-slate-200/40 hover:text-slate-800",
    user: "border-t border-slate-300",
    userWrap: "hover:bg-slate-200/50",
    avatar: "bg-slate-300 text-slate-700",
    userName: "text-[11.5px] font-semibold text-slate-800",
    userRole: "text-[10px] text-slate-400",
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
        className={`ms-auto min-w-[18px] rounded px-1 text-center text-[10px] font-semibold tabular-nums ${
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
        className={`ms-auto min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums ${
          tone === "red"
            ? "bg-rose-500 text-white"
            : "bg-[#d4b060] text-[#12283d]"
        }`}
      >
        {count}
      </span>
    );
  }

  return (
    <span
      className={`ms-auto min-w-[16px] border px-1 text-center font-mono text-[10px] tabular-nums ${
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
  property,
  user,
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

  // The active marker sits on the leading edge, whichever edge that is.
  const activeBar = rtl
    ? variant === "navy"
      ? "shadow-[inset_-3px_0_0_0_#d4b060]"
      : variant === "dense"
        ? "shadow-[inset_-2px_0_0_0_#0F2A44]"
        : "shadow-[inset_-2px_0_0_0_#d4b060]"
    : variant === "navy"
      ? "shadow-[inset_3px_0_0_0_#d4b060]"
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
        <div
          className={`grid shrink-0 place-items-center font-extrabold ${style.logo} ${
            dense
              ? "h-7 w-7 rounded text-[11px]"
              : "h-9 w-9 rounded-xl text-[13px]"
          }`}
        >
          BO
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className={`truncate ${style.brandTitle}`}>BedOps</p>
            <p className={`truncate ${style.brandSub}`}>
              {dense ? "Hotel PMS" : "Hotel operations"}
            </p>
          </div>
        )}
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

      {/* Property */}
      <div className={dense ? "px-1.5 pb-1.5" : "px-2 pb-2"}>
        <button
          type="button"
          onClick={onOpenSearch}
          className={`flex w-full items-center gap-2 ${style.property} ${
            dense ? "rounded-sm px-1.5 py-1" : "rounded-xl px-2.5 py-2"
          }`}
        >
          <span
            className={`grid shrink-0 place-items-center font-bold ${style.propertyInitial} ${
              dense
                ? "h-5 w-5 rounded-sm text-[10px]"
                : "h-6 w-6 rounded-md text-[10px]"
            }`}
          >
            {property.initial}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 text-start">
              <span className={`block truncate ${style.propertyName}`}>
                {property.name}
              </span>
              <span className={`block truncate ${style.propertySub}`}>
                {property.sub}
              </span>
            </span>
          )}
          {!collapsed && <ChevronDown className="h-3.5 w-3.5 opacity-50" />}
        </button>
      </div>

      {/* Search hint */}
      {!collapsed && onOpenSearch && (
        <button
          type="button"
          onClick={onOpenSearch}
          className={`mx-2 mb-1 flex items-center gap-2 ${style.search} ${
            dense
              ? "rounded-sm px-1.5 py-1 text-[10.5px]"
              : "rounded-lg px-2.5 py-1.5 text-[11px]"
          }`}
        >
          <span className="flex-1 text-start">Search or jump to…</span>
          <kbd className="rounded border border-current px-1 py-0.5 text-[9px] opacity-70">
            ⌘K
          </kbd>
        </button>
      )}

      {/* Navigation */}
      <nav
        className={`min-h-0 flex-1 overflow-y-auto ${dense ? "px-1 pb-1" : "px-2 pb-3"}`}
      >
        {sections.map((section) => (
          <div key={section.id}>
            {!collapsed && (
              <p className={style.sectionLabel}>{section.label}</p>
            )}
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
                    className={`group flex w-full items-center gap-2 px-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4b060]/70 ${style.item} ${
                      active || childActive
                        ? `${style.itemActive} ${activeBar}`
                        : style.itemIdle
                    } ${collapsed ? "justify-center px-0" : ""}`}
                  >
                    {item.icon && (
                      <span
                        className={`shrink-0 ${
                          active || childActive ? style.iconActive : style.icon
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
                        {typeof item.badge === "number" && item.badge > 0 && (
                          <CountBadge
                            count={item.badge}
                            tone={item.badgeTone}
                            variant={variant}
                          />
                        )}
                        {hasChildren && (
                          <Chevron
                            className={`h-3.5 w-3.5 shrink-0 transition-transform ${style.chevron} ${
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
                                className={`flex w-full items-center gap-2 px-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4b060]/70 ${style.subItem} ${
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
          </div>
        ))}
      </nav>

      {/* User */}
      <div className={style.user}>
        <button
          type="button"
          className={`flex w-full items-center gap-2 px-1.5 py-1.5 ${style.userWrap}`}
        >
          <span
            className={`grid shrink-0 place-items-center rounded-full font-bold ${style.avatar} ${
              dense ? "h-6 w-6 text-[9px]" : "h-7 w-7 text-[10px]"
            }`}
          >
            {user.initial}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 text-start">
              <span className={`block truncate ${style.userName}`}>
                {user.name}
              </span>
              <span className={`block truncate ${style.userRole}`}>
                {user.role}
              </span>
            </span>
          )}
          {!collapsed && <ChevronDown className="h-3.5 w-3.5 opacity-50" />}
        </button>
      </div>
    </aside>
  );
}

export default AppSidebar;
