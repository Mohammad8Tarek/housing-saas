// User detail > Access & permissions tab.
import { RoleTemplateLink } from "./RoleTemplateLink";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ShieldCheck,
  Lock,
  Copy,
  Sparkles,
  SlidersHorizontal,
  Zap,
  ChevronDown,
  ChevronUp,
  Search,
  CheckCircle2,
  XCircle,
  Ban,
  ShieldX,
  MapPin,
  Building2,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  MODULES,
  MODULE_ACTIONS,
  MODULE_LABELS,
  ACTION_LABELS,
  PERMISSION_GROUPS,
  permKey,
  type Action,
} from "@/lib/permissions";
import { PermissionHistory } from "./PermissionHistory";
import { ElevatedRoleBanner } from "../components/ElevatedRoleBanner";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { UserDetailPageState } from "./useUserDetailPageState";

export function renderPermissionsTab(s: UserDetailPageState) {
  const {
    ar,
    actorCanGrant,
    user,
    refetchUser,
    allUsers,
    primaryRole,
    perms,
    setPerms,
    denied,
    toggleDeny,
    scopes,
    toggleScopeProperty,
    setScopeForPerm,
    selectedPropertyIds,
    properties,
    expandedModules,
    setExpandedModules,
    permSearch,
    setPermSearch,
    selectedGroupFilter,
    setSelectedGroupFilter,
    showOverridesOnly,
    setShowOverridesOnly,
    cloneSourceUserId,
    setCloneSourceUserId,
    simModule,
    setSimModule,
    simAction,
    setSimAction,
    showSimulator,
    setShowSimulator,
    simActions,
    defaultPermsForRole,
    diffStats,
    handleClonePermissions,
    simulatorResult,
    togglePerm,
    toggleAllModule,
    toggleAllGroup,
    filteredGroups,
  } = s;
  return (
    <div className="space-y-6">
      {/* Role template link (permissions follow the template) */}
      {user && (
        <RoleTemplateLink user={user} ar={ar} onChanged={() => refetchUser()} />
      )}

      {/* Elevated role: the role itself grants access, so the matrix below does
          not restrict this user. */}
      {user && <ElevatedRoleBanner roles={user.roles} ar={ar} />}

      {/* Pure RBAC Fine-Grained Permissions Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-4 rounded-xl border bg-gradient-to-r from-card to-muted/30">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white bg-primary">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-sm">
              {ar
                ? "صلاحيات مباشرة ومستقلة (Pure Fine-Grained RBAC)"
                : "Direct Fine-Grained Permissions"}
            </h3>
            <p className="text-xs text-muted-foreground">
              {ar
                ? "الصلاحيات منفصلة تماماً عن الدور الوظيفي. يمكنك إضافة أو سلب أي صلاحية بحرية كاملة وفورية."
                : "Permissions are completely decoupled from roles. Adding or revoking any permission takes immediate effect."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setPerms(new Set(defaultPermsForRole));
              toast.info(
                ar
                  ? `تم تطبيق قالب صلاحيات دور (${primaryRole})`
                  : `Applied role template (${primaryRole})`,
              );
            }}
            className="text-xs h-8 px-3"
          >
            {ar ? "تطبيق قالب الدور الافتراضي" : "Apply Role Template"}
          </Button>
        </div>
      </div>

      {/* Explicit Deny legend */}
      <div className="flex items-start gap-2 p-3 rounded-lg border border-status-rejected-text/30 bg-rose-50/50">
        <ShieldX className="w-4 h-4 text-status-rejected-text mt-0.5 shrink-0" />
        <p className="text-xs text-status-rejected-text leading-relaxed">
          {ar ? (
            <>
              زر <Ban className="inline w-3 h-3 mx-0.5 -mt-0.5" /> يفرض{" "}
              <b>منعاً صريحاً</b> على الصلاحية: تُسلب نهائياً حتى لو منحها الدور
              أو كان المستخدم أدمن مرتفع الصلاحية (المنع يتغلب على أي سماح). لا
              يؤثر ذلك على مدير النظام العام (Super/System Admin) فلا يمكن حجب
              حساب جذر أبداً.
            </>
          ) : (
            <>
              The <Ban className="inline w-3 h-3 mx-0.5 -mt-0.5" /> button sets
              an <b>explicit deny</b>: the permission is blocked even if a role
              or the elevated admin grants it (deny always wins). Super / system
              admins are never affected, so a root account can never be locked
              out.
            </>
          )}
        </p>
      </div>

      {/* Property scope legend — only meaningful for multi-property users */}
      {selectedPropertyIds.length > 1 && (
        <div className="flex items-start gap-2 p-3 rounded-lg border border-sky-500/30 bg-sky-50/50 dark:bg-sky-950/20">
          <MapPin className="w-4 h-4 text-sky-600 mt-0.5 shrink-0" />
          <p className="text-xs text-sky-800 dark:text-sky-300 leading-relaxed">
            {ar ? (
              <>
                زر <MapPin className="inline w-3 h-3 mx-0.5 -mt-0.5" /> بجانب أي
                صلاحية ممنوحة بيقصرها على <b>فنادق محددة</b> فقط من فنادق
                المستخدم (تقييد بالنطاق). بدون تحديد = تُطبّق في كل فنادقه.
              </>
            ) : (
              <>
                The <MapPin className="inline w-3 h-3 mx-0.5 -mt-0.5" /> button
                on a granted permission limits it to <b>specific properties</b>{" "}
                out of the user's set (scope restriction). No selection =
                applies in all of them.
              </>
            )}
          </p>
        </div>
      )}

      {/* Smart Capabilities Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Live Access Simulator Card */}
        <Card className="border shadow-sm">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-status-low-text" />
                {ar ? "محاكي الوصول اللحظي" : "Live Access Simulator"}
              </span>
              <button
                onClick={() => setShowSimulator(!showSimulator)}
                className="text-xs text-gold hover:underline font-semibold"
              >
                {showSimulator ? (ar ? "إخفاء" : "Hide") : ar ? "فتح" : "Open"}
              </button>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 space-y-2">
            <p className="text-xs text-muted-foreground">
              {ar
                ? "اختبر فورياً هل يمتلك هذا المستخدم تصريحاً لتنفيذ إجراء معين."
                : "Instantly test if this user can perform an action."}
            </p>
            {showSimulator && (
              <div className="space-y-2 pt-2 border-t mt-2">
                <div className="grid grid-cols-2 gap-2">
                  <Select value={simModule} onValueChange={setSimModule}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MODULES.map((m) => (
                        <SelectItem key={m} value={m} className="text-xs">
                          {ar ? MODULE_LABELS[m]?.ar : MODULE_LABELS[m]?.en}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={simAction} onValueChange={setSimAction}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {simActions.map((act: any) => (
                        <SelectItem key={act} value={act} className="text-xs">
                          {ar
                            ? (ACTION_LABELS as Record<string, any>)[act]?.ar ||
                              act
                            : (ACTION_LABELS as Record<string, any>)[act]?.en ||
                              act}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {simulatorResult && (
                  <div
                    className={cn(
                      "p-2 rounded-lg text-xs font-semibold flex items-center gap-2",
                      simulatorResult.allowed
                        ? "bg-status-approved-bg text-status-approved-text border border-status-approved-text/40"
                        : "bg-status-rejected-bg text-status-rejected-text border border-status-rejected-text/40",
                    )}
                  >
                    {simulatorResult.allowed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-status-approved-text shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-status-rejected-text shrink-0" />
                    )}
                    <span>{simulatorResult.reason}</span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 2. Permission Cloner Card */}
        <Card className="border shadow-sm">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Copy className="w-4 h-4 text-blue-500" />
              {ar ? "استنساخ الصلاحيات" : "Clone Permissions"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 space-y-2">
            <p className="text-xs text-muted-foreground">
              {ar
                ? "نسخ الصلاحيات بالكامل من مستخدم آخر في النظام."
                : "Copy full matrix from another user."}
            </p>
            <div className="flex gap-2">
              <Select
                value={cloneSourceUserId}
                onValueChange={setCloneSourceUserId}
              >
                <SelectTrigger className="h-8 text-xs flex-1">
                  <SelectValue
                    placeholder={ar ? "اختر مستخدم..." : "Select user..."}
                  />
                </SelectTrigger>
                <SelectContent>
                  {allUsers
                    .filter((u: any) => u.id !== user.id)
                    .map((u: any) => (
                      <SelectItem
                        key={u.id}
                        value={String(u.id)}
                        className="text-xs"
                      >
                        {u.username} ({u.roles?.[0] || "user"})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="outline"
                onClick={handleClonePermissions}
                disabled={!cloneSourceUserId}
                className="h-8 text-xs"
              >
                {ar ? "استنساخ" : "Clone"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 3. Diff & Overrides Card */}
        <Card className="border shadow-sm">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-indigo-500" />
                {ar ? "تحليل الفروقات والاستثناءات" : "Diff & Overrides"}
              </span>
              <button
                onClick={() => setShowOverridesOnly(!showOverridesOnly)}
                className={cn(
                  "text-xs font-bold px-2 py-0.5 rounded border transition-colors",
                  showOverridesOnly
                    ? "bg-gold text-white border-gold"
                    : "border-border hover:bg-muted text-muted-foreground",
                )}
              >
                {showOverridesOnly
                  ? ar
                    ? "إظهار الكل"
                    : "Show All"
                  : ar
                    ? "الاستثناءات فقط"
                    : "Overrides Only"}
              </button>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1 space-y-2">
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-xs border-status-approved-text/30 text-status-approved-text bg-emerald-50/50"
              >
                +{diffStats.added} {ar ? "صلاحيات إضافية" : "granted"}
              </Badge>
              <Badge
                variant="outline"
                className="text-xs border-status-rejected-text/30 text-status-rejected-text bg-rose-50/50"
              >
                -{diffStats.revoked} {ar ? "صلاحيات ملغاة" : "revoked"}
              </Badge>
              {diffStats.isIdentical && (
                <span className="text-xs text-muted-foreground italic">
                  {ar ? "متطابق مع الدور الافتراضي" : "Matches default role"}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Search and Category Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={permSearch}
            onChange={(e) => setPermSearch(e.target.value)}
            placeholder={
              ar ? "بحث في الصلاحيات والإجراءات..." : "Search capabilities..."
            }
            className="ps-9 h-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          <button
            onClick={() => setSelectedGroupFilter("all")}
            className={cn(
              "px-2.5 py-1 text-xs font-bold rounded-lg border transition-all whitespace-nowrap",
              selectedGroupFilter === "all"
                ? "bg-sidebar text-white border-sidebar"
                : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            {ar ? "كافة المجموعات" : "All Groups"}
          </button>
          {PERMISSION_GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => setSelectedGroupFilter(g.id)}
              className={cn(
                "px-2.5 py-1 text-xs font-bold rounded-lg border transition-all whitespace-nowrap",
                selectedGroupFilter === g.id
                  ? "bg-sidebar text-white border-sidebar"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {ar ? g.label.ar : g.label.en}
            </button>
          ))}
        </div>
      </div>

      {/* Granular Module Permission Accordions */}
      <div className="space-y-4">
        {filteredGroups.map((group: any) => (
          <div key={group.id} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                  {ar ? group.label.ar : group.label.en}
                </h4>
                <span className="text-xs text-muted-foreground">
                  ({group.modules.length} {ar ? "موديول" : "modules"})
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => toggleAllGroup(group.id)}
                className="text-xs h-7 text-muted-foreground hover:text-foreground"
              >
                {ar ? "تحديد / إلغاء الكل للمجموعة" : "Toggle All Group"}
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {group.modules.map((mod: string) => {
                const actions =
                  (MODULE_ACTIONS as Record<string, Action[]>)[mod] || [];
                const modKeys = actions.map((act: any) =>
                  permKey(mod as any, act),
                );
                const enabledCount = modKeys.filter((k: any) =>
                  perms.has(k),
                ).length;
                const deniedCount = modKeys.filter((k: any) =>
                  denied.has(k),
                ).length;
                const isAllEnabled =
                  enabledCount === actions.length && actions.length > 0;
                const isExpanded = expandedModules[mod] ?? true;

                return (
                  <Card
                    key={mod}
                    className={cn(
                      "border transition-all",
                      isAllEnabled
                        ? "border-primary/40 bg-card"
                        : "border-border/70",
                    )}
                  >
                    <div className="p-3.5 flex items-center justify-between border-b bg-muted/20">
                      <div className="flex items-center gap-2.5">
                        <Checkbox
                          checked={isAllEnabled}
                          onCheckedChange={() => toggleAllModule(mod)}
                          title={
                            ar
                              ? "تحديد كافة إجراءات الموديول"
                              : "Toggle all actions"
                          }
                        />
                        <div>
                          <span className="font-bold text-sm text-foreground">
                            {ar
                              ? (MODULE_LABELS as Record<string, any>)[mod]?.ar
                              : (MODULE_LABELS as Record<string, any>)[mod]?.en}
                          </span>
                          <span className="text-xs text-muted-foreground font-mono ms-2 capitalize">
                            ({mod})
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Badge
                          variant={enabledCount > 0 ? "default" : "secondary"}
                          className="text-xs px-1.5 py-0 font-semibold"
                        >
                          {enabledCount}/{actions.length}
                        </Badge>
                        {deniedCount > 0 && (
                          <Badge
                            variant="outline"
                            className="text-xs px-1.5 py-0 font-semibold border-status-rejected-text/40 text-status-rejected-text bg-rose-50/60 flex items-center gap-0.5"
                            title={
                              ar ? "صلاحيات ممنوعة صراحةً" : "Explicitly denied"
                            }
                          >
                            <ShieldX className="w-3 h-3" />
                            {deniedCount}
                          </Badge>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedModules((prev) => ({
                              ...prev,
                              [mod]: !isExpanded,
                            }))
                          }
                          className="text-muted-foreground hover:text-foreground p-1"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="p-3.5 grid grid-cols-2 gap-2">
                        {actions.map((act: any) => {
                          const pKey = permKey(mod as any, act);
                          const isDenied = denied.has(pKey);
                          const isChecked = perms.has(pKey) && !isDenied;
                          const isAdded =
                            !isDenied && diffStats.addedKeys?.has(pKey);
                          const isRevoked =
                            !isDenied && diffStats.revokedKeys?.has(pKey);

                          const canGrant = actorCanGrant(mod, act);
                          const scopeIds = (scopes as any)[pKey] ?? [];
                          const isScoped = scopeIds.length > 0;
                          const canScope =
                            isChecked &&
                            !isDenied &&
                            selectedPropertyIds.length > 1;
                          const propName = (id: number) => {
                            const p = (properties as any[]).find(
                              (x) => Number(x.id) === Number(id),
                            );
                            return (
                              p?.name || p?.nameEn || p?.nameAr || `#${id}`
                            );
                          };
                          return (
                            <div
                              key={act}
                              className={cn(
                                "flex items-center gap-2 p-2 rounded-lg border text-xs font-medium transition-colors",
                                isDenied
                                  ? "border-status-rejected-text/60 bg-status-rejected-text/15 text-status-rejected-text"
                                  : !canGrant && !isChecked
                                    ? "opacity-50 bg-muted/20"
                                    : isChecked
                                      ? "bg-primary/5 border-primary/20 text-foreground"
                                      : "border-border/50 text-muted-foreground hover:bg-muted/30",
                                !isDenied &&
                                  isAdded &&
                                  "border-status-approved-text/50 bg-status-approved-text/10 text-status-approved-text",
                                !isDenied &&
                                  isRevoked &&
                                  "border-status-rejected-text/50 bg-status-rejected-text/10 text-status-rejected-text",
                              )}
                            >
                              <Checkbox
                                checked={isChecked}
                                disabled={isDenied || (!canGrant && !isChecked)}
                                onCheckedChange={() => togglePerm(pKey)}
                                className="cursor-pointer"
                              />
                              <span className="truncate flex-1 flex items-center gap-1">
                                {!canGrant && !isDenied && (
                                  <Lock className="w-3 h-3 text-status-low-text shrink-0" />
                                )}
                                <span
                                  className={cn(
                                    isDenied && "line-through opacity-80",
                                  )}
                                >
                                  {ar
                                    ? (ACTION_LABELS as Record<string, any>)[
                                        act
                                      ]?.ar || act
                                    : (ACTION_LABELS as Record<string, any>)[
                                        act
                                      ]?.en || act}
                                </span>
                              </span>
                              {isDenied && (
                                <span className="text-xs font-black text-status-rejected-text bg-status-rejected-bg px-1 rounded">
                                  {ar ? "ممنوع" : "Denied"}
                                </span>
                              )}
                              {!isDenied && isAdded && (
                                <span className="text-xs font-black text-status-approved-text bg-status-approved-bg px-1 rounded">
                                  +{ar ? "إضافي" : "Added"}
                                </span>
                              )}
                              {!isDenied && isRevoked && (
                                <span className="text-xs font-black text-status-rejected-text bg-status-rejected-bg px-1 rounded">
                                  -{ar ? "ملغي" : "Revoked"}
                                </span>
                              )}
                              {canScope && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      title={
                                        isScoped
                                          ? ar
                                            ? "مقيّدة بفنادق محددة"
                                            : "Restricted to specific properties"
                                          : ar
                                            ? "قصر هذه الصلاحية على فنادق محددة"
                                            : "Limit this permission to specific properties"
                                      }
                                      className={cn(
                                        "shrink-0 p-1 rounded-md border transition-colors relative",
                                        isScoped
                                          ? "bg-sky-600 text-white border-sky-600 hover:bg-sky-700"
                                          : "border-border/60 text-muted-foreground hover:text-sky-600 hover:border-sky-400",
                                      )}
                                    >
                                      <MapPin className="w-3 h-3" />
                                      {isScoped && (
                                        <span className="absolute -top-1.5 -end-1.5 text-[8px] font-black bg-sky-700 text-white rounded-full px-1 leading-tight">
                                          {scopeIds.length}
                                        </span>
                                      )}
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent
                                    align="end"
                                    className="w-60 p-3"
                                  >
                                    <div className="flex items-center gap-1.5 mb-2">
                                      <Building2 className="w-3.5 h-3.5 text-sky-600" />
                                      <span className="text-xs font-bold">
                                        {ar
                                          ? "نطاق الفنادق لهذه الصلاحية"
                                          : "Property scope"}
                                      </span>
                                    </div>
                                    <p className="text-xs text-muted-foreground mb-2 leading-relaxed">
                                      {ar
                                        ? "اختر الفنادق التي تُطبّق فيها. لا تحديد = كل فنادق المستخدم."
                                        : "Pick where it applies. None = all the user's properties."}
                                    </p>
                                    <div className="space-y-1 max-h-48 overflow-auto">
                                      {selectedPropertyIds.map((pid) => {
                                        const checked = scopeIds.includes(pid);
                                        return (
                                          <label
                                            key={pid}
                                            className="flex items-center gap-2 p-1.5 rounded-md hover:bg-muted/40 cursor-pointer text-xs"
                                          >
                                            <Checkbox
                                              checked={checked}
                                              onCheckedChange={() =>
                                                toggleScopeProperty(pKey, pid)
                                              }
                                            />
                                            <span className="truncate">
                                              {propName(pid)}
                                            </span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                    {isScoped && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setScopeForPerm(pKey, [])
                                        }
                                        className="mt-2 text-xs text-sky-700 dark:text-sky-400 hover:underline font-semibold"
                                      >
                                        {ar
                                          ? "إزالة التقييد (كل الفنادق)"
                                          : "Clear restriction (all properties)"}
                                      </button>
                                    )}
                                  </PopoverContent>
                                </Popover>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleDeny(pKey)}
                                title={
                                  isDenied
                                    ? ar
                                      ? "رفع المنع الصريح"
                                      : "Lift explicit deny"
                                    : ar
                                      ? "منع هذه الصلاحية صراحةً (يتجاوز الدور)"
                                      : "Explicitly deny (overrides role)"
                                }
                                className={cn(
                                  "shrink-0 p-1 rounded-md border transition-colors",
                                  isDenied
                                    ? "bg-status-rejected-text text-background border-status-rejected-text hover:bg-status-rejected-text/90"
                                    : "border-border/60 text-muted-foreground hover:text-status-rejected-text hover:border-status-rejected-text",
                                )}
                              >
                                <Ban className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Who changed this user's roles or permissions, and when */}
      {user && <PermissionHistory userId={user.id} ar={ar} />}
    </div>
  );
}
