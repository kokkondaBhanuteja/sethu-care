import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, IconChip, type IconChipProps } from "@sethu/ui-web";

export interface CustomerSectionProps {
  /** A lucide glyph, passed raw into the IconChip slot. */
  icon: ReactNode;
  accent?: IconChipProps["accent"];
  title: string;
  /** Right-aligned per-card controls (e.g. an "Add note" button). */
  actions?: ReactNode;
  children: ReactNode;
}

/** The white icon-headed Card every profile section shares, so the record reads as one object. */
export function CustomerSection({
  icon,
  accent = "blue",
  title,
  actions,
  children,
}: CustomerSectionProps) {
  return (
    <Card>
      <CardHeader
        icon={
          <IconChip accent={accent} look="soft">
            {icon}
          </IconChip>
        }
        actions={actions}
      >
        <h2 className="text-base font-semibold text-ink">{title}</h2>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
