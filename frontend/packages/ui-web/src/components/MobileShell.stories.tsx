import type { Meta, StoryObj } from "@storybook/react-vite";

import { ActionBar } from "./ActionBar";
import { AppBar } from "./AppBar";
import { Button } from "./Button";
import { MobileShell } from "./MobileShell";

// The frame every screen mounts into. These stories exist to review the CHROME — safe areas, the
// scroll region, the tabs-vs-action-bar rule, and the platform-adaptive bottom treatment — before any
// app screen depends on it.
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

// Stands in for the customer's TabBar, which stays app-local (it reads that app's own route table)
// and so cannot be imported here — the whole reason MobileShell takes it as a slot.
function DemoTabBar() {
  return (
    <nav aria-label="Main" className="flex items-stretch border-t border-border bg-surface">
      {["Home", "Bookings", "Account"].map((label) => (
        <span key={label} className="flex-1 py-3 text-center text-xs font-medium text-muted">
          {label}
        </span>
      ))}
    </nav>
  );
}

/** A tab root: top bar with no back affordance, tabs at the bottom. */
export const TabRoot: Story = {
  render: () => (
    <MobileShell appBar={<AppBar title="Home" />} tabBar={<DemoTabBar />}>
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
    <MobileShell appBar={<AppBar title="Bookings" />} tabBar={<DemoTabBar />}>
      <Filler rows={12} />
    </MobileShell>
  ),
};

/** A screen inside a flow: back is available, and there is one decision at the bottom. */
export const MidFlow: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Confirm booking" showBack backLabel="Back" onBack={() => {}} />}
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
 * The rule made visible: an action bar SUPPRESSES the tabs even when both are passed. A customer
 * halfway through a booking must not be able to wander off by tapping a tab — and leaving both would
 * also stack two bars over the home indicator.
 */
export const ActionBarBeatsTabBar: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Choose an address" showBack backLabel="Back" onBack={() => {}} />}
      tabBar={<DemoTabBar />}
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
    <MobileShell tabBar={<DemoTabBar />}>
      <div className="bg-primary px-4 pt-10 pb-6 text-on-primary">
        <p className="text-lg font-semibold">Trusted help, at your doorstep</p>
      </div>
      <Filler />
    </MobileShell>
  ),
};

/**
 * iOS: the action bar's translucent, blurred surface makes content scrolling under it read as depth
 * rather than a hard gap, sitting above the home indicator via `--safe-bottom`.
 */
export const IOSActionBar: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Confirm booking" showBack backLabel="Back" onBack={() => {}} />}
      platform="ios"
      actionBar={
        <ActionBar caption="Total ₹599" platform="ios">
          <Button className="h-12 w-full">Confirm booking</Button>
        </ActionBar>
      }
    >
      <Filler rows={6} />
    </MobileShell>
  ),
};

/**
 * Android: edge-to-edge, with the tab bar given extra clearance beyond `--safe-bottom` so it clears
 * the gesture-navigation strip — the same gap commit 79ab116 fixed for the admin console's native tab
 * bar, made shell behaviour here instead of staying app-local.
 */
export const AndroidTabBar: Story = {
  render: () => (
    <MobileShell appBar={<AppBar title="Home" />} platform="android" tabBar={<DemoTabBar />}>
      <Filler />
    </MobileShell>
  ),
};

/** Android's action-bar treatment: edge-to-edge, flat, with the same extra gesture-area clearance. */
export const AndroidActionBar: Story = {
  render: () => (
    <MobileShell
      appBar={<AppBar title="Confirm booking" showBack backLabel="Back" onBack={() => {}} />}
      platform="android"
      actionBar={
        <ActionBar caption="Total ₹599" platform="android">
          <Button className="h-12 w-full">Confirm booking</Button>
        </ActionBar>
      }
    >
      <Filler rows={6} />
    </MobileShell>
  ),
};
