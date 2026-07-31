// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { AvailabilitySwitch } from "./AvailabilitySwitch";

// This suite's global vitest config runs with `globals: false` and no jsdom setup file (the rest of
// this app's tests are pure Node), so testing-library's automatic afterEach cleanup never registers
// itself on its own — see src/routes/RequirePushPermission.test.tsx for the same note.
afterEach(() => {
  cleanup();
});

/**
 * `AvailabilitySwitch.test.ts` proves `resolveAvailabilityAction` computes the right ACTION. It says
 * nothing about whether tapping the real rendered control actually reaches that decision, or gets
 * silently swallowed instead — which is exactly the Task 8 failure mode this plan has already been
 * bitten by once (a route that compiled, routed and typechecked, but always 401ed). The concrete risk
 * here: marking a blocked switch with the native `disabled` attribute reads as "correctly disabled" in
 * a glance at the DOM, but a native `disabled` button fires no `click` event at all — the tap that is
 * supposed to explain "why" via `onRequireNotifications` would silently do nothing instead. This
 * renders the REAL component and asserts on what a real click actually does.
 */
describe("AvailabilitySwitch", () => {
  it("routes to the notifications screen on tap when push permission blocks going online, without toggling", () => {
    const onToggle = vi.fn();
    const onRequireNotifications = vi.fn();

    render(
      <AvailabilitySwitch
        online={false}
        standing="ACTIVE"
        isPushBlocked={true}
        busy={false}
        onToggle={onToggle}
        onRequireNotifications={onRequireNotifications}
      />,
    );

    fireEvent.click(screen.getByRole("switch"));

    expect(onRequireNotifications).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  // The mirror case: a restricted standing has no dedicated screen to route to, so the tap must be a
  // pure no-op — neither callback fires. If a future edit wired onRequireNotifications to both
  // reasons (an easy mistake once there are two block reasons), this fails.
  it("does nothing on tap when standing blocks going online — no route to send them to", () => {
    const onToggle = vi.fn();
    const onRequireNotifications = vi.fn();

    render(
      <AvailabilitySwitch
        online={false}
        standing="SUSPENDED"
        isPushBlocked={false}
        busy={false}
        onToggle={onToggle}
        onRequireNotifications={onRequireNotifications}
      />,
    );

    fireEvent.click(screen.getByRole("switch"));

    expect(onToggle).not.toHaveBeenCalled();
    expect(onRequireNotifications).not.toHaveBeenCalled();
  });

  // The happy path, rendered rather than merely computed: nothing blocks it, so a tap toggles.
  it("toggles on tap when nothing blocks going online", () => {
    const onToggle = vi.fn();
    const onRequireNotifications = vi.fn();

    render(
      <AvailabilitySwitch
        online={false}
        standing="ACTIVE"
        isPushBlocked={false}
        busy={false}
        onToggle={onToggle}
        onRequireNotifications={onRequireNotifications}
      />,
    );

    fireEvent.click(screen.getByRole("switch"));

    expect(onToggle).toHaveBeenCalledWith(true);
    expect(onRequireNotifications).not.toHaveBeenCalled();
  });

  // Busy uses the NATIVE disabled attribute (nothing to explain, just wait) — fireEvent.click on a
  // disabled button never reaches the handler, so this proves busy actually suppresses the tap
  // rather than merely looking dimmed.
  it("does not toggle or navigate on tap while busy", () => {
    const onToggle = vi.fn();
    const onRequireNotifications = vi.fn();

    render(
      <AvailabilitySwitch
        online={false}
        standing="ACTIVE"
        isPushBlocked={false}
        busy={true}
        onToggle={onToggle}
        onRequireNotifications={onRequireNotifications}
      />,
    );

    fireEvent.click(screen.getByRole("switch"));

    expect(onToggle).not.toHaveBeenCalled();
    expect(onRequireNotifications).not.toHaveBeenCalled();
  });
});
