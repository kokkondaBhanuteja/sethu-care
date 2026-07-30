import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@sethu/ui-web";

import { ActionBar } from "./ActionBar";
import { AppBar } from "./AppBar";
import { MobileShell } from "./MobileShell";

// The frame every screen mounts into. These stories exist to review the CHROME — safe areas, the
// scroll region, and the tabs-vs-action-bar rule — before any feature depends on it.
const meta = {
  title: "Shell/MobileShell",
  component: MobileShell,
  parameters: { layout: "centered" },
  // Satisfies the required `children` once so each story can be a `render` that composes the real
  // chrome. These args are never what gets rendered.
  args: { children: null },
} satisfies Meta<typeof MobileShell>;

export default meta;
type Story = StoryObj<typeof meta>;

function Filler({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      {Array.from({ length: rows }, (_unused, index) => (
        <div key={index} className="rounded-card border border-border bg-surface p-4">
          <p className="text-sm font-medium text-ink">Content block {index + 1}</p>
          <p className="text-sm text-muted">Stands in for a screen's real content.</p>
        </div>
      ))}
    </div>
  );
}

/** A tab root: top bar with no back affordance, tabs at the bottom. */
export const TabRoot: Story = {
  render: () => (
    <MobileShell appBar={<AppBar title="Home" />} showTabs>
      <Filler />
    </MobileShell>
  ),
};

/**
 * Long content. The bars stay pinned and only the middle scrolls — the behaviour `min-h-0` on the
 * scroll region exists to produce. Without it the region refuses to shrink and pushes the tab bar off
 * the bottom of the screen.
 */
export const Scrolling: Story = {
  render: () => (
    <MobileShell appBar={<AppBar title="Bookings" />} showTabs>
      <Filler rows={12} />
    </MobileShell>
  ),
};

/** A screen inside a flow: back is available, and there is one decision at the bottom. */
export const MidFlow: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Confirm booking" showBack />}
      actionBar={
        <ActionBar caption="Total ₹599">
          <Button className="h-12 w-full">Confirm booking</Button>
        </ActionBar>
      }
    >
      <Filler rows={5} />
    </MobileShell>
  ),
};

/**
 * The rule made visible: an action bar SUPPRESSES the tabs even when `showTabs` is set. A customer
 * halfway through a booking must not be able to wander off by tapping a tab — and leaving both would
 * also stack two bars over the home indicator.
 */
export const ActionBarBeatsTabs: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Choose an address" showBack />}
      showTabs
      actionBar={
        <ActionBar>
          <Button className="h-12 w-full">Use this address</Button>
        </ActionBar>
      }
    >
      <Filler rows={4} />
    </MobileShell>
  ),
};

/** No app bar: a screen that owns its own header art, like the home hero. */
export const WithoutAppBar: Story = {
  render: () => (
    <MobileShell showTabs>
      <div className="bg-primary px-4 pt-10 pb-6 text-on-primary">
        <p className="text-lg font-semibold">Trusted help, at your doorstep</p>
      </div>
      <Filler />
    </MobileShell>
  ),
};
