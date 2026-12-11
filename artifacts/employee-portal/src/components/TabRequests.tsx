import { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, X, Star } from "lucide-react";
import { SkeletonList } from "./SkeletonLoader";
import { useLocation } from "wouter";
import { useTheme } from "../lib/theme";
import { apiFetch } from "../lib/api";
import { useQueryClient } from "@tanstack/react-query";
import {
  useMyMaintenance,
  portalKeys,
  type MaintenanceRequest,
} from "../lib/portal-queries";
import MaterialIcon from "./MaterialIcon";
import { toast } from "sonner";
import { hapticFeedback } from "../lib/haptics";
import { MotionCard, MotionButton, StaggerItem } from "./motion-primitives";

interface Request {
  id: number;
  category: string;
  problemType: string;
  description: string;
  status: string;
  priority: string;
  reportedAt: string;
  resolvedAt: string | null;
  notes: string | null;
  photoUrl?: string | null;
  photoUrls?: string[] | null;
  rating?: number | null;
  ratingComment?: string | null;
  ratedAt?: string | null;
}

interface RequestForm {
  category: string;
  problemType: string;
  description: string;
  priority: string;
  photos: string[];
}

const MAX_PHOTOS = 4;

const categoryConfig: Record<
  string,
  { icon: string; types: [string, string][] }
> = {
  maintenance: {
    icon: "build",
    types: [
      ["", "Select Issue Type"],
      ["ac_issue", "AC Issue"],
      ["plumbing", "Plumbing"],
      ["electrical", "Electrical"],
      ["furniture", "Furniture"],
      ["cleaning", "Cleaning"],
      ["internet", "Internet"],
      ["other", "Other"],
    ],
  },
  housekeeping: {
    icon: "cleaning_services",
    types: [
      ["", "Select Issue Type"],
      ["room_cleaning", "Room Cleaning"],
      ["linen_change", "Linen Change"],
      ["deep_cleaning", "Deep Cleaning"],
      ["trash_removal", "Trash Removal"],
      ["restroom", "Restroom Cleaning"],
      ["other", "Other"],
    ],
  },
  complaint: {
    icon: "warning",
    types: [
      ["", "Select Issue Type"],
      ["harassment", "Harassment"],
      ["noise", "Noise Complaint"],
      ["cleanliness", "Cleanliness Issue"],
      ["maintenance_unresolved", "Unresolved Maintenance"],
      ["neighbor", "Neighbor Issue"],
      ["other", "Other"],
    ],
  },
};

const requestIcons: Record<string, string> = {
  ac_issue: "ac_unit",
  plumbing: "water_drop",
  electrical: "lightbulb",
  furniture: "chair",
  cleaning: "cleaning_services",
  internet: "wifi",
  room_cleaning: "cleaning_services",
  linen_change: "bed",
  deep_cleaning: "cleaning_services",
  trash_removal: "delete_outline",
  restroom: "water_drop",
  harassment: "gavel",
  noise: "volume_up",
  cleanliness: "cleaning_services",
  maintenance_unresolved: "build",
  neighbor: "people",
  other: "build",
};

const statusInfo: Record<
  string,
  { label: string; labelAr: string; icon: string; cls: string }
> = {
  open: {
    label: "Scheduled",
    labelAr: "مجدول",
    icon: "schedule",
    cls: "bg-yellow-400/10 text-yellow-400 border-yellow-400/20",
  },
  in_progress: {
    label: "In Progress",
    labelAr: "قيد التنفيذ",
    icon: "hourglass_empty",
    cls: "bg-blue-400/10 text-blue-400 border-blue-400/20",
  },
  resolved: {
    label: "Completed",
    labelAr: "مكتمل",
    icon: "check_circle",
    cls: "bg-green-400/10 text-green-400 border-green-400/20",
  },
  completed: {
    label: "Completed",
    labelAr: "مكتمل",
    icon: "check_circle",
    cls: "bg-green-400/10 text-green-400 border-green-400/20",
  },
  done: {
    label: "Done",
    labelAr: "منجز",
    icon: "check_circle",
    cls: "bg-green-400/10 text-green-400 border-green-400/20",
  },
  closed: {
    label: "Closed",
    labelAr: "مغلق",
    icon: "do_not_disturb",
    cls: "bg-muted2/10 text-muted2 border-border2",
  },
};

