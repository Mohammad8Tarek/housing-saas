import { pageName } from "@/config/page-names";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { useProperty } from "@/context/PropertyContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ColumnChooser,
  useColumnVisibility,
  type ColDef,
} from "@/components/ui/column-chooser";
import { TableSkeleton } from "@/components/ui/page-states";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import {
  Breadcrumb,
  ChipsBar,
  EmptySearch,
  Field,
  SearchPanel,
  TitleBar,
  formatDay,
  formatStay,
  type IWantTo,
} from "@/components/opera/OperaShell";
import { NoPropertyCard, useFrontOffice } from "./shared";

import { showApiError } from "@/lib/api-error";
/**
 * One screen, five lists: Arrivals, Departures, In House, Room Assignment and
 * Manage Reservation are the same Opera shell with different filters, columns
 * and one task action. Nothing loads until the user searches.
 */

export type DeskItem = {
  id: number;
  firstName: string;
  lastName: string;
  company: string;
  roomType: string;
  roomId: number | null;
  roomNumber: string | null;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  state: string;
  nights: number;
  createdAt: string | null;
  createdBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  phone: string;
};

export type FilterField = {
  key: string;
  en: string;
  ar: string;
  kind: "text" | "date" | "check" | "select";
  col: 1 | 2 | 3;
  advanced?: boolean;
  options?: Array<{ value: string; en: string; ar: string }>;
};

export type DeskColumn = {
  key: string;
  en: string;
  ar: string;
  defaultVisible?: boolean;
  fixed?: boolean;
  align?: "end";
  render: (
    it: DeskItem,
    ctx: {
      ar: boolean;
      propertySlug?: string;
      assign?: (it: DeskItem) => void;
    },
  ) => ReactNode;
};

export const STATE_LABELS: Record<
  string,
  { en: string; ar: string; cls: string }
> = {
  ARRIVAL: {
    en: "Arrival",
    ar: "وصول",
    cls: "border-sky-300 bg-sky-50 text-sky-800",
  },
  DEPARTURE: {
    en: "Departure",
    ar: "مغادرة",
    cls: "border-status-low-text/40 bg-status-low-bg text-amber-900",
  },
  IN_HOUSE: {
    en: "In House",
    ar: "مقيم حالياً",
    cls: "border-status-approved-text/40 bg-status-approved-bg text-status-approved-text",
  },
  CHECKED_IN: {
    en: "Checked In",
    ar: "تم التسكين",
    cls: "border-status-approved-text/40 bg-status-approved-bg text-status-approved-text",
  },
  CHECKED_OUT: {
    en: "Checked Out",
    ar: "تم المغادرة",
    cls: "border-slate-300 bg-slate-50 text-slate-700",
  },
  CANCELLED: {
    en: "Cancelled",
    ar: "ملغي",
    cls: "border-status-rejected-text/40 bg-status-rejected-bg text-status-rejected-text",
  },
  NO_SHOW: {
    en: "No Show",
    ar: "لم يحضر",
    cls: "border-orange-300 bg-orange-50 text-orange-900",
  },
  WAITLIST: {
    en: "Waitlist",
    ar: "قائمة الانتظار",
    cls: "border-violet-300 bg-violet-50 text-violet-800",
  },
};

export function StateBadge({ state, ar }: { state: string; ar: boolean }) {
  const s = STATE_LABELS[state];
  return (
    <Badge variant="outline" className={`text-xs ${s?.cls ?? ""}`}>
      {s ? (ar ? s.ar : s.en) : state}
    </Badge>
  );
}

export const fullName = (it: DeskItem) =>
  `${it.lastName}${it.firstName ? `, ${it.firstName}` : ""}`;

