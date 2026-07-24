import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, IconChip, type IconChipProps } from "@sethu/ui-web";

export interface AnalyticsCardProps {
  /** A lucide glyph, passed raw into the IconChip slot (the chip owns the geometry). */
  icon: ReactNode;
  accent: IconChipProps["accent"];
  title: string;
  children: ReactNode;
}

/**
 * The grouping surface the three breakdowns share: a white ui-web Card with a soft icon header and
 * one h2, so every breakdown reads the same — the same anatomy the dashboard's section cards use.
 */
export function AnalyticsCard({ icon, accent, title, children }: AnalyticsCardProps) {
  return (
    <Card>
      <CardHeader
        icon={
          <IconChip accent={accent} look="soft">
            {icon}
          </IconChip>
        }
      >
        <h2 className="text-base font-semibold text-ink">{title}</h2>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
