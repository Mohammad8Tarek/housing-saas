import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  lazy,
  Suspense,
} from "react";
import { useLocation } from "wouter";
import { Moon, Sun, Bell, LogOut } from "lucide-react";
import { useTheme } from "../lib/theme";
import { apiFetch, clearSessionCache } from "../lib/api";
import {
  usePortalProfile,
  usePortalRoom,
  usePortalNotifications,
  usePortalAlerts,
} from "@workspace/api-client-react";
import { Preferences } from "@capacitor/preferences";
import { Capacitor } from "@capacitor/core";

import MobileNav, { type Tab } from "../components/MobileNav";
import PullToRefreshIndicator from "../components/PullToRefreshIndicator";
import { usePullToRefresh } from "../hooks/usePullToRefresh";
import { useSwipeGesture, useHapticFeedback } from "../hooks/useMobileGestures";
import {
  SkeletonOverview,
  SkeletonRequests,
  SkeletonDocuments,
  SkeletonCard,
} from "../components/SkeletonLoader";

import TabOverview from "../components/TabOverview";
// Secondary tabs are code-split so the first paint only ships the overview.
const TabRequests = lazy(() => import("../components/TabRequests"));
const TabActivities = lazy(() => import("../components/TabActivities"));
const TabPortalSettings = lazy(() => import("../components/TabPortalSettings"));
const TabEvaluations = lazy(() => import("../components/TabEvaluations"));
const TabDocuments = lazy(() => import("../components/TabDocuments"));
const TabProfile = lazy(() => import("../components/TabProfile"));
const TabRoommates = lazy(() => import("../components/TabRoommates"));
const TabMyRoom = lazy(() => import("../components/TabMyRoom"));
const TabNotifications = lazy(() => import("../components/TabNotifications"));
const TabFood = lazy(() => import("../components/TabFood"));
const TabTransport = lazy(() => import("../components/TabTransport"));
const TabChat = lazy(() =>
  import("../components/chat/TabChat").then((m) => ({ default: m.TabChat })),
);
import { getPortalTabFromUrl, normalizePortalTab } from "../lib/portal-tabs";
import { useBackButton } from "../hooks/useBackButton";
import { useNativePush, unregisterNativePush } from "../hooks/useNativePush";
import { usePortalRealtime } from "../hooks/usePortalRealtime";
import {
  queryClient,
  clearPortalQueryCache,
  SESSION_EXPIRED_EVENT,
} from "../lib/query-client";
import {
  useDocuments,
  useEvaluations,
  useRoommates,
  useMyContacts,
  useNotifications,
  useMyMaintenance,
  usePortalInvalidate,
  isRequestDone,
  isRequestOpen,
  portalKeys,
} from "../lib/portal-queries";

interface Employee {
  id?: number;
  employeeId?: string;
  fullName?: string;
  firstName?: string;
  photoUrl?: string;
  department?: string;
  [key: string]: unknown;
}

interface PortalData {
  photoUrl?: string | null;
  room?: Record<string, unknown> | null;
  assignments?: Record<string, unknown>[];
  [key: string]: unknown;
}

interface Contact {
  id?: number;
  nameAr?: string;
  nameEn?: string;
  roleAr?: string;
  roleEn?: string;
  phone?: string;
  email?: string;
  extension?: string;
  [key: string]: unknown;
}

const TAB_ORDER: Tab[] = [
  "overview",
  "documents",
  "requests",
  "activities",
  "evaluations",
  "notifications",
  "profile",
  "portal-settings",
];

