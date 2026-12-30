import { pageName } from "@/config/page-names";
import { Link } from "wouter";
import { useProperty } from "@/context/PropertyContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { PermissionGate } from "@/components/ui/permission-gate";
import { TableSkeleton } from "@/components/ui/page-states";
import type { Action } from "@/lib/permissions";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import { useSearch } from "wouter";
import {
  CreditCard,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import {
  deskWord,
  NoPropertyCard,
  ScreenHeader,
  isoInDays,
  money,
  todayIso,
  useFrontOffice,
} from "./shared";
import type { Folio, FolioListItem, FolioPosting, RatePlan } from "./shared";

import { showApiError } from "@/lib/api-error";
import { AttentionCard } from "./AttentionCard";
/**
 * Cashiering › Billing — the Opera folio screen.
 *
 * A search panel and a result grid on top (one row per folio), the folio window
 * underneath with its Charges / Payments / History tabs, and dialogs for the
 * two things a cashier does repeatedly: open a folio and post to it.
 */

/** What the desk can put on a bill: [Arabic, English]. */
const POSTING_KINDS: Record<
  string,
  { button: Action; label: [string, string]; title: [string, string] }
> = {
  charge: {
    button: "post_charge",
    label: ["بند على الحساب", "Charge"],
    title: ["إضافة بند على الحساب", "Post a charge"],
  },
  payment: {
    button: "collect",
    label: ["دفعة", "Payment"],
    title: ["تسجيل دفعة", "Post a payment"],
  },
  discount: {
    button: "discount",
    label: ["خصم", "Discount"],
    title: ["خصم للنزيل", "Give a discount"],
  },
  refund: {
    button: "refund",
    label: ["رد مبلغ", "Refund"],
    title: ["رد مبلغ للنزيل", "Refund the guest"],
  },
  adjustment: {
    button: "discount",
    label: ["تسوية بالزيادة", "Adjustment (add)"],
    title: ["تسوية بالزيادة", "Post an adjustment"],
  },
};

function PostingTable({
  postings,
  ar,
  currency,
  canVoid,
  busy,
  onVoid,
}: {
  postings: FolioPosting[];
  ar: boolean;
  currency: string;
  canVoid: boolean;
  busy: boolean;
  onVoid: (id: number) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-14">#</TableHead>
          <TableHead>{ar ? "يوم العمل" : "Business date"}</TableHead>
          <TableHead>{ar ? "النوع" : "Kind"}</TableHead>
          <TableHead>{ar ? "الكود" : "Code"}</TableHead>
          <TableHead>{ar ? "البيان" : "Description"}</TableHead>
          <TableHead className="text-end">{ar ? "المبلغ" : "Amount"}</TableHead>
          <TableHead className="text-end">
            {ar ? "الرصيد" : "Balance"}
          </TableHead>
          <TableHead className="w-16" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {postings.length === 0 ? (
          <TableRow>
            <TableCell
              colSpan={8}
              className="py-8 text-center text-sm text-muted-foreground"
            >
              {ar ? "لا توجد حركات" : "No postings"}
            </TableCell>
          </TableRow>
        ) : (
          postings.map((p) => (
            <TableRow
              key={p.id}
              className={p.voided ? "opacity-40 line-through" : ""}
            >
              <TableCell className="font-mono text-xs">{p.id}</TableCell>
              <TableCell className="tabular-nums whitespace-nowrap">
                {p.businessDate}
              </TableCell>
              <TableCell>
                <Badge variant="outline" className="text-xs">
                  {deskWord(p.kind, ar)}
                </Badge>
              </TableCell>
              <TableCell className="font-mono text-xs">{p.code}</TableCell>
              <TableCell>
                {p.description || p.code}
                {p.method ? ` · ${deskWord(p.method, ar)}` : ""}
              </TableCell>
              <TableCell className="text-end tabular-nums">
                {money(p.amount, currency)}
              </TableCell>
              <TableCell className="text-end tabular-nums">
                {money(p.runningBalance, currency)}
              </TableCell>
              <TableCell className="text-end">
                {canVoid && !p.voided && p.source !== "restaurant" && (
                  <button
                    type="button"
                    className="text-xs text-destructive underline disabled:opacity-50"
                    onClick={() => onVoid(p.id)}
                    disabled={busy}
                  >
                    {ar ? "إلغاء" : "void"}
                  </button>
                )}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

export default function Billing() {
  const { propertySlug } = useProperty();
  const { ar, propertyId, api } = useFrontOffice();
  const { can } = usePermission();
  const canEdit = can("front_office", "edit");

  const [folios, setFolios] = useState<FolioListItem[]>([]);
  const [foliosLoading, setFoliosLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"open" | "closed">("open");
  const [unposted, setUnposted] = useState<
    {
      postingId: number;
      folioId: number;
      guestName: string;
      businessDate: string;
      kind: string;
      description: string;
      amount: number;
      method: string | null;
    }[]
  >([]);
  const [query, setQuery] = useState("");

  const [folio, setFolio] = useState<Folio | null>(null);
  const [folioLoading, setFolioLoading] = useState(false);

  const [plans, setPlans] = useState<RatePlan[]>([]);
  const [busy, setBusy] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  // The cashier picks a real stay: a resident and the room they are in, found
  // by name or clock number. Typing a name by hand and hoping it matched is how
  // a charge lands on a folio nobody owns.
  const [stayQuery, setStayQuery] = useState("");
  const [stayResults, setStayResults] = useState<any[]>([]);
  const [staySearching, setStaySearching] = useState(false);
  const [chosenStay, setChosenStay] = useState<any | null>(null);
  const [newFolio, setNewFolio] = useState({
    guestName: "",
    roomType: "",
    ratePlanId: "",
    checkInDate: todayIso(),
    checkOutDate: isoInDays(1),
  });

  const [postOpen, setPostOpen] = useState(false);
  const [posting, setPosting] = useState({
    kind: "charge",
    code: "",
    description: "",
    amount: "",
    method: "cash",
    reference: "",
    discountOn: "room",
  });

  // A failed load must not look like "no folios": an empty cashier screen reads
  // as a quiet day, and that is the one thing it must never pretend.
  const [foliosError, setFoliosError] = useState<string | null>(null);

  const loadFolios = useCallback(async () => {
    if (!propertyId) return;
    setFoliosLoading(true);
    setFoliosError(null);
    try {
      const res = await api(`/api/front-office/folios?status=${statusFilter}`);
      if (!res.ok) throw new Error("Failed to load folios");
      const data = await res.json();
      setFolios(data.folios ?? []);
    } catch {
      setFolios([]);
      setFoliosError(
        ar
          ? "تعذّر تحميل الحسابات. القائمة أدناه ليست قراءة، وليست صفراً."
          : "Could not load the folios. The list below is not a reading, and not a zero.",
      );
    } finally {
      setFoliosLoading(false);
    }
  }, [api, propertyId, statusFilter, ar]);

  const loadUnposted = useCallback(async () => {
    const res = await api("/api/front-office/unposted-lines");
    if (!res.ok) return;
    const body = await res.json().catch(() => null);
    setUnposted(Array.isArray(body?.lines) ? body.lines : []);
  }, [api]);

  useEffect(() => {
    void loadUnposted();
  }, [loadUnposted]);

  const postOutstanding = async (folioId: number, postingId: number) => {
    const res = await api(
      `/api/front-office/folios/${folioId}/postings/${postingId}/post`,
      { method: "POST" },
    );
    const body = await res.json().catch(() => null);
    if (res.ok && body?.ledger?.posted) {
      toast.success(
        ar
          ? `تم الترحيل: ${body.ledger.entryNo}`
          : `Posted: ${body.ledger.entryNo}`,
      );
    } else {
      toast.error(
        body?.error ??
          body?.ledger?.reason ??
          (ar ? "لم يتم الترحيل" : "Not posted"),
      );
    }
    await loadUnposted();
    await loadFolios();
  };

  useEffect(() => {
    void loadFolios();
  }, [loadFolios]);

  const loadPlans = useCallback(async () => {
    if (!propertyId) return;
    try {
      const res = await api("/api/front-office/rate-plans");
      if (!res.ok) throw new Error("Failed to load rate plans");
      const data = await res.json();
      setPlans((data.ratePlans ?? []).filter((p: RatePlan) => p.isActive));
    } catch {
      setPlans([]);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  // A stay, not a name: the list is the active placements, each with its room.
  useEffect(() => {
    if (!newOpen) return;
    const q = stayQuery.trim();
    if (q.length < 2) {
      setStayResults([]);
      return;
    }
    let cancelled = false;
    setStaySearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api(
          `/api/assignments?search=${encodeURIComponent(q)}&limit=10`,
        );
        const data = await res.json().catch(() => ({}));
        const rows = (data.assignments ?? data.items ?? data ?? []) as any[];
        if (!cancelled) {
          setStayResults(
            (Array.isArray(rows) ? rows : [])
              .filter(
                (r) =>
                  !r.status ||
                  ["ACTIVE", "VACATION", "OCCUPIED_VACATION"].includes(
                    String(r.status).toUpperCase(),
                  ),
              )
              .slice(0, 8),
          );
        }
      } catch {
        if (!cancelled) setStayResults([]);
      } finally {
        if (!cancelled) setStaySearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stayQuery, newOpen, api]);

  const stayName = (r: any) =>
    [
      r.profileFirstNameAr || r.profileFirstName,
      r.profileLastNameAr || r.profileLastName,
      r.profileThirdNameAr || r.profileThirdName,
      r.profileFourthNameAr || r.profileFourthName,
    ]
      .filter((part) => !!part && String(part).trim() !== "")
      .join(" ");

  const pickStay = (r: any) => {
    setChosenStay(r);
    setNewFolio((f) => ({
      ...f,
      guestName: stayName(r),
      roomType: r.roomType || "",
    }));
    setStayResults([]);
    setStayQuery(stayName(r));
  };

  const openFolio = useCallback(
    async (id: number) => {
      setFolioLoading(true);
      try {
        const res = await api(`/api/front-office/folios/${id}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load the folio");
        setFolio(data);
      } catch (err: any) {
        showApiError(err, "Failed to load the folio");
      } finally {
        setFolioLoading(false);
      }
    },
    [api],
  );

  // A journal entry can point at the folio that produced it, so the desk can
  // arrive here with ?folio=<id> and land on that folio rather than a list.
  const search = useSearch();
  useEffect(() => {
    // ?folio= for a link from outside, and a hand-off through sessionStorage for
    // the journal's own link, whose query the router drops on the way here.
    const fromQuery = Number(new URLSearchParams(search).get("folio"));
    const handedOver = Number(sessionStorage.getItem("openFolioId"));
    const id =
      Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery : handedOver;
    if (Number.isFinite(id) && id > 0) {
      sessionStorage.removeItem("openFolioId");
      void openFolio(id);
    }
  }, [search, openFolio]);

  const createFolio = async () => {
    if (!chosenStay) {
      toast.error(
        ar
          ? "اختر المقيم من نتائج البحث أولاً"
          : "Pick the resident from the search results first",
        {
          description: ar
            ? "الحساب يجب أن يخص تسكيناً موجوداً، لا اسماً مكتوباً."
            : "The folio must belong to a stay that exists, not a typed name.",
        },
      );
      return;
    }
    setBusy(true);
    try {
      const res = await api("/api/front-office/folios", {
        method: "POST",
        body: JSON.stringify({
          guestName: newFolio.guestName.trim(),
          roomType: newFolio.roomType.trim(),
          roomId: chosenStay?.roomId ? Number(chosenStay.roomId) : undefined,
          profileId: chosenStay?.profileId
            ? Number(chosenStay.profileId)
            : undefined,
          ratePlanId: newFolio.ratePlanId
            ? Number(newFolio.ratePlanId)
            : undefined,
          checkInDate: newFolio.checkInDate,
          checkOutDate: newFolio.checkOutDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.details?.[0]?.message ||
            data?.error ||
            "Failed to open the folio",
        );
      }
      toast.success(
        ar
          ? `تم فتح الحساب — تم ترحيل ${data.postedNights} حركة سعر`
          : `Folio opened — ${data.postedNights} rate night(s) posted`,
      );
      setFolio(data.folio);
      setNewOpen(false);
      setChosenStay(null);
      setStayQuery("");
      setNewFolio((f) => ({
        ...f,
        guestName: "",
        roomType: "",
        ratePlanId: "",
        checkInDate: todayIso(),
        checkOutDate: isoInDays(1),
      }));
      await loadFolios();
    } catch (err: any) {
      showApiError(err, "Failed to open the folio");
    } finally {
      setBusy(false);
    }
  };

  const openPost = (
    kind: "charge" | "payment" | "refund" | "discount" | "adjustment",
  ) => {
    setPosting({
      kind,
      code: "",
      description: "",
      amount: "",
      method: "cash",
      reference: "",
      discountOn: "room",
    });
    setPostOpen(true);
  };

  const postToFolio = async () => {
    if (!folio) return;
    setBusy(true);
    try {
      const entered = Number(posting.amount) || 0;
      const lowers = posting.kind === "discount" || posting.kind === "refund";
      const kind =
        posting.kind === "refund"
          ? "payment"
          : posting.kind === "discount"
            ? "adjustment"
            : posting.kind;
      const path =
        kind === "payment"
          ? `/api/front-office/folios/${folio.id}/payments`
          : `/api/front-office/folios/${folio.id}/postings`;
      const body: any = {
        kind,
        code:
          posting.code.trim() ||
          (posting.kind === "discount" && posting.discountOn === "room"
            ? "ROOM"
            : undefined),
        description:
          posting.description.trim() ||
          (posting.kind === "discount"
            ? ar
              ? "خصم"
              : "Discount"
            : posting.kind === "refund"
              ? ar
                ? "رد مبلغ للنزيل"
                : "Refund to guest"
              : undefined),
        // A discount and a refund go out below zero; the desk types them as
        // plain amounts.
        amount: lowers ? -Math.abs(entered) : entered,
      };
      if (kind === "payment") {
        body.method = posting.method;
        body.reference = posting.reference.trim() || undefined;
      }
      const res = await api(path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.details?.[0]?.message ||
            data?.error ||
            "Failed to post to the folio",
        );
      }
      setFolio(data.folio);
      setPostOpen(false);
      // The line is on the folio either way. If the books refused it, say so
      // here instead of letting the desk believe it reached the ledger.
      if (data?.ledger && data.ledger.posted === false) {
        toast.warning(
          ar
            ? `حُفظ السطر على الحساب ولم يُرحّل إلى اليومية: ${data.ledger.reasonAr || data.ledger.reason}`
            : `Saved to the folio, not to the books: ${data.ledger.reason}`,
        );
      } else {
        toast.success(ar ? "تم الترحيل على الحساب" : "Posted to the folio");
      }
      await loadFolios();
      await loadUnposted();
    } catch (err: any) {
      showApiError(err, "Failed to post to the folio");
    } finally {
      setBusy(false);
    }
  };

  const voidPosting = async (postingId: number) => {
    if (!folio) return;
    setBusy(true);
    try {
      const res = await api(
        `/api/front-office/folios/${folio.id}/postings/${postingId}/void`,
        { method: "POST", body: "{}" },
      );
      const data = await res.json();
      if (!res.ok)
        throw new Error(
          (ar && data?.messageAr) ||
            data?.error ||
            "Failed to void the posting",
        );
      setFolio(data.folio);
      await loadFolios();
      await loadUnposted();
      if (data?.ledger && data.ledger.posted === false) {
        toast.info(
          ar
            ? "أُلغيت الحركة. لا يوجد قيد في اليومية لعكسه."
            : "Posting voided. There was no journal entry to reverse.",
        );
      } else {
        toast.success(ar ? "تم إلغاء الحركة" : "Posting voided");
      }
    } catch (err: any) {
      showApiError(err, "Failed to void the posting");
    } finally {
      setBusy(false);
    }
  };

  // A guest checked in without a price stops the day from closing, so the desk
  // can price the open folio here.
  const changeRatePlan = async (ratePlanId: number) => {
    if (!folio) return;
    setBusy(true);
    try {
      const res = await api(`/api/front-office/folios/${folio.id}/rate-plan`, {
        method: "PUT",
        body: JSON.stringify({ ratePlanId }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(
          (ar ? data?.error : data?.errorEn) ||
            "Failed to change the rate plan",
        );
      setFolio(data.folio);
      toast.success(ar ? "تم تحديد خطة السعر" : "Rate plan set");
      await loadFolios();
    } catch (err: any) {
      showApiError(err, "Failed to change the rate plan");
    } finally {
      setBusy(false);
    }
  };

  const closeFolio = async () => {
    if (!folio) return;
    setBusy(true);
    try {
      const res = await api(`/api/front-office/folios/${folio.id}/close`, {
        method: "POST",
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to close the folio");
      toast.success(ar ? "تم إغلاق الحساب" : "Folio closed");
      setFolio(null);
      await loadFolios();
    } catch (err: any) {
      showApiError(err, "Failed to close the folio");
    } finally {
      setBusy(false);
    }
  };

  const canPost = can(
    "front_office",
    POSTING_KINDS[posting.kind]?.button ?? "post_charge",
  );
  const isMoney = posting.kind === "payment" || posting.kind === "refund";

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return folios;
    return folios.filter(
      (f) =>
        f.guestName?.toLowerCase().includes(needle) ||
        String(f.id) === needle ||
        (f.roomType || "").toLowerCase().includes(needle),
    );
  }, [folios, query]);

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  const currency = folio?.currency || "EGP";
  const charges = folio
    ? folio.postings.filter((p) => p.kind === "charge")
    : [];
  const payments = folio
    ? folio.postings.filter((p) => p.kind === "payment")
    : [];

  return (
    <div className="p-4 md:p-6 space-y-4" dir={ar ? "rtl" : "ltr"}>
      {/* A folio that could not be priced closes with the day, so it is shown
          here, above everything else, until somebody prices or settles it. */}
      <AttentionCard onOpenFolio={(id) => void openFolio(id)} />
      <ScreenHeader
        icon={<Receipt className="w-6 h-6 text-primary" />}
        eyebrow={ar ? "المكتب الأمامي › التحصيل" : "Front Office › Cashiering"}
        title={pageName("guestBilling", ar)}
        description={
          ar
            ? "ابحث عن حساب، راجع حركاته ومدفوعاته، ورحّل أو أغلق."
            : "Find a folio, review its charges and payments, post to it or close it."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => void loadFolios()}
              disabled={foliosLoading}
            >
              <RefreshCw
                className={`w-4 h-4 ${foliosLoading ? "animate-spin" : ""}`}
              />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("front_office", "export") && (
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={async () => {
                  const res = await api(
                    `/api/front-office/folios/export.csv?status=${statusFilter}`,
                  );
                  if (!res.ok) {
                    toast.error(ar ? "فشل التنزيل" : "Download failed");
                    return;
                  }
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `folios-${statusFilter}-${todayIso()}.csv`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="w-4 h-4" />
                {ar ? "تصدير الحسابات" : "Export folios"}
              </Button>
            )}
            <PermissionGate anyPermission={[["front_office", "edit"]]}>
              <Button
                size="sm"
                className="gap-2"
                onClick={() => setNewOpen(true)}
                disabled={!canEdit}
              >
                <Plus className="w-4 h-4" />
                {ar ? "حساب جديد" : "New folio"}
              </Button>
            </PermissionGate>
          </>
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {ar ? "بحث الحسابات" : "Folio search"}
          </CardTitle>
          <CardDescription className="text-xs">
            {ar
              ? "بالاسم أو رقم الحساب أو نوع الغرفة"
              : "By guest name, folio number or room type"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[220px]">
              <Label className="text-xs">{ar ? "بحث" : "Search"}</Label>
              <div className="relative mt-1">
                <Search className="w-3.5 h-3.5 absolute top-2.5 start-2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    ar ? "اسم المقيم أو #الحساب" : "Guest or folio #"
                  }
                  className="h-8 text-xs ps-7"
                />
              </div>
            </div>
            <div>
              <Label className="text-xs">{ar ? "الحالة" : "Status"}</Label>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "open" | "closed")
                }
                className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="open">{ar ? "مفتوح" : "Open"}</option>
                <option value="closed">{ar ? "مغلق" : "Closed"}</option>
              </select>
            </div>
            <Badge variant="secondary" className="mb-1.5 text-xs">
              {visible.length} {ar ? "حساب" : "folio(s)"}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {unposted.length > 0 && (
        <Card className="border-status-low-text/40 bg-amber-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {ar
                ? `غير مرحّل في اليومية (${unposted.length})`
                : `Not in the books yet (${unposted.length})`}
            </CardTitle>
            <CardDescription>
              {ar
                ? "سطور على حسابات النزلاء لم تُرحّل إلى دفتر اليومية. راجع الفترة المغلقة أو الحساب الناقص ثم رحّل السطر."
                : "Guest folio lines with no journal entry. Clear the closed month or the missing account, then post the line."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {unposted.slice(0, 10).map((line) => (
              <div
                key={line.postingId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs"
              >
                <span className="font-medium">
                  #{line.folioId} {line.guestName}
                </span>
                <span>{line.businessDate}</span>
                <span className="truncate max-w-[240px]">
                  {line.description || deskWord(line.kind, ar)}
                </span>
                <span className="tabular-nums">{money(line.amount)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void postOutstanding(line.folioId, line.postingId)
                  }
                >
                  {ar ? "ترحيل" : "Post"}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {ar ? "الحسابات" : "Folios"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {foliosLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  <TableHead>{ar ? "المقيم" : "Guest"}</TableHead>
                  <TableHead>{ar ? "نوع الغرفة" : "Room type"}</TableHead>
                  <TableHead>{ar ? "الوصول" : "Arrival"}</TableHead>
                  <TableHead>{ar ? "المغادرة" : "Departure"}</TableHead>
                  <TableHead>{ar ? "الحالة" : "Status"}</TableHead>
                  <TableHead className="text-end">
                    {ar ? "الرصيد" : "Balance"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className={
                        foliosError
                          ? "py-8 text-center text-sm text-destructive"
                          : "py-8 text-center text-sm text-muted-foreground"
                      }
                    >
                      {foliosError ? (
                        <span className="inline-flex flex-wrap items-center justify-center gap-2">
                          {foliosError}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void loadFolios()}
                          >
                            {ar ? "إعادة المحاولة" : "Try again"}
                          </Button>
                        </span>
                      ) : ar ? (
                        "لا توجد حسابات مطابقة"
                      ) : (
                        "No matching folios"
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((f) => (
                    <TableRow
                      key={f.id}
                      onClick={(event) => {
                        // A link inside the row (the guest) goes where it says;
                        // anything else opens the folio.
                        if ((event.target as HTMLElement).closest("a")) return;
                        void openFolio(f.id);
                      }}
                      className={`cursor-pointer ${
                        folio?.id === f.id ? "bg-primary/5" : ""
                      }`}
                    >
                      <TableCell className="font-mono text-xs">
                        {f.id}
                      </TableCell>
                      <TableCell className="font-medium">
                        {f.profileId && can("profiles", "view") ? (
                          <Link
                            href={`/${propertySlug || "all"}/profiles/${f.profileId}`}
                            className="underline decoration-dotted underline-offset-4 hover:text-primary"
                          >
                            {f.guestName}
                          </Link>
                        ) : (
                          f.guestName
                        )}
                      </TableCell>
                      <TableCell>{f.roomType || "—"}</TableCell>
                      <TableCell className="tabular-nums">
                        {f.checkInDate}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {f.checkOutDate}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {deskWord(f.status, ar)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {money(f.balance)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">
              {folio ? (
                <>
                  {ar ? `حساب #${folio.id} · ` : `Folio #${folio.id} · `}
                  {folio.profileId && can("profiles", "view") ? (
                    <Link
                      href={`/${propertySlug || "all"}/profiles/${folio.profileId}`}
                      className="underline decoration-dotted underline-offset-4 hover:text-primary"
                    >
                      {folio.guestName}
                    </Link>
                  ) : (
                    folio.guestName
                  )}
                </>
              ) : ar ? (
                "نافذة الحساب"
              ) : (
                "Folio window"
              )}
            </CardTitle>
            <CardDescription className="text-xs">
              {folio
                ? `${folio.roomType || "—"} · ${folio.checkInDate} → ${folio.checkOutDate}`
                : ar
                  ? "اختر حساباً من الشبكة أعلاه."
                  : "Pick a folio in the grid above."}
            </CardDescription>
          </div>
          {folio && (
            <div className="flex flex-wrap gap-2">
              {can("front_office", "edit") && folio.status === "open" && (
                <select
                  aria-label={ar ? "خطة السعر" : "Rate plan"}
                  value={folio.ratePlanId ?? ""}
                  onChange={(e) => void changeRatePlan(Number(e.target.value))}
                  disabled={busy}
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="" disabled>
                    {ar ? "حدد خطة السعر" : "Set a rate plan"}
                  </option>
                  {folio.ratePlanId &&
                    !plans.some((p) => p.id === folio.ratePlanId) && (
                      <option value={folio.ratePlanId}>
                        #{folio.ratePlanId}
                      </option>
                    )}
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {money(p.baseAmount, p.currency)}
                    </option>
                  ))}
                </select>
              )}
              {can("front_office", "post_charge") && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => openPost("charge")}
                  disabled={busy || folio.status !== "open"}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {ar ? "بند" : "Charge"}
                </Button>
              )}
              {can("front_office", "collect") && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => openPost("payment")}
                  disabled={busy || folio.status !== "open"}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {ar ? "دفعة" : "Payment"}
                </Button>
              )}
              {can("front_office", "discount") && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openPost("discount")}
                  disabled={busy || folio.status !== "open"}
                >
                  {ar ? "خصم" : "Discount"}
                </Button>
              )}
              {can("front_office", "refund") && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openPost("refund")}
                  disabled={busy || folio.status !== "open"}
                >
                  {ar ? "رد مبلغ" : "Refund"}
                </Button>
              )}
              {can("front_office", "close_folio") && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => void closeFolio()}
                  disabled={
                    busy ||
                    folio.status !== "open" ||
                    folio.summary.balance !== 0
                  }
                >
                  <XCircle className="w-3.5 h-3.5" />
                  {ar ? "إغلاق الحساب" : "Close folio"}
                </Button>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {folioLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : !folio ? (
            <p className="text-sm text-muted-foreground py-10 text-center">
              {ar
                ? "اختر حساباً من القائمة لعرض حركاته ورصيده."
                : "Pick a folio above to see its ledger and balance."}
            </p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                {[
                  {
                    l: ar ? "مدين" : "Charges",
                    v: folio.summary.charges,
                  },
                  {
                    l: ar ? "مدفوع" : "Payments",
                    v: folio.summary.payments,
                  },
                  {
                    l: ar ? "تسويات" : "Adjustments",
                    v: folio.summary.adjustments,
                  },
                  {
                    l: ar ? "الرصيد" : "Balance",
                    v: folio.summary.balance,
                  },
                ].map((s) => (
                  <div
                    key={s.l}
                    className={`rounded-lg border p-2.5 ${
                      s.l === (ar ? "الرصيد" : "Balance")
                        ? "border-primary/40 bg-primary/5 font-semibold"
                        : ""
                    }`}
                  >
                    <div className="text-xs text-muted-foreground">{s.l}</div>
                    <div className="tabular-nums mt-0.5">
                      {money(s.v, currency)}
                    </div>
                  </div>
                ))}
              </div>

              <Tabs defaultValue="charges" className="w-full">
                <TabsList>
                  <TabsTrigger value="charges">
                    {ar ? "المصاريف" : "Charges"} ({charges.length})
                  </TabsTrigger>
                  <TabsTrigger value="payments">
                    {ar ? "المدفوعات" : "Payments"} ({payments.length})
                  </TabsTrigger>
                  <TabsTrigger value="history">
                    {ar ? "السجل" : "History"} ({folio.postings.length})
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="charges">
                  <PostingTable
                    postings={charges}
                    ar={ar}
                    currency={currency}
                    canVoid={
                      can("front_office", "void_charge") &&
                      folio.status === "open"
                    }
                    busy={busy}
                    onVoid={(id) => void voidPosting(id)}
                  />
                </TabsContent>
                <TabsContent value="payments">
                  <PostingTable
                    postings={payments}
                    ar={ar}
                    currency={currency}
                    canVoid={
                      can("front_office", "void_charge") &&
                      folio.status === "open"
                    }
                    busy={busy}
                    onVoid={(id) => void voidPosting(id)}
                  />
                </TabsContent>
                <TabsContent value="history">
                  <PostingTable
                    postings={folio.postings}
                    ar={ar}
                    currency={currency}
                    canVoid={
                      can("front_office", "void_charge") &&
                      folio.status === "open"
                    }
                    busy={busy}
                    onVoid={(id) => void voidPosting(id)}
                  />
                </TabsContent>
              </Tabs>

              {folio.summary.balance !== 0 && (
                <p className="text-xs text-muted-foreground">
                  {ar
                    ? "لا يمكن إغلاق الحساب إلا برصيد صفر — سجّل الدفعة أو التسوية أولاً."
                    : "A folio can only be closed at a zero balance — post the payment or adjustment first."}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? "فتح حساب جديد" : "New folio"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "الحساب يرحّل ليالي السعر من خطة السعر المختارة."
                : "The folio posts the rate nights for the selected rate plan."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label className="text-xs">
                {ar
                  ? "المقيم (بالاسم أو رقم الملف)"
                  : "Resident (name or code)"}
              </Label>
              <Input
                value={stayQuery}
                onChange={(e) => {
                  setStayQuery(e.target.value);
                  setChosenStay(null);
                }}
                placeholder={
                  ar ? "اكتب حرفين على الأقل" : "Type at least two letters"
                }
                className="h-8 text-xs mt-1"
              />
              {staySearching && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  {ar ? "جاري البحث…" : "Searching…"}
                </p>
              )}
              {stayResults.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border divide-y text-xs">
                  {stayResults.map((r) => (
                    <li key={r.id ?? `${r.profileId}-${r.roomId}`}>
                      <button
                        type="button"
                        onClick={() => pickStay(r)}
                        className="w-full text-start px-2 py-1.5 hover:bg-muted/60"
                      >
                        <span className="font-medium">{stayName(r)}</span>
                        <span className="text-muted-foreground">
                          {" · "}
                          {r.roomNumber
                            ? `${ar ? "غرفة" : "room"} ${r.roomNumber}`
                            : ar
                              ? "بدون غرفة"
                              : "no room"}
                          {r.roomType ? ` · ${r.roomType}` : ""}
                          {r.profileCode ? ` · ${r.profileCode}` : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {chosenStay && (
                <p className="text-[11px] mt-1 text-emerald-600">
                  {ar ? "تم اختيار: " : "Chosen: "}
                  {newFolio.guestName}
                  {chosenStay.roomNumber
                    ? ` · ${ar ? "غرفة" : "room"} ${chosenStay.roomNumber}`
                    : ""}
                  {newFolio.roomType ? ` · ${newFolio.roomType}` : ""}
                </p>
              )}
            </div>
            <div>
              <Label className="text-xs">
                {ar ? "نوع الغرفة" : "Room type"}
              </Label>
              <Input
                value={newFolio.roomType}
                readOnly
                className="h-8 text-xs mt-1 bg-muted/40"
                placeholder={ar ? "من التسكين" : "From the stay"}
              />
            </div>
            <div>
              <Label className="text-xs">
                {ar ? "خطة السعر" : "Rate plan"}
              </Label>
              <select
                value={newFolio.ratePlanId}
                onChange={(e) =>
                  setNewFolio((f) => ({ ...f, ratePlanId: e.target.value }))
                }
                className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="">{ar ? "بدون سعر" : "No rate plan"}</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {money(p.baseAmount, p.currency)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">{ar ? "الوصول" : "Arrival"}</Label>
              <Input
                type="date"
                value={newFolio.checkInDate}
                onChange={(e) =>
                  setNewFolio((f) => ({ ...f, checkInDate: e.target.value }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "المغادرة" : "Departure"}</Label>
              <Input
                type="date"
                value={newFolio.checkOutDate}
                onChange={(e) =>
                  setNewFolio((f) => ({ ...f, checkOutDate: e.target.value }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNewOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <PermissionGate anyPermission={[["front_office", "edit"]]}>
              <Button
                size="sm"
                className="gap-2"
                onClick={() => void createFolio()}
                disabled={busy || !canEdit || !newFolio.guestName.trim()}
              >
                <Plus className="w-4 h-4" />
                {ar ? "فتح الحساب وترحيل السعر" : "Open folio & post rate"}
              </Button>
            </PermissionGate>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={postOpen} onOpenChange={setPostOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {POSTING_KINDS[posting.kind]?.title[ar ? 0 : 1]}
            </DialogTitle>
            <DialogDescription>
              {folio
                ? `${ar ? "حساب" : "Folio"} #${folio.id} · ${folio.guestName}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">{ar ? "النوع" : "Kind"}</Label>
              <select
                value={posting.kind}
                onChange={(e) =>
                  setPosting((p) => ({ ...p, kind: e.target.value }))
                }
                className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
              >
                {Object.entries(POSTING_KINDS)
                  .filter(([, { button }]) => can("front_office", button))
                  .map(([value, { label }]) => (
                    <option key={value} value={value}>
                      {label[ar ? 0 : 1]}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">{ar ? "المبلغ" : "Amount"}</Label>
              <Input
                type="number"
                value={posting.amount}
                onChange={(e) =>
                  setPosting((p) => ({ ...p, amount: e.target.value }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "الكود" : "Code"}</Label>
              <Input
                value={posting.code}
                onChange={(e) =>
                  setPosting((p) => ({ ...p, code: e.target.value }))
                }
                className="h-8 text-xs mt-1 font-mono"
              />
            </div>
            {posting.kind === "discount" && (
              <div className="col-span-2">
                <Label className="text-xs">
                  {ar ? "الخصم على" : "Discount on"}
                </Label>
                <select
                  value={posting.discountOn}
                  onChange={(e) =>
                    setPosting((p) => ({ ...p, discountOn: e.target.value }))
                  }
                  className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value="room">
                    {ar ? "سعر الغرفة" : "Room rate"}
                  </option>
                  <option value="other">
                    {ar ? "خدمات أخرى" : "Other services"}
                  </option>
                </select>
              </div>
            )}
            {isMoney ? (
              <div>
                <Label className="text-xs">
                  {ar ? "طريقة الدفع" : "Method"}
                </Label>
                <select
                  value={posting.method}
                  onChange={(e) =>
                    setPosting((p) => ({ ...p, method: e.target.value }))
                  }
                  className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value="cash">{ar ? "نقدي" : "Cash"}</option>
                  <option value="card">{ar ? "بطاقة" : "Card"}</option>
                  <option value="transfer">{ar ? "تحويل" : "Transfer"}</option>
                  <option value="ota">{deskWord("ota", ar)}</option>
                </select>
              </div>
            ) : (
              <div>
                <Label className="text-xs">
                  {ar ? "البيان" : "Description"}
                </Label>
                <Input
                  value={posting.description}
                  onChange={(e) =>
                    setPosting((p) => ({ ...p, description: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            )}
            {isMoney && (
              <div className="col-span-2">
                <Label className="text-xs">{ar ? "المرجع" : "Reference"}</Label>
                <Input
                  value={posting.reference}
                  onChange={(e) =>
                    setPosting((p) => ({ ...p, reference: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPostOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            {canPost && (
              <Button
                size="sm"
                className="gap-2"
                onClick={() => void postToFolio()}
                disabled={busy || !posting.amount}
              >
                <Plus className="w-4 h-4" />
                {ar ? "ترحيل" : "Post"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
