/**
 * Sports activities · one enrolment.
 *
 * The enrolment on a page of its own: who joined, in which activity, what it
 * cost and what was collected, and the journal entry it posted. The accounting
 * screen links a sports entry here, so the activity revenue in the books can be
 * followed back to the enrolment that earned it.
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
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, money, useActivePropertyId } from "./shared";

import { showApiError } from "@/lib/api-error";
type EnrolmentDetail = {
  enrollment: {
    id: number;
    activityId: number;
    memberId: number | null;
    guestName: string;
    guestPhone: string;
    participantKind: string;
    status: string;
    price: string;
    paidAmount: string;
    enrolledAt: string;
    notes: string;
  };
  activity: {
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    venue: string;
    coachName: string;
    category: string;
    status: string;
    memberPrice: string;
    nonMemberPrice: string;
  } | null;
  member: {
    id: number;
    memberNumber: string | null;
    fullNameAr: string;
    fullNameEn: string;
    phone: string;
  } | null;
  ledger: JournalEntry[];
};

const STATUS_LABELS: Record<string, [string, string]> = {
  enrolled: ["Enrolled", "مسجل"],
  cancelled: ["Cancelled", "ملغي"],
  completed: ["Completed", "منتهي"],
};

export default function EnrolmentPage() {
  const params = useParams<{ id: string }>();
  const enrolmentId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };

  const query = useQuery({
    queryKey: ["sports", "enrolment", enrolmentId, propertyId],
    queryFn: () =>
      apiGet<{ data: EnrolmentDetail }>(
        `/api/sports/enrollments/${enrolmentId}`,
        propertyId,
      ),
    enabled: Number.isFinite(enrolmentId) && enrolmentId > 0 && !!propertyId,
  });

  const { can } = usePermission();
  const [collecting, setCollecting] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const collect = useMutation({
    mutationFn: (input: { paidAmount: number; paymentMethod: MoneyMethod }) =>
      apiSend<any>(
        `/api/sports/enrollments/${enrolmentId}`,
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
          {ar ? "لم يُعثر على هذا التسجيل." : "This enrolment was not found."}
        </p>
        <Link href={`/${propertySlug || "all"}/sports`}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "الأنشطة" : "Activities"}
          </Button>
        </Link>
      </div>
    );
  }

  const { enrollment, activity, member, ledger } = data;
  const [statusEn, statusAr] = STATUS_LABELS[enrollment.status] ?? [
    enrollment.status,
    enrollment.status,
  ];
  const who =
    enrollment.participantKind === "member"
      ? member
        ? ar
          ? member.fullNameAr || member.fullNameEn
          : member.fullNameEn || member.fullNameAr
        : `#${enrollment.memberId}`
      : enrollment.guestName || (ar ? "زائر" : "Walk-in");
  const balance = (
    Number(enrollment.price) - Number(enrollment.paidAmount)
  ).toFixed(2);
  const activityHref = `/${propertySlug || "all"}/sports/activity/${enrollment.activityId}`;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "الأنشطة الرياضية / التسجيلات / تسجيل"
            : "Sports activities / Enrolments / Enrolment"
        }
        title={`#${enrollment.id}`}
        subtitle={[
          who,
          activity ? (ar ? activity.nameAr : activity.nameEn) : "",
          enrollment.enrolledAt ? formatDate(enrollment.enrolledAt) : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={activityHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "النشاط" : "Activity"}
              </Button>
            </Link>
            {can("sports", "collect") &&
              enrollment.status !== "cancelled" &&
              Number(balance) > 0 && (
                <Button size="sm" onClick={() => setCollecting(true)}>
                  <HandCoins className="h-4 w-4 me-2" />
                  {ar ? "تحصيل" : "Collect"}
                </Button>
              )}
            {can("sports", "refund") && Number(enrollment.paidAmount) > 0 && (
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
              {ar ? "التسجيل" : "The enrolment"}
            </h2>
            <StatusChip
              status={enrollment.status}
              label={ar ? statusAr : statusEn}
            />
          </div>
          <dl className="space-y-1 text-[13px]">
            <Row label={ar ? "المشارك" : "Participant"} value={who} plain />
            <Row
              label={ar ? "النوع" : "Kind"}
              value={
                enrollment.participantKind === "member"
                  ? ar
                    ? "عضو"
                    : "Club member"
                  : ar
                    ? "زائر"
                    : "Walk-in"
              }
              plain
            />
            {member?.memberNumber && (
              <Row
                label={ar ? "رقم العضو" : "Member no."}
                value={member.memberNumber}
                plain
              />
            )}
            {(member?.phone || enrollment.guestPhone) && (
              <Row
                label={ar ? "الهاتف" : "Phone"}
                value={member?.phone || enrollment.guestPhone}
                plain
              />
            )}
            <Row
              label={ar ? "تاريخ التسجيل" : "Enrolled on"}
              value={
                enrollment.enrolledAt ? formatDate(enrollment.enrolledAt) : "—"
              }
              plain
            />
            <Row
              label={ar ? "السعر" : "Price"}
              value={money(enrollment.price)}
            />
            <Row
              label={ar ? "المدفوع" : "Collected"}
              value={money(enrollment.paidAmount)}
            />
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>{ar ? "المتبقي" : "Balance"}</dt>
              <dd className="tabular-nums">{money(balance)}</dd>
            </div>
          </dl>
          {enrollment.notes && (
            <p className="mt-3 border-t border-border pt-2 text-[12.5px] text-muted-foreground">
              {enrollment.notes}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-[14px] font-semibold">
            {ar ? "النشاط" : "The activity"}
          </h2>
          {activity ? (
            <dl className="space-y-1 text-[13px]">
              <Row
                label={ar ? "النشاط" : "Activity"}
                value={ar ? activity.nameAr : activity.nameEn}
                plain
              />
              <Row label={ar ? "الكود" : "Code"} value={activity.code} plain />
              <Row
                label={ar ? "المكان" : "Venue"}
                value={activity.venue || "—"}
                plain
              />
              <Row
                label={ar ? "المدرب" : "Coach"}
                value={activity.coachName || "—"}
                plain
              />
              <Row
                label={ar ? "سعر العضو" : "Member price"}
                value={money(activity.memberPrice)}
              />
              <Row
                label={ar ? "سعر الزائر" : "Walk-in price"}
                value={money(activity.nonMemberPrice)}
              />
            </dl>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">
              {ar
                ? "لم يعد هذا النشاط موجوداً."
                : "This activity no longer exists."}
            </p>
          )}
        </div>
      </div>

      <CollectMoneyDialog
        open={collecting}
        onOpenChange={setCollecting}
        ar={ar}
        title={ar ? "تحصيل اشتراك نشاط" : "Collect enrolment money"}
        amount={Number(balance)}
        submitLabel={ar ? "تحصيل" : "Collect"}
        busy={collect.isPending}
        onSubmit={(amount, paymentMethod) =>
          collect.mutate({
            paidAmount: Number(enrollment.paidAmount) + amount,
            paymentMethod,
          })
        }
      />

      <CollectMoneyDialog
        open={refunding}
        onOpenChange={setRefunding}
        ar={ar}
        title={ar ? "رد مبلغ من اشتراك النشاط" : "Refund enrolment money"}
        amount={Number(enrollment.paidAmount)}
        submitLabel={ar ? "رد المبلغ" : "Refund"}
        busy={collect.isPending}
        onSubmit={(amount, paymentMethod) =>
          collect.mutate({
            paidAmount: Number(enrollment.paidAmount) - amount,
            paymentMethod,
          })
        }
      />

      <JournalEntriesCard
        entries={ledger}
        ar={ar}
        emptyAr="لم يصل لهذا التسجيل قيد في الدفتر. التسجيل غير المدفوع لا يُرحَّل شيئاً، وإن كان الشهر مغلقاً فقد رُفض الترحيل والتسجيل محفوظ كما هو."
        emptyEn="This enrolment has no entry in the books. One that collected nothing posts nothing, and if the month was closed the posting was refused while the enrolment itself is still recorded."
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
