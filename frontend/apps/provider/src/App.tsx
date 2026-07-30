import { Route, Routes } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { JobScreen } from "./features/job/JobScreen";
import { JOB_PATH_PREFIX } from "./lib/jobToken";

/**
 * Two routes, and no navigation between them.
 *
 * Slice 1's technician app IS the job page: no tabs, no account, no menu. The tabbed shell that used to be
 * here was a placeholder for the full provider app, which is slice 2 — leaving it would advertise
 * Earnings and Account screens that do not exist.
 *
 * Everything not `/j/:token` falls to the same "this link is not valid" screen, deliberately without
 * distinguishing a malformed link from a missing one.
 */
export default function App() {
  return (
    <Routes>
      <Route path={`${JOB_PATH_PREFIX}:token`} element={<JobScreen />} />
      <Route path="*" element={<InvalidLink />} />
    </Routes>
  );
}

function InvalidLink() {
  const { t } = useTranslation("jobs");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-canvas p-6 text-center">
      <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
      <p className="max-w-xs text-sm text-muted">{t("photos.notConfigured")}</p>
    </main>
  );
}
