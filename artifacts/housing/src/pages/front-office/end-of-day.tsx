import { pageName } from "@/config/page-names";
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormSkeleton } from "@/components/ui/page-states";
import { useProperty } from "@/context/PropertyContext";
import {
  Breadcrumb,
  Field,
  SearchPanel,
  TitleBar,
  formatDay,
} from "@/components/opera/OperaShell";
import { NoPropertyCard, useFrontOffice } from "./shared";

import { showApiError } from "@/lib/api-error";
import { AttentionCard } from "./AttentionCard";
/**
 * Manage End Of Day: the night audit console. A property selector, today's
 * date with a live clock, and one card per property with the counters that
 * decide whether the day can be closed. Manage opens the close screen.
 */

type Overview = {
  businessDate: string;
  arrivals: number;
  departures: number;
  openFolios: number;
};

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export default function ManageEndOfDay() {
  const { ar, propertyId, api } = useFrontOffice();
  const { propertySlug, activeProperty } = useProperty();
  const base = `/${propertySlug || "all"}`;
  const now = useClock();

  const [collapsed, setCollapsed] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    try {
      const res = await api("/api/front-office/end-of-day/overview");
      const body = await res.json();
      if (!res.ok)
        throw new Error(body?.error || "Failed to load the overview");
      setData(body);
    } catch (err: any) {
      setData(null);
      showApiError(err, "Failed to load the overview");
    } finally {
      setLoading(false);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  const propertyLabel =
    (activeProperty as any)?.code || (activeProperty as any)?.name || "—";
  const dd = data ? data.businessDate.slice(8, 10) : "";
  const mm = data ? data.businessDate.slice(5, 7) : "";
  const heading = now.toLocaleDateString(ar ? "ar-EG" : "en-US", {
    year: "numeric",
    month: "long",
    day: "2-digit",
    weekday: "long",
    timeZone: "Africa/Cairo",
  });
  const clock = now.toLocaleTimeString(ar ? "ar-EG" : "en-US", {
    timeZone: "Africa/Cairo",
  });

  const counters = data
    ? [
        {
          key: "arr",
          label: ar ? "الوصول" : "Arrivals",
          value: data.arrivals,
          href: `${base}/front-desk/arrivals`,
        },
        {
          key: "dep",
          label: ar ? "المغادرة" : "Departures",
          value: data.departures,
          href: `${base}/front-desk/departures`,
        },
        {
          key: "fol",
          label: ar ? "حسابات مفتوحة" : "Open Folios",
          value: data.openFolios,
          href: `${base}/front-office/billing`,
        },
      ]
    : [];

  return (
    <div className="space-y-4 p-4 md:p-6" dir={ar ? "rtl" : "ltr"}>
      {/* The close does not refuse on an unpriced folio, so the desk sees them
          here before pressing close. */}
      <AttentionCard />
      <Breadcrumb
        items={[
          {
            label: ar ? "لوحة القيادة" : "Dashboard",
            href: `${base}/dashboard`,
          },
          { label: ar ? "المالية" : "Financials" },
          { label: pageName("endOfDay", ar) },
        ]}
      />
      <TitleBar
        title={pageName("endOfDay", ar)}
        ar={ar}
        helpText={
          ar
            ? "تعرض هذه الشاشة يوم العمل لكل فندق وما ينتظر قبل الإغلاق. اضغط إدارة لفتح شاشة الإغلاق."
            : "Shows each property's business date and what is still waiting before the day can close. Press Manage to open the close screen."
        }
        iWantTo={[
          {
            label: pageName("endOfDayReports", ar),
            href: `${base}/front-office/end-of-day-reports`,
          },
          {
            label: pageName("guestBilling", ar),
            href: `${base}/front-office/billing`,
          },
        ]}
      />

      <SearchPanel
        title={ar ? "بحث" : "Search"}
        ar={ar}
        collapsed={collapsed}
        onToggle={() => setCollapsed((v) => !v)}
        columns={[
          <Field key="p" label={ar ? "الفندق" : "Property"} required>
            <select
              value={String(propertyId)}
              disabled
              className="h-8 w-full rounded-md border bg-background px-2 text-xs"
            >
              <option value={String(propertyId)}>{propertyLabel}</option>
            </select>
          </Field>,
        ]}
        onReset={() => setData(null)}
        onSearch={() => void load()}
        searching={loading}
      />

      <div>
        <h2 className="text-lg font-semibold">{heading}</h2>
        <p
          className="text-sm tabular-nums text-muted-foreground"
          aria-label="clock"
        >
          {clock}
        </p>
      </div>

      {loading && !data ? (
        <FormSkeleton fields={3} />
      ) : !data ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {ar ? "لا توجد نتائج. اضغط بحث." : "No results. Press Search."}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2">
            <span className="rounded bg-primary px-2 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground">
              {dd}-{mm}
            </span>
            <span className="text-sm font-semibold">{propertyLabel}</span>
            <Badge variant="outline" className="text-xs">
              {ar ? "يوم العمل" : "Business Date"}{" "}
              {formatDay(data.businessDate, ar)}
            </Badge>
          </div>
          <CardContent className="flex flex-wrap items-center gap-6 p-4">
            {counters.map((c) => (
              <Link
                key={c.key}
                href={c.href}
                className="min-w-[110px] rounded-lg border p-3 hover:bg-muted/40"
              >
                <div className="text-xs text-muted-foreground">{c.label}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">
                  {c.value}
                </div>
              </Link>
            ))}
            <div className="ms-auto">
              <Link href={`${base}/front-office/business-date`}>
                <Button size="sm">{ar ? "إدارة" : "Manage"}</Button>
              </Link>
            </div>
            <p className="basis-full text-xs text-muted-foreground">
              {ar
                ? "الوصول والمغادرة المعلّقان يجب مراجعتهما قبل الإغلاق. جلسات الكاشير غير مفعّلة بعد، لذلك العداد الثالث هو الحسابات المفتوحة."
                : "Pending arrivals and departures should be cleared before the close. Cashier sessions are not built yet, so the third counter is open folios."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
