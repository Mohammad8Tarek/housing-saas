import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ColumnChooser } from "@/components/ui/column-chooser";

import { RES_COLS } from "../utils";
import { PermissionGate } from "@/components/ui/permission-gate";

interface ReservationsToolbarProps {
  ar: boolean;
  search: string;
  setSearch: (v: string) => void;
  statusFilter: string;
  setStatusFilter: (v: string) => void;
  resVisible: Set<string>;
  resToggle: (key: string, checked: boolean) => void;
  resShowAll: () => void;
  resHideAll: () => void;
  exportResExcel: () => void;
}

export function ReservationsToolbar({
  ar,
  search,
  setSearch,
  statusFilter,
  setStatusFilter,
  resVisible,
  resToggle,
  resShowAll,
  resHideAll,
  exportResExcel,
}: ReservationsToolbarProps) {
  return (
    <div className="flex flex-col sm:flex-row gap-3">
      <DebouncedSearchInput
        className="flex-1"
        placeholder={ar ? "بحث..." : "Search..."}
        value={search}
        onDebouncedChange={setSearch}
        delay={500}
      />
      <Select value={statusFilter} onValueChange={setStatusFilter}>
        <SelectTrigger className="w-56">
          <SelectValue placeholder={ar ? "حالة الحجز" : "Reservation Status"} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="UPCOMING">
            {ar ? "الحجوزات المستقبلية" : "Future Reservations"}
          </SelectItem>
          <SelectItem value="CHECKED_IN">
            {ar ? "تم التسكين" : "Checked In"}
          </SelectItem>
          <SelectItem value="COMPLETED">
            {ar ? "منتهي" : "Completed"}
          </SelectItem>
          <SelectItem value="CANCELLED">{ar ? "ملغي" : "Cancelled"}</SelectItem>
          <SelectItem value="all">
            {ar ? "كل الحالات" : "All Statuses"}
          </SelectItem>
        </SelectContent>
      </Select>
      <ColumnChooser
        cols={RES_COLS}
        visible={resVisible}
        onToggle={resToggle}
        onShowAll={resShowAll}
        onHideAll={resHideAll}
        ar={ar}
      />
      <PermissionGate module="reservations" action="export">
        <Button
          variant="outline"
          size="sm"
          onClick={exportResExcel}
          className="h-10"
        >
          {ar ? "تصدير" : "Export"}
        </Button>
      </PermissionGate>
    </div>
  );
}
