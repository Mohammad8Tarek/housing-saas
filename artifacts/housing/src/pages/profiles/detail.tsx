import { Link } from "wouter";
import { DocumentPreviewModal } from "@/components/ui/document-preview-modal";
import { DetailSkeleton } from "@/components/ui/page-states";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, ArchiveRestore } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PermissionGate } from "@/components/ui/permission-gate";
import { EditProfileDialog } from "./components/EditProfileDialog";
import { PrintLanguageDialog } from "@/lib/PrintLanguageDialog";
import {
  useProfileDetailState,
  buildProfileDetailView,
} from "./detail-parts/useProfileDetailState";
import { renderIdentityCard } from "./detail-parts/IdentityCard";
import { renderDocumentsCard } from "./detail-parts/DocumentsCard";
import { renderCurrentHousingCard } from "./detail-parts/CurrentHousingCard";
import { renderPortalAccessCard } from "./detail-parts/PortalAccessCard";
import { renderHousingHistoryCard } from "./detail-parts/HousingHistoryCard";
import { renderSetPasswordDialog } from "./detail-parts/SetPasswordDialog";
import { renderExtendStayDialog } from "./detail-parts/ExtendStayDialog";

export default function ProfileDetail() {
  const s = useProfileDetailState();
  const [restoring, setRestoring] = useState(false);
  const {
    profileId,
    ar,
    langDialogOpen,
    handleSelect,
    handleCancel,
    profile,
    empLoading,
    refetch,
    effectivePropId,
    previewDoc,
    setPreviewDoc,
    editProfileOpen,
    setEditProfileOpen,
    resetOpen,
    setResetOpen,
    pwSaving,
  } = s;

  if (empLoading || !profileId)
    return (
      <div className="p-8">
        <DetailSkeleton />
      </div>
    );
  if (!profile)
    return (
      <div className="p-8 text-muted-foreground">
        {ar ? "الساكن غير موجود" : "Profile not found"}
      </div>
    );
  const v = buildProfileDetailView(s, profileId, profile);
  const { emp, resetPortalPassword } = v;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <Link href="/profiles">
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <ArrowLeft className="w-4 h-4 mr-1 rtl:rotate-180" />
          {ar ? "العودة للسكان" : "Back to Profiles"}
        </Button>
      </Link>

      {/* An archived resident is kept for their records, not shown in the
          working lists. Say so here, and give the way back. */}
      {(v.emp as any)?.archivedAt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex items-center gap-2 text-sm text-amber-900 dark:text-amber-200">
            <ArchiveRestore className="w-4 h-4" />
            <span>
              {ar
                ? "هذا الساكن مؤرشف: مخفي من قوائم العمل، وكل سجلاته محفوظة."
                : "This resident is archived: hidden from the working lists, all records kept."}
              {(v.emp as any)?.archivedBy
                ? ` (${(v.emp as any).archivedBy})`
                : ""}
            </span>
          </div>
          <PermissionGate module="profiles" action="edit">
            <Button
              size="sm"
              variant="outline"
              disabled={restoring}
              onClick={async () => {
                setRestoring(true);
                try {
                  const res = await fetch(
                    `/api/profiles/${profileId}/restore?propertyId=${effectivePropId ?? ""}`,
                    { method: "POST", credentials: "include" },
                  );
                  if (!res.ok) {
                    const body = await res.json().catch(() => ({}));
                    throw new Error(body.error || `HTTP ${res.status}`);
                  }
                  toast.success(
                    ar ? "تمت استعادة الساكن" : "Resident restored",
                  );
                  refetch();
                } catch (e: any) {
                  toast.error(
                    e?.message ||
                      (ar ? "تعذرت الاستعادة" : "Could not restore"),
                  );
                } finally {
                  setRestoring(false);
                }
              }}
            >
              {ar ? "استعادة من الأرشيف" : "Restore from archive"}
            </Button>
          </PermissionGate>
        </div>
      )}

      {/* Profile card */}
      {renderIdentityCard(s, v)}

      {/* Passport / ID Documents */}
      {renderDocumentsCard(s, v)}

      {/* Current assignment */}

      {renderCurrentHousingCard(s, v)}

      {/* Profile Portal Access */}
      {renderPortalAccessCard(s, v)}

      {/* Assignment history */}
      {renderHousingHistoryCard(s, v)}

      {/* Reset confirm */}
      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? "إعادة تعيين كلمة المرور" : "Reset Password"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? "سيؤدي هذا إلى إنشاء كلمة مرور مؤقتة جديدة وإجبار الساكن على تغييرها عند تسجيل الدخول التالي."
                : "This will generate a new temporary password and force the profile to change it on next login."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pwSaving}>
              {ar ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={resetPortalPassword}
              disabled={pwSaving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {pwSaving
                ? ar
                  ? "جاري العمل..."
                  : "Working..."
                : ar
                  ? "تأكيد"
                  : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Set password dialog */}
      {renderSetPasswordDialog(s, v)}

      {/* Document Preview Lightbox Modal */}
      <DocumentPreviewModal
        doc={previewDoc}
        isOpen={!!previewDoc}
        onClose={() => setPreviewDoc(null)}
      />

      {/* Extend Stay Dialog */}
      {renderExtendStayDialog(s, v)}

      {editProfileOpen && emp && (
        <EditProfileDialog
          profile={emp}
          propertyId={effectivePropId}
          onClose={() => {
            setEditProfileOpen(false);
            refetch();
          }}
        />
      )}

      <PrintLanguageDialog
        open={langDialogOpen}
        onSelect={handleSelect}
        onCancel={handleCancel}
      />
    </div>
  );
}
