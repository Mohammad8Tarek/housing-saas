// Users list: bulk action bar.
import { Button } from "@/components/ui/button";
import { Trash, Shield, KeyRound, Building2 } from "lucide-react";
import { PermissionGate } from "@/components/ui/permission-gate";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import type { UsersPageState } from "./useUsersPageState";

export function renderUsersBulkBar(s: UsersPageState) {
  const {
    isSuperAdmin,
    ar,
    selectedRows,
    setSelectedRows,
    setBulkRoleModalOpen,
    setBulkPropModalOpen,
    setSelectedBulkProps,
    isBulkExecuting,
    exportUserExcel,
    can,
    handleBulkUnlock,
    bulkDeleteUserMutation,
  } = s;
  return (
    <BulkActionBar
      count={selectedRows.size}
      onClear={() => setSelectedRows(new Set())}
      // The users sheet is its own permission: reading the list is not the
      // same as taking the list away in a file.
      onExportExcel={
        can("users", "export") ? () => void exportUserExcel() : undefined
      }
      ar={ar}
      extraActions={
        <div className="flex items-center gap-2 flex-wrap">
          <PermissionGate module="users" action="edit">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setBulkRoleModalOpen(true)}
              className="gap-1.5 h-8 text-xs font-semibold bg-background border-border/80 hover:bg-muted"
            >
              <Shield className="w-3.5 h-3.5 text-gold" />
              {ar ? "تغيير الدور" : "Change Role"}
            </Button>
          </PermissionGate>

          {isSuperAdmin && (
            <PermissionGate module="users" action="edit">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedBulkProps([]);
                  setBulkPropModalOpen(true);
                }}
                className="gap-1.5 h-8 text-xs font-semibold bg-background border-border/80 hover:bg-muted"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-500" />
                {ar ? "تخصيص الفنادق" : "Assign Hotels"}
              </Button>
            </PermissionGate>
          )}

          <PermissionGate module="users" action="edit">
            <Button
              variant="outline"
              size="sm"
              onClick={handleBulkUnlock}
              disabled={isBulkExecuting}
              className="gap-1.5 h-8 text-xs font-semibold bg-background border-status-approved-text/30 text-status-approved-text hover:bg-status-approved-bg"
            >
              <KeyRound className="w-3.5 h-3.5 text-status-approved-text" />
              {ar ? "فك القفل" : "Unlock"}
            </Button>
          </PermissionGate>

          <PermissionGate module="settings" action="delete">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                if (
                  window.confirm(
                    ar
                      ? `هل أنت متأكد من حذف ${selectedRows.size} مستخدم محدد؟`
                      : `Are you sure you want to delete ${selectedRows.size} selected users?`,
                  )
                ) {
                  selectedRows.forEach((id) =>
                    bulkDeleteUserMutation.mutate({ id }),
                  );
                  setSelectedRows(new Set());
                }
              }}
              className="gap-1.5 h-8 text-xs font-semibold"
            >
              <Trash className="w-3.5 h-3.5" />
              {ar ? "حذف المحدد" : "Delete Selected"}
            </Button>
          </PermissionGate>
        </div>
      }
    />
  );
}
