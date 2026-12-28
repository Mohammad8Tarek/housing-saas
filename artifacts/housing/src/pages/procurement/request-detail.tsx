/**
 * Procurement · one purchase request.
 *
 * The head of the buying chain. Until now a request existed as a row that opened
 * a dialog, so nothing could link to it: an order could show the request number
 * but not take you to the request behind it. This page is that destination, and
 * it shows what the request asked for line by line, who raised it, the approval
 * trail as it happened, and the order it became.
 *
 * The approval trail is read from the approvals table rather than inferred from
 * the status, so a refusal shows its reason instead of a silent status change.
 */
import { useState } from "react";
import { Link, useParams } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, RefreshCw, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  money,
  StatusBadge,
  useActivePropertyId,
} from "./shared";
import { usePermission } from "@/hooks/use-permission";
import { showApiError } from "@/lib/api-error";

type RequestItem = {
  id: number;
  description: string;
  unit: string | null;
  quantity: string;
  unitPrice: string | null;
  notes: string | null;
};

type Approval = {
  id: number;
  action: string;
  actorName: string | null;
  note: string | null;
  createdAt: string;
};

type RequestDetail = {
  id: number;
  requestNumber: string;
  title: string;
  department: string | null;
  costCenterName?: string | null;
  costCenterNameAr?: string | null;
  status: string;
  priority: string;
  neededByDate: string | null;
  currency: string;
  totalAmount: string | null;
  requestedByName: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  notes: string | null;
  createdAt: string;
  items: RequestItem[];
  order: {
    id: number;
    orderNumber: string;
    status: string;
    supplierName: string | null;
    supplierNameAr: string | null;
  } | null;
  approvals: Approval[];
};

const PRIORITY: Record<string, [string, string]> = {
  low: ["Low", "منخفضة"],
  normal: ["Normal", "عادية"],
  high: ["High", "عالية"],
  urgent: ["Urgent", "عاجلة"],
};

const ACTION: Record<string, [string, string]> = {
  submitted: ["Submitted", "مقدَّم"],
  approved: ["Approved", "معتمد"],
  rejected: ["Rejected", "مرفوض"],
  converted: ["Converted to an order", "تحوّل إلى أمر شراء"],
  created: ["Created", "أُنشئ"],
};

