import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { AvailabilitySwitch } from "./AvailabilitySwitch";

// Lives in the app bar's actions slot, so every story frames it there rather than in isolation.
// Switch the toolbar to हिन्दी/తెలుగు: the `provider` namespace ships English placeholders for
// hi/te (recorded exception, mirrors the `live` namespace) — see packages/i18n's CLAUDE.md.
const meta = {
  title: "Availability/AvailabilitySwitch",
  component: AvailabilitySwitch,
  parameters: { layout: "centered" },
  args: {
    online: false,
    standing: "ACTIVE",
    isPushBlocked: false,
    busy: false,
    onToggle: () => {},
    onRequireNotifications: () => {},
  },
} satisfies Meta<typeof AvailabilitySwitch>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Today's jobs" actions={children} />}>
      <div className="p-4 text-sm text-muted">Today&apos;s jobs render below the app bar.</div>
    </MobileShell>
  );
}

export const Offline: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} />
    </Framed>
  ),
};

export const Online: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} online={true} />
    </Framed>
  ),
};

/** Tapping while offline routes to the push-permission screen instead of toggling — see
 *  resolveAvailabilityAction. */
export const BlockedByPushPermission: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} isPushBlocked={true} />
    </Framed>
  ),
};

/** A suspended technician is filtered out of dispatch regardless of what the switch says — see the
 *  component's own comment for why the switch refuses on their behalf. */
export const SuspendedStanding: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} standing="SUSPENDED" />
    </Framed>
  ),
};

export const BlockedStanding: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} standing="BLOCKED" />
    </Framed>
  ),
};

/** A mutation is in flight, or the current state has not loaded yet — natively disabled, nothing to
 *  explain. */
export const Busy: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} busy={true} />
    </Framed>
  ),
};

/** Already online, standing restricted, push blocked — going OFFLINE is still allowed regardless
 *  (see resolveAvailabilityAction: the "online" branch always returns "toggle"). */
export const OnlineDespiteRestrictions: Story = {
  render: (args) => (
    <Framed>
      <AvailabilitySwitch {...args} online={true} standing="BLOCKED" isPushBlocked={true} />
    </Framed>
  ),
};
