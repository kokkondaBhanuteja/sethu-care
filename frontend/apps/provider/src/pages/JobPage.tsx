import { useNavigate, useParams } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { JobScreen } from "../features/job/JobScreen";
import { PROVIDER_ROUTES } from "../routes/routes.constants";

/**
 * Route target for `PROVIDER_ROUTES.jobPattern` (`/jobs/:bookingId`) — the session-authenticated job
 * screen a technician reaches by tapping a row on Today.
 *
 * THIS is the route component that "knows which route it is" (see `features/job/JobScreen.tsx`'s
 * `JobScreenCredential` comment): it reads `bookingId` from its OWN `useParams()` — the param for
 * the route it is mounted on — and hands `JobScreen` an explicit `{ mode: "session", bookingId }`
 * credential. Nothing here (or in `JobScreen`, or in `features/job/job.api.ts`) reads `location` to
 * decide anything; `JobScreen` never even sees the URL, only the credential this page built from it.
 *
 * Composes here rather than inside `features/job/` because `features/` may not import a sibling
 * feature, and `JobScreen` itself must stay usable from the break-glass route too, which has no
 * session and no `MobileShell` chrome to share with this one (`App.tsx`'s own break-glass route
 * element supplies a bare `<main>` instead — see that file). The back button is the one piece of
 * chrome the break-glass route has no use for either: there is nowhere to go back to from an SMS
 * link, but a technician who opened this from Today always has Today to return to.
 */
export function JobPage() {
  const { t } = useTranslation("provider");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const { bookingId } = useParams<{ bookingId: string }>();

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("job.title")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => navigate(PROVIDER_ROUTES.today)}
        />
      }
    >
      <JobScreen credential={{ mode: "session", bookingId: bookingId ?? "" }} />
    </MobileShell>
  );
}
