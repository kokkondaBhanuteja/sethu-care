import { useState } from "react";
import { currentPlatform, useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { APP_BUILD } from "../../lib/env";
import { signOutAndUnregisterDevice } from "../../lib/signOut";
import { useSubscription } from "../../queries/useSubscription";
import { AccountBody } from "./AccountBody";
import { LanguageSheet } from "./LanguageSheet";
import { useLanguage } from "./useLanguage";

/**
 * The account tab: the data-owning half.
 *
 * It reads the stores and hands plain values to AccountBody, which is what Storybook reviews. The
 * split is deliberate — a story of this component could only be driven by faking the session store,
 * and a fake store is a mock with a different name.
 */
export function AccountScreen() {
  const { t } = useTranslation("account");
  const user = useSession((state) => state.user);
  const status = useSession((state) => state.status);
  const { current, change } = useLanguage();
  const [languageOpen, setLanguageOpen] = useState(false);
  // Disabled while anonymous: `/me/subscription` needs a session, and there is nothing to show
  // before one exists anyway — see useSubscription's own doc comment.
  const membership = useSubscription(status === "authenticated");

  return (
    <MobileShell
      appBar={
        <AppBar title={t("account.title")} actions={<DesktopNav className="hidden md:flex" />} />
      }
      platform={currentPlatform()}
      tabBar={<TabBar />}
    >
      <AccountBody
        name={user?.name ?? null}
        language={current}
        onOpenLanguage={() => setLanguageOpen(true)}
        // No session, no sign-out affordance. The language row still works, which is the point of
        // reaching this tab while anonymous: choosing a language must not require an account.
        //
        // signOutAndUnregisterDevice, not useSession's signOut directly: it unregisters this
        // device's push token BEFORE clearing the session, so a shared/returned handset does not go
        // on receiving a former customer's booking notifications. See src/lib/signOut.ts.
        onSignOut={status === "authenticated" ? () => void signOutAndUnregisterDevice() : undefined}
        membership={membership}
        versionLabel={APP_BUILD.label}
      />
      <LanguageSheet
        open={languageOpen}
        onOpenChange={setLanguageOpen}
        current={current}
        onSelect={change}
      />
    </MobileShell>
  );
}