/** The grid columns every list shares; a screen picks and orders them. */
export const COMMON_COLUMNS: Record<string, DeskColumn> = {
  confirmation: {
    key: "confirmation",
    en: "Confirmation Number",
    ar: "رقم التأكيد",
    fixed: true,
    render: (it) => <span className="font-mono text-xs">{it.id}</span>,
  },
  name: {
    key: "name",
    en: "Name",
    ar: "الاسم",
    fixed: true,
    render: (it) => <span className="font-medium">{fullName(it)}</span>,
  },
  company: {
    key: "company",
    en: "Company",
    ar: "الشركة",
    render: (it) => it.company || "—",
  },
  stay: {
    key: "stay",
    en: "Stay Date",
    ar: "تاريخ الإقامة",
    render: (it, { ar }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatStay(it.checkInDate, it.checkOutDate, it.nights, ar)}
      </span>
    ),
  },
  arrival: {
    key: "arrival",
    en: "Arrival",
    ar: "الوصول",
    render: (it, { ar }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatDay(it.checkInDate, ar)}
      </span>
    ),
  },
  departure: {
    key: "departure",
    en: "Departure",
    ar: "المغادرة",
    render: (it, { ar }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatDay(it.checkOutDate, ar)}
      </span>
    ),
  },
  roomType: {
    key: "roomType",
    en: "Room Type",
    ar: "نوع الغرفة",
    render: (it) => it.roomType || "—",
  },
  room: {
    key: "room",
    en: "Room",
    ar: "الغرفة",
    // The room the guest is in opens the room, the same as every other list.
    render: (it, { propertySlug }) =>
      it.roomId && it.roomNumber ? (
        <Link
          href={`/${propertySlug || "all"}/housing/rooms/${it.roomId}`}
          className="underline decoration-dotted underline-offset-4 hover:text-primary tabular-nums"
        >
          {it.roomNumber}
        </Link>
      ) : (
        (it.roomNumber ?? "—")
      ),
  },
  status: {
    key: "status",
    en: "Status",
    ar: "الحالة",
    render: (it, { ar }) => <StateBadge state={it.state} ar={ar} />,
  },
  phone: {
    key: "phone",
    en: "Phone",
    ar: "الهاتف",
    defaultVisible: false,
    render: (it) => it.phone || "—",
  },
  createdOn: {
    key: "createdOn",
    en: "Created On",
    ar: "أُنشئ في",
    defaultVisible: false,
    render: (it) => (it.createdAt ? formatDay(it.createdAt) : "—"),
  },
  createdBy: {
    key: "createdBy",
    en: "Created By",
    ar: "أنشأه",
    defaultVisible: false,
    render: (it) => it.createdBy || "—",
  },
  cancelledOn: {
    key: "cancelledOn",
    en: "Cancelled On",
    ar: "أُلغي في",
    defaultVisible: false,
    render: (it) => (it.cancelledAt ? formatDay(it.cancelledAt) : "—"),
  },
  cancelledBy: {
    key: "cancelledBy",
    en: "Cancelled By",
    ar: "ألغاه",
    defaultVisible: false,
    render: (it) => it.cancelledBy || "—",
  },
};

export type DeskScreenConfig = {
  list: "arrivals" | "departures" | "in-house" | "unassigned" | "all";
  crumb: { en: string; ar: string };
  title: { en: string; ar: string };
  help: { en: string; ar: string };
  empty: { en: string; ar: string };
  fields: FilterField[];
  columns: DeskColumn[];
  sorts: Array<{ value: string; en: string; ar: string }>;
  defaultSort: string;
  /** Show "Assign Room" on arrivals without a room. */
  assignRoom?: boolean;
  /** Basic / Advanced toggle (Manage Reservation). */
  advancedToggle?: boolean;
  /** Static chips that describe the list itself (Room Assignment). */
  contextChips?: Array<{
    en: string;
    ar: string;
    valueEn: string;
    valueAr: string;
  }>;
  /** Chip for the business date the list defaults to. */
  dateChip?: { en: string; ar: string };
};

export const TEXT = (
  key: string,
  en: string,
  ar: string,
  col: 1 | 2 | 3,
  advanced = false,
): FilterField => ({
  key,
  en,
  ar,
  kind: "text",
  col,
  advanced,
});