export default function PurchaseRequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const requestId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/procurement/requests`;

  const query = useQuery({
    queryKey: ["/api/procurement/requests/detail", requestId, propertyId],
    queryFn: () =>
      apiGet<{ data: RequestDetail }>(
        `/api/procurement/requests/${requestId}`,
        propertyId,
      ),
    enabled: Number.isFinite(requestId) && requestId > 0,
    retry: false,
  });

  const { can } = usePermission();
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const action = (path: string, body?: unknown) =>
    apiSend(
      `/api/procurement/requests/${requestId}/${path}`,
      "POST",
      body ?? {},
      propertyId,
    );

  const afterAction = (message: string) => () => {
    toast.success(message);
    setRejecting(false);
    setReason("");
    void query.refetch();
    void queryClient.invalidateQueries({
      queryKey: ["/api/procurement/requests"],
    });
  };

  const submitMutation = useMutation({
    mutationFn: () => action("submit"),
    onSuccess: afterAction(
      ar ? "تم إرسال الطلب للاعتماد" : "Sent for approval",
    ),
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الإرسال" : "Failed to submit"),
  });

  const approveMutation = useMutation({
    mutationFn: () => action("approve"),
    onSuccess: afterAction(ar ? "تم اعتماد الطلب" : "Request approved"),
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الاعتماد" : "Failed to approve"),
  });

  const rejectMutation = useMutation({
    mutationFn: () => action("reject", { reason: reason.trim() }),
    onSuccess: afterAction(ar ? "تم رفض الطلب" : "Request rejected"),
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الرفض" : "Failed to reject"),
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const request = query.data?.data;
  if (!request) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يتم العثور على طلب الشراء هذا."
            : "This purchase request was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "طلبات الشراء" : "Purchase requests"}
          </Button>
        </Link>
      </div>
    );
  }

  const currency = request.currency || "EGP";
  const lines = request.items ?? [];
  const computedTotal = lines.reduce(
    (sum, line) =>
      sum + Number(line.quantity ?? 0) * Number(line.unitPrice ?? 0),
    0,
  );
  const total =
    request.totalAmount != null ? Number(request.totalAmount) : computedTotal;
  const priority = PRIORITY[request.priority] ?? [
    request.priority,
    request.priority,
  ];
  const supplier =
    request.order &&
    ((ar ? request.order.supplierNameAr : request.order.supplierName) ||
      request.order.supplierName ||
      request.order.supplierNameAr);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "المشتريات / طلبات الشراء / طلب"
            : "Procurement / Purchase requests / Request"
        }
        title={`${request.requestNumber} · ${request.title}`}
        subtitle={[
          request.department,
          ar ? priority[1] : priority[0],
          request.requestedByName,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            {request.status === "draft" && can("procurement", "edit") && (
              <Button
                size="sm"
                onClick={() => submitMutation.mutate()}
                disabled={submitMutation.isPending}
                className="gap-1.5"
              >
                <Send className="h-4 w-4" />
                {ar ? "إرسال للاعتماد" : "Send for approval"}
              </Button>
            )}
            {request.status === "submitted" &&
              can("procurement", "approve") && (
                <>
                  <Button
                    size="sm"
                    onClick={() => approveMutation.mutate()}
                    disabled={approveMutation.isPending}
                    className="gap-1.5"
                  >
                    <Check className="h-4 w-4" />
                    {ar ? "اعتماد" : "Approve"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRejecting(true)}
                    className="gap-1.5 text-destructive"
                  >
                    <X className="h-4 w-4" />
                    {ar ? "رفض" : "Reject"}
                  </Button>
                </>
              )}
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "طلبات الشراء" : "Purchase requests"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الحالة" : "Status"}
          </p>
          <StatusBadge status={request.status} ar={ar} />
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الإجمالي" : "Total"}
          </p>
          <p className="text-lg font-semibold">{money(total, currency)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "مطلوب بحلول" : "Needed by"}
          </p>
          <p className="text-sm">
            {request.neededByDate ? formatDate(request.neededByDate) : "—"}
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "مركز التكلفة" : "Cost centre"}
          </p>
          <p className="text-sm">
            {(ar ? request.costCenterNameAr : request.costCenterName) ||
              request.costCenterName ||
              request.costCenterNameAr ||
              "—"}
          </p>
        </div>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">{ar ? "البنود" : "Lines"}</h2>
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/40 text-xs text-muted-foreground">
                <th className="p-3 text-start">
                  {ar ? "الوصف" : "Description"}
                </th>
                <th className="p-3 text-start">{ar ? "الوحدة" : "Unit"}</th>
                <th className="p-3 text-start">{ar ? "الكمية" : "Quantity"}</th>
                <th className="p-3 text-start">
                  {ar ? "سعر الوحدة" : "Unit price"}
                </th>
                <th className="p-3 text-start">
                  {ar ? "الإجمالي" : "Line total"}
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-t border-border/70">
                  <td className="p-3">{line.description}</td>
                  <td className="p-3 text-xs">{line.unit || "—"}</td>
                  <td className="p-3 text-xs">
                    {Number(line.quantity).toLocaleString(
                      ar ? "ar-EG" : "en-GB",
                    )}
                  </td>
                  <td className="p-3 text-xs">
                    {line.unitPrice != null
                      ? money(line.unitPrice, currency)
                      : "—"}
                  </td>
                  <td className="p-3 text-xs">
                    {line.unitPrice != null
                      ? money(
                          Number(line.quantity) * Number(line.unitPrice),
                          currency,
                        )
                      : "—"}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-border/70 bg-muted/20">
                <td className="p-3 text-xs font-semibold" colSpan={4}>
                  {ar ? "الإجمالي" : "Total"}
                </td>
                <td className="p-3 text-xs font-semibold">
                  {money(total, currency)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "أمر الشراء الناتج" : "The order it became"}
        </h2>
        {request.order ? (
          <div className="rounded-xl border border-border/70 bg-card p-4 text-sm">
            <p>
              <Link
                href={`/${propertySlug || "all"}/procurement/orders/${request.order.id}`}
                className="text-primary hover:underline"
              >
                {request.order.orderNumber}
              </Link>
              {supplier ? ` · ${supplier}` : ""}
            </p>
            <p className="mt-1">
              <StatusBadge status={request.order.status} ar={ar} />
            </p>
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لم يتحوّل هذا الطلب إلى أمر شراء بعد."
              : "This request has not been turned into an order yet."}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "مسار الاعتماد" : "Approval trail"}
        </h2>
        {request.approvals.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد خطوات اعتماد مسجَّلة."
              : "No approval steps recorded yet."}
          </p>
        ) : (
          <div className="space-y-2">
            {request.approvals.map((step) => {
              const label = ACTION[step.action] ?? [step.action, step.action];
              return (
                <div
                  key={step.id}
                  className="rounded-xl border border-border/70 bg-card p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {ar ? label[1] : label[0]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {step.actorName || "—"} · {formatDate(step.createdAt)}
                    </span>
                  </div>
                  {step.note ? (
                    <p className="mt-1 text-xs whitespace-pre-wrap">
                      {step.note}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {rejecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-xl bg-card p-4 shadow-lg">
            <p className="text-sm font-semibold">
              {ar ? "سبب الرفض" : "Reason for refusing"}
            </p>
            <p className="text-xs text-muted-foreground">
              {ar
                ? "يُسجَّل السبب في مسار الاعتماد ليقرأه من قدّم الطلب."
                : "The reason is recorded in the approval trail for whoever raised it."}
            </p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-border bg-background p-2 text-sm"
              placeholder={ar ? "اكتب السبب…" : "Write the reason…"}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRejecting(false)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => rejectMutation.mutate()}
                disabled={
                  rejectMutation.isPending || reason.trim().length === 0
                }
              >
                {ar ? "رفض الطلب" : "Refuse the request"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {request.notes ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">{ar ? "ملاحظات" : "Notes"}</h2>
          <p className="text-sm whitespace-pre-wrap">{request.notes}</p>
        </section>
      ) : null}
    </div>
  );
}
