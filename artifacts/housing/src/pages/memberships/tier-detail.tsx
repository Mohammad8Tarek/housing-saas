/**
 * Memberships · one tier.
 *
 * A tier is a price list row until you can see who is on it. This page carries
 * the tier's own terms beside the members subscribed to it: what each was
 * billed, what was collected, and what is still owed, so whether a tier earns
 * its place is a question with numbers behind it. Every member row opens the
 * member, and every subscription opens its own page.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { PropertyRequired } from "@/components/ui/property-required";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import {
  KIND_LABELS,
  PERIOD_LABELS,
  MEMBER_STATUS_LABELS,
  apiGet,
  money,
  useActivePropertyId,
  type Tier,
} from "./shared";

type TierSubscription = {
  id: number;
  subscriptionNumber: string | null;
  memberId: number;
  memberNumber: string | null;
  memberNameAr: string;
  memberNameEn: string;
  startDate: string;
  endDate: string;
  price: string;
  paidAmount: string;
  status: string;
  frozenDaysUsed: number;
};

type Detail = {
  tier: Tier;
  subscriptions: TierSubscription[];
  totals: {
    total: number;
    active: number;
    frozen: number;
    expired: number;
    cancelled: number;
    billed: number;
    collected: number;
    outstanding: number;
  };
};

export default function MembershipTierPage() {
  const { id } = useParams<{ id: string }>();
  const tierId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/memberships/tiers`;
  const enabled = Number.isFinite(tierId) && tierId > 0;

  const query = useQuery({
    queryKey: ["/api/memberships/tiers", tierId, propertyId],
    queryFn: () =>
      apiGet<{ data: Detail }>(`/api/memberships/tiers/${tierId}`, propertyId),
    enabled,
    retry: false,
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  // "All properties" has no records of its own: say so rather than show the
  // not-found state for a record that exists.
  if (!propertyId) return <PropertyRequired />;

  const detail = query.data?.data;
  if (!detail) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "لم يتم العثور على هذه الفئة." : "This tier was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "فئات العضوية" : "Tiers"}
          </Button>
        </Link>
      </div>
    );
  }

  const tier = detail.tier;
  const totals = detail.totals;
  const subscriptions = detail.subscriptions;
  const name =
    (ar ? tier.nameAr : tier.nameEn) || tier.nameEn || tier.nameAr || "—";
  const description = ar ? tier.descriptionAr : tier.descriptionEn;
  const refreshing = query.isFetching;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "العضويات / الفئات / فئة" : "Memberships / Tiers / Tier"
        }
        title={name}
        subtitle={[
          tier.code,
          KIND_LABELS[tier.kind]
            ? KIND_LABELS[tier.kind][ar ? "ar" : "en"]
            : tier.kind,
          `${money(tier.price)} · ${
            PERIOD_LABELS[tier.billingPeriod]
              ? PERIOD_LABELS[tier.billingPeriod][ar ? "ar" : "en"]
              : tier.billingPeriod
          }`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "فئات العضوية" : "Tiers"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "مشتركون نشطون" : "Active members"}
          </p>
          <p className="text-lg font-semibold">
            {totals.active.toLocaleString(ar ? "ar-EG" : "en-GB")}
            <span className="ms-2 text-xs font-normal text-muted-foreground">
              {ar ? `من ${totals.total}` : `of ${totals.total}`}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "المحصَّل" : "Collected"}
          </p>
          <p className="text-lg font-semibold">{money(totals.collected)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "المتبقي" : "Outstanding"}
          </p>
          <p
            className={`text-lg font-semibold ${totals.outstanding > 0 ? "text-amber-600" : ""}`}
          >
            {money(totals.outstanding)}
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "سعر الفئة" : "Tier price"}
          </p>
          <p className="text-lg font-semibold">{money(tier.price)}</p>
          <p className="text-xs text-muted-foreground">
            {PERIOD_LABELS[tier.billingPeriod]
              ? PERIOD_LABELS[tier.billingPeriod][ar ? "ar" : "en"]
              : tier.billingPeriod}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <StatusChip
          status={tier.isActive ? "active" : "pending"}
          label={
            tier.isActive
              ? ar
                ? "نشطة"
                : "Active"
              : ar
                ? "موقوفة"
                : "Inactive"
          }
        />
        <span>
          {ar ? "أفراد العائلة" : "Family members"}: {tier.maxFamilyMembers}
        </span>
        <span>
          {ar ? "أيام التجميد" : "Freeze days"}: {tier.freezeDaysPerYear}
        </span>
        <span>
          {ar ? "خصم المنافذ" : "Outlet discount"}:{" "}
          {Number(tier.discountPercent).toLocaleString(ar ? "ar-EG" : "en-GB")}%
        </span>
        <span>
          {ar ? "الأنشطة" : "Activities"}:{" "}
          {tier.includesActivities
            ? ar
              ? "مشمولة"
              : "Included"
            : ar
              ? "غير مشمولة"
              : "Not included"}
        </span>
      </div>

      {description ? (
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الوصف" : "Description"}
          </p>
          <p className="text-sm whitespace-pre-wrap">{description}</p>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "المشتركون في هذه الفئة" : "Members on this tier"}
        </h2>
        {subscriptions.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد مشتركون على هذه الفئة بعد."
              : "Nobody is on this tier yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">
                    {ar ? "الاشتراك" : "Subscription"}
                  </th>
                  <th className="p-3 text-start">{ar ? "العضو" : "Member"}</th>
                  <th className="p-3 text-start">{ar ? "من" : "From"}</th>
                  <th className="p-3 text-start">{ar ? "إلى" : "To"}</th>
                  <th className="p-3 text-start">{ar ? "السعر" : "Price"}</th>
                  <th className="p-3 text-start">{ar ? "المدفوع" : "Paid"}</th>
                  <th className="p-3 text-start">
                    {ar ? "المتبقي" : "Outstanding"}
                  </th>
                  <th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((row) => {
                  const due = Number(row.price) - Number(row.paidAmount);
                  return (
                    <tr
                      key={row.id}
                      className="border-t border-border/70 hover:bg-muted/40"
                    >
                      <td className="p-3 font-mono text-xs">
                        <Link
                          href={`/${propertySlug || "all"}/memberships/subscriptions/${row.id}`}
                          className="hover:underline"
                        >
                          {row.subscriptionNumber ?? `#${row.id}`}
                        </Link>
                      </td>
                      <td className="p-3">
                        <Link
                          href={`/${propertySlug || "all"}/memberships/${row.memberId}`}
                          className="font-medium hover:underline"
                        >
                          {(ar ? row.memberNameAr : row.memberNameEn) ||
                            row.memberNameAr ||
                            row.memberNameEn ||
                            "—"}
                        </Link>
                        {row.memberNumber && (
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {row.memberNumber}
                          </div>
                        )}
                      </td>
                      <td className="p-3 tabular-nums text-muted-foreground">
                        {String(row.startDate).slice(0, 10)}
                      </td>
                      <td className="p-3 tabular-nums text-muted-foreground">
                        {String(row.endDate).slice(0, 10)}
                      </td>
                      <td className="p-3 tabular-nums">{money(row.price)}</td>
                      <td className="p-3 tabular-nums">
                        {money(row.paidAmount)}
                      </td>
                      <td
                        className={`p-3 tabular-nums ${due > 0 ? "text-amber-600" : ""}`}
                      >
                        {money(due)}
                      </td>
                      <td className="p-3">
                        <StatusChip
                          status={row.status}
                          label={
                            MEMBER_STATUS_LABELS[row.status]
                              ? MEMBER_STATUS_LABELS[row.status][
                                  ar ? "ar" : "en"
                                ]
                              : row.status
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
