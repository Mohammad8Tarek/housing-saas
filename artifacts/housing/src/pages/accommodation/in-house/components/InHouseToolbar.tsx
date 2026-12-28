import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { ColumnChooser } from "@/components/ui/column-chooser";
import { PermissionGate } from "@/components/ui/permission-gate";
import { usePermission } from "@/hooks/use-permission";
import { PageHeader } from "@/components/ui/page-header";
import { Radio, CalendarPlus, LogOut, Download } from "lucide-react";
import { IH_COLS } from "../utils/constants";

type Props = {
  ar: boolean;
  /** the residents sheet, as a file, with the same property and status */
  exportHref: string;
  search: string;
  onSearchChange: (v: string) => void;
  columns: {
    visible: Set<string>;
    toggle: (key: string, checked: boolean) => void;
    showAll: () => void;
    hideAll: () => void;
  };
  selectedCount: number;
  onClearSelection: () => void;
  onExportExcel: () => void;
  onExportPDF: () => void;
  onBroadcastAll: () => void;
  onBroadcastSelected: () => void;
  onBulkExtend: () => void;
  onBulkCheckout: () => void;
};

export function InHouseToolbar({
  ar,
  exportHref,
  search,
  onSearchChange,
  columns,
  selectedCount,
  onClearSelection,
  onExportExcel,
  onExportPDF,
  onBroadcastAll,
  onBroadcastSelected,
  onBulkExtend,
  onBulkCheckout,
}: Props) {
  const { can } = usePermission();
  // The in-house sheet leaves the building: reading the list is not the same
  // as exporting it, so the export sits behind its own permission.
  const canExport = can("accommodation", "export");
  return (
    <>
      <div className="flex justify-between items-start flex-wrap gap-3">
        <PageHeader
          breadcrumb={ar ? "الإقامة" : "Accommodation"}
          title={pageName("residentsInHouse", ar)}
        />
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Broadcasting risks the WhatsApp number: WhatsApp send permission only */}
          <PermissionGate module="whatsapp" action="create">
            <Button
              variant="outline"
              size="sm"
              onClick={onBroadcastAll}
              className="gap-1.5 font-semibold text-xs h-9 border-status-approved-text/40 text-status-approved-text hover:bg-status-approved-bg bg-background shadow-xs"
            >
              <Radio className="w-3.5 h-3.5 text-status-approved-text animate-pulse" />
              {ar ? "إرسال جماعي (واتساب)" : "Broadcast WhatsApp"}
            </Button>
          </PermissionGate>
          {canExport && (
            <Button variant="outline" size="sm" asChild>
              <a
                href={exportHref}
                target="_blank"
                rel="noreferrer"
                title={
                  ar
                    ? "تنزيل كل الساكنين حالياً في ملف"
                    : "Download everyone living here now as a file"
                }
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير" : "Export"}
              </a>
            </Button>
          )}
          <ColumnChooser
            cols={IH_COLS}
            visible={columns.visible}
            onToggle={columns.toggle}
            onShowAll={columns.showAll}
            onHideAll={columns.hideAll}
          />
          <DebouncedSearchInput
            className="flex-1 min-w-[180px] sm:w-52 sm:flex-initial"
            value={search}
            onDebouncedChange={onSearchChange}
            delay={400}
            placeholder={
              ar ? "بحث بالاسم أو الغرفة..." : "Search by name or room..."
            }
          />
        </div>
      </div>

      {/* Bulk action bar */}
      <BulkActionBar
        count={selectedCount}
        onClear={onClearSelection}
        onExportExcel={onExportExcel}
        onExportPDF={onExportPDF}
        extraActions={
          <div className="flex items-center gap-2">
            <PermissionGate module="whatsapp" action="create">
              <Button
                variant="outline"
                size="sm"
                onClick={onBroadcastSelected}
                className="gap-1.5 font-semibold text-xs h-8 text-status-approved-text border-status-approved-text/40 hover:bg-status-approved-bg bg-background"
              >
                <Radio className="w-3.5 h-3.5 text-status-approved-text" />
                {ar ? "واتساب للمحددين" : "WhatsApp Selected"}
              </Button>
            </PermissionGate>
            <PermissionGate module="accommodation" action="edit">
              <Button
                variant="outline"
                size="sm"
                onClick={onBulkExtend}
                className="gap-1.5 font-semibold text-xs h-8 text-primary border-primary/30 hover:bg-primary/10 bg-background"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                {ar ? "تمديد إقامة جماعي" : "Bulk Extend"}
              </Button>
            </PermissionGate>
            <PermissionGate
              anyPermission={[
                ["accommodation", "checkout"],
                ["accommodation", "edit"],
              ]}
            >
              <Button
                variant="destructive"
                size="sm"
                onClick={onBulkCheckout}
                className="gap-1.5 font-semibold text-xs h-8"
              >
                <LogOut className="w-3.5 h-3.5" />
                {ar ? "تسجيل خروج جماعي" : "Bulk Check-out"}
              </Button>
            </PermissionGate>
          </div>
        }
        ar={ar}
      />
    </>
  );
}