type Response = {
  businessDate: string;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  reservations: DeskItem[];
};

export default function DeskListScreen({
  config,
}: {
  config: DeskScreenConfig;
}) {
  const { ar, propertyId, api } = useFrontOffice();
  const { propertySlug } = useProperty();
  const { can } = usePermission();
  const canEdit = can("front_office", "edit");
  const base = `/${propertySlug || "all"}`;

  const [values, setValues] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<Record<string, string> | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [sort, setSort] = useState(config.defaultSort);
  const [limit, setLimit] = useState(100);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(false);

  const colDefs: ColDef[] = config.columns.map((c) => ({
    key: c.key,
    label: c.en,
    labelAr: c.ar,
    defaultVisible: c.defaultVisible,
    fixed: c.fixed,
  }));
  const cv = useColumnVisibility(colDefs);

  const [assignFor, setAssignFor] = useState<DeskItem | null>(null);
  const [roomNumber, setRoomNumber] = useState("");
  const [assigning, setAssigning] = useState(false);

  const run = useCallback(
    async (
      filters: Record<string, string>,
      opts: { sort: string; limit: number; page: number },
    ) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          list: config.list,
          sort: opts.sort,
          limit: String(opts.limit),
          page: String(opts.page),
        });
        for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
        const res = await api(
          `/api/front-office/desk/reservations?${qs.toString()}`,
        );
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || "Failed to load the list");
        setData(body);
      } catch (err: any) {
        setData(null);
        showApiError(err, "Failed to load the list");
      } finally {
        setLoading(false);
      }
    },
    [api, config.list],
  );

  const search = () => {
    const snapshot = { ...values };
    setApplied(snapshot);
    setCollapsed(true);
    setPage(1);
    void run(snapshot, { sort, limit, page: 1 });
  };

  const reset = () => {
    setValues({});
    setApplied(null);
    setData(null);
    setCollapsed(false);
  };

  const assign = async () => {
    if (!assignFor) return;
    setAssigning(true);
    try {
      const res = await api(
        `/api/front-office/desk/reservations/${assignFor.id}/room`,
        {
          method: "PATCH",
          body: JSON.stringify({ roomNumber: roomNumber.trim() }),
        },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Failed to assign the room");
      toast.success(
        ar
          ? `تم تعيين الغرفة ${body.roomNumber}`
          : `Room ${body.roomNumber} assigned`,
      );
      setAssignFor(null);
      setRoomNumber("");
      if (applied) await run(applied, { sort, limit, page });
    } catch (err: any) {
      showApiError(err, "Failed to assign the room");
    } finally {
      setAssigning(false);
    }
  };

  const columns = useMemo(() => {
    const cols = config.columns.filter((c) => cv.isVisible(c.key));
    return cols;
  }, [config.columns, cv]);

  const iWantTo: IWantTo[] = [
    {
      label: pageName("manageReservations", ar),
      href: `${base}/front-desk/manage-reservation`,
    },
    {
      label: pageName("roomAssignment", ar),
      href: `${base}/front-desk/room-assignment`,
    },
    {
      label: pageName("guestBilling", ar),
      href: `${base}/front-office/billing`,
    },
    {
      label: pageName("endOfDay", ar),
      href: `${base}/front-office/end-of-day`,
    },
  ];

  const visibleFields = config.fields.filter((f) => advanced || !f.advanced);
  const optLabel = (f: FilterField, v: string) => {
    const o = f.options?.find((x) => x.value === v);
    return o ? (ar ? o.ar : o.en) : v;
  };

  const renderField = (f: FilterField) => {
    const label = ar ? f.ar : f.en;
    const v = values[f.key] ?? "";
    const set = (nv: string) => setValues((s) => ({ ...s, [f.key]: nv }));
    if (f.kind === "check") {
      return (
        <label key={f.key} className="flex items-center gap-2 pt-5 text-xs">
          <input
            type="checkbox"
            checked={v === "true"}
            onChange={(e) => set(e.target.checked ? "true" : "")}
          />
          {label}
        </label>
      );
    }
    return (
      <Field key={f.key} label={label}>
        {f.kind === "select" ? (
          <select
            value={v}
            onChange={(e) => set(e.target.value)}
            className="h-8 w-full rounded-md border bg-background px-2 text-xs"
          >
            <option value="">{ar ? "الكل" : "All"}</option>
            {f.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {ar ? o.ar : o.en}
              </option>
            ))}
          </select>
        ) : (
          <Input
            type={f.kind === "date" ? "date" : "text"}
            value={v}
            onChange={(e) => set(e.target.value)}
            className="h-8 text-xs"
          />
        )}
      </Field>
    );
  };

  const chips = useMemo(() => {
    const out: Array<{ label: string; value: string }> = [];
    for (const c of config.contextChips ?? [])
      out.push({ label: ar ? c.ar : c.en, value: ar ? c.valueAr : c.valueEn });
    if (
      config.dateChip &&
      data &&
      !applied?.arrivalFrom &&
      !applied?.departureFrom
    )
      out.push({
        label: ar ? config.dateChip.ar : config.dateChip.en,
        value: formatDay(data.businessDate, ar),
      });
    for (const f of config.fields) {
      const v = applied?.[f.key];
      if (!v) continue;
      out.push({
        label: ar ? f.ar : f.en,
        value:
          f.kind === "check"
            ? ar
              ? "نعم"
              : "Yes"
            : f.kind === "date"
              ? formatDay(v, ar)
              : optLabel(f, v),
      });
    }
    if (out.length === 0)
      out.push({
        label: ar ? "\u0627\u0644\u0642\u0627\u0626\u0645\u0629" : "List",
        value: ar ? config.title.ar : config.title.en,
      });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, data, ar, config]);

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  const title = ar ? config.title.ar : config.title.en;
  const cols: ReactNode[] = [1, 2, 3].map((n) => (
    <>{visibleFields.filter((f) => f.col === n).map(renderField)}</>
  ));

  return (
    <div className="space-y-4 p-4 md:p-6" dir={ar ? "rtl" : "ltr"}>
      <Breadcrumb
        items={[
          {
            label: ar ? "لوحة القيادة" : "Dashboard",
            href: `${base}/dashboard`,
          },
          { label: ar ? config.crumb.ar : config.crumb.en },
          { label: title },
        ]}
      />
      <TitleBar
        title={title}
        ar={ar}
        iWantTo={iWantTo}
        helpText={ar ? config.help.ar : config.help.en}
      />

      {applied && collapsed ? (
        <ChipsBar
          chips={chips}
          ar={ar}
          onModify={() => setCollapsed(false)}
          onSearch={search}
        />
      ) : (
        <SearchPanel
          title={ar ? "بحث" : "Search"}
          ar={ar}
          collapsed={false}
          onToggle={() => applied && setCollapsed(true)}
          columns={cols}
          onReset={reset}
          onSearch={search}
          searching={loading}
          headerExtra={
            config.advancedToggle ? (
              <button
                type="button"
                className="text-xs underline"
                onClick={() => setAdvanced((v) => !v)}
              >
                {advanced
                  ? ar
                    ? "الانتقال إلى البحث الأساسي"
                    : "Go to Basic Search"
                  : ar
                    ? "الانتقال إلى البحث المتقدم"
                    : "Go to Advanced Search"}
              </button>
            ) : undefined
          }
        />
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">
              {ar ? "ترتيب حسب" : "Sort By"}:
            </span>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                if (applied)
                  void run(applied, { sort: e.target.value, limit, page: 1 });
              }}
              className="h-8 rounded-md border bg-background px-2 text-xs"
            >
              {config.sorts.map((s) => (
                <option key={s.value} value={s.value}>
                  {ar ? s.ar : s.en}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">
              {!data
                ? ""
                : data.total === 0
                  ? ar
                    ? "لا نتائج"
                    : "No results"
                  : data.total === 1
                    ? ar
                      ? "نتيجة واحدة فقط"
                      : "Only 1 result"
                    : `${data.total} ${ar ? "نتيجة" : "results"}`}
            </span>
            <ColumnChooser
              cols={colDefs}
              visible={cv.visible}
              onToggle={cv.toggle}
              onShowAll={cv.showAll}
              onHideAll={cv.hideAll}
              ar={ar}
            />
          </div>
        </div>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4">
              <TableSkeleton rows={5} columns={6} />
            </div>
          ) : !data ? (
            <EmptySearch
              title={
                ar ? "لا توجد نتائج بحث بعد" : "You have no search results yet"
              }
              hint={ar ? config.empty.ar : config.empty.en}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {config.assignRoom && (
                    <TableHead className="w-28">
                      {ar ? "أريد أن…" : "I Want To…"}
                    </TableHead>
                  )}
                  {columns.map((c) => (
                    <TableHead
                      key={c.key}
                      className={c.align === "end" ? "text-end" : ""}
                    >
                      {ar ? c.ar : c.en}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.reservations.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length + 1}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      {ar
                        ? "لا توجد حجوزات مطابقة"
                        : "No matching reservations"}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.reservations.map((it) => (
                    <TableRow key={it.id}>
                      {config.assignRoom && (
                        <TableCell>
                          {canEdit && it.status.toUpperCase() === "UPCOMING" ? (
                            <button
                              type="button"
                              className="text-xs text-primary underline"
                              onClick={() => {
                                setAssignFor(it);
                                setRoomNumber(it.roomNumber ?? "");
                              }}
                            >
                              {it.roomNumber
                                ? ar
                                  ? "تغيير الغرفة"
                                  : "Change Room"
                                : ar
                                  ? "تعيين غرفة"
                                  : "Assign Room"}
                            </button>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      )}
                      {columns.map((c) => (
                        <TableCell
                          key={c.key}
                          className={c.align === "end" ? "text-end" : ""}
                        >
                          {c.render(it, { ar, propertySlug })}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">
                {ar ? "عرض" : "Show"}
              </span>
              <select
                value={limit}
                onChange={(e) => {
                  const l = Number(e.target.value);
                  setLimit(l);
                  setPage(1);
                  if (applied) void run(applied, { sort, limit: l, page: 1 });
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                {[25, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => {
                  const p = page - 1;
                  setPage(p);
                  if (applied) void run(applied, { sort, limit, page: p });
                }}
              >
                {ar ? "السابق" : "Previous"}
              </Button>
              <span className="tabular-nums">
                {page} / {data.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= data.totalPages || loading}
                onClick={() => {
                  const p = page + 1;
                  setPage(p);
                  if (applied) void run(applied, { sort, limit, page: p });
                }}
              >
                {ar ? "التالي" : "Next"}
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Dialog open={!!assignFor} onOpenChange={(o) => !o && setAssignFor(null)}>
        <DialogContent className="max-w-sm" dir={ar ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle>{ar ? "تعيين غرفة" : "Assign Room"}</DialogTitle>
            <DialogDescription>
              {assignFor ? `#${assignFor.id} · ${fullName(assignFor)}` : ""}
            </DialogDescription>
          </DialogHeader>
          <Field label={ar ? "رقم الغرفة" : "Room number"} required>
            <Input
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              className="h-8 text-xs"
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            {ar
              ? "التعيين لا يسكّن الضيف. السعة والتوفر يُفحصان عند التسكين."
              : "Assigning does not check the guest in. Capacity and availability are checked at check-in."}
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAssignFor(null)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              size="sm"
              onClick={() => void assign()}
              disabled={assigning || !roomNumber.trim()}
            >
              {ar ? "تعيين" : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
