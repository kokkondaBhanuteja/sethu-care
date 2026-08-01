import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// vi.hoisted for the same reason lib/signOut.test.ts uses it: vi.mock's factory runs before this
// file's own top-level code, so anything it closes over has to be created through this.
const doubles = vi.hoisted(() => ({
  stored: null as string | null,
}));

vi.mock("@sethu/core", () => ({
  loadPreference: vi.fn(async () => doubles.stored),
  savePreference: vi.fn(async (_key: string, value: string) => {
    doubles.stored = value;
  }),
}));

import { useCartStore } from "./cart.store";
import type { CartLine } from "./cart.types";

const WASHER: Omit<CartLine, "quantity"> = {
  productId: "prod-washer",
  brand: "Whirlpool",
  model: "FreshCare 7kg",
  imageUrl: null,
  unitPricePaise: 2599900,
};

const FRIDGE: Omit<CartLine, "quantity"> = {
  productId: "prod-fridge",
  brand: "LG",
  model: "InverterCool 260L",
  imageUrl: null,
  unitPricePaise: 3199900,
};

beforeEach(() => {
  doubles.stored = null;
  useCartStore.setState({ lines: [], isHydrated: false });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("useCartStore", () => {
  it("adding the same product twice merges into one line rather than duplicating it", () => {
    // FAILS against a naive addLine that always pushes: the cart would show two rows for one
    // appliance, and checkout's own order_items_order_model_idx UNIQUE(order_id, product_model_id)
    // would then refuse the resulting order — see internal/order's mergeLines doc for the
    // backend-side half of this same guard.
    useCartStore.getState().addLine(WASHER);
    useCartStore.getState().addLine(WASHER);

    const lines = useCartStore.getState().lines;
    expect(lines).toHaveLength(1);
    expect(lines[0]?.quantity).toBe(2);
  });

  it("addLine with an explicit quantity adds that many, and a second add still merges", () => {
    useCartStore.getState().addLine(WASHER, 3);
    useCartStore.getState().addLine(WASHER, 2);

    expect(useCartStore.getState().lines[0]?.quantity).toBe(5);
  });

  it("keeps distinct products as separate lines", () => {
    useCartStore.getState().addLine(WASHER);
    useCartStore.getState().addLine(FRIDGE);

    expect(
      useCartStore
        .getState()
        .lines.map((line) => line.productId)
        .sort(),
    ).toEqual(["prod-fridge", "prod-washer"]);
  });

  it("setQuantity below 1 removes the line rather than leaving a zero-quantity row", () => {
    useCartStore.getState().addLine(WASHER, 1);

    useCartStore.getState().setQuantity("prod-washer", 0);

    expect(useCartStore.getState().lines).toHaveLength(0);
  });

  it("removeLine drops only the named line", () => {
    useCartStore.getState().addLine(WASHER);
    useCartStore.getState().addLine(FRIDGE);

    useCartStore.getState().removeLine("prod-washer");

    expect(useCartStore.getState().lines.map((line) => line.productId)).toEqual(["prod-fridge"]);
  });

  it("clear empties the cart", () => {
    useCartStore.getState().addLine(WASHER);

    useCartStore.getState().clear();

    expect(useCartStore.getState().lines).toHaveLength(0);
  });

  it("hydrate reads back exactly what a previous session persisted", async () => {
    useCartStore.getState().addLine(WASHER, 2);
    // persist() is fire-and-forget (void savePreference(...)); the mock resolves synchronously
    // enough within microtasks that awaiting the store's own write settles it.
    await Promise.resolve();

    useCartStore.setState({ lines: [], isHydrated: false });
    await useCartStore.getState().hydrate();

    expect(useCartStore.getState().isHydrated).toBe(true);
    expect(useCartStore.getState().lines).toEqual([{ ...WASHER, quantity: 2 }]);
  });

  it("hydrate discards corrupt storage as an empty cart rather than throwing", async () => {
    doubles.stored = "{not json";

    await useCartStore.getState().hydrate();

    expect(useCartStore.getState().isHydrated).toBe(true);
    expect(useCartStore.getState().lines).toEqual([]);
  });

  it("hydrate discards a stored line missing a required field", async () => {
    doubles.stored = JSON.stringify([{ productId: "prod-washer", quantity: 1 }]); // no brand/model/price

    await useCartStore.getState().hydrate();

    expect(useCartStore.getState().lines).toEqual([]);
  });
});
