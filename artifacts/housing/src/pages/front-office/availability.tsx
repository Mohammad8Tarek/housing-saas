import { useCallback, useEffect, useState } from "react";
import { CalendarSearch, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { pageName } from "@/config/page-names";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/page-states";
import { formatDate } from "@/lib/date-utils";
import {
  NoPropertyCard,
  ScreenHeader,
  isoInDays,
  money,
  refusalText,
  todayIso,
  useFrontOffice,
} from "./shared";
import type { RatePlan } from "./shared";

/**
 * What can be sold for a range of nights, and at what price.
 *
 * The dates go in once; the room types come back with the rooms and beds that
 * stay free the whole time and the price of the stay, and picking a type lists
 * its rooms with whoever holds them.
 */

type RoomTypeRow = {
  roomType: string;
  rooms: number;
  freeRooms: number;
  freeBeds: number;
  ratePlanCode: string;
  currency: string;
  /** "monthly" charges whole months: perNight then holds one line a month. */
  pricingMode?: string;
  perNight: Array<{ date: string; amount: number; seasonName: string | null }>;
  totalRoom: number;
  totalTax: number;
};

type RoomRow = {
  roomId: number;
  roomNumber: string;
  roomType: string;
  capacity: number;
  outOfOrder: boolean;
  free: boolean;
  freeBeds: number;
  freeNights: number;
  taken: Array<{ from: string; to: string | null; guest: string }>;
};

type Availability = {
  nights: string[];
  rooms: RoomRow[];
  roomTypes: RoomTypeRow[];
};

export default function AvailabilityScreen() {
  const { ar, propertyId, api } = useFrontOffice();
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(isoInDays(1));
  const [ratePlanId, setRatePlanId] = useState("");
  const [plans, setPlans] = useState<RatePlan[]>([]);
  const [data, setData] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [roomType, setRoomType] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    try {
      const res = await api(
        `/api/front-office/availability?from=${from}&to=${to}${ratePlanId ? `&ratePlanId=${ratePlanId}` : ""}`,
      );
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          refusalText(
            body,
            ar,
            ar ? "تعذر حساب المتاح" : "Could not load what is free",
          ),
        );
      setData(body);
    } catch (err: any) {
      setData(null);
      toast.error(err?.message);
    } finally {
      setLoading(false);
    }
  }, [api, propertyId, from, to, ratePlanId, ar]);

  // The first look is tonight; after that the button asks.
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  useEffect(() => {
    if (!propertyId) return;
    api("/api/front-office/rate-plans")
      .then((res) => (res.ok ? res.json() : { ratePlans: [] }))
      .then((body) =>
        setPlans(
          (body.ratePlans ?? []).filter((plan: RatePlan) => plan.isActive),
        ),
      )
      .catch(() => setPlans([]));
  }, [api, propertyId]);

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  const rooms = (data?.rooms ?? []).filter(
    (room) => roomType === null || room.roomType === roomType,
  );
  const label = (value: string) => value || (ar ? "بدون نوع" : "No type");

  return (
    <div className="space-y-4 p-4 md:p-6" dir={ar ? "rtl" : "ltr"}>
      <ScreenHeader
        icon={<CalendarSearch className="h-6 w-6 text-primary" />}
        eyebrow={
          ar ? "المكتب الأمامي › الحجوزات" : "Front Office › Reservations"
        }
        title={pageName("availability", ar)}
        description={
          ar
            ? "الغرف والأسرّة الفاضية في مدة معينة، وسعر الإقامة لكل نوع غرفة."
            : "Rooms and beds free for a stay, and what the stay costs per room type."
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div>
            <Label htmlFor="availability-from" className="text-xs">
              {ar ? "الوصول" : "Check-in"}
            </Label>
            <Input
              id="availability-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 h-9"
            />
          </div>
          <div>
            <Label htmlFor="availability-to" className="text-xs">
              {ar ? "المغادرة" : "Check-out"}
            </Label>
            <Input
              id="availability-to"
              type="date"
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 h-9"
            />
          </div>
          <div>
            <Label htmlFor="availability-plan" className="text-xs">
              {ar ? "خطة السعر" : "Rate plan"}
            </Label>
            <select
              id="availability-plan"
              value={ratePlanId}
              onChange={(e) => setRatePlanId(e.target.value)}
              className="mt-1 block h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">
                {ar ? "المناسبة لنوع الغرفة" : "Whichever prices the room type"}
              </option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.code} · {ar && plan.nameAr ? plan.nameAr : plan.nameEn}
                </option>
              ))}
            </select>
          </div>
          <Button
            className="gap-2"
            onClick={() => void load()}
            disabled={loading || !from || !to || to <= from}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            {ar ? "عرض المتاح" : "Show what is free"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {ar ? "حسب نوع الغرفة" : "By room type"}
          </CardTitle>
          <CardDescription className="text-xs">
            {data
              ? ar
                ? `${data.nights.length} ليلة. اضغط على النوع لعرض غرفه.`
                : `${data.nights.length} night(s). Pick a type to list its rooms.`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading && !data ? (
            <TableSkeleton rows={4} columns={6} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? "نوع الغرفة" : "Room type"}</TableHead>
                  <TableHead className="text-end">
                    {ar ? "غرف فاضية" : "Free rooms"}
                  </TableHead>
                  <TableHead className="text-end">
                    {ar ? "أسرّة فاضية" : "Free beds"}
                  </TableHead>
                  <TableHead>{ar ? "خطة السعر" : "Rate plan"}</TableHead>
                  <TableHead className="text-end">
                    {ar ? "الإقامة قبل الضريبة" : "Stay before tax"}
                  </TableHead>
                  <TableHead className="text-end">
                    {ar ? "الإجمالي" : "Total"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.roomTypes ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      {ar ? "لا توجد غرف" : "No rooms"}
                    </TableCell>
                  </TableRow>
                ) : (
                  data!.roomTypes.map((row) => (
                    <TableRow
                      key={row.roomType}
                      className={
                        roomType === row.roomType ? "bg-primary/5" : ""
                      }
                    >
                      <TableCell>
                        <button
                          type="button"
                          aria-pressed={roomType === row.roomType}
                          className="font-medium text-primary hover:underline"
                          onClick={() =>
                            setRoomType(
                              roomType === row.roomType ? null : row.roomType,
                            )
                          }
                        >
                          {label(row.roomType)}
                        </button>
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {row.freeRooms} / {row.rooms}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {row.freeBeds}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {row.ratePlanCode ||
                          (ar ? "لا توجد خطة سعر" : "No rate plan")}
                        {row.pricingMode === "monthly" && (
                          <div className="font-sans text-muted-foreground">
                            {ar
                              ? `إيجار شهري × ${row.perNight.length}`
                              : `Monthly rent × ${row.perNight.length}`}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {row.ratePlanCode
                          ? money(row.totalRoom, row.currency)
                          : "-"}
                      </TableCell>
                      <TableCell className="text-end font-semibold tabular-nums">
                        {row.ratePlanCode
                          ? money(row.totalRoom + row.totalTax, row.currency)
                          : "-"}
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
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {roomType === null
              ? ar
                ? "كل الغرف"
                : "All rooms"
              : label(roomType)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{ar ? "الغرفة" : "Room"}</TableHead>
                <TableHead>{ar ? "النوع" : "Type"}</TableHead>
                <TableHead>{ar ? "الحالة" : "Status"}</TableHead>
                <TableHead className="text-end">
                  {ar ? "أسرّة فاضية" : "Free beds"}
                </TableHead>
                <TableHead>{ar ? "محجوزة لـ" : "Held by"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rooms.map((room) => (
                <TableRow key={room.roomId}>
                  <TableCell className="font-medium">
                    {room.roomNumber}
                  </TableCell>
                  <TableCell>{label(room.roomType)}</TableCell>
                  <TableCell>
                    <Badge variant={room.free ? "secondary" : "outline"}>
                      {room.outOfOrder
                        ? ar
                          ? "خارج الخدمة"
                          : "Out of service"
                        : room.free
                          ? ar
                            ? "فاضية"
                            : "Free"
                          : room.freeBeds > 0
                            ? ar
                              ? "فيها أسرّة فاضية"
                              : "Beds free"
                            : ar
                              ? "مشغولة"
                              : "Taken"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {room.freeBeds} / {room.capacity}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {room.taken.map((stay, index) => (
                      <div key={index}>
                        {stay.guest} · {formatDate(stay.from)}{" "}
                        {stay.to
                          ? `${ar ? "إلى" : "to"} ${formatDate(stay.to)}`
                          : ar
                            ? "بدون موعد مغادرة"
                            : "with no departure date"}
                      </div>
                    ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