function getTabFromURL(): Tab {
  return getPortalTabFromUrl(window.location.search) as Tab;
}

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const { lang, toggleTheme, theme } = useTheme();
  const isRtl = lang === "ar";
  const haptic = useHapticFeedback();

  const [employee, setEmployee] = useState<Employee | null>(() => {
    try {
      const raw =
        (typeof sessionStorage !== "undefined" &&
          sessionStorage.getItem("portal_employee")) ||
        (typeof localStorage !== "undefined" &&
          localStorage.getItem("portal_employee"));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [portalData, setPortalData] = useState<PortalData | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>(getTabFromURL);
  const [isLoading, setIsLoading] = useState(true);
  const [showHR, setShowHR] = useState(false);

  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const prevUnreadRef = useRef(0);

  // ── Shared, cached portal data (TanStack Query; persisted for offline) ──
  const isAuthed = Boolean(employee?.id);
  const invalidate = usePortalInvalidate();
  const documentsQuery = useDocuments(isAuthed && activeTab === "documents");
  const evaluationsQuery = useEvaluations(
    isAuthed && activeTab === "evaluations",
  );
  const roommatesQuery = useRoommates(isAuthed && activeTab === "roommates");
  const contactsQuery = useMyContacts(isAuthed);
  const notificationsQuery = useNotifications(isAuthed);
  const maintenanceQuery = useMyMaintenance(isAuthed);

  const documents = documentsQuery.data ?? [];
  const evaluations = evaluationsQuery.data ?? [];
  const roommates = roommatesQuery.data?.roommates ?? [];
  const contacts = (contactsQuery.data ?? []) as Contact[];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const pendingCount = useMemo(() => {
    const reqs = maintenanceQuery.data ?? [];
    const open = reqs.filter(isRequestOpen).length;
    const unrated = reqs.filter((r) => isRequestDone(r) && !r.rating).length;
    return open + unrated;
  }, [maintenanceQuery.data]);

  // Hardware Back Button integration (Android)
  useBackButton({
    activeTab,
    onTabChange: (tab) => changeTab(tab as Tab),
    isChatOpen: activeTab === "chat" && isChatOpen,
    isModalOpen: showHR,
    onCloseModal: () => setShowHR(false),
    currentPath: "/dashboard",
    isRtl,
  });

  const {
    data: profileRes,
    isError: isProfileError,
    error: profileError,
  } = usePortalProfile();
  const { data: roomRes } = usePortalRoom();
  const { data: notifRes } = usePortalNotifications();
  const { data: alertsRes } = usePortalAlerts();

  const isNative = Capacitor.isNativePlatform();

  // Restore employee from Preferences if native and not yet in state
  useEffect(() => {
    if (!employee && isNative) {
      Preferences.get({ key: "portal_employee" })
        .then(({ value }) => {
          if (value) {
            try {
              setEmployee(JSON.parse(value) as Employee);
            } catch {}
          }
        })
        .catch(() => {});
    }
  }, [employee, isNative]);

  // Update employee and portalData when query data changes
  useEffect(() => {
    const profileData = profileRes as any;
    if (profileData) {
      setEmployee((prev: any) => {
        if (
          prev?.id === profileData.id &&
          prev?.fullName === (profileData.name || profileData.fullName) &&
          prev?.jobTitle === (profileData.position || profileData.jobTitle) &&
          prev?.photoUrl === (profileData.photo || profileData.photoUrl)
        ) {
          return prev;
        }
        return {
          ...prev,
          ...profileData,
          fullName: profileData.name || profileData.fullName || prev?.fullName,
          jobTitle:
            profileData.position || profileData.jobTitle || prev?.jobTitle,
          photoUrl: profileData.photo || profileData.photoUrl || prev?.photoUrl,
        };
      });
    }

    setPortalData({
      room: roomRes as any,
      assignments: [],
      photoUrl: profileData?.photo || profileData?.photoUrl,
      notifications: notifRes as any,
      alerts: alertsRes as any,
    } as any);

    if (profileData || roomRes) {
      setIsLoading(false);
    }
  }, [profileRes, roomRes, notifRes, alertsRes]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  const redirectToLogin = useCallback(() => {
    clearSessionCache();
    setLocation("/login");
  }, [setLocation]);

  // Session expired mid-use (a portal request returned 401): clear everything
  // and send the resident back to login instead of showing silently-empty tabs.
  useEffect(() => {
    const onExpired = () => {
      clearPortalQueryCache();
      clearSessionCache();
      setLocation("/login");
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [setLocation]);

  // Native FCM registration (Capacitor only). Registers once the employee is known.
  useNativePush({
    enabled: Boolean(employee?.id),
    onOpen: (url) => {
      if (url.startsWith("/")) setLocation(url);
    },
  });

  const playNotifSound = useCallback(() => {
    try {
      const ctx = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext
      )();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.4);
    } catch {}
  }, []);

  const { handleTouchStart, handleTouchEnd } = useSwipeGesture({
    onSwipeLeft: () => {
      const idx = TAB_ORDER.indexOf(activeTab);
      const next = isRtl ? TAB_ORDER[idx - 1] : TAB_ORDER[idx + 1];
      if (next) changeTab(next);
    },
    onSwipeRight: () => {
      const idx = TAB_ORDER.indexOf(activeTab);
      const prev = isRtl ? TAB_ORDER[idx + 1] : TAB_ORDER[idx - 1];
      if (prev) changeTab(prev);
    },
    threshold: 60,
  });

  const changeTab = useCallback(
    (tab: Tab, forceRefresh = false) => {
      const nextTab = normalizePortalTab(tab);
      haptic.tap();
      if (forceRefresh) {
        invalidate.all();
      }
      if (nextTab === activeTab) return;
      setActiveTab(nextTab);
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      window.history.replaceState({}, "", url.toString());
      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    },
    [activeTab, haptic, invalidate],
  );

  // Pull-to-refresh: refetch everything the portal has cached
  const handleRefresh = useCallback(async () => {
    await invalidate.all();
  }, [invalidate]);

  const { pullDistance, isRefreshing, progress } = usePullToRefresh({
    onRefresh: handleRefresh,
    containerRef: scrollRef as React.RefObject<HTMLElement>,
  });

  // Realtime: one WebSocket invalidates cached queries the moment data changes
  // (replaces the old 15s notifications poll and 30s maintenance poll).
  const realtimeStatus = usePortalRealtime({ enabled: isAuthed });

  // Legacy event still dispatched by a few components after local mutations
  useEffect(() => {
    const onRefresh = () => invalidate.module("notifications");
    window.addEventListener("refresh_notifications", onRefresh);
    return () => window.removeEventListener("refresh_notifications", onRefresh);
  }, [invalidate]);

  // Slow safety-net refresh only while the socket is down
  useEffect(() => {
    if (!isAuthed || realtimeStatus === "online") return;
    const interval = setInterval(() => {
      if (!document.hidden)
        invalidate.keys(
          ["portal", "my-notifications"],
          ["portal", "my-maintenance"],
        );
    }, 120_000);
    return () => clearInterval(interval);
  }, [isAuthed, realtimeStatus, invalidate]);

  useEffect(() => {
    if (unreadCount > prevUnreadRef.current) {
      playNotifSound();
    }
    prevUnreadRef.current = unreadCount;
  }, [unreadCount, playNotifSound]);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    const onScroll = () => {
      if (headerRef.current) {
        if (scrollEl.scrollTop > 4) {
          headerRef.current.classList.add("scrolled");
        } else {
          headerRef.current.classList.remove("scrolled");
        }
      }
    };
    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    return () => scrollEl.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (Capacitor.isNativePlatform()) {
      import("@capacitor/local-notifications")
        .then(({ LocalNotifications }) => {
          LocalNotifications.requestPermissions().catch(() => {});
        })
        .catch(() => {});
      import("@capacitor/camera")
        .then(({ Camera }) => {
          Camera.requestPermissions().catch(() => {});
        })
        .catch(() => {});
      import("@capacitor/geolocation")
        .then(({ Geolocation }) => {
          Geolocation.requestPermissions().catch(() => {});
        })
        .catch(() => {});
    }

    const bootstrap = async () => {
      try {
        const stored = sessionStorage.getItem("portal_employee");
        if (stored) {
          try {
            setEmployee(JSON.parse(stored) as Employee);
          } catch {}
        }

        const me = await apiFetch("/api/portal-auth/me", {
          credentials: "include",
        });
        if (me.status === 401 || me.status === 403) {
          // On native or temporary auth mismatch, keep current session from cache
          return;
        }

        const data = await me.json().catch(() => null);
        if (!data || !data.success) {
          return;
        }
        // Seed the shared /me query so useMe() consumers (profile, settings)
        // don't refetch it on mount.
        queryClient.setQueryData(portalKeys.me, data);
        const emp = data.employee || data.profile;
        if (!emp) {
          return;
        }

        const empJson = JSON.stringify(emp);
        sessionStorage.setItem("portal_employee", empJson);
        localStorage.setItem("portal_employee", empJson);

        if (data.mustChangePassword) {
          setLocation("/change-password");
          return;
        }

        if (!cancelled) setEmployee(emp as Employee);

        if ("serviceWorker" in navigator && "PushManager" in window) {
          navigator.serviceWorker?.ready?.then(async (reg) => {
            try {
              const existingSub = await reg.pushManager.getSubscription();
              if (existingSub) return;
              if (Notification.permission !== "granted") return;
              const keyRes = await apiFetch("/api/push/vapid-key", {
                credentials: "include",
              });
              const keyData = await keyRes.json();
              if (!keyData.success || !keyData.publicKey) return;
              const padding = "=".repeat(
                (4 - (keyData.publicKey.length % 4)) % 4,
              );
              const base64 = (keyData.publicKey + padding)
                .replace(/-/g, "+")
                .replace(/_/g, "/");
              const rawData = window.atob(base64);
              const appKey = new Uint8Array(rawData.length);
              for (let i = 0; i < rawData.length; ++i)
                appKey[i] = rawData.charCodeAt(i);
              const sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: appKey.buffer,
              });
              const subJson = sub.toJSON();
              await apiFetch("/api/push/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                  endpoint: sub.endpoint,
                  p256dhKey:
                    (subJson as { keys?: { p256dh?: string } }).keys?.p256dh ||
                    "",
                  authKey:
                    (subJson as { keys?: { auth?: string } }).keys?.auth || "",
                }),
              });
            } catch {}
          });
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    bootstrap().catch(() => {
      // Keep cached session on error / offline
    });
    return () => {
      cancelled = true;
    };
  }, [setLocation]);

  const isDocFetched =
    documentsQuery.isFetched || documentsQuery.data !== undefined;
  const isEvalFetched =
    evaluationsQuery.isFetched || evaluationsQuery.data !== undefined;

  if (isLoading || !employee) {
    return (
      <div style={{ height: "100dvh", background: "hsl(var(--surface2))" }}>
        <SkeletonOverview />
      </div>
    );
  }

  return (
    <div
      style={{
        height: "100dvh",
        background: "hsl(var(--surface2))",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
      dir={isRtl ? "rtl" : "ltr"}
    >
      <PullToRefreshIndicator
        pullDistance={pullDistance}
        isRefreshing={isRefreshing}
        progress={progress}
      />

      <header
        ref={headerRef}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 40,
          background: "hsl(var(--card))",
          borderBottom: "0.5px solid hsl(var(--border2))",
          display: activeTab === "chat" && isChatOpen ? "none" : "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 16px",
          paddingTop: `max(10px, env(safe-area-inset-top, 10px))`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              background: "hsl(var(--accent2)/0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "16px",
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="hsl(var(--accent2))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </div>
          <div>
            <div
              style={{
                fontSize: "15px",
                fontWeight: 700,
                color: "hsl(var(--foreground))",
                lineHeight: 1.2,
                fontFamily: "'Playfair Display', serif",
                letterSpacing: "0.03em",
              }}
            >
              {isRtl ? "بيد أوبس للموارد البشرية" : "BedOps HR"}
            </div>
            <div
              style={{
                fontSize: "9px",
                color: "hsl(var(--accent2))",
                lineHeight: 1.2,
                fontWeight: 600,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
              }}
            >
              {isRtl ? "بوابة المقيمين" : "Resident Portal"}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "2px" }}>
          <button
            onClick={() => changeTab("notifications")}
            style={{
              position: "relative",
              width: "38px",
              height: "38px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "10px",
              background: "none",
              border: "none",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
            aria-label={isRtl ? "الإشعارات" : "Notifications"}
          >
            <Bell
              style={{
                width: "19px",
                height: "19px",
                color:
                  unreadCount > 0
                    ? "hsl(var(--accent2))"
                    : "hsl(var(--muted2))",
              }}
            />
            {unreadCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: "3px",
                  right: "3px",
                  minWidth: "15px",
                  height: "15px",
                  borderRadius: "8px",
                  background: "hsl(var(--accent2))",
                  color: "white",
                  fontSize: "8px",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 2px",
                }}
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          <button
            onClick={toggleTheme}
            style={{
              width: "38px",
              height: "38px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "10px",
              background: "none",
              border: "none",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
            aria-label={isRtl ? "تبديل الثيم" : "Toggle theme"}
          >
            {theme === "dark" ? (
              <Sun
                style={{
                  width: "17px",
                  height: "17px",
                  color: "hsl(var(--muted2))",
                }}
              />
            ) : (
              <Moon
                style={{
                  width: "17px",
                  height: "17px",
                  color: "hsl(var(--muted2))",
                }}
              />
            )}
          </button>

          <button
            onClick={() => {
              unregisterNativePush().finally(() => {
                clearSessionCache();
                setLocation("/login");
              });
            }}
            style={{
              width: "38px",
              height: "38px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "10px",
              background: "none",
              border: "none",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
            aria-label={isRtl ? "تسجيل الخروج" : "Logout"}
          >
            <LogOut
              style={{
                width: "17px",
                height: "17px",
                color: "hsl(var(--destructive, 0 84.2% 60.2%))",
              }}
            />
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: activeTab === "chat" ? "hidden" : "auto",
          overflowX: "hidden",
          display: activeTab === "chat" ? "flex" : undefined,
          flexDirection: activeTab === "chat" ? "column" : undefined,
          height: activeTab === "chat" && isChatOpen ? "100dvh" : undefined,
          paddingTop:
            activeTab === "chat" && isChatOpen
              ? "0px"
              : "calc(56px + env(safe-area-inset-top, 0px))",
          paddingBottom:
            activeTab === "chat" && isChatOpen
              ? "0px"
              : "calc(80px + env(safe-area-inset-bottom, 0px))",
          WebkitOverflowScrolling: "touch",
        }}
      >
        <div
          ref={contentRef}
          style={{
            flex: activeTab === "chat" ? 1 : undefined,
            display: activeTab === "chat" ? "flex" : undefined,
            flexDirection: activeTab === "chat" ? "column" : undefined,
            height: activeTab === "chat" ? "100%" : undefined,
          }}
          onTouchStart={(e) => handleTouchStart(e.nativeEvent)}
          onTouchEnd={(e) => handleTouchEnd(e.nativeEvent)}
        >
          <Suspense fallback={<SkeletonCard />}>
            {activeTab === "overview" && (
              <TabOverview
                employee={employee}
                portalData={portalData}
                onRequestTab={() => changeTab("requests")}
                onActivitiesTab={() => changeTab("activities")}
                onEvaluationsTab={() => changeTab("evaluations")}
                onDocTab={() => changeTab("documents")}
                onProfileTab={() => changeTab("profile")}
                onRoommatesTab={() => changeTab("roommates")}
                onRoomTab={() => changeTab("my-room")}
                onHR={() => setShowHR(true)}
              />
            )}
            {activeTab === "requests" && <TabRequests />}
            {activeTab === "documents" &&
              (documents.length === 0 && !isDocFetched ? (
                <SkeletonDocuments />
              ) : (
                <TabDocuments
                  documents={
                    documents as {
                      id: number;
                      titleAr: string;
                      titleEn: string;
                      fileName: string;
                      fileType: string;
                      fileData: string;
                      category: string;
                      createdAt: string;
                    }[]
                  }
                />
              ))}
            {activeTab === "activities" && <TabActivities />}
            {activeTab === "evaluations" &&
              (evaluations.length === 0 && !isEvalFetched ? (
                <SkeletonRequests />
              ) : (
                <TabEvaluations
                  evaluations={
                    evaluations as {
                      id: number;
                      employeeId: number | null;
                      rating: number | null;
                      comment?: string;
                      employeeResponse?: string;
                      employeeRating?: number;
                      category: string;
                      titleAr?: string;
                      titleEn?: string;
                      descriptionAr?: string;
                      descriptionEn?: string;
                      department?: string;
                      submittedAt: string;
                      createdAt: string;
                      _hasResponded?: boolean;
                      items?: {
                        id: number;
                        templateId: number;
                        titleAr: string;
                        titleEn: string;
                        type: "rating" | "text" | "yes_no";
                        required: boolean;
                        orderIndex: number;
                      }[];
                    }[]
                  }
                  onCommentAdded={() => {
                    invalidate.keys(["portal", "my-evaluations"]);
                  }}
                />
              ))}
            {activeTab === "portal-settings" && <TabPortalSettings />}
            {activeTab === "profile" && (
              <TabProfile
                employee={employee}
                photoUrl={employee?.photoUrl}
                onDocTab={() => changeTab("documents")}
              />
            )}
            {activeTab === "my-room" && (
              <TabMyRoom
                onRequestTab={() => changeTab("requests")}
                onRoommatesTab={() => changeTab("roommates")}
              />
            )}
            {activeTab === "roommates" && (
              <TabRoommates
                roommates={
                  roommates as {
                    id: number;
                    firstName: string;
                    lastName: string;
                    employeeCode: string;
                    email: string;
                    phone?: string;
                    department: string;
                    jobTitle?: string;
                    photoUrl?: string;
                  }[]
                }
                room={
                  roommatesQuery.data?.room ?? portalData?.room ?? undefined
                }
              />
            )}
            {activeTab === "notifications" && (
              <TabNotifications
                onChangeTab={
                  changeTab as (tab: string, forceRefresh?: boolean) => void
                }
              />
            )}
            {activeTab === "food" && <TabFood />}
            {activeTab === "transport" && <TabTransport />}
            <div
              style={{
                display: activeTab === "chat" ? "flex" : "none",
                flexDirection: "column",
                height: "100%",
                flex: 1,
                width: "100%",
              }}
              className="w-full h-full flex flex-col flex-1"
            >
              <TabChat
                myEmployeeId={
                  Number(employee?.id ?? employee?.profileDbId ?? 0) ||
                  undefined
                }
                contacts={contacts}
                isActive={activeTab === "chat"}
                onUnreadChange={setChatUnreadCount}
                onChatOpenChange={setIsChatOpen}
              />
            </div>
          </Suspense>
        </div>
      </div>

      {!isChatOpen && (
        <MobileNav
          active={activeTab}
          onChange={changeTab}
          requestCount={pendingCount}
          notifCount={unreadCount}
          chatCount={chatUnreadCount}
        />
      )}

      {showHR && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "flex-end",
          }}
          onClick={() => setShowHR(false)}
        >
          <div
            style={{
              width: "100%",
              background: "hsl(var(--card))",
              borderRadius: "20px 20px 0 0",
              padding: "20px 20px",
              paddingBottom: `calc(20px + env(safe-area-inset-bottom, 0px))`,
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                width: "36px",
                height: "4px",
                background: "hsl(var(--border2))",
                borderRadius: "2px",
                margin: "0 auto 8px",
              }}
            />
            <div
              style={{
                fontWeight: 600,
                fontSize: "16px",
                color: "hsl(var(--foreground))",
              }}
            >
              {isRtl ? "تواصل مع الموارد البشرية" : "Contact HR"}
            </div>
            {contacts.length === 0 ? (
              <div
                style={{
                  padding: "12px",
                  textAlign: "center",
                  color: "hsl(var(--muted2))",
                  fontSize: "13px",
                }}
              >
                {isRtl
                  ? "لا توجد جهات اتصال مضافة حتى الآن"
                  : "No contacts available yet"}
              </div>
            ) : (
              contacts.map((c) => (
                <div
                  key={c.id}
                  style={{
                    background: "hsl(var(--surface))",
                    borderRadius: "12px",
                    padding: "14px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: "15px",
                      color: "hsl(var(--foreground))",
                    }}
                  >
                    {isRtl ? c.nameAr : c.nameEn}
                  </div>
                  {(c.roleAr || c.roleEn) && (
                    <div
                      style={{
                        fontSize: "11px",
                        color: "hsl(var(--muted2))",
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      {isRtl ? c.roleAr : c.roleEn}
                    </div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    {c.phone && (
                      <a
                        href={`tel:${c.phone}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          color: "hsl(var(--accent2))",
                          textDecoration: "none",
                          fontSize: "13px",
                        }}
                      >
                        {c.phone}
                        {c.extension ? ` (${c.extension})` : ""}
                      </a>
                    )}
                    {c.email && (
                      <a
                        href={`mailto:${c.email}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          color: "hsl(var(--accent2))",
                          textDecoration: "none",
                          fontSize: "13px",
                        }}
                      >
                        {c.email}
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
