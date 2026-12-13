import React from "react";
import { useLanguage } from "@/context/LanguageContext";
import { motion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { STATE_TONES, readinessState } from "@/lib/state-colors";

interface ReadinessTrackerProps {
  totalRooms: number;
  available: number;
  occupied: number;
  dirty: number;
  maintenance: number;
  cleanRate?: number;
}

export function ReadinessTrackerBar({
  totalRooms = 0,
  available = 0,
  occupied = 0,
  dirty = 0,
  maintenance = 0,
  cleanRate,
}: ReadinessTrackerProps) {
  const { language } = useLanguage();
  const ar = language === "ar";

  const total = Math.max(1, totalRooms);
  const pAvail = (available / total) * 100;
  const pOcc = (occupied / total) * 100;
  const pDirty = (dirty / total) * 100;
  const pMaint = (maintenance / total) * 100;

  const rate = cleanRate !== undefined ? cleanRate : Math.round(pAvail);

  // The pill takes its colour from the value it shows, never from the panel
  // chrome: green only when the rooms really are ready.
  const rateTone = STATE_TONES[readinessState(rate)];

  const segments = [
    {
      key: "ready",
      value: available,
      pct: pAvail,
      label: ar ? "جاهزة للتسكين" : "Ready",
      tone: STATE_TONES.ready,
    },
    {
      key: "occupied",
      value: occupied,
      pct: pOcc,
      label: ar ? "مشغولة" : "Occupied",
      tone: STATE_TONES.occupied,
    },
    {
      key: "needsWork",
      value: dirty,
      pct: pDirty,
      label: ar ? "تحتاج نظافة" : "Need Cleaning",
      tone: STATE_TONES.needsWork,
    },
    {
      key: "blocked",
      value: maintenance,
      pct: pMaint,
      label: ar ? "تحت الصيانة" : "In Maintenance",
      tone: STATE_TONES.blocked,
    },
  ];

  return (
    <div className="p-4 rounded-2xl bg-card/90 border border-border/60 shadow-xs space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <div className={cn("p-1.5 rounded-lg", rateTone.soft, rateTone.text)}>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-foreground">
              {ar ? "مؤشر جاهزية الغرف اللحظي" : "Live Room Readiness Tracker"}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {ar
                ? "متابعة فورية لحالة جميع الغرف في السكن"
                : "Real-time readiness and turnover status"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {ar ? "نسبة الجاهزية:" : "Readiness Rate:"}
          </span>
          <span
            className={cn(
              "text-xs sm:text-sm font-bold font-mono px-2 py-0.5 rounded-full border",
              rateTone.chip,
            )}
          >
            {rate}% {ar ? "جاهز للتسكين" : "Ready"}
          </span>
        </div>
      </div>

      {/* Multi-segment Tracker Progress Bar */}
      <div className="h-3 w-full rounded-full bg-muted/50 overflow-hidden flex shadow-inner">
        {segments.map((segment, index) =>
          segment.value > 0 ? (
            <motion.div
              key={segment.key}
              initial={{ width: 0 }}
              animate={{ width: `${segment.pct}%` }}
              transition={{ duration: 0.8, delay: index * 0.1 }}
              className={cn(
                "h-full hover:brightness-110 transition-all cursor-pointer",
                segment.tone.bar,
              )}
              title={`${segment.label}: ${segment.value}`}
            />
          ) : null,
        )}
      </div>

      {/* Tracker Segment Pills */}
      <div className="flex items-center justify-between text-xs text-muted-foreground flex-wrap gap-2 pt-1">
        {segments.map((segment) => (
          <div key={segment.key} className="flex items-center gap-1.5">
            <span
              className={cn(
                "w-2.5 h-2.5 rounded-full inline-block",
                segment.tone.dot,
              )}
            />
            <span className="font-medium text-foreground">{segment.value}</span>{" "}
            <span>{segment.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
