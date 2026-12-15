/**
 * Memberships · Members.
 *
 * The club's register: who the members are, which tier each one holds, when it
 * expires and whether it is frozen. A row opens the member page, which is where
 * the subscriptions, the family and the cards live - the list never becomes the
 * place you edit those, because they are history rather than a field.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  CreditCard,
  Plus,
  RefreshCw,
  Search,
  Users,
  UserCheck,
  Snowflake,
  CalendarClock,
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
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import {
  KIND_LABELS,
  MEMBER_STATUS_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Member,
} from "./shared";

type Summary = {
  members: { active: number; frozen: number; total: number };
  subscriptions: {
    active: number;
    expiringSoon: number;
    collected: number;
    billed: number;
  };
  cards: { active: number; blocked: number };
  tiers: { active: number };
};

const emptyForm = {
  fullNameAr: "",
  fullNameEn: "",
  memberKind: "individual",
  phone: "",
  email: "",
  nationalId: "",
  address: "",
  companyName: "",
  joinDate: new Date().toISOString().slice(0, 10),
  status: "active",
  notes: "",
};

export default function MembersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });

  const summary = useQuery({
    queryKey: ["/api/memberships/summary", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Summary }>(
        "/api/memberships/summary",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const members = useQuery({
    queryKey: ["/api/memberships/members", propertyId, search, status],
    queryFn: () =>
      apiGet<{ success: boolean; data: Member[] }>(
        `/api/memberships/members?status=${status}&search=${encodeURIComponent(search)}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/memberships/members",
        "POST",
        {
          ...form,
          fullNameEn: form.fullNameEn || null,
          phone: form.phone || null,
          email: form.email || null,
          nationalId: form.nationalId || null,
          address: form.address || null,
          companyName: form.companyName || null,
          notes: form.notes || null,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل العضو" : "Member added");
      setOpen(false);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/memberships"] });
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const rows = members.data?.data ?? [];
  const s = summary.data?.data;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "النادي والعضويات" : "Club & Memberships"}
        title={ar ? "الأعضاء" : "Members"}
        subtitle={
          ar
            ? "سجل النادي: العضو، ونوع عضويته، وتاريخ الانتهاء، وحالة الاشتراك."
            : "The club register: the member, the tier they hold, its expiry, and whether the subscription is frozen."
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/memberships/tiers`}>
              <Button variant="outline" size="sm">
                <CreditCard className="h-4 w-4 me-2" />
                {ar ? "أنواع العضوية" : "Tiers"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({
                  queryKey: ["/api/memberships"],
                })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("memberships", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "عضو جديد" : "New member"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label={ar ? "أعضاء نشطون" : "Active members"}
          value={String(s?.members.active ?? 0)}
          icon={UserCheck}
          tone="gold"
          hint={
            ar ? `من ${s?.members.total ?? 0}` : `of ${s?.members.total ?? 0}`
          }
        />
        <KpiCard
          label={ar ? "اشتراكات سارية" : "Live subscriptions"}
          value={String(s?.subscriptions.active ?? 0)}
          icon={Users}
          hint={
            ar
              ? `${s?.subscriptions.expiringSoon ?? 0} تنتهي خلال 30 يومًا`
              : `${s?.subscriptions.expiringSoon ?? 0} expire in 30 days`
          }
        />
        <KpiCard
          label={ar ? "مجمّد" : "Frozen"}
          value={String(s?.members.frozen ?? 0)}
          icon={Snowflake}
        />
        <KpiCard
          label={ar ? "محصّل من الاشتراكات" : "Collected"}
          value={money(s?.subscriptions.collected ?? 0)}
          icon={CalendarClock}
          hint={
            ar
              ? `من ${money(s?.subscriptions.billed ?? 0)}`
              : `of ${money(s?.subscriptions.billed ?? 0)}`
          }
        />
      </div>

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar
                    ? "ابحث بالاسم أو الهاتف أو الرقم"
                    : "Search name, phone or number"
                }
                className="ps-9 w-72"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "الكل" : "All"}</option>
              <option value="active">{ar ? "نشط" : "Active"}</option>
              <option value="frozen">{ar ? "مجمّد" : "Frozen"}</option>
              <option value="expired">{ar ? "منتهي" : "Expired"}</option>
              <option value="cancelled">{ar ? "ملغي" : "Cancelled"}</option>
            </select>
            <span className="ms-auto text-[11.5px] text-muted-foreground">
              {rows.length} {ar ? "عضو" : "members"}
            </span>
          </>
        }
        loading={members.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={6}
        empty={
          <EmptyState
            title={ar ? "لا يوجد أعضاء بعد" : "No members yet"}
            description={
              ar
                ? "سجّل أول عضو، ثم ابدأ له اشتراكاً من صفحته ليصبح له نوع عضوية وكارنيه."
                : "Add the first member, then start a subscription from their page so they hold a tier and a card."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-28">{ar ? "الرقم" : "Number"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-24">{ar ? "النوع" : "Kind"}</th>
              <th className="p-3 text-start w-36">{ar ? "الهاتف" : "Phone"}</th>
              <th className="p-3 text-start w-40">{ar ? "العضوية" : "Tier"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "تنتهي" : "Expires"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "الحالة" : "Status"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr
                key={m.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">
                  <Link
                    href={`/${propertySlug || "all"}/memberships/${m.id}`}
                    className="text-primary hover:underline"
                  >
                    {m.memberNumber ?? `#${m.id}`}
                  </Link>
                </td>
                <td className="p-3">
                  <div className="font-medium">
                    {ar ? m.fullNameAr : m.fullNameEn || m.fullNameAr}
                  </div>
                  {m.memberKind === "corporate" && m.companyName && (
                    <div className="text-[11.5px] text-muted-foreground">
                      {m.companyName}
                    </div>
                  )}
                </td>
                <td className="p-3">
                  {
                    (KIND_LABELS[m.memberKind] ?? KIND_LABELS.individual)[
                      ar ? "ar" : "en"
                    ]
                  }
                </td>
                <td className="p-3 tabular-nums">{m.phone || "—"}</td>
                <td className="p-3">
                  {m.subscription
                    ? ar
                      ? m.subscription.tierNameAr
                      : m.subscription.tierNameEn
                    : "—"}
                </td>
                <td className="p-3 tabular-nums">
                  {m.subscription?.endDate ?? "—"}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={m.status}
                    label={
                      (MEMBER_STATUS_LABELS[m.status] ??
                        MEMBER_STATUS_LABELS.active)[ar ? "ar" : "en"]
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? "عضو جديد" : "New member"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "الاشتراك والكارنيه من صفحة العضو بعد الحفظ."
                : "The subscription and the card are started from the member's page after saving."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={form.fullNameAr}
                onChange={(e) =>
                  setForm({ ...form, fullNameAr: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالإنجليزية" : "English name"}</Label>
              <Input
                value={form.fullNameEn}
                onChange={(e) =>
                  setForm({ ...form, fullNameEn: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={form.memberKind}
                onChange={(e) =>
                  setForm({ ...form, memberKind: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="individual">{ar ? "فردي" : "Individual"}</option>
                <option value="family">{ar ? "عائلي" : "Family"}</option>
                <option value="corporate">{ar ? "شركات" : "Corporate"}</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الهاتف" : "Phone"}</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "البريد" : "Email"}</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الرقم القومي" : "National ID"}</Label>
              <Input
                value={form.nationalId}
                onChange={(e) =>
                  setForm({ ...form, nationalId: e.target.value })
                }
              />
            </div>
            {form.memberKind === "corporate" && (
              <div className="space-y-1 col-span-2">
                <Label>{ar ? "اسم الشركة" : "Company"}</Label>
                <Input
                  value={form.companyName}
                  onChange={(e) =>
                    setForm({ ...form, companyName: e.target.value })
                  }
                />
              </div>
            )}
            <div className="space-y-1">
              <Label>{ar ? "تاريخ الانضمام" : "Join date"}</Label>
              <Input
                type="date"
                value={form.joinDate}
                onChange={(e) => setForm({ ...form, joinDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button onClick={() => create.mutate()} disabled={create.isPending}>
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
