import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useAuth, storeToken } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useQueryClient } from "@tanstack/react-query";
import {
  useLogin,
  getGetMeQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  Check,
  Clock,
  Globe,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Loader } from "@/components/ui/loader";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ForgotPasswordModal } from "@/components/ForgotPasswordModal";

export default function Login() {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const { language, dir, setLanguage } = useLanguage();

  const [showPassword, setShowPassword] = useState(false);
  const [keepLoggedIn, setKeepLoggedIn] = useState(false);
  const [logoutMsg, setLogoutMsg] = useState<string | null>(null);
  const [lockoutMsg, setLockoutMsg] = useState<{
    message: string;
    retryAfter?: number;
  } | null>(null);
  const [remainingAttempts, setRemainingAttempts] = useState<{
    count: number;
    max: number;
  } | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  // Wrong username or password: shown under the password field, not in the
  // banner at the top, so the message sits where the fix happens.
  const [passwordError, setPasswordError] = useState<string | null>(null);
  // The rejected password's dots, shown falling out of the field before the
  // field reads as empty. id retriggers the animation for a second attempt.
  const [drop, setDrop] = useState<{ count: number; id: number } | null>(null);
  const dropRef = useRef<HTMLDivElement | null>(null);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  // Second login step (two-step verification): the password was right and
  // the server is waiting for the authenticator code.
  const [mfaStep, setMfaStep] = useState<{ variables: any } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  const isAr = language === "ar";
  // The login page sits outside AppLayout, so it sets its own title.
  useEffect(() => {
    document.title = `${isAr ? "تسجيل الدخول" : "Sign in"} · BedOps`;
  }, [isAr]);

  const loginSchema = useMemo(
    () =>
      z.object({
        username: z
          .string()
          .min(1, isAr ? "اسم المستخدم مطلوب" : "Username is required"),
        password: z
          .string()
          .min(1, isAr ? "كلمة المرور مطلوبة" : "Password is required"),
      }),
    [isAr],
  );

  useEffect(() => {
    const reason = sessionStorage.getItem("auth_logout_reason");
    if (!reason) return;

    sessionStorage.removeItem("auth_logout_reason");
    setLogoutMsg(
      reason === "timeout"
        ? isAr
          ? "انتهت جلستك بسبب عدم النشاط لمدة 30 دقيقة."
          : "Your session expired after 30 minutes of inactivity."
        : isAr
          ? "يرجى تسجيل الدخول مجدداً."
          : "Please sign in again.",
    );
  }, [isAr]);

  useEffect(() => {
    if (isAuthenticated) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, setLocation]);

  // Wrong password: the rejected password's dots leave the field as one queue.
  // Every dot walks the same corridor at the same speed, one beat behind the
  // dot in front of it, so the gap between them never changes: out of the
  // field heading right to the card's edge, down the right side of the card,
  // then left along the strip under the card and off the left edge of the
  // screen. Nothing fades or is clipped: a dot is only gone once it has walked
  // the whole corridor. Reduced motion gets the plain clear instead.
  useLayoutEffect(() => {
    if (!drop) return;
    const host = dropRef.current;
    const input = document.getElementById("password");
    if (!host || !input) {
      setDrop(null);
      return;
    }
    const dots = Array.from(host.children) as HTMLElement[];
    if (dots.length === 0) {
      setDrop(null);
      return;
    }

    const rect = input.getBoundingClientRect();
    const card = input.closest("[data-login-card]");
    const cardRect = card ? card.getBoundingClientRect() : rect;
    const aside = document.querySelector("[data-login-aside]");
    const asideRect = aside ? aside.getBoundingClientRect() : null;
    const style = window.getComputedStyle(input);
    const isRtl = style.direction === "rtl";
    const padStart = parseFloat(style.paddingInlineStart || "40") || 40;
    const advance = dots[0].offsetWidth || 9;
    const startY = rect.top + rect.height / 2;

    // The corridor, in order: across to just past the card's edge, down beside
    // the card, then left underneath it and off the screen.
    const laneX = isRtl ? cardRect.left - 16 : cardRect.right + 16;
    const laneY = cardRect.bottom + 18;
    const exitX = isRtl ? window.innerWidth + 160 : -160;
    const R = 14; // rounded turn, not a hard corner

    const SPEED = 1.35; // px per ms, identical for every dot
    const STEP = 22; // ms between a dot and the dot behind it
    const n = dots.length;

    const darkInk = "#0F2A44";
    const lightInk = "#F6F3ED";
    // A dot keeps its colour visible wherever it currently is: the dark navy
    // of the field over the light page, the light one over the navy panel.
    const inkAt = (x: number) =>
      asideRect && x < asideRect.right ? lightInk : darkInk;

    type Pt = { x: number; y: number };
    const quad = (a: Pt, c: Pt, b: Pt, steps: number): Pt[] => {
      const out: Pt[] = [];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const mt = 1 - t;
        out.push({
          x: mt * mt * a.x + 2 * mt * t * c.x + t * t * b.x,
          y: mt * mt * a.y + 2 * mt * t * c.y + t * t * b.y,
        });
      }
      return out;
    };

    const corridor = (startX: number): Pt[] => {
      const sx = laneX >= startX ? 1 : -1; // out toward the card edge
      const ex = exitX <= laneX ? -1 : 1; // along under the card, off screen
      const c1 = { x: laneX, y: startY };
      const c2 = { x: laneX, y: laneY };
      const pts: Pt[] = [{ x: startX, y: startY }];
      pts.push({ x: c1.x - sx * R, y: c1.y });
      pts.push(
        ...quad(
          { x: c1.x - sx * R, y: c1.y },
          c1,
          { x: c1.x, y: c1.y + R },
          10,
        ),
      );
      pts.push({ x: c2.x, y: c2.y - R });
      pts.push(
        ...quad(
          { x: c2.x, y: c2.y - R },
          c2,
          { x: c2.x + ex * R, y: c2.y },
          10,
        ),
      );
      pts.push({ x: exitX, y: laneY });
      return pts;
    };

    let endAt = 0;
    dots.forEach((dot, j) => {
      // Dot 0 sits at the left of the field and the last dot at the right, so
      // the right-hand dot leads and the queue leaves one after another.
      const startX = isRtl
        ? rect.right - padStart - advance * (j + 1)
        : rect.left + padStart + advance * j;
      const delay = (isRtl ? j : n - 1 - j) * STEP;
      const pts = corridor(startX);
      dot.style.left = `${startX}px`;
      dot.style.top = `${startY - dot.offsetHeight / 2}px`;
      dot.style.color = inkAt(startX);

      // Walk the corridor at a constant speed: sample by arc length so the
      // speed, and with it the gap to the dot in front, never changes.
      const lens: number[] = [0];
      for (let k = 1; k < pts.length; k++) {
        const dx = pts[k].x - pts[k - 1].x;
        const dy = pts[k].y - pts[k - 1].y;
        lens.push(lens[k - 1] + Math.hypot(dx, dy));
      }
      const total = lens[lens.length - 1] || 1;
      const frames: Keyframe[] = [];
      const K = Math.min(220, Math.max(60, Math.round(total / 6)));
      let seg = 1;
      for (let k = 0; k <= K; k++) {
        const want = (total * k) / K;
        while (seg < lens.length - 1 && lens[seg] < want) seg++;
        const span = lens[seg] - lens[seg - 1] || 1;
        const t = Math.min(1, Math.max(0, (want - lens[seg - 1]) / span));
        const x = pts[seg - 1].x + (pts[seg].x - pts[seg - 1].x) * t;
        const y = pts[seg - 1].y + (pts[seg].y - pts[seg - 1].y) * t;
        frames.push({
          transform: `translate(${x - startX}px, ${y - startY}px)`,
          color: inkAt(x),
        });
      }
      const duration = total / SPEED;
      dot.animate(frames, {
        duration,
        delay,
        easing: "linear",
        fill: "forwards",
      });
      endAt = Math.max(endAt, delay + duration);
    });

    const timer = window.setTimeout(() => setDrop(null), endAt + 80);
    return () => window.clearTimeout(timer);
  }, [drop]);

  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: "", password: "" },
  });

  // Prefill saved username if Remember Me was previously checked
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem("saved_login_username");
      if (savedUser) {
        form.setValue("username", savedUser);
        setKeepLoggedIn(true);
      }
    } catch {}
  }, [form]);

  const loginMutation = useLogin({
    mutation: {
      onSuccess: (data: any, variables: any) => {
        if (data?.twoFactorRequired) {
          setLockoutMsg(null);
          setRemainingAttempts(null);
          setMfaCode("");
          setMfaStep({ variables });
          return;
        }
        completeLogin(data, variables);
      },
      onError: (error: any) => onLoginError(error),
    },
  });

  function completeLogin(data: any, variables: any) {
    setLockoutMsg(null);
    setRemainingAttempts(null);
    // Cookie-only sign-in: clear anything older versions kept in storage.
    storeToken(null, keepLoggedIn);

    const submittedUser =
      variables?.data?.username || form.getValues("username");
    const submittedPass =
      variables?.data?.password || form.getValues("password");

    // Save or clear remembered username
    try {
      if (keepLoggedIn && submittedUser) {
        localStorage.setItem("saved_login_username", submittedUser);
      } else {
        localStorage.removeItem("saved_login_username");
      }
    } catch {}

    // Prompt browser password manager / Credential Management API to store credentials upon SUCCESS
    if (
      typeof window !== "undefined" &&
      "credentials" in navigator &&
      (window as any).PasswordCredential &&
      submittedUser &&
      submittedPass
    ) {
      try {
        const cred = new (window as any).PasswordCredential({
          id: submittedUser,
          password: submittedPass,
          name: submittedUser,
        });
        navigator.credentials.store(cred).catch(() => {});
      } catch {}
    }

    if (data?.user) {
      queryClient.setQueryData(getGetMeQueryKey(), data.user);
    }
    toast.success(isAr ? "تم تسجيل الدخول بنجاح" : "Logged in successfully");
    setLocation("/dashboard");
  }

  function onLoginError(error: any) {
    // ApiError stores parsed body in error.data, not error.response.data
    const errBody = error?.data ?? error?.response?.data;
    const code = errBody?.code;
    const errMsg = errBody?.error || errBody?.message || "";

    if (code === "ACCOUNT_LOCKED") {
      const mins = errBody?.retryAfterMinutes ?? 15;
      setLockoutMsg({
        message: isAr
          ? `الحساب مقفل. حاول مرة أخرى بعد ${mins} دقيقة`
          : `Account locked. Try again in ${mins} minute${mins > 1 ? "s" : ""}`,
        retryAfter: mins,
      });
      setRemainingAttempts(null);
    } else if (code === "INVALID_CREDENTIALS") {
      // The server no longer says how many attempts are left: that told
      // anyone whether a username exists.
      setLockoutMsg(null);
      setRemainingAttempts(null);
      setLoginError(null);
      setPasswordError(
        isAr
          ? "كلمة المرور غير صحيحة. حاول مرة أخرى."
          : "Wrong password. Try again.",
      );
      // Drop the rejected password and put the caret back in the empty field
      // so the next attempt can start typing straight away.
      const rejected = form.getValues("password") ?? "";
      form.setValue("password", "");
      setShowPassword(false);
      if (rejected.length > 0) {
        const reduceMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduceMotion) {
          setDrop({ count: Math.min(rejected.length, 32), id: Date.now() });
        }
      }
      requestAnimationFrame(() => form.setFocus("password"));
    } else {
      setLockoutMsg(null);
      setRemainingAttempts(null);
      setLoginError(
        errMsg ||
          (isAr
            ? "بيانات الاعتماد غير صحيحة، يرجى المحاولة مرة أخرى."
            : "Invalid credentials, please try again."),
      );
    }
  }

  const verifyMfa = async () => {
    if (!mfaStep || mfaCode.trim().length < 6) return;
    setMfaBusy(true);
    try {
      const data = await customFetch<any>("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      setMfaStep(null);
      completeLogin(data, mfaStep.variables);
    } catch (error: any) {
      const body = error?.data ?? {};
      if (body.code === "TWO_FACTOR_INVALID") {
        setMfaCode("");
        toast.error(isAr ? "الكود غير صحيح" : "Wrong code", {
          description:
            body.attemptsLeft != null
              ? isAr
                ? `باقي ${body.attemptsLeft} محاولات`
                : `${body.attemptsLeft} attempts left`
              : undefined,
        });
      } else {
        // Expired, too many tries or account locked: start again.
        setMfaStep(null);
        onLoginError(error);
      }
    } finally {
      setMfaBusy(false);
    }
  };

  const onSubmit = (values: z.infer<typeof loginSchema>) => {
    setLoginError(null);
    setPasswordError(null);
    loginMutation.mutate({ data: values });
  };

  const serif =
    "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif";
  const supportEmail = "bedopss.app@gmail.com";

  const highlights = isAr
    ? [
        "التسكين والإشغال لحظة بلحظة",
        "الصيانة والنظافة من طلب واحد إلى إغلاقه",
        "تقارير موحدة لكل العقارات",
      ]
    : [
        "Assignments and occupancy, live",
        "Maintenance and housekeeping, request to close",
        "One set of reports across every property",
      ];

  const fieldClass =
    "h-[50px] rounded-[10px] border-[#DDD6C8] bg-white text-[15.5px] text-foreground placeholder:text-[#9AA5B1] focus-visible:border-sidebar focus-visible:ring-gold/30";

  return (
    <div
      className="light-scope flex min-h-[100dvh] flex-col bg-[#F6F3ED] selection:bg-primary/20 lg:flex-row"
      dir={dir}
    >
      {/* ---------- brand panel (desktop) ---------- */}
      <aside
        data-login-aside
        className="relative hidden w-[46%] max-w-[760px] flex-col overflow-hidden text-white lg:flex"
        style={{
          backgroundImage:
            "radial-gradient(120% 78% at 6% 108%, rgba(224,192,112,0.20) 0%, rgba(224,192,112,0) 58%), radial-gradient(90% 70% at 94% -12%, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0) 62%), linear-gradient(158deg, #14385A 0%, #0F2A44 44%, #071829 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
            backgroundSize: "78px 100%",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 w-px"
          style={{
            insetInlineEnd: 0,
            backgroundImage:
              "linear-gradient(180deg, rgba(224,192,112,0) 0%, rgba(224,192,112,0.5) 28%, rgba(224,192,112,0.12) 72%, rgba(224,192,112,0) 100%)",
          }}
        />

        <div className="relative z-10 flex h-full flex-col justify-between px-14 pb-10 pt-14 xl:px-16">
          <div className="flex items-center gap-4">
            <img
              src="/brand/bedops-mark-ivory.svg"
              alt=""
              aria-hidden="true"
              className="h-[52px] w-[52px] shrink-0"
            />
            <div>
              <span
                className="block font-bold leading-none"
                style={{
                  fontFamily: serif,
                  fontSize: 40,
                  letterSpacing: "-0.03em",
                }}
                dir="ltr"
              >
                Bed<span className="text-[#E0C070]">Ops</span>
              </span>
              <span
                className="mt-2 block font-semibold uppercase text-[#E0C070]/90"
                style={{
                  fontSize: isAr ? 13 : 10.5,
                  letterSpacing: isAr ? 0 : "0.24em",
                }}
              >
                {isAr ? "إدارة الإقامة" : "Accommodation Management"}
              </span>
            </div>
          </div>

          <div>
            <h1
              className="max-w-[16ch] text-white"
              style={{
                fontFamily: isAr ? "inherit" : serif,
                fontSize: isAr ? 42 : 46,
                fontWeight: isAr ? 700 : 500,
                lineHeight: isAr ? 1.35 : 1.12,
                letterSpacing: isAr ? 0 : "-0.02em",
              }}
            >
              {isAr
                ? "كل عقاراتك، في شاشة واحدة."
                : "Every property, one calm screen."}
            </h1>
            <p className="mt-5 max-w-[40ch] text-[16px] leading-[1.75] text-white/70">
              {isAr
                ? "منصة لإدارة السكن: التسكين والإشغال والصيانة والتقارير، بدون جداول متفرقة."
                : "Run assignments, occupancy, maintenance and reporting from one place, without the scattered spreadsheets."}
            </p>
            <ul className="mt-8 space-y-3.5">
              {highlights.map((item) => (
                <li
                  key={item}
                  className="flex items-center gap-3 text-[14.5px] text-white/85"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E0C070]/50 bg-[#E0C070]/10">
                    <Check className="h-3.5 w-3.5 text-[#E0C070]" />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[12.5px] text-white/45">
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </div>
      </aside>

      {/* ---------- mobile header ---------- */}
      <header className="flex items-center justify-between gap-3 px-5 pb-1 pt-5 sm:px-8 lg:hidden">
        <div className="flex items-center gap-3">
          <img
            src="/brand/bedops-mark-navy.svg"
            alt=""
            aria-hidden="true"
            className="h-10 w-10 shrink-0"
          />
          <div>
            <p
              className="font-bold leading-none text-foreground"
              style={{
                fontFamily: serif,
                fontSize: 26,
                letterSpacing: "-0.03em",
              }}
              dir="ltr"
            >
              Bed<span className="text-[#A98E4F]">Ops</span>
            </p>
            <p
              className="mt-1 font-semibold uppercase text-[#6C7887]"
              style={{
                fontSize: isAr ? 11 : 9.5,
                letterSpacing: isAr ? 0 : "0.2em",
              }}
            >
              {isAr ? "إدارة الإقامة" : "Accommodation Management"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setLanguage(isAr ? "en" : "ar")}
          aria-label={isAr ? "Switch to English" : "التبديل إلى العربية"}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#DDD6C8] bg-white px-4 text-[13px] font-semibold text-[#3C4A5A]"
        >
          <Globe className="h-4 w-4 text-[#A98E4F]" />
          {isAr ? "English" : "العربية"}
        </button>
      </header>

      {/* ---------- form side ---------- */}
      <main
        className="relative flex flex-1 flex-col"
        style={{
          background:
            "radial-gradient(85% 55% at 50% 0%, #FFFFFF 0%, #F6F3ED 72%)",
        }}
      >
        <div className="hidden justify-end px-10 pt-8 lg:flex">
          <button
            type="button"
            onClick={() => setLanguage(isAr ? "en" : "ar")}
            aria-label={isAr ? "Switch to English" : "التبديل إلى العربية"}
            className="inline-flex h-[38px] items-center gap-2 rounded-full border border-[#E5DFD3] bg-white/80 px-4 text-[13px] font-semibold text-[#3C4A5A] transition-colors hover:border-[#C9BFAA] hover:bg-white"
          >
            <Globe className="h-4 w-4 text-[#A98E4F]" />
            {isAr ? "English" : "العربية"}
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 py-6 sm:px-8 lg:px-12">
          <div className="w-full max-w-[420px]">
            <p className="mb-5 px-1 text-[15px] leading-[1.7] text-[#55636F] lg:hidden">
              {isAr
                ? "كل عقاراتك، في شاشة واحدة: التسكين والصيانة والتقارير."
                : "Every property, one calm screen: assignments, maintenance and reports."}
            </p>

            <div
              className="animate-in fade-in rounded-[18px] border border-[#EAE4D8] bg-white px-6 pb-6 pt-7 duration-500 sm:px-8 sm:pb-8 sm:pt-9"
              data-login-card
              style={{
                boxShadow:
                  "0 28px 64px -34px rgba(15,42,68,0.40), 0 2px 6px -3px rgba(15,42,68,0.08)",
              }}
            >
              <h2
                className="text-foreground"
                style={{
                  fontFamily: isAr ? "inherit" : serif,
                  fontSize: isAr ? 26 : 30,
                  fontWeight: isAr ? 700 : 500,
                  letterSpacing: isAr ? 0 : "-0.012em",
                  lineHeight: 1.25,
                }}
              >
                {isAr ? "تسجيل الدخول" : "Sign in"}
              </h2>
              <p className="mb-6 mt-2 text-[14.5px] leading-[1.6] text-[#6C7887]">
                {isAr
                  ? "ادخل بحسابك للوصول إلى لوحة التحكم."
                  : "Use your account to open your dashboard."}
              </p>

              <div aria-live="polite">
                {logoutMsg && (
                  <Alert
                    variant="destructive"
                    className="mb-4 flex items-start gap-2 rounded-[10px]"
                  >
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <AlertDescription>{logoutMsg}</AlertDescription>
                  </Alert>
                )}

                {lockoutMsg && (
                  <Alert
                    variant="destructive"
                    className="mb-4 rounded-[10px] border-red-300 bg-red-50"
                  >
                    <AlertDescription className="text-sm font-medium">
                      {lockoutMsg.message}
                    </AlertDescription>
                  </Alert>
                )}

                {loginError && !lockoutMsg && (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-3 text-[13.5px] leading-[1.6] text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>{loginError}</span>
                  </div>
                )}

                {remainingAttempts && (
                  <Alert className="mb-4 rounded-[10px] border-amber-300 bg-amber-50 text-amber-800">
                    <AlertDescription className="text-sm font-medium">
                      {isAr
                        ? `متبقي ${remainingAttempts.count} من أصل ${remainingAttempts.max} محاولات قبل قفل الحساب`
                        : `${remainingAttempts.count} of ${remainingAttempts.max} attempts remaining before account lockout`}
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              {mfaStep ? (
                <div className="space-y-5">
                  <div className="flex items-start gap-3 rounded-[10px] border border-[#E5DFD3] bg-[#F8F5EF] p-4">
                    <ShieldCheck className="h-6 w-6 shrink-0 text-foreground" />
                    <div className="text-sm">
                      <div className="font-bold text-foreground">
                        {isAr ? "التحقق بخطوتين" : "Two-step verification"}
                      </div>
                      <div className="mt-1 leading-[1.7] text-[#6C7887]">
                        {isAr
                          ? "اكتب الكود المكوّن من 6 أرقام من تطبيق المصادقة على موبايلك. لو الموبايل مش معاك اكتب كود من أكواد الاسترجاع."
                          : "Enter the 6-digit code from the authenticator app on your phone. Without your phone, enter one of your recovery codes."}
                      </div>
                    </div>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      verifyMfa();
                    }}
                    className="space-y-4"
                  >
                    <Input
                      autoFocus
                      dir="ltr"
                      inputMode="text"
                      autoComplete="one-time-code"
                      maxLength={20}
                      placeholder="123456"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      className="h-12 rounded-[10px] border-[#E5DFD3] bg-white text-center font-mono text-xl tracking-[0.4em] focus-visible:border-sidebar focus-visible:ring-gold/30"
                      aria-label={isAr ? "كود التحقق" : "Verification code"}
                    />
                    <Button
                      type="submit"
                      className="h-[50px] w-full rounded-[10px] bg-sidebar text-[15.5px] font-semibold text-white hover:bg-[#0B2137]"
                      disabled={mfaBusy || mfaCode.trim().length < 6}
                    >
                      {mfaBusy ? <Loader /> : isAr ? "تأكيد" : "Verify"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full text-[#3C4A5A] hover:bg-[#F4F1EA] hover:text-foreground"
                      onClick={() => setMfaStep(null)}
                    >
                      {isAr ? "رجوع" : "Back"}
                    </Button>
                  </form>
                </div>
              ) : (
                <Form {...form}>
                  <form
                    method="post"
                    autoComplete="on"
                    onSubmit={form.handleSubmit(onSubmit)}
                    className="space-y-4"
                    noValidate
                  >
                    <FormField
                      control={form.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="mb-2 text-[13.5px] font-semibold text-[#2F3E4E]">
                            {isAr ? "اسم المستخدم" : "Username"}
                          </FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              id="username"
                              name="username"
                              type="text"
                              placeholder={
                                isAr
                                  ? "أدخل اسم المستخدم"
                                  : "Enter your username"
                              }
                              autoComplete="username"
                              autoFocus
                              spellCheck={false}
                              autoCapitalize="none"
                              autoCorrect="off"
                              disabled={loginMutation.isPending}
                              className={`${fieldClass} px-3.5`}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <div className="mb-2 flex items-baseline justify-between gap-3">
                            <FormLabel className="text-[13.5px] font-semibold text-[#2F3E4E]">
                              {isAr ? "كلمة المرور" : "Password"}
                            </FormLabel>
                            <button
                              type="button"
                              onClick={() => setForgotPasswordOpen(true)}
                              className="text-[13px] font-semibold text-foreground underline decoration-[#A98E4F]/50 underline-offset-4 transition-colors hover:text-[#8A7138]"
                            >
                              {isAr ? "نسيت كلمة المرور؟" : "Forgot password?"}
                            </button>
                          </div>
                          <FormControl>
                            <div className="relative">
                              <KeyRound className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#97A3B0]" />
                              <Input
                                {...field}
                                id="password"
                                name="password"
                                type={showPassword ? "text" : "password"}
                                placeholder={passwordError ? "" : "••••••••"}
                                autoComplete="current-password"
                                disabled={loginMutation.isPending}
                                aria-invalid={passwordError ? true : undefined}
                                aria-describedby={
                                  passwordError ? "password-error" : undefined
                                }
                                onChange={(e) => {
                                  field.onChange(e);
                                  if (passwordError) setPasswordError(null);
                                }}
                                className={`${fieldClass} ps-10 pe-11${
                                  passwordError
                                    ? " border-red-400 focus-visible:border-red-500 focus-visible:ring-red-200/60"
                                    : ""
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#7A8794] transition-colors hover:bg-[#F4F1EA] hover:text-foreground"
                                tabIndex={-1}
                                aria-label={
                                  showPassword
                                    ? isAr
                                      ? "إخفاء كلمة المرور"
                                      : "Hide password"
                                    : isAr
                                      ? "إظهار كلمة المرور"
                                      : "Show password"
                                }
                              >
                                {showPassword ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </FormControl>
                          <FormMessage />
                          <p
                            id="password-error"
                            role="alert"
                            aria-live="assertive"
                            className={`flex items-start gap-1.5 overflow-hidden text-[13px] font-medium leading-[1.5] text-red-700 transition-all duration-200 ${
                              passwordError
                                ? "mt-2 max-h-16 opacity-100"
                                : "mt-0 max-h-0 opacity-0"
                            }`}
                          >
                            {passwordError && (
                              <>
                                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>{passwordError}</span>
                              </>
                            )}
                          </p>
                        </FormItem>
                      )}
                    />

                    <label
                      htmlFor="keep-logged"
                      className="group flex cursor-pointer items-center gap-2.5 py-1"
                    >
                      <Checkbox
                        checked={keepLoggedIn}
                        onCheckedChange={(v) => setKeepLoggedIn(!!v)}
                        id="keep-logged"
                        className="h-[18px] w-[18px] rounded-[5px] border-[#C9C1B1] data-[state=checked]:border-sidebar data-[state=checked]:bg-sidebar"
                      />
                      <span className="select-none text-[14px] font-medium text-[#55636F] transition-colors group-hover:text-foreground">
                        {isAr
                          ? "تذكرني على هذا الجهاز"
                          : "Remember me on this device"}
                      </span>
                    </label>

                    <Button
                      type="submit"
                      aria-busy={loginMutation.isPending}
                      className="h-[52px] w-full rounded-[10px] bg-sidebar text-[16px] font-semibold text-white shadow-[0_12px_26px_-14px_rgba(15,42,68,0.65)] transition-colors hover:bg-[#0B2137] disabled:opacity-80"
                      disabled={loginMutation.isPending}
                    >
                      {loginMutation.isPending ? (
                        <span
                          className="flex items-center gap-2"
                          aria-live="polite"
                        >
                          <Loader className="h-4 w-4" />
                          {isAr ? "جاري الدخول..." : "Signing in..."}
                        </span>
                      ) : isAr ? (
                        "تسجيل الدخول"
                      ) : (
                        "Sign in"
                      )}
                    </Button>
                  </form>
                </Form>
              )}

              <p className="mt-6 border-t border-[#EFEAE0] pt-5 text-center text-[13px] leading-[1.7] text-[#7B8793]">
                {isAr
                  ? "محتاج حساب؟ كلّم مسؤول BedOps."
                  : "Need an account? Contact your BedOps administrator."}
              </p>
            </div>
          </div>
        </div>

        <footer className="px-5 pb-6 pt-2 text-center text-[12.5px] leading-[1.8] text-[#7B8793] sm:px-8">
          <p>
            {isAr ? "تحتاج مساعدة؟ راسل الدعم: " : "Need help? Email support: "}
            <a
              href={`mailto:${supportEmail}`}
              dir="ltr"
              className="font-semibold text-foreground underline decoration-[#A98E4F]/50 underline-offset-4 hover:text-[#8A7138]"
            >
              {supportEmail}
            </a>
          </p>
          <p className="mt-2">
            <Link
              href="/privacy"
              className="font-semibold text-foreground underline decoration-[#A98E4F]/50 underline-offset-4 hover:text-[#8A7138]"
            >
              {isAr ? "سياسة الخصوصية" : "Privacy policy"}
            </Link>
          </p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-[#97A3B0]">
            <Lock className="h-3 w-3" />
            {isAr ? "اتصال مشفّر" : "Encrypted connection"}
            <span aria-hidden="true">·</span>
            &copy; {new Date().getFullYear()} BedOps
          </p>
        </footer>
      </main>

      {drop && (
        <div
          ref={dropRef}
          aria-hidden="true"
          data-testid="password-drop"
          className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
        >
          {Array.from({ length: drop.count }).map((_, i) => (
            <span
              key={`${drop.id}-${i}`}
              className="absolute inline-block text-[15.5px] leading-none"
              style={{ color: "#0F2A44" }}
            >
              •
            </span>
          ))}
        </div>
      )}

      <ForgotPasswordModal
        open={forgotPasswordOpen}
        onOpenChange={setForgotPasswordOpen}
        onSuccess={(username) => {
          if (username) {
            form.setValue("username", username);
            setTimeout(() => {
              form.setFocus("password");
            }, 100);
          }
        }}
      />
    </div>
  );
}
