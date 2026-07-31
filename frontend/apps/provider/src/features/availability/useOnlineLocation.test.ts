import { describe, expect, it } from "vitest";

import { shouldTrackLocation } from "./useOnlineLocation";

describe("shouldTrackLocation", () => {
  // THE CORRECTION THAT MAKES THIS FEATURE WORK AT ALL. The population dispatch ranks is the IDLE
  // ONLINE technician — someone waiting, with no job. Tying updates to "a job is active" would
  // leave last_lat/last_lng stale for exactly the technicians being ranked, and it would fail
  // silently: the plugin ships, the prompt appears, and dispatch still ranks on nothing.
  //
  // Would this fail if reverted? Yes — a version gated on "has an active job" instead of "online"
  // would return false here, since this case carries no job at all.
  it("tracks while online and foregrounded", () => {
    expect(shouldTrackLocation(true, true, "granted")).toBe(true);
  });

  // Would this fail if reverted? Yes — a version that ignored `online` (e.g. tracking whenever
  // foregrounded and permitted) would return true here.
  it("does not track while offline", () => {
    expect(shouldTrackLocation(false, true, "granted")).toBe(false);
  });

  // Foreground only. Background location needs store-review justification on both platforms,
  // drains battery, and means continuously tracking a salaried employee through their shift.
  //
  // Would this fail if reverted? Yes — a version that dropped the `appActive` check (background
  // tracking) would return true here.
  it("does not track while backgrounded", () => {
    expect(shouldTrackLocation(true, false, "granted")).toBe(false);
  });

  // Degrades honestly: no fix, no ranking signal, exactly today's behaviour.
  //
  // Would this fail if reverted? Yes — a version that tracked regardless of permission (or checked
  // for anything other than the exact string "granted", e.g. truthiness of a non-"denied" value)
  // would return true here.
  it("does not track without permission", () => {
    expect(shouldTrackLocation(true, true, "denied")).toBe(false);
  });

  // "prompt" (never decided) must degrade the same way "denied" does — there is no third, softer
  // outcome to track from.
  //
  // Would this fail if reverted? Yes — a version that treated anything-but-"denied" as trackable
  // would return true here.
  it("does not track while permission has never been decided", () => {
    expect(shouldTrackLocation(true, true, "prompt")).toBe(false);
  });
});
