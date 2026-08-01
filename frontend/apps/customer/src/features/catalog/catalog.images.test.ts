import { describe, expect, it } from "vitest";

import { buildServiceImageUrl, getServiceImageUrl } from "./catalog.images";

describe("getServiceImageUrl", () => {
  it("resolves a known slug to its own photo", () => {
    const url = getServiceImageUrl("washing-machine", { width: 400, height: 225 });
    expect(url).toContain("photo-1626806787461-102c1bfaaea1");
  });

  it("falls back to the default photo for a slug with no entry, never returning nothing", () => {
    // Every currently-active seeded service has its own entry now — see the comment above
    // SERVICE_IMAGE_BASE_URLS. A slug this map has never been taught (or a retired one, like the
    // deactivated `air-cooler`) still has to land somewhere, which is what this pins.
    const url = getServiceImageUrl("not-a-real-service", { width: 400, height: 225 });
    expect(url).toContain("photo-1581621293775-7aac902d7032");
  });

  it("falls back to the default photo for an empty slug — the server-sent-none case", () => {
    const url = getServiceImageUrl("", { width: 400, height: 225 });
    expect(url).toContain("photo-1581621293775-7aac902d7032");
  });

  it("never uses the deprecated source.unsplash.com random-redirect endpoint", () => {
    const url = getServiceImageUrl("ac-repair", { width: 400, height: 225 });
    expect(url.startsWith("https://images.unsplash.com/")).toBe(true);
  });
});

describe("buildServiceImageUrl", () => {
  it("appends sizing params without mutating the base URL's own path", () => {
    const url = buildServiceImageUrl("https://images.unsplash.com/photo-example", {
      width: 320,
      height: 180,
    });
    expect(url).toBe(
      "https://images.unsplash.com/photo-example?w=320&h=180&q=80&auto=format&fit=crop",
    );
  });

  it("lets a caller request a different box for the same base URL", () => {
    const thumb = buildServiceImageUrl("https://images.unsplash.com/photo-example", {
      width: 320,
      height: 180,
    });
    const hero = buildServiceImageUrl("https://images.unsplash.com/photo-example", {
      width: 1200,
      height: 630,
    });
    expect(thumb).not.toBe(hero);
  });
});