export const isRequestCompleted = (st?: string | null) =>
  ["resolved", "closed", "completed", "done"].includes(
    (st || "").toLowerCase(),
  );

export default function TabRequests() {
  const { t, lang } = useTheme();
  const isRtl = lang === "ar";
  const [, setLocation] = useLocation();
  const [form, setForm] = useState<RequestForm>({
    category: "maintenance",
    problemType: "",
    description: "",
    priority: "medium",
    photos: [],
  });
  const [status, setStatus] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [msg, setMsg] = useState("");
  const queryClient = useQueryClient();
  const maintenanceQuery = useMyMaintenance();
  const requests = (maintenanceQuery.data ?? []) as unknown as Request[];
  const loadingHistory = maintenanceQuery.isLoading && !maintenanceQuery.data;
  const [showForm, setShowForm] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const fetchHistory = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: portalKeys.maintenance });
  }, [queryClient]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("loading");
    setMsg("");
    try {
      const res = await apiFetch("/api/portal-data/my-maintenance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: form.category,
          problemType: form.problemType,
          description: form.description,
          priority: form.priority,
          photoUrls: form.photos,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed");

      // Optimistic update
      if (data.request) {
        queryClient.setQueryData<MaintenanceRequest[]>(
          portalKeys.maintenance,
          (prev) => [data.request, ...(prev ?? [])],
        );
      }

      await hapticFeedback("medium");
      toast.success(
        isRtl ? "تم إرسال الطلب بنجاح" : "Request submitted successfully",
      );
      setStatus("success");
      setForm({
        category: "maintenance",
        problemType: "",
        description: "",
        priority: "medium",
        photos: [],
      });
      setShowForm(false);
      setTimeout(() => {
        setStatus("idle");
        fetchHistory();
      }, 2500);
    } catch (err: unknown) {
      toast.error(isRtl ? "فشل في إرسال الطلب" : "Failed to submit request");
      setStatus("error");
    }
  };

  const cats = [
    {
      id: "maintenance",
      icon: "build",
      title: isRtl ? "صيانة" : "Maintenance",
      desc: isRtl
        ? "إصلاحات المنشأة، الكهرباء، السباكة، أو أنظمة التكييف"
        : "Facility repairs, electrical, plumbing, or AC systems.",
      action: isRtl ? "الإبلاغ عن مشكلة" : "Report Issue",
    },
    {
      id: "housekeeping",
      icon: "cleaning_services",
      title: isRtl ? "نظافة الغرف" : "Housekeeping",
      desc: isRtl
        ? "طلبات التنظيف، تغيير الملاءات، أو إعادة التموين"
        : "Cleaning requests, linen exchange, or supply restock.",
      action: isRtl ? "جدولة خدمة" : "Schedule Service",
    },
    {
      id: "complaint",
      icon: "warning",
      title: isRtl ? "شكوى" : "Complaint",
      desc: isRtl
        ? "مشاكل الضوضاء، مخاوف السلامة، أو ملاحظات الموظفين"
        : "Noise issues, safety concerns, or staff feedback.",
      action: isRtl ? "تقديم شكوى" : "File Complaint",
    },
  ];

  const [statusFilter, setStatusFilter] = useState<
    "all" | "open" | "in_progress" | "done"
  >("all");
  const [search, setSearch] = useState("");

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      const st = (r.status || "").toLowerCase();
      if (statusFilter === "open" && st !== "open") return false;
      if (statusFilter === "in_progress" && st !== "in_progress") return false;
      if (statusFilter === "done" && !isRequestCompleted(r.status))
        return false;
      if (!q) return true;
      return [r.problemType, r.description, r.category, `#${r.id}`]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [requests, statusFilter, search]);

  const displayedRequests = showAll
    ? filteredRequests
    : filteredRequests.slice(0, 4);
  const pendingCount = requests.filter((r) =>
    ["open", "in_progress"].includes((r.status || "").toLowerCase()),
  ).length;
  const unratedRequests = requests.filter(
    (r) => isRequestCompleted(r.status) && !r.rating,
  );

  return (
    <div className="px-4 pt-4 pb-4 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2
            className="text-xl font-bold text-foreground"
            style={{ fontFamily: "'Playfair Display', serif" }}
          >
            {isRtl ? "طلبات الخدمة" : "Service Requests"}
          </h2>
          <p className="text-[11px] text-muted2 mt-0.5">
            {isRtl
              ? "تقديم طلبات الصيانة والخدمات مباشرة لفريق المرافق"
              : "Request maintenance, housekeeping, or report issues directly to the facilities team."}
          </p>
        </div>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-card border border-border2 rounded-2xl p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-accent2/10 flex items-center justify-center flex-shrink-0">
            <MaterialIcon
              icon="pending_actions"
              size={22}
              className="text-accent2"
            />
          </div>
          <div>
            <div className="text-lg font-bold text-foreground">
              {pendingCount}
            </div>
            <div className="text-[10px] text-muted2 uppercase tracking-wider">
              {isRtl ? "قيد الانتظار" : "Pending"}
            </div>
          </div>
        </div>
        <div className="bg-card border border-border2 rounded-2xl p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-surface border border-border2 flex items-center justify-center flex-shrink-0">
            <MaterialIcon icon="history" size={22} className="text-muted2" />
          </div>
          <div>
            <div className="text-lg font-bold text-foreground">
              {requests.length}
            </div>
            <div className="text-[10px] text-muted2 uppercase tracking-wider">
              {isRtl ? "الإجمالي" : "Total"}
            </div>
          </div>
        </div>
      </div>

      {/* Category Cards */}
      <div>
        <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
          <MaterialIcon icon="add_circle" size={18} className="text-accent2" />
          {isRtl ? "طلب جديد" : "New Request"}
        </h3>
        <div className="grid gap-3">
          {cats.map((c) => (
            <MotionCard
              key={c.id}
              onClick={() => {
                setShowForm(true);
                setForm((f) => ({ ...f, category: c.id, problemType: "" }));
              }}
              className="group bg-card border border-border2 rounded-2xl p-4 text-left hover:border-accent2/30 hover:shadow-md transition-colors"
            >
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 rounded-xl bg-accent2/10 group-hover:bg-accent2/20 transition-colors flex items-center justify-center flex-shrink-0">
                  <MaterialIcon
                    icon={c.icon}
                    size={24}
                    className="text-accent2"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm text-foreground">
                    {c.title}
                  </div>
                  <div className="text-[11px] text-muted2 mt-0.5 leading-relaxed">
                    {c.desc}
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-accent2 opacity-0 group-hover:opacity-100 transition-all">
                  {c.action} <MaterialIcon icon="arrow_forward" size={16} />
                </div>
              </div>
            </MotionCard>
          ))}
        </div>
      </div>

      {/* New Request Form (collapsible) */}
      {showForm && (
        <div className="bg-card border border-border2 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <MaterialIcon
                icon="post_add"
                size={18}
                className="text-accent2"
              />
              {isRtl ? "تذكرة جديدة" : "New Ticket"}
            </h3>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <StaggerItem index={0}>
              <div>
                <label className="text-[10px] font-semibold uppercase tracking-wider text-muted2 block mb-2">
                  {isRtl ? "نوع المشكلة" : "Problem Type"}
                </label>
                <select
                  value={form.problemType}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, problemType: e.target.value }))
                  }
                  required
                  className="w-full bg-surface border border-border2 text-foreground rounded-xl py-3 px-4 text-[12px] outline-none focus:border-accent2/50 transition-colors appearance-none"
                >
                  {categoryConfig[form.category]?.types.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </StaggerItem>

            <StaggerItem index={1}>
              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-muted2 block mb-2">
                    {isRtl ? "مستوى الأولوية" : "Priority Level"}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      {
                        id: "low",
                        cls: "bg-green-500/10 text-green-400 border-green-500/20",
                      },
                      {
                        id: "medium",
                        cls: "bg-accent2/10 text-accent2 border-accent2/30",
                      },
                      {
                        id: "high",
                        cls: "bg-red-500/10 text-red-400 border-red-500/20",
                      },
                    ].map((p) => (
                      <MotionButton
                        type="button"
                        key={p.id}
                        onClick={() =>
                          setForm((f) => ({ ...f, priority: p.id }))
                        }
                        className={`py-2.5 rounded-xl text-[12px] font-bold border transition-all ${
                          form.priority === p.id
                            ? p.cls
                            : "bg-surface border-border2 text-muted2 hover:border-accent2/30"
                        }`}
                      >
                        {p.id === "low"
                          ? isRtl
                            ? "منخفضة"
                            : "Low"
                          : p.id === "medium"
                            ? isRtl
                              ? "متوسطة"
                              : "Medium"
                            : isRtl
                              ? "عالية"
                              : "High"}
                      </MotionButton>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-muted2 block mb-2">
                    {isRtl ? "الوصف" : "Description"}
                  </label>
                  <textarea
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    required
                    minLength={5}
                    rows={3}
                    className="w-full bg-surface border border-border2 text-foreground rounded-xl py-3 px-4 text-[12px] outline-none focus:border-accent2/50 transition-colors resize-none placeholder:text-muted2/50"
                  />
                </div>
              </div>
            </StaggerItem>

            <StaggerItem index={2}>
              <div>
                <label className="text-[10px] font-semibold uppercase tracking-wider text-muted2 block mb-2">
                  {isRtl ? "المرفقات" : "Attachments"}
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {form.photos.map((src, i) => (
                    <div
                      key={i}
                      className="relative w-20 h-20 rounded-xl overflow-hidden border border-border2 flex-shrink-0"
                    >
                      <img
                        decoding="async"
                        loading="lazy"
                        src={src}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                      <MotionButton
                        type="button"
                        aria-label={isRtl ? "حذف الصورة" : "Remove photo"}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            photos: f.photos.filter((_, j) => j !== i),
                          }))
                        }
                        className="absolute top-1 end-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-white/30 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </MotionButton>
                    </div>
                  ))}
                  {form.photos.length < MAX_PHOTOS && (
                    <label className="flex flex-col items-center justify-center gap-1 w-20 h-20 rounded-xl bg-surface border border-dashed border-border2 cursor-pointer hover:border-accent2/40 transition-colors">
                      <MaterialIcon
                        icon="add_a_photo"
                        size={20}
                        className="text-accent2"
                      />
                      <span className="text-[9px] text-muted2">
                        {isRtl ? "صورة" : "Photo"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.currentTarget.value = "";
                          files.forEach((file) => {
                            const r = new FileReader();
                            r.onload = () =>
                              setForm((p) =>
                                p.photos.length >= MAX_PHOTOS
                                  ? p
                                  : {
                                      ...p,
                                      photos: [...p.photos, r.result as string],
                                    },
                              );
                            r.readAsDataURL(file);
                          });
                        }}
                      />
                    </label>
                  )}
                </div>
                <p className="text-[10px] text-muted2 mt-1.5">
                  {isRtl
                    ? `يمكنك إرفاق حتى ${MAX_PHOTOS} صور`
                    : `Attach up to ${MAX_PHOTOS} photos`}
                </p>
              </div>
            </StaggerItem>

            <StaggerItem index={3}>
              <MotionButton
                type="submit"
                disabled={status === "loading" || status === "success"}
                className="w-full py-3 rounded-xl bg-accent2 text-accent2-foreground text-[13px] font-bold hover:scale-[1.01] active:scale-100 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {status === "loading" ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t("request.submitting")}
                  </>
                ) : (
                  <>
                    <MaterialIcon icon="send" size={16} />
                    {isRtl ? "تقديم طلب" : "Submit Request"}
                  </>
                )}
              </MotionButton>
            </StaggerItem>
          </form>
        </div>
      )}

      {/* My Requests */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <MaterialIcon icon="list_alt" size={18} className="text-accent2" />
            {isRtl ? "طلباتي" : "My Requests"}
          </h3>
          {filteredRequests.length > 4 && (
            <MotionButton
              onClick={() => setShowAll(!showAll)}
              className="text-xs font-semibold text-accent2 hover:text-accent2/80 transition-colors bg-accent2/5 px-2 py-1 rounded-md"
            >
              {showAll
                ? isRtl
                  ? "عرض أقل"
                  : "View Less"
                : isRtl
                  ? "عرض الكل"
                  : "View All"}
            </MotionButton>
          )}
        </div>

        {requests.length > 0 && (
          <div className="mb-3 space-y-2">
            <div className="relative">
              <MaterialIcon
                icon="search"
                size={16}
                className="absolute top-1/2 -translate-y-1/2 start-3 text-muted2"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl ? "ابحث في طلباتي..." : "Search my requests..."
                }
                aria-label={isRtl ? "بحث" : "Search"}
                className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-surface border border-border2 text-[13px] text-foreground placeholder:text-muted2 focus:outline-none focus:border-accent2/50"
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1">
              {(
                [
                  ["all", isRtl ? "الكل" : "All"],
                  ["open", isRtl ? "مفتوح" : "Open"],
                  ["in_progress", isRtl ? "جاري" : "In Progress"],
                  ["done", isRtl ? "منجز" : "Done"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setStatusFilter(id)}
                  aria-pressed={statusFilter === id}
                  className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    statusFilter === id
                      ? "bg-accent2 text-accent2-foreground"
                      : "bg-surface border border-border2 text-muted2 hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Unrated Completed Requests Attention Banner */}
        {unratedRequests.length > 0 && !loadingHistory && (
          <div className="mb-3 bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent border border-amber-500/30 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 shadow-xs">
                <Star className="w-5 h-5 fill-amber-500" />
              </div>
              <div>
                <p className="text-xs font-bold text-foreground">
                  {isRtl
                    ? `لديك ${unratedRequests.length} طلب مكتمل بانتظار تقييمك`
                    : `You have ${unratedRequests.length} completed request(s) awaiting your rating`}
                </p>
                <p className="text-[10px] text-muted2 mt-0.5">
                  {isRtl
                    ? "تقييمك مهم جداً لمراقبة جودة الصيانة وخدمة الغرف"
                    : "Your feedback is vital to evaluate maintenance & housekeeping quality"}
                </p>
              </div>
            </div>
            <button
              onClick={() =>
                setLocation("/request-details?id=" + unratedRequests[0].id)
              }
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold text-xs shrink-0 transition-colors shadow-xs"
            >
              {isRtl ? "تقييم الآن" : "Rate"}
            </button>
          </div>
        )}

        {loadingHistory ? (
          <SkeletonList items={3} />
        ) : displayedRequests.length === 0 ? (
          <div className="bg-card border border-border2 rounded-2xl p-10 text-center">
            <div className="w-14 h-14 bg-surface rounded-2xl flex items-center justify-center mx-auto mb-3">
              <MaterialIcon
                icon="inbox"
                size={24}
                className="text-muted2 opacity-40"
              />
            </div>
            <p className="text-[13px] text-muted2 font-medium">
              {requests.length > 0
                ? isRtl
                  ? "لا توجد نتائج مطابقة"
                  : "No matching requests"
                : isRtl
                  ? "لا توجد طلبات"
                  : "No requests yet"}
            </p>
            <p className="text-[11px] text-muted2/60 mt-1">
              {requests.length > 0
                ? isRtl
                  ? "جرّب تغيير الفلتر أو البحث"
                  : "Try a different filter or search"
                : isRtl
                  ? "أنشئ طلبك الأول من الأعلى"
                  : "Create your first request above"}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {displayedRequests.map((req, idx) => {
              const normStatus = (req.status || "").toLowerCase();
              const si = statusInfo[normStatus] ?? statusInfo.open;
              const sLabel = isRtl ? si.labelAr : si.label;
              const icon =
                requestIcons[req.problemType] ??
                categoryConfig[req.category]?.icon ??
                "build";
              const pb =
                req.priority === "high"
                  ? "text-red-400"
                  : req.priority === "low"
                    ? "text-green-400"
                    : "text-accent2";
              return (
                <StaggerItem key={req.id} index={idx}>
                  <MotionButton
                    onClick={() => setLocation("/request-details?id=" + req.id)}
                    className="w-full bg-surface border border-border2 hover:border-accent2/40 rounded-xl p-3 flex gap-3 text-left transition-all hover:bg-surface-hover hover:shadow-sm group text-start"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-surface border border-border2 group-hover:border-accent2/20 group-hover:bg-accent2/5 transition-colors ${pb}`}
                    >
                      <MaterialIcon icon={icon} size={20} />
                    </div>
                    <div className="flex-1 min-w-0 py-0.5">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h4 className="font-semibold text-sm text-foreground truncate">
                          {isRtl
                            ? (req as any).problemTypeAr || req.problemType
                            : req.problemType}
                        </h4>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {req.rating ? (
                            <span className="flex items-center gap-0.5 text-[10px] font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                              <Star className="w-2.5 h-2.5 fill-amber-500" />
                              {req.rating}/5
                            </span>
                          ) : isRequestCompleted(req.status) ? (
                            <span className="flex items-center gap-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30 animate-pulse">
                              <Star className="w-2.5 h-2.5 fill-amber-400" />
                              {isRtl ? "قيّم الآن" : "Rate Now"}
                            </span>
                          ) : null}
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${si.cls || "text-gray-500"} bg-opacity-10 dark:bg-opacity-20`}
                          >
                            {sLabel}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-muted2 truncate">
                        {req.description}
                      </p>
                      {/* Mini Stepper Progress Bar */}
                      <div className="mt-2.5 pt-2 border-t border-border2/40 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-1 flex-1">
                          <div
                            className="h-1 flex-1 rounded-full bg-accent2"
                            title={isRtl ? "تم الإبلاغ" : "Reported"}
                          />
                          <div
                            className={`h-1 flex-1 rounded-full ${
                              req.status === "open" ||
                              req.status === "in_progress" ||
                              req.status === "resolved" ||
                              req.status === "closed"
                                ? "bg-accent2"
                                : "bg-muted"
                            }`}
                            title={isRtl ? "تمت الجدولة" : "Scheduled"}
                          />
                          <div
                            className={`h-1 flex-1 rounded-full ${
                              req.status === "in_progress"
                                ? "bg-accent2 animate-pulse"
                                : req.status === "resolved" ||
                                    req.status === "closed"
                                  ? "bg-accent2"
                                  : "bg-muted"
                            }`}
                            title={isRtl ? "جاري الإصلاح" : "In Progress"}
                          />
                          <div
                            className={`h-1 flex-1 rounded-full ${
                              req.status === "resolved" ||
                              req.status === "closed"
                                ? "bg-emerald-500"
                                : "bg-muted"
                            }`}
                            title={isRtl ? "مكتمل" : "Resolved"}
                          />
                        </div>
                        <span className="text-[10px] font-semibold text-muted2 shrink-0">
                          {req.status === "resolved" || req.status === "closed"
                            ? isRtl
                              ? "مكتمل"
                              : "Resolved"
                            : req.status === "in_progress"
                              ? isRtl
                                ? "جاري الإصلاح"
                                : "In Progress"
                              : isRtl
                                ? "تمت الجدولة"
                                : "Scheduled"}
                        </span>
                      </div>
                    </div>
                  </MotionButton>
                </StaggerItem>
              );
            })}
          </div>
        )}

        {/* Request summary footer */}
        {requests.length > 0 && (
          <div className="flex items-center justify-center gap-4 mt-3 px-3 py-2 text-[10px] text-muted2/50">
            <span>
              {
                requests.filter(
                  (r) => r.status === "resolved" || r.status === "closed",
                ).length
              }{" "}
              {isRtl ? "مكتمل" : "Completed"}
            </span>
            <span className="w-1 h-1 rounded-full bg-muted2/30" />
            <span>
              {requests.filter((r) => r.status === "open").length}{" "}
              {isRtl ? "مفتوح" : "Open"}
            </span>
            <span className="w-1 h-1 rounded-full bg-muted2/30" />
            <span>
              {requests.filter((r) => r.status === "in_progress").length}{" "}
              {isRtl ? "قيد التنفيذ" : "In Progress"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
