import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { Printer, Loader2 } from "lucide-react";
import { formatDate } from "@/lib/date-utils";
import { showPrintPreview } from "@/lib/print-preview";
import {
  buildGroupedRosterHtml,
  type RosterColumn,
  type RosterGroup,
} from "../utils/grouped-roster-report";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@workspace/report-rows/profile-display-utils";

export type GroupedReportKind =
  | "company"
  | "nationality"
  | "overstay"
  | "checkout";

interface GroupedReportTabProps {
  kind: GroupedReportKind;
  ar: boolean;
  activePropertyId?: number | null | string;
  properties: any[];
  settings?: any;
  onRegisterExport?: (handlers: {
    exportExcel?: () => void;
    exportPDF?: () => void;
  }) => void;
}

const dayDiff = (iso: any): number | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - d.getTime()) / 86_400_000);
};

export function GroupedReportTab({
  kind,
  ar,
  activePropertyId,
  properties,
  settings,
  onRegisterExport,
}: GroupedReportTabProps) {
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const isCheckout = kind === "checkout";

  const propertyId =
    typeof activePropertyId === "number"
      ? activePropertyId
      : properties?.[0]?.id;
  const propObj = properties?.find((p: any) => p.id === propertyId);

  // Checkout log reads the assignment history (departed stays); the other
  // three kinds read the active housing breakdown.
  const { data, isLoading } = useQuery({
    queryKey: isCheckout
      ? ["/api/assignments/history", propertyId, "checkout-log"]
      : ["/api/dashboard/housing-breakdown", propertyId, "grouped"],
    queryFn: async () => {
      const url = isCheckout
        ? `/api/assignments/history?propertyId=${propertyId}&status=CHECKED_OUT&limit=1000`
        : `/api/dashboard/housing-breakdown?propertyId=${propertyId}`;
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch report data");
      return res.json();
    },
    enabled: !!propertyId,
    staleTime: 15000,
  });

  // Flatten residents with room context (breakdown kinds), or map history rows.
  // Names/job/department resolve through the shared bilingual helpers so Arabic
  // mode shows Arabic (transliterating names and dictionary-translating titles
  // when the stored Arabic fields are empty) — consistent with every other
  // report in the center.
  const residents = useMemo(() => {
    const nameOf = (p: any) => {
      const dn = getProfileDisplayName(p, ar);
      return dn && dn !== "—" ? dn : p?.profileCode || p?.profileId || "—";
    };
    if (isCheckout) {
      return (data?.data || []).map((row: any) => ({
        name: nameOf({
          firstName: row.profileFirstName,
          lastName: row.profileLastName,
          thirdName: row.profileThirdName,
          fourthName: row.profileFourthName,
          firstNameAr: row.profileFirstNameAr,
          lastNameAr: row.profileLastNameAr,
          thirdNameAr: row.profileThirdNameAr,
          fourthNameAr: row.profileFourthNameAr,
          fullName: row.profileFullName,
          fullNameAr: row.profileFullNameAr,
          name: row.profileName,
          profileId: row.profileCode,
        }),
        roomNumber: row.roomNumber,
        buildingName: row.buildingName,
        nationalId: row.profileNationalId,
        nationality: row.profileNationality,
        department: row.profileDepartment,
        departmentAr: row.profileDepartmentAr,
        jobTitle: row.profileJobTitle,
        jobTitleAr: row.profileJobTitleAr,
        checkInDate: row.checkInDate,
        checkOutDate: row.checkOutDate,
        checkOutReason: row.checkOutReason,
      }));
    }
    const out: any[] = [];
    for (const b of data?.buildings || [])
      for (const f of b.floors || [])
        for (const r of f.rooms || [])
          for (const res of r.residents || [])
            out.push({
              ...res,
              name: nameOf(res),
              buildingName: b.name,
              floorNumber: f.floorNumber,
              roomNumber: r.roomNumber,
            });
    return out;
  }, [data, ar]);

  const titles: Record<
    GroupedReportKind,
    { ar: string; en: string; sub: string; subEn: string }
  > = {
    company: {
      ar: "كشف إشغال الشركات",
      en: "Company Occupancy Roster",
      sub: "المقيمون مجمّعون حسب شركة التوريد / المقاول",
      subEn: "Residents grouped by contractor / company",
    },
    nationality: {
      ar: "كشف الجنسيات",
      en: "Nationalities Roster",
      sub: "المقيمون مجمّعون حسب الجنسية",
      subEn: "Residents grouped by nationality",
    },
    overstay: {
      ar: "تقرير الإقامات المتجاوزة",
      en: "Overstay Report",
      sub: "مقيمون تجاوزوا تاريخ المغادرة المتوقع ولا زالوا مسكّنين",
      subEn: "Residents past their expected check-out, still in-house",
    },
    checkout: {
      ar: "سجل المغادرات بالسبب",
      en: "Checkout Log by Reason",
      sub: "من غادر السكن ومتى ولماذا، مجمّعاً حسب سبب المغادرة",
      subEn: "Who checked out, when and why — grouped by reason",
    },
  };
  const t = titles[kind];

  // Build groups + columns per kind, honoring search
  const { groups, columns, screenCount } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (res: any) =>
      !q ||
      [
        res.name,
        res.nationalId,
        res.companyName,
        res.nationality,
        res.jobTitle,
        res.jobTitleAr,
        res.department,
        res.departmentAr,
        res.roomNumber,
        res.buildingName,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));

    let rows = residents.filter(match);

    let cols: RosterColumn[];
    let grouped: RosterGroup[];

    if (kind === "checkout") {
      // Date-range filter on the checkout date (inclusive).
      const from = fromDate ? new Date(fromDate) : null;
      const to = toDate ? new Date(toDate) : null;
      if (to) to.setHours(23, 59, 59, 999);
      rows = rows.filter((r: any) => {
        if (!from && !to) return true;
        const d = r.checkOutDate ? new Date(r.checkOutDate) : null;
        if (!d || isNaN(d.getTime())) return false;
        if (from && d < from) return false;
        if (to && d > to) return false;
        return true;
      });
      cols = [
        { header: ar ? "الاسم" : "Name", key: "name" },
        { header: ar ? "المبنى / الغرفة" : "Building / Room", key: "loc" },
        { header: ar ? "القسم" : "Dept", key: "dept" },
        {
          header: ar ? "تاريخ التسكين" : "Check-in",
          key: "checkin",
          align: "center",
          width: "80px",
        },
        {
          header: ar ? "تاريخ المغادرة" : "Checkout",
          key: "checkout",
          align: "center",
          width: "80px",
        },
      ];
      const byR = new Map<string, any[]>();
      for (const r of rows) {
        const key =
          (r.checkOutReason && String(r.checkOutReason).trim()) ||
          (ar ? "بدون سبب مُسجَّل" : "No reason recorded");
        const list = byR.get(key) || [];
        list.push({
          name: r.name,
          loc: `${r.buildingName || "—"} / ${r.roomNumber || "—"}`,
          dept: getProfileDisplayDepartment(r, ar),
          checkin: formatDate(r.checkInDate, ""),
          checkout: formatDate(r.checkOutDate, ""),
        });
        byR.set(key, list);
      }
      grouped = Array.from(byR.entries())
        .sort((a, z) => z[1].length - a[1].length)
        .map(([label, rws]) => ({
          label: `${ar ? "السبب" : "Reason"}: ${label}`,
          meta: `${ar ? "عدد" : "Count"}: ${rws.length}`,
          rows: rws,
        }));
    } else if (kind === "overstay") {
      rows = rows.filter((r: any) => {
        const over = dayDiff(r.expectedCheckOutDate);
        return over != null && over > 0;
      });
      cols = [
        { header: ar ? "الاسم" : "Name", key: "name" },
        {
          header: ar ? "الغرفة" : "Room",
          key: "room",
          align: "center",
          width: "70px",
        },
        {
          header: ar ? "تاريخ التسكين" : "Check-in",
          key: "checkin",
          align: "center",
          width: "80px",
        },
        {
          header: ar ? "المغادرة المتوقعة" : "Expected out",
          key: "expected",
          align: "center",
          width: "85px",
        },
        {
          header: ar ? "أيام التأخير" : "Days over",
          key: "over",
          align: "center",
          width: "60px",
        },
        { header: ar ? "الشركة" : "Company", key: "company" },
      ];
      // group by building
      const byB = new Map<string, any[]>();
      for (const r of rows) {
        const key = r.buildingName || (ar ? "غير محدد" : "Unassigned");
        const list = byB.get(key) || [];
        list.push({
          name: r.name,
          room: r.roomNumber,
          checkin: formatDate(r.checkInDate, ""),
          expected: formatDate(r.expectedCheckOutDate, ""),
          over: dayDiff(r.expectedCheckOutDate),
          company: r.companyName,
        });
        byB.set(key, list);
      }
      grouped = Array.from(byB.entries())
        .sort((a, z) => a[0].localeCompare(z[0]))
        .map(([label, rws]) => ({
          label: `${ar ? "مبنى" : "Building"}: ${label}`,
          meta: `${ar ? "عدد" : "Count"}: ${rws.length}`,
          rows: rws,
        }));
    } else {
      const groupKey = kind === "company" ? "companyName" : "nationality";
      cols =
        kind === "company"
          ? [
              { header: ar ? "الاسم" : "Name", key: "name" },
              { header: ar ? "الوظيفة" : "Job", key: "job" },
              { header: ar ? "القسم" : "Dept", key: "dept" },
              {
                header: ar ? "المبنى / الغرفة" : "Building / Room",
                key: "loc",
              },
              {
                header: ar ? "رقم البطاقة" : "National ID",
                key: "nid",
                mono: true,
              },
              { header: ar ? "الجنسية" : "Nationality", key: "nat" },
            ]
          : [
              { header: ar ? "الاسم" : "Name", key: "name" },
              { header: ar ? "الشركة" : "Company", key: "company" },
              { header: ar ? "القسم" : "Dept", key: "dept" },
              {
                header: ar ? "المبنى / الغرفة" : "Building / Room",
                key: "loc",
              },
              {
                header: ar ? "رقم البطاقة" : "National ID",
                key: "nid",
                mono: true,
              },
            ];
      const byG = new Map<string, any[]>();
      for (const r of rows) {
        const key =
          (r[groupKey] && String(r[groupKey]).trim()) ||
          (ar ? "غير محدد" : "Unspecified");
        const list = byG.get(key) || [];
        list.push({
          name: r.name,
          job: getProfileDisplayJobTitle(r, ar),
          dept: getProfileDisplayDepartment(r, ar),
          company: r.companyName,
          nat: r.nationality,
          loc: `${r.buildingName || "—"} / ${r.roomNumber || "—"}`,
          nid: r.nationalId,
        });
        byG.set(key, list);
      }
      grouped = Array.from(byG.entries())
        .sort((a, z) => z[1].length - a[1].length)
        .map(([label, rws]) => ({
          label,
          meta: `${ar ? "عدد" : "Count"}: ${rws.length}`,
          rows: rws,
        }));
    }

    const count = grouped.reduce((n, g) => n + g.rows.length, 0);
    return { groups: grouped, columns: cols, screenCount: count };
  }, [residents, kind, search, ar, fromDate, toDate]);

  const handlePrint = async () => {
    if (!groups.length) {
      toast.warning(ar ? "لا توجد بيانات للطباعة" : "No data to print");
      return;
    }
    const period =
      isCheckout && (fromDate || toDate)
        ? `${ar ? "الفترة" : "Period"}: ${fromDate ? formatDate(fromDate, "") : "…"} → ${toDate ? formatDate(toDate, "") : "…"}`
        : "";
    try {
      const html = await buildGroupedRosterHtml({
        title: ar ? t.ar : t.en,
        subtitle: [ar ? t.sub : t.subEn, period].filter(Boolean).join(" · "),
        columns,
        groups,
        propertyName: propObj?.name || "",
        propertyLogoUrl: (propObj as any)?.logo || "",
        settings,
        language: ar ? "ar" : "en",
        embed: true,
      });
      showPrintPreview(html);
    } catch {
      toast.error(ar ? "تعذّر تجهيز التقرير" : "Failed to prepare report");
    }
  };

  useEffect(() => {
    onRegisterExport?.({ exportPDF: handlePrint });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRegisterExport, groups, ar]);

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border/70 rounded-xl p-4 shadow-xs">
        <h2 className="text-base font-bold text-foreground">
          {ar ? t.ar : t.en}
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {ar ? t.sub : t.subEn}
        </p>
      </div>

      <div className="bg-card border border-border/70 rounded-xl p-3 shadow-xs flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <DebouncedSearchInput
            className="w-full sm:w-64"
            value={search}
            onDebouncedChange={setSearch}
            delay={300}
            placeholder={
              ar
                ? "بحث بالاسم / الشركة / البطاقة..."
                : "Search name / company / ID..."
            }
          />
          {isCheckout && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{ar ? "من" : "From"}</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2 text-foreground"
                aria-label={ar ? "من تاريخ" : "From date"}
              />
              <span>{ar ? "إلى" : "To"}</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2 text-foreground"
                aria-label={ar ? "إلى تاريخ" : "To date"}
              />
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {ar ? "النتائج" : "Results"}: <strong>{screenCount}</strong>
            {" · "}
            {ar ? "مجموعات" : "Groups"}: <strong>{groups.length}</strong>
          </span>
          <Button
            onClick={handlePrint}
            disabled={isLoading}
            className="gap-1.5"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            {ar ? "معاينة وطباعة" : "Preview & Print"}
          </Button>
        </div>
      </div>

      <div className="bg-card border border-border/70 rounded-xl overflow-hidden shadow-xs">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            {ar ? "جارٍ التحميل..." : "Loading..."}
          </div>
        ) : groups.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            {kind === "overstay"
              ? ar
                ? "لا توجد إقامات متجاوزة 🎉"
                : "No overdue stays 🎉"
              : ar
                ? "لا توجد بيانات مطابقة"
                : "No matching data"}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-center w-8">
                    {ar ? "م" : "#"}
                  </th>
                  {columns.map((c) => (
                    <th key={c.key} className="px-2 py-2 text-start">
                      {c.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <GroupBlock key={g.label} group={g} columns={columns} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

let runningSerial = { n: 0 };
function GroupBlock({
  group,
  columns,
}: {
  group: RosterGroup;
  columns: RosterColumn[];
}) {
  return (
    <>
      <tr className="bg-slate-700 text-white">
        <td colSpan={columns.length + 1} className="px-2 py-1.5 font-bold">
          <span>{group.label}</span>
          {group.meta && (
            <span className="float-start ms-3 font-semibold opacity-90 text-xs">
              {group.meta}
            </span>
          )}
        </td>
      </tr>
      {group.rows.map((r, i) => (
        <tr key={i} className="border-b even:bg-muted/20">
          <td className="px-2 py-1.5 text-center text-muted-foreground font-semibold">
            {i + 1}
          </td>
          {columns.map((c) => (
            <td
              key={c.key}
              className={`px-2 py-1.5 ${c.mono ? "font-mono text-xs whitespace-nowrap" : ""} ${c.align === "center" ? "text-center" : "text-start"}`}
            >
              {r[c.key] === null || r[c.key] === undefined || r[c.key] === ""
                ? "—"
                : String(r[c.key])}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
