import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { SupportedLanguage } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { activeMembership, lapsedMembership, longPlanNameMembership } from "./account.fixtures";
import { AccountBody } from "./AccountBody";
import { LanguageSheet } from "./LanguageSheet";

// The first real screen, and the one that proves the locale toolbar works — switch the toolbar to
// हिन्दी and every label here must change while the LANGUAGE NAMES stay in their own scripts.
const meta = {
  title: "Account/AccountBody",
  component: AccountBody,
  parameters: { layout: "centered" },
  args: {
    name: "Ravi Kumar",
    language: "en",
    onOpenLanguage: () => {},
    // null by default — every story below that is not specifically ABOUT the membership card
    // renders the ordinary, quiet, no-trace Account tab, exactly like every customer who has never
    // held a subscription sees today.
    membership: null,
    versionLabel: "v0.0.0 · Development",
  },
} satisfies Meta<typeof AccountBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={<AppBar title="Account" actions={<DesktopNav className="hidden md:flex" />} />}
      tabBar={<TabBar />}
    >
      {children}
    </MobileShell>
  );
}

export const SignedIn: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * Anonymous. No sign-out affordance, because there is no session to end — but the language row still
 * works, which is the reason this tab is reachable without an account at all.
 */
export const Anonymous: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} name={null} />
    </Framed>
  ),
};

/** A name long enough to prove it truncates rather than widening the card past a 390px viewport. */
export const LongName: Story = {
  render: (args) => (
    <Framed>
      <AccountBody
        {...args}
        name="Venkata Subrahmanya Chandrasekhara Rao Bahadur"
        onSignOut={() => {}}
      />
    </Framed>
  ),
};

/** The row shows the current language in its OWN script, not the English word for it. */
export const Telugu: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} language="te" onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * The picker open. Every option is labelled in its own language on purpose: a customer stranded in a
 * script they cannot read must still be able to find their way out, which localised option labels
 * would make impossible.
 */
/** At a desktop breakpoint: the card centers at `max-w-3xl` and the TabBar is replaced by DesktopNav. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

export const LanguagePicker: Story = {
  render: (args) => {
    const [open, setOpen] = useState(true);
    const [language, setLanguage] = useState<SupportedLanguage>("en");
    return (
      <Framed>
        <AccountBody
          {...args}
          language={language}
          onOpenLanguage={() => setOpen(true)}
          onSignOut={() => {}}
        />
        <LanguageSheet
          open={open}
          onOpenChange={setOpen}
          current={language}
          onSelect={setLanguage}
        />
      </Framed>
    );
  },
};

// --- The quiet subscription — docs/superpowers/specs/2026-08-01-quiet-subscription-design.md ---
//
// Six stories below, on purpose: `Member` is the one state where the card appears at all.
// `NonMember`, `Loading` and `SubscriptionReadFailed` are three DIFFERENT reasons `AccountScreen`
// can end up passing `membership={null}` here — and this is the review surface that proves all
// three produce the SAME rendered output, because `AccountBody`/`MembershipCard` accept no
// `isLoading`/`isError` prop that could let them diverge. `NonMember` is the most important one:
// it is how a later regression that starts leaking a hint gets caught.

/**
 * A customer who has never held a subscription. The card is absent — not a placeholder, not a
 * greyed-out row, not a "no plan" message. This is the single most important story in this file:
 * it is what a reviewer checks against every time this screen changes.
 */
export const NonMember: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * `useSubscription`'s query has not resolved yet. `AccountScreen` still passes `membership={null}`
 * — there is no separate loading prop to thread through, so this renders IDENTICALLY to
 * `NonMember`. A skeleton shaped like a plan card would itself be a trace a non-member could see
 * flash by; not showing one at all is the deliberate choice, not an oversight.
 */
export const Loading: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * The subscription read failed (network error, server error). Still `membership={null}`, still
 * renders IDENTICALLY to `NonMember` — a failed read must not make this screen look broken, and
 * must not accidentally reveal that "something plan-related" was being fetched at all.
 */
export const SubscriptionReadFailed: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

/** An active member: the plan, its discount and its valid-until date, and nothing else changes. */
export const Member: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} membership={activeMembership} onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * A subscription whose `validUntil` has already passed. The real backend never sends this shape —
 * it answers a lapsed grant the same way it answers "never had one" — but this proves the card
 * itself adds no warning, no "expired" styling and no nag if it ever did: "the Account screen
 * states what is true and stops."
 */
export const LapsedMember: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} membership={lapsedMembership} onSignOut={() => {}} />
    </Framed>
  ),
};

/** A plan name long enough to prove it truncates rather than widening the card. */
export const MemberLongPlanName: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} membership={longPlanNameMembership} onSignOut={() => {}} />
    </Framed>
  ),
};
