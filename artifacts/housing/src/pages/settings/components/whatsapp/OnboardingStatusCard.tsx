// Portal onboarding tracker: who has a portal account, who has actually
// signed in, and who still needs chasing. Self-contained (fetches on its own).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { SettingsLoadError } from "../SettingsLoadError";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { RefreshCw, Search, UserCheck } from "lucide-react";

interface Resident {
  employeeCode: string;
  name: string;
  phone: string;
  hasPhone: boolean;
  department: string;
  roomNumber: string;
  buildingName: string;
  hasAccount: boolean;
  registered: boolean;
  lastLoginAt: string | null;
  lastMessageStatus: string | null;
  lastMessageAt: string | null;
}

interface OnboardingResponse {
  success: boolean;
  summary: {
    total: number;
    withPhone: number;
    withAccount: number;
    registered: number;
    notRegistered: number;
    messaged: number;
  };
  residents: Resident[];
}

export function OnboardingStatusCard({
  propertyId,
  ar,
}: {
  propertyId: number | string | null | undefined;
  ar: boolean;
}) {
  const [onlyNotRegistered, setOnlyNotRegistered] = useState(false);
  const [search, setSearch] = useState("");

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["/api/whatsapp/onboarding-status", propertyId],
    queryFn: () =>
      customFetch<OnboardingResponse>(
        `/api/whatsapp/onboarding-status?propertyId=${propertyId ?? ""}`,
      ),
    enabled: !!propertyId,
  });

  const summary = data?.summary;

  const residents = useMemo(() => {
    let list = data?.residents ?? [];
    if (onlyNotRegistered) list = list.filter((r) => !r.registered);
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          (r.name || "").toLowerCase().includes(q) ||
          (r.employeeCode || "").toLowerCase().includes(q) ||
          (r.roomNumber || "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [data, onlyNotRegistered, search]);

  const tiles: { label: string; value: number; tone: string }[] = summary
    ? [
        {
          label: ar ? "إجمالي المقيمين" : "Total residents",
          value: summary.total,
          tone: "text-foreground",
        },
        {
          label: ar ? "لديهم رقم" : "With phone",
          value: summary.withPhone,
          tone: "text-sky-600",
        },
        {
          label: ar ? "سجّلوا دخول" : "Registered",
          value: summary.registered,
          tone: "text-status-approved-text",
        },
        {
          label: ar ? "لم يسجّلوا" : "Not registered",
          value: summary.notRegistered,
          tone: "text-status-rejected-text",
        },
      ]
    : [];

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-bold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-primary" />
            {ar ? "متابعة تسجيل البورتال" : "Portal Onboarding Tracker"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => refetch()}
            className="h-7 px-2 text-xs"
          >
            <RefreshCw
              className={`w-3 h-3 me-1 ${isFetching ? "animate-spin" : ""}`}
            />
            {ar ? "تحديث" : "Refresh"}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 space-y-4">
        {/* Summary tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {tiles.map((t) => (
            <div
              key={t.label}
              className="rounded-xl border bg-card p-3 text-center"
            >
              <div className={`text-2xl font-black ${t.tone}`}>{t.value}</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {t.label}
              </div>
            </div>
          ))}
        </div>

        {/* Controls */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute start-3 top-2.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                ar
                  ? "ابحث بالاسم أو كود الساكن أو الغرفة..."
                  : "Search by name, code or room..."
              }
              className="text-xs ps-9 h-9"
            />
          </div>
          <Button
            variant={onlyNotRegistered ? "default" : "outline"}
            size="sm"
            onClick={() => setOnlyNotRegistered((v) => !v)}
            className="h-9 text-xs"
          >
            {ar ? "غير المسجّلين فقط" : "Not registered only"}
          </Button>
        </div>

        {/* List */}
        {isError ? (
          <SettingsLoadError
            ar={ar}
            onRetry={() => refetch()}
            whatAr="قائمة تسجيل المقيمين"
            whatEn="the onboarding list"
            compact
          />
        ) : residents.length === 0 ? (
          <div className="text-center py-6 text-xs text-muted-foreground">
            {ar ? "لا توجد بيانات مطابقة" : "No matching residents"}
          </div>
        ) : (
          <div className="divide-y divide-border/60 text-xs max-h-96 overflow-y-auto">
            {residents.map((r) => (
              <div
                key={r.employeeCode}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">
                    {r.name}{" "}
                    <span className="font-mono text-muted-foreground">
                      ({r.employeeCode})
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground truncate mt-0.5">
                    {r.buildingName}
                    {r.roomNumber
                      ? ` • ${ar ? "غرفة" : "Room"} ${r.roomNumber}`
                      : ""}
                    {r.hasPhone ? "" : ` • ${ar ? "بدون رقم" : "No phone"}`}
                  </div>
                </div>
                <div className="flex-shrink-0 text-end">
                  {r.registered ? (
                    <Badge className="bg-status-approved-text/15 text-status-approved-text border-status-approved-text/30 text-xs px-1.5 py-0.5">
                      {ar ? "مسجّل" : "Registered"}
                    </Badge>
                  ) : r.hasAccount ? (
                    <Badge
                      variant="outline"
                      className="text-status-low-text border-status-low-text/30 text-xs px-1.5 py-0.5"
                    >
                      {ar ? "حساب بدون دخول" : "Never logged in"}
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="text-status-rejected-text border-status-rejected-text/30 text-xs px-1.5 py-0.5"
                    >
                      {ar ? "بدون حساب" : "No account"}
                    </Badge>
                  )}
                  {r.lastLoginAt && (
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {ar ? "آخر دخول:" : "Last login:"}{" "}
                      {new Date(r.lastLoginAt).toLocaleDateString("en-GB")}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
