/**
 * Sports · Activity page.
 *
 * The activity, its weekly slots, who is enrolled, and the attendance sheet for
 * one occurrence of one slot. Everything about the class is here because that
 * is how the club works it: the coach opens the slot, marks who came, and the
 * roster is the same list the receptionist enrolled people into.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  Check,
  Download,
  Plus,
  Upload,
  RefreshCw,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getApiBaseUrl } from "@/lib/api-origin";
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
import { showApiError } from "@/lib/api-error";
  ATTENDANCE_STATUS_LABELS,
  CATEGORIES,
  DAYS,
  ENROLMENT_STATUS_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type MemberLookup,
  type SportActivity,
  type SportEnrollment,
  type SportSession,
} from "./shared";

const today = () => new Date().toISOString().slice(0, 10);

type Detail = {
  activity: SportActivity;
  sessions: SportSession[];
  enrollments: SportEnrollment[];
};

export default function SportActivityPage() {
  const params = useParams<{ id: string }>();
  const activityId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();

  const downloadEnrollments = async () => {
    const query = new URLSearchParams();
    if (propertyId) query.set("propertyId", String(propertyId));
    query.set("activityId", String(activityId));
    const response = await fetch(
      `${getApiBaseUrl()}/api/sports/enrollments/export.csv?${query.toString()}`,
      { credentials: "include" },
    );
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sports-enrollments-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const downloadSessions = async () => {
    const code = detail.data?.data?.activity?.code ?? "";
    const query = new URLSearchParams();
    if (propertyId) query.set("propertyId", String(propertyId));
    query.set("activityCode", code);
    const response = await fetch(
      `${getApiBaseUrl()}/api/sports/sessions/export.csv?${query.toString()}`,
      { credentials: "include" },
    );
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sport-sessions-${code || "activity"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [slotImportOpen, setSlotImportOpen] = useState(false);
  const [slotCsv, setSlotCsv] = useState("");
  const [slotFileName, setSlotFileName] = useState("");
  const [slotPlan, setSlotPlan] = useState<any>(null);

  const runSlotImport = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: any }>(
        "/api/sports/sessions/import",
        "POST",
        { csv: slotCsv, dryRun },
        propertyId,
      ),
    onSuccess: (result: any, dryRun: boolean) => {
      const plan = result?.data ?? null;
      setSlotPlan({ ...(plan ?? {}), dryRun });
      if (!dryRun) {
        toast.success(
          ar
            ? `تم الاستيراد: ${plan?.toCreate ?? 0} جديد، ${plan?.toUpdate ?? 0} تحديث`
            : `Imported: ${plan?.toCreate ?? 0} new, ${plan?.toUpdate ?? 0} updated`,
        );
        setSlotImportOpen(false);
        setSlotCsv("");
        setSlotFileName("");
        setSlotPlan(null);
        queryClient.invalidateQueries({ queryKey: ["/api/sports"] });
      }
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    dayOfWeek: "1",
    startTime: "18:00",
    endTime: "19:00",
    venue: "",
    coachName: "",
    capacity: "",
  });

  const [enrolOpen, setEnrolOpen] = useState(false);
  const [participantKind, setParticipantKind] = useState("member");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberId, setMemberId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [paid, setPaid] = useState("0");

  const [attendanceSession, setAttendanceSession] =
    useState<SportSession | null>(null);
  const [attendanceDate, setAttendanceDate] = useState(today());
  const [marks, setMarks] = useState<Record<number, string>>({});

  const detail = useQuery({
    queryKey: ["/api/sports/activities", propertyId, activityId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Detail }>(
        `/api/sports/activities/${activityId}`,
        propertyId,
      ),
    enabled: !!propertyId && Number.isFinite(activityId),
    staleTime: 10_000,
    retry: false,
  });

  const lookup = useQuery({
    queryKey: ["/api/sports/members-lookup", propertyId, memberSearch],
    queryFn: () =>
      apiGet<{ success: boolean; data: MemberLookup[] }>(
        `/api/sports/members-lookup?search=${encodeURIComponent(memberSearch)}`,
        propertyId,
      ),
    enabled: !!propertyId && enrolOpen && participantKind === "member",
    staleTime: 15_000,
    retry: false,
  });

  const attendance = useQuery({
    queryKey: [
      "/api/sports/attendance",
      propertyId,
      attendanceSession?.id,
      attendanceDate,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          session: SportSession;
          sessionDate: string;
          roster: {
            enrollmentId: number;
            memberNumber: string | null;
            memberNameAr: string | null;
            memberNameEn: string | null;
            guestName: string;
            participantKind: string;
          }[];
          marks: { enrollmentId: number; status: string }[];
        };
      }>(
        `/api/sports/sessions/${attendanceSession?.id}/attendance?date=${attendanceDate}`,
        propertyId,
      ),
    enabled: !!propertyId && !!attendanceSession,
    staleTime: 5_000,
    retry: false,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/sports"] });

  const addSession = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/sports/activities/${activityId}/sessions`,
        "POST",
        {
          dayOfWeek: Number(sessionForm.dayOfWeek),
          startTime: sessionForm.startTime,
          endTime: sessionForm.endTime,
          venue: sessionForm.venue,
          coachName: sessionForm.coachName,
          capacity: Number(sessionForm.capacity || 0),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تمت إضافة الموعد" : "Slot added");
      setSessionOpen(false);
      invalidate();
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const deleteSession = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/sports/sessions/${id}`, "DELETE", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم الحذف" : "Removed");
      invalidate();
    },
  });

  const enrol = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/sports/activities/${activityId}/enrollments`,
        "POST",
        {
          participantKind,
          memberId: participantKind === "member" ? Number(memberId) : null,
          guestName: participantKind === "guest" ? guestName : "",
          guestPhone: participantKind === "guest" ? guestPhone : "",
          paidAmount: paid || "0",
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم التسجيل" : "Enrolled");
      setEnrolOpen(false);
      setMemberId("");
      setGuestName("");
      setGuestPhone("");
      setPaid("0");
      invalidate();
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل التسجيل" : "Failed to enrol")),
  });

  const updateEnrollment = useMutation({
    mutationFn: (input: { id: number; body: Record<string, unknown> }) =>
      apiSend(
        `/api/sports/enrollments/${input.id}`,
        "PATCH",
        input.body,
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم التحديث" : "Updated");
      invalidate();
    },
  });

  const saveAttendance = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/sports/sessions/${attendanceSession?.id}/attendance`,
        "POST",
        {
          date: attendanceDate,
          rows: Object.entries(marks).map(([enrollmentId, status]) => ({
            enrollmentId: Number(enrollmentId),
            status,
          })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل الحضور" : "Attendance saved");
      setAttendanceSession(null);
      setMarks({});
      invalidate();
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const data = detail.data?.data;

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
          {ar ? "النشاط غير موجود." : "Activity not found."}
        </p>
        <Link href={`/${propertySlug || "all"}/sports`}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "رجوع للأنشطة" : "Back to activities"}
          </Button>
        </Link>
      </div>
    );
  }

  const a = data.activity;
  const roster = attendance.data?.data?.roster ?? [];
  const existingMarks = attendance.data?.data?.marks ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "النادي والعضويات / الأنشطة" : "Club & Memberships / Activities"
        }
        title={ar ? a.nameAr : a.nameEn}
        subtitle={
          [
            a.code,
            (CATEGORIES[a.category] ?? CATEGORIES.other)[ar ? "ar" : "en"],
            a.coachName,
            a.venue,
            `${money(a.memberPrice)} / ${money(a.nonMemberPrice)}`,
          ]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/sports`}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الأنشطة" : "Activities"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={invalidate}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("sports", "create") && (
              <Button size="sm" onClick={() => setEnrolOpen(true)}>
                <UserPlus className="h-4 w-4 me-2" />
                {ar ? "تسجيل مشارك" : "Enrol"}
              </Button>
            )}
          </>
        }
      />

      {/* Sessions */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div>
            <h2 className="text-[14px] font-semibold">
              {ar ? "المواعيد الأسبوعية" : "Weekly slots"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {ar
                ? "كل موعد يفتح كشف حضور بتاريخه."
                : "Each slot opens its own attendance sheet for the date you pick."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {can("sports", "export") && (
              <Button variant="outline" size="sm" onClick={downloadSessions}>
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير المواعيد" : "Export slots"}
              </Button>
            )}
            {can("sports", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSlotPlan(null);
                  setSlotImportOpen(true);
                }}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد المواعيد" : "Import slots"}
              </Button>
            )}
            {can("sports", "edit") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSessionOpen(true)}
              >
                <Plus className="h-4 w-4 me-2" />
                {ar ? "موعد جديد" : "Add slot"}
              </Button>
            )}
          </div>
        </div>
        <table className="w-full text-[13px]">
          <tbody>
            {data.sessions.length === 0 && (
              <tr>
                <td className="p-4 text-[12.5px] text-muted-foreground">
                  {ar ? "لا توجد مواعيد بعد." : "No slots yet."}
                </td>
              </tr>
            )}
            {data.sessions.map((session) => (
              <tr key={session.id} className="border-t border-border">
                <td className="p-3 w-28 font-medium">
                  {
                    (DAYS.find((d) => d.value === session.dayOfWeek) ??
                      DAYS[0])[ar ? "ar" : "en"]
                  }
                </td>
                <td className="p-3 w-32 tabular-nums">
                  {session.startTime} – {session.endTime}
                </td>
                <td className="p-3">{session.venue || a.venue || "—"}</td>
                <td className="p-3 w-32 text-muted-foreground">
                  {session.coachName || a.coachName || "—"}
                </td>
                <td className="p-3 w-24 tabular-nums text-muted-foreground">
                  {session.capacity || a.capacity || "—"}
                </td>
                <td className="p-3 w-64">
                  <div className="flex gap-1">
                    {can("sports", "assign") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          setMarks({});
                          setAttendanceDate(today());
                          setAttendanceSession(session);
                        }}
                      >
                        <Check className="h-3.5 w-3.5 me-1" />
                        {ar ? "الحضور" : "Attendance"}
                      </Button>
                    )}
                    {can("sports", "delete") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-destructive"
                        onClick={() => deleteSession.mutate(session.id)}
                      >
                        <X className="h-3.5 w-3.5 me-1" />
                        {ar ? "حذف" : "Remove"}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Enrolments */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 className="text-[14px] font-semibold">
              {ar ? "المسجلون" : "Enrolled"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {ar
                ? `السعة ${a.capacity || "مفتوحة"} · ${data.enrollments.filter((e) => e.status === "enrolled").length} مسجل`
                : `Capacity ${a.capacity || "open"} · ${data.enrollments.filter((e) => e.status === "enrolled").length} enrolled`}
            </p>
          </div>
          {can("sports", "export") && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadEnrollments()}
            >
              <Download className="h-4 w-4 me-2" />
              {ar ? "تصدير الكشف" : "Export roster"}
            </Button>
          )}
        </div>
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-40">
                {ar ? "المشارك" : "Participant"}
              </th>
              <th className="p-3 text-start w-28">{ar ? "النوع" : "Kind"}</th>
              <th className="p-3 text-start w-32">{ar ? "الهاتف" : "Phone"}</th>
              <th className="p-3 text-start w-24">{ar ? "السعر" : "Price"}</th>
              <th className="p-3 text-start w-24">{ar ? "المحصّل" : "Paid"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-32" />
            </tr>
          </thead>
          <tbody>
            {data.enrollments.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="p-4 text-[12.5px] text-muted-foreground"
                >
                  {ar ? "لا يوجد مسجلون بعد." : "Nobody enrolled yet."}
                </td>
              </tr>
            )}
            {data.enrollments.map((e) => (
              <tr key={e.id} className="border-t border-border">
                <td className="p-3">
                  {e.participantKind === "member" ? (
                    <Link
                      href={`/${propertySlug || "all"}/memberships/${e.memberId}`}
                      className="text-primary hover:underline"
                    >
                      {ar
                        ? e.memberNameAr || e.memberNameEn
                        : e.memberNameEn || e.memberNameAr}
                    </Link>
                  ) : (
                    e.guestName
                  )}
                  {e.memberNumber && (
                    <div className="text-xs text-muted-foreground font-mono">
                      {e.memberNumber}
                    </div>
                  )}
                </td>
                <td className="p-3 text-muted-foreground">
                  {e.participantKind}
                </td>
                <td className="p-3 tabular-nums">{e.guestPhone || "—"}</td>
                <td className="p-3 tabular-nums">
                  <Link
                    href={`/${propertySlug || "all"}/sports/enrollments/${e.id}`}
                    className="underline decoration-dotted underline-offset-4 hover:text-primary"
                  >
                    {money(e.price)}
                  </Link>
                </td>
                <td className="p-3 tabular-nums">{money(e.paidAmount)}</td>
                <td className="p-3">
                  <StatusChip
                    status={e.status === "enrolled" ? "active" : "inactive"}
                    label={
                      (ENROLMENT_STATUS_LABELS[e.status] ??
                        ENROLMENT_STATUS_LABELS.enrolled)[ar ? "ar" : "en"]
                    }
                  />
                </td>
                <td className="p-3">
                  {can("sports", "edit") && e.status === "enrolled" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-destructive"
                      onClick={() =>
                        updateEnrollment.mutate({
                          id: e.id,
                          body: { status: "cancelled" },
                        })
                      }
                    >
                      {ar ? "إلغاء" : "Cancel"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add slot */}
      <Dialog open={sessionOpen} onOpenChange={setSessionOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ar ? "موعد أسبوعي" : "Weekly slot"}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "اليوم" : "Day"}</Label>
              <select
                value={sessionForm.dayOfWeek}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, dayOfWeek: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                {DAYS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {ar ? d.ar : d.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "السعة" : "Capacity"}</Label>
              <Input
                type="number"
                value={sessionForm.capacity}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, capacity: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "من" : "From"}</Label>
              <Input
                type="time"
                value={sessionForm.startTime}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, startTime: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "إلى" : "To"}</Label>
              <Input
                type="time"
                value={sessionForm.endTime}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, endTime: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الملعب" : "Venue"}</Label>
              <Input
                value={sessionForm.venue}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, venue: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "المدرب" : "Coach"}</Label>
              <Input
                value={sessionForm.coachName}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, coachName: e.target.value })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setSessionOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => addSession.mutate()}
              disabled={addSession.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Enrol */}
      <Dialog open={enrolOpen} onOpenChange={setEnrolOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {ar ? "تسجيل مشارك" : "Enrol a participant"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "العضو بسعره، والزائر بسعر الزائر وبياناته."
                : "A member is enrolled at the member price; a walk-in at the walk-in price with their own details."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={participantKind}
                onChange={(e) => setParticipantKind(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="member">{ar ? "عضو" : "Member"}</option>
                <option value="guest">{ar ? "زائر" : "Walk-in"}</option>
              </select>
            </div>

            {participantKind === "member" ? (
              <>
                <div className="space-y-1">
                  <Label>{ar ? "بحث عن عضو" : "Find member"}</Label>
                  <Input
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder={ar ? "الاسم أو الهاتف" : "Name or phone"}
                  />
                </div>
                <select
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
                >
                  <option value="">
                    {ar ? "اختر العضو" : "Choose member"}
                  </option>
                  {(lookup.data?.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {(ar ? m.fullNameAr : m.fullNameEn || m.fullNameAr) +
                        (m.memberNumber ? ` · ${m.memberNumber}` : "")}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>{ar ? "الاسم" : "Name"}</Label>
                  <Input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{ar ? "الهاتف" : "Phone"}</Label>
                  <Input
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label>{ar ? "المحصّل" : "Amount collected"}</Label>
              <Input
                type="number"
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEnrolOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => enrol.mutate()}
              disabled={
                enrol.isPending ||
                (participantKind === "member" ? !memberId : !guestName)
              }
            >
              {ar ? "تسجيل" : "Enrol"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Attendance */}
      <Dialog
        open={!!attendanceSession}
        onOpenChange={(open) => {
          if (!open) setAttendanceSession(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? "كشف الحضور" : "Attendance sheet"}</DialogTitle>
            <DialogDescription>
              {attendanceSession &&
                `${(DAYS.find((d) => d.value === attendanceSession.dayOfWeek) ?? DAYS[0])[ar ? "ar" : "en"]} ${attendanceSession.startTime} – ${attendanceSession.endTime}`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "تاريخ الحصة" : "Session date"}</Label>
              <Input
                type="date"
                value={attendanceDate}
                onChange={(e) => {
                  setAttendanceDate(e.target.value);
                  setMarks({});
                }}
              />
            </div>

            <div className="max-h-72 overflow-y-auto rounded-md border border-border">
              <table className="w-full text-[13px]">
                <tbody>
                  {roster.length === 0 && (
                    <tr>
                      <td className="p-3 text-[12.5px] text-muted-foreground">
                        {ar
                          ? "لا يوجد مسجلون في هذا النشاط."
                          : "Nobody enrolled in this activity."}
                      </td>
                    </tr>
                  )}
                  {roster.map((r) => {
                    const current =
                      marks[r.enrollmentId] ??
                      existingMarks.find(
                        (m) => m.enrollmentId === r.enrollmentId,
                      )?.status ??
                      "present";
                    return (
                      <tr
                        key={r.enrollmentId}
                        className="border-t border-border"
                      >
                        <td className="p-2">
                          {r.participantKind === "member"
                            ? ar
                              ? r.memberNameAr || r.memberNameEn
                              : r.memberNameEn || r.memberNameAr
                            : r.guestName}
                        </td>
                        <td className="p-2 w-40">
                          <select
                            value={current}
                            onChange={(e) =>
                              setMarks({
                                ...marks,
                                [r.enrollmentId]: e.target.value,
                              })
                            }
                            className="h-8 w-full rounded-md border bg-card px-2 text-[12px]"
                          >
                            <option value="present">
                              {ar ? "حاضر" : "Present"}
                            </option>
                            <option value="late">
                              {ar ? "متأخر" : "Late"}
                            </option>
                            <option value="absent">
                              {ar ? "غائب" : "Absent"}
                            </option>
                            <option value="excused">
                              {ar ? "بعذر" : "Excused"}
                            </option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setAttendanceSession(null)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
            <Button
              onClick={() => {
                // the sheet saves every row, so a coach who only touches two
                // people still records the rest as present rather than leaving
                // them unmarked
                const rows = roster.map((r) => ({
                  enrollmentId: r.enrollmentId,
                  status: marks[r.enrollmentId] ?? "present",
                }));
                setMarks(
                  Object.fromEntries(
                    rows.map((r) => [r.enrollmentId, r.status]),
                  ),
                );
                saveAttendance.mutate();
              }}
              disabled={roster.length === 0 || saveAttendance.isPending}
            >
              {ar ? "حفظ الحضور" : "Save attendance"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={slotImportOpen} onOpenChange={setSlotImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد المواعيد" : "Import weekly slots"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. المعاينة تعرض كل صف فيه مشكلة قبل أي حفظ."
                : "Download the template, fill it in, then upload it. The preview lists every bad row before anything is written."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const query = new URLSearchParams();
                  if (propertyId) query.set("propertyId", String(propertyId));
                  const response = await fetch(
                    `${getApiBaseUrl()}/api/sports/sessions/template.csv?${query.toString()}`,
                    { credentials: "include" },
                  );
                  if (!response.ok) {
                    toast.error(ar ? "فشل التنزيل" : "Download failed");
                    return;
                  }
                  const blob = await response.blob();
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = "sport-sessions-template.csv";
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تنزيل القالب" : "Download template"}
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
                <Upload className="h-4 w-4" />
                {slotFileName || (ar ? "اختر ملف CSV" : "Choose a CSV file")}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setSlotFileName(file.name);
                    setSlotCsv(await file.text());
                    setSlotPlan(null);
                  }}
                />
              </label>
            </div>

            {slotPlan && (
              <div className="rounded-md border border-border p-3 text-[12.5px]">
                <div className="flex flex-wrap gap-4">
                  <span>
                    {ar ? "صفوف الملف" : "Rows"}: <b>{slotPlan.total}</b>
                  </span>
                  <span>
                    {ar ? "جديد" : "New"}: <b>{slotPlan.toCreate}</b>
                  </span>
                  <span>
                    {ar ? "تحديث" : "Update"}: <b>{slotPlan.toUpdate}</b>
                  </span>
                  <span>
                    {ar ? "أخطاء" : "Errors"}:{" "}
                    <b>{slotPlan.issues?.length ?? 0}</b>
                  </span>
                </div>
                {(slotPlan.issues?.length ?? 0) > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="w-12 p-1 text-start">
                            {ar ? "سطر" : "Line"}
                          </th>
                          <th className="w-32 p-1 text-start">
                            {ar ? "العمود" : "Column"}
                          </th>
                          <th className="p-1 text-start">
                            {ar ? "السبب" : "Reason"}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {slotPlan.issues.map((row: any, index: number) => (
                          <tr key={index} className="border-t border-border">
                            <td className="p-1 tabular-nums">{row.line}</td>
                            <td className="p-1">{row.column}</td>
                            <td className="p-1">
                              {ar ? row.messageAr : row.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setSlotImportOpen(false)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
            <Button
              variant="outline"
              onClick={() => runSlotImport.mutate(true)}
              disabled={!slotCsv || runSlotImport.isPending}
            >
              {ar ? "معاينة" : "Preview"}
            </Button>
            <Button
              onClick={() => runSlotImport.mutate(false)}
              disabled={
                !slotCsv ||
                runSlotImport.isPending ||
                !slotPlan ||
                slotPlan.dryRun === false ||
                (slotPlan.issues?.length ?? 0) > 0
              }
            >
              {ar ? "تنفيذ الاستيراد" : "Commit import"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
