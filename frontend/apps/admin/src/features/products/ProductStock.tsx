import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Panel } from "../../components/ui/Panel";
import { Pill } from "../../components/ui/Pill";
import { TextArea } from "../../components/ui/form/TextArea";
import type { StockUnit } from "./products.types";

export interface ProductStockProps {
  units: readonly StockUnit[];
  isReceiving: boolean;
  onReceive: (serialNumbers: readonly string[]) => void;
}

/**
 * Receiving stock — adding serial-numbered units — and the resulting unit list. This is what makes
 * a product buyable once checkout ships (C2): availability is the count of these rows with no
 * `soldAt`, derived server-side, never a number this screen or any other writes directly.
 */
export function ProductStock({ units, isReceiving, onReceive }: ProductStockProps) {
  const { t } = useTranslation("adminProducts");
  const [serialsText, setSerialsText] = useState("");

  const serials = serialsText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (serials.length === 0) return;
    onReceive(serials);
    setSerialsText("");
  };

  return (
    <Panel title={t("stock.title")}>
      <form className="flex flex-col gap-s3" onSubmit={handleSubmit}>
        <TextArea
          label={t("stock.serialsLabel")}
          placeholder={t("stock.serialsPlaceholder")}
          value={serialsText}
          onChange={(event) => setSerialsText(event.target.value)}
          tall
        />
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="outline"
            size="section"
            isLoading={isReceiving}
            disabled={serials.length === 0}
          >
            {t("stock.receiveButton")}
          </Button>
        </div>
      </form>

      {units.length === 0 ? (
        <p className="text-caption text-text-2">{t("stock.empty")}</p>
      ) : (
        <ul className="mt-s3 flex flex-col gap-2">
          {units.map((unit) => (
            <li
              key={unit.id}
              className="flex items-center justify-between border-b border-border py-2 text-body last:border-b-0"
            >
              <span className="font-mono">{unit.serialNumber}</span>
              <Pill tone={unit.sold ? "neutral" : "success"}>
                {unit.sold ? t("stock.sold") : t("stock.available")}
              </Pill>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
