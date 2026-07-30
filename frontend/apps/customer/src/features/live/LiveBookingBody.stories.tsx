import type { Meta, StoryObj } from "@storybook/react-vite";

import { AppBar } from "../../layouts/AppBar";
import { MobileShell } from "../../layouts/MobileShell";
import { LiveBookingBody } from "./LiveBookingBody";
import { fixtureNow, fixtureNowLate, liveFixtures } from "./live.fixtures";
import type { LiveBooking } from "./live.types";

// THE SPINE OF THE PRODUCT, reviewed here before it is wired to anything. Every state a customer can
// stare at, from fixtures, with a fixed `now` so countdowns are deterministic.
//
// Switch the locale toolbar to हिन्दी or తెలుగు on any of these. NOTE: the `live` namespace ships as
// English placeholders under the recorded Part 15 exception, so hi/te will read as English here — that
// is expected, and it is the gap that has to close before launch. i18n:check cannot catch it, because it
// compares key sets rather than languages.
const meta = {
  title: "Live/LiveBookingBody",
  component: LiveBookingBody,
  parameters: { layout: "centered" },
  args: {
    booking: liveFixtures.confirmed,
    now: fixtureNow,
    isStale: false,
    onRefresh: () => {},
    onCancel: () => {},
    onVerifyStart: () => {},
    onVerifyCompletion: () => {},
    isActing: false,
  },
} satisfies Meta<typeof LiveBookingBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function story(booking: LiveBooking, overrides: Partial<Story["args"]> = {}): Story {
  return {
    render: (args) => (
      <MobileShell appBar={<AppBar title="Your booking" showBack />}>
        <LiveBookingBody {...args} booking={booking} {...overrides} />
      </MobileShell>
    ),
  };
}

/** Just confirmed. Free-cancel countdown running, no technician yet. */
export const Confirmed: Story = story(liveFixtures.confirmed);

/** Searching. Polls every 3s — the most anxious moment in the flow. */
export const Searching: Story = story(liveFixtures.searching);

/**
 * Searching long past the free window with nobody assigned.
 *
 * THE CASE D2a EXISTS FOR. The deadline has passed, so no countdown renders — but CANCEL is still
 * offered, because no technician is committed. Under the original flat 60-second rule the button would be
 * gone while the customer waits out another nine minutes with nothing to cancel against.
 */
export const SearchingPastWindow: Story = story(liveFixtures.searchingLong, {
  now: fixtureNowLate,
});

/** Assigned inside the window: the trust card appears and cancelling is still free. */
export const Assigned: Story = story(liveFixtures.assigned);

/**
 * An unrated technician. rating is 5.00 by database default, so this MUST read "New" — five stars
 * nobody gave is a lie the screen would otherwise tell on their behalf.
 */
export const AssignedNewTechnician: Story = story(liveFixtures.assignedNewTechnician);

/**
 * Window closed AND a technician committed: the server has dropped CANCEL, so the button is GONE rather
 * than disabled — and a route to a human takes its place. Never a dead end.
 */
export const AssignedLocked: Story = story(liveFixtures.assignedLocked, { now: fixtureNowLate });

export const EnRoute: Story = story(liveFixtures.enRoute, { now: fixtureNowLate });

/** At the door. The customer attests that work has started — the app replaces the read-aloud OTP. */
export const Arrived: Story = story(liveFixtures.arrived, { now: fixtureNowLate });

export const InProgress: Story = story(liveFixtures.inProgress, { now: fixtureNowLate });

/** The technician says it is done; the customer confirms what they have actually seen. */
export const AwaitingCompletion: Story = story(liveFixtures.awaitingCompletion, {
  now: fixtureNowLate,
});

/** Attesting. Every action disabled so a double tap cannot fire two transitions. */
export const Acting: Story = story(liveFixtures.arrived, {
  now: fixtureNowLate,
  isActing: true,
});

export const Completed: Story = story(liveFixtures.completed, { now: fixtureNowLate });

/** Automation gave up and a human is placing the job. No technician card — technician_id is nulled. */
export const Escalated: Story = story(liveFixtures.escalated, { now: fixtureNowLate });

export const Cancelled: Story = story(liveFixtures.cancelled, { now: fixtureNowLate });

/** Nobody could be found. Terminal, so no support prompt — there is nothing left to intervene in. */
export const Failed: Story = story(liveFixtures.failed, { now: fixtureNowLate });

/**
 * Three missed polls. Saying so is what stops a customer trusting a stale screen — otherwise someone
 * waits for a technician whose booking was cancelled twenty minutes ago.
 */
export const Stale: Story = story(liveFixtures.searching, { isStale: true });

/** The countdown in its last seconds. aria-live speaks at 60, 30, 10 and 0 only, never every second. */
export const CountdownEnding: Story = story(liveFixtures.confirmed, {
  now: new Date(liveFixtures.confirmed.cancellableUntil!.getTime() - 10_000),
});
