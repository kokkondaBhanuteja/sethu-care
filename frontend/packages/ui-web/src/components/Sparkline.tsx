import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/cn";

// A tiny trend line — the "which way is this metric moving?" glance, never a chart you read exact
// values off (that lives on desktop). An SVG polyline normalised into a fixed viewBox and stretched
// to the container; the stroke stays crisp via non-scaling-stroke. Tokens only: the line is
// currentColor, tinted by `tone`. Labelled as an image so assistive tech announces the metric it
// belongs to rather than a bare graphic.
const sparklineVariants = cva("block h-8 w-full", {
  variants: {
    tone: {
      brand: "text-primary",
      success: "text-success-fg",
      danger: "text-danger-fg",
      muted: "text-muted",
    },
  },
  defaultVariants: { tone: "brand" },
});

const VIEW_WIDTH = 100;
const VIEW_HEIGHT = 28;
const PADDING = 3;

export interface SparklineProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children">, VariantProps<typeof sparklineVariants> {
  /** The series, oldest → newest. Fewer than two points has no trend to draw, so it renders null. */
  values: readonly number[];
  /** Accessible name — apps localize (e.g. "Bookings, last 7 days"). */
  label: string;
}

export function Sparkline({ values, label, tone, className, ...props }: SparklineProps) {
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const stepX = (VIEW_WIDTH - PADDING * 2) / (values.length - 1);

  const points = values
    .map((value, index) => {
      const x = PADDING + index * stepX;
      const y = PADDING + (1 - (value - min) / span) * (VIEW_HEIGHT - PADDING * 2);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  return (
    <div
      role="img"
      aria-label={label}
      className={cn(sparklineVariants({ tone }), className)}
      {...props}
    >
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-hidden
      >
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

export { sparklineVariants };
