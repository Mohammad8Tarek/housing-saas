/**
 * Club & members · one subscription.
 *
 * The subscription on a page of its own: the member it belongs to, the tier,
 * what it cost, what was actually collected, its freeze history, and the
 * journal entry it posted. The accounting screen links here for a membership
 * entry, so the club's revenue in the books can be followed back to the
 * subscription that earned it.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, HandCoins, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  CollectMoneyDialog,
  type MoneyMethod,
} from "@/components/collect-money-dialog";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import {
  JournalEntriesCard,
  type JournalEntry,
} from "@/components/journal-entries";
import { usePermission } from "@/hooks/use-permission";
import { warnIfNotPosted } from "@/lib/ledger-toast";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import {
  MEMBER_STATUS_LABELS,
  PERIOD_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
} from "./shared";
import { formatDate } from "@/lib/date-utils";

import { showApiError } from "@/lib/api-error";
type SubscriptionDetail = {
  subscription: {
    id: number;
    subscriptionNumber: string | null;
    memberId: number;
    tierId: number;
    startDate: string;
    endDate: string;
    price: string;
    paidAmount: string;
    status: string;
    freezeStart: string | null;
    freezeEnd: string | null;
    freezeReason: string;
    frozenDaysUsed: number;
    renewedFromId: number | null;
    notes: string;
  };
  member: {
    id: number;
    memberNumber: string | null;
    fullNameAr: string;
    fullNameEn: string;
    phone: string;
    status: string;
  } | null;
  tier: {
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    billingPeriod: string;
    price: string;
  } | null;
  ledger: JournalEntry[];
};

export default function SubscriptionPage() {
  const params = useParams<{ id: string }>();
  const subscriptionId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };

  const query = useQuery({
    queryKey: ["memberships", "subscription", subscriptionId, propertyId],
    queryFn: () =>
      apiGet<{ data: SubscriptionDetail }>(
        `/api/memberships/subscriptions/${subscriptionId}`,
        propertyId,
      ),
    enabled:
      Number.isFinite(subscriptionId) && subscriptionId > 0 && !!propertyId,
  });

  const { can } = usePermission();
  const [collecting, setCollecting] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const collect = useMutation({
    mutationFn: (input: { paidAmount: number; paymentMethod: MoneyMethod }) =>
      apiSend<any>(
        `/api/memberships/subscriptions/${subscriptionId}`,
        "PATCH",
        input,
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(ar ? "تم التسجيل" : "Recorded");
      warnIfNotPosted(res, ar);
      setCollecting(false);
      setRefunding(false);
      void query.refetch();
    },
    onError: (err) => showApiError(err),
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const data = query.data?.data;
  if (!data) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يُعثر على هذا الاشتراك."
            : "This subscription was not found."}
        </p>
        <Link href={`/${propertySlug || "all"}/memberships`}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "العضويات" : "Memberships"}
          </Button>
        </Link>
      </div>
    );
  }

  const { subscription, member, tier, ledger } = data;
  const memberHref = `/${propertySlug || "all"}/memberships/${subscription.memberId}`;
  const balance = (
    Number(subscription.price) - Number(subscription.paidAmount)
  ).toFixed(2);
  const statusLabel = (MEMBER_STATUS_LABELS[subscription.status] ??
    MEMBER_STATUS_LABELS.active)[ar ? "ar" : "en"];
  const memberName = member
    ? ar
      ? member.fullNameAr || member.fullNameEn
      : member.fullNameEn || member.fullNameAr
    : `#${subscription.memberId}`;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "الأندية والعضويات / الاشتراكات / اشتراك"
            : "Club & members / Subscriptions / Subscription"
        }
        title={subscription.subscriptionNumber ?? `#${subscription.id}`}
        subtitle={[
          memberName,
          tier ? (ar ? tier.nameAr : tier.nameEn) : "",
          `${formatDate(subscription.startDate)} → ${formatDate(subscription.endDate)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={memberHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "ملف العضو" : "Member"}
              </Button>
            </Link>
            {can("memberships", "collect") &&
              subscription.status !== "cancelled" &&
              Number(balance) > 0 && (
                <Button size="sm" onClick={() => setCollecting(true)}>
                  <HandCoins className="h-4 w-4 me-2" />
                  {ar ? "تحصيل" : "Collect"}
                </Button>
              )}
            {can("memberships", "refund") &&
              Number(subscription.paidAmount) > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRefunding(true)}
                >
                  {ar ? "رد مبلغ" : "Refund"}
                </Button>
              )}
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">
              {ar ? "الاشتراك" : "The subscription"}
            </h2>
            <StatusChip status={subscription.status} label={statusLabel} />
          </div>
          <dl className="space-y-1 text-[13px]">
            <Row label={ar ? "العضو" : "Member"} value={memberName} plain />
            {member?.memberNumber && (
              <Row
                label={ar ? "رقم العضو" : "Member no."}
                value={member.memberNumber}
                plain
              />
            )}
            {member?.phone && (
              <Row label={ar ? "الهاتف" : "Phone"} value={member.phone} plain />
            )}
            <Row
              label={ar ? "الفئة" : "Tier"}
              value={
                tier
                  ? `${ar ? tier.nameAr : tier.nameEn} · ${
                      (PERIOD_LABELS[tier.billingPeriod] ?? {
                        ar: tier.billingPeriod,
                        en: tier.billingPeriod,
                      })[ar ? "ar" : "en"]
                    }`
                  : "—"
              }
              plain
            />
            <Row
              label={ar ? "من" : "From"}
              value={subscription.startDate}
              plain
            />
            <Row
              label={ar ? "إلى" : "To"}
              value={formatDate(subscription.endDate)}
              plain
            />
            <Row
              label={ar ? "السعر" : "Price"}
              value={money(subscription.price)}
            />
            <Row
              label={ar ? "المدفوع" : "Collected"}
              value={money(subscription.paidAmount)}
            />
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>{ar ? "المتبقي" : "Balance"}</dt>
              <dd className="tabular-nums">{money(balance)}</dd>
            </div>
          </dl>
          {subscription.notes && (
            <p className="mt-3 border-t border-border pt-2 text-[12.5px] text-muted-foreground">
              {subscription.notes}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-[14px] font-semibold">
            {ar ? "التجميد والتجديد" : "Freeze and renewal"}
          </h2>
          <dl className="space-y-1 text-[13px]">
            <Row
              label={ar ? "أيام التجميد المستخدمة" : "Frozen days used"}
              value={String(subscription.frozenDaysUsed ?? 0)}
            />
            <Row
              label={ar ? "بداية التجميد" : "Freeze from"}
              value={subscription.freezeStart || "—"}
              plain
            />
            <Row
              label={ar ? "نهاية التجميد" : "Freeze to"}
              value={subscription.freezeEnd || "—"}
              plain
            />
            {subscription.freezeReason && (
              <Row
                label={ar ? "سبب التجميد" : "Freeze reason"}
                value={subscription.freezeReason}
                plain
              />
            )}
            <Row
              label={ar ? "مُجدَّد من" : "Renewed from"}
              value={
                subscription.renewedFromId
                  ? `#${subscription.renewedFromId}`
                  : "—"
              }
              plain
            />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            {ar
              ? "التجميد يمدّ تاريخ الانتهاء بعدد أيامه، ولذلك يُحفظ التاريخان."
              : "A freeze extends the end date by the days it covers, which is why both dates are kept."}
          </p>
        </div>
      </div>

      <CollectMoneyDialog
        open={collecting}
        onOpenChange={setCollecting}
        ar={ar}
        title={ar ? "تحصيل اشتراك" : "Collect subscription money"}
        amount={Number(balance)}
        submitLabel={ar ? "تحصيل" : "Collect"}
        busy={collect.isPending}
        onSubmit={(amount, paymentMethod) =>
          collect.mutate({
            paidAmount: Number(subscription.paidAmount) + amount,
            paymentMethod,
          })
        }
      />

      <CollectMoneyDialog
        open={refunding}
        onOpenChange={setRefunding}
        ar={ar}
        title={ar ? "رد مبلغ من الاشتراك" : "Refund subscription money"}
        amount={Number(subscription.paidAmount)}
        submitLabel={ar ? "رد المبلغ" : "Refund"}
        busy={collect.isPending}
        onSubmit={(amount, paymentMethod) =>
          collect.mutate({
            paidAmount: Number(subscription.paidAmount) - amount,
            paymentMethod,
          })
        }
      />

      <JournalEntriesCard
        entries={ledger}
        ar={ar}
        emptyAr="لم يصل لهذا الاشتراك قيد في الدفتر. الاشتراك الذي بدأ على الحساب لا يُرحَّل شيئاً حتى يُقبض، وإن كان الشهر مغلقاً فقد رُفض الترحيل والاشتراك محفوظ كما هو."
        emptyEn="This subscription has no entry in the books. One started on account posts nothing until money is taken, and if the month was closed the posting was refused while the subscription itself is still recorded."
      />
    </div>
  );
}

function Row({
  label,
  value,
  plain,
}: {
  label: string;
  value: string;
  plain?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={plain ? "text-end" : "tabular-nums text-end"}>{value}</dd>
    </div>
  );
}
