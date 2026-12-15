import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Plus } from "lucide-react";

interface TicketsHeaderProps {
  ar: boolean;
  isOnlyHousekeeping: boolean;
  isOnlyMaintenance: boolean;
  canCreateAny: boolean;
  onCreate: () => void;
}

export function TicketsHeader({
  ar,
  isOnlyHousekeeping,
  isOnlyMaintenance,
  canCreateAny,
  onCreate,
}: TicketsHeaderProps) {
  return (
    <div className="px-4 sm:px-6 pt-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <PageHeader
          breadcrumb={ar ? "التشغيل" : "Operations"}
          title={
            isOnlyHousekeeping
              ? ar
                ? "طلبات وأوامر الهاوس كيبنج"
                : "Housekeeping Orders"
              : isOnlyMaintenance
                ? ar
                  ? "بلاغات وأوامر الصيانة الفنية"
                  : "Maintenance Work Orders"
                : ar
                  ? "مركز التذاكر وأوامر العمل"
                  : "Operations & Tickets Hub"
          }
          subtitle={
            isOnlyHousekeeping
              ? ar
                ? "متابعة وإسناد طلبات النظافة وتجهيز الغرف والمستلزمات"
                : "Track and assign room cleaning, linens, and housekeeping orders"
              : isOnlyMaintenance
                ? ar
                  ? "متابعة وإسناد بلاغات الأعطال والصيانة الوقائية والطارئة"
                  : "Track and dispatch engineering and repair work orders"
                : ar
                  ? "متابعة وإسناد أوامر العمل وبلاغات الصيانة والنظافة"
                  : "Track and assign work orders, maintenance, and housekeeping"
          }
        />

        {/* Action Bar: Create Ticket */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {canCreateAny && (
            <Button
              onClick={onCreate}
              className="gap-2 shadow-xs font-semibold"
              size="sm"
            >
              <Plus className="w-4 h-4" />
              <span>
                {isOnlyHousekeeping
                  ? ar
                    ? "طلب هاوس كيبنج جديد"
                    : "New Housekeeping Order"
                  : isOnlyMaintenance
                    ? ar
                      ? "بلاغ صيانة جديد"
                      : "New Maintenance Ticket"
                    : ar
                      ? "إنشاء تذكرة جديدة"
                      : "New Ticket"}
              </span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
