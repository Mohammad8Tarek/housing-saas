/**
 * Memberships · Member page.
 *
 * One member, everything that hangs off them, and nothing that belongs to a
 * different screen: the subscription history (start, renew, freeze, resume,
 * cancel), the family the membership carries, and the cards issued against it.
 * The tier names link back to the tiers screen, so a price is never a dead end.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  Ban,
  CreditCard,
  Plus,
  RefreshCw,
  Snowflake,
  Play,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import {
  CARD_STATUS_LABELS,
  MEMBER_STATUS_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type MemberDetail,
  type Tier,
} from "./shared";
import { formatDate } from "@/lib/date-utils";

const today = () => new Date().toISOString().slice(0, 10);

export default function MemberDetailPage() {
  const params = useParams<{ id: string }>();
  const memberId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [subOpen, setSubOpen] = useState(false);
  const [subTierId, setSubTierId] = useState("");
  const [subStart, setSubStart] = useState(today());
  const [subPaid, setSubPaid] = useState("0");
  const [renewFrom, setRenewFrom] = useState<number | null>(null);

  const [familyOpen, setFamilyOpen] = useState(false);
  const [familyName, setFamilyName] = useState("");
  const [familyRelation, setFamilyRelation] = useState("spouse");

  const detail = useQuery({
    queryKey: ["/api/memberships/members", propertyId, memberId],
    queryFn: () =>
      apiGet<{ success: boolean; data: MemberDetail }>(
        `/api/memberships/members/${memberId}`,
        propertyId,
      ),
    enabled: !!propertyId && Number.isFinite(memberId),
    staleTime: 10_000,
    retry: false,
  });

  const tiers = useQuery({
    queryKey: ["/api/memberships/tiers", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Tier[] }>(
        "/api/memberships/tiers",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/memberships"] });
  };

  const startSubscription = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/memberships/members/${memberId}/subscriptions`,
        "POST",
        {
          tierId: Number(subTierId),
          startDate: subStart,
          paidAmount: subPaid || "0",
          renewedFromId: renewFrom,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم بدء الاشتراك" : "Subscription started");
      setSubOpen(false);
      setSubTierId("");
      setRenewFrom(null);
      setSubPaid("0");
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const subscriptionAction = useMutation({
    mutationFn: (input: {
      id: number;
      action: string;
      body?: Record<string, unknown>;
    }) =>
      apiSend(
        `/api/memberships/subscriptions/${input.id}`,
        "PATCH",
        { action: input.action, ...(input.body ?? {}) },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم التحديث" : "Updated");
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل التحديث" : "Failed to update")),
  });

  const addFamily = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/memberships/members/${memberId}/family`,
        "POST",
        { fullNameAr: familyName, relation: familyRelation },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تمت الإضافة" : "Added");
      setFamilyOpen(false);
      setFamilyName("");
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const removeFamily = useMutation({
    mutationFn: (familyId: number) =>
      apiSend(
        `/api/memberships/members/${memberId}/family/${familyId}`,
        "DELETE",
        {},
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم الحذف" : "Removed");
      invalidate();
    },
  });

  const issueCard = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/memberships/members/${memberId}/cards`,
        "POST",
        {},
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إصدار الكارنيه" : "Card issued");
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الإصدار" : "Failed to issue")),
  });

  const cardAction = useMutation({
    mutationFn: (input: { id: number; status: string }) =>
      apiSend(
        `/api/memberships/cards/${input.id}`,
        "PATCH",
        { status: input.status },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم التحديث" : "Updated");
      invalidate();
    },
  });

  const data = detail.data?.data;
  const activeTiers = (tiers.data?.data ?? []).filter((t) => t.isActive);

  if (detail.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "العضو غير موجود." : "Member not found."}
        </p>
        <Link href={`/${propertySlug || "all"}/memberships`}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "رجوع للأعضاء" : "Back to members"}
          </Button>
        </Link>
      </div>
    );
  }

  const m = data.member;
  const activeSub = data.subscriptions.find((s) => s.status === "active");

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "النادي والعضويات / الأعضاء" : "Club & Memberships / Members"
        }
        title={ar ? m.fullNameAr : m.fullNameEn || m.fullNameAr}
        subtitle={
          [
            m.memberNumber ?? `#${m.id}`,
            m.phone,
            m.memberKind === "corporate" ? m.companyName : null,
          ]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/memberships`}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الأعضاء" : "Members"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={invalidate}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("memberships", "create") && (
              <Button
                size="sm"
                onClick={() => {
                  setRenewFrom(null);
                  setSubStart(today());
                  setSubTierId(String(activeTiers[0]?.id ?? ""));
                  setSubOpen(true);
                }}
              >
                <Plus className="h-4 w-4 me-2" />
                {ar ? "اشتراك جديد" : "New subscription"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {ar ? "الحالة" : "Standing"}
          </div>
          <div className="mt-1">
            <StatusChip
              status={m.status}
              label={
                (MEMBER_STATUS_LABELS[m.status] ?? MEMBER_STATUS_LABELS.active)[
                  ar ? "ar" : "en"
                ]
              }
            />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {ar ? "العضوية الحالية" : "Current tier"}
          </div>
          <div className="mt-1 text-[13px] font-medium">
            {activeSub
              ? ar
                ? activeSub.tierNameAr
                : activeSub.tierNameEn
              : ar
                ? "لا يوجد اشتراك سارٍ"
                : "No live subscription"}
          </div>
          {activeSub && (
            <div className="text-xs text-muted-foreground tabular-nums">
              {formatDate(activeSub.startDate)} →{" "}
              {formatDate(activeSub.endDate)}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {ar ? "الانضمام" : "Joined"}
          </div>
          <div className="mt-1 text-[13px] tabular-nums">
            {m.joinDate ? formatDate(m.joinDate) : "—"}
          </div>
          {m.email && (
            <div className="text-xs text-muted-foreground">{m.email}</div>
          )}
        </div>
      </div>

      {/* Subscriptions */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div>
            <h2 className="text-[14px] font-semibold">
              {ar ? "الاشتراكات" : "Subscriptions"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {ar
                ? "كل اشتراك يحمل نوعه وسعره والمحصّل منه، والتجميد يمدّ تاريخ الانتهاء بعدد أيامه."
                : "Each subscription keeps its tier, price and what was collected; a freeze extends the end date by the days it covers."}
            </p>
          </div>
        </div>
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-32">{ar ? "الرقم" : "Number"}</th>
              <th className="p-3 text-start">{ar ? "النوع" : "Tier"}</th>
              <th className="p-3 text-start w-28">{ar ? "من" : "From"}</th>
              <th className="p-3 text-start w-28">{ar ? "إلى" : "To"}</th>
              <th className="p-3 text-start w-28">{ar ? "السعر" : "Price"}</th>
              <th className="p-3 text-start w-28">{ar ? "المحصّل" : "Paid"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-40" />
            </tr>
          </thead>
          <tbody>
            {data.subscriptions.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  className="p-4 text-[12.5px] text-muted-foreground"
                >
                  {ar ? "لا يوجد اشتراك بعد." : "No subscription yet."}
                </td>
              </tr>
            )}
            {data.subscriptions.map((sub) => (
              <tr key={sub.id} className="border-t border-border">
                <td className="p-3 font-mono text-[12px]">
                  <Link
                    href={`/${propertySlug || "all"}/memberships/subscriptions/${sub.id}`}
                    className="underline decoration-dotted underline-offset-4 hover:text-primary"
                  >
                    {sub.subscriptionNumber ?? `#${sub.id}`}
                  </Link>
                </td>
                <td className="p-3">{ar ? sub.tierNameAr : sub.tierNameEn}</td>
                <td className="p-3 tabular-nums">
                  {formatDate(sub.startDate)}
                </td>
                <td className="p-3 tabular-nums">{formatDate(sub.endDate)}</td>
                <td className="p-3 tabular-nums">{money(sub.price)}</td>
                <td className="p-3 tabular-nums">{money(sub.paidAmount)}</td>
                <td className="p-3">
                  <StatusChip
                    status={sub.status}
                    label={
                      (MEMBER_STATUS_LABELS[sub.status] ??
                        MEMBER_STATUS_LABELS.active)[ar ? "ar" : "en"]
                    }
                  />
                </td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {can("memberships", "create") &&
                      sub.status !== "cancelled" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setRenewFrom(sub.id);
                            setSubStart(sub.endDate);
                            setSubTierId(String(sub.tierId));
                            setSubOpen(true);
                          }}
                        >
                          {ar ? "تجديد" : "Renew"}
                        </Button>
                      )}
                    {can("memberships", "edit") && sub.status === "active" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          subscriptionAction.mutate({
                            id: sub.id,
                            action: "freeze",
                            body: { freezeStart: today(), freezeReason: "" },
                          })
                        }
                      >
                        <Snowflake className="h-3.5 w-3.5 me-1" />
                        {ar ? "تجميد" : "Freeze"}
                      </Button>
                    )}
                    {can("memberships", "edit") && sub.status === "frozen" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          subscriptionAction.mutate({
                            id: sub.id,
                            action: "resume",
                            body: { freezeEnd: today() },
                          })
                        }
                      >
                        <Play className="h-3.5 w-3.5 me-1" />
                        {ar ? "استئناف" : "Resume"}
                      </Button>
                    )}
                    {can("memberships", "cancel") &&
                      sub.status !== "cancelled" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-destructive"
                          onClick={() =>
                            subscriptionAction.mutate({
                              id: sub.id,
                              action: "cancel",
                            })
                          }
                        >
                          <XCircle className="h-3.5 w-3.5 me-1" />
                          {ar ? "إلغاء" : "Cancel"}
                        </Button>
                      )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* Family */}
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-4">
            <h2 className="text-[14px] font-semibold">
              {ar ? "أفراد العائلة" : "Family"}
            </h2>
            {can("memberships", "edit") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setFamilyOpen(true)}
              >
                <Plus className="h-4 w-4 me-2" />
                {ar ? "إضافة" : "Add"}
              </Button>
            )}
          </div>
          <table className="w-full text-[13px]">
            <tbody>
              {data.family.length === 0 && (
                <tr>
                  <td className="p-4 text-[12.5px] text-muted-foreground">
                    {ar
                      ? "لا يوجد أفراد مسجّلون."
                      : "No family members recorded."}
                  </td>
                </tr>
              )}
              {data.family.map((f) => (
                <tr key={f.id} className="border-t border-border">
                  <td className="p-3">
                    {ar ? f.fullNameAr : f.fullNameEn || f.fullNameAr}
                  </td>
                  <td className="p-3 w-28 text-muted-foreground">
                    {f.relation}
                  </td>
                  <td className="p-3 w-28 tabular-nums text-muted-foreground">
                    {f.birthDate ?? "—"}
                  </td>
                  <td className="p-3 w-10">
                    {can("memberships", "delete") && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => removeFamily.mutate(f.id)}
                      >
                        <XCircle className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Cards */}
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-4">
            <h2 className="text-[14px] font-semibold">
              {ar ? "البطاقات" : "Cards"}
            </h2>
            {can("memberships", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => issueCard.mutate()}
              >
                <CreditCard className="h-4 w-4 me-2" />
                {ar ? "إصدار بطاقة" : "Issue card"}
              </Button>
            )}
          </div>
          <table className="w-full text-[13px]">
            <tbody>
              {data.cards.length === 0 && (
                <tr>
                  <td className="p-4 text-[12.5px] text-muted-foreground">
                    {ar ? "لا توجد بطاقة صادرة بعد." : "No card issued yet."}
                  </td>
                </tr>
              )}
              {data.cards.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="p-3 font-mono text-[12px]">{c.cardNumber}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">
                    {c.issuedAt} → {c.expiresAt}
                  </td>
                  <td className="p-3 w-24">
                    <StatusChip
                      status={c.status === "active" ? "active" : "inactive"}
                      label={
                        (CARD_STATUS_LABELS[c.status] ??
                          CARD_STATUS_LABELS.active)[ar ? "ar" : "en"]
                      }
                    />
                  </td>
                  <td className="p-3 w-24">
                    {can("memberships", "edit") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          cardAction.mutate({
                            id: c.id,
                            status:
                              c.status === "active" ? "blocked" : "active",
                          })
                        }
                      >
                        <Ban className="h-3.5 w-3.5 me-1" />
                        {c.status === "active"
                          ? ar
                            ? "إيقاف"
                            : "Block"
                          : ar
                            ? "تفعيل"
                            : "Activate"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* New / renew subscription */}
      <Dialog open={subOpen} onOpenChange={setSubOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {renewFrom
                ? ar
                  ? "تجديد الاشتراك"
                  : "Renew subscription"
                : ar
                  ? "اشتراك جديد"
                  : "New subscription"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "تاريخ الانتهاء يُحسب من دورة نوع العضوية، ويمكن تعديله بعد الحفظ."
                : "The end date follows the tier's billing period; it can still be adjusted afterwards."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "نوع العضوية" : "Tier"}</Label>
              <select
                value={subTierId}
                onChange={(e) => setSubTierId(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="">{ar ? "اختر" : "Choose"}</option>
                {activeTiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {(ar ? t.nameAr : t.nameEn) + ` · ${money(t.price)}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "تاريخ البداية" : "Start date"}</Label>
              <Input
                type="date"
                value={subStart}
                onChange={(e) => setSubStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "المحصّل" : "Amount collected"}</Label>
              <Input
                type="number"
                value={subPaid}
                onChange={(e) => setSubPaid(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setSubOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => startSubscription.mutate()}
              disabled={!subTierId || startSubscription.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add family */}
      <Dialog open={familyOpen} onOpenChange={setFamilyOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{ar ? "إضافة فرد" : "Add family member"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "صلة القرابة" : "Relation"}</Label>
              <select
                value={familyRelation}
                onChange={(e) => setFamilyRelation(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="spouse">{ar ? "زوج/زوجة" : "Spouse"}</option>
                <option value="child">{ar ? "ابن/ابنة" : "Child"}</option>
                <option value="parent">{ar ? "والد/والدة" : "Parent"}</option>
                <option value="other">{ar ? "أخرى" : "Other"}</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setFamilyOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => addFamily.mutate()}
              disabled={!familyName || addFamily.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
