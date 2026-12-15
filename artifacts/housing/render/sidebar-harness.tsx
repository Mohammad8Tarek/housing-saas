/**
 * Screenshot harness for the real sidebar + command palette.
 *
 * It imports the components the app uses (not a copy), gives them the props the
 * app will give them, and renders them on the app's own stylesheet. Open with
 * #palette to see the command palette over the same layout.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  BedDouble,
  CalendarCheck,
  ConciergeBell,
  Sparkles,
  ShoppingCart,
  Truck,
  Boxes,
  FileBarChart,
  Settings,
  Users,
} from "lucide-react";
import {
  AppSidebar,
  type SidebarSection,
} from "@/components/layout/app-sidebar";
import { CommandPalette } from "@/components/layout/command-palette";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./harness.css";

const sections: SidebarSection[] = [
  {
    id: "overview",
    label: "Overview",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        labelSecondary: "الرئيسية",
        href: "/dashboard",
        icon: <LayoutDashboard className="h-4 w-4" />,
      },
    ],
  },
  {
    id: "front-office",
    label: "Front Office",
    items: [
      {
        id: "front-office",
        label: "Front Desk",
        labelSecondary: "الاستقبال",
        icon: <ConciergeBell className="h-4 w-4" />,
        children: [
          { href: "/front-desk/arrivals", label: "Arrivals · الوصول" },
          { href: "/front-desk/departures", label: "Departures · المغادرة" },
          { href: "/front-desk/in-house", label: "In-house guests" },
        ],
      },
      {
        id: "reservations",
        label: "Reservations",
        labelSecondary: "الحجوزات",
        href: "/accommodation/reservations",
        icon: <CalendarCheck className="h-4 w-4" />,
        badge: 6,
      },
    ],
  },
  {
    id: "rooms",
    label: "Property",
    items: [
      {
        id: "housekeeping",
        label: "Housekeeping",
        labelSecondary: "التدبير الفندقي",
        href: "/housekeeping",
        icon: <Sparkles className="h-4 w-4" />,
      },
      {
        id: "rooms-list",
        label: "Rooms & Beds",
        labelSecondary: "الغرف والأسرّة",
        href: "/housing",
        icon: <BedDouble className="h-4 w-4" />,
      },
    ],
  },
  {
    id: "supply",
    label: "Supply Chain",
    items: [
      {
        id: "suppliers",
        label: "Suppliers",
        labelSecondary: "الموردون",
        href: "/suppliers",
        icon: <Truck className="h-4 w-4" />,
        children: [
          { href: "/suppliers", label: "Supplier Directory" },
          { href: "/suppliers/cost-centers", label: "Cost Centres" },
        ],
      },
      {
        id: "procurement",
        label: "Procurement",
        labelSecondary: "المشتريات",
        href: "/procurement/requests",
        icon: <ShoppingCart className="h-4 w-4" />,
        children: [
          {
            href: "/procurement/requests",
            label: "Purchase Requests",
            badge: 4,
            badgeTone: "gold",
          },
          {
            href: "/procurement/orders",
            label: "Purchase Orders",
            badge: 2,
            badgeTone: "gold",
          },
          {
            href: "/procurement/invoices",
            label: "Supplier Invoices",
            badge: 1,
          },
          {
            href: "/procurement/match",
            label: "Three-Way Match",
            badge: 1,
            badgeTone: "red",
          },
        ],
      },
      {
        id: "inventory",
        label: "Inventory",
        labelSecondary: "المخزن",
        href: "/inventory",
        icon: <Boxes className="h-4 w-4" />,
        children: [
          { href: "/inventory", label: "Store Overview" },
          { href: "/inventory/items", label: "Items" },
          {
            href: "/inventory/moves",
            label: "Stock Ledger",
            badge: 3,
            badgeTone: "red",
          },
        ],
      },
    ],
  },
  {
    id: "admin",
    label: "Administration",
    items: [
      {
        id: "reports",
        label: "Reports & Audit",
        labelSecondary: "التقارير",
        href: "/reports",
        icon: <FileBarChart className="h-4 w-4" />,
      },
      {
        id: "users",
        label: "Users & Roles",
        labelSecondary: "المستخدمون",
        href: "/users",
        icon: <Users className="h-4 w-4" />,
      },
      {
        id: "settings",
        label: "Settings",
        labelSecondary: "الإعدادات",
        href: "/settings",
        icon: <Settings className="h-4 w-4" />,
      },
    ],
  },
];

const property = {
  name: "Demo · Marina Hotel",
  sub: "Alexandria · 250 beds",
  initial: "M",
};

const user = { name: "Mohamed Tarek", role: "General Manager", initial: "MT" };

function Panel({
  children,
  caption,
  width,
}: {
  children: React.ReactNode;
  caption: string;
  width?: number;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex overflow-hidden rounded-2xl border bg-background shadow-[0_18px_40px_-22px_rgba(15,42,68,0.5)]"
        style={{ height: 800, width: width ?? 560 }}
      >
        {children}
      </div>
      <p className="px-1 text-[11px] text-muted-foreground">{caption}</p>
    </div>
  );
}

function Content({ title, ar }: { title: string; ar?: string }) {
  return (
    <div className="min-w-0 flex-1 p-5" dir={ar ? "rtl" : "ltr"}>
      <p className="text-[11px] text-muted-foreground">
        {ar ? "سلسلة التوريد / المشتريات" : "Supply Chain / Procurement"}
      </p>
      <h1 className="mt-1 text-xl font-bold">{title}</h1>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="rounded-lg border p-3">
            <div className="h-2 w-16 rounded bg-muted" />
            <div className="mt-2 h-4 w-10 rounded bg-muted-foreground/20" />
          </div>
        ))}
      </div>
      <div className="mt-3 space-y-2 rounded-lg border p-3">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="flex items-center gap-3">
            <div className="h-2 flex-1 rounded bg-muted" />
            <div className="h-2 w-16 rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Harness() {
  const paletteOpen = window.location.hash.includes("palette");
  const [open, setOpen] = useState(paletteOpen);
  const [collapsed, setCollapsed] = useState(false);

  const pages = sections.flatMap((section) =>
    section.items.flatMap((item) => [
      ...(item.href
        ? [
            {
              href: item.href,
              label: item.label,
              labelSecondary: item.labelSecondary,
              section: section.label,
            },
          ]
        : []),
      ...(item.children ?? []).map((child) => ({
        href: child.href,
        label: child.label,
        section: `${section.label} · ${item.label}`,
      })),
    ]),
  );

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-[#eef1f5] p-6">
        <div className="mb-4 flex items-baseline gap-3">
          <h1 className="text-base font-bold">
            BedOps · sidebar + command palette (rendered from the real
            components)
          </h1>
          <span className="text-[11px] text-muted-foreground">
            shadcn inset pattern · grouped sections · collapsible submenus ·
            count badges · ⌘K palette
          </span>
        </div>
        <div className="flex gap-6">
          <Panel caption="Expanded · LTR · active item and its group open">
            <AppSidebar
              sections={sections}
              activePath="/procurement/requests"
              property={property}
              user={user}
              onSelect={() => {}}
              onOpenSearch={() => setOpen(true)}
            />
            <Content title="Purchase Requests" />
          </Panel>
          <Panel
            caption="Collapsed · icons only, tooltips on hover"
            width={250}
          >
            <AppSidebar
              sections={sections}
              activePath="/procurement/requests"
              property={property}
              user={user}
              collapsed
              onToggleCollapsed={() => setCollapsed(!collapsed)}
              onSelect={() => {}}
            />
          </Panel>
          <Panel
            caption="RTL · Arabic first, mirrored chevrons and rail"
            width={560}
          >
            <AppSidebar
              sections={sections}
              activePath="/inventory/moves"
              property={{
                name: "ديمو · فندق المارينا",
                sub: "الإسكندرية · ٢٥٠ سرير",
                initial: "م",
              }}
              user={{ name: "محمد طارق", role: "المدير العام", initial: "م ت" }}
              rtl
              onSelect={() => {}}
            />
            <Content title="سجل حركة المخزن" ar />
          </Panel>
        </div>

        <CommandPalette
          open={open}
          onOpenChange={setOpen}
          pages={pages}
          properties={[
            {
              id: 1,
              name: "Demo · Marina Hotel",
              sub: "Alexandria · 250 beds",
            },
            { id: 2, name: "Demo · Nile Hotel", sub: "Cairo · 180 beds" },
            { id: 3, name: "Taal Housing", sub: "Alexandria · staff housing" },
          ]}
          onSelectPage={() => setOpen(false)}
          onSelectProperty={() => setOpen(false)}
        />
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
