import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Info, Brush } from "lucide-react";
import { PageSkeleton } from "@/components/ui/page-states";
import { PageHeader } from "@/components/ui/page-header";
import { useListBuildings, useListFloors } from "@workspace/api-client-react";
import { HousekeepingTab } from "../housing/components/HousekeepingTab";
import { useAllRows } from "@/lib/use-all-rows";

export default function HousekeepingPage() {
  const { activePropertyId, properties } = useProperty();
  const { language } = useLanguage();
  const ar = language === "ar";

  const effectivePropId =
    activePropertyId === "all" ? properties[0]?.id : activePropertyId;

  const { data: bData, isLoading: bLoading } = useListBuildings(
    {
      propertyId: effectivePropId as number,
      limit: 1000,
    } as any,
    {
      query: {
        queryKey: ["/api/buildings", effectivePropId],
        enabled: !!effectivePropId,
      },
    },
  );

  const { data: fData, isLoading: fLoading } = useListFloors(
    {
      propertyId: effectivePropId as number,
      limit: 1000,
    } as any,
    {
      query: {
        queryKey: ["/api/floors", effectivePropId],
        enabled: !!effectivePropId,
      },
    },
  );

  const { data: _rDataWrapper, isLoading: rLoading } = useAllRows(
    "/api/rooms",
    { propertyId: effectivePropId as number },
    { enabled: !!effectivePropId, staleTime: 0 },
  );

  if (!activePropertyId) {
    return (
      <div className="p-8">
        <Alert>
          <Info className="w-4 h-4" />
          <AlertTitle>{ar ? "مطلوب" : "Required"}</AlertTitle>
          <AlertDescription>
            {ar ? "الرجاء اختيار فندق أولاً" : "Please select a hotel first"}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (bLoading || fLoading || rLoading) {
    return <PageSkeleton />;
  }

  const buildings = (bData as any)?.data || bData || [];
  const floors = (fData as any)?.data || fData || [];
  const rData = (_rDataWrapper as any)?.data || _rDataWrapper || [];
  const rooms = Array.isArray(rData) ? rData : [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        breadcrumb={ar ? "التدبير المنزلي" : "Housekeeping"}
        title={
          ar
            ? "إدارة نظافة الغرف (الهاوس كيبنج)"
            : "Housekeeping & Room Cleaning"
        }
        actions={<Brush className="w-5 h-5 text-gold-muted" />}
      />

      {/* Direct Housekeeping Tab */}
      <HousekeepingTab
        propertyId={effectivePropId as number}
        buildings={buildings}
        floors={floors}
        rooms={rooms}
      />
    </div>
  );
}
