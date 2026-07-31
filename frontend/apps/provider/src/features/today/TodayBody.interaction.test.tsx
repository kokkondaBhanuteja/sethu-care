// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TodayBody } from "./TodayBody";
import { oneActiveJob, severalActiveJobs } from "./today.fixtures";

// This suite's global vitest config runs with `globals: false` and no jsdom setup file, so
// testing-library's automatic afterEach cleanup never registers itself on its own — see
// features/availability/AvailabilitySwitch.interaction.test.tsx for the same note.
afterEach(() => {
  cleanup();
});

/**
 * Task 9 shipped this row NON-interactive on purpose, deferring the link to this task. A row that
 * merely LOOKS clickable (hover styles, a cursor) but fires nothing on tap is worse than one that is
 * plainly static — nothing here would catch a `<div onClick>` typo'd as `<div onclick>`, or an
 * `onOpenJob` prop threaded through and silently never called, unless the real rendered button is
 * clicked and the real callback asserted. This is that assertion.
 */
// Named up front rather than indexed inline (`fixtures[1]`), so `noUncheckedIndexedAccess` cannot
// turn every assertion below into an `| undefined` check that would obscure what is actually being
// proven — these fixtures are fixed arrays, not a dynamic list this test is trying to describe.
const [firstJob] = oneActiveJob;
const [, secondJob] = severalActiveJobs;
if (!firstJob || !secondJob) throw new Error("today.fixtures.ts changed shape — update this test");

describe("TodayBody", () => {
  it("opens the tapped job's own booking id, not just any job", () => {
    const onOpenJob = vi.fn();

    render(<TodayBody activeJobs={severalActiveJobs} completedJobs={[]} onOpenJob={onOpenJob} />);

    // severalActiveJobs' SECOND row — proves the id threaded through is the row that was actually
    // tapped, not e.g. a closure that always captures the first job in the list.
    fireEvent.click(screen.getByText(secondJob.serviceName));

    expect(onOpenJob).toHaveBeenCalledTimes(1);
    expect(onOpenJob).toHaveBeenCalledWith(secondJob.id);
  });

  it("opens a completed row too — a finished job still records what happened on it", () => {
    const onOpenJob = vi.fn();

    render(<TodayBody activeJobs={[]} completedJobs={oneActiveJob} onOpenJob={onOpenJob} />);

    fireEvent.click(screen.getByText(firstJob.serviceName));

    expect(onOpenJob).toHaveBeenCalledWith(firstJob.id);
  });
});
