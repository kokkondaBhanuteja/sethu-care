import { useState } from "react";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../components/states/QueryBoundary";
import { AccountBody } from "../features/account/AccountBody";
import { AccountSkeleton } from "../features/account/AccountSkeleton";
import { LanguageSheet } from "../features/account/LanguageSheet";
import { useAccount } from "../features/account/useAccount";
import { useLanguage } from "../features/account/useLanguage";
import { useAvailability } from "../features/availability/useAvailability";
import { APP_BUILD } from "../lib/env";
import { signOutAndUnregisterDevice } from "../lib/signOut";

/**
 * The technician's own account: cash standing, the clearing log, language, sign out, build stamp.
 * Route target for `PROVIDER_ROUTES.account`.
 *
 * THIS is where `features/account/` and `features/availability/` meet — mirrors
 * `pages/TodayPage.tsx`'s composition of `features/today/` + `features/availability/` +
 * `features/push/`. `features/account/` itself imports none of the other two (no sibling-feature
 * imports — see its own CLAUDE.md); `standing` arrives here as a plain hook result and is threaded
 * down as a plain prop.
 *
 * No longer reads `features/auth/session.store.ts`'s `name`: that was only ever threaded through
 * for the self-deposit receiver-name suppression, which now happens server-side (see
 * `features/account/account.api.map.ts`'s `resolveReceiverName`) — this page has nothing left to do
 * with it.
 *
 * `useAvailability()` is called again here (Task 10's own comment on why this is not a second
 * network request — TanStack Query dedupes by query key) rather than reading `standing` off a prop
 * passed from elsewhere, for the same reason `AuthenticatedLayout` calls it again: a value threaded
 * through props would require every future consumer to remember to forward it.
 *
 * A cash-read failure never blocks sign-out, language, or the standing banner — only `CashCard`/
 * `ClearingLog`'s own content sits behind `QueryBoundary`, mirroring `TodayPage`'s "a failed
 * availability read never blanks the jobs list" split.
 */
export function AccountPage() {
  const { t } = useTranslation("provider");
  const availability = useAvailability();
  const account = useAccount();
  const { current, change } = useLanguage();
  const [languageOpen, setLanguageOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // No explicit navigate() after sign-out: clearing the session flips RequireSession's `status` to
  // "unauthenticated", and that guard (the parent of this route) redirects to sign-in on its own —
  // see routes/RequireSession.tsx. isSigningOut only guards against a double-tap firing the
  // best-effort device unregister twice.
  async function handleSignOut() {
    setIsSigningOut(true);
    await signOutAndUnregisterDevice();
  }

  return (
    <MobileShell appBar={<AppBar title={t("account.title")} />}>
      <QueryBoundary
        isLoading={account.isLoading}
        isError={account.isError}
        error={account.error}
        skeleton={<AccountSkeleton />}
        onRetry={account.refetch}
      >
        <AccountBody
          standing={availability.standing}
          cash={account.position}
          language={current}
          onOpenLanguage={() => setLanguageOpen(true)}
          onSignOut={() => void handleSignOut()}
          isSigningOut={isSigningOut}
          versionLabel={APP_BUILD.label}
        />
      </QueryBoundary>

      <LanguageSheet
        open={languageOpen}
        onOpenChange={setLanguageOpen}
        current={current}
        onSelect={change}
      />
    </MobileShell>
  );
}
