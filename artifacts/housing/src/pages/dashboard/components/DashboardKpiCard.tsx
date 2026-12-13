import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { NEUTRAL } from "@/lib/state-colors";

interface DashboardKpiCardProps {
  title: string;
  value: React.ReactNode;
  sub?: string;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
  /**
   * @deprecated colour is no longer decorative. Icon chips use the brand
   * neutral and only real states (see lib/state-colors) carry colour, so
   * these props are accepted for compatibility and ignored.
   */
  color?: string;
  /** @deprecated see `color`. */
  bg?: string;
  delta?: {
    value: string;
    isPositive?: boolean;
    isNeutral?: boolean;
    label?: string;
  };
  sparklineData?: number[];
  alert?: boolean;
  isLoading?: boolean;
  /** One card in the row carries the metric to act on: full-width, brand navy. */
  hero?: boolean;
}

function sparklinePoints(data: number[], width: number, height: number) {
  const minVal = Math.min(...data);
  const maxVal = Math.max(...data, minVal + 1);
  return data
    .map((val, i) => {
      const x = (i / (data.length - 1)) * width;
      const y =
        height - ((val - minVal) / (maxVal - minVal)) * (height - 6) - 3;
      return `${x},${y}`;
    })
    .join(" ");
}

function Sparkline({
  data,
  width,
  height,
  stroke,
  className,
}: {
  data: number[];
  width: number;
  height: number;
  stroke: string;
  className?: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("overflow-visible", className)}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={sparklinePoints(data, width, height)}
      />
    </svg>
  );
}

function DeltaBadge({
  delta,
  onNavy = false,
}: {
  delta: NonNullable<DashboardKpiCardProps["delta"]>;
  onNavy?: boolean;
}) {
  const Icon = delta.isNeutral
    ? Minus
    : delta.isPositive
      ? TrendingUp
      : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md",
        onNavy
          ? "bg-white/10 text-[#E3C77E]"
          : delta.isNeutral
            ? "bg-muted text-muted-foreground"
            : delta.isPositive
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "bg-rose-500/10 text-rose-600 dark:text-rose-400",
      )}
    >
      <Icon className="w-2.5 h-2.5" />
      {delta.value}
    </span>
  );
}

export function DashboardKpiCard({
  title,
  value,
  sub,
  icon: Icon,
  href,
  delta,
  sparklineData = [35, 42, 40, 48, 55, 52, 60],
  alert,
  isLoading,
  hero,
}: DashboardKpiCardProps) {
  if (isLoading) {
    return (
      <Card
        className={cn(
          "h-full flex flex-col justify-between border border-border/60 shadow-xs relative overflow-hidden",
          hero ? "bg-[#0F2A44]" : "bg-card/90",
        )}
      >
        <CardHeader className="flex flex-row items-center justify-between pb-2 relative z-10">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="w-7 h-7 rounded-lg" />
        </CardHeader>
        <CardContent className="flex-1 flex flex-col justify-end relative z-10 pt-1 space-y-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-3 w-32 max-w-full" />
        </CardContent>
      </Card>
    );
  }

  const showSparkline = sparklineData.length > 1;

  const heroCard = (
    <Card className="relative overflow-hidden border border-[#0F2A44] bg-[#0F2A44] text-white shadow-md hover:shadow-lg transition-shadow duration-200">
      <div className="absolute inset-x-0 top-0 h-0.5 bg-[#C9A24D]/80" />
      <CardContent className="p-4 sm:p-5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-white/10 text-[#E3C77E]">
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">
              {title}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-3 flex-wrap">
            <span className="text-4xl sm:text-5xl font-extrabold tracking-tight font-mono leading-none text-white">
              {value}
            </span>
            {delta && <DeltaBadge delta={delta} onNavy />}
          </div>
          {sub && (
            <p className="mt-2 text-xs text-white/60 leading-snug">{sub}</p>
          )}
        </div>
        {showSparkline && (
          <Sparkline
            data={sparklineData}
            width={132}
            height={40}
            stroke="#C9A24D"
            className="shrink-0 opacity-90 hidden xs:block"
          />
        )}
      </CardContent>
    </Card>
  );

  const standardCard = (
    <Card className="h-full flex flex-col justify-between bg-card/90 border border-border/60 shadow-xs hover:shadow-md hover:border-primary/40 transition-all duration-200 relative overflow-hidden group">
      <CardHeader className="flex flex-row items-center justify-between pb-1.5 gap-2">
        <CardTitle className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground leading-snug line-clamp-2">
          {title}
        </CardTitle>
        <span className={cn("p-1.5 rounded-lg shrink-0", NEUTRAL.chip)}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </CardHeader>

      <CardContent className="pt-0">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div
              className={cn(
                "text-2xl font-extrabold tracking-tight font-mono leading-none",
                alert
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-foreground",
              )}
            >
              {value}
            </div>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              {delta && <DeltaBadge delta={delta} />}
              {sub && (
                <span
                  className="text-[11px] text-muted-foreground leading-snug break-words"
                  title={sub}
                >
                  {sub}
                </span>
              )}
            </div>
          </div>

          {showSparkline && (
            <Sparkline
              data={sparklineData}
              width={52}
              height={20}
              stroke="#C9A24D"
              className="shrink-0 mb-1 opacity-60 group-hover:opacity-90 transition-opacity"
            />
          )}
        </div>
      </CardContent>
    </Card>
  );

  const cardContent = hero ? heroCard : standardCard;

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {cardContent}
      </Link>
    );
  }

  return <div className="h-full">{cardContent}</div>;
}
