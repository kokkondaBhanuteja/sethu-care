import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { AccountBody } from "./AccountBody";
import { AccountSkeleton } from "./AccountSkeleton";
import { cashWithDeposits, cashWithNoDeposits } from "./account.fixtures";

// Active/suspended/blocked, cash with deposits/with none, loading and error — every state this
// screen can be in, all from a fixture, none needing a transport. Switch the toolbar to हिन्दी or
// తెలుగు: every label must change; the technician's own deposit receiver names (fixture data) stay
// as the server would have sent them.
const meta = {
  title: "Account/AccountBody",
  component: AccountBody,
  parameters: { layout: "centered" },
  args: {
    standing: "ACTIVE",
    cash: cashWithDeposits,
    language: "en",
    onOpenLanguage: () => {},
    onSignOut: () => {},
    isSigningOut: false,
    versionLabel: "v0.0.0 · Development",
  },
} satisfies Meta<typeof AccountBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return <MobileShell appBar={<AppBar title="Account" />}>{children}</MobileShell>;
}

export const Loading: Story = {
  render: () => (
    <Framed>
      <AccountSkeleton />
    </Framed>
  ),
};

export const Failed: Story = {
  render: () => (
    <Framed>
      <ErrorState error={apiError(API_ERROR_CODES.network, "Failed to fetch")} onRetry={() => {}} />
    </Framed>
  ),
};

/** Standing ACTIVE: no banner. */
export const Active: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} />
    </Framed>
  ),
};

/** Standing SUSPENDED: a warning-toned banner, "contact support" — never a reason. */
export const Suspended: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} standing="SUSPENDED" />
    </Framed>
  ),
};

/** Standing BLOCKED: the danger-toned equivalent. */
export const Blocked: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} standing="BLOCKED" />
    </Framed>
  ),
};

/** A real clearing history: amount, date, and a receiver distinct from the technician themselves —
 *  plus one self-deposit row, whose receiver is suppressed (null), proving both render correctly. */
export const CashWithDeposits: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} cash={cashWithDeposits} />
    </Framed>
  ),
};

/** Nothing handed over yet: "No handovers recorded yet" — never "no data". */
export const CashWithNoDeposits: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} cash={cashWithNoDeposits} />
    </Framed>
  ),
};

/** A sign-out in flight — the button disables so a double-tap cannot fire it twice. */
export const SigningOut: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} isSigningOut={true} />
    </Framed>
  ),
};
