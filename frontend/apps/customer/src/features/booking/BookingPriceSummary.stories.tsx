import type { Meta, StoryObj } from "@storybook/react-vite";

import { BookingPriceSummary } from "./BookingPriceSummary";

// The checkout row — the ONE place a struck-through list price is ever allowed to appear
// (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md). `NonMember` is the story that
// proves a customer without a subscription sees the same single total this screen has always shown
// — no strikethrough element exists in the tree, not merely one hidden by CSS.
const meta = {
  title: "Booking/BookingPriceSummary",
  component: BookingPriceSummary,
  parameters: { layout: "padded" },
  args: {
    listPaise: 59900,
    totalPaise: 59900,
  },
} satisfies Meta<typeof BookingPriceSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * `listPaise === totalPaise` — a non-member, or a member's read that hasn't resolved/failed
 * (`ConfirmScreen.tsx` falls back to `discountBps: 0`, which makes the two equal either way). A
 * single bold total, unchanged from before this feature existed.
 */
export const NonMember: Story = {};

/** A member: 15% off a ₹599.00 variant, list price struck through above the discounted total. */
export const Member: Story = {
  args: {
    listPaise: 59900,
    totalPaise: 50915,
  },
};

/** A 100%-off plan (backend clamps to exactly zero, never negative) — the struck-through list price
 *  still reads clearly against a bold "₹0.00". */
export const FullDiscount: Story = {
  args: {
    listPaise: 59900,
    totalPaise: 0,
  },
};
