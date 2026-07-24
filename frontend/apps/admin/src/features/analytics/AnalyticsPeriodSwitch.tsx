import { useTranslation } from "@sethu/i18n";

import { Segmented } from "../../components/ui/Segmented";
import { PERIOD_LABEL_KEYS } from "./analytics.constants";
import { ANALYTICS_PERIODS, type AnalyticsPeriod } from "./analytics.types";

export interface AnalyticsPeriodSwitchProps {
  value: AnalyticsPeriod;
  onChange: (period: AnalyticsPeriod) => void;
}

/** Today / Week / Month — the only windows this screen offers (§6.28: no custom ranges on a phone). */
export function AnalyticsPeriodSwitch({ value, onChange }: AnalyticsPeriodSwitchProps) {
  const { t } = useTranslation("adminAnalytics");

  return (
    <Segmented<AnalyticsPeriod>
      label={t("period.label")}
      value={value}
      onValueChange={onChange}
      options={[
        { value: ANALYTICS_PERIODS.today, label: t(PERIOD_LABEL_KEYS[ANALYTICS_PERIODS.today]) },
        { value: ANALYTICS_PERIODS.week, label: t(PERIOD_LABEL_KEYS[ANALYTICS_PERIODS.week]) },
        { value: ANALYTICS_PERIODS.month, label: t(PERIOD_LABEL_KEYS[ANALYTICS_PERIODS.month]) },
      ]}
    />
  );
}
